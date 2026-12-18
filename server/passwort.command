#!/bin/bash
# Setzt das gemeinsame Passwort der Lernmodelle (lernmodelle.igs-del-fit.de, Benutzer "fachbereiche").
#
#   bash ~/Projekte/_worktrees/lernmodelle/claude/server/passwort.command [--neu-starten]
#
# Das Passwort wird nur hier eingetippt (verdeckt, nicht in der History). Der Hash entsteht auf
# diesem Rechner (bcrypt, Kosten 12; Messwerte siehe server/ANLEITUNG.md). Auf den Server geht
# nur der Hash, in /opt/fit-app/.env (vorher gesichert als .env.bak-…). Ohne --neu-starten greift
# er beim nächsten FiT-Update; mit --neu-starten wird Caddy sofort neu erzeugt (alle Seiten des
# Servers sind dabei wenige Sekunden nicht erreichbar).
set -uo pipefail
SERVER="${FIT_DEPLOY_SERVER:-fit-schule}"
APP="/opt/fit-app"
COMPOSE="docker compose -f docker-compose.prod.yml"
fehler() { echo; echo "✗ $*"; exit 1; }

read -r -s -p "Neues Passwort für die Fachbereiche: " EINS; echo
read -r -s -p "Noch einmal: " ZWEI; echo
[ "$EINS" = "$ZWEI" ] || fehler "Die beiden Eingaben stimmen nicht überein. Nichts verändert."
[ "${#EINS}" -ge 12 ] || fehler "Bitte mindestens 12 Zeichen. Nichts verändert."

echo "→ 1/2  Hash bilden (lokal) …"
HASH=$(printf '%s\n' "$EINS" | htpasswd -niBC 12 x | cut -d: -f2- | sed 's/^\$2y\$/$2a$/')
unset EINS ZWEI
[[ "$HASH" =~ ^\$2a\$12\$[./A-Za-z0-9]{53}$ ]] || fehler "Unerwartete Hash-Form. Nichts verändert."

echo "→ 2/2  In die .env eintragen (Sicherung .env.bak-…) …"
ssh "$SERVER" "umask 077 && cd $APP && cp -p .env .env.bak-\$(date +%Y%m%d-%H%M%S) \
  && grep -v '^LERNMODELLE_PASSWORD_HASH=' .env > .env.neu \
  && printf \"LERNMODELLE_PASSWORD_HASH='%s'\\n\" '$HASH' >> .env.neu \
  && cat .env.neu > .env && rm .env.neu" \
  || fehler ".env ließ sich nicht schreiben. Bitte auf dem Server prüfen: $APP/.env"

if [ "${1:-}" = "--neu-starten" ]; then
  echo "→ Caddy neu erzeugen (Seiten kurz nicht erreichbar) …"
  ssh "$SERVER" "cd $APP && $COMPOSE up -d --force-recreate caddy" || fehler "Caddy ließ sich nicht neu starten."
else
  echo "  (Caddy nicht neu gestartet: der Hash greift beim nächsten FiT-Update.)"
fi
echo "✓ Passwort-Hash gespeichert."
