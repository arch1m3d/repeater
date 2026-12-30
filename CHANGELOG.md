# Changelog

## 1.2.2

- **Fixed: the touch panel stood still or lagged while the game was in front.** It is now a window of Repeater itself, without a browser. The processor draws it, so a game that fills the graphics card does not hold it up, and it runs a step above the usual priority.
- Touches go straight to the panel instead of through the server.
- `panel.log` in the settings folder shows how fast the panel draws and how often the game sends data.

## 1.2.1

- **Fixed: touching the cockpit took the keyboard from the game or minimised it.** On Windows the cockpit now opens as a touch panel: Repeater's own window takes the touches and never the focus. It also leaves the mouse pointer where it is.
- The touch panel finds the long screen by itself, fills it, stays above the taskbar and closes together with Repeater. It uses Microsoft Edge or Google Chrome for the picture, with a profile of its own.

## 1.2.0

New

- **Cockpit view** for long touch screens, made for 2560 by 720 (Corsair Xeneon Edge). Systems on the left, the passive display in the middle, 20 touch buttons with icons on the right. Six sets of buttons that follow what you do; each button can be changed.
- It opens on the long screen by itself where the browser allows it, or when Repeater starts.
- Passive display: scenes draw themselves as they open, titles decode, marks orbit the rings, a tunnel of hoops during quantum travel, a pulse in the last five seconds, streaks and a green glow while boosting, a sweep in combat, soft clouds behind it all, and a short shake when the ship is hit.

Fixed

- A drawing error no longer smears the picture until the page is loaded again.

## 1.1.2

- A logo for the program, the browser tab and the Home Screen.

## 1.1.1

- A Dismiss button on the full-screen alert.
- Shields and hull: a plainer font for the numbers, without an outline or glow.
- Fixed: numbers with a unit could be cut short in narrow places.

## 1.1.0

New

- Passive display: effects for healing, eating, drinking, oxygen, repair, refuelling, charging and falling shields, touchdown, lift-off and quantum jumps. They can be turned off.
- The red border also flashes when you lose health quickly on foot.
- Dashboard: bars and shield faces show when they are filling up.

Better

- Very wide screens keep the columns of the passive display near the middle.
- Phones: contract and place have their own lines, and lamps and switches are large enough to read.
- On low screens, such as a phone on its side, the dashboard scrolls and no longer shrinks to nothing.

Fixed

- Passive display: long ship, place, contract and destination names no longer run into other text. The labels of the vitals are no longer cut by the ring.
- Centred and right-aligned labels are now exactly centred and flush.
- Dashboard: long names no longer push values out of Quantum travel, Tracked contract, Weapons and Location.

## 1.0.0

First release, for Star Citizen Alpha 5.0 (telemetry schema 5.0.4).

- Dashboard with seven pages, about 50 ready-made instruments and a layout editor with undo.
- Every telemetry field can be shown, and every action the game allows can be a button.
- Passive display: full-screen scenes for flight, combat, landing, quantum travel and on foot, with a master alert for incoming missiles and a red border when your ship is hit.
- Pages and scenes follow what you do in the game.
- Alerts with sound, nine colour sets, two styles, units.
- Phones and tablets in the home network, after pairing.
- Simulated flight to try it without the game.
