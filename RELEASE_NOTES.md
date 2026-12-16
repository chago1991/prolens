# ProLens v1.7.2

ProLens 1.7.2 makes the columns of every resource table resizable.

## Highlights

### Resizable columns

- Drag the separator between two column headers to resize a column. Only
  that column changes; the table grows or shrinks and scrolls horizontally
  when it is wider than the view.
- Double-click a separator to fit the column to its content.
- Widths are saved per table. **Reset column widths** in the table menu
  restores the defaults.
- Long cell values end with an ellipsis and show in full in a tooltip.

### Fixes

- The release notes no longer list an empty missing platform.

## Downloads

| Platform             | Files                                                            |
| -------------------- | ---------------------------------------------------------------- |
| macOS, Apple silicon | `ProLens-1.7.2-macos-arm64.dmg`, `ProLens-1.7.2-macos-arm64.zip` |
| macOS, Intel         | `ProLens-1.7.2-macos-x64.dmg`, `ProLens-1.7.2-macos-x64.zip`     |
| Windows, x64         | `ProLens-1.7.2-windows-x64.exe` (installer)                      |
| Windows, ARM64       | `ProLens-1.7.2-windows-arm64.exe` (installer)                    |
| Linux, x86_64        | `ProLens-1.7.2-linux-x64.AppImage`, `.deb`, `.rpm`               |
| Linux, ARM64         | `ProLens-1.7.2-linux-arm64.AppImage`, `.deb`, `.rpm`             |

`ProLens-1.7.2-SHA256SUMS.txt` lists the SHA-256 of every file.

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
  `ProLens-1.7.2-SHA256SUMS.txt`.

## Requirements

- macOS 13 or later.
- Windows 10 or later.
- Linux with glibc 2.34 or later (Debian 12, Fedora 35, Ubuntu 22.04 or newer).
- Kubernetes 1.22 or later.

## Credits

ProLens is built on the work of the Freelens Authors and the OpenLens Authors,
and keeps their MIT license and copyright notices.
