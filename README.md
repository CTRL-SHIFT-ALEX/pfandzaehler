# Pfandzähler

PWA zum Zählen von Pfandflaschen (8 / 15 / 25 ct). Pro 8,50 € Pfand gibt es einen Lottoschein. Läuft nach dem ersten Aufruf komplett offline, alle Daten bleiben in IndexedDB auf dem Gerät.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html` | Alle drei Ansichten (Start, Statistik, Einstellungen) und Dialoge |
| `style.css` | Gestaltung, Hell-/Dunkelmodus nach Systemeinstellung |
| `app.js` | Bedienung, Zählen, Lottoscheine, Gewinne, Export/Import, Navigation |
| `db.js` | Kleiner IndexedDB-Wrapper |
| `stats.js` | Berechnungen und SVG-Vergleichsdiagramm |
| `sw.js` | Service Worker (Offline-Cache) |
| `manifest.json`, `icons/` | Installierbarkeit |

## Lokal testen (Computer)

```bash
cd pfandzaehler
python -m http.server 8000
```

Dann `http://localhost:8000` im Browser öffnen. Offline testen: DevTools → Application → Service Workers → „Offline“ anhaken und neu laden.

## Auf dem Handy testen

Service Worker laufen nur über HTTPS oder `localhost`. Über die WLAN-Adresse (`http://192.168.x.x:8000`) lässt sich die App am Handy zwar bedienen, aber nicht offline nutzen oder richtig installieren. Für den echten Test am Handy:

- **Android:** Handy per USB verbinden, in Chrome am Computer `chrome://inspect` → „Port forwarding“ → `8000` → `localhost:8000`. Dann am Handy `http://localhost:8000` öffnen.
- **iPhone oder einfacher:** direkt über GitHub Pages veröffentlichen (siehe unten).

## Veröffentlichen auf GitHub Pages

1. Neues Repository anlegen und den Inhalt dieses Ordners hochladen (die Dateien gehören ins Wurzelverzeichnis).
2. Settings → Pages → „Deploy from a branch“ → Branch `main`, Ordner `/ (root)`.
3. Nach etwa einer Minute ist die App unter `https://<name>.github.io/<repo>/` erreichbar. Alle Pfade sind relativ, der Unterordner funktioniert also.
4. Am Handy öffnen und zum Startbildschirm hinzufügen (iOS: Teilen → „Zum Home-Bildschirm“, Android: Menü → „App installieren“).

## Updates

Bei jeder Änderung `VERSION` in `sw.js` (und `APP_VERSION` in `app.js`) erhöhen. Die App lädt das Update beim nächsten Start im Hintergrund und nutzt es ab dem Start danach. Daten bleiben erhalten.

## Datensicherung

Einstellungen → „Daten exportieren“ erzeugt eine JSON-Datei (auf dem iPhone über das Teilen-Menü → „In Dateien sichern“). „Daten importieren“ ersetzt alle Daten durch die Sicherung.
