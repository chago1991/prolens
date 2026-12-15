/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// Captures the packaged application at several window sizes for visual
// regression review. See docs/VISUAL-REGRESSION.md.
//
//   node scripts/visual-regression.mjs --kubeconfig <file> --out <dir> \
//     [--label after] [--scale 2] [--sizes 1440x900,1920x1080]
//
// The kubeconfig is copied into a throwaway home under the system temp
// directory; the user's own ~/.kube is never read. Point it at a disposable
// local cluster (kind, minikube): the terminal step runs `kubectl get nodes`.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: opts } = parseArgs({
  options: {
    kubeconfig: { type: "string" },
    out: { type: "string" },
    label: { type: "string", default: "capture" },
    scale: { type: "string", default: "2" },
    sizes: { type: "string", default: "1440x900" },
    theme: { type: "string", default: "ProLens Dark" },
    "metrics-wait": { type: "string", default: "25000" },
  },
});

if (!opts.kubeconfig || !opts.out) {
  console.error("usage: visual-regression.mjs --kubeconfig <file> --out <dir> [--label] [--scale] [--sizes]");
  process.exit(2);
}

const repo = path.resolve(import.meta.dirname, "..");
const outDir = path.resolve(opts.out);
const label = opts.label;
const require = createRequire(path.join(repo, "freelens/package.json"));
const { _electron: electron } = require("playwright");
const kubeconfig = path.resolve(opts.kubeconfig);
const scale = Number(opts.scale);
const sizes = opts.sizes.split(",").map((s) => s.split("x").map(Number));
const executables = {
  darwin: `freelens/dist/mac-${process.arch}/ProLens.app/Contents/MacOS/ProLens`,
  linux: "freelens/dist/linux-unpacked/prolens",
  win32: "freelens/dist/win-unpacked/ProLens.exe",
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prolens-ui-"));
for (const app of ["ProLens", "ProLensDev"]) {
  const kube = path.join(dir, app, "home", ".kube");
  fs.mkdirSync(kube, { recursive: true });
  fs.mkdirSync(path.join(dir, app, "home", ".freelens", "extensions"), { recursive: true });
  fs.copyFileSync(kubeconfig, path.join(kube, "config"));
  fs.writeFileSync(
    path.join(dir, app, "lens-user-store.json"),
    JSON.stringify({
      preferences: {
        colorTheme: opts.theme,
        syncKubeconfigEntries: [{ filePath: path.join(kube, "config") }],
      },
    }),
  );
}
fs.mkdirSync(outDir, { recursive: true });

const app = await electron.launch({
  executablePath: path.join(repo, executables[process.platform]),
  args: ["--integration-testing", `--force-device-scale-factor=${scale}`],
  cwd: path.join(repo, "freelens"),
  env: { ...process.env, LOG_LEVEL: "info", FREELENS_INTEGRATION_TESTING_DIR: dir },
  bypassCSP: true,
  timeout: 120_000,
});

const logStream = fs.createWriteStream(path.join(outDir, `${label}-main.log`));
app.process().stdout.pipe(logStream);
app.process().stderr.pipe(logStream);
const window = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("no main window")), 90_000);
  const check = (p) => {
    if (p.url().startsWith("https://renderer.freelens.app")) {
      clearTimeout(t);
      resolve(p);
    }
  };
  app.windows().forEach(check);
  app.on("window", check);
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const resize = (w, h) =>
  app.evaluate(
    ({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows().find((x) => x.isVisible()) ?? BrowserWindow.getAllWindows()[0];
      win.setContentSize(w, h);
    },
    [w, h],
  );
const shot = async (name) => {
  for (const [w, h] of sizes) {
    await resize(w, h);
    await wait(1200);
    const file = path.join(outDir, `${label}-${name}-${w}x${h}@${scale}x.png`);
    await window.screenshot({ path: file });
    console.log("saved", file);
  }
};
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    console.log(`step ${name} failed: ${e.message.split("\n")[0]}`);
  }
};

await window.waitForLoadState("domcontentloaded");
await resize(...sizes[0]);
await wait(4000);
await shot("welcome");

