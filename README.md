# Lernmodelle – Modell-Sammlung

Interaktive Lernmodelle (Biologie, Chemie, Physik), ausgeliefert als **rein statische Dateien** auf
`https://lernmodelle.igs-del-fit.de` ohne Anmeldung (kein Backend). Dieses Repo enthält keine Modell-Quellen, sondern Manifest, Build und
Auslieferung; die Modelle liegen in ihren eigenen Repos unter `~/Projekte/<repo>`.

## Aufbau

| Pfad | Zweck |
|---|---|
| `modelle.json` | Manifest: Reihenfolge, Titel, Fach, Quell-Repo, Vorschaubild, Prototyp-Kennzeichen |
| `uebersicht/` | Vorlage der Übersichtsseite (Stil, Symbole); die HTML-Seite wird aus dem Manifest erzeugt |
| `bilder/` | Vorschaubilder (PNG, per `scripts/screenshots.mjs`); der Build macht kleine WebP-Dateien daraus |
| `shared-src/` | Gemeinsame Bibliotheken (three.js r147 und r169), Laufzeit-Hilfe, Banner-CSS |
| `fonts/` | Einmalig geladene Schriften (woff2), damit nichts von Google kommt |
| `scripts/` | `build.mjs`, `deploy.sh`, `pruefen.mjs`, `smoke.mjs`, `serve-local.mjs`, `fonts.mjs` |
| `dist/` | Build-Ausgabe (nicht im Repo) |

Zielstruktur auf dem Server (`<DEPLOY_PFAD>/current` zeigt auf ein Release):

```
index.html                    Übersicht (aus modelle.json erzeugt)
v/                            Vorschaubilder, Stil und Symbole der Übersicht
modelle/<slug>/index.html     ein Modell, alle Pfade relativ
shared/three-r147/…           gemeinsame Bibliotheken, unveränderlich und versioniert
shared/three-r169/…
shared/three-0.160.0/…
shared/laufzeit-1/laufzeit.js Kontextverlust, DPR-Grenze, Ladefehler-Hinweis
shared/fonts/*.woff2
```

## Was der Build mit jedem Modell macht

- Jede Modellseite erhält oben den Link „Zurück zur Modell-Sammlung“, der in die Übersicht führt.
- Alle Dateien (außer HTML) bekommen einen Inhalts-Hash im Namen, dazu `.br` und `.gz` (Brotli 11, Gzip 9).
- Module werden mit esbuild für **Safari 15 / ES2020** gebündelt; three.js wird nicht eingebettet, sondern
  über den absoluten Pfad `/shared/<lib>/…` geladen (einmal pro Gerät im Cache). Erkannt wird sie am Inhalt (SHA-256),
  nicht am Namen. Import-Maps werden entfernt.
- Inline-Skripte kommen in eigene Dateien (Content-Security-Policy ohne `'unsafe-inline'` für Skripte).
- Google-Fonts-Links werden durch lokale woff2-Dateien ersetzt; `preconnect` und externe Adressen entfallen.
- Verweise auf `hinnerk-1.github.io/<repo>/` werden zu relativen Pfaden auf die Geschwistermodelle.
- `<meta name="robots" content="noindex">`, Manifest mit `crossorigin="use-credentials"`.
- **Build bricht ab**, wenn: Erstaufruf oder Gesamtgröße über 10 MB (Warnung ab 5 MB), Code nicht Safari-15-tauglich,
  externe Adressen/CDN, SharedArrayBuffer/WebGPU/Service Worker/`window.open`/Import-Map, fehlende Dateien,
  ein Link auf ein Modell, das nicht im Manifest steht.

## Befehle

```bash
npm ci                          # einmalig im Worktree
node scripts/build.mjs [slug…]  # bauen nach dist/ (nur wenn alle Quell-Repos sauber und auf origin/main sind)
node scripts/build.mjs --lokal [slug…]  # Arbeitsstand bauen, nur zum Ansehen
node scripts/pruefen.mjs        # alle Seiten in WebKit prüfen (3 Größen, CSP, fremde Hosts, Konsole)
node scripts/serve-local.mjs    # dist/ lokal wie auf dem Server ansehen: http://127.0.0.1:8791/
scripts/deploy.sh --dry-run     # alles lokal prüfen, nichts übertragen
scripts/deploy.sh [slug…]       # bauen, prüfen, Release hochladen, umschalten, Smoke-Test
```

Konfiguration für den Server steht in `.deploy.env` (Vorlage `.deploy.env.example`, nie einchecken).
Neues Modell aufnehmen: siehe `scripts/add-model.md`.

## Hinweise

- `AUFTRAG.md` und `uebersicht/index.alt-github-pages.html` beschreiben den alten GitHub-Pages-Stand und
  bleiben nur zur Nachvollziehbarkeit liegen.
