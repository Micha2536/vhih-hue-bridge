# vHiH Hue Bridge

Eine virtuelle homee-Bridge und das Hue-Panel in einem Docker-Container. Das Projekt verbindet eine lokale Philips Hue Bridge mit „homee in homee“. Das Panel bietet Kopplung, Einstellungen, Gerätesuche, Live-Log, Diagnose und einen Download der Gerätezuordnungen.

**Testversion für Neuinstallationen** auf einem separaten Linux-Gerät. Eine laufende native Installation von test22 bitte behalten. Die Docker-Installation vergibt eigene Zugangsdaten und eine neue virtuelle Identität. Der Wiedererkennungsmechanismus für eine bestehende homee-Kopplung gehört nicht zu diesem Installer.

[Installation](#auf-dem-raspberry-pi-installieren) · [Anmeldung](#erster-start) · [Screenshots](#einblick-ins-panel)

## Auf dem Raspberry Pi installieren

1. Im [Release-Bereich](https://github.com/Micha2536/vhih-hue-bridge/releases) die Datei `vhih-install.sh` herunterladen. Bei einem privaten Repository ist ein freigeschaltetes GitHub-Konto nötig.
2. Die Datei in das Benutzerverzeichnis des Pi kopieren und als normaler Benutzer ausführen.

```bash
cd ~
bash vhih-install.sh
```

Der Installer entpackt das Projekt nach `~/vhih-hue-bridge`, zeigt erforderliche Systemänderungen an, baut das Image und startet den Container. Für eine andere Panel-Portnummer beim ersten Start z. B. `PANEL_PORT=8090 bash vhih-install.sh` verwenden. Das Skript überschreibt keinen vorhandenen Projektordner. Nach einer abgebrochenen Einrichtung geht es mit `cd ~/vhih-hue-bridge && bash install.sh` weiter.

### Voraussetzungen

* Linux mit Bash, Coreutils, Internetzugriff und einem normalen Benutzer. Zur Installation von Systempaketen werden sudo und APT benötigt. Der Installer unterstützt 64-Bit Raspberry Pi OS und Debian 12/13 sowie Ubuntu 22.04, 24.04 und 26.04, jeweils ARM64 oder AMD64. Andere Linux-Distributionen benötigen eine bereits funktionierende Docker Engine mit Compose v2 und Buildx.
* Fehlen tar, gzip oder Docker, fragt der Installer vor der Installation. Für eine neue Engine verwendet er die signierte Paketquelle von Docker. Fehlende Compose- und Buildx-Erweiterungen prüft er einzeln. Bei kollidierenden Systempaketen erfolgt keine automatische Entfernung. Es gibt keine automatische Aufnahme in die Docker-Gruppe. Bei Bedarf verwendet das Skript sudo für Docker.
* Lokale Hue Bridge mit v2-API und eine homee-Zentrale mit „homee in homee“. Freie Ports TCP 8080 (Panel), TCP 7681 (homee) und UDP 15263 (Discovery). Linux-Hostnetzwerk für die lokale Discovery. Pro Host nur eine Instanz. Keine Portweiterleitung ins Internet einrichten.
* [Docker für Debian](https://docs.docker.com/engine/install/debian/) · [Docker für Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Raspberry Pi OS](https://docs.docker.com/engine/install/raspberry-pi-os/)

## Erster Start

```bash
cd ~/vhih-hue-bridge
cat data/access.json
```

Die Installation erzeugt zwei zufällige Passwörter. Dein persönliches homee-Passwort bleibt außen vor. Den Inhalt von `access.json` bitte geheim halten.

| Wo meldest du dich an? | Benutzer | Passwort aus `data/access.json` |
| --- | --- | --- |
| Hue-Panel im Browser | `admin` | Wert im Feld `admin` |
| „homee in homee“ beim Hinzufügen der Bridge | `homee` | Wert im Feld `homee` |

Bei einem normalen Container-Neustart bleiben die Zugangsdaten und die Kennung im Verzeichnis `data/` erhalten.

1. Im Browser die angezeigte Adresse des Pi aufrufen, z. B. `http://raspberrypi.local:8080/`. Mit Benutzer **admin** und dem Wert von **admin** anmelden.
2. Die private IPv4-Adresse der Hue Bridge speichern. Die runde Link-Taste auf der Bridge drücken und im Panel **Koppeln** wählen. Das direkte Koppeln erfolgt über HTTPS. Der erste akzeptierte Zertifikat-Fingerabdruck wird lokal gespeichert. Bei einem Zertifikatswechsel ist eine erneute Kopplung nötig.
3. **Starten** wählen. Sobald die Geräteliste geladen ist, in der homee-App über „homee in homee“ die virtuelle Bridge hinzufügen. Kennung **HUEBRIDGE** oder IP des Pi, Benutzer **homee** und das generierte Passwort aus dem Feld `homee` verwenden.
4. Eine einzelne Lampe und die Rückmeldung über die Hue-App prüfen. Im Live-Log lassen sich Richtung und Attribut-ID filtern. Eine angenommene Hue-Anfrage ist keine Bestätigung der tatsächlichen Schaltstellung.

Der Panel-Login verwendet HTTP Basic über HTTP. Die homee-API nutzt HTTP und WebSocket. Nur im vertrauenswürdigen, zugriffsbeschränkten Heimnetz betreiben. Der Status „homee“ zeigt einen geöffneten WebSocket. Er kann die interne Zuordnung im physischen homee nicht prüfen.

## Betrieb und Sicherung

```bash
cd ~/vhih-hue-bridge
docker compose ps
docker compose logs --tail 100
docker compose restart
docker compose down
docker compose up -d
```

Bei Bedarf sudo vor docker setzen. Der Container startet mit Docker automatisch, sofern er nicht bewusst gestoppt wurde. „Stoppen“ im Panel beendet den Bridge-Prozess, das Panel bleibt erreichbar. Wenn der Container neu startet, wird eine gekoppelte Bridge automatisch gestartet.

Das Verzeichnis **data/** enthält Passwörter, Hue-Konfiguration, Identität, Token und Gerätezuordnungen. Für einen vollständigen Umzug den Container stoppen, das ganze Verzeichnis privat sichern und nur am neuen Standort wiederherstellen. Der JSON-Download im Panel enthält nur den gespeicherten Gerätestand. Er ersetzt weder die Zugangsdaten noch eine Sicherung des physischen homee.

Lampen, Räume, Zonen und unterstützte Sensoren werden beim Start erkannt. Das System behält bekannte Geräte- und Attribut-IDs bei, reserviert fehlende Geräte und meldet Konflikte. Das Hinzufügen neuer Geräte erfordert einen Neustart des Bridge-Prozesses. Die alten Nummernbereiche können bei hohen Hue-Nummern überlappen. Konflikte werden gemeldet statt eine bestehende ID zu überschreiben.

## Entwicklung

Alternativ nach dem Klonen im Projektordner `bash install.sh` ausführen. Für lokale Tests mit Node.js 24 dienen `npm ci` und `npm test`. `bash release.sh` erzeugt aus dem letzten Commit die eigenständige Installationsdatei. Die Tests simulieren Heimgeräte. Eine reale Hue- und homee-Kopplung muss zusätzlich am Zielsystem geprüft werden.

Das Projekt baut auf [homeejs von Tobias Graf](https://github.com/tobiasgraf/homeejs) auf. Unabhängiges Community-Projekt ohne Verbindung zu den Herstellern. Siehe NOTICE und LICENSE.

## Einblick ins Panel

Die Screenshots zeigen das Panel mit Beispieldaten.

### Konfiguration

Hier koppelst du die Hue Bridge, startest den Dienst und siehst, ob Hue und homee verbunden sind.

![Konfiguration mit Verbindungsstatus, Dienststeuerung und Geräteabfrage](docs/settings.png)

### Geräte

Ein Klick auf die Leselampe zeigt ihre Attribute mit ID, Wertebereich und aktuellem Wert. Die IDs gehören zur virtuellen Bridge. Die homee-Zentrale vergibt eigene lokale IDs.

![Geräteübersicht mit aufgeklappten Attributen für Schalten und Dimmen](docs/devices.png)

### Live-Log

Die Richtung zeigt, ob eine Änderung von Hue kam oder homee einen Befehl gesendet hat. Mit dem Filter kannst du die Meldungen zu einem Gerät verfolgen.

![Live-Log mit Statusänderungen, Schaltbefehl und Hue-Bestätigung](docs/events.png)
