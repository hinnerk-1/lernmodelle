#!/bin/bash
# Bringt die Lernmodelle als neues Release auf den Schulserver.
#
#   scripts/deploy.sh [--dry-run] [--ohne-browsertest] [--ohne-smoke] [slug …]
#
#   ohne slug   alle Modelle neu bauen
#   mit slug    nur diese Modelle neu bauen (die übrigen kommen aus dem letzten Build in dist/)
#   --dry-run   baut und prüft lokal, zeigt den Plan; verbindet sich NICHT mit dem Server
#
# Ablauf: bauen (Safari-15-Ziel, Größenbudget, keine externen Adressen, CSP-fähig)
#   → im Browser prüfen (WebKit) → Release hochladen nach <DEPLOY_PFAD>/releases/<Zeitstempel>
#   (unveränderte Dateien werden per Hardlink vom aktuellen Release übernommen)
#   → Symlink <DEPLOY_PFAD>/current atomar umschalten → die letzten 2 Releases behalten
#   → Smoke-Test gegen die echte Adresse (fragt das Passwort ab; es wird nirgends gespeichert).
# Konfiguration steht in .deploy.env (nicht im Repo), Vorlage: .deploy.env.example
set -uo pipefail
cd "$(dirname "$0")/.."

TROCKEN=0; BROWSERTEST=1; SMOKE=1; SLUGS=()
for a in "$@"; do
  case "$a" in
    --dry-run) TROCKEN=1 ;;
    --ohne-browsertest) BROWSERTEST=0 ;;
    --ohne-smoke) SMOKE=0 ;;
    -*) echo "Unbekannte Option: $a"; exit 2 ;;
    *) SLUGS+=("$a") ;;
  esac
done

fehler() { echo; echo "✗ $*"; exit 1; }
[ -f .deploy.env ] || fehler ".deploy.env fehlt (Vorlage: .deploy.env.example)."
# shellcheck disable=SC1091
set -a; . ./.deploy.env; set +a
: "${DEPLOY_HOST:?DEPLOY_HOST fehlt in .deploy.env}"
: "${DEPLOY_PFAD:?DEPLOY_PFAD fehlt in .deploy.env}"
ADRESSE="${DEPLOY_ADRESSE:-https://lernmodelle.igs-del-fit.de}"

echo "→ 1/5  Bauen …"
# Fehlen Modelle in dist/ (z. B. frischer Klon), wird alles gebaut.
FEHLT=$(node -e '
  const fs=require("fs");const m=JSON.parse(fs.readFileSync("modelle.json","utf8")).modelle;
  console.log(m.filter(x=>!fs.existsSync("dist/modelle/"+x.slug+"/index.html")).map(x=>x.slug).join(" "))')
if [ -n "$FEHLT" ] && [ ${#SLUGS[@]} -gt 0 ]; then echo "  (dist/ unvollständig: $FEHLT – baue alles)"; SLUGS=(); fi
node scripts/build.mjs "${SLUGS[@]}" || fehler "Build abgelehnt (Budget, Safari-15-Ziel oder externe Adressen). Nichts hochgeladen."

if [ "$BROWSERTEST" = 1 ]; then
  echo "→ 2/5  Im Browser prüfen (WebKit, 3 Größen) …"
  node scripts/pruefen.mjs "${SLUGS[@]}" > /tmp/lernmodelle-pruefen.log 2>&1 || { tail -30 /tmp/lernmodelle-pruefen.log; fehler "Browser-Prüfung hat Befunde (CSP, fremde Hosts, Fehler). Nichts hochgeladen."; }
  tail -1 /tmp/lernmodelle-pruefen.log
else
  echo "→ 2/5  Browser-Prüfung übersprungen."
fi

ZEIT=$(date +%Y%m%d-%H%M%S)
REL="$DEPLOY_PFAD/releases/$ZEIT"
echo "→ 3/5  Release $ZEIT: $(find dist -type f | wc -l | tr -d ' ') Dateien, $(du -sh dist | cut -f1)"
if [ "$TROCKEN" = 1 ]; then
  echo
  echo "Trockenlauf – es wurde nichts übertragen. Geplant wäre:"
  echo "  ssh $DEPLOY_HOST: mkdir -p $REL; aktuelles Release = Ziel von $DEPLOY_PFAD/current"
  echo "  rsync dist/ → $DEPLOY_HOST:$REL/ (--link-dest = aktuelles Release)"
  echo "  Rechte setzen (Ordner 755, Dateien 644)"
  echo "  $DEPLOY_PFAD/current atomar auf releases/$ZEIT umschalten"
  echo "  alle Releases außer den neuesten 2 entfernen"
  echo "  Smoke-Test gegen $ADRESSE"
  exit 0
fi

echo "→ 4/5  Hochladen und umschalten …"
AKTUELL=$(ssh "$DEPLOY_HOST" "mkdir -p '$DEPLOY_PFAD/releases' && readlink -f '$DEPLOY_PFAD/current' 2>/dev/null || true") || fehler "Server nicht erreichbar."
LINK=()
[ -n "$AKTUELL" ] && [ "$AKTUELL" != "$DEPLOY_PFAD/current" ] && LINK=(--link-dest="$AKTUELL/")
ssh "$DEPLOY_HOST" "mkdir -p '$REL'" || fehler "Release-Ordner nicht anlegbar."
rsync -rlt --delete "${LINK[@]}" dist/ "$DEPLOY_HOST:$REL/" || fehler "Hochladen fehlgeschlagen. current zeigt weiter aufs alte Release."
ssh "$DEPLOY_HOST" "find '$REL' -type d -exec chmod 755 {} + && find '$REL' -type f -exec chmod 644 {} + && ln -sfn 'releases/$ZEIT' '$DEPLOY_PFAD/current.neu' && mv -T '$DEPLOY_PFAD/current.neu' '$DEPLOY_PFAD/current'" || fehler "Umschalten fehlgeschlagen."
# Nur Release-Ordner nach Muster, nie das aktuelle; die neuesten 2 bleiben
ssh "$DEPLOY_HOST" "cd '$DEPLOY_PFAD/releases' && ls -1d [0-9]*-[0-9]* 2>/dev/null | sort -r | tail -n +3 | grep -E '^[0-9]{8}-[0-9]{6}\$' | xargs -r rm -rf --" || echo "  (Aufräumen alter Releases übersprungen)"
echo "  ✓ $ZEIT ist live"

if [ "$SMOKE" = 1 ]; then
  echo "→ 5/5  Smoke-Test gegen $ADRESSE"
  read -r -s -p "  Passwort für ${LERNMODELLE_USER:-fachbereiche}: " LERNMODELLE_PASS; echo
  export LERNMODELLE_USER="${LERNMODELLE_USER:-fachbereiche}" LERNMODELLE_PASS
  node scripts/smoke.mjs "$ADRESSE" || fehler "Smoke-Test hat Befunde. Rollback: ssh $DEPLOY_HOST \"ln -sfn '$AKTUELL' '$DEPLOY_PFAD/current.neu' && mv -T '$DEPLOY_PFAD/current.neu' '$DEPLOY_PFAD/current'\""
fi
