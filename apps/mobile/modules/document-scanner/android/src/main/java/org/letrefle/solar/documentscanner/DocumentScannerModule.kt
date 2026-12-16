package org.letrefle.solar.documentscanner

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

private const val SCAN_REQUEST = 0x5c4e

/**
 * Scans paper documents with Google's document scanner (Play services: edges found, pages
 * straightened, no camera permission for the app), and draws the pages of a PDF as images, so that
 * identity documents are shown inside the app without handing them to another one.
 */
class DocumentScannerModule : Module() {
  private var pending: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("E_NO_CONTEXT", "Solar n'est pas prêt.", null)

  /** The app's cache folder for pages, emptied by clearTemporaryFiles (identity documents) */
  private fun pagesFolder(): File = File(context.cacheDir, "solar-scanner-pages").apply { mkdirs() }

  private fun newPage(): File = File(pagesFolder(), "${UUID.randomUUID()}.jpg")

  override fun definition() = ModuleDefinition {
    Name("DocumentScanner")

    // Google Play services decide when the scanner opens; without them, scan() says so
    Function("isScanAvailable") { true }

    /** The pages scanned, as JPEG file URIs, or null when the volunteer cancelled. */
    AsyncFunction("scan") { maxPages: Int, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("E_NO_SCREEN", "Le scanner n'a pas pu s'ouvrir.", null)
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject("E_BUSY", "Un scan est déjà en cours.", null)
        return@AsyncFunction
      }
      val options = GmsDocumentScannerOptions.Builder()
        .setGalleryImportAllowed(true)
        .setPageLimit(maxPages.coerceIn(1, 20))
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .build()
      pending = promise
      GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
        .addOnSuccessListener { sender ->
          try {
            activity.startIntentSenderForResult(sender, SCAN_REQUEST, null, 0, 0, 0)
          } catch (e: Exception) {
            pending = null
            promise.reject("E_SCAN", "Le scanner n'a pas pu s'ouvrir.", e)
          }
        }
        .addOnFailureListener { e ->
          pending = null
          promise.reject("E_UNAVAILABLE", "Le scanner de documents n'est pas disponible sur cet appareil (services Google Play).", e)
        }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != SCAN_REQUEST) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.resolve(null)
        return@OnActivityResult
      }
      try {
        val result = GmsDocumentScanningResult.fromActivityResultIntent(payload.data)
        // Copied into the app's own folder, as files: the scanner's URIs may not stay readable
        val pages = result?.pages.orEmpty().map { page ->
          val file = newPage()
          context.contentResolver.openInputStream(page.imageUri).use { input ->
            requireNotNull(input) { "page unreadable" }
            FileOutputStream(file).use { input.copyTo(it) }
          }
          Uri.fromFile(file).toString()
        }
        promise.resolve(mapOf("pages" to pages))
      } catch (e: Exception) {
        promise.reject("E_SCAN", "Les pages scannées n'ont pas pu être enregistrées.", e)
      }
    }

    /** The first pages of a PDF, drawn `width` dp wide, as JPEG file URIs. */
    AsyncFunction("renderPdf") { uri: String, width: Double, maxPages: Int ->
      val path = Uri.parse(uri).path ?: throw CodedException("E_PDF", "Le document n'a pas pu être ouvert.", null)
      val density = context.resources.displayMetrics.density
      val pixels = (width * density).toInt().coerceIn(200, 2400)
      try {
        ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
          PdfRenderer(descriptor).use { renderer ->
            (0 until minOf(renderer.pageCount, maxPages.coerceAtLeast(1))).map { index ->
              renderer.openPage(index).use { page ->
                val height = (pixels.toFloat() * page.height / page.width).toInt().coerceAtLeast(1)
                val bitmap = Bitmap.createBitmap(pixels, height, Bitmap.Config.ARGB_8888)
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val file = newPage()
                FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
                bitmap.recycle()
                Uri.fromFile(file).toString()
              }
            }
          }
        }
      } catch (e: SecurityException) {
        throw CodedException("E_PDF_LOCKED", "Le document est protégé par un mot de passe.", e)
      } catch (e: CodedException) {
        throw e
      } catch (e: Exception) {
        throw CodedException("E_PDF", "Le document n'a pas pu être ouvert.", e)
      }
    }

    /** Deletes every page written by scan and renderPdf. */
    Function("clearTemporaryFiles") {
      File(context.cacheDir, "solar-scanner-pages").deleteRecursively()
    }
  }
}
