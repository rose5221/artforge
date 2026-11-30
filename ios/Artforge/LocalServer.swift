import Foundation
import Darwin

/// 只监听 127.0.0.1 的极简静态文件服务器。
/// 目的：让 WKWebView 用 http://127.0.0.1:<随机端口>/ 打开包内的 web/，
/// 这样 fetch / WASM / IndexedDB / COOP-COEP 都按正常 HTTP 源工作，不依赖外网。
final class LocalServer {
    enum ServerError: Error {
        case socket(Int32)
        case bind(Int32)
        case listen(Int32)
        case noPort
    }

    private let root: URL
    private let rootPath: String
    private let preferredPort: UInt16
    private var listenFD: Int32 = -1
    private var running = false
    private let stateLock = NSLock()
    private let acceptQueue = DispatchQueue(label: "artforge.local-server", qos: .userInitiated)
    private let clientQueue = DispatchQueue(label: "artforge.local-server.clients", qos: .userInitiated, attributes: .concurrent)

    private(set) var port: UInt16 = 0

    init(root: URL, port: UInt16 = 0) {
        self.root = root.standardizedFileURL
        self.rootPath = root.standardizedFileURL.path
        self.preferredPort = port
    }

    deinit { stop() }

    func start() throws -> UInt16 {
        signal(SIGPIPE, SIG_IGN)

        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { throw ServerError.socket(errno) }

        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = preferredPort.bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")

        let bindResult = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindResult == 0 else { close(fd); throw ServerError.bind(errno) }
        guard listen(fd, 24) == 0 else { close(fd); throw ServerError.listen(errno) }

        var actual = sockaddr_in()
        var actualLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameResult = withUnsafeMutablePointer(to: &actual) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &actualLen)
            }
        }
        guard nameResult == 0 else { close(fd); throw ServerError.noPort }

        port = UInt16(bigEndian: actual.sin_port)
        listenFD = fd
        stateLock.lock(); running = true; stateLock.unlock()
        acceptQueue.async { [weak self] in self?.acceptLoop() }
        return port
    }

    func stop() {
        stateLock.lock()
        let wasRunning = running
        running = false
        stateLock.unlock()
        guard wasRunning else { return }
        if listenFD >= 0 {
            shutdown(listenFD, SHUT_RDWR)
            close(listenFD)
            listenFD = -1
        }
    }

    private var isRunning: Bool {
        stateLock.lock(); defer { stateLock.unlock() }
        return running
    }

    private func acceptLoop() {
        while isRunning {
            var addr = sockaddr_in()
            var len = socklen_t(MemoryLayout<sockaddr_in>.size)
            let client = withUnsafeMutablePointer(to: &addr) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    accept(listenFD, $0, &len)
                }
            }
            if client < 0 {
                if errno == EINTR { continue }
                if !isRunning { break }
                continue
            }
            var one: Int32 = 1
            setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
            clientQueue.async { [weak self] in
                autoreleasepool {
                    self?.handle(client)
                    close(client)
                }
            }
        }
    }

    // MARK: - HTTP

    private func handle(_ fd: Int32) {
        var request = Data()
        var buffer = [UInt8](repeating: 0, count: 16 * 1024)
        let terminator = Data("\r\n\r\n".utf8)
        while request.count < 32 * 1024 {
            let n = recv(fd, &buffer, buffer.count, 0)
            if n <= 0 { return }
            request.append(buffer, count: n)
            if request.range(of: terminator) != nil { break }
        }
        guard let headerEnd = request.range(of: terminator) else { return }
        let headData = request.subdata(in: 0..<headerEnd.lowerBound)
        guard let head = String(data: headData, encoding: .utf8) else { return }

        let lines = head.components(separatedBy: "\r\n")
        guard let requestLine = lines.first else { return }
        let parts = requestLine.split(separator: " ", omittingEmptySubsequences: true)
        guard parts.count >= 2 else { return }
        let method = String(parts[0]).uppercased()
        let target = String(parts[1])

        if method == "OPTIONS" {
            sendText(fd, status: "204 No Content", body: "")
            return
        }
        guard method == "GET" || method == "HEAD" else {
            sendText(fd, status: "405 Method Not Allowed", body: "method not allowed")
            return
        }

        var rangeStart: Int64?
        var rangeEnd: Int64?
        for line in lines.dropFirst() {
            let lower = line.lowercased()
            guard lower.hasPrefix("range:") else { continue }
            let value = line.dropFirst("range:".count).trimmingCharacters(in: .whitespaces)
            guard value.lowercased().hasPrefix("bytes=") else { continue }
            let spec = value.dropFirst("bytes=".count)
            let pieces = spec.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
            guard pieces.count == 2 else { continue }
            if let start = Int64(pieces[0]) { rangeStart = start }
            if let end = Int64(pieces[1]) { rangeEnd = end }
        }

        let rawPath = target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? "/"
        let decoded = rawPath.removingPercentEncoding ?? rawPath
        var relative = decoded.hasPrefix("/") ? String(decoded.dropFirst()) : decoded
        if relative.isEmpty { relative = "index.html" }

        let fileURL = root.appendingPathComponent(relative).standardizedFileURL
        guard fileURL.path == rootPath || fileURL.path.hasPrefix(rootPath + "/") else {
            sendText(fd, status: "403 Forbidden", body: "forbidden")
            return
        }

        var isDir: ObjCBool = false
        var finalURL = fileURL
        if FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDir), isDir.boolValue {
            finalURL = fileURL.appendingPathComponent("index.html")
        }
        guard FileManager.default.fileExists(atPath: finalURL.path, isDirectory: &isDir), !isDir.boolValue else {
            sendText(fd, status: "404 Not Found", body: "not found")
            return
        }

        let size: Int64
        do {
            let attrs = try FileManager.default.attributesOfItem(atPath: finalURL.path)
            size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
        } catch {
            sendText(fd, status: "500 Internal Server Error", body: "stat failed")
            return
        }

        var start: Int64 = 0
        var end: Int64 = size - 1
        var isPartial = false
        if let requestedStart = rangeStart {
            start = max(0, min(requestedStart, max(0, size - 1)))
            if let requestedEnd = rangeEnd { end = max(start, min(requestedEnd, size - 1)) }
            isPartial = true
        }
        let length = max(0, end - start + 1)
        let mime = contentType(for: finalURL.pathExtension)

        let status = isPartial ? "206 Partial Content" : "200 OK"
        var headers = "HTTP/1.1 \(status)\r\n"
        headers += "Content-Type: \(mime)\r\n"
        headers += "Content-Length: \(length)\r\n"
        headers += "Accept-Ranges: bytes\r\n"
        if isPartial { headers += "Content-Range: bytes \(start)-\(end)/\(size)\r\n" }
        headers += "Cross-Origin-Opener-Policy: same-origin\r\n"
        headers += "Cross-Origin-Embedder-Policy: require-corp\r\n"
        headers += "Cross-Origin-Resource-Policy: same-origin\r\n"
        headers += "Cache-Control: no-cache\r\n"
        headers += "Connection: close\r\n\r\n"

        guard let headerBytes = headers.data(using: .utf8), writeAll(fd, headerBytes) else { return }
        if method == "HEAD" || length == 0 { return }

        guard let handle = try? FileHandle(forReadingFrom: finalURL) else {
            sendText(fd, status: "500 Internal Server Error", body: "open failed")
            return
        }
        defer { try? handle.close() }
        do {
            try handle.seek(toOffset: UInt64(start))
            var remaining = length
            while remaining > 0 {
                let chunkSize = Int(min(Int64(262_144), remaining))
                guard let chunk = try handle.read(upToCount: chunkSize), !chunk.isEmpty else { break }
                guard writeAll(fd, chunk) else { break }
                remaining -= Int64(chunk.count)
            }
        } catch {
            return
        }
    }

    private func writeAll(_ fd: Int32, _ data: Data) -> Bool {
        data.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return true }
            var sent = 0
            while sent < raw.count {
                let n = send(fd, base.advanced(by: sent), raw.count - sent, 0)
                if n <= 0 { return false }
                sent += n
            }
            return true
        }
    }

    private func sendText(_ fd: Int32, status: String, body: String) {
        let bodyData = body.data(using: .utf8) ?? Data()
        var head = "HTTP/1.1 \(status)\r\n"
        head += "Content-Type: text/plain; charset=utf-8\r\n"
        head += "Content-Length: \(bodyData.count)\r\n"
        head += "Connection: close\r\n\r\n"
        guard let headData = head.data(using: .utf8) else { return }
        _ = writeAll(fd, headData)
        _ = writeAll(fd, bodyData)
    }

    private func contentType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "wasm": return "application/wasm"
        case "onnx": return "application/octet-stream"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "otf": return "font/otf"
        case "map": return "application/json; charset=utf-8"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
