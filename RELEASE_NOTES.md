# ProLens v1.7.1

ProLens 1.7.1 brings a Lens-style visual refresh and new views for rollouts,
costs, security reports and cloud clusters.

## Highlights

### Visual refresh

- New design tokens, the Inter UI font and JetBrains Mono for the terminal and
  editor (default font size 13).
- Reworked navigator, hotbar, cluster tabs, status bar, tables, inputs,
  dialogs, drawers and Welcome page; a `prolens-dark` YAML editor theme and a
  matching light theme.
- Cluster overview with a toolbar, summary chips, usage chart, capacity rings
  and a warnings card.

### New views

- **Argo Rollouts**: list rollouts and promote, abort, retry or restart them.
- **Cost allocation**: costs per namespace and workload from OpenCost or
  Kubecost.
- **Security reports**: Trivy Operator vulnerability reports.
- **Cloud clusters**: discover and import EKS, GKE and AKS clusters through
  `aws`, `gcloud` and `az`, pinned to a "Cloud" hotbar.

### Ask AI

- Investigation context: related findings, metrics, rollout history and
  security reports are attached, read-only and bounded, with troubleshooting
  heuristics.
- Log level detection in the log viewer.

## Downloads

| Platform             | Files                                                            |
| -------------------- | ---------------------------------------------------------------- |
| macOS, Apple silicon | `ProLens-1.7.1-macos-arm64.dmg`, `ProLens-1.7.1-macos-arm64.zip` |
| macOS, Intel         | `ProLens-1.7.1-macos-x64.dmg`, `ProLens-1.7.1-macos-x64.zip`     |
| Windows, x64         | `ProLens-1.7.1-windows-x64.exe` (installer)                      |
| Windows, ARM64       | `ProLens-1.7.1-windows-arm64.exe` (installer)                    |
| Linux, x86_64        | `ProLens-1.7.1-linux-x64.AppImage`, `.deb`, `.rpm`               |
| Linux, ARM64         | `ProLens-1.7.1-linux-arm64.AppImage`, `.deb`, `.rpm`             |

`ProLens-1.7.1-SHA256SUMS.txt` lists the SHA-256 of every file.

## Installing

ProLens does not update itself. It tells you when a newer release is
available; download and install it from the releases page.

When a file is not code-signed (see "Signing" below), the operating system
warns before the first start:

- **macOS:** open the app once, then choose **Open Anyway** in System Settings
  → Privacy & Security.
- **Windows:** in the SmartScreen dialog, choose **More info**, then
  **Run anyway**.
- **Linux:** packages are not signed; compare their checksums with
  `ProLens-1.7.1-SHA256SUMS.txt`.

## Requirements

- macOS 13 or later.
- Windows 10 or later.
- Linux with glibc 2.34 or later (Debian 12, Fedora 35, Ubuntu 22.04 or newer).
- Kubernetes 1.22 or later.

## Credits

ProLens is built on the work of the Freelens Authors and the OpenLens Authors,
and keeps their MIT license and copyright notices.
