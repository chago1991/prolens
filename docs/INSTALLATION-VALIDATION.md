# Installation validation

Every installer the **ProLens Release** workflow builds is installed and
started on a clean runner of its own platform by the `validate` job, before
any release is drafted. The release job refuses to draft a release when a
platform fails validation, unless a manual run sets `allow-partial`, and
then the release notes say so.

The checks are scripts in `scripts/release-validation/`, which also run on a
developer machine.

| Script                 | Validates                                     |
| ---------------------- | --------------------------------------------- |
| `validate-macos.sh`    | a `.dmg` or a `ProLens.app` (from the `.zip`) |
| `validate-linux.sh`    | an `.AppImage`, a `.deb` or an `.rpm`         |
| `validate-windows.ps1` | the NSIS installer `.exe`                     |

Each prints `PASS`, `FAIL` or `NOTE` per check and exits non-zero when any
check failed. `NOTE` marks what was not tested or not expected (an unsigned
build, no previous release to upgrade from).

## What is checked

| Check                                                      | macOS                                | Windows                                     | Linux                                                    |
| ---------------------------------------------------------- | ------------------------------------ | ------------------------------------------- | -------------------------------------------------------- |
| SHA-256 matches the `.sha256` file                         | ✓                                    | ✓                                           | ✓                                                        |
| Package integrity                                          | `hdiutil verify`                     | installer runs                              | AppImage extracts; `dpkg-deb`/`rpm -qp` metadata         |
| Signature valid, nested binaries signed                    | `codesign --deep --strict`           | Authenticode on every `.exe/.dll/.node`     | GPG signature of the checksums (release job)             |
| Signed by the expected identity, with a timestamp          | Developer ID, secure timestamp       | valid chain, RFC 3161 timestamp             | —                                                        |
| Hardened runtime                                           | ✓                                    | —                                           | —                                                        |
| Notarization stapled, Gatekeeper accepts                   | `stapler`, `spctl` (app and DMG)     | —                                           | —                                                        |
| Metadata                                                   | `Info.plist` id, version             | file version info, uninstall entry          | package fields, AppStream metadata                       |
| Architecture and libraries                                 | —                                    | —                                           | `file`, `ldd` (no missing library)                       |
| Bundled `kubectl`, `helm`, `freelens-k8s-proxy` executable | signed                               | signed                                      | executable                                               |
| Desktop integration                                        | `/Applications` link in the DMG      | Start menu shortcut                         | `.desktop` valid, `prolens://` handler, icons            |
| Clean install                                              | copy to an empty Applications folder | silent per-user install (`/S /currentuser`) | `apt-get install` / `dnf install`, dependencies resolved |
| First launch                                               | ✓                                    | ✓                                           | ✓ (under Xvfb)                                           |
| Uninstall leaves nothing behind                            | ✓                                    | files, uninstall entry, shortcut            | files, desktop file                                      |
| Reinstall after uninstall                                  | —                                    | ✓                                           | ✓                                                        |
| Upgrade from the latest published release                  | —                                    | ✓                                           | `.deb`, `.rpm`                                           |
| Chromium sandbox                                           | —                                    | —                                           | `chrome-sandbox` setuid root where installed             |

**First launch** means: the application is started with a throwaway profile
(`FREELENS_INTEGRATION_TESTING_DIR`, which the application uses instead of
the user's profile) and the DevTools endpoint (`--remote-debugging-port`)
must show the main window's renderer page within `STARTUP_TIMEOUT` seconds
(default 90) while the process is still running.

## Where each platform runs

| Platform        | Runner                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------- |
| macOS arm64     | `macos-26`                                                                                  |
| macOS x64       | `macos-26-intel`                                                                            |
| Windows x64     | `windows-2025` (Windows Server 2025, the Windows 11 base)                                   |
| Windows arm64   | `windows-11-arm`                                                                            |
| Linux x64/arm64 | `ubuntu-24.04` / `ubuntu-24.04-arm`: AppImage and `.deb`; `fedora:latest` container: `.rpm` |

The `.rpm` container runs privileged so that the setuid Chromium sandbox can
start inside it; the package itself is unchanged. Windows 10, Debian and other
distributions are not covered by hosted runners: test them by hand with the
same scripts before a release that changes packaging (see
`RELEASE-CHECKLIST.md`).

## Running locally

```sh
# macOS
EXPECT_SIGNING=developer-id EXPECT_NOTARIZATION=true \
  scripts/release-validation/validate-macos.sh dist/ProLens-<v>-macos-arm64.dmg

# Linux (needs sudo for apt/dnf, and xvfb-run without a display)
scripts/release-validation/validate-linux.sh dist/ProLens-<v>-linux-x64.deb [previous.deb]
```

```powershell
# Windows
.\scripts\release-validation\validate-windows.ps1 -Installer dist\ProLens-<v>-windows-x64.exe -ExpectSigned [-PreviousInstaller old.exe]
```

The scripts install and remove ProLens system-wide on Linux and per user on
Windows: run them in a VM or a disposable machine, not where you use ProLens.
On macOS the app is installed into a temporary folder and the user's ProLens
profile is never touched.

## Not automated

- **SmartScreen and Gatekeeper prompts as a user sees them.** Downloads in CI
  carry no mark of the web or quarantine attribute. The signature,
  notarization and Gatekeeper assessments above are what those prompts
  decide on; a manual check after publishing is in the release checklist.
- **Upgrade on macOS**: replacing the app bundle has no installer logic to
  test.
- **Windows 10** and distributions other than Ubuntu and Fedora.
