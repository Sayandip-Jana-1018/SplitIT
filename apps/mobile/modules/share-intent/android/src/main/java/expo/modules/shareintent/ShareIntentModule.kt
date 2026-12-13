package expo.modules.shareintent

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What another app shared to SplitIT: a payment message (text) or a screenshot or bill (an image).
 * The app reads the share that opened it once, at start (takeInitial), and hears shares that arrive
 * while it is open (onShare). Text is capped; an image is handed over as the content:// address the
 * sharing app granted, never copied here.
 *
 * And the other way: a picture SplitIT made (a trip's recap), sent to the app you pick (sendPicture).
 */
class ShareIntentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShareIntent")

    Events("onShare")

    // The share the app was opened with, once: the intent is then made an ordinary launch, so a
    // reload doesn't add the same payment again.
    Function("takeInitial") {
      val activity = appContext.currentActivity ?: return@Function null
      val shared = read(activity.intent) ?: return@Function null
      activity.intent = Intent(Intent.ACTION_MAIN)
      shared
    }

    // Opens Android's share sheet with one PNG. The app picked may read that one file and nothing else.
    Function("sendPicture") { uri: String ->
      val activity = appContext.currentActivity ?: return@Function false
      val picture = Uri.parse(uri)
      val send =
        Intent(Intent.ACTION_SEND)
          .setType("image/png")
          .putExtra(Intent.EXTRA_STREAM, picture)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      // The sheet shows the picture itself, and passes the permission on, only from here.
      send.clipData = ClipData.newRawUri(null, picture)
      // Not to SplitIT itself, which takes shared pictures as bills to scan.
      val sheet = Intent.createChooser(send, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(activity.componentName))
      activity.startActivity(sheet)
      true
    }

    OnNewIntent { intent ->
      val shared = read(intent)
      if (shared != null) {
        sendEvent("onShare", shared)
      }
    }
  }

  private fun read(intent: Intent?): Map<String, Any?>? {
    if (intent == null || intent.action != Intent.ACTION_SEND) return null
    val type = intent.type ?: return null
    if (type.startsWith("text/")) {
      val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return null
      return mapOf("kind" to "text", "text" to text.take(2000))
    }
    if (type.startsWith("image/")) {
      val uri: Uri? =
        if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        }
      return uri?.let { mapOf("kind" to "image", "uri" to it.toString(), "mimeType" to type) }
    }
    return null
  }
}
