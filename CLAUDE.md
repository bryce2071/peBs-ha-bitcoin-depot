# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

Karte `custom:pebs-bitcoin-depot` („peBs Bitcoin-Depot“): Bitcoin-Bestand mit allen Käufen, Wert, Gewinn/Verlust, der
Einschätzung „Kurs eher niedrig oder hoch?“ und vielen Diagrammen. Alles steht in `peBs-bitcoin-depot.js`, Daten nur aus
Home Assistant (Zustände und Langzeitstatistik per WebSocket `recorder/statistics_during_period`); echte Beträge und Gebühren
aus „peBs Versicherungen & Verträge“ (Dienst `pebs_versicherungen.daten` mit `teile: ["krypto"]`, Rückgabe `posten` und
`zahlungen`), wenn installiert und `belege` nicht `false`. Eingesetzt im Dashboard
„Finanzen“, Tab „Bitcoin“ (url_path `dashboard-finanzen`, path `bitcoin`) als einzige Karte in einem Abschnitt über drei Spalten.

## Thema → Einstieg

| Thema | Einstieg |
| --- | --- |
| Rechnen: Käufe, Summen, Sparplan, Einschätzung, Reihen für Diagramme | `berechne(cfg, states, roh, jetzt)` – reine Funktion, im Test über `window.__pebsBitcoinDepot` |
| Daten laden (Tage seit 2009, Stunden der letzten 31 Tage, Belege) | `_laden(manuell)`, `_holen`, `_belegeLaden` |
| Belege und Abbuchungen den Käufen zuordnen | in `berechne`: `teilmenge`, `postenOffen`, `zahlungenOffen` |
| Aufbau der Karte, Kennzahlen, Bereiche, Kaufliste | `_darstellen` |
| Diagramme | `linienDiagramm`, `balkenDiagramm`, `ringDiagramm`, `tacho`, gezeichnet in `_zeichnen` |
| Werte beim Zeigen und Tippen | `_tipAnbinden`, `_tipLinie`, `_tipBalken` |
| Zahlen und Daten auf Deutsch | `Format` |
| Editor | `BitcoinDepotEditor` mit `SCHEMA` und `KAUF_SCHEMA` |
| Zugeklappte Erklärungen | `_hilfe`, Texte `HILFE_…` |
| Gemeinsame Bausteine | `PebsPosition`, `PebsAktualisieren` mit `pebsStand`, `PebsMarkieren` (oben in der Datei) |

- Einstellungen stehen im Kopf der Datei und in der README – beides mitpflegen, neue Funktionen auch in den zugeklappten
  Erklärungen.
- Die Karte zeichnet bei Zustandsänderungen höchstens alle 20 Sekunden neu und lädt die Statistik beim Start und alle
  30 Minuten.

## Rechnen

- Käufe kommen aus der Tagesstatistik des Bestands (`state`): erster Wert = Startbestand, jede Zunahme = Kauf, jede
  Abnahme = Abgang; ein Unterschied zwischen letzter Statistik und Live-Zustand zählt als Kauf von heute.
- `kaeufe` aus der Konfiguration ergänzt den erkannten Kauf am selben Tag (±1 Tag): `betrag_eur`, `kurs_eur`, `notiz`;
  mit `btc` und ohne passenden Kauf entsteht ein nachgetragener Kauf.
- Belege (ab 1.1.0 vom 7.12.2026): Kaufbestätigungen (`art` kauf oder reward) werden der Zunahme zugeordnet, deren Menge
  eine Teilmenge der Belege von 3 Tagen davor bis 1 Tag danach trifft (±1 %, mehrere Käufe an einem Tag = eine Zunahme);
  Belohnungen kosten 0 € und zählen nicht als Kauf. Abbuchungen laut Konto gelten für Käufe ohne Beleg (3 Tage davor bis
  5 Tage danach, Summe ±12 % vom Marktwert); schon belegte Abbuchungen werden nicht doppelt verwendet. Belege ohne
  passende Zunahme nennt die Karte unter der Liste.
- Kaufwert in dieser Reihenfolge: `betrag_eur` → Belohnung (0 €) → Kaufbestätigung → Abbuchung laut Konto →
  `betrag_pro_kauf` (nur erkannte Käufe) → Menge × Kurs × (1 + `gebuehren`) (in der Liste mit ≈). Kurs = `kurs_eur`, sonst
  Kaufkurs laut Beleg, sonst Tageskurs (Mittelwert in $ geteilt durch den Wechselkurs des Tages).
