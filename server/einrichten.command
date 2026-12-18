#!/bin/bash
# Richtet auf dem Schulserver den Ordner für die Lernmodelle ein (einmalig, braucht Root).
#
#   bash ~/Projekte/_worktrees/lernmodelle/claude/server/einrichten.command
#
# Legt /srv/lernmodelle/releases an und übergibt ihn dem Deploy-Konto, damit scripts/deploy.sh
# dort Releases ablegen kann. Caddy liest den Ordner nur (in docker-compose.prod.yml als :ro
# eingebunden). Muss VOR dem FiT-Update laufen, sonst legt Docker den Ordner als root an.
# Es werden keine Dateien der FiT-App angefasst.
set -uo pipefail
SERVER="${FIT_DEPLOY_SERVER:-fit-schule}"        # Root-Zugang laut ~/.ssh/config
DEPLOY_KONTO="${LERNMODELLE_DEPLOY_KONTO:-fitdeploy-claude}"
ZIEL="/srv/lernmodelle"
fehler() { echo; echo "✗ $*"; exit 1; }

echo "→ Ordner $ZIEL auf $SERVER anlegen (Besitzer $DEPLOY_KONTO) …"
ssh "$SERVER" "id '$DEPLOY_KONTO' >/dev/null && mkdir -p '$ZIEL/releases' && chown -R '$DEPLOY_KONTO:$DEPLOY_KONTO' '$ZIEL' && chmod 755 '$ZIEL' '$ZIEL/releases' && ls -ld '$ZIEL' '$ZIEL/releases'" \
  || fehler "Einrichten fehlgeschlagen. Auf dem Server wurde höchstens der leere Ordner angelegt."
echo
echo "✓ Fertig. Nächste Schritte: Passwort setzen (server/passwort.command), dann FiT-Update."
