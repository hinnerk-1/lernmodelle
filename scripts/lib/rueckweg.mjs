import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const rueckwegCss = readFileSync(new URL("../../shared-src/sammlung-rueckweg.css", import.meta.url));
const hash = createHash("sha256").update(rueckwegCss).digest("hex").slice(0, 10);
export const rueckwegPfad = `/shared/sammlung-rueckweg.${hash}.css`;

export function mitRueckweg(html, slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Ungültiger Modell-Slug: ${slug}`);
  const headEnde = /<\/head\s*>/i;
  const bodyStart = /<body(?=[\s>])[^>]*>/i;
  if (!headEnde.test(html) || !bodyStart.test(html)) {
    throw new Error(`Kopf- oder Hauptbereich für den Rücklink fehlt: ${slug}`);
  }

  const stil = `<link rel="stylesheet" href="${rueckwegPfad}">`;
  const navigation = `<nav class="sammlung-rueckweg" aria-label="Modell-Sammlung" data-modell="${slug}"><a href="../../"><span aria-hidden="true">←</span>Zurück zur Modell-Sammlung</a></nav>`;
  return html.replace(headEnde, tag => `${stil}${tag}`).replace(bodyStart, tag => `${tag}${navigation}`);
}
