# Akte Vanillekipferl

Eine 15-minütige Ermittlungsrunde für sechs Teams. Die Spielleitung startet alle Teams gemeinsam. Zum Spielen genügt ein Smartphone pro Tisch.

## Auf einem Laptop starten

1. **ZIP vollständig entpacken.** Auf dem Laptop muss Node.js 24 oder neuer installiert sein. Die App bringt den QR-Generator mit und verwendet das in Node enthaltene SQLite.
2. **Server starten.** Unter Windows auf `START-WINDOWS.cmd` doppelklicken. Unter macOS oder Linux im entpackten Ordner `node server.mjs` ausführen. Das Terminal während der Runde geöffnet lassen.
3. **Spielleitung öffnen.** Am Laptop `http://localhost:8080/leitung` aufrufen. Das beim ersten Start erzeugte Kennwort steht in `daten/spielleitung.txt`.
4. **Spieladresse testen.** Ein Handy mit demselben WLAN verbinden und eine der im Terminal angezeigten LAN-Adressen öffnen, beispielsweise `http://192.168.1.25:8080/`. Die Adresse muss auf allen sechs Geräten den Teameinstieg zeigen. Ein Gäste-WLAN mit Geräteisolierung erfordert einen erreichbaren Spielserver oder ein eigenes gemeinsames Netz.
5. **Karten drucken.** In der Spielleitung „QR-Karten vorbereiten“ wählen und die getestete LAN-Adresse oder öffentliche HTTPS-Adresse eintragen. Beide Karten erzeugen. Den Teameinstieg auf den Tisch legen. Die zweite Karte mit dem **Kuvertcode** kommt in sechs Exemplaren in **Kuvert 03**. Jeder Druckknopf druckt nur die ausgewählte Karte. Ein QR-Code, der noch auf die frühere Sperrakten-Datei zeigt, muss ersetzt werden.

Beide QR-Codes müssen dieselbe Spieladresse verwenden. Im selben Browser bleibt der Teamzugang beim Scannen erhalten. Öffnet die Kamera einen separaten In-App-Browser, kann das Team den gedruckten Kuvertcode im ursprünglichen Browser eingeben oder den Teamcode zum Wiedereinstieg verwenden.

## Am Spielabend

- Die Teams scannen den Einstieg und geben je einen eindeutigen Teamnamen ein. In der Warteansicht können sie sich den privaten **Teamcode** für einen Gerätewechsel notieren. Die Spielleitung kann diese Codes ebenfalls nachsehen.
- Sobald alle bereit sind, startet die Spielleitung die **15-Minuten-Runde**. Auch später beitretende Teams erhalten denselben Endzeitpunkt.
- **Phase I.** Person und Süßigkeit auf den Raumkarten zuordnen und drei vollständig ausgefüllte Räume markieren. Eine erfolgreiche gemeinsame Prüfung versiegelt diese drei Räume. Falsche Prüfungen liefern eine allgemeine Rückmeldung. Bis zur nächsten Prüfung gelten nacheinander 15, 30, 45 Sekunden Wartezeit. Die Teams können währenddessen die offenen Zuordnungen bearbeiten.
- **Phase II.** Die beiden Hauptverdächtigen stehen in der Teamakte. Kuvert 03 öffnen und die zweite Karte scannen. Der Hinweis erscheint nach bestätigter Entlastung und gültigem Kuvertcode. Er lässt sich im Abschlussbericht erneut aufklappen.
- **Phase III.** Die beiden offenen Räume ergänzen und den Abschlussbericht einreichen. Bei Annahme wird die Teamakte versiegelt. Die Teams sehen ausschließlich ihre eigene Wertung.
- Beim Zeitablauf zählt der letzte am Server gespeicherte Stand aus jeder Phase. Bei unterbrochener Verbindung merkt das Gerät Eingaben lokal vor. Sie zählen, wenn sie den Server vor Rundenende erreichen. **„Gespeichert ✓“** bestätigt die Übertragung.
- Unter **Live-Auswertung** stehen Rang, Bearbeitungsfortschritt, Phase, Abgabezeit und Wertung. Nach Ablauf kann die Spielleitung Grundpunkte mit einer Begründung berichtigen oder wieder die automatische Wertung aktivieren.
- Für einen Probedurchlauf und anschließend das echte Spiel „Runde zurücksetzen“ verwenden. Dabei beginnt eine neue Anmeldeliste. Die bisherigen Rundendaten bleiben in der Datenbank. Die Karten behalten ihre Gültigkeit, solange Adresse und Datenbank gleich bleiben.

## Wertung

