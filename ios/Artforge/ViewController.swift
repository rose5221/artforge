import UIKit
import WebKit
import Photos

final class ViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    // 正式包加载线上地址；模拟器/真机排查时可用 ARTFORGE_URL 指到本机服务。
    private var appURL: URL {
        if let raw = ProcessInfo.processInfo.environment["ARTFORGE_URL"], let url = URL(string: raw) { return url }
        return URL(string: "https://rose5221.github.io/artforge/")!
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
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

    private var launchURL: URL {
        // 启动参数带 -selftest 时打开设备自检页，方便在真机上排查
        let env = ProcessInfo.processInfo.environment["ARTFORGE_SELFTEST"] == "1"
        if env || ProcessInfo.processInfo.arguments.contains("-selftest") {
            return URL(string: appURL.absoluteString + "?selftest=1") ?? appURL
        }
        return appURL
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
        // 断网时两秒后重试，不把用户丢在黑屏里
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.load() }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
}