- Kennzahl „Gebühren bisher“ nur, wenn Belege Gebühren nennen: Summe und Anteil am Betrag dieser Käufe.
- Sparplan: häufigster Tag im Monat mit mindestens drei Käufen, Käufe ±2 Tage mit 0,6- bis 1,6-fachem Median-Betrag.
- Summen nach der Durchschnittskosten-Methode: Abgänge verringern den Einsatz anteilig.
- Einschätzung über die Tageskurse des letzten Jahres (mindestens 30 Tage): Anteil teurerer Tage (`perzentil`),
  Kurs ÷ Schnitt der letzten 200 Tage (`mayer`), Lage zwischen Tief und Hoch; Stufe aus
  `0,5 · perzentil + 0,5 · klemme((1,5 − mayer) / 0,9)` – ab 0,8 „Sehr niedrig“, ab 0,6 „Eher niedrig“, ab 0,4 „Mittel“,
  ab 0,2 „Eher hoch“, sonst „Sehr hoch“. Wortwahl „niedrig/hoch“, nicht „günstig/teuer“.

## Erklärungen in der Karte

- Jede neue oder geänderte Funktion auch in den zugeklappten Erklärungen beschreiben: „Wichtig zu wissen“ unten in der
  Karte (`HILFE_ALLGEMEIN`) und „So funktioniert's“ unter den Kennzahlen (`HILFE_KENNZAHLEN`) sowie in den Bereichen
  Einschätzung, Kursverlauf, Depotwert und Einsatz, Wo der Kurs heute steht und Deine Käufe (`HILFE_EINSCHAETZUNG`,
  `HILFE_KURS`, `HILFE_DEPOT`, `HILFE_VERTEILUNG`, `HILFE_KAEUFE`).
- Baustein `_hilfe(key, titel, punkte, nachsatz)` wie in peBs-ha-dawarich: `<details class="pebs-hilfe" data-hilfe="…">`,
  leere Punkte fallen weg; Aufgeklapptes bleibt beim Neuzeichnen offen (`_hilfeOffen`). Eingebaut in 1.1.0.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (gemeinsamer Baustein)

- Knopf `button.akt[data-aktion="aktualisieren"][data-pebs-ak]` rechts unter dem Kopf; der Klick ruft
  `PebsAktualisieren.anbinden(shadowRoot).aktualisieren(knopf, …)` mit `_laden(true)` auf. Ein Fehler beim Laden kommt als
  Grund zurück („Verlauf nicht geladen: …“).
- Laden im Hintergrund (Start, alle 30 Minuten) setzt `data-pebs-ak="laeuft"` – der Knopf dreht sich mit, ohne ✓.
  Läuft schon ein Laden, wartet ein Druck auf denselben Lauf (`_ladeVersprechen`).
- Daneben `pebsStand(_geladenAm)` = „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ (Zeitpunkt des letzten erfolgreichen
  Ladens der Statistik).

## Position halten (gemeinsamer Baustein)

- `PebsPosition.anbinden(this.shadowRoot)` im Konstruktor.
- „Alle N anzeigen“ trägt `data-pebs-weiter` (nur zugeklappt) und steht direkt unter der Liste: gehalten wird der letzte
  Kauf darüber, ältere Käufe kommen darunter dazu. Nicht wieder unter die Summenzeile setzen – dann springt die Ansicht.
- `PebsPosition` ab 1.2.1 (28.12.2026) wieder gleich wie in allen peBs-Karten (aus peBs Einkäufe): fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren Inhalt zeigt; beim Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen.

## Markieren und kopieren (gemeinsamer Baustein)

- `new PebsMarkieren(this.shadowRoot, { tips: ".tip" })`; `_darstellen` und `_zeichnen` fragen zuerst `halten(…)` –
  solange etwas markiert oder ein Zettel offen ist, wird nicht neu gezeichnet.
- Liniendiagramme schreiben beim Zeigen die Werte als `data-tip` an die Tipp-Fläche (`.tipFlaeche`, ohne die x-Achse);
  Balken und Ring haben ein SVG-`<title>`. Ein Tipp öffnet so den Zettel mit „Kopieren“.

## Gemeinsame Bausteine

`PebsPosition`, `PebsAktualisieren`/`pebsStand` und `PebsMarkieren` stehen oben in der Datei, unverändert aus
peBs-ha-youtube 1.22.0 (Stand 27.12.2026). Hier nicht für sich ändern, sondern bei Bedarf aus einer aktuellen
peBs-Karte neu übernehmen. Die Datei wird als Modul geladen, die Klassen bleiben dadurch in dieser Datei.

## Versionsnummern und Releases

- Umbenannt am 28.12.2026: Das Repo hieß bis dahin `peBs-bitcoin-depot`. GitHub leitet alte Adressen weiter; der Marketplace
  behält in Home Assistant Ordner, Domain und Karten-Adresse unverändert – dort heißt also nichts neu.
