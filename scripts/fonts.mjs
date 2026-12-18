// Lädt die in den Modellen verwendeten Google-Fonts-Schriften einmalig als woff2
// in das Repo (fonts/), damit die ausgelieferten Seiten keinen externen Request
// mehr brauchen. Aufruf: npm run fonts   (nur nötig, wenn eine neue Schrift dazukommt)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, ladeManifest, quellenOrdner } from "./lib/gemeinsam.mjs";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const FONTS = path.join(ROOT, "fonts");
fs.mkdirSync(path.join(FONTS, "files"), { recursive: true });
fs.mkdirSync(path.join(FONTS, "css"), { recursive: true });

const urls = new Set(["https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;600;700&display=swap"]);
const htmlRe = /https:\/\/fonts\.googleapis\.com\/css2?\?[^"'<>\s]+/g;
for (const m of ladeManifest().modelle) {
  const dir = path.join(quellenOrdner(), m.quelle.repo);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".html"))) {
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    for (const u of t.match(htmlRe) || []) urls.add(u.replaceAll("&amp;", "&"));
  }
}

const indexPfad = path.join(FONTS, "index.json");
const index = fs.existsSync(indexPfad) ? JSON.parse(fs.readFileSync(indexPfad, "utf8")) : {};
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

for (const url of urls) {
  if (index[url]) { console.log("vorhanden:", url.slice(0, 90)); continue; }
  const res = await fetch(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`CSS ${res.status}: ${url}`);
  let css = await res.text();
  const treffer = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)];
  for (const t of treffer) {
    const f = await fetch(t[1]);
    if (!f.ok) throw new Error(`Schrift ${f.status}: ${t[1]}`);
    const buf = Buffer.from(await f.arrayBuffer());
    const name = sha(buf).slice(0, 12) + ".woff2";
    fs.writeFileSync(path.join(FONTS, "files", name), buf);
    css = css.replaceAll(t[1], `/shared/fonts/${name}`);
  }
  const cssName = sha(Buffer.from(url)).slice(0, 12) + ".css";
  fs.writeFileSync(path.join(FONTS, "css", cssName), css);
  index[url] = cssName;
  console.log("geladen:", url.slice(0, 90), `(${treffer.length} Dateien)`);
}
fs.writeFileSync(indexPfad, JSON.stringify(index, null, 2) + "\n");
