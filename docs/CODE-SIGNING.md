# Code signing

ProLens is signed in the **ProLens Release** workflow
(`.github/workflows/prolens-release.yml`), only for release runs (a pushed
`v*` tag, or a manual run naming one). Pull requests and pushes to `main`
never see a signing secret. Every credential is a GitHub Actions secret or
variable of the repository; none is stored in the repository, and the files
that hold keys (`*.p12`, `*.pfx`, `*.p8`, `*.key`, `*.pem`) are git-ignored.

Without credentials the workflow still builds every platform, says in the
release notes what is unsigned, and warns in the run. With the repository
variable `PROLENS_REQUIRE_SIGNING` set to `true`, a release run fails before
building when any platform's credentials are missing.

`docs/signing-credentials.template.env` lists every secret and variable.
Fill a copy **outside the repository** and load it with
`gh secret set -f <file>` (secrets) and `gh variable set -f <file>`
(variables), then delete the copy.

## macOS

| What          | How                                                                                                                                                                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Signature     | Developer ID Application certificate, from `CSC_LINK` (base64 `.p12`) and `CSC_KEY_PASSWORD`. electron-builder signs every nested binary (Electron framework, helpers, node-pty, and the bundled `kubectl`, `helm` and `freelens-k8s-proxy`), then the app, with a secure timestamp. The DMG is signed with the same identity. |
| Runtime       | Hardened runtime, with the exceptions in `freelens/build/entitlements.mac.plist`.                                                                                                                                                                                                                                              |
| Notarization  | `freelens/build/notarize.cjs` (electron-builder `afterSign`) submits the app with `notarytool`, waits, and staples the ticket. `freelens/build/notarize-dmg.sh` then notarizes and staples the DMG. electron-builder's own notarization is turned off (`mac.notarize: false`) so that nothing is submitted twice.              |
| Architectures | Apple Silicon (`macos-26`) and Intel (`macos-26-intel`), each built natively.                                                                                                                                                                                                                                                  |

Notarization credentials, either of:

- **App Store Connect API key** (recommended: no personal Apple ID, revocable):
  `APPLE_API_KEY_P8` (base64 of the `.p8`), `APPLE_API_KEY_ID`,
  `APPLE_API_ISSUER`. The workflow writes the key to a temporary file with
  mode `0600` and deletes it after use.
- **Apple ID**: `APPLEID`, `APPLEIDPASS` (an app-specific password, never the
  account password), `APPLETEAMID`.

### Entitlements

`entitlements.mac.plist` holds only:

- `com.apple.security.cs.allow-jit`: V8 compiles JavaScript at runtime.
- `com.apple.security.cs.disable-library-validation`: required for the
  ad-hoc signed builds made without a certificate, whose framework and native
  modules carry no team identifier. For Developer ID builds every library is
  signed by the same team, so it could be dropped; do that only together with
  a launch test of a signed build, in a separate entitlements file for the
  signed build.

ProLens does not use the App Sandbox, so it has no `com.apple.security.network.*`
keys, which only apply inside the sandbox.

### Verifying a macOS build by hand

```sh
codesign --verify --deep --strict --verbose=2 ProLens.app
codesign -dv --verbose=4 ProLens.app        # Authority=Developer ID Application, flags include runtime, Timestamp=
xcrun stapler validate ProLens.app
xcrun stapler validate ProLens-<version>-macos-<arch>.dmg
spctl --assess --type execute --verbose=4 ProLens.app
spctl --assess --type open --context context:primary-signature ProLens-<version>-macos-<arch>.dmg
```

`scripts/release-validation/validate-macos.sh` runs all of them.

## Windows

