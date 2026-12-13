package expo.modules.homewidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews

/**
 * The home-screen widget: Home's accent card, with your balance and Add expense. Tapping the card
 * opens the app; the eye hides the balance, or shows it again, without opening the app.
 *
 * It draws what the app last said (BalanceStore): nothing is fetched from here, so it is as fresh
 * as the last time SplitIT was open, and says when that was. Hidden, the sum isn't sent to the home
 * screen at all, rather than sent and covered.
 */
class BalanceWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { draw(context, manager, it) }
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    draw(context, manager, id)
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == HIDE_OR_SHOW) {
      BalanceStore.setHidden(context, !BalanceStore.hidden(context))
      redraw(context)
      return
    }
    super.onReceive(context, intent)
  }

  companion object {
    private const val HIDE_OR_SHOW = "expo.modules.homewidget.HIDE_OR_SHOW"

    /** Below this height there is room for one row only. */
    private const val ROW_BELOW = 100f
    /** From this height there is room for when it was checked too; a narrow one puts its eye above the words. */
    private const val TALL_FROM = 150f
    private const val NARROW_TALL_FROM = 165f
    /** Narrower than this, a short widget has no eye and the button says "Add". */
    private const val WIDE_FROM = 170f

    /** The sizes drawn ahead for Android 12 and up, which picks the largest that fits as you resize. */
    private val SIZES = listOf(
      SizeOf(110f, 40f),
      SizeOf(WIDE_FROM, 40f),
      SizeOf(110f, ROW_BELOW),
      SizeOf(WIDE_FROM, ROW_BELOW),
      SizeOf(110f, NARROW_TALL_FROM),
      SizeOf(WIDE_FROM, TALL_FROM),
    )

    private class SizeOf(val width: Float, val height: Float)

    private fun component(context: Context) = ComponentName(context, BalanceWidget::class.java)

    /** How many of them are on the home screen. */
    fun placed(context: Context): Int = AppWidgetManager.getInstance(context)?.getAppWidgetIds(component(context))?.size ?: 0

    fun redraw(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      manager.getAppWidgetIds(component(context)).forEach { draw(context, manager, it) }
    }

    private fun draw(context: Context, manager: AppWidgetManager, id: Int) {
      val balance = BalanceStore.balance(context)
      val hidden = BalanceStore.hidden(context)
      val views =
        if (Build.VERSION.SDK_INT >= 31) {
          RemoteViews(SIZES.associate { SizeF(it.width, it.height) to views(context, balance, hidden, it) })
        } else {
          // Upright, a widget is as wide as its least width and as tall as its greatest height.
          val options = manager.getAppWidgetOptions(id)
          // Some home screens say nothing, or 0, until it's resized: then it's the size it is added at.
          fun said(option: String, usual: Int) = options.getInt(option).takeIf { it > 0 } ?: usual
          val width = said(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
          val height = said(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110)
          views(context, balance, hidden, SizeOf(width.toFloat(), height.toFloat()))
        }
      manager.updateAppWidget(id, views)
    }

    private fun views(context: Context, balance: Balance, hidden: Boolean, size: SizeOf): RemoteViews {
      val row = size.height < ROW_BELOW
      val wide = size.width >= WIDE_FROM
      val tall = size.height >= if (wide) TALL_FROM else NARROW_TALL_FROM
      val layout = if (row) R.layout.splitit_widget_row else if (tall) R.layout.splitit_widget else R.layout.splitit_widget_short
      val views = RemoteViews(context.packageName, layout)
      val covered = hidden && balance.amount != null
      val label = if (covered) context.getString(R.string.splitit_widget_hidden) else balance.label

      views.setInt(R.id.splitit_widget_fill, "setColorFilter", balance.accent)
      views.setInt(R.id.splitit_widget_sheen, "setColorFilter", balance.accent2)
      views.setInt(R.id.splitit_widget_pool, "setColorFilter", balance.pool)
      views.setInt(R.id.splitit_widget_rings, "setColorFilter", balance.ink)
      // Only where the whole of them fits: before Android 12 they would show outside a small card's corners.
      views.setViewVisibility(R.id.splitit_widget_rings, if (!row && wide && (tall || Build.VERSION.SDK_INT >= 31)) View.VISIBLE else View.GONE)
      views.setInt(R.id.splitit_widget_add, "setBackgroundResource", if (Color.luminance(balance.ink) > 0.5f) R.drawable.splitit_widget_button_light else R.drawable.splitit_widget_button_dark)
      views.setInt(R.id.splitit_widget_plus, "setColorFilter", balance.ink)

      views.setTextViewText(R.id.splitit_widget_label, label)
      views.setTextColor(R.id.splitit_widget_label, balance.ink)
      views.setTextViewText(R.id.splitit_widget_amount, if (covered) context.getString(R.string.splitit_widget_covered) else balance.amount ?: "")
      views.setTextColor(R.id.splitit_widget_amount, balance.ink)
      views.setViewVisibility(R.id.splitit_widget_amount, if (balance.amount == null) View.GONE else View.VISIBLE)

      // Read as one sentence, so the sum is never heard without what it is.
      val updated = balance.checked?.let { context.getString(R.string.splitit_widget_updated, it) }
      val said = listOfNotNull("SplitIT", label, balance.amount.takeUnless { covered }, updated).joinToString(", ")
      views.setContentDescription(R.id.splitit_widget_card, said)
      views.setOnClickPendingIntent(R.id.splitit_widget_card, Openings.app(context))
      views.setViewVisibility(R.id.splitit_widget_add, if (balance.add) View.VISIBLE else View.GONE)
      views.setOnClickPendingIntent(R.id.splitit_widget_add, Openings.addExpense(context))

      // A narrow card has room for the eye only above its words, and a narrow row has none: there, it's
      // hidden from the app, or by making the widget wider for a moment.
      val above = tall && !wide
      val eye = balance.amount != null && (wide || above)
      views.setViewVisibility(R.id.splitit_widget_eye, if (eye) View.VISIBLE else if (row && wide && balance.add) View.INVISIBLE else View.GONE)
      if (eye) {
        views.setImageViewResource(R.id.splitit_widget_eye, if (hidden) R.drawable.splitit_eye_off else R.drawable.splitit_eye)
        views.setInt(R.id.splitit_widget_eye, "setColorFilter", balance.ink)
        views.setContentDescription(R.id.splitit_widget_eye, context.getString(if (hidden) R.string.splitit_widget_show else R.string.splitit_widget_hide))
        views.setOnClickPendingIntent(R.id.splitit_widget_eye, hideOrShow(context))
      }

      if (!row) {
        views.setTextViewText(R.id.splitit_widget_add_label, context.getString(if (wide) R.string.splitit_widget_add else R.string.splitit_widget_add_short))
        views.setTextColor(R.id.splitit_widget_add_label, balance.ink)
      }
      if (tall) {
        views.setTextViewText(R.id.splitit_widget_note, (if (wide) updated else balance.checked) ?: "")
        views.setTextColor(R.id.splitit_widget_note, balance.ink)
        views.setViewVisibility(R.id.splitit_widget_note, if (balance.checked != null) View.VISIBLE else View.GONE)
        // No sum to show: the coin stands in for it.
        views.setInt(R.id.splitit_widget_coin, "setColorFilter", balance.ink)
        views.setViewVisibility(R.id.splitit_widget_coin, if (balance.amount == null) View.VISIBLE else View.GONE)
        // Said every time: before Android 12, a resized widget keeps the padding it last had.
        val around = 12.px(context)
        views.setViewPadding(R.id.splitit_widget_words, around, (if (eye && above) 34 else 10).px(context), around, 10.px(context))
      }
      return views
    }

    private fun Int.px(context: Context) = (this * context.resources.displayMetrics.density).toInt()

    private fun hideOrShow(context: Context): PendingIntent =
      PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, BalanceWidget::class.java).setAction(HIDE_OR_SHOW),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
  }
}
