// Prüft alle gebauten Seiten im Browser (WebKit = Safari-Näherung, optional Chromium):
// keine 4xx/5xx, keine Requests auf fremde Hosts, keine Konsolenfehler/CSP-Verstöße,
// WebGL-Canvas vorhanden. Ersetzt NICHT den Test auf einem echten iPad.
//   node scripts/pruefen.mjs [slug …]   (Umgebung: BROWSER=webkit|chromium|beide)
import path from "node:path";
import { webkit, chromium } from "playwright";
import { DIST, ladeManifest } from "./lib/gemeinsam.mjs";
import { starte } from "./serve-local.mjs";

const port = Number(process.env.PORT) || 8792; // eigener Port erlaubt parallele Teilprüfungen
const server = await starte({ wurzel: DIST, port });
const basis = `http://127.0.0.1:${port}`;
const manifest = ladeManifest();
const nur = process.argv.slice(2);
const seiten = [{ slug: "(Übersicht)", pfad: "/" }, ...manifest.modelle.map((m) => ({ slug: m.slug, pfad: `/modelle/${m.slug}/` }))]
  .filter((s) => !nur.length || nur.includes(s.slug));
const welche = process.env.BROWSER || "webkit";
const typen = welche === "beide" ? [["webkit", webkit], ["chromium", chromium]] : [[welche, welche === "chromium" ? chromium : webkit]];
// Bekannte, harmlose Meldungen: Tellurium fragt optionale Texturen an, die es (noch) nicht gibt
const ERWARTET_404 = /\/assets\/textures\/(?:sun|earth_night|earth_clouds)\.webp/;
const GROESSEN = [{ w: 1180, h: 820, n: "quer" }, { w: 820, h: 1180, n: "hoch" }, { w: 390, h: 844, n: "handy" }];
let probleme = 0;

for (const [name, typ] of typen) {
  const browser = await typ.launch();
  for (const s of seiten) {
    for (const g of GROESSEN) {
      const ctx = await browser.newContext({ viewport: { width: g.w, height: g.h }, deviceScaleFactor: 2, hasTouch: true, isMobile: name === "webkit" });
      const page = await ctx.newPage();
      const meldungen = [];
      let bytes = 0, anzahl = 0, erwartet404 = false;
      page.on("console", (m) => { if (["error", "warning"].includes(m.type())) meldungen.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
      page.on("pageerror", (e) => meldungen.push(`Seitenfehler: ${String(e.message).slice(0, 200)}`));
      page.on("requestfailed", (r) => { if (!ERWARTET_404.test(r.url())) meldungen.push(`Request fehlgeschlagen: ${r.url()}`); });
      page.on("request", (r) => { anzahl++; if (!r.url().startsWith(basis) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) meldungen.push(`FREMDER HOST: ${r.url()}`); });
      page.on("response", async (r) => {
        if (r.status() >= 400 && ERWARTET_404.test(r.url())) erwartet404 = true;
        if (r.status() >= 400 && !ERWARTET_404.test(r.url())) meldungen.push(`HTTP ${r.status()}: ${r.url()}`);
        try { bytes += Number(r.headers()["content-length"] || 0); } catch {}
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => console.error("CSP-Verstoß: " + e.violatedDirective + " " + e.blockedURI));
      });
      try {
        await page.goto(basis + s.pfad, { waitUntil: "networkidle", timeout: 30000 });
        await page.waitForTimeout(2500);
        const info = await page.evaluate(() => {
          const c = [...document.querySelectorAll("canvas")];
          return { canvas: c.length, gl: c.some((x) => { try { return !!(x.getContext("webgl2") || x.getContext("webgl")); } catch { return false; } }), breit: document.documentElement.scrollWidth > innerWidth + 1 };
        });
        if (info.breit) meldungen.push("Seite ist breiter als der Bildschirm (horizontales Scrollen)");
        if (erwartet404) for (let i = meldungen.length - 1; i >= 0; i--) if (/status of 404/.test(meldungen[i])) meldungen.splice(i, 1);
        const flag = meldungen.length ? "✗" : "✓";
        if (meldungen.length) probleme++;
        console.log(`${flag} ${name.padEnd(8)} ${s.slug.padEnd(16)} ${g.n.padEnd(5)} Requests ${String(anzahl).padStart(3)}, ${(bytes / 1024).toFixed(0).padStart(5)} KB, Canvas ${info.canvas}${info.canvas ? (info.gl ? " (WebGL)" : " (2D)") : ""}`);
        for (const m of [...new Set(meldungen)].slice(0, 8)) console.log("     ", m);
      } catch (e) {
        probleme++;
        console.log(`✗ ${name} ${s.slug} ${g.n}: ${String(e.message).split("\n")[0]}`);
      }
      await ctx.close();
    }
  }
  await browser.close();
}
server.close();
console.log(probleme ? `\n✗ ${probleme} Seite(n) mit Befunden` : "\n✓ Alle Seiten ohne Befund");
process.exit(probleme ? 1 : 0);
