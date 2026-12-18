// Lokaler Testserver, der den geplanten Caddy nachbildet: Vorkomprimierung (br/gz),
// Cache-Header, CSP, Sicherheits-Header, kein Verzeichnis-Listing, keine Dotfiles.
// Optional Basic Auth (nur zum Testen des Smoke-Tests, Zugangsdaten per Umgebung).
//   node scripts/serve-local.mjs [Port]        (Standard 8791, nur 127.0.0.1)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; worker-src 'self' blob:; media-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".glb": "model/gltf-binary", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8" };
const HASHED = /\.[0-9A-Za-z]{8,10}\.(?:js|css|png|webp|svg|jpg|webmanifest|woff2|ico|md)$/;

export function starte({ wurzel, port = 8791, user = process.env.SERVE_USER, pass = process.env.SERVE_PASS } = {}) {
  const root = path.resolve(wurzel);
  const server = http.createServer((req, res) => {
    const kopf = {
      "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow, noarchive",
    };
    if (user) {
      const a = req.headers.authorization || "";
      const ok = a.startsWith("Basic ") && Buffer.from(a.slice(6), "base64").toString() === `${user}:${pass}`;
      if (!ok) { res.writeHead(401, { ...kopf, "www-authenticate": 'Basic realm="Lernmodelle"' }); return res.end("Anmeldung nötig"); }
    }
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400, kopf); return res.end(); }
    if (p.split("/").some((s) => s.startsWith(".")) || p.endsWith(".map")) { res.writeHead(404, kopf); return res.end("nicht gefunden"); }
    let abs = path.join(root, p);
    if (!abs.startsWith(root)) { res.writeHead(404, kopf); return res.end(); }
    let stat = fs.existsSync(abs) ? fs.statSync(abs) : null;
    if (stat?.isDirectory()) {
      if (!p.endsWith("/")) { res.writeHead(308, { ...kopf, location: p + "/" + (new URL(req.url, "http://x").search) }); return res.end(); }
      abs = path.join(abs, "index.html");
      stat = fs.existsSync(abs) ? fs.statSync(abs) : null; // kein Listing
    }
    if (!stat || !stat.isFile()) { res.writeHead(404, kopf); return res.end("nicht gefunden"); }
    const ext = path.extname(abs);
    const ae = String(req.headers["accept-encoding"] || "");
    let datei = abs, enc;
    if (/\bbr\b/.test(ae) && fs.existsSync(abs + ".br")) { datei = abs + ".br"; enc = "br"; }
    else if (/\bgzip\b/.test(ae) && fs.existsSync(abs + ".gz")) { datei = abs + ".gz"; enc = "gzip"; }
    const st = fs.statSync(datei);
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const h = { ...kopf, "content-type": MIME[ext] || "application/octet-stream", etag, vary: "Accept-Encoding" };
    if (enc) h["content-encoding"] = enc;
    h["cache-control"] = (HASHED.test(p) || p.startsWith("/shared/")) ? "public, max-age=31536000, immutable" : "no-cache";
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, h); return res.end(); }
    h["content-length"] = st.size;
    res.writeHead(200, h);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(datei).pipe(res);
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8791;
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  await starte({ wurzel: root, port });
  console.log(`http://127.0.0.1:${port}/  (Strg+C beendet)`);
}
