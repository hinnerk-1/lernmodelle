// Baut alle (oder einzelne) Modelle und die Übersichtsseite nach dist/.
//
//   node scripts/build.mjs              alle Modelle + Übersicht
//   node scripts/build.mjs zelle        nur dieses Modell (+ Übersicht)
//   node scripts/build.mjs --lokal …    auch mit lokalem Arbeitsstand bauen (nur zum Ansehen)
//
// Ohne --lokal bricht der Build ab, wenn ein Quell-Repo uncommittete Änderungen hat
// oder sein HEAD nicht dem main auf GitHub entspricht. dist/ bleibt dann unverändert.
//
// Ergebnis: dist/index.html, dist/modelle/<slug>/…, dist/shared/…
// Jede Datei außer HTML trägt einen Inhalts-Hash im Namen (unveränderlich
// cachebar) und liegt zusätzlich als .br und .gz vor.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import * as esbuild from "esbuild";
import * as cheerio from "cheerio";
import { ROOT, DIST, ladeManifest, quellenOrdner } from "./lib/gemeinsam.mjs";
import { baueUebersicht } from "./lib/uebersicht.mjs";
import { mitRueckweg, rueckwegCss, rueckwegPfad } from "./lib/rueckweg.mjs";
import { pruefeQuellstand } from "./lib/quellstand.mjs";

const ZIEL = "safari15";
const BUDGET_SOLL = 5 * 1024 * 1024;
const BUDGET_HART = 10 * 1024 * 1024;
const KOMPRIMIERBAR = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".webmanifest", ".txt", ".xml", ".ico", ".md"]);
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const kurz = (b) => sha(b).slice(0, 10);
const kb = (n) => (n / 1024).toFixed(0) + " KB";

const manifest = ladeManifest();
const QUELLEN = quellenOrdner();
const fehler = [];
const warnungen = [];

// ---------------------------------------------------------------- gemeinsame Bibliotheken
const SHARED_BIBLIOTHEKEN = {
  "three-r147": { dir: path.join(ROOT, "shared-src/three-r147"), dateien: ["three.min.js", "OrbitControls.js"] },
  "three-r169": { dir: path.join(ROOT, "shared-src/three-r169"), dateien: ["three.module.min.js", "OrbitControls.js"] },
  "laufzeit-1": { dir: path.join(ROOT, "shared-src/laufzeit-1"), dateien: ["laufzeit.js"] },
  "three-0.160.0": { dir: path.join(ROOT, "node_modules/three160/build"), dateien: ["three.module.min.js"] },
};
/** sha256 -> absolute URL unter /shared/ */
const sharedNachHash = new Map();
/** Bibliothek-Name -> URL der Hauptdatei (für "bare" Importe) */
const sharedHaupt = {};
function sharedAnlegen() {
  for (const [name, b] of Object.entries(SHARED_BIBLIOTHEKEN)) {
    for (const d of b.dateien) {
      const buf = fs.readFileSync(path.join(b.dir, d));
      const url = `/shared/${name}/${d}`;
      const ziel = path.join(DIST, "shared", name, d);
      fs.mkdirSync(path.dirname(ziel), { recursive: true });
      fs.writeFileSync(ziel, buf);
      komprimiere(ziel);
      sharedNachHash.set(sha(buf), url);
      if (d.startsWith("three.")) sharedHaupt[name] = url;
    }
  }
}

// Schriften: nur die tatsächlich verwendeten Dateien nach dist/shared/fonts/
const fontIndex = JSON.parse(fs.readFileSync(path.join(ROOT, "fonts/index.json"), "utf8"));
const genutzteSchriften = new Set();
function schriftCss(url) {
  const name = fontIndex[url];
  if (!name) {
    fehler.push(`Schrift nicht vorhanden: ${url.slice(0, 100)} → erst "npm run fonts" ausführen`);
    return null;
  }
  let css = fs.readFileSync(path.join(ROOT, "fonts/css", name), "utf8");
  for (const m of css.matchAll(/\/shared\/fonts\/([0-9a-f]+\.woff2)/g)) genutzteSchriften.add(m[1]);
  return css;
}
function schriftenKopieren() {
  const ziel = path.join(DIST, "shared/fonts");
  fs.mkdirSync(ziel, { recursive: true });
  for (const f of genutzteSchriften) fs.copyFileSync(path.join(ROOT, "fonts/files", f), path.join(ziel, f));
}

