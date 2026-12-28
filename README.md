# peBs Bitcoin-Depot

Eine Karte für Home Assistant, die deinen Bitcoin-Bestand auf einen Blick zeigt: alle Käufe, was das Depot heute wert ist,
Gewinn oder Verlust, ob der Kurs im Vergleich zum bisherigen Verlauf eher niedrig oder hoch ist – und viele Diagramme.
Alle Daten kommen aus Home Assistant (Zustände und Langzeitstatistik); die Karte fragt nichts im Internet ab.

*English: Home Assistant card for your Bitcoin holdings – purchases detected from the balance history, value,
profit/loss, a “price rather low or high” gauge and many charts. Data comes only from Home Assistant. German user interface.*

## Was die Karte zeigt

- **Kopf:** Kurs in € mit Änderung in 24 Stunden (dazu der Kurs in $), „Zuletzt aktualisiert“ und der Knopf „Aktualisieren“.
- **Kennzahlen:** Depotwert, Gewinn/Verlust, Eingesetzt, Bestand in BTC und sats, Ø-Kaufpreis, Bis zur Gewinnzone,
  Sats für 1 €, Sparplan mit nächstem Kauf, Schwankung der letzten 30 Tage, Hoch und Tief in den Daten, Dabei seit –
  mit Belegen auch die Gebühren bisher.
- **Kurs eher niedrig oder hoch?** Tacho mit Stufe von „Sehr niedrig“ bis „Sehr hoch“ aus drei Kennzahlen: an wie vielen
  Tagen des letzten Jahres BTC teurer war, Lage zwischen Tief und Hoch, Kurs geteilt durch den 200-Tage-Schnitt.
- **Diagramme:** Kursverlauf (7 Tage bis alles) mit deinen Käufen, Ø-Kaufpreis und 200-Tage-Linie · Depotwert gegen Einsatz ·
  Wo der Kurs heute steht · Gewinn/Verlust je Kauf · Sats je Kauf · Monatsrenditen · Abstand zum Hoch · Woher dein Bestand kommt.
- **Deine Käufe:** jede Zunahme des Bestands ist ein Kauf (Sparplan, Einmalkauf, Startbestand, nachgetragen, Belohnung,
  Abgang), mit Gewinn oder Verlust je Kauf und woher der Betrag stammt.
- **Echte Beträge und Gebühren:** mit der Integration *peBs Versicherungen & Verträge* aus den Kaufbestätigungen (Mails),
  sonst aus der Abbuchung laut Konto.
- **Zugeklappte Erklärungen** „Wichtig zu wissen“ und „So funktioniert's“ in der Karte. Texte und Zahlen lassen sich markieren
  und kopieren; ein Tipp in ein Diagramm öffnet die Werte zum Kopieren.

Alles sind Kennzahlen aus dem bisherigen Verlauf – keine Vorhersage und keine Anlageberatung.

## Voraussetzungen

- ein Sensor mit deinem BTC-Bestand, für den Home Assistant Langzeitstatistik führt (z. B. aus der Coinbase-Integration),
- ein Sensor mit dem Preis für 1 BTC (z. B. in US-Dollar) und, wenn der Preis nicht in Euro ist, ein Sensor mit dem
  Wechselkurs (Kurs-Währung je 1 €).

- optional die Integration *peBs Versicherungen & Verträge* (Dienst `pebs_versicherungen.daten`, Teil `krypto`): sie liefert
  Kaufbestätigungen mit Menge, Betrag, Gebühr und Kurs sowie Abbuchungen laut Kontoauszug.

Käufe aus der Zeit, bevor Home Assistant den Bestand gespeichert hat, kennt die Karte nicht – sie lassen sich unter
`kaeufe` nachtragen.

## Installation

1. **Einstellungen → Marketplace → Über Link hinzufügen** und `https://github.com/bryce2071/peBs-ha-bitcoin-depot`
   eintragen (Typ *Dashboard*), dann **peBs Bitcoin-Depot** herunterladen. Die Ressource trägt der Marketplace selbst ein.
2. Browser bzw. App einmal neu laden. Danach steht die Karte in der Kartenauswahl.

## Beispiel

```yaml
type: custom:pebs-bitcoin-depot
titel: Bitcoin-Depot
bestand: sensor.coinbase_btc_wallet
kurs: sensor.btc_exchange_rate
wechselkurs: sensor.eur_exchange_rate
betrag_pro_kauf: 50
kaeufe:
  - datum: "2025-03-01"
    kurs_eur: 80000
    notiz: Kurs geschätzt
  - datum: "2025-05-10"
    betrag_eur: 250
    notiz: Einmalkauf
  - datum: "2024-11-02"
    btc: 0.002
    betrag_eur: 120
    notiz: andere Börse
```

In einer Sections-Ansicht nimmt die Karte die ganze Breite ein; am schönsten ist ein Abschnitt über drei Spalten.

## Einstellungen

Alles lässt sich auch im visuellen Editor einstellen.

| Einstellung | Bedeutung |
| --- | --- |
| `titel` | Überschrift (Standard „Bitcoin-Depot“) |
| `bestand` | Sensor mit dem BTC-Bestand |
| `kurs` | Sensor mit dem Preis für 1 BTC |
| `wechselkurs` | Sensor mit der Kurs-Währung je 1 €; leer lassen, wenn der Kurs schon in € ist |
| `gebuehren` | Kaufkosten in % auf den Marktwert, wenn kein Betrag bekannt ist (Schätzung) |
| `betrag_pro_kauf` | fester Betrag in € je erkanntem Kauf, z. B. bei einem Sparplan |
| `belege` | Kaufbestätigungen und Abbuchungen aus *peBs Versicherungen & Verträge* nutzen (Standard `true`) |
| `kaeufe` | Liste mit Korrekturen und Ergänzungen, siehe unten |

### Käufe korrigieren oder ergänzen (`kaeufe`)

Jeder Eintrag gilt für ein Datum (`datum`, `JJJJ-MM-TT`); passt ein erkannter Kauf (±1 Tag), wird er ergänzt:

| Feld | Bedeutung |
| --- | --- |
| `betrag_eur` | tatsächlich bezahlt, inklusive Gebühren |
| `kurs_eur` | Kurs damals in € je BTC – für Tage, an denen Home Assistant noch keinen Kurs gespeichert hatte (in der Liste mit * markiert) |
| `btc` | Menge für einen Kauf, den Home Assistant gar nicht kennt (z. B. von einer anderen Börse) |
| `notiz` | kurzer Text in der Liste |

Woher der Betrag eines Kaufs kommt, in dieser Reihenfolge: selbst eingetragen (`betrag_eur`) → Kaufbestätigung → Abbuchung
laut Konto → `betrag_pro_kauf` → geschätzt als Menge × Tageskurs (ohne Gebühren, in der Liste mit ≈).

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt. Die Karte zeigt nur Kennzahlen aus dem bisherigen Kursverlauf und ist
keine Anlageberatung.

*Private hobby project, provided free of charge and without any warranty – use at your own risk. Not investment advice.*
