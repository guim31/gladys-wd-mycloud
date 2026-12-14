# WD My Cloud

Behalte ein Western-Digital-NAS **My Cloud** (My Cloud OS 5: EX2 Ultra, PR2100,
PR4100, EX4100, DL2100, DL4100, Mirror Gen 2 …) in Gladys im Blick: Belegung,
Festplatten und ihre Temperatur, Volumes und die Warnungen des NAS. Alles bleibt
in deinem lokalen Netzwerk: Die Integration spricht mit der Weboberfläche des
NAS, die Cloud mycloud.com wird weder gebraucht noch kontaktiert. Nur lesend:
Am NAS wird nie etwas geändert.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration
> folgt dem, was das freie Projekt wdnas_client auf einem My Cloud EX2 Ultra
> liest; erzähl uns auf
> [GitHub](https://github.com/guim31/gladys-wd-mycloud/issues), wie sie mit
> deinem läuft.

Nicht mit Western Digital verbunden. My Cloud ist eine Marke von Western Digital.

## Was du bekommst

Ein Gerät, das NAS, im Tab **Entdecken** der Integration.

### Das NAS

- **Online**: 1, solange das NAS antwortet.
- **Belegter Speicher** und **Freier Speicher**, in % aller Volumes.
- **Prozessor** und **Arbeitsspeicher**: Auslastung in %.
- **Firmware**: die Version von My Cloud OS.

### Volumes

Für jedes Volume (hier `Volume_1`): **Volume_1 Zustand** (Eingebunden, Gesperrt,
Nicht eingebunden) und **Volume_1 Warnung** (1, wenn es gesperrt oder nicht
eingebunden ist).

### Festplatten

Für jeden Schacht: **Festplatte 1 Temperatur**, **Festplatte 1 Zustand** und
**Festplatte 1 Warnung**. Die Zustände sind Intakt, Im Ruhezustand, Zu heiß,
Nicht erkannt, Fehlerhaft und Ausgefallen; die Warnung ist 1 für die letzten
vier. Eine schlafende Festplatte sendet keine Temperatur: Der letzte Wert
bleibt. Die Funktionen folgen dem Schacht, nicht der Festplatte: Eine
ausgetauschte Festplatte behält den Verlauf.

## Bevor du anfängst

### Das Administratorkonto

Die lokale API von My Cloud OS verlangt ein **Administratorkonto**: das der
Weboberfläche (oft `admin`), mit seinem lokalen Passwort (nicht dem von
mycloud.com).

### Eine Sitzung zur Zeit

My Cloud OS hält für das Administratorkonto nur eine Websitzung. Gladys behält
seine Sitzung zwischen den Abfragen und meldet sich deshalb selten an; während
du aber in der Weboberfläche arbeitest, kann jede Seite die Sitzung der anderen
beenden. Endet die Sitzung von Gladys kurz nach einer Anmeldung erneut, meldet
sich Gladys 15 Minuten lang nicht mehr an, damit du in Ruhe arbeiten kannst. Ein
längeres Intervall hilft auch.

## Konfiguration

1. **NAS-Adresse**: die Adresse aus dem Browser, `192.168.1.50` oder der Name des
   NAS. Akzeptiert das NAS nur HTTPS, gib `https://192.168.1.50` ein (sein
   selbstsigniertes Zertifikat wird akzeptiert).
2. **Admin-Benutzername** und **Passwort**.
3. **Aktualisierungsintervall**: alle 1, 2 (Standard), 5 oder 10 Minuten.
4. **Sprache der Namen und Zustände**: die Sprache der Funktionsnamen, der
   Zustände und der Szenenvariablen (Gladys teilt sie der Integration nicht
   mit). Die Namen werden beim Hinzufügen des Geräts festgelegt.

Öffne dann den Tab **Entdecken** und füge das NAS hinzu. Eine später
hinzugefügte Festplatte oder ein neues Volume erscheint dort als Aktualisierung
des Geräts.

## Szenen

Vier Auslöser, von der Integration ausgelöst, ob das NAS zu Gladys hinzugefügt
ist oder nicht:

- **Festplattenproblem**: Eine Festplatte wird Zu heiß, Nicht erkannt,
  Fehlerhaft oder Ausgefallen; erneut, wenn es schlimmer wird. Filter: der
  **Schacht**. Variablen: NAS, Festplatte, Modell, Zustand, Temperatur (°C).
- **Volume-Problem**: Ein Volume wird Gesperrt oder Nicht eingebunden.
  Variablen: NAS, Volume, Zustand.
- **NAS-Warnung**: Eine neue Warnung erscheint in den Benachrichtigungen von My
  Cloud OS (Lüfterausfall, Temperatur, Volume fast voll, Festplatte,
  Firmware …). Filter: die **Stufe** (Kritisch, Warnung, Information).
  Variablen: NAS, Stufe, Meldung, Details, Warnungscode. Warnungen, die beim
  Start der Integration schon da sind, werden nicht gemeldet.
- **NAS nicht erreichbar**: Das NAS hat auf zwei Abfragen nacheinander nicht
  geantwortet (etwa 20 Sekunden auseinander); einmal, bis es wieder antwortet.

Beispiel: „Wenn eine **NAS-Warnung** der Stufe Kritisch kommt, schick mir ihre
Meldung“.

## Dashboard-Widget

Das Widget **WD My Cloud** zeigt die Belegung, die Auslastung von Prozessor und
Speicher und die heißeste Festplatte, dann Festplatten und Volumes, Probleme
zuerst, und die Firmware. Die Schaltfläche **Aktualisieren** liest das NAS
sofort. Die Einstellung **Ausblenden** blendet Prozessor, Speicher, heißeste
Festplatte, Liste oder Schaltfläche aus.

## Verbindung testen

Die Aktion **Verbindung testen** auf der Seite der Integration liest das NAS
sofort und zeigt, was sie gefunden hat (Modell, Firmware, Volumes,
Festplatten), oder warum es fehlschlug. Auch ein abgelehntes Passwort wird dabei
erneut versucht.

## Grenzen

- Weder Lüfterdrehzahl noch Systemtemperatur: Die genutzte API liefert sie
  nicht. Ein Lüfterausfall oder eine Überhitzung kommt trotzdem als
  **NAS-Warnung** an.
- Keine Angabe „Update verfügbar“ unter OS 5: Die Firmware-Version wird
  angezeigt, und My Cloud OS meldet neue Versionen über seine Warnungen.
- Die Belegung ist die Summe aller Volumes: Diese API liefert keine Belegung je
  Volume.
- My Cloud Home und die My Cloud mit einem Schacht (OS 3, Support beendet) sind
  nicht das Ziel: OS 3 wird versucht, ohne Garantie.
- Die Stufe einer Warnung kommt aus ihrem My-Cloud-OS-Code (0xxx kritisch, 1xxx
  Warnung, 2xxx Information), wenn das NAS sie nicht nennt.

## Fehlerbehebung

- **antwortet nicht**: Prüfe die Adresse in einem Browser im selben Netzwerk und
  ob das NAS an ist.
- **Benutzername oder Passwort abgelehnt**: Nimm das Administratorkonto und sein
  lokales Passwort und speichere die Konfiguration. Gladys versucht ein
  abgelehntes Passwort nicht von selbst erneut, damit das Konto nicht gesperrt
  wird.
- **das NAS akzeptiert nur HTTPS**: Gib `https://` vor der Adresse ein.
- **Admin-Sitzung in der Weboberfläche belegt**: Du bist in der Weboberfläche
  angemeldet; Gladys versucht es 15 Minuten später erneut, oder sofort mit
  **Verbindung testen**.
- Ausführliche Protokolle: Setze `LOG_LEVEL=debug` für die Integration.

## Rückmeldungen

Ohne die Hardware entwickelt, nach der API, die
[J-shw/wdnas_client](https://github.com/J-shw/wdnas_client) (MIT) dokumentiert.
Fragen, Antworten deines NAS (anonymisiert) und funktionierende Modelle:
[GitHub-Issues](https://github.com/guim31/gladys-wd-mycloud/issues).
