# Server: lernmodelle.igs-del-fit.de

Auslieferung über den **Caddy der FiT-App** (Container `fit-app-caddy-1`, Image `caddy:2.8-alpine`).
Der Block steht in `server/Caddyfile.lernmodelle` und ist 1:1 im `Caddyfile` des FiT-Repos
(Branch `claude/lernmodelle-caddy-2026-12-18`) sowie mit Umgebungsvariablen und einem
Nur-Lese-Mount in dessen `docker-compose.prod.yml`. Kein Backend, kein weiterer Container.

## Was der Block tut

| Anforderung | Umsetzung |
|---|---|
| HTTPS erzwungen | Caddy holt das Zertifikat selbst und leitet HTTP automatisch um (301/308). HSTS 1 Jahr, wie bei den anderen Adressen |
| Zugriff | Öffentlich ohne Anmeldung. Automatische Symbolabfragen für `/favicon.ico` und `/apple-touch-icon*` liefern 404. |
| Kein Listing, keine Dotfiles, keine Quellkarten | `file_server` ohne `browse`; Pfade mit `/.xyz` oder `.map` → 404 |
| Header | `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, CSP `default-src 'self'` |
| Vorkomprimierung | `file_server { precompressed br gzip }`, kein `encode`: keine Kompression zur Laufzeit |
| Caching | Dateien mit Hash im Namen und alles unter `/shared/`: `public, max-age=31536000, immutable`. Alles andere (HTML): `no-cache` + ETag, unveränderte Dateien kosten eine 304-Antwort |
| Protokolle | kein Zugriffsprotokoll |
| HTTP/2 | Caddy spricht es standardmäßig. HTTP/3 bräuchte die UDP-Veröffentlichung von Port 443, die der Server nicht hat; nicht geändert |

## Einspielen (Reihenfolge)

1. `bash server/einrichten.command` – legt `/srv/lernmodelle/releases` an (Root, einmalig).
2. FiT-Branch `claude/lernmodelle-caddy-2026-12-18` nach `main` bringen (Pull Request oder Merge) und
   `bash ~/Projekte/FiT-Matrix/deploy/update-fit-schule.command` ausführen. Das erzeugt Caddy neu
   (alle Adressen des Servers sind wenige Sekunden weg). Danach `docker exec fit-app-caddy-1 caddy validate`.
3. `scripts/deploy.sh` – erstes Release hochladen, danach Smoke-Test.

## Rückweg

- Die alte FiT-Version läuft wie vorher, wenn `main` auf `8220a22` zurückgesetzt und
  `update-fit-schule.command` erneut ausgeführt wird (Caddy fällt auf den alten Stand zurück).
- Nur die Lernmodelle abschalten: Block aus dem `Caddyfile` nehmen, Caddy neu erzeugen.
- Ein fehlerhaftes Release: `ssh fit-schule-claude "ln -sfn <altes-release> /srv/lernmodelle/current"`.
