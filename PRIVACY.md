# Privacy

**What it reads.** The telemetry your own Star Citizen client offers on your computer: ship, character, location, tracked contract, aUEC balance, player name, performance and server statistics. It does not read other players' data; the game does not send any.

**Where it goes.** To the browser on your computer. If you turn on other devices, also to the devices in your home network that you paired. That connection is not encrypted. Nothing goes to the author, to RSI or to anyone else. There is no account, no analytics and no update check.

**What is stored.** In `%APPDATA%\Repeater`: your settings, your layouts and up to ten older layouts, the telemetry passphrase if you paste one (plain text), the pairing key, and a hash for each paired device. The touch panel keeps its web view's files in the folder `webview` and a short technical log in `panel.log` there. Telemetry itself is never written to disk. It stays in memory until you close Repeater.

**To find the passphrase,** Repeater reads `user.cfg` and your profile's `attributes.xml` in the game folder. It changes nothing there.

**To delete everything,** close Repeater and delete that folder.

**Questions.** Open an issue. For anything you do not want to post in public, use "Report a vulnerability" on the repository's Security page.
