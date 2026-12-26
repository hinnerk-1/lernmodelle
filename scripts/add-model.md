# Neues Modell aufnehmen

1. **Quelle bereitstellen.** Das Modell liegt als eigenes Repo unter `~/Projekte/<repo>` (oder in `QUELLEN`
   aus `.deploy.env`) und ist eine Seite mit `index.html` (oder einer anderen Einstiegsdatei).
2. **Regeln für das Modell** (der Build meldet Verstöße als Fehler):
   - Alle Pfade **relativ** (`style.css`, `./js/main.js`), nie mit `/` beginnend.
   - Keine externen Adressen (CDN, Google Fonts, Analytics). Schriften dürfen als Google-Fonts-Link
     stehen, wenn vorher `node scripts/fonts.mjs` lief (lädt sie lokal ins Repo).
   - Kein SharedArrayBuffer, WebGPU, Service Worker, `window.open`, keine Import-Map. Kein Fullscreen-API
     ohne Rückfall. WebGL2/WebGL mit Fehlermeldung, wenn nicht vorhanden.
   - three.js: entweder `vendor/three.min.js` (r147) bzw. `three.module.min.js` (r169) – dann wird die
     gemeinsame Kopie erkannt –, oder `import … from "three"` mit `"bareImports"` im Manifest und einer
     passenden Bibliothek in `SHARED_BIBLIOTHEKEN` (`scripts/build.mjs`). Neue Version: Datei unter
     `shared-src/three-<version>/` ablegen und dort eintragen.
   - Größe: Erstaufruf höchstens 5 MB (Warnung), hart 10 MB. Texturen WebP/KTX2 höchstens 2048×2048
     (Standard 1024×1024), Modelle als glTF mit Meshopt/Draco; Schweres nach dem ersten Bild nachladen.
3. **Vorschaubild** nach `bilder/<slug>.png` legen (1180×820; `node scripts/screenshots.mjs` erzeugt sie
   für die bekannten Modelle).
4. **Manifest-Eintrag** in `modelle.json` (an der gewünschten Stelle der Liste):

   ```json
   {
     "slug": "kurzer-name",
     "titel": "Titel für Alt-Text und Beschriftung",
     "fach": "Physik",
     "quelle": { "repo": "ordnername-unter-Projekte", "einstieg": "index.html" },
     "vorschau": "bilder/kurzer-name.png",
     "prototyp": true
   }
   ```

   `"frueher": ["alter-slug"]` leitet eine frühere Adresse auf dieses Modell um.
   `"ordner": ["assets"]` angeben, wenn Skripte Dateien erst zur Laufzeit laden (z. B. Texturen). Der Pfad zählt ab der Einstiegsseite. Modelle aus dem gemeinsamen Projekt `lernmodell-vorlage-3d` haben als `einstieg` `modelle/<name>/index.html`.
   `einstieg` nur angeben, wenn die Seite nicht `index.html` heißt. `prototyp: true` setzt auf der
   Übersicht die Marke „Prototyp“; mit `"bannerEinfuegen": "Text"` fügt der Build zusätzlich den
   Testphase-Hinweis ins Modell ein (nur für Stromkreis-Labor vorgesehen). `bareImports` nur bei
   `import … from "three"`.
5. **Ausliefern:** `scripts/deploy.sh <slug>` (vorher mit `--dry-run` prüfen). Das Skript baut, prüft im
   Browser (Safari-Engine, drei Größen, CSP), lädt als neues Release hoch, schaltet um und führt den
   Smoke-Test aus. Ein Modell, das Budget, Safari-15-Ziel oder CSP verletzt, wird abgelehnt.
6. **Echtgerät:** Abnahmeliste in `ABNAHME-IPAD.md` auf einem Schul-iPad durchgehen.
