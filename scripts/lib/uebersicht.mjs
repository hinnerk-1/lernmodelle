// Erzeugt die Übersichtsseite (dist/index.html) aus modelle.json.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { ROOT, DIST } from "./gemeinsam.mjs";

const kurz = (b) => crypto.createHash("sha256").update(b).digest("hex").slice(0, 10);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const FONT_URL = "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;600;700&display=swap";

export async function baueUebersicht({ manifest, fehler, schriftCss, komprimiere }) {
  const vorlage = path.join(ROOT, "uebersicht");
  const cache = path.join(ROOT, ".cache/vorschau");
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(path.join(DIST, "v"), { recursive: true });

  const schreibe = (verz, basis, ext, buf) => {
    const name = `${basis}.${kurz(buf)}${ext}`;
    const datei = path.join(DIST, verz, name);
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, buf);
    komprimiere(datei);
    return (verz ? verz + "/" : "") + name;
  };
  const kopiere = (verz, datei) => {
    const buf = fs.readFileSync(path.join(vorlage, datei));
    const e = path.extname(datei);
    return schreibe(verz, path.basename(datei, e), e, buf);
  };

  const icons = {};
  for (const d of ["icon.svg", "favicon.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png"]) icons[d] = kopiere("v", d);
  const css = fs.readFileSync(path.join(vorlage, "style.css"), "utf8");
  const cssName = schreibe("v", "style", ".css", Buffer.from(css));
  const schrift = schriftCss(FONT_URL);
  const schriftName = schreibe("v", "schriften", ".css", Buffer.from(schrift || ""));

  const wm = JSON.parse(fs.readFileSync(path.join(vorlage, "manifest.webmanifest"), "utf8"));
  // Das gebaute Manifest liegt unter v/, die Startseite eine Ebene darüber.
  wm.start_url = "../";
  wm.scope = "../";
  for (const i of wm.icons) i.src = path.basename(icons[i.src]);
  const wmName = schreibe("v", "manifest", ".webmanifest", Buffer.from(JSON.stringify(wm)));

  // Vorschaubilder als WebP (Cache nach Inhalt des PNG)
  const bild = (m) => {
    const png = path.join(ROOT, m.vorschau);
    if (!fs.existsSync(png)) { fehler.push(`Übersicht: Vorschaubild ${m.vorschau} fehlt`); return null; }
    const h = kurz(fs.readFileSync(png));
    const webp = path.join(cache, `${m.slug}.${h}.webp`);
    if (!fs.existsSync(webp)) execFileSync("cwebp", ["-quiet", "-q", "76", "-m", "6", png, "-o", webp]);
    return schreibe("v", m.slug, ".webp", fs.readFileSync(webp));
  };

  let erstes = true;
  const abschnitte = manifest.faecher.map((fach) => {
    const id = "fach-" + fach.toLowerCase().replace(/[^a-z]+/g, "-");
    const kacheln = manifest.modelle.filter((m) => m.fach === fach).map((m) => {
      const img = bild(m);
      const lazy = erstes ? "" : ' loading="lazy"';
      erstes = false;
      const chip = m.prototyp ? '<span class="chip">Prototyp</span>' : "";
      return `        <a class="modell" href="modelle/${m.slug}/" aria-label="${esc(m.titel)} öffnen">
          <img src="${img}" alt="${esc(m.titel)}" width="1180" height="820"${lazy} decoding="async">${chip}
        </a>`;
    });
    if (!kacheln.length) { fehler.push(`Übersicht: Fach „${fach}“ hat kein Modell`); return ""; }
    return `    <section class="fach" aria-labelledby="${id}">
      <h2 class="fach-titel" id="${id}">${esc(fach)}</h2>
      <nav class="gitter" aria-label="Lernmodelle ${esc(fach)}">
${kacheln.join("\n")}
      </nav>
    </section>`;
  });
  for (const m of manifest.modelle) if (!manifest.faecher.includes(m.fach)) fehler.push(`Übersicht: ${m.slug} hat unbekanntes Fach „${m.fach}“`);

  const skript = `{let t0=0,sx=0,sy=0;document.addEventListener('touchstart',e=>{if(e.touches.length===1){sx=e.touches[0].clientX;sy=e.touches[0].clientY}},{passive:true});document.addEventListener('touchend',e=>{if(e.touches.length)return;const p=e.changedTouches&&e.changedTouches[0];if(p&&Math.hypot(p.clientX-sx,p.clientY-sy)>=10)return;const n=performance.now(),el=e.target;if(n-t0<380){e.preventDefault();(el.closest('a,button')||el).click?.()}t0=n},{passive:false})}`;
  const skriptName = schreibe("v", "doppeltipp", ".js", Buffer.from(skript));

  const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="color-scheme" content="only light">
  <meta name="darkreader-lock">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Modell-Sammlung · Lernmodelle</title>
  <meta name="theme-color" content="#f3f1ec">
  <link rel="apple-touch-icon" href="${icons["apple-touch-icon.png"]}">
  <link rel="manifest" href="${wmName}" crossorigin="use-credentials">
  <meta name="apple-mobile-web-app-title" content="Modell-Sammlung">
  <link rel="icon" type="image/svg+xml" href="${icons["icon.svg"]}">
  <link rel="icon" type="image/png" sizes="64x64" href="${icons["favicon.png"]}">
  <link rel="stylesheet" href="${schriftName}">
  <link rel="stylesheet" href="${cssName}">
</head>
<body>
  <main class="wrap">
    <header class="kopf">
      <h1>Modell-Sammlung</h1>
    </header>

${abschnitte.join("\n\n")}
  </main>
  <script src="${skriptName}"></script>
</body>
</html>
`;
  fs.writeFileSync(path.join(DIST, "index.html"), html);
  komprimiere(path.join(DIST, "index.html"));
  console.log(`✓ Übersicht        ${manifest.modelle.length} Modelle`);
}
