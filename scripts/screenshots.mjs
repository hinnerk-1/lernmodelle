import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(REPO_DIR, "..");
const OUT_DIR = path.join(REPO_DIR, "bilder");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const ROOT_ENTRIES = fs.readdirSync(ROOT);
const resolveOrdner = (name) =>
  ROOT_ENTRIES.find((e) => e.toLowerCase() === name.toLowerCase()) || name;

const MODELLE = [
  { slug: "formelwerkstatt", ordner: resolveOrdner("formelwerkstatt"), wait: 2200 },
  { slug: "mathewerkstatt", ordner: resolveOrdner("mathewerkstatt"), wait: 2200 },
  { slug: "analysiswerkstatt", ordner: resolveOrdner("analysiswerkstatt"), wait: 2200 },
  { slug: "funktionswerkstatt", ordner: resolveOrdner("funktionswerkstatt"), wait: 2200 },
  { slug: "menschenbilder", ordner: resolveOrdner("menschenbilder"), wait: 3500 },
  { slug: "standardmodell", ordner: resolveOrdner("standardmodell"), wait: 3500 },
  { slug: "spektrum", ordner: resolveOrdner("spektrum"), wait: 2500 },
  { slug: "zelle", ordner: resolveOrdner("zelle"), wait: 3500 },
  { slug: "codesonne", ordner: resolveOrdner("codesonne"), wait: 2500 },
  { slug: "periodensystem", ordner: resolveOrdner("periodensystem"), wait: 3500 },
  { slug: "tellurium", ordner: resolveOrdner("tellurium"), wait: 3200 },
  { slug: "sonnenbahn-igs", ordner: resolveOrdner("tellurium"), pfad: "igs-delmenhorst.html", wait: 3500 },
];

const FILTER = new Set(process.argv.slice(2));
const AUSWAHL = FILTER.size ? MODELLE.filter((m) => FILTER.has(m.slug)) : MODELLE;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = decodeURIComponent((req.url || "/").split("?")[0]);
      let filePath = path.join(ROOT, cleanUrl);
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

function launchChrome(userDataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      CHROME,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        "--window-size=1180,820",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--disable-gpu-sandbox",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );

    let stderr = "";
    const timer = setTimeout(() => reject(new Error("Chrome startup timeout:\n" + stderr)), 15000);
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        const port = new URL(match[1]).port;
        resolve({ proc, port });
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderr}`));
    });
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  waitFor(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const list = this.listeners.get(method) || [];
      const wrapped = (params) => {
        clearTimeout(timer);
        const idx = list.indexOf(wrapped);
        if (idx >= 0) list.splice(idx, 1);
        resolve(params);
      };
      list.push(wrapped);
      this.listeners.set(method, list);
    });
  }
  close() {
    this.ws.close();
  }
}

async function connectPage(chromePort) {
  const res = await fetch(`http://127.0.0.1:${chromePort}/json/list`);
  const targets = await res.json();
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("No page target found");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return new CDP(ws);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(OUT_DIR, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lernmodelle-chrome-"));
const { server, port } = await startServer();
let chrome;
let cdp;

try {
  chrome = await launchChrome(userDataDir);
  cdp = await connectPage(chrome.port);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1180,
    height: 820,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const errors = [];
  cdp.on("Runtime.exceptionThrown", (p) => {
    errors.push(p.exceptionDetails?.text || "JS Exception");
  });

  for (const m of AUSWAHL) {
    errors.length = 0;
    const url = `http://127.0.0.1:${port}/${m.ordner}/${m.pfad || ""}`;
    const loadPromise = cdp.waitFor("Page.loadEventFired", 20000);
    await cdp.send("Page.navigate", { url });
    await loadPromise;
    await cdp.send("Runtime.evaluate", {
      expression: "document.fonts ? document.fonts.ready.then(() => true) : true",
      awaitPromise: true,
    });
    await sleep(m.wait);

    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const outPath = path.join(OUT_DIR, `${m.slug}.png`);
    fs.writeFileSync(outPath, Buffer.from(data, "base64"));
    const kb = Math.round(fs.statSync(outPath).size / 1024);
    console.log(`OK  ${m.slug}.png (${kb} KB)${errors.length ? " | ERRORS: " + errors.join("; ") : ""}`);
  }
} finally {
  if (cdp) cdp.close();
  if (chrome?.proc) {
    chrome.proc.kill("SIGTERM");
    await sleep(400);
  }
  server.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {}
}
