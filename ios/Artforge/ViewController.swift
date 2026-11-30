import UIKit
import WebKit
import Photos

final class ViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    private let remoteURL = URL(string: "https://rose5221.github.io/artforge/")!
    private var localServer: LocalServer?
    private var localURL: URL?
    private var didFallbackToRemote = false

    // 优先包内本地服务器；ARTFORGE_URL 可覆盖（模拟器/调试）；最后才回退线上。
    private var appURL: URL {
        if let raw = ProcessInfo.processInfo.environment["ARTFORGE_URL"], let url = URL(string: raw) { return url }
        if let localURL { return localURL }
        return remoteURL
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        startLocalServer()
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        controller.add(self, name: "saveImage")
        config.userContentController = controller
        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = .black
        view.addSubview(webView)
        load()
    }

    private func startLocalServer() {
        guard localServer == nil else { return }
        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("web"),
              FileManager.default.fileExists(atPath: webRoot.appendingPathComponent("index.html").path) else {
            NSLog("Artforge: bundled web/ not found, falling back to remote")
            return
        }
        // 固定端口才能让 IndexedDB / localStorage 的源保持稳定；占用时依次退让。
        for candidate in [UInt16(41888), 41889, 41890, 0] {
            do {
                let server = LocalServer(root: webRoot, port: candidate)
                let port = try server.start()
                localServer = server
                localURL = URL(string: "http://127.0.0.1:\(port)/")
                NSLog("Artforge: local server on 127.0.0.1:\(port)")
                return
            } catch {
                NSLog("Artforge: local server port \(candidate) failed: \(error)")
            }
        }
    }

    deinit { localServer?.stop() }

    private var launchURL: URL {
        // 启动参数带 -selftest / -modeltest 时打开设备自检页，方便在真机上排查
        let env = ProcessInfo.processInfo.environment["ARTFORGE_SELFTEST"] == "1"
        let args = ProcessInfo.processInfo.arguments
        let wantsModelTest = args.contains("-modeltest")
        let wantsSelfTest = env || args.contains("-selftest") || wantsModelTest
        guard wantsSelfTest else { return appURL }
        let base = appURL.absoluteString
        let query = base.contains("?") ? "&" : "?"
        return URL(string: base + query + "selftest=" + (wantsModelTest ? "model" : "1")) ?? appURL
    }

    private func load() { webView.load(URLRequest(url: launchURL)) }

    // WKWebView 里摄像头/麦克风必须由原生明确授权，否则 getUserMedia 一律被拒。
    func webView(_ webView: WKWebView,
                 requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    // 网页「保存到相册」走这里：把 base64 PNG 写进系统相册。
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "saveImage",
              let body = message.body as? [String: Any],
              let encoded = body["data"] as? String,
              let data = Data(base64Encoded: encoded),
              let image = UIImage(data: data) else { return }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else { return }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }) { done, _ in
                DispatchQueue.main.async {
                    self.webView.evaluateJavaScript("window.__nativeSaved && window.__nativeSaved(\(done))")
                }
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        NSLog("Artforge navigation failed: \(error)")
        // 包内服务器起不来时退回线上地址；再失败才慢重试。
        if localURL != nil, !didFallbackToRemote {
            didFallbackToRemote = true
            localServer?.stop()
            localURL = nil
            webView.load(URLRequest(url: remoteURL))
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.load() }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
}
