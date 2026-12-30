# Guide

How to use Repeater, in more detail than the README.

## Start

1. In the game, open **Options > Comms, FOIP, VR & Head Tracking** and scroll to the end.
   - **Game Telemetry**: Yes
   - **Game Telemetry Actions**: Yes, if you want working buttons
   - **Game Telemetry Debug Info**: Yes, if you want FPS, ping and server data
2. Double-click `repeater.exe`. A small window opens, and the dashboard opens in your browser at `http://127.0.0.1:8742`.
3. Drag the browser window to your second screen and press **Full screen**.

Repeater looks for the telemetry passphrase in your game folder. If it does not find it, click **Game Telemetry Passphrase** in the game to copy it, and paste it into the dashboard.

No game running? Press **Fly the demo** for a simulated five-minute flight. It is the quickest way to build a layout.

Needs Star Citizen Alpha 5.0 or later. StarDeck and other telemetry apps can run at the same time.

## Make it yours

Press **Edit layout**.

- Drag a widget to move it, pull its corner to resize it. Whatever it covers moves down.
- **Add widget** has about 50 ready-made instruments, and a "Build your own" group: number, dial, bars, strip chart, list, lamps, buttons, clock, note.
- Every widget can show any field, with its own unit, decimals, scale, limits, title, colour and text size.
- With nothing selected, the side panel changes the page: its name, its rows, and when it shows by itself (flying, guns mode, quantum travel, on foot, mining and so on).
- **Open in its own window** pins one page to a window, for a third or fourth screen.
- Ctrl+Z and Ctrl+Y undo and redo. Arrow keys move, Shift and arrows resize, Delete removes.

**Settings** has two styles (hologram and plain) and nine colour sets with every colour changeable, units, alerts with sound, phones and tablets, and saving or loading the layout as a file.

Layouts save by themselves. Repeater also keeps up to ten older copies, at most one per hour.

## Passive display

**Passive display** in the top bar opens a second window that you only look at, also at `http://127.0.0.1:8742/display.html`. It has no buttons for the game.

- The scene follows the game: flight, combat, landing, quantum travel with the time to arrival, on foot, standby.
- An incoming missile takes over the whole screen in pulsing red, with your decoys, shields and hull. **Dismiss** puts it away on that screen: the alert stays as a line at the top, without sound, until the warning ends. The next warning fills the screen again. Any alert can do this: **Settings > Alerts > Edit > Take over the whole passive display**.
- When your ship is hit, the border of the screen flashes red, and the side the hit came from glows. It also flashes when you lose health quickly on foot. Arrivals, contract steps, payments, CrimeStat and armistice zones are announced for a few seconds.
- **Effects** show what changes: healing, eating and drinking, oxygen, repair and refuelling on the ground, shields that charge, fill up or fall, touchdown, lift-off, and the start and end of a quantum jump. A sign under the title says what and how much.
- Move the mouse for its settings: fixed scene, flash strength, sound, announcements, flash when hit, effects, hidden balance, test alert, full screen. Double-click also toggles full screen.
- Browsers allow sound only after a click, so click the window once.
- It opens by itself with Repeater if you turn that on in **Settings > Connection**.

The full-screen alert pulses about once a second, well below the three flashes a second that can trigger photosensitive epilepsy. "Gentle" and "Edges only" are calmer still. The red border flashes at most one and a half times a second, and not on top of the full-screen alert.

The game sends levels and not events, so Repeater finds the effects by comparing: "Healing" is health that goes up. Very small changes, a new body after death and a change of ship are left out. With "reduce motion" set in Windows, nothing moves and only the signs and a soft light remain.

## Cockpit view

For a long touch screen such as the Corsair Xeneon Edge. Click **Cockpit** in the top bar. On Windows it opens on the long screen as a **touch panel**, and touching it does not take the keyboard or the mouse from the game.

- The screen must be at least three times as wide as high, and not your main one. Without such a screen the cockpit opens as a normal browser window, and touching that does take the focus.
- The touch panel uses WebView2, which is part of Windows 11 and comes with Edge on Windows 10.
- Does it lag? Look at `panel.log` in the settings folder (`%APPDATA%\Repeater`). Few pictures a second mean the computer is too busy. Few times data a second mean the game sends less.
- To close it, touch the middle and press **Close panel**. It also closes with Repeater.
- In the settings at the bottom, touch a list to go to its next entry.
- **Buttons** come in six sets. The set changes when what you do changes. A set that you open by hand stays until then.
- A lit button is on, stripes mean it is moving, a faint one is not offered by the game right now. **Hold** means press for a second.
- **Change a button:** touch the pencil, touch the button, choose an action. "Original" brings the first one back. The touch panel and your normal browser each keep their own.
- Settings for the scenes, the alert and the sound appear when you touch the middle.
- Settings, Connection can open this view when Repeater starts.

## Buttons

One press sends one action, and only one the game itself lists as allowed. Eject, self destruct and the other actions that are hard to undo need a press of just over a second.

There are no macros, and alerts cannot press anything. That is deliberate: RSI's developer terms require that a player starts each action.

## Phones and tablets

Open **Settings > Other devices**, switch it on, and scan the code with the phone's camera. The code opens the passive display or the dashboard, as you choose. The phone must be in the same Wi-Fi, and stays paired.

If the page does not load, allow Repeater for private networks in the Windows firewall. A browser may not keep a phone awake over an unencrypted connection, so set the phone's own screen timeout.

Other devices get in only after they scan the pairing code. They can only watch until you allow buttons for them.

This connection is not encrypted. Use it only on a network you trust. When Windows asks about the firewall, allow private networks only. RSI's terms want telemetry kept on your own device and its local peripherals, so keep this to your own devices.

## Your data

Repeater talks to the game on your computer and to your browser. It has no account, no server and no statistics, and it records nothing from the game to disk.

Settings and layouts are in `%APPDATA%\Repeater`. A passphrase you paste is stored there in plain text in `config.json`, as the game does in its own files. Delete the folder to remove everything.

## When something is off

| You see | Do this |
|---|---|
| Game not found | Turn on Game Telemetry in the game. If you changed its port, enter the address in Settings > Connection. |
| Passphrase needed | Copy the passphrase from the game again. After Regenerate, the old one stops working. |
| Buttons are only outlined | Turn on Game Telemetry Actions. Repeater notices within 15 seconds. |
| FPS and server fields show – | Turn on Game Telemetry Debug Info. |
| Hydrogen and boost show – | You are not in the pilot's seat. The game does not send them there. |
| Force feedback shows – | The game does not send it yet in 5.0. |
| Port is taken | Start `repeater.exe -port 8750`. |

The game sends no pitch or roll. The flight display shows the climb angle, worked out from speed and vertical speed.

## After a game patch

CIG may change the telemetry in any patch. Repeater reads CIG's own schema files when it starts, so new fields need no new code:

1. Download the new SDK from <https://github.com/cig-oss/starcitizen-sdk/releases>.
2. Start `repeater.exe -proto <SDK folder>\crates\sc-telemetry-proto\proto`.

New fields then show up under "Raw fields" in the field picker. Settings > Connection tells you when the game sends fields the schema does not know.