- Jede Änderung an `peBs-bitcoin-depot.js` bekommt eine neue Versionsnummer `x.y.z` (`VERSION` in der Datei):
  Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Nach dem Push auf `main` legt die Action „Release“ Tag und GitHub-Release an (ohne „v“). Die Commit-Texte werden zu den
  Release-Notes – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert. Tags und
  Releases nicht von Hand anlegen.
- `hacs.json` nur mit Schlüsseln aus der HACS-Doku (kein `render_readme` – die Prüfung „HACS / Marketplace“ lehnt es ab).
- In Home Assistant installieren: warten, bis `gh api repos/bryce2071/peBs-ha-bitcoin-depot/releases --jq '.[0].tag_name'`
  die Nummer zeigt, dann im Marketplace `update_information` und `download` genau dieser Nummer (nie den Zweig `main`),
  danach App bzw. Browser neu laden (oder die Karte „peBs Cache leeren“). Ein HA-Neustart ist nicht nötig.

## Versionen

- 1.0.0 (5.12.2026): erste Fassung, von Hand in `www/peBs-bitcoin-depot/` installiert.
- 1.1.0 (7.12.2026, noch von Hand installiert): echte Beträge und Gebühren aus „peBs Versicherungen & Verträge“
  (Kaufbestätigungen, Abbuchungen laut Konto), Belohnungen, Kennzahl „Gebühren bisher“, Herkunft der Beträge in der Liste,
  Einstellung `belege`.
- Release 1.1.0 im Repo (28.12.2026) beruhte versehentlich auf 1.0.0 und hat die Belege nicht – nicht installieren.
- 1.2.0 (28.12.2026): erste vollständige Fassung im Repo = 1.1.0 vom 7.12. plus zugeklappte Erklärungen,
  Aktualisieren-Knopf mit „Zuletzt aktualisiert“, Position halten bei „Alle anzeigen“, Markieren und Kopieren auch in
  Diagrammen; seitdem über den Marketplace installiert, Handkopie und alte Ressource entfernt.

## Testen

`CHROME_PFAD=/usr/bin/google-chrome python3 test/kartentest.py` (braucht Playwright für Python). Der Test baut sich
erfundene Daten (400 Tage Kurs, Sparplan am 15., eine Kaufbestätigung mit Gebühr) und prüft Rechnung, Belege, Erklärungen,
Aktualisieren, „Alle anzeigen“ und den Zettel. Die Prüfung „JavaScript-Syntax“ in GitHub macht nur `node --check`.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Wie für alle peBs-Repos festgelegt:

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt, kostenlos
  und ohne Gewähr, Nutzung auf eigene Gefahr, keine Anlageberatung, darunter eine englische Zeile) – stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Zahlen: keine echten Bestände, Kaufdaten, Beträge oder Kurse aus dem
  eigenen Depot. Die echten Korrekturen stehen nur in der Kartenkonfiguration im Dashboard.

## Fragezeichen und Zahnrad (ab 1.3.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026, Muster: peBs FRITZ!Box-Infos 1.14.0): Erklärungen stehen nur hinter
  einem Fragezeichen, Einstellungen nur hinter einem Zahnrad – beide rechts außen in einer schmalen Zeile über der Karte.
  Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten). Der Bereich geht direkt darunter auf: Erklärungen grün
  umrandet, Einstellungen blau (`#1976d2`), Kopf- und Fußzeile in der Rahmenfarbe mit Pfeil nach oben, beide schließen auf
  ganzer Breite. Abschnitte der Erklärungen als kräftige Balken: „Zu den Einstellungen“ (nur solange sie offen sind),
  „Zum Reiter …“ (nur der gerade offene Reiter – nicht überall dieselbe Hilfe), „Allgemein“.
- Baustein `PebsLeiste` (Block „Fragezeichen und Zahnrad (gleich in allen peBs-Karten)“, Vorlage: peBs-ha-update-ueberwachung (ab 1.3.0)) –
  unverändert übernehmen. Er hält Zeile und Bereiche in einem eigenen Knoten (`#pl`) und setzt ihn nach jedem Zeichnen an
  den Anfang des Schattenbaums: `PebsLeiste.zeichnen(this, { hilfe, einst, einstHilfe, geaendert, neu })` direkt nach
  dem Zeichnen, vor dem Anbinden der Klicks. Offen/zu: `PebsLeiste.offen(karte, name)`, `PebsLeiste.oeffnen(…)`.
