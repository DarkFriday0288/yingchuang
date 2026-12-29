import SwiftUI
import AVFoundation
import VisionKit
import Vision
import WebKit
import CryptoKit
import Security

@main
struct YingChuangApp: App {
    var body: some Scene {
        WindowGroup { Landing().preferredColorScheme(.dark) }
    }
}

// Accept only this app's private, numeric LAN endpoints. Never store the QR key.
struct Destination: Identifiable {
    let url: URL
    let id = UUID()
    let address: String
    init?(_ input: String) {
        let s = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let candidate = s.contains("://") ? s : "https://\(s)/play"
        guard var c = URLComponents(string: candidate),
              c.scheme == "https", let host = c.host, c.user == nil, c.password == nil,
              c.query == nil, ["", "/", "/play"].contains(c.path) else { return nil }
        let ip = host.split(separator: ".", omittingEmptySubsequences: false).compactMap { UInt8($0) }
        guard ip.count == 4, ip.map({ String($0) }).joined(separator: ".") == host,
              ip[0] == 10 || (ip[0] == 192 && ip[1] == 168) || (ip[0] == 172 && (16...31).contains(ip[1])) else { return nil }
        let port = c.port ?? 5788
        guard (5788...5807).contains(port) else { return nil }
        if let key = c.fragment {
            guard key.range(of: #"^[a-zA-Z0-9_-]{22}\.[A-F0-9]{64}\z"#, options: .regularExpression) != nil else { return nil }
        }
        c.port = port
        c.path = "/play"
        guard let url = c.url else { return nil }
        self.url = url
        self.address = "\(host):\(port)"
    }
}

struct Landing: View {
    @AppStorage("lastAddress") private var lastAddress = ""
    @State private var address = ""
    @State private var destination: Destination?
    @State private var scanner = false
    @State private var message = ""
    @State private var pending: String?
    @FocusState private var typing: Bool

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.12, green: 0.11, blue: 0.29), Color(red: 0.04, green: 0.05, blue: 0.12)],
                           startPoint: .topTrailing, endPoint: .bottomLeading).ignoresSafeArea()
            if let target = destination {
                Player(url: target.url) { error in
                    destination = nil
                    message = error
                }.id(target.id).ignoresSafeArea()
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        Label("映窗", systemImage: "rectangle.on.rectangle.angled")
                            .font(.title2.bold()).padding(.top, 20)
                        VStack(spacing: 18) {
                            Image(systemName: "display.and.arrow.down")
                                .font(.system(size: 68, weight: .light))
                                .padding(.vertical, 18)
                            Text("连接你的电脑").font(.title.bold())
                            Text("首次使用请先按电脑上的「加密设置」核对并信任证书。连上同一网络后，扫描电脑上的投屏码。").foregroundStyle(.secondary)
                                .multilineTextAlignment(.center).lineSpacing(5)
                        }
                        .frame(maxWidth: .infinity).padding(26)
                        .background(LinearGradient(colors: [.indigo.opacity(0.78), .purple.opacity(0.26)], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 28))
                        Button(action: requestCamera) {
                            Label("扫描投屏码", systemImage: "qrcode.viewfinder")
                                .frame(maxWidth: .infinity).padding(.vertical, 9).font(.headline)
                        }.buttonStyle(.borderedProminent).tint(.indigo).controlSize(.large)
                        Text("或输入电脑地址").font(.subheadline).foregroundStyle(.secondary)
                        HStack {
                            TextField("192.168.1.10:5788", text: $address)
                                .keyboardType(.numbersAndPunctuation).focused($typing).submitLabel(.go)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .onSubmit { connect(address) }
                            Button("连接") { connect(address) }.font(.headline).tint(.white)
                        }
                        .padding().background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16))
                        if !message.isEmpty {
                            Text(message).font(.subheadline).foregroundStyle(.orange)
                        }
                    }
                    .frame(maxWidth: 520).padding(24).frame(maxWidth: .infinity)
                }.scrollDismissesKeyboard(.interactively)
            }
        }
        .onAppear { address = lastAddress }
        .sheet(isPresented: $scanner, onDismiss: {
            if let value = pending { pending = nil; connect(value) }
        }) {
            ZStack(alignment: .topTrailing) {
                QRScanner { result in
                    if let result { pending = result }
                    else { message = "相机暂不可用，请输入电脑地址。" }
                    scanner = false
                }.ignoresSafeArea()
                Button("取消") { scanner = false }.buttonStyle(.borderedProminent).padding()
            }
        }
    }

    private func requestCamera() {
        typing = false
        Task { @MainActor in
            guard DataScannerViewController.isSupported, await AVCaptureDevice.requestAccess(for: .video),
                  DataScannerViewController.isAvailable else {
                message = "请允许相机访问，或在下方输入映窗显示的地址。"
                return
            }
            scanner = true
        }
    }

    private func connect(_ value: String) {
        guard let target = Destination(value) else {
            message = "请扫新版映窗的加密投屏码，或输入局域网地址和端口。"
            return
        }
        typing = false
        lastAddress = target.address
        address = target.address
        message = ""
        destination = target
    }
}

struct QRScanner: UIViewControllerRepresentable {
    let received: (String?) -> Void
    class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var received: (String?) -> Void
        var complete = false
        init(_ callback: @escaping (String?) -> Void) { received = callback }
        func dataScanner(_ scanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !complete else { return }
            for item in addedItems {
                if case .barcode(let code) = item, let value = code.payloadStringValue {
                    complete = true
                    scanner.stopScanning()
                    received(value)
                    return
                }
            }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(received) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced, recognizesMultipleItems: false, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        DispatchQueue.main.async {
            do { try scanner.startScanning() } catch { received(nil) }
        }
        return scanner
    }
    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        controller.stopScanning()
    }
}

struct Player: UIViewRepresentable {
    let url: URL
    let close: (String) -> Void
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var parent: Player
        init(_ parent: Player) { self.parent = parent }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let u = action.request.url, u.scheme == "https",
                  u.host == parent.url.host, u.port == parent.url.port,
                  u.path == "/play", action.targetFrame?.isMainFrame == true else {
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
        func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                     completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
            let space = challenge.protectionSpace
            // The scanned leaf pin is an extra check. It never overrides system trust.
            if space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
               space.host == parent.url.host, space.port == parent.url.port,
               let fragment = parent.url.fragment {
                guard let trust = space.serverTrust, SecTrustEvaluateWithError(trust, nil),
                      let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
                      let leaf = chain.first else {
                    completionHandler(.cancelAuthenticationChallenge, nil)
                    return
                }
                let fingerprint = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
                    .map { String(format: "%02X", $0) }.joined()
                guard fragment.hasSuffix("." + fingerprint) else {
                    completionHandler(.cancelAuthenticationChallenge, nil)
                    return
                }
            }
            completionHandler(.performDefaultHandling, nil)
        }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            parent.close("无法建立安全连接。请核对「加密设置」里的证书、Wi-Fi 和本地网络权限，再重新扫码。")
        }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            parent.close("连接已中断，请重新扫码。")
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { parent.close("请重新连接。") }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, let command = message.body as? String else { return }
            if command == "leave" { parent.close("") }
            UIApplication.shared.isIdleTimerDisabled = command == "live"
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(context.coordinator, name: "yc")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12))
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "yc")
        web.navigationDelegate = nil
        web.stopLoading()
        UIApplication.shared.isIdleTimerDisabled = false
    }
}
