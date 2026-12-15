# Visual Regression

Unit snapshots catch changes to markup, not to how a page looks. A change to a
theme, a stylesheet or a layout component is checked by capturing the packaged
application before and after it, at the same window sizes and pixel ratios,
and comparing the images.

## What you need

- A packaged build. The unpackaged `electron .` cannot find the bundled
  `freelens-k8s-proxy`, so clusters never connect:

  ```sh
  pnpm build
  cd freelens && CSC_IDENTITY_AUTO_DISCOVERY=false pnpm exec electron-builder --publish never --dir
  ```

  On macOS, add `--macos`; the script looks for the build under
  `freelens/dist/mac-<arch>/`, `linux-unpacked/` or `win-unpacked/`.

- A disposable local cluster and its kubeconfig. Use kind or minikube, never a
  shared or production cluster: the script opens a terminal in the cluster and
  runs `kubectl get nodes`. A cluster with Prometheus fills the overview's
  usage chart and rings; without it they show their empty states.

  ```sh
  kind create cluster --name ui-review --kubeconfig "$TMPDIR/ui-review.kubeconfig"
  ```

## Capturing

```sh
node scripts/visual-regression.mjs \
  --kubeconfig "$TMPDIR/ui-review.kubeconfig" \
  --out "$TMPDIR/shots/after" --label after \
  --scale 2 --sizes 1280x800,1440x900,1728x1117,1920x1080,2560x1440
```

Run it once with `--scale 1` and once with `--scale 2` to cover standard and
high-density displays. `--scale` forces Chromium's device scale factor, so a
2x capture is 2 physical pixels per CSS pixel whatever the display.

The script creates a throwaway home under the system temp directory, copies
the kubeconfig there, selects the ProLens Dark theme (`--theme` for another),
and removes the home on exit. It never reads `~/.kube`. Each view is saved as
`<label>-<view>-<width>x<height>@<scale>x.png`:

| View          | Page                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `welcome`     | the welcome page                                                                                 |
| `overview`    | Cluster → overview, after the metrics have loaded                                                |
| `nodes`       | Nodes                                                                                            |
| `pods`        | Workloads → Pods                                                                                 |
| `deployments` | Workloads → Deployments                                                                          |
| `services`    | Network → Services                                                                               |
| `events`      | Events                                                                                           |
| `pod-details` | the details drawer of the first pod                                                              |
| `yaml-editor` | the YAML editor of that pod in the dock, never saved                                             |
| `terminal`    | the dock terminal after ANSI colours, Georgian text, box drawing and `kubectl get nodes -o wide` |
| `preferences` | Preferences → App, opened from the application menu                                              |

The application window is a real window. Do not move the pointer over it or
type while the script runs: real input reaches the page and sends the
navigation elsewhere.

## Comparing

Keep the captures out of the repository: under `$TMPDIR`, or in
`design-reference/`, which `.gitignore` excludes. Screenshots show cluster,
namespace and user names; redact them before sharing an image outside the
team.

Compare a capture with its counterpart of the same view, size and scale.
Check, in this order:

1. **Structure:** the same regions in the same places (toolbar, chips, cards,
   table header, drawer).
2. **Measurements:** row pitch, control heights, paddings and font sizes from
   [`DESIGN-SYSTEM.md`](./DESIGN-SYSTEM.md). Measure on a 1x capture, or halve
   the values of a 2x one.
3. **Colour:** sample surfaces and text against the palette; a selected row is
   `surfaceActive`, never a saturated fill.
4. **Text:** no clipped labels, no wrapped toolbars, no ellipsis on short
   values; Georgian text and box drawing render without gaps or overlap in the
   terminal.
5. **Light theme:** repeat with `--theme "ProLens Light"`.

When the reference is Lens Desktop, capture its window with the operating
system's window capture (`screencapture -l <window id>` on macOS) at the same
window size, and note the display's scale factor: a 1x display gives CSS pixels
directly.