// ---------------------------------------------------------------- Hilfen
function komprimiere(datei) {
  if (!KOMPRIMIERBAR.has(path.extname(datei))) return;
  const buf = fs.readFileSync(datei);
  if (buf.length < 256) return;
  const br = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
  const gz = zlib.gzipSync(buf, { level: 9 });
  if (br.length < buf.length) fs.writeFileSync(datei + ".br", br);
  if (gz.length < buf.length) fs.writeFileSync(datei + ".gz", gz);
}
const bruttoGroesse = (datei) => {
  const br = datei + ".br";
  return fs.existsSync(br) ? fs.statSync(br).size : fs.statSync(datei).size;
};

const istExtern = (u) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(u);
const KEIN_LOKALER_PFAD = (u) => !u || u.startsWith("#") || u.startsWith("%23") || u.startsWith("data:") || u.startsWith("/") || istExtern(u);
const ohneQuery = (u) => u.split(/[?#]/)[0];

// ---------------------------------------------------------------- ein Modell
const repoZuSlug = new Map(); // "repo|einstieg" -> slug
for (const m of manifest.modelle) repoZuSlug.set(`${m.quelle.repo}|${m.quelle.einstieg || "index.html"}`, m.slug);

/** Ersetzt absolute GitHub-Pages-Adressen von Geschwistermodellen durch relative Pfade. */
function seitenLinksUmschreiben(text, kontext) {
  return text.replace(/https:\/\/hinnerk-1\.github\.io\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+\.html)?/g, (voll, repo, datei) => {
    const slug = repoZuSlug.get(`${repo}|${datei || "index.html"}`);
    if (!slug) {
      fehler.push(`${kontext}: Verweis auf ${voll} – dieses Modell ist nicht im Manifest`);
      return voll;
    }
    return `../${slug}/`;
  });
}

async function baueModell(m) {
  const t0 = Date.now();
  const quellPfad = path.join(QUELLEN, m.quelle.repo);
  const einstieg = m.quelle.einstieg || "index.html";
  const aus = path.join(DIST, "modelle", m.slug);
  const ctx = m.slug;
  if (!fs.existsSync(path.join(quellPfad, einstieg))) {
    fehler.push(`${ctx}: ${path.join(quellPfad, einstieg)} fehlt`);
    return;
  }
  const quellDir = fs.realpathSync(quellPfad);
  try {
    const schmutzig = execFileSync("git", ["-C", quellDir, "status", "--porcelain"], { encoding: "utf8" }).trim();
    if (schmutzig) warnungen.push(`${ctx}: ${m.quelle.repo} hat uncommittete Änderungen – es wird der Arbeitsstand gebaut`);
  } catch { /* kein Git-Repo */ }

  fs.rmSync(aus, { recursive: true, force: true });
  fs.mkdirSync(aus, { recursive: true });

  const ausgegeben = new Map(); // abs. Quelle -> Name im Ausgabeordner (oder absolute URL)
  const erstaufruf = new Set(); // Dateien (absolut), die beim ersten Aufruf geladen werden
  const sharedGenutzt = new Set();

  const schreibe = (basis, ext, buf, erst = true) => {
    const name = `${basis}.${kurz(buf)}${ext}`;
    const datei = path.join(aus, name);
    fs.writeFileSync(datei, buf);
    komprimiere(datei);
    if (erst) erstaufruf.add(datei);
    return name;
  };

  /** Datei übernehmen (mit Hash im Namen); gibt den Verweis zurück, relativ zum Modellordner oder absolut. */
  const nimmAuf = (abs, erst = true) => {
    if (ausgegeben.has(abs)) return ausgegeben.get(abs);
    const ext = path.extname(abs).toLowerCase();
    const basis = path.basename(abs, path.extname(abs));
    const buf = fs.readFileSync(abs);
    const geteilt = sharedNachHash.get(sha(buf));
    let ergebnis;
    if (geteilt) {
      ergebnis = geteilt;
      sharedGenutzt.add(geteilt);
    } else if (ext === ".css") {
      ergebnis = schreibe(basis, ".css", Buffer.from(cssBearbeiten(buf.toString("utf8"), path.dirname(abs), ctx)), erst);
    } else if (ext === ".js") {
      ergebnis = schreibe(basis, ".js", Buffer.from(klassischesJs(buf.toString("utf8"), ctx)), erst);
    } else if (ext === ".webmanifest" || ext === ".json") {
      ergebnis = schreibe(basis, ext, Buffer.from(manifestBearbeiten(buf.toString("utf8"), path.dirname(abs))), false);
    } else {
      ergebnis = schreibe(basis, ext, buf, erst);
    }
    ausgegeben.set(abs, ergebnis);
    return ergebnis;
  };

  function klassischesJs(text, kontext) {
    text = seitenLinksUmschreiben(text, kontext);
    try {
      return esbuild.transformSync(text, { minifyWhitespace: true, minifySyntax: true, target: ZIEL, charset: "utf8" }).code;
    } catch (e) {
      fehler.push(`${kontext}: Skript nicht Safari-15-tauglich: ${String(e.message).split("\n")[0]}`);
      return text;
    }
  }

  function cssBearbeiten(css, dir, kontext) {
    return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (voll, q, u) => {
      if (KEIN_LOKALER_PFAD(u)) {
        if (istExtern(u) && !u.startsWith("data:")) fehler.push(`${kontext}: CSS lädt extern: ${u}`);
        return voll;
      }
      const abs = path.resolve(dir, ohneQuery(u));
      if (!fs.existsSync(abs)) { fehler.push(`${kontext}: CSS verweist auf fehlende Datei ${u}`); return voll; }
      return `url(${nimmAuf(abs, false)})`;
    });
  }

  function manifestBearbeiten(text, dir) {
    const j = JSON.parse(text);
    for (const i of j.icons || []) {
      if (i.src && !KEIN_LOKALER_PFAD(i.src)) {
        const abs = path.resolve(dir, i.src);
        if (fs.existsSync(abs)) i.src = nimmAuf(abs, false);
      }
    }
    return JSON.stringify(j);
  }

  // ---- HTML
  const roh = fs.readFileSync(path.join(quellDir, einstieg), "utf8");
  const $ = cheerio.load(seitenLinksUmschreiben(roh, ctx), { decodeEntities: false });
  const htmlDir = path.dirname(path.join(quellDir, einstieg));
  const lokal = (u) => {
    if (KEIN_LOKALER_PFAD(u)) return null;
    const abs = path.resolve(htmlDir, ohneQuery(u));
    if (!fs.existsSync(abs)) { fehler.push(`${ctx}: ${u} fehlt`); return null; }
    return abs;
  };

  $("script[type=importmap]").remove();
  $("link[rel=preconnect], link[rel=dns-prefetch]").remove();

  // Schriften
  $("link[rel=stylesheet]").each((_, el) => {
    const href = ($(el).attr("href") || "").replaceAll("&amp;", "&");
    if (/^https:\/\/fonts\.googleapis\.com\//.test(href)) {
      const css = schriftCss(href);
      if (css === null) return;
      const name = schreibe("schriften", ".css", Buffer.from(css));
      $(el).attr("href", name);
    }
  });

  // Module bündeln
  const modulEintraege = [];
  $("script[type=module][src]").each((_, el) => {
    const abs = lokal($(el).attr("src"));
    if (abs) modulEintraege.push({ el, abs });
  });
  $("script[type=module]:not([src])").each(() => fehler.push(`${ctx}: Inline-Modul-Skript wird nicht unterstützt`));
  if (modulEintraege.length) {
    const sharedPlugin = {
      name: "geteilte-bibliotheken",
      setup(build) {
        for (const [bare, lib] of Object.entries(m.bareImports || {})) {
          build.onResolve({ filter: new RegExp(`^${bare}$`) }, () => ({ path: sharedHaupt[lib], external: true }));
        }
        // three/addons/… (Import-Map-Pfad) aus dem npm-Paket der passenden Version bündeln
        build.onResolve({ filter: /^three\/addons\// }, (args) => ({
          path: path.join(ROOT, "node_modules/three160/examples/jsm", args.path.slice("three/addons/".length)),
        }));
        build.onResolve({ filter: /^\.{1,2}\// }, (args) => {
          const abs = path.resolve(args.resolveDir, args.path);
          if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            const url = sharedNachHash.get(sha(fs.readFileSync(abs)));
            if (url) { sharedGenutzt.add(url); return { path: url, external: true }; }
          }
          return null;
        });
        build.onLoad({ filter: /\.js$/ }, (args) => ({
          contents: seitenLinksUmschreiben(fs.readFileSync(args.path, "utf8"), ctx),
          loader: "js",
        }));
      },
    };
    try {
      const r = await esbuild.build({
        entryPoints: modulEintraege.map((e) => e.abs),
        bundle: true, format: "esm", splitting: true, target: ZIEL, minify: true, charset: "utf8",
        outdir: aus, entryNames: "[name].[hash]", chunkNames: "teil-[name].[hash]", metafile: true, logLevel: "silent",
        plugins: [sharedPlugin],
      });
      const eintragsDateien = {};
      for (const [out, info] of Object.entries(r.metafile.outputs)) {
        if (info.entryPoint) eintragsDateien[path.resolve(ROOT, info.entryPoint)] = out;
        const abs = path.resolve(ROOT, out);
        komprimiere(abs);
        if (info.entryPoint) erstaufruf.add(abs);
        for (const imp of info.imports) if (imp.kind === "import-statement" && !imp.external) erstaufruf.add(path.resolve(ROOT, imp.path));
        for (const imp of info.imports) if (imp.external && imp.path.startsWith("/shared/")) sharedGenutzt.add(imp.path);
      }
      for (const e of modulEintraege) {
        const out = eintragsDateien[e.abs] || eintragsDateien[path.relative(ROOT, e.abs)];
        const gefunden = out || Object.entries(eintragsDateien).find(([k]) => path.resolve(k) === e.abs)?.[1];
        if (!gefunden) { fehler.push(`${ctx}: Bündel für ${e.abs} nicht gefunden`); continue; }
        $(e.el).attr("src", path.basename(gefunden));
      }
    } catch (e) {
      fehler.push(`${ctx}: Bündeln fehlgeschlagen (Safari-15-Ziel?): ${String(e.message).split("\n").slice(0, 3).join(" | ")}`);
    }
  }

  // Klassische Skripte (extern)
  $("script[src]").each((_, el) => {
    if ($(el).attr("type") === "module") return;
    const abs = lokal($(el).attr("src"));
    if (abs) $(el).attr("src", nimmAuf(abs));
  });
  // Inline-Skripte → externe Dateien (CSP ohne 'unsafe-inline' für Skripte)
  let nr = 0;
  $("script:not([src])").each((_, el) => {
    const typ = ($(el).attr("type") || "").toLowerCase();
    if (typ && typ !== "text/javascript") return;
    const code = $(el).html() || "";
    if (!code.trim()) { $(el).remove(); return; }
    nr += 1;
    const name = schreibe(`inline-${nr}`, ".js", Buffer.from(klassischesJs(code, ctx)));
    $(el).attr("src", name).html("");
  });

  // Stylesheets, Icons, Bilder, Manifest
  $("link[rel=stylesheet]").each((_, el) => {
    const href = $(el).attr("href");
    const pfadInAus = path.join(aus, href || "");
    if (fs.existsSync(pfadInAus) && !KEIN_LOKALER_PFAD(href)) {
      // Schriften-CSS ist schon geschrieben; Verweise darin sind absolut.
      return;
    }
    const abs = lokal(href);
    if (abs) $(el).attr("href", nimmAuf(abs));
    else if (href && istExtern(href)) fehler.push(`${ctx}: Stylesheet extern: ${href}`);
  });
  $("link[rel~=icon], link[rel=apple-touch-icon], link[rel=shortcut\\ icon]").each((_, el) => {
    const abs = lokal($(el).attr("href"));
    if (abs) $(el).attr("href", nimmAuf(abs, false));
  });
  $("link[rel=manifest]").each((_, el) => {
    const abs = lokal($(el).attr("href"));
    if (abs) $(el).attr("href", nimmAuf(abs, false)).attr("crossorigin", "use-credentials");
  });
  $("img[src], source[src], video[src], audio[src], image").each((_, el) => {
    const abs = lokal($(el).attr("src"));
    if (abs) $(el).attr("src", nimmAuf(abs));
  });
  $("[srcset]").each((_, el) => fehler.push(`${ctx}: srcset wird nicht unterstützt`));
  $("style").each((_, el) => {
    $(el).html(cssBearbeiten($(el).html() || "", htmlDir, ctx));
  });
  // Links zwischen Modellen (z. B. Tellurium → Sonnenbahn)
  $("a[href]").each((_, el) => {
    const h = $(el).attr("href");
    if (KEIN_LOKALER_PFAD(h)) return;
    if (!/\.html?([?#]|$)/.test(h)) {
      // Verweis auf eine Begleitdatei (z. B. RECHERCHE.md): mitliefern
      const abs = lokal(h);
      if (abs) $(el).attr("href", nimmAuf(abs, false));
      return;
    }
    const datei = path.basename(ohneQuery(h));
    const slug = repoZuSlug.get(`${m.quelle.repo}|${datei}`);
    if (slug) $(el).attr("href", `../${slug}/` + (h.includes("?") ? "?" + h.split("?")[1] : ""));
    else fehler.push(`${ctx}: Link auf lokale Seite ${h}, die nicht im Manifest steht`);
  });

  // Ordner, deren Dateien erst ein Skript lädt (z. B. Texturen): unverändert mitliefern
  for (const ordner of m.ordner || []) {
    const von = path.join(htmlDir, ordner); // neben der Einstiegsseite, auch wenn sie in einem Unterordner liegt
    if (!fs.existsSync(von)) { fehler.push(`${ctx}: Ordner ${ordner} fehlt`); continue; }
    for (const e of fs.readdirSync(von, { withFileTypes: true })) {
      if (!e.isFile() || e.name.startsWith(".")) continue;
      const ziel = path.join(aus, ordner, e.name);
      fs.mkdirSync(path.dirname(ziel), { recursive: true });
      fs.copyFileSync(path.join(von, e.name), ziel);
      komprimiere(ziel);
      erstaufruf.add(ziel);
    }
  }

  // Laufzeit-Hilfe als erstes Skript (Kontextverlust, DPR-Grenze, Ladefehler)
  $("head").prepend('<script src="/shared/laufzeit-1/laufzeit.js"></script>');
  sharedGenutzt.add("/shared/laufzeit-1/laufzeit.js");
  erstaufruf.add(path.join(DIST, "shared/laufzeit-1/laufzeit.js"));

  // Hinweise
  if (!$('meta[name=robots]').length) $("head").append('<meta name="robots" content="noindex, nofollow">');
  if (m.bannerEinfuegen) {
    const css = fs.readFileSync(path.join(ROOT, "shared-src/prototyp-banner.css"));
    const cssName = schreibe("prototyp", ".css", css);
    $("head").append(`<link rel="stylesheet" href="${cssName}">`);
    $("header.top-left").append(`<div class="status-banner status-banner--inline" role="note" aria-label="Hinweis zum Entwicklungsstand"><span class="status-banner__dot" aria-hidden="true"></span><span>${m.bannerEinfuegen}</span></div>`);
    if (!$("header.top-left .status-banner").length) fehler.push(`${ctx}: Kopfbereich für das Banner nicht gefunden`);
  }

  // Dinge, die in der fertigen Seite nicht mehr vorkommen dürfen
  const endHtml = mitRueckweg($.html(), m.slug);
  sharedGenutzt.add(rueckwegPfad);
  const verbote = [/https?:\/\/(?:[a-z0-9-]+\.)?(?:googleapis|gstatic|jsdelivr|unpkg|cdnjs|cloudflare|googletagmanager|google-analytics|github\.io)/i, /<script[^>]*>[^<]+<\/script>/];
  for (const v of verbote) if (v.test(endHtml)) fehler.push(`${ctx}: verbotenes Muster in HTML: ${v}`);
  fs.writeFileSync(path.join(aus, "index.html"), endHtml);
  komprimiere(path.join(aus, "index.html"));
  erstaufruf.add(path.join(aus, "index.html"));

  // Frühere Adressen des Modells leiten weiter (ohne Skript, damit es zur CSP passt)
  for (const alt of m.frueher || []) {
    if (manifest.modelle.some((x) => x.slug === alt)) { fehler.push(`${ctx}: frühere Adresse ${alt} ist noch ein eigener Eintrag`); continue; }
    const altDir = path.join(DIST, "modelle", alt);
    fs.rmSync(altDir, { recursive: true, force: true });
    fs.mkdirSync(altDir, { recursive: true });
    fs.writeFileSync(path.join(altDir, "index.html"), `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="0; url=../${m.slug}/"><title>${m.titel}</title></head>
<body><p><a href="../${m.slug}/">${m.titel}</a></p></body></html>
`);
    komprimiere(path.join(altDir, "index.html"));
  }

  // Prüfung aller ausgegebenen Skripte/Stile auf externe Hosts
  const haelt = (f) => (/\.(?:js|css|html)$/.test(f) ? fs.readFileSync(f, "utf8") : "");
  for (const f of fs.readdirSync(aus).filter((x) => /\.(?:js|css)$/.test(x))) {
    const t = haelt(path.join(aus, f));
    for (const u of new Set(t.match(/https?:\/\/[A-Za-z0-9.-]+[^\s"'`)<>]*/g) || [])) {
      if (/^https?:\/\/(?:www\.w3\.org|schemas\.|github\.com\/mrdoob|threejs\.org|www\.khronos)/.test(u)) continue;
      warnungen.push(`${ctx}: ${f} enthält Adresse ${u.slice(0, 80)} (Link/Kommentar? prüfen)`);
    }
    if (/\.map["'\s]|sourceMappingURL/.test(t)) warnungen.push(`${ctx}: ${f} verweist auf Quellkarte`);
  }

  // Verbotene Browser-Funktionen (Safari-15-Ziel, iPad-Betrieb)
  const VERBOTEN = [[/SharedArrayBuffer/, "SharedArrayBuffer"], [/navigator\.gpu/, "WebGPU"], [/serviceWorker/, "Service Worker"], [/window\.open\(/, "window.open"], [/importmap/, "Import-Map"]];
  const FRAGLICH = [[/requestFullscreen/, "Fullscreen-API (nur mit Rückfall in Ordnung)"]];
  for (const f of fs.readdirSync(aus).filter((x) => /\.(?:js|html)$/.test(x))) {
    const t = fs.readFileSync(path.join(aus, f), "utf8");
    for (const [re, was] of VERBOTEN) if (re.test(t)) fehler.push(`${ctx}: ${f} nutzt ${was}`);
    for (const [re, was] of FRAGLICH) if (re.test(t)) warnungen.push(`${ctx}: ${f} nutzt ${was}`);
  }

  // Größenbudget (Brotli-Größe, wie sie übertragen wird)
  let erst = 0;
  for (const f of erstaufruf) if (fs.existsSync(f)) erst += bruttoGroesse(f);
  for (const url of sharedGenutzt) erst += bruttoGroesse(path.join(DIST, url));
  // Schriften: nur die Latin-Dateien zählen (Rest wird per unicode-range nicht geladen)
  const schriftCssDateien = fs.readdirSync(aus).filter((f) => f.startsWith("schriften."));
  for (const f of schriftCssDateien) {
    const css = fs.readFileSync(path.join(aus, f), "utf8");
    for (const b of css.split("@font-face").slice(1)) {
      const sub = (b.match(/\/\*\s*([\w-]+)\s*\*\//) || [])[1];
      const u = b.match(/\/shared\/fonts\/([0-9a-f]+\.woff2)/)?.[1];
      if (u && (!sub || sub === "latin")) erst += fs.statSync(path.join(ROOT, "fonts/files", u)).size;
    }
  }
  let gesamt = erst;
  for (const f of fs.readdirSync(aus)) {
    const abs = path.join(aus, f);
    if (/\.(?:br|gz)$/.test(f)) continue;
    if (fs.statSync(abs).isDirectory()) continue;
    if (!erstaufruf.has(abs)) gesamt += bruttoGroesse(abs);
  }
  if (erst > BUDGET_HART) fehler.push(`${ctx}: Erstaufruf ${kb(erst)} über hartem Budget ${kb(BUDGET_HART)}`);
  else if (gesamt > BUDGET_HART) fehler.push(`${ctx}: Gesamtgröße ${kb(gesamt)} über hartem Budget ${kb(BUDGET_HART)}`);
  else if (erst > BUDGET_SOLL) warnungen.push(`${ctx}: Erstaufruf ${kb(erst)} über Sollwert ${kb(BUDGET_SOLL)}`);

  console.log(`✓ ${m.slug.padEnd(16)} Erstaufruf ${kb(erst).padStart(7)} (Brotli), gesamt ${kb(gesamt).padStart(7)}, ${Date.now() - t0} ms`);
  return { slug: m.slug, erstaufruf: erst, gesamt, shared: [...sharedGenutzt] };
}
const genutzteSchriftenPfad = () => path.join(DIST, "shared/fonts");

// ---------------------------------------------------------------- Ablauf
const nurSlugs = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const auswahl = nurSlugs.length ? manifest.modelle.filter((m) => nurSlugs.includes(m.slug)) : manifest.modelle;
const unbekannt = nurSlugs.filter((s) => !manifest.modelle.some((m) => m.slug === s));
if (unbekannt.length) { console.error(`✗ Unbekanntes Modell: ${unbekannt.join(", ")}`); process.exit(1); }

if (process.argv.includes("--lokal")) {
  warnungen.push("--lokal: Stand der Quell-Repos nicht gegen GitHub geprüft – dieses dist/ nicht ausliefern");
} else {
  const befunde = await pruefeQuellstand(QUELLEN, auswahl.map((m) => m.quelle.repo));
  if (befunde.length) {
    console.error("✗ Quellen entsprechen nicht origin/main, nichts gebaut:");
    for (const b of befunde) console.error("  ✗", b);
    console.error("  Repo aktualisieren (git pull --ff-only) oder zum Ansehen mit --lokal bauen.");
    process.exit(1);
  }
}

fs.mkdirSync(DIST, { recursive: true });
if (!nurSlugs.length) {
  // Vollbau: alles neu, damit nichts Altes stehen bleibt
  for (const e of fs.readdirSync(DIST)) fs.rmSync(path.join(DIST, e), { recursive: true, force: true });
}
fs.rmSync(path.join(DIST, "shared/fonts"), { recursive: true, force: true });
sharedAnlegen();
const rueckwegDatei = path.join(DIST, rueckwegPfad);
fs.writeFileSync(rueckwegDatei, rueckwegCss);
komprimiere(rueckwegDatei);
// Schriften früherer Teilbauten bleiben gültig: bei Teilbau alle Schrift-CSS im dist erneut erfassen
for (const e of fs.existsSync(path.join(DIST, "modelle")) ? fs.readdirSync(path.join(DIST, "modelle")) : []) {
  const d = path.join(DIST, "modelle", e);
  for (const f of fs.readdirSync(d).filter((x) => x.startsWith("schriften.") && x.endsWith(".css")))
    for (const mm of fs.readFileSync(path.join(d, f), "utf8").matchAll(/\/shared\/fonts\/([0-9a-f]+\.woff2)/g)) genutzteSchriften.add(mm[1]);
}
const ergebnisse = [];
for (const m of auswahl) {
  const r = await baueModell(m);
  if (r) ergebnisse.push(r);
}
await baueUebersicht({ manifest, fehler, warnungen, schriftCss, komprimiere, schreibeSchrift: (s) => genutzteSchriften.add(s) });
schriftenKopieren();
for (const f of fs.readdirSync(path.join(DIST, "shared/fonts"))) { /* Schriften sind schon komprimiert (woff2) */ }

if (warnungen.length) { console.log("\nWarnungen:"); for (const w of [...new Set(warnungen)]) console.log("  ⚠", w); }
if (fehler.length) {
  console.error("\nFehler:");
  for (const f of [...new Set(fehler)]) console.error("  ✗", f);
  process.exit(1);
}
console.log("\n✓ Build fertig:", DIST);
