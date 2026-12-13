package expo.modules.homewidget

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/** Where a tap on the widget or the tile goes. */
internal object Openings {
  private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

  /** A new expense, by the app's own link (src/app/add.tsx). */
  fun addExpenseIntent(context: Context): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse("splitit://add")).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  fun addExpense(context: Context): PendingIntent = PendingIntent.getActivity(context, 1, addExpenseIntent(context), FLAGS)

  /** The app as its icon opens it: where you left it, or Home. */
  fun app(context: Context): PendingIntent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: addExpenseIntent(context)
    return PendingIntent.getActivity(context, 2, launch, FLAGS)
  }
}
