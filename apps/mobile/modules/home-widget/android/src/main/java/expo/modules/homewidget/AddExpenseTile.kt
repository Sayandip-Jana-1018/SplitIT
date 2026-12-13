package expo.modules.homewidget

import android.annotation.SuppressLint
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * The Quick Settings tile: pull down from the top of any app, tap it, and SplitIT opens on a new
 * expense. It shows no balance, so it's safe on a locked phone, where it asks you to unlock first.
 */
class AddExpenseTile : TileService() {
  override fun onStartListening() {
    // A button, not a switch: never shown as on.
    val tile = qsTile ?: return
    tile.state = Tile.STATE_INACTIVE
    tile.updateTile()
  }

  override fun onClick() {
    if (isLocked) unlockAndRun(::open) else open()
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  private fun open() {
    if (Build.VERSION.SDK_INT >= 34) {
      startActivityAndCollapse(Openings.addExpense(this))
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(Openings.addExpenseIntent(this))
    }
  }
}
