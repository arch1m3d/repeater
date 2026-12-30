<p align="center"><img src="docs/images/quantum.webp" width="100%" alt="The passive display during quantum travel: star streaks, the destination and a countdown to arrival"></p>

# <img src="assets/logo.svg" width="40" align="center" alt=""> Repeater

**A second screen for Star Citizen.** Live ship and pilot data from the game's official telemetry, on another monitor, a tablet or your phone.

In a cockpit, a repeater is an instrument that shows a second copy of what the main one reads.

> This project is unofficial and independent. It is neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games.

## Three views

**The passive display** is made to be looked at. It fills the screen and changes with what you do: flight, combat, landing, quantum travel, on foot. It shows when you heal, repair, refuel or lose a shield. The border flashes red when your ship is hit, and an incoming missile takes over everything.

| | |
|---|---|
| ![Missile alert across the whole screen](docs/images/display-missile.webp) | ![Combat: shield faces, hull, weapons and decoys](docs/images/display-combat.webp) |
| ![Landing: height above ground, gear and doors](docs/images/display-landing.webp) | ![Quantum travel: destination and countdown](docs/images/display-quantum.webp) |
| ![Flight: speed ring, altitude, shields and fuel](docs/images/display-flight.webp) | ![On foot, healing: heart rate, vitals and surroundings](docs/images/display-foot.webp) |

**The cockpit** is for a long touch screen such as the Corsair Xeneon Edge: systems on the left, the live display in the middle, 20 buttons on the right that follow what you do.

![The cockpit view in flight](docs/images/cockpit-flight.webp)
![The cockpit view in quantum travel](docs/images/cockpit-quantum.webp)

**The dashboard** is yours to build. Seven pages to start with, about 50 ready-made instruments, and buttons for the actions the game allows.

| | |
|---|---|
| ![The Flight page of the dashboard](docs/images/dashboard-flight.webp) | ![The layout editor](docs/images/editor.webp) |

All of them run on phones and tablets in your home network too.

<p align="center"><img src="docs/images/phone-quantum.webp" width="260" alt="Quantum travel on a phone"> <img src="docs/images/phone-missile.webp" width="260" alt="Missile alert on a phone"></p>

*All pictures show the built-in simulated flight.*

## Start

You need Windows 10 or 11 and Star Citizen Alpha 5.0 or later.

1. Download the zip from **Releases** and unpack it.
2. In the game, open **Options > Comms, FOIP, VR & Head Tracking** and scroll to the end. Turn on **Game Telemetry**. Turn on **Game Telemetry Actions** for working buttons and **Game Telemetry Debug Info** for FPS and server data.
3. Double-click `repeater.exe`. The dashboard opens in your browser. Click **Passive display** for the other view.

There is nothing to install. The program is not signed, so Windows may ask before it runs. You can check it against `SHA256SUMS.txt`, verify the build with `gh attestation verify <zip> --repo <owner>/<repo>`, or [build it yourself](#build).

No game at hand? Press **Fly the demo** for a simulated five-minute flight.

More in the [guide](docs/GUIDE.md): layouts, alerts, phones, problems, and what to do after a game patch.

## What it does and does not do

- Shows every field of the telemetry, about 20 times a second.
- Sends one action for one press, only from the list the game accepts. No macros, no automation.
- Cannot show targets, radar contacts, scan results or kills, because the game does not send them.
- Does not read the game's memory and does not change its files.
- The missile alert is the ship's own warning lamp. The game gives no distance or direction.

**Photosensitivity:** the full-screen alert pulses red about once a second. That is below the three flashes a second considered risky, and it can be set to "Gentle" or "Edges only".

## Your data

It stays on your computer and on the devices you pair. No account, no server, no analytics. Details in [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

## Build

Go 1.24 or later, nothing else. There are no third-party Go packages.

```
go test ./...
go build -o repeater.exe .
```

`scripts/package.sh` makes the release zip.

The telemetry client, the protobuf decoder and the web server use only Go's standard library. The decoder reads CIG's `.proto` files at start, so new fields after a patch need a new schema file and not new code.

## Help

Open an issue. Please hide your name and balance in screenshots, and never post your passphrase.

## Licence

Repeater's own code is MIT. The telemetry schema and a few adapted lists come from Cloud Imperium Games under the Star Citizen Developer Terms, which allow **free, non-commercial use only**. That applies to the program as a whole. See [NOTICE.md](NOTICE.md).

No game artwork, logos or ship models are used. The interface is original.
