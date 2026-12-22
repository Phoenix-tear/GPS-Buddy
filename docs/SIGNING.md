# Signing key

Android installs an update only if it is signed with the same key as the installed app.
If the key is lost or changes, the app must be uninstalled first, and that deletes all journeys.

**Certificate fingerprint (SHA-256, public, safe to share):**

`5c289107661c8a1918a9d128e62e9b459de17371785baeeed5c37f3023a4c6bd`

The build fails if a signed APK has a different fingerprint. Key alias: `gpsbuddy`. Valid until December 2056.

## Files (in the `signing` folder, ignored by git, never commit them)

- `gps-buddy.p12`: the key
- `password.txt`: its password
- `key.base64.txt`: the key as text, for GitHub
- `cert.pem`: the public certificate

Copy the whole folder to a safe, private place.

## GitHub secrets (once)

Open https://github.com/Phoenix-tear/GPS-Buddy/settings/secrets/actions and press **New repository secret**, twice.

| Name | Value |
| --- | --- |
| `SIGNING_KEY_BASE64` | contents of `signing/key.base64.txt` |
| `SIGNING_PASSWORD` | contents of `signing/password.txt` |

Without them, the build publishes only a "TEST BUILD" signed with a temporary key.

The key was made with `scripts/create-signing-key.sh`, which refuses to run when a key exists. Never create a second key.
