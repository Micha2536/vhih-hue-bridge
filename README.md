# vHiH Hue Bridge

Verbinde deine Philips Hue Bridge über „homee in homee“ mit deiner homee-Zentrale.

**Neu in Beta 8** · Schalte Lampen, Räume und Zonen im Panel und stelle Helligkeit, Farbe und Farbtemperatur ein. [Zur Lichtsteuerung](#licht-im-panel-steuern) · [Bestehende Installation aktualisieren](#update-auf-beta-8)

## Schnellstart

Für eine **Neuinstallation mit [Beta 8](https://github.com/Micha2536/vhih-hue-bridge/releases/tag/v0.1.0-beta.8)** empfehlen wir Raspberry Pi OS Lite (64 Bit) und ein LAN-Kabel. Pi, Hue Bridge und homee müssen im selben Heimnetz sein.

**1. Auf dem Pi installieren**

Kopiere den gesamten Block als normaler Benutzer ins Terminal. Fehlt Docker, fragt der Installer vor der Installation nach.

```bash
cd ~ &&
wget -O vhih-install.sh https://github.com/Micha2536/vhih-hue-bridge/releases/download/v0.1.0-beta.8/vhih-install.sh &&
bash vhih-install.sh
```

**2. Zugangsdaten anzeigen**

Nach erfolgreicher Installation zeigt der Installer die Adresse des Panels an. Mit diesem Befehl siehst du die beiden Passwörter. Halte sie geheim.

```bash
cat ~/vhih-hue-bridge/data/access.json
```

**3. Hue koppeln**

Öffne die angezeigte Panel-Adresse auf dem Handy oder PC. Melde dich mit `admin` und dem Passwort aus dem Feld `admin` an. Speichere die IP deiner **physischen Hue Bridge**. Drücke die runde Taste auf der Hue Bridge und wähle im Panel **Koppeln**, danach **Starten**.

**4. In homee hinzufügen**

Sobald das Panel die Geräte anzeigt, wähle in der homee-App **„homee in homee“**. Verwende die Kennung `HUEBRIDGE` oder die **IP aus der Panel-Adresse** (ohne Port). Melde dich mit `homee` und dem Passwort aus dem Feld `homee` an.

**Schaltprobe** · Schalte eine Lampe in homee ein und in der Hue-App wieder aus. Zeigt homee danach „Aus“, funktioniert auch die Rückmeldung.

---

[Installation und ZIP](#auf-dem-raspberry-pi-installieren) · [Eigene IP](#macvlan) · [Voraussetzungen](#voraussetzungen) · [Anmeldung](#erster-start) · [Sicherung](#betrieb-und-sicherung) · [Screenshots](#einblick-ins-panel)

## Auf dem Raspberry Pi installieren

**Schnellstart abgeschlossen?** Dann kannst du die folgenden Installationsvarianten überspringen. Bei einer Neuinstallation erzeugt die virtuelle Bridge eine eigene Kennung und neue Zugangsdaten. Bestehende homee-Kopplungen werden nicht übernommen.

Der Installer prüft beim ersten Start **TCP 7681 und UDP 15263**. Sind beide frei, nutzt die Bridge die IP des Pi. Ist mindestens einer belegt, erhält sie automatisch über [Macvlan und DHCP](#macvlan) eine eigene IP. Reserviere diese IP einmal im Router für die angezeigte MAC-Adresse. Eine gespeicherte Macvlan-Konfiguration bleibt bei Updates und Neustarts erhalten.

### Aus dem Projektordner installieren

Wenn du das Repository geklont oder über **Code → Download ZIP** heruntergeladen und entpackt hast, öffne auf dem Pi den Ordner mit [`install.sh`](install.sh) und `compose.yaml`. Führe dort als normaler Benutzer diesen Befehl aus.

```bash
bash install.sh
```

Lass den vollständigen Projektordner auf dem Pi. Der Installer verwendet die Dateien darin, richtet bei Bedarf Docker ein, baut das Image und startet den Container. Für einen anderen Panel-Port kannst du beim ersten Start z. B. `PANEL_PORT=8090 bash install.sh` verwenden.

Die folgenden Beispiele gehen vom Projektordner `~/vhih-hue-bridge` aus. Wenn dein entpackter Ordner `vhih-hue-bridge-main` heißt, passe den Pfad entsprechend an.

### Alternative für den Einzeldatei-Download

Diesen Schritt überspringst du, wenn du schon aus dem Projektordner installiert hast. Die eigenständige Datei `vhih-install.sh` findest du ausschließlich unter **Assets** im [GitHub-Release](https://github.com/Micha2536/vhih-hue-bridge/releases/tag/v0.1.0-beta.8).

Kopiere die Datei ins Home-Verzeichnis des Pi und starte sie als normaler Benutzer.

```bash
bash ~/vhih-install.sh
```

Die Datei entpackt das Projekt nach `~/vhih-hue-bridge` und ruft dort `install.sh` auf. Ein vorhandener Ordner bleibt unangetastet. Falls die Installation nach dem Entpacken abbricht, kannst du sie mit `cd ~/vhih-hue-bridge && bash install.sh` fortsetzen.

### Macvlan

Mit Macvlan erhält die virtuelle Bridge eine eigene IPv4-Adresse im LAN. Verwende einen per Ethernet verbundenen Linux-Rechner mit regulärer Docker Engine (kein Rootless-Modus). Switch und Netzwerkadapter müssen mehrere MAC-Adressen zulassen. Der Pi selbst kann die Container-IP standardmäßig nicht direkt erreichen. Öffne das Panel von einem anderen Gerät im LAN. [Docker-Dokumentation](https://docs.docker.com/engine/network/drivers/macvlan/)

#### Automatische IP mit fester MAC-Adresse (ab Beta 3)

```bash
bash install.sh --macvlan
```

Für die Einzeldatei verwende bei einer Neuinstallation `bash ~/vhih-install.sh --macvlan`. Der Installer erkennt die LAN-Schnittstelle über die Standardroute. Bei mehreren Schnittstellen kannst du beispielsweise `bash install.sh --macvlan auto eth0` verwenden.

1. Der Router vergibt per DHCP eine IP. Der Installer zeigt die Panel-Adresse und die MAC-Adresse des Containers an.
2. **Reserviere diese IP einmal im Router für die angezeigte MAC-Adresse** (Gerätename `vhih-hue`). Ohne Reservierung kann sich die IP ändern. Die Reservierung gilt für den Container, der Pi hat eine andere MAC-Adresse.
3. Öffne das Panel von einem anderen Gerät im LAN. Verwende die reservierte IP auch für „homee in homee“.

Die einmal erzeugte MAC-Adresse steht in `data/lan.mac` und in `.env`. Bewahre beides beim Aktualisieren auf. Starte keine Kopien mit derselben MAC gleichzeitig. DHCP läuft dauerhaft in einem kleinen Hilfscontainer, der den Netzwerkzugang mit der Bridge teilt und keinen Zugriff auf die Bridge-Daten hat. Die IP wird bei jeder Lease-Erneuerung vom Router bestätigt. Ab Beta 4 wählt der Installer automatisch den Kompatibilitätsmodus, falls die Docker Engine älter als 28 ist oder Compose die moderne Netzwerkkonfiguration ablehnt. So funktioniert die Einrichtung auch mit Compose 2.18.1. In diesem Modus entfernt der Hilfscontainer zuerst die vorläufige Docker-Adresse und setzt seine gespeicherte MAC, bevor er eine IP beim Router anfordert. Für die tatsächliche LAN-IP ist die Ausgabe des Installers maßgeblich. Hintergrund zu [Compose ab 2.33.1](https://docs.docker.com/reference/compose-file/networks/#enable_ipv4) und [Docker Engine 28](https://docs.docker.com/engine/release-notes/28/).

Falls der Router keine Adresse liefert, prüfe `docker compose logs dhcp`, die LAN-Schnittstelle und die DHCP-Einstellungen. Nach einer Korrektur startet `bash install.sh` mit der gespeicherten Auswahl. Die aktuelle IP zeigt `docker compose exec dhcp ip -4 addr show dev eth0`.

#### Alternative mit manuell festgelegter IP

Wähle im selben Subnetz wie Pi, Hue und homee eine **freie Adresse außerhalb des DHCP-Bereichs**. Ersetze die Beispiel-IP. Der Installer prüft lokale Adressen, Gateway, Subnetz und den Nachbar-Cache. Auch ein ausgeschaltetes Gerät könnte die Adresse bereits verwenden.

Im aktuellen Projektordner funktioniert die Erstinstallation oder der Wechsel aus dem Host-Modus so.

```bash
bash install.sh --macvlan 192.168.1.220
```

Alternativ bei einer Neuinstallation mit der Einzeldatei ab Beta 2 gilt `bash ~/vhih-install.sh --macvlan 192.168.1.220`. Bei mehreren Netzwerkkarten kannst du Schnittstelle und Gateway vorgeben, etwa mit `bash install.sh --macvlan 192.168.1.220 eth0 192.168.1.1`.

* Das Panel liegt im Beispiel auf `http://192.168.1.220:8080/`. Für „homee in homee“ gilt dieselbe IP. Im Panel trägst du weiterhin die Adresse der **physischen Hue Bridge** ein.
* Bei einem Wechsel wird der Container kurz gestoppt. Sichere vorher `data/` und `.env`. Aktualisiere bei einer älteren Installation zuerst die Projektdateien im bestehenden Verzeichnis. Behalte `data/` und `.env` bei. Prüfe danach, ob homee die Bridge unter der neuen IP erreicht.
* Die Auswahl bleibt in `.env` gespeichert. Weitere Aufrufe von `bash install.sh` und `docker compose up -d` übernehmen sie. Mit `bash install.sh --host` kehrst du zur IP des Pi zurück.

### Voraussetzungen

* Linux mit Bash, Coreutils, Internetzugriff und einem normalen Benutzer. Zur Installation von Systempaketen werden sudo und APT benötigt. Der Installer unterstützt 64-Bit Raspberry Pi OS und Debian 12/13 sowie Ubuntu 22.04, 24.04 und 26.04, jeweils ARM64 oder AMD64. Andere Linux-Distributionen benötigen eine bereits funktionierende Docker Engine mit Compose v2 und Buildx.
* Ab Beta 5 verwendet Docker BuildKit auf ARMv7 (32 Bit) automatisch Node.js 22 auf Debian Bookworm und auf ARM64 und AMD64 Node.js 24. Für ARMv7 müssen Docker Engine, Compose und Buildx bereits installiert sein. Die automatische Installation von Docker-Paketen ist auf 64-Bit-Systeme beschränkt. ARMv7 wird unter Emulation getestet. Bei einer Neuinstallation empfehlen wir Raspberry Pi OS 64 Bit.
* Fehlen tar, gzip oder Docker, fragt der Installer vor der Installation. Für eine neue Engine verwendet er die signierte Paketquelle von Docker. Fehlende Compose- und Buildx-Erweiterungen prüft er einzeln. Bei kollidierenden Systempaketen erfolgt keine automatische Entfernung. Es gibt keine automatische Aufnahme in die Docker-Gruppe. Bei Bedarf verwendet das Skript sudo für Docker.
* Lokale Hue Bridge mit v2-API und eine homee-Zentrale mit „homee in homee“. Benötigte Ports auf der gewählten IP sind TCP 8080 (Panel), TCP 7681 (homee) und UDP 15263 (Discovery). Pro Host nur eine Instanz. Keine Portweiterleitung ins Internet einrichten.
* [Docker für Debian](https://docs.docker.com/engine/install/debian/) · [Docker für Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Raspberry Pi OS](https://docs.docker.com/engine/install/raspberry-pi-os/)

### Vor dem Build

Auf 32-Bit-Debian-Systemen (armhf) prüft der Installer zuerst die installierte Version von `libseccomp2`. Raspbian 10 mit Version 2.3.3 unterstützt die benötigten Zeitabfragen im Container nicht. Bei Versionen unter 2.4.2 bricht die Installation vor Docker-Änderungen ab. Auch neuere Pakete benötigen Unterstützung für die time64-Systemaufrufe. [Hintergrund zu ARM und time64](https://github.com/alpinelinux/docker-alpine/issues/134)

Der Installer prüft die Docker-Plattform, die benötigten Compose-Funktionen, Buildx und die ausgewählte Netzwerkkonfiguration. Er führt Node.js und npm sowie bei DHCP die benötigten Alpine-Werkzeuge in kurzlebigen Containern ohne Netzwerkzugriff aus. Docker lädt fehlende Images vor dem Test. Bei einem Fehler bleiben laufende Container erhalten. Ein erfolgreicher Test garantiert weder den Zugriff auf die npm-Registry beim Build noch eine Antwort des DHCP-Servers.

### Prüfung der homee-Ports

Bei der automatischen Auswahl löst nur ein belegter homee-Port den Wechsel zu Macvlan aus. Ist allein der Panel-Port belegt, ändere `PANEL_PORT` in `.env` und wiederhole die Installation. Bei mehreren Netzwerkkarten kannst du die Schnittstelle für den automatischen Wechsel mit `VHIH_LAN_INTERFACE=eth0 bash install.sh` vorgeben.

Mit `--host` forderst du ausdrücklich den Host-Modus an. Sind Ports belegt, bricht dieser Wechsel ab und die laufende Macvlan-Installation bleibt erhalten. Der Installer stoppt keine fremden Dienste. Bei zwei Bridges mit derselben Kennung verwende die jeweilige IP in homee. Beim Containerstart und vor dem Start der Bridge prüft der Dienst beide homee-Ports im eigenen Netzwerk erneut.

### Automatische Umschaltung auf einem freien Test-Pi erproben

Für eine Neuinstallation auf einem per LAN angeschlossenen Pi verwende **anstelle** des normalen Installationsbefehls `bash vhih-install.sh --test-ports` (Einzeldatei) oder `bash install.sh --test-ports` (Projektordner). Python 3 belegt beide homee-Ports kurz auf 127.0.0.1, während die reguläre Portprüfung läuft. Die Testsockets schließen sich direkt nach der Erkennung. Sind die Ports schon belegt, verwende den normalen Installer.

Das ist eine echte Installation. Die Bridge startet mit eigener DHCP-Adresse. Nach dem Test bleibt Macvlan gespeichert. Zum Wechsel zur Host-IP verwende im Projektordner `bash install.sh --host`. Für den Netzwerktest reicht es, das Panel aufzurufen. Eine Kopplung mit Hue oder homee ist dafür nicht nötig.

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

1. Im Browser die angezeigte Panel-Adresse aufrufen, z. B. `http://raspberrypi.local:8080/`. Mit Benutzer **admin** und dem Wert von **admin** anmelden.
2. Die private IPv4-Adresse der Hue Bridge speichern. Die runde Link-Taste auf der Bridge drücken und im Panel **Koppeln** wählen. Das direkte Koppeln erfolgt über HTTPS. Der erste akzeptierte Zertifikat-Fingerabdruck wird lokal gespeichert. Bei einem Zertifikatswechsel ist eine erneute Kopplung nötig.
3. **Starten** wählen. Sobald die Geräteliste geladen ist, in der homee-App über „homee in homee“ die virtuelle Bridge hinzufügen. Kennung **HUEBRIDGE** oder die IP der virtuellen Bridge, Benutzer **homee** und das generierte Passwort aus dem Feld `homee` verwenden.
4. Eine einzelne Lampe und die Rückmeldung über die Hue-App prüfen. Im Live-Log lassen sich Richtung und Attribut-ID filtern. Eine angenommene Hue-Anfrage ist keine Bestätigung der tatsächlichen Schaltstellung.

Der Panel-Login verwendet HTTP Basic über HTTP. Die homee-API nutzt HTTP und WebSocket. Nur im vertrauenswürdigen, zugriffsbeschränkten Heimnetz betreiben. Der Status „homee“ zeigt einen geöffneten WebSocket. Er kann die interne Zuordnung im physischen homee nicht prüfen.

## Licht im Panel steuern

Unter **Geräte** schaltest du erreichbare Lampen, Räume und Zonen direkt in der Liste. Klappe eine Zeile auf, um Helligkeit, Farbe und Farbtemperatur (CT) einzustellen. Das Panel zeigt nur Funktionen an, die Hue für die jeweilige Ressource meldet. Bei Gruppen kann die Bridge einen gemeinsamen Istwert offenlassen. Ein Strich bedeutet, dass kein aktueller Wert vorliegt.

Dimmen, Farbe und CT schalten das Licht ein. Zum Ausschalten verwende den Schalter. Die Farbtemperatur wird in Kelvin angezeigt, warmes Licht liegt links. Ein Regler sendet beim Loslassen. Der Live-Log-Filter **Panel → Hue** zeigt angenommene Befehle. Die Statuswerte stammen aus den Rückmeldungen der Hue Bridge. Die Zuordnung zu homee bleibt erhalten.

## Lokale Anmeldung mit homee-tool.de

Ab Beta 6 unterstützt die virtuelle Bridge die Browser-Anmeldung für die lokale Geräteansicht. Die Hue Bridge muss gekoppelt sein und der Bridge-Dienst laufen. Warte, bis im Panel Geräte erscheinen. Dafür ist keine Kopplung mit einem physischen homee nötig.

1. Öffne [homee-tool.de im lokalen Modus](http://homee-tool.de/) von einem anderen Gerät im LAN. Das Eingabefeld muss **homee IP** anzeigen. Der Proxy-Modus mit homee-ID funktioniert für die virtuelle Bridge nicht.
2. Trage die IPv4-Adresse aus der Panel-Adresse ohne Protokoll und Port ein. Bei Macvlan ist das die eigene IP des Containers. Das Tool verwendet Port 7681.
3. Verwende den Benutzernamen `homee` und das zugehörige Passwort aus `data/access.json`. Das Tool ist eine externe Webseite und die lokale Verbindung verwendet unverschlüsseltes HTTP. Verwende sie nur, wenn du dem Tool und dem Netzwerk vertraust. Gib dort weder dein persönliches homee-Passwort noch den Panel-Zugang ein.

Unter **Diagnose → homee-Port 7681 testen** öffnet sich die lokale Prüfseite. Sie bestätigt den direkten Zugriff auf die virtuelle Bridge. Die Anmeldung über die externe Website kann der Browser separat blockieren.

Im Panel unter **Live-Log** erscheinen die Voranfrage (falls der Browser sie sendet), das Anmeldeergebnis und die WebSocket-Verbindung. Wenn bei „kein Status“ gar kein Eintrag erscheint, prüfe die IP, den Dienst und die lokale Netzwerkberechtigung des Browsers. Bei 401 prüfe die Zugangsdaten. Die Tool-Verbindung zählt nicht als physischer homee. Funktionen wie System-Backup, Log-Benutzer und Homeegramme eines echten Brain Cube sind nicht verfügbar.

Beta 7 korrigiert die leere Geräteliste bei Batteriesensoren. Nur das Tool erhält die für seine Anzeige erforderlichen kodierten Prozentzeichen und den Systemeintrag für die korrekte Geräteanzahl. CPU-, Speicher- und Festplattenwerte eines Brain Cube sind hier nicht verfügbar und erscheinen als Strich. Die Gerätezuordnungen in homee bleiben unverändert.

## Update auf Beta 8

Für Beta 5, 6 und 7 im Standardordner. Sichere vorher `data/` und `.env` privat. Das Update ersetzt die Programmdateien in `src/` und `web/`, die Paketdateien und die README. Eigene Änderungen an diesen Dateien vorher sichern. Der Container startet kurz neu. Geräte-IDs, Kopplung und gespeicherte Netzwerkeinstellungen bleiben erhalten.

```bash
cd ~/vhih-hue-bridge &&
base=https://github.com/Micha2536/vhih-hue-bridge/releases/download/v0.1.0-beta.8 &&
file=vhih-update-beta8.tar.gz &&
wget -O "$file" "$base/$file" &&
wget -O "$file.sha256" "$base/$file.sha256" &&
sha256sum -c "$file.sha256" &&
tar -xzf "$file" &&
bash install.sh
```

Öffne anschließend das Panel unter der angezeigten Adresse und lade die Seite neu. Schalte unter **Geräte** eine Lampe und prüfe die Rückmeldung in homee. Bei einer bestehenden Kopplung kannst du den Hinweis auf die Link-Taste am Ende der Installation überspringen.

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

Bitte teile bei Fehlerberichten keine Dateien aus `data/`. Prüfe vor dem Hochladen auch Screenshots und Protokolle auf Gerätenamen, Adressen und Zugangsdaten.

## Entwicklung

Für lokale Tests mit Node.js 24 dienen `npm ci` und `npm test`. `bash release.sh` erzeugt aus dem letzten Commit die eigenständige Installationsdatei. Die Tests simulieren Heimgeräte. Eine reale Hue- und homee-Kopplung muss zusätzlich am Zielsystem geprüft werden.

Das Projekt baut auf [homeejs von Tobias Graf](https://github.com/tobiasgraf/homeejs) auf. Unabhängiges Community-Projekt ohne Verbindung zu den Herstellern. Siehe NOTICE und LICENSE.

## Einblick ins Panel

Die Screenshots zeigen das Panel mit Beispieldaten.

### Konfiguration

Hier koppelst du die Hue Bridge, startest den Dienst und siehst, ob Hue und homee verbunden sind.

![Konfiguration mit Verbindungsstatus, Dienststeuerung und Geräteabfrage](docs/settings.png)

### Geräte

Ein Klick auf die Leselampe zeigt ihre Attribute mit ID, Wertebereich und aktuellem Wert. Die IDs gehören zur virtuellen Bridge. Die homee-Zentrale vergibt eigene lokale IDs.

![Geräteübersicht mit Schalter, Dimmer, Farbtemperatur und Farbauswahl](docs/devices.png)

<details>
<summary>Geräteansicht auf dem Smartphone</summary>

<img src="docs/devices-mobile.png" alt="Lichtsteuerung auf dem Smartphone" width="354">

</details>

### Live-Log

Die Richtung zeigt, ob eine Änderung von Hue kam oder homee einen Befehl gesendet hat. Mit dem Filter kannst du die Meldungen zu einem Gerät verfolgen.

![Live-Log mit Statusänderungen, Schaltbefehl und Hue-Bestätigung](docs/events.png)
