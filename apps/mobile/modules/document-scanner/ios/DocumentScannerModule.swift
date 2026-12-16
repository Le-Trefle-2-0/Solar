import ExpoModulesCore
import PDFKit
import UIKit
import VisionKit

/// Where scanned and drawn pages are written: the app's temporary folder, emptied by
/// `clearTemporaryFiles` once a document is sent or viewed (they are identity documents).
private func pagesFolder() throws -> URL {
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent("solar-scanner-pages", isDirectory: true)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  return folder
}

/// An image no larger than `maxSide` points on its longer side, as JPEG in the pages folder.
private func writeJpeg(_ image: UIImage, maxSide: CGFloat, quality: CGFloat) throws -> String {
  let longer = max(image.size.width, image.size.height)
  var output = image
  if longer > maxSide {
    let scale = maxSide / longer
    let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
    let format = UIGraphicsImageRendererFormat.default()
    format.scale = 1
    output = UIGraphicsImageRenderer(size: size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
  }
  guard let data = output.jpegData(compressionQuality: quality) else {
    throw Exception(name: "E_ENCODE", description: "La page n'a pas pu être enregistrée.")
  }
  let url = try pagesFolder().appendingPathComponent("\(UUID().uuidString).jpg")
  try data.write(to: url, options: [.atomic, .completeFileProtection])
  return url.absoluteString
}

/// Receives the system scanner's answer and settles the promise once.
private final class ScanDelegate: NSObject, VNDocumentCameraViewControllerDelegate {
  private var promise: Promise?
  private let maxPages: Int
  private let done: () -> Void

  init(promise: Promise, maxPages: Int, done: @escaping () -> Void) {
    self.promise = promise
    self.maxPages = maxPages
    self.done = done
  }

  private func finish(_ controller: VNDocumentCameraViewController, _ settle: @escaping (Promise) -> Void) {
    guard let promise else { return }
    self.promise = nil
    controller.dismiss(animated: true) {
      settle(promise)
      self.done()
    }
  }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
    // Encoded away from the main thread: a few large pages take a moment
    let images = (0..<min(scan.pageCount, maxPages)).map { scan.imageOfPage(at: $0) }
    finish(controller) { promise in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let pages = try images.map { try writeJpeg($0, maxSide: 2200, quality: 0.72) }
          promise.resolve(["pages": pages])
        } catch {
          promise.reject("E_SCAN", error.localizedDescription)
        }
      }
    }
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    finish(controller) { $0.resolve(nil) }
  }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
    finish(controller) { $0.reject("E_SCAN", error.localizedDescription) }
  }
}

/// Scans paper documents with the system's scanner (edges found, pages straightened), and draws
/// the pages of a PDF as images, so that identity documents are shown inside the app without
/// handing them to another one.
public class DocumentScannerModule: Module {
  private var scanning: ScanDelegate?

  public func definition() -> ModuleDefinition {
    Name("DocumentScanner")

    Function("isScanAvailable") {
      VNDocumentCameraViewController.isSupported
    }

    /// The pages scanned, as JPEG file URLs, or null when the volunteer cancelled.
    AsyncFunction("scan") { (maxPages: Int, promise: Promise) in
      guard VNDocumentCameraViewController.isSupported else {
        promise.reject("E_UNAVAILABLE", "Le scanner de documents n'est pas disponible sur cet appareil.")
        return
      }
      guard self.scanning == nil else {
        promise.reject("E_BUSY", "Un scan est déjà en cours.")
        return
      }
      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("E_NO_SCREEN", "Le scanner n'a pas pu s'ouvrir.")
        return
      }
      let scanner = VNDocumentCameraViewController()
      let delegate = ScanDelegate(promise: promise, maxPages: max(1, maxPages)) { [weak self] in
        self?.scanning = nil
      }
      self.scanning = delegate
      scanner.delegate = delegate
      // A sheet could be swiped away without telling the delegate: the promise would never settle
      scanner.modalPresentationStyle = .fullScreen
      presenter.present(scanner, animated: true)
    }.runOnQueue(.main)

    /// The first pages of a PDF, drawn `width` points wide, as JPEG file URLs.
    AsyncFunction("renderPdf") { (uri: String, width: Double, maxPages: Int) -> [String] in
      guard let url = URL(string: uri), let document = PDFDocument(url: url) else {
        throw Exception(name: "E_PDF", description: "Le document n'a pas pu être ouvert.")
      }
      if document.isLocked {
        throw Exception(name: "E_PDF_LOCKED", description: "Le document est protégé par un mot de passe.")
      }
      var pages: [String] = []
      for index in 0..<min(document.pageCount, max(1, maxPages)) {
        guard let page = document.page(at: index) else { continue }
        let bounds = page.bounds(for: .mediaBox)
        // Rotated pages are drawn upright by the thumbnail
        let rotated = page.rotation % 180 != 0
        let ratio = rotated ? bounds.width / bounds.height : bounds.height / bounds.width
        let size = CGSize(width: width, height: (width * ratio).rounded())
        let image = page.thumbnail(of: size, for: .mediaBox)
        pages.append(try writeJpeg(image, maxSide: max(size.width, size.height) * 2, quality: 0.8))
      }
      return pages
    }

    /// Deletes every page written by `scan` and `renderPdf`.
    Function("clearTemporaryFiles") {
      if let folder = try? pagesFolder() {
        try? FileManager.default.removeItem(at: folder)
      }
    }
  }
}
