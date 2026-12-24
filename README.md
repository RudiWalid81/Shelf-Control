# Shelf Control

Lager- und Haltbarkeits-App mit Login und Cloud-Speicherung (Supabase).

## Einrichtung

1. **Supabase-Projekt anlegen** auf https://supabase.com (kostenlos). Als Region
   **Frankfurt (eu-central-1)** wählen – wichtig für die DSGVO.
2. **Datenbank einrichten:** Im Dashboard *SQL Editor* öffnen, den Inhalt von
   `supabase/schema.sql` einfügen und ausführen.
3. **Zugangsdaten eintragen:** Im Dashboard unter *Project Settings → API* die
   *Project URL* und den *anon public key* kopieren und in `js/config.js` einsetzen.
4. **Anmeldung einstellen** (*Authentication*):
   - *Providers → Email*: aktiv lassen, *Confirm email* eingeschaltet lassen,
     *Minimum password length* auf **8** setzen.
   - *URL Configuration*: bei *Site URL* die Adresse eintragen, unter der die App läuft
     (z. B. `https://deine-domain.de/`). Zusätzlich unter *Redirect URLs* dieselbe
     Adresse ergänzen. Für Tests lokal: `http://localhost:8000/`.
   - *Email Templates*: Texte auf Deutsch anpassen (Bestätigung, Passwort zurücksetzen).
5. **App starten:** Die Dateien auf einen Webserver legen (oder lokal
   `python3 -m http.server 8000` im Projektordner). Kamera-Funktionen brauchen HTTPS
   oder `localhost`.

## Lokaler Modus

Stehen in `js/config.js` noch die Platzhalter, läuft die App wie zuvor ohne Login und
speichert nur im Browser.

## Vor dem Live-Gang (Privatpersonen = personenbezogene Daten)

- `datenschutz.html` und `impressum.html` sind **Platzhalter** – mit echten Angaben füllen
  (z. B. mit einem Datenschutz-Generator) und prüfen lassen.
- Mit Supabase einen Auftragsverarbeitungsvertrag (DPA) abschließen
  (im Dashboard unter *Legal documents*).
- Für E-Mails von einer eigenen Absenderadresse in Supabase unter *Auth → SMTP Settings*
  einen eigenen Mail-Anbieter einrichten (der eingebaute Versand ist stark begrenzt).

## Aufbau

- `index.html`, `css/style.css`, `js/app.js` – die App
- `js/config.js` – Supabase-Verbindung
- `supabase/schema.sql` – Tabellen, Zugriffsregeln, Funktion zum Löschen des Kontos


## Einkaufsliste und Mindestbestände

Für die Cloud-Einkaufsliste einmalig im Supabase SQL Editor die Datei
`supabase/shopping_list.sql` vollständig ausführen. Sie erstellt die Tabellen
`shopping_list` und `stock_thresholds` mit Row Level Security, sodass jeder
angemeldete Nutzer nur seine eigenen Einträge sehen und ändern kann.

Die App fasst Lagerartikel mit gleichem Produktnamen und gleicher Kategorie
zusammen. Wird der eingestellte Mindestbestand unterschritten, wird die fehlende
Menge automatisch auf die Einkaufsliste gesetzt. Sobald wieder genügend Bestand
vorhanden ist, entfernt Shelf Control den automatisch erzeugten Eintrag. Manuelle
Einträge bleiben davon unberührt.

## Als App installieren (PWA)

Shelf Control kann über HTTPS als Progressive Web App installiert werden.
Auf Android Chrome das Browser-Menü öffnen und **App installieren** oder
**Zum Startbildschirm hinzufügen** wählen. Auf iOS Safari **Teilen → Zum
Home-Bildschirm** verwenden. Die PWA-Dateien sind `manifest.json`, `sw.js`
und `icons/icon.svg`.


## Familienmodus

Über das Konto-Menü lässt sich der Familienmodus öffnen. Ein Einladungscode ist
7 Tage gültig und kann bis zu fünfmal verwendet werden. Beim Beitritt werden die
eigenen Artikel und Lagerorte in den gemeinsamen Haushalt übernommen. Artikel,
Lagerorte, Einkaufsliste und Mindestbestände werden anschließend über Supabase
Realtime zwischen den Mitgliedern synchronisiert. Die Einkaufsliste ist damit für
alle Mitglieder desselben Haushalts gemeinsam sichtbar und bearbeitbar. Gemerkte
Barcode-Produkte bleiben kontoindividuell.

Die Datenbank-Erweiterungen müssen in dieser Reihenfolge ausgeführt werden:
`supabase/family_notifications.sql`, anschließend
`supabase/family_security_hardening.sql` und danach
`supabase/shared_family_shopping.sql`. Für bereits bestehende Installationen enthält
`supabase/push_cron_update.sql` die Aktualisierung des täglichen Push-Aufrufs.

## MHD-Push-Erinnerungen

Unter **Benachrichtigungen** lassen sich Push-Nachrichten aktivieren und die
Erinnerungstage (1, 3 und/oder 7 Tage vorher) auswählen. Erforderlich sind HTTPS,
Browser-Benachrichtigungen und ein aktiver Service Worker. Auf iOS muss die PWA
zum Home-Bildschirm hinzugefügt sein. Die Zustellung erfolgt täglich um 07:00 UTC
über die Supabase Edge Function `send-expiry-notifications`. VAPID- und Cron-
Geheimnisse liegen ausschließlich in Supabase Vault und gehören nicht ins Git-
Repository. Die öffentliche VAPID-Komponente in `js/config.js` darf im Browser
stehen.


## Kassenbon-Erkennung

In der Einkaufsliste kann ein Kassenbon fotografiert oder als Bild ausgewählt werden. Die Texterkennung läuft lokal im Browser mit Tesseract.js; das Bild wird nicht an einen Server hochgeladen. Erkannte Produktnamen und Mengen werden vor der Übernahme einzeln angezeigt und können bearbeitet werden. Kategorie, Lagerort und MHD lassen sich in der Prüfübersicht ergänzen. Da ein Kassenbon normalerweise kein Mindesthaltbarkeitsdatum enthält, muss das MHD für jeden übernommenen Artikel anhand der Verpackung ergänzt werden. Erst nach dieser Prüfung werden die ausgewählten Produkte ins Lager übernommen.