- peBs Menü-Zahlen (ab 2.14.0): `pebsEinstellungenPlatz()` gibt `PebsLeiste.platz(this)` zurück – bei offenen
  Einstellungen `#pl-mz`, sonst `null`. Dort stehen die Schalter „Im Menü mitzählen“; Menü-Zahlen zeigt für die Karte kein
  eigenes Zahnrad mehr. Hat die Karte keine eigenen Einstellungen, zeigt sie das Zahnrad nur, wenn Menü-Zahlen nachfragt.
- In dieser Karte:
  - Keine eigenen Einstellungen (die stehen im Karten-Editor): nur das Fragezeichen.
  - `_darstellen` sammelt die Erklärungen der Kästen in `this._plTeile` (Abschnitt „Zu dieser Karte“); weil sie nicht mehr im Kasten stehen, trägt jede den Namen ihres Kastens („Kursverlauf – so funktioniert's“). `HILFE_ALLGEMEIN` steht unter „Allgemein“.
  - `test/kartentest.py` öffnet das Fragezeichen und prüft dort Abschnitte und Erklärungen.
- Auf- und Zuklappen: gemeinsamer Baustein `PebsKlappen` (unverändert aus peBs News 1.10.0), eingebunden mit
  `PebsKlappen.anbinden(shadowRoot)` – Doppelpfeil rechts an jeder aufklappbaren Zeile, ganze Zeile antippbar, Zeile
  „Zuklappen“ am Ende; ausnehmen mit `data-pebs-klapp="aus"`. Keine eigene `summary::after`-Gestaltung in der Karte.
- Neue Erklärungen weiter mit `_hilfe(…)` im betroffenen Reiter schreiben – sie landen von selbst hinter dem Fragezeichen.
  Nicht wieder unten in den Reiter oder als eigenen Reiter „Hilfe“/„Einstellungen“ bauen.
- Geprüft am 30.12.2026 im Test-Browser (echtes Chrome mit nachgebautem Home Assistant: Fragezeichen, Reiterwechsel,
  Zuklappen, Platz für Menü-Zahlen übersteht das Neuzeichnen); im echten Home Assistant vom Nutzer noch nicht angesehen.

### Zeilenfarben, Version in der Kopfzeile (ab 1.3.1, Baustein `PebsLeiste` wie in peBs-ha-youtube 1.26.5)

- Aufklappbare Zeilen im grünen und blauen Bereich hinterlegt (`--pl-zeile` grau, `--pl-zeile-offen` hellgrün/hellblau, oben und „Zuklappen“ unten) und schmaler.
- Im blauen Bereich keine Trennlinien (`section`, `hr`) und kein Leerraum vor den Überschriften-Balken.
- Versionsnummer rechts in der Kopfzeile: Getter `pebsVersion` der Karte (oder `version` an `PebsLeiste.zeichnen`); eigene Versionszeilen in Erklärungen/Einstellungen entfernt.

## Kleines Fragezeichen am Abschnitt (ab 1.4.0)

- Wunsch des Nutzers (31.12.2026, Regel für alle peBs-Karten, Vorbild peBs Assistent 1.113.0): Die Erklärung zu einem
  einzelnen Abschnitt oder Kasten steht nicht oben hinter dem großen Fragezeichen, sondern hinter einem kleinen grünen
  Fragezeichen rechts in der Überschrift des Abschnitts. Hinter dem großen Fragezeichen bleibt, was die ganze Karte, einen
  ganzen Reiter oder die Einstellungen erklärt.
- Baustein in der Karte: `_hilfeK(key, titel, punkte, nachsatz)` → `{ knopf, text }` (gleich in allen Karten mit diesem
  Umbau; Stil `.hk-knopf`, `.hk-text`, `.hk-zu`, `.hk-kopf`). `knopf` gehört in die Überschrift, `text` direkt darunter.
  Auf und zu geht ohne Neuzeichnen (ein Klick-Hörer an der Wurzel, Attribut `data-hk`); offen bleibt über `_hkOffen`
  auch nach dem Neuzeichnen. Kein Knopf in einen `<button>` setzen.
- Hier: die Kästen mit eigener Erklärung über `boxHk(key, punkte, …)` (einschaetzung, kurs, depot, verteilung, kaeufe); „Kennzahlen“ hat keine eigene Überschrift und bleibt hinter dem großen Fragezeichen.
- Neue Abschnitte mit eigener Erklärung genauso bauen, nicht mit `_hilfe(…)`.
- Geprüft am 31.12.2026: Baustein für sich im Test-Browser (öffnen, schließen, Neuzeichnen, 40 px Tippfläche), die Karte
  selbst nur mit `node --check` und den Tests – nicht im Bild und nicht im echten Home Assistant.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