let frame;
await step("cluster", async () => {
  await window.click("[data-testid=welcome-menu-container] li a");
  await wait(2500);
  if (!(await window.$(`iframe[id^="cluster-frame-"]`))) {
    // The catalog lists the cluster under its context name.
    const context = /^current-context:\s*"?([^"\n]+)"?\s*$/m.exec(fs.readFileSync(kubeconfig, "utf8"))?.[1];

    if (!context) throw new Error("the kubeconfig has no current-context");
    await window.click(`div.TableCell >> text="${context}"`, { timeout: 120_000 });
  }
  const deadline = Date.now() + 180_000;
  for (;;) {
    if (Date.now() > deadline) throw new Error("cluster sidebar never appeared");
    try {
      const el = await window.waitForSelector(`iframe[id^="cluster-frame-"]`, { state: "attached", timeout: 10_000 });
      frame = await el.contentFrame();
      if (frame && (await frame.$("[data-testid=cluster-sidebar]"))) break;
    } catch {}
    await wait(2000);
  }
  await frame.dispatchEvent(`[data-testid="link-for-sidebar-item-cluster-overview"]`, "click");
  await frame.waitForSelector("[data-testid=cluster-overview-page]", { timeout: 60_000 });
  await wait(Number(opts["metrics-wait"]));
  await shot("overview");
});

const page = async (name, parent, item, selector) =>
  step(name, async () => {
    if (!frame) throw new Error("no cluster frame");
    if (parent) {
      const expanded = await frame.$(`[data-testid="${item}"]`);
      if (!expanded) await frame.dispatchEvent(`[data-testid="${parent}"]`, "click");
    }
    await frame.dispatchEvent(`[data-testid="${item}"]`, "click");
    await frame.waitForSelector(selector, { timeout: 30_000 });
    await wait(2500);
    await shot(name);
  });

await page("nodes", null, "link-for-sidebar-item-nodes", "div.TableCell");
await page("pods", "link-for-sidebar-item-workloads", "link-for-sidebar-item-pods", "div.TableCell");
await page("deployments", "link-for-sidebar-item-workloads", "link-for-sidebar-item-deployments", "div.TableCell");
await page("services", "link-for-sidebar-item-network", "link-for-sidebar-item-services", "div.TableCell");
await page("events", null, "link-for-sidebar-item-events", "div.TableCell");

await step("details", async () => {
  await frame.dispatchEvent(`[data-testid="link-for-sidebar-item-pods"]`, "click");
  await frame.click("div.TableRow >> nth=0", { timeout: 15_000 });
  await frame.waitForSelector(".Drawer", { timeout: 15_000 });
  await wait(2000);
  await shot("pod-details");
});

// Opens the YAML editor of the pod in the dock. Nothing is saved: the tab is
// only shown, and the application closes with it unsaved.
await step("yaml-editor", async () => {
  await frame.click(`.Drawer [data-testid^="menu-action-edit-for-"]`, { timeout: 15_000 });
  await frame.waitForSelector(".Dock .monaco-editor", { timeout: 30_000 });
  await wait(2500);
  await shot("yaml-editor");
  await window.keyboard.press("Escape");
});

await step("terminal", async () => {
  await frame.click(".Dock .Tab >> nth=0", { timeout: 15_000 });
  await frame.waitForSelector(".xterm", { timeout: 20_000 });
  await wait(30000);
  await frame.click(".xterm");
  await window.keyboard.type(
    "clear; printf '\\e[31mred \\e[32mgreen \\e[33myellow \\e[34mblue \\e[35mmagenta \\e[36mcyan\\e[0m  \\u10e5\\u10d0\\u10e0\\u10d7\\u10e3\\u10da\\u10d8 \\u2713 \\u250c\\u2500\\u2510\\n'; kubectl get nodes -o wide\n",
  );
  await wait(5000);
  await shot("terminal");
});

await step("preferences", async () => {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.applicationMenu
      ?.getMenuItemById(process.platform === "darwin" ? "mac" : "file")
      ?.submenu?.getMenuItemById("navigate-to-preferences")
      ?.click();
  });
  await wait(4000);
  await shot("preferences");
});

await app.close();
fs.rmSync(dir, { recursive: true, force: true });