| Leistung | Punkte |
|---|---:|
| Person und Süßigkeit für einen Raum vollständig richtig | 1 je Raum, bis zu 5 |
| Erster vollständig richtiger Abschlussbericht | +3 |
| Zweiter vollständig richtiger Abschlussbericht | +2 |
| Dritter vollständig richtiger Abschlussbericht | +1 |
| Weitere richtige Berichte oder Auswertung bei Zeitablauf | +0 Tempobonus |

Für den Tempobonus gilt ausschließlich die erste angenommene vollständige Abgabe. Fünf richtige Räume im Entwurf bringen bei Zeitablauf fünf Grundpunkte. Für den Bonus braucht es den eingereichten Abschlussbericht. Die Gesamtrangliste sortiert nach Punkten. Bei Punktegleichstand folgen vollständig gelöste Fälle ihrer Abgabereihenfolge. Teams ohne vollständige Abgabe teilen sich bei gleichem Punktestand einen Rang.

## Aufbau und Hosting

Die bisherige HTML-Oberfläche bleibt der Einstieg, ohne Frontend-Framework oder Build-Schritt. Sperrakte, Ermittlungsvermerk und stufenweise Prüfsperre wurden aus der Einzelgeräte-Version übernommen. Die alte Entschlüsselung im Browser und die doppelte Verdächtigenauswahl wurden durch eine Prüfung auf dem Spielserver ersetzt. Das Projekt verwendet das illustrierte Aktencover als Startmotiv.

| Bestandteil | Aufgabe |
|---|---|
| `index.html`, `public/` | Teameinstieg, fünf Raumkarten, Sperrakte, Abschlussbericht und Moderationsansicht |
| `server.mjs` | HTTP-Einstieg, geschützte Moderationszugänge, druckbare QR-Codes und explizite Freigabe der Browserdateien |
| `game.mjs` | Vertrauliche Zuordnung, drei Spielphasen, gemeinsame Zeit und Punkte |
| SQLite in `daten/` | Rundenzeiten, Teams, Gerätezugänge, Zuordnungen, Markierungen, Sperren, Abgabezeit und Punkteberichtigung |
| `test/` | Automatisierte Tests einschließlich eines Durchlaufs mit sechs konkurrierenden Teams |
| `vendor/QRCode/` | Mitgelieferter QR-Generator von Kazuhiko Arase. Lizenzhinweise in `vendor/QRCode-LICENSE` |

Für das Hosting einen **laufenden Node.js-Prozess mit dauerhaft beschreibbarem Datenverzeichnis** verwenden. Der Prozess bedient Teamseite, Spielleitung und API unter derselben Adresse. GitHub kann den Quellcode verwalten. Ein reines GitHub-Pages-Deployment führt den Spielserver nicht aus. Das Repository mit Lösung und Tests bis zur Feier privat halten. Öffentlich bereitgestellt wird lediglich die vom Spielserver ausgelieferte Oberfläche. Bei Betrieb über das Internet eine HTTPS-Adresse mit Reverse Proxy verwenden.

Startbefehl für einen Hoster: `node server.mjs`. Es müssen keine npm-Pakete installiert werden. Eine Instanz betreiben und `DATA_DIR` auf das persistente Volume legen. Bei einer Neuinstallation mit einer frischen Datenbank entstehen ein neuer Kuvertcode und neue Teamakten. Für die Sicherung den Server beenden und das vollständige Datenverzeichnis kopieren.

| Variable | Standard | Verwendung |
|---|---|---|
| `PORT` | `8080` | Port des Spielservers |
| `HOST` | `0.0.0.0` | Bindeadresse |
| `DATA_DIR` | `daten` neben dem Server | Ablage für Datenbank und lokal erzeugtes Kennwort |
| `ADMIN_PASSWORD` | zufälliges Kennwort in `daten/spielleitung.txt` | Festes Kennwort ab zwölf Zeichen, z. B. aus den Secrets des Hosters |

Die Spielzeit und die Abgabereihenfolge entstehen auf dem Server. SQLite serialisiert die Prüfungen. Bei korrekten Abgaben in derselben Millisekunde entscheidet die Reihenfolge der serverseitigen Verarbeitung. Ein alter Tab kann einen neueren Stand dank Versionsprüfung nicht still überschreiben. Die Auswertung nach Fristende wird aus dem eingefrorenen Datenstand berechnet und bleibt auch beim späteren Wiederöffnen verfügbar.

## Tests ausführen

Im Projektordner `node --test test/spiel.test.mjs` ausführen. Die Tests verwenden isolierte Datenbanken und eine steuerbare Testuhr. Sie starten keine Spielrunde in den Veranstaltungsdaten.
