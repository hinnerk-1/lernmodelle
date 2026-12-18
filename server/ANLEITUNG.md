# Server: lernmodelle.igs-del-fit.de

Auslieferung über den **Caddy der FiT-App** (Container `fit-app-caddy-1`, Image `caddy:2.8-alpine`).
Der Block steht in `server/Caddyfile.lernmodelle` und ist 1:1 im `Caddyfile` des FiT-Repos
(Branch `claude/lernmodelle-caddy-2026-12-18`) sowie mit Umgebungsvariablen und einem
Nur-Lese-Mount in dessen `docker-compose.prod.yml`. Kein Backend, kein weiterer Container.

## Was der Block tut

| Anforderung | Umsetzung |
|---|---|
| HTTPS erzwungen | Caddy holt das Zertifikat selbst und leitet HTTP automatisch um (301/308). HSTS 1 Jahr, wie bei den anderen Adressen |
| Passwortschutz | `basic_auth` auf dem ganzen Host, Benutzer `fachbereiche`, ein gemeinsames Passwort |
| Hash nicht im Repo | `LERNMODELLE_PASSWORD_HASH` in `/opt/fit-app/.env` (nicht versioniert). Fehlt er, bleibt die Seite gesperrt (Sperr-Hash), und Caddy startet trotzdem |
| Ausnahme | `/favicon.ico` und `/apple-touch-icon*` ohne Anmeldung, liefern 404 und nichts weiter (Safari fragt sonst zweimal nach dem Passwort) |
| Kein Listing, keine Dotfiles, keine Quellkarten | `file_server` ohne `browse`; Pfade mit `/.xyz` oder `.map` → 404 |
| Header | `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, CSP `default-src 'self'` |
| Vorkomprimierung | `file_server { precompressed br gzip }`, kein `encode`: keine Kompression zur Laufzeit |
| Caching | Dateien mit Hash im Namen und alles unter `/shared/`: `public, max-age=31536000, immutable`. Alles andere (HTML): `no-cache` + ETag, unveränderte Dateien kosten eine 304-Antwort |
| Protokolle | kein Zugriffsprotokoll, damit auch kein Benutzername darin |
| HTTP/2 | Caddy spricht es standardmäßig. HTTP/3 bräuchte die UDP-Veröffentlichung von Port 443, die der Server nicht hat; nicht geändert |
| Ratenbegrenzung | Caddy kann das nur mit einem Zusatzmodul. Bewusst nicht eingebaut (keine IP-Sperre, weil alle Schul-iPads eine IP teilen). Schutz: Passwort mit mindestens 12 Zeichen und bcrypt |

## Passwortprüfung: gemessen (Apple M4, lokal, echter Caddy)

Basic Auth schickt das Passwort mit jeder Anfrage. Caddy merkt sich aber erfolgreiche Prüfungen im
Arbeitsspeicher; auch 30 gleichzeitige erste Anfragen lösen nur eine Berechnung aus.

| bcrypt-Kosten | 30 Geräte melden sich gleichzeitig zum ersten Mal an | danach (30 / 200 gleichzeitig) | 10 falsche Passwörter gleichzeitig |
|---|---|---|---|
| 14 (wie die anderen Seiten) | 754 ms | 5 ms / 35 ms | 718 ms |
| **12 (gewählt)** | **215 ms** | 5 ms / 35 ms | 180 ms |

Der Server (2 Kerne) ist langsamer als der M4; die Zahlen dort ergibt der Lasttest. Kosten 12 senkt den
Aufwand je Anmeldung und je falschem Versuch auf ein Viertel. Das schützt das gemeinsam genutzte Caddy der
FiT-App vor einer Rechenspitze, ohne dass ein 12-stelliges Passwort durch Raten angreifbar wird.
Nach einem Neustart von Caddy kostet die erste Anmeldung einmal diese Rechenzeit.

## Einspielen (Reihenfolge)

1. `bash server/einrichten.command` – legt `/srv/lernmodelle/releases` an (Root, einmalig).
2. `bash server/passwort.command` – fragt das Passwort ab, schreibt nur den Hash in die `.env`.
3. FiT-Branch `claude/lernmodelle-caddy-2026-12-18` nach `main` bringen (Pull Request oder Merge) und
   `bash ~/Projekte/FiT-Matrix/deploy/update-fit-schule.command` ausführen. Das erzeugt Caddy neu
   (alle Adressen des Servers sind wenige Sekunden weg). Danach `docker exec fit-app-caddy-1 caddy validate`.
4. `scripts/deploy.sh` – erstes Release hochladen, danach Smoke-Test.

## Rückweg

- Die alte FiT-Version läuft wie vorher, wenn `main` auf `8220a22` zurückgesetzt und
  `update-fit-schule.command` erneut ausgeführt wird (Caddy fällt auf den alten Stand zurück).
- Nur die Lernmodelle abschalten: Block aus dem `Caddyfile` nehmen, Caddy neu erzeugen.
- Ein fehlerhaftes Release: `ssh fit-schule-claude "ln -sfn <altes-release> /srv/lernmodelle/current"`.
