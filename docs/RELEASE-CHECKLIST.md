# Release checklist

The workflow and the tagging steps are in `docs/prolens/releasing.md`. The
workflow only ever creates a **draft**; publishing is a manual step.

## Before tagging

- [ ] `freelens/package.json`, `CHANGELOG.md`, `RELEASE_NOTES.md` and
  `freelens/build/metainfo.xml` name the same version.
- [ ] **ProLens Release** passed on `main` for the commit to tag, the
  `validate` jobs included.
- [ ] Signing credentials are set (`docs/CODE-SIGNING.md`) and, for a public
  release, the repository variable `PROLENS_REQUIRE_SIGNING` is `true`.
- [ ] Certificates are not about to expire (Developer ID, Authenticode,
  GPG key).
- [ ] If packaging changed (electron-builder config, entitlements, installer
  scripts), the installers were also tested by hand on Windows 10 and on
  Debian (`docs/INSTALLATION-VALIDATION.md`).

## The release run

Mandatory, enforced by the workflow (the draft is not created otherwise):

- [ ] type check, lint and unit tests pass;
- [ ] every platform builds, the architecture check passes;
- [ ] signature checks pass for every signed platform (macOS: Developer ID,
  hardened runtime, notarized and stapled app and DMG; Windows: every
  binary and the installer signed and timestamped);
- [ ] every installer passes `validate` (install, first launch, uninstall,
  reinstall, upgrade);
- [ ] checksums verify; the GPG signature of the checksums verifies;
- [ ] build provenance is attested.

## Reviewing the draft

- [ ] It has `ProLens-<version>-<os>-<arch>.<ext>` for macOS (dmg, zip),
  Windows (exe) and Linux (AppImage, deb, rpm), x64 and arm64, each with
  its `.sha256`, plus `ProLens-<version>-SHA256SUMS.txt` and, when GPG
  signing is configured, its `.asc`.
- [ ] The "Signing" section of the notes says signed and notarized for every
  platform. A draft that says "not signed" is not a production release.
- [ ] The notes do not say that installer validation failed.

## After publishing (manual)

Download from the release page in a browser, as a user would:

- [ ] **macOS**: open the DMG and start ProLens from Applications: no
  "unidentified developer" or "damaged" dialog.
- [ ] **Windows**: run the installer: the UAC/SmartScreen dialog names the
  verified publisher, with no "unknown publisher". A SmartScreen
  reputation prompt can still appear for a new certificate.
- [ ] **Linux**: `gpg --verify` the checksums, install the `.deb` or `.rpm`
  and start ProLens from the application menu.
- [ ] About shows the released version on each platform.
- [ ] The release is marked latest (unless it is a prerelease).

## Rollback

A published release cannot be fixed in place. Mark it as a prerelease (so
it is no longer _latest_, which the update check reads), publish a fixed
version, and delete the broken one once the fix is out. Revoke a leaked
certificate or key with its issuer at once, then replace the secret.
