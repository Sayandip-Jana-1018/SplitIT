package expo.modules.homewidget

import android.content.Context
import android.graphics.Color
import android.util.AtomicFile
import java.io.File
import org.json.JSONObject

/**
 * What the widget shows, as the app last said it: the words are written by the app
 * (src/widget/snapshot.ts), so they change with an over-the-air update and always match Home.
 */
internal class Balance(
  /** "You are owed", or what there is to say when there is no balance to show. */
  val label: String,
  /** "₹1,240.00"; null when there is none: signed out, in the demo, or in no group yet. */
  val amount: String?,
  /** When it was last checked with the server: "13 Dec, 3:40 pm". */
  val checked: String?,
  /** Whether there is anyone to add an expense for: not while signed out. */
  val add: Boolean,
  val accent: Int,
  val accent2: Int,
  val pool: Int,
  val ink: Int,
)

/**
 * The balance the widget draws, and whether you hid it. Kept in the app's own files that Android
 * never backs up: restored onto another phone, a widget would show a balance nobody signed in to see.
 */
internal object BalanceStore {
  private const val FILE = "splitit-widget.json"

  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, FILE))

  private fun read(context: Context): JSONObject =
    try {
      JSONObject(String(file(context).readFully(), Charsets.UTF_8))
    } catch (_: Exception) {
      // Nothing kept yet, or it can't be read: as if the app had never said.
      JSONObject()
    }

  private fun write(context: Context, kept: JSONObject) {
    val file = file(context)
    val stream = file.startWrite()
    try {
      stream.write(kept.toString().toByteArray(Charsets.UTF_8))
      file.finishWrite(stream)
    } catch (error: Exception) {
      file.failWrite(stream)
      throw error
    }
  }

  /** Keeps what the app said. False when it is what was there already, so nothing is drawn again. */
  @Synchronized
  fun save(context: Context, balance: String): Boolean {
    val next = JSONObject(balance)
    val kept = read(context)
    if (kept.optJSONObject("balance")?.toString() == next.toString()) return false
    write(context, kept.put("balance", next))
    return true
  }

  fun hidden(context: Context) = read(context).optBoolean("hidden", false)

  @Synchronized
  fun setHidden(context: Context, hidden: Boolean) {
    write(context, read(context).put("hidden", hidden))
  }

  fun balance(context: Context): Balance {
    val kept = read(context).optJSONObject("balance") ?: JSONObject()
    return Balance(
      label = kept.text("label") ?: context.getString(R.string.splitit_widget_first),
      amount = kept.text("amount"),
      checked = kept.text("checked"),
      add = kept.optBoolean("add", false),
      accent = kept.colour("accent") ?: context.getColor(R.color.splitit_widget_accent),
      accent2 = kept.colour("accent2") ?: context.getColor(R.color.splitit_widget_accent2),
      pool = kept.colour("pool") ?: context.getColor(R.color.splitit_widget_pool),
      ink = kept.colour("ink") ?: context.getColor(R.color.splitit_widget_ink),
    )
  }

  /** A word or two, or null: JSON's own null reads as the text "null" otherwise. */
  private fun JSONObject.text(key: String): String? = if (isNull(key)) null else optString(key).takeIf { it.isNotBlank() }

  private fun JSONObject.colour(key: String): Int? =
    try {
      text(key)?.let(Color::parseColor)
    } catch (_: IllegalArgumentException) {
      null
    }
}