| What                 | How                                                                                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preferred: Azure     | Azure Trusted Signing (Artifact Signing), through `azure/artifact-signing-action`. Secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`; variables `AZURE_ENDPOINT`, `AZURE_CODE_SIGNING_NAME`, `AZURE_CERT_PROFILE_NAME`. |
| Alternative: PFX     | An Authenticode code signing certificate as `WIN_CSC_LINK` (base64 `.pfx`) and `WIN_CSC_KEY_PASSWORD`, used by electron-builder with the options under `win.signtoolOptions`. Used only when Azure is not configured.                     |
| Digest and timestamp | SHA-256 only, with an RFC 3161 timestamp (Microsoft's for Azure, DigiCert's for a PFX), so signatures stay valid after the certificate expires.                                                                                           |
| What is signed       | The app is packed first, every `.exe`, `.dll` and `.node` inside it is signed (node-pty's ConPTY keeps Microsoft's signature), then the NSIS installer is made from the signed files and signed itself.                                   |
| Architectures        | x64 (`windows-2025`) and ARM64 (`windows-11-arm`), each built natively.                                                                                                                                                                   |

Publisher identity: the signature shows the subject of the certificate, and
`ProLens.exe` carries the product name, version, company and copyright from
`freelens/package.json` (`productName`, `version`, `author`, `copyright`).
The installer registers the same publisher in _Apps & features_.

**Uninstaller.** NSIS generates `Uninstall ProLens.exe` while it builds the
installer, so it is signed only when electron-builder itself signs: with a
PFX it is; with Azure Trusted Signing through the action it is not, because
the action signs the finished installer from outside. It runs without
elevation for a per-user install. To sign it with Azure too, move the
installer step to electron-builder's own Azure signing
(`win.azureSignOptions`, with the same secrets), and test that with the
Azure account. `validate-windows.ps1` reports the uninstaller's signature
separately.

**SmartScreen.** A valid signature removes the "unknown publisher" warning.
SmartScreen also weighs the reputation of the certificate: a new certificate
can still show a warning until it has built reputation from downloads. Azure
Trusted Signing certificates and EV certificates start with more reputation
than a new OV certificate. Nothing in the build tries to hide or bypass the
warning.

Verifying by hand (PowerShell):

```powershell
Get-AuthenticodeSignature .\ProLens-<version>-windows-x64.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
signtool verify /pa /v .\ProLens-<version>-windows-x64.exe
```

## Linux

Linux packages are not signed individually. The release carries
`ProLens-<version>-SHA256SUMS.txt`, and with `GPG_PRIVATE_KEY` (base64 of an
ASCII-armored secret key) and `GPG_PASSPHRASE` the release job adds a
detached signature, `ProLens-<version>-SHA256SUMS.txt.asc`. One signature
covers every file of the release, the macOS and Windows installers included.
ProLens has no APT or RPM repository, so there is no repository signing.

Publish the public key where users find it (the README, a key server) and
keep its fingerprint in the release notes template. Users verify with:

```sh
gpg --import prolens-release-key.asc
gpg --verify ProLens-<version>-SHA256SUMS.txt.asc ProLens-<version>-SHA256SUMS.txt
sha256sum --check --ignore-missing ProLens-<version>-SHA256SUMS.txt
```

Every release also has a build provenance attestation
(`gh attestation verify <file> --repo chago1991/prolens`).

### Package names

The `.deb` and `.rpm` packages are named `prolens`. The `name` of
`freelens/package.json` is `freelens`, which electron-builder would otherwise
use, and a ProLens package of that name replaces an installed Freelens.

- **deb**: the package declares `Replaces: freelens`, so it takes over the
  `/opt/ProLens` files of a ProLens package installed under the old name. It
  removes nothing; a real Freelens package shares no file with ProLens.
- **rpm**: rpm cannot take files over from a package of another name. To
  upgrade from a ProLens package named `freelens`, remove it first, after
  checking that it is ProLens: `rpm -qi freelens | grep -i prolens`, then
  `sudo dnf remove freelens`.

### Chromium sandbox

The `.deb` and `.rpm` keep the Chromium sandbox: the post-install script makes
`chrome-sandbox` setuid root only where unprivileged user namespaces are
missing, and the `.deb` installs an AppArmor profile for systems that restrict
them (Ubuntu 24.04 and later).

The **AppImage** starts with `--no-sandbox` (`appImage.executableArgs` in
`freelens/electron-builder.yml`): an AppImage cannot ship a setuid helper,
and on systems that restrict user namespaces Chromium cannot start without
it. That weakens the renderer's isolation. Recommend the `.deb` or `.rpm`
where they apply. The AppImage needs FUSE 2 (`libfuse2`, `libfuse2t64` on
Ubuntu 24.04) to mount, or `--appimage-extract-and-run`.

## What you need to provide

| Platform | Account or certificate                                                                                                                                                                                     | Secrets / variables                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS    | Apple Developer Program membership; a **Developer ID Application** certificate exported with its private key as `.p12`                                                                                     | `CSC_LINK`, `CSC_KEY_PASSWORD`                                                                                                                |
| macOS    | An **App Store Connect API key** with the Developer role (Users and Access → Integrations), or an Apple ID with an app-specific password                                                                   | `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, or `APPLEID`, `APPLEIDPASS`, `APPLETEAMID`                                        |
| Windows  | An **Azure Trusted Signing** account with an identity-validated certificate profile, and an app registration with the _Trusted Signing Certificate Profile Signer_ role (check eligibility with Microsoft) | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`; variables `AZURE_ENDPOINT`, `AZURE_CODE_SIGNING_NAME`, `AZURE_CERT_PROFILE_NAME` |
| Windows  | Or an OV/EV **Authenticode code signing certificate** from a public CA, as a `.pfx` (an EV certificate on a hardware token cannot be exported; use Azure or a cloud HSM for EV)                            | `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                                                                                                        |
| Linux    | A **GPG signing key** for releases (a dedicated key, with a passphrase)                                                                                                                                    | `GPG_PRIVATE_KEY`, `GPG_PASSPHRASE`                                                                                                           |
| All      | Optional: refuse unsigned releases                                                                                                                                                                         | variable `PROLENS_REQUIRE_SIGNING=true`                                                                                                       |

Self-signed certificates are never used for public releases: they would not
remove any warning, only change its text.
