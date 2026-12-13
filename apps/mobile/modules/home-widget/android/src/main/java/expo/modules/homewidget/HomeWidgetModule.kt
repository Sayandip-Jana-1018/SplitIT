package expo.modules.homewidget

import android.app.StatusBarManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.graphics.drawable.Icon
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The app's side of the widget and the tile: what they show, whether it's hidden, and adding them. */
class HomeWidgetModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HomeWidget")

    Function("save") { balance: String ->
      if (BalanceStore.save(context, balance)) BalanceWidget.redraw(context)
    }

    Function("setHidden") { hidden: Boolean ->
      BalanceStore.setHidden(context, hidden)
      BalanceWidget.redraw(context)
    }

    Function("status") {
      mapOf(
        "placed" to BalanceWidget.placed(context),
        "hidden" to BalanceStore.hidden(context),
        "canPlace" to (Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(context)?.isRequestPinAppWidgetSupported == true),
        "canAddTile" to (Build.VERSION.SDK_INT >= 33),
      )
    }

    // Asks the home screen to place one: Android shows its own sheet, with Cancel and Add.
    Function("place") {
      if (Build.VERSION.SDK_INT < 26) return@Function false
      AppWidgetManager.getInstance(context)?.requestPinAppWidget(ComponentName(context, BalanceWidget::class.java), null, null) == true
    }

    // Asks Android to add the tile to Quick Settings; answers "added", "already" or "no".
    AsyncFunction("addTile") { promise: Promise ->
      val bar = if (Build.VERSION.SDK_INT >= 33) context.getSystemService(StatusBarManager::class.java) else null
      if (Build.VERSION.SDK_INT < 33 || bar == null) {
        promise.resolve("no")
        return@AsyncFunction
      }
      bar.requestAddTileService(
        ComponentName(context, AddExpenseTile::class.java),
        context.getString(R.string.splitit_tile_name),
        Icon.createWithResource(context, R.drawable.splitit_tile),
        context.mainExecutor,
      ) { answer ->
        promise.resolve(
          when (answer) {
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "already"
            else -> "no"
          },
        )
      }
    }
  }
}
