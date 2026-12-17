# Modell-Sammlung – Übersichtsseite

Schlichte Übersichtsseite aller interaktiven Lernmodelle, geordnet nach Fächern. Jedes Modell ist als Button ausschließlich über einen Screenshot seiner geladenen Seite dargestellt und verlinkt auf die jeweilige GitHub-Pages-Fassung.

## Enthaltene Modelle nach Fächern (11 Modelle)

### Biologie
1. Die Zelle – https://hinnerk-1.github.io/zelle/
2. Die Codesonne – https://hinnerk-1.github.io/codesonne/
3. Modellauge 3D (Sek I & II) – https://hinnerk-1.github.io/modellauge-3d/

### Chemie
4. Das Periodensystem – https://hinnerk-1.github.io/periodensystem/
5. Die Formelwerkstatt – https://hinnerk-1.github.io/formelwerkstatt/

### Physik
6. Stromkreis 3D (Reihe, Parallel & Elektronenfluss) – https://hinnerk-1.github.io/stromkreis-3d/
7. 3D-Tellurium (Sonne, Erde & Mond) – https://hinnerk-1.github.io/Tellurium/
8. Sonnenbahn & Schatten (IGS Delmenhorst) – https://hinnerk-1.github.io/Tellurium/igs-delmenhorst.html

### Mathematik
9. Die Mathewerkstatt – https://hinnerk-1.github.io/mathewerkstatt/
10. Die Analysiswerkstatt – https://hinnerk-1.github.io/analysiswerkstatt/
11. Die Funktionswerkstatt – https://hinnerk-1.github.io/funktionswerkstatt/

## Screenshots aktualisieren
Die Screenshots werden lokal über `scripts/screenshots.mjs` (lokaler HTTP-Server + Headless Chrome bei 1180×820) erzeugt:

```bash
node scripts/screenshots.mjs
```

## Stand
17.12.2026: Überschrift auf „Modell-Sammlung“ geändert, Seite nach Fächern (Biologie, Chemie, Physik, Mathematik) gegliedert, 3D-Modellauge (Testphase) und 3D-Stromkreis ergänzt.
