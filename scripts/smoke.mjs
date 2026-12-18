// Smoke-Test gegen die echte Adresse (nach jedem Deployment).
//   LERNMODELLE_USER=… LERNMODELLE_PASS=… node scripts/smoke.mjs https://lernmodelle.igs-del-fit.de
// Das Passwort kommt nur aus der Umgebung und wird nie ausgegeben.
// Prüft: ohne Anmeldung überall 401 · mit Anmeldung Übersicht und jedes Modell 200 ·
// Brotli · Cache-Header · Sicherheits-Header · kein Listing, keine Quellkarten/Dotfiles ·
// HTTP→HTTPS · keine fremden Hosts · Größenbudget.
import { ladeManifest } from "./lib/gemeinsam.mjs";

const basis = (process.argv[2] || process.env.SMOKE_BASIS || "https://lernmodelle.igs-del-fit.de").replace(/\/$/, "");
const user = process.env.LERNMODELLE_USER || "fachbereiche";
const pass = process.env.LERNMODELLE_PASS;
if (!pass) { console.error("✗ LERNMODELLE_PASS fehlt (Umgebung)."); process.exit(2); }
const auth = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
const manifest = ladeManifest();
const BUDGET = 5 * 1024 * 1024;
let fehler = 0;
const ok = (b, text) => { console.log(`${b ? "✓" : "✗"} ${text}`); if (!b) fehler++; };
const hole = (pfad, { login = true, br = true, redirect = "manual", url } = {}) =>
  fetch(url || basis + pfad, { redirect, headers: { ...(login ? { authorization: auth } : {}), "accept-encoding": br ? "br, gzip" : "identity" } });

// 1) HTTP → HTTPS
if (basis.startsWith("https://")) {
  try {
    const r = await fetch(basis.replace("https://", "http://") + "/", { redirect: "manual" });
    const loc = r.headers.get("location") || "";
    ok([301, 302, 307, 308].includes(r.status) && loc.startsWith("https://"), `HTTP leitet auf HTTPS um (${r.status})`);
  } catch (e) { ok(false, `HTTP-Port nicht erreichbar: ${e.cause?.code || e.message}`); }
}

// 2) ohne Anmeldung: überall 401
const unten = ["/", "/index.html", "/modelle/", "/shared/", "/shared/three-r169/three.module.min.js", "/.git/config", "/.deploy.env", ...manifest.modelle.map((m) => `/modelle/${m.slug}/`), ...manifest.modelle.map((m) => `/modelle/${m.slug}/index.html`)];
for (const p of unten) {
  const r = await hole(p, { login: false });
  ok(r.status === 401, `ohne Login 401: ${p} (${r.status})`);
  await r.arrayBuffer();
}

// 2b) Browser-Symbolabfragen laufen ohne Anmeldung, liefern aber nichts (404)
for (const p of ["/favicon.ico", "/apple-touch-icon.png"]) {
  const r = await hole(p, { login: false });
  const t = await r.text();
  ok(r.status === 404 && t.length < 64, `Symbolabfrage ohne Login liefert nichts: ${p} (${r.status})`);
}

// 3) mit Anmeldung: Übersicht und Modelle
const gesehen = new Set();
async function seite(pfad, name) {
  const r = await hole(pfad);
  const html = await r.text();
  ok(r.status === 200, `${name}: 200`);
  ok(r.headers.get("content-encoding") === "br", `${name}: Brotli`);
  ok(/no-cache/.test(r.headers.get("cache-control") || "") && !!r.headers.get("etag"), `${name}: HTML no-cache + ETag`);
  ok(/default-src 'self'/.test(r.headers.get("content-security-policy") || ""), `${name}: CSP default-src 'self'`);
  ok(/nosniff/.test(r.headers.get("x-content-type-options") || ""), `${name}: nosniff`);
  ok((r.headers.get("referrer-policy") || "") === "no-referrer", `${name}: Referrer-Policy no-referrer`);
  ok(/noindex/.test(r.headers.get("x-robots-tag") || ""), `${name}: X-Robots-Tag noindex`);
  ok(!/https?:\/\/(?!(?:www\.w3\.org))[^"'\s]+/.test(html.replace(/<a\b[^>]*>/g, "")), `${name}: keine fremden Adressen im HTML`);
  // Dateien, die der Browser sofort lädt
  const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]).filter((u) => !/^(?:data:|https?:|mailto:)/.test(u) && !u.startsWith("../") && !/\/$/.test(u));
  let bytes = r.headers.get("content-length") ? Number(r.headers.get("content-length")) : html.length;
  for (const u of new Set(refs)) {
    const abs = new URL(u, basis + pfad).pathname;
    const a = await hole(abs);
    const buf = await a.arrayBuffer();
    bytes += Number(a.headers.get("content-length") || buf.byteLength);
    ok(a.status === 200, `${name}: ${abs} (${a.status})`);
    const hashed = /\.[0-9A-Za-z]{8,10}\.[a-z0-9]+$/.test(abs) || abs.startsWith("/shared/");
    if (hashed && a.status === 200) ok(/immutable/.test(a.headers.get("cache-control") || "") && /max-age=31536000/.test(a.headers.get("cache-control") || ""), `${name}: ${abs} immutable`);
    if (/\.(?:js|css)$/.test(abs) && a.status === 200) ok(a.headers.get("content-encoding") === "br", `${name}: ${abs} Brotli`);
    gesehen.add(abs);
  }
  ok(bytes <= BUDGET, `${name}: übertragen ${(bytes / 1024).toFixed(0)} KB (Budget ${BUDGET / 1024 / 1024} MB)`);
}
await seite("/", "Übersicht");
for (const m of manifest.modelle) await seite(`/modelle/${m.slug}/`, m.slug);

// 4) Härtung mit Anmeldung
for (const p of ["/modelle/", "/shared/", "/modelle/zelle/.env", "/.git/config", "/shared/three-r169/three.module.min.js.map"]) {
  const r = await hole(p);
  const t = await r.text();
  ok([403, 404].includes(r.status) && !/Index of|<a href="[^"]+\.js"/i.test(t), `kein Listing/keine Dotfiles/Quellkarten: ${p} (${r.status})`);
}
// 5) Zweitaufruf: Bedingte Anfrage liefert 304
{
  const r = await hole("/");
  const etag = r.headers.get("etag");
  await r.arrayBuffer();
  if (etag) {
    const r2 = await fetch(basis + "/", { headers: { authorization: auth, "if-none-match": etag, "accept-encoding": "br" } });
    ok(r2.status === 304, `Zweitaufruf Übersicht: 304 (${r2.status})`);
  }
}
console.log(fehler ? `\n✗ ${fehler} Befund(e)` : `\n✓ Smoke-Test bestanden (${gesehen.size} Dateien geprüft)`);
process.exit(fehler ? 1 : 0);
