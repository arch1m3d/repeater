# Security

Please report vulnerabilities in private: **Security > Report a vulnerability** on this repository. Do not open a public issue for them, and never include your telemetry passphrase.

Only the latest release gets fixes.

## How it is protected

- The dashboard listens on `127.0.0.1` only, until you switch other devices on. Then it also listens on this computer's private addresses.
- Requests must carry a known `Host`. Changes also need a matching `Origin` and a custom header, which stops other websites and DNS rebinding.
- Other devices pair with a key of 40 random bits, at most ten wrong tries a minute. Each gets its own token in an `HttpOnly`, `SameSite=Strict` cookie; only its hash is stored. They cannot see or change connection settings, and can press buttons only if you allow it.
- The telemetry passphrase never reaches a browser.
- One request sends one action, only from the list the game itself gives.
- Go standard library only. A strict Content Security Policy; layout files are treated as untrusted.

## Known limits

- Traffic to paired devices is plain HTTP. Anyone who can listen to your home network can read it.
- The game's own telemetry service is not encrypted either.
- A pasted passphrase is stored in plain text in your user profile.
- `repeater.exe` is not code-signed. Check it against `SHA256SUMS.txt` or the build attestation, or build it yourself.
