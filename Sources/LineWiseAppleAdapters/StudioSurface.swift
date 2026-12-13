#if os(iOS) && canImport(WebKit)
  import SwiftUI
  import UIKit
  import WebKit

  /// The same self-contained reader runs in a browser and inside the phone
  /// app. Only the signed, bundled page can call the plan import handler.
  @available(iOS 17.0, *)
  @MainActor
  public struct LineWiseStudioView: UIViewRepresentable {
    let page: URL
    let model: LineWiseExperienceViewModel

    public init(page: URL, model: LineWiseExperienceViewModel) {
      self.page = page
      self.model = model
    }

    public func makeCoordinator() -> Coordinator {
      Coordinator(page: page, model: model)
    }

    public func makeUIView(context: Context) -> WKWebView {
      let config = WKWebViewConfiguration()
      config.userContentController.addScriptMessageHandler(
        context.coordinator, contentWorld: .page, name: "linewise"
      )
      let web = WKWebView(frame: .zero, configuration: config)
      web.navigationDelegate = context.coordinator
      web.scrollView.contentInsetAdjustmentBehavior = .never
      web.scrollView.bounces = false
      web.isOpaque = false
      web.backgroundColor = .black
      web.loadFileURL(page, allowingReadAccessTo: page)
      return web
    }

    public func updateUIView(_ view: WKWebView, context: Context) {}

    public static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
      view.configuration.userContentController.removeScriptMessageHandler(
        forName: "linewise", contentWorld: .page
      )
      view.navigationDelegate = nil
      view.stopLoading()
      coordinator.removeTemporaryFile()
    }

    @MainActor
    public final class Coordinator: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate,
      WKDownloadDelegate, UIDocumentPickerDelegate
    {
      private var pending: URL?
      let page: URL
      let model: LineWiseExperienceViewModel
      init(page: URL, model: LineWiseExperienceViewModel) {
        self.page = page
        self.model = model
      }

      public func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
      ) {
        let destination = navigationAction.request.url
        if navigationAction.shouldPerformDownload, destination?.scheme == "blob",
          navigationAction.sourceFrame.isMainFrame, webView.url == page, pending == nil
        {
          decisionHandler(.download)
        } else {
          decisionHandler(destination == page ? .allow : .cancel)
        }
      }

      public func webView(
        _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
      ) {
        download.delegate = self
      }

      public func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse,
        suggestedFilename: String, completionHandler: @escaping @MainActor @Sendable (URL?) -> Void
      ) {
        // Do not use page-supplied strings as native paths.
        let ext = (suggestedFilename as NSString).pathExtension.lowercased()
        guard pending == nil, ["json", "png", "mp4", "webm"].contains(ext) else {
          completionHandler(nil)
          return
        }
        let url = FileManager.default.temporaryDirectory
          .appendingPathComponent("Linewise-\(UUID().uuidString)").appendingPathExtension(ext)
        pending = url
        completionHandler(url)
      }

      public func downloadDidFinish(_ download: WKDownload) {
        guard let file = pending,
          let root = download.webView?.window?.rootViewController,
          root.presentedViewController == nil
        else {
          removeTemporaryFile()
          return
        }
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        picker.delegate = self
        root.present(picker, animated: true)
      }

      public func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?)
      {
        removeTemporaryFile()
      }

      public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        removeTemporaryFile()
      }

      public func documentPicker(
        _ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]
      ) {
        removeTemporaryFile()
      }

      fileprivate func removeTemporaryFile() {
        if let pending { try? FileManager.default.removeItem(at: pending) }
        pending = nil
      }

      public func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
      ) {
        guard message.name == "linewise", message.frameInfo.isMainFrame,
          message.webView?.url == page, let text = message.body as? String,
          text.utf8.count <= 512_000
        else {
          replyHandler(nil, "无法读取预演。")
          return
        }
        model.refreshFromPersistence()
        guard model.issue == nil, model.importStudioPlan(Data(text.utf8)) else {
          replyHandler(nil, model.issue?.message ?? "导入失败。")
          return
        }
        replyHandler(true, nil)
      }
    }
  }
#endif
