"""Prüft die Karte in Chrome mit erfundenen Daten.

Fehler, Rechnung (Käufe, Sparplan, Einschätzung, Belege aus „peBs Versicherungen & Verträge“), zugeklappte Erklärungen, Aktualisieren-Knopf,
„Alle anzeigen“ (Ansicht bleibt stehen) und den Zettel zum Kopieren in Diagrammen.
Aufruf: CHROME_PFAD=/usr/bin/google-chrome python3 test/kartentest.py  (braucht Playwright für Python)
"""
import os
import pathlib

from playwright.sync_api import sync_playwright

KARTE = (pathlib.Path(__file__).parent.parent / "peBs-bitcoin-depot.js").read_text(encoding="utf-8")
HA = """customElements.define("ha-icon", class extends HTMLElement {});
customElements.define("ha-card", class extends HTMLElement { connectedCallback() { this.style.display = "block"; } });"""

# Erfundene Daten: 400 Tage Kurs in $, Wechselkurs 1,10 $ je €, Startbestand, Sparplan mit 100 € am 15. jedes Monats.
# Home Assistant kennt den Bestand erst ab Tag 30, der Kurs für diesen Tag kommt deshalb aus „kaeufe“.
AUFBAU = r"""() => {
  const TAG = 86400000, jetzt = Date.parse("2026-06-30T18:00:00+02:00");
  const echt = Date.now, versatz = jetzt - echt(); Date.now = () => echt() + versatz;
  const kurs = (i) => 60000 + 15000 * Math.sin(i / 45) + 25 * i;
  const tage = { "sensor.test_kurs": [], "sensor.test_fx": [], "sensor.test_bestand": [] };
  const stunden = { "sensor.test_kurs": [], "sensor.test_fx": [] };
  const start = new Date(jetzt - 400 * TAG); start.setHours(0, 0, 0, 0);
  let bestand = 0.01, ersterTag = "";
  for (let i = 0; i < 400; i++) {
    const t = start.getTime() + i * TAG, d = new Date(t), k = kurs(i);
    tage["sensor.test_kurs"].push({ start: t, mean: k, min: k * 0.98, max: k * 1.02 });
    tage["sensor.test_fx"].push({ start: t, mean: 1.1 });
    if (i > 30 && d.getDate() === 15) bestand += 100 / (k / 1.1);
    if (i >= 30) tage["sensor.test_bestand"].push({ start: t, state: bestand });
    if (i === 30) ersterTag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  for (let h = 31 * 24; h > 0; h--) {
    const t = jetzt - h * 3600000;
    stunden["sensor.test_kurs"].push({ start: t, mean: kurs(400 - h / 24) });
    stunden["sensor.test_fx"].push({ start: t, mean: 1.1 });
  }
  window.ANFRAGEN = 0;
  window.POSTEN = []; // Kaufbestätigungen, wie sie der Dienst pebs_versicherungen.daten liefert
  const hass = { language: "de", locale: { language: "de" }, services: { pebs_versicherungen: { daten: {} } },
    states: { "sensor.test_kurs": { state: String(kurs(400)), attributes: {} }, "sensor.test_fx": { state: "1.1", attributes: {} },
              "sensor.test_bestand": { state: String(bestand), attributes: {} } },
    callWS: async (m) => {
      if (m.type === "call_service") return { response: { krypto: { posten: window.POSTEN, zahlungen: [] } } };
      window.ANFRAGEN++;
      await new Promise((r) => setTimeout(r, 300));
      const q = m.period === "hour" ? stunden : tage, ab = Date.parse(m.start_time), aus = {};
      for (const id of m.statistic_ids) aus[id] = (q[id] || []).filter((r) => r.start >= ab);
      return aus;
    } };
  const k = document.createElement("pebs-bitcoin-depot");
  k.setConfig({ titel: "Test-Depot", bestand: "sensor.test_bestand", kurs: "sensor.test_kurs", wechselkurs: "sensor.test_fx",
    kaeufe: [{ datum: ersterTag, kurs_eur: 50000, notiz: "geschätzt" }] });
  document.body.append(k);
  k.hass = hass;
  window.K = k;
}"""

WURZEL = "document.querySelector('pebs-bitcoin-depot').shadowRoot"


def pruefe(bedingung, text):
    print(("ok    " if bedingung else "FEHLER"), text)
    if not bedingung:
        pruefe.fehler += 1


pruefe.fehler = 0

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME_PFAD"), args=["--no-sandbox"])
    for breite in (360, 1000):
        s = b.new_context(viewport={"width": breite, "height": 860}, timezone_id="Europe/Berlin", has_touch=True).new_page()
        fehler = []
        s.on("pageerror", lambda e, f=fehler: f.append(str(e)))
        s.set_content("<body style='margin:0;padding:8px'></body>")
        s.add_script_tag(content=HA)
        s.add_script_tag(content=KARTE)
        s.evaluate(AUFBAU)
        s.wait_for_timeout(1500)
        print(f"--- Breite {breite}")

        m = s.evaluate("() => { const m = K._modell; return { kaeufe: m.kaeufe.length, sparplan: m.sparplan && m.sparplan.tag,"
                       " einsatz: m.summen.einsatz, stufe: m.einschaetzung && m.einschaetzung.stufe,"
                       " erster: m.kaeufe[0].kursQuelle }; }")
        pruefe(m["kaeufe"] >= 10, f"Käufe aus dem Bestand erkannt ({m['kaeufe']})")
        pruefe(m["sparplan"] == 15, f"Sparplan am 15. erkannt ({m['sparplan']})")
        pruefe(m["einsatz"] > 0 and m["erster"] == "konfig", "Einsatz gerechnet, erster Kurs aus „kaeufe“")
        pruefe(m["stufe"] in ("Sehr niedrig", "Eher niedrig", "Mittel", "Eher hoch", "Sehr hoch"), f"Einschätzung: {m['stufe']}")

        # ab 1.3.0: Erklärungen stehen hinter dem Fragezeichen über der Karte – in der Karte selbst keine mehr
        pruefe(s.evaluate(f"() => {WURZEL}.querySelectorAll('ha-card details.pebs-hilfe').length") == 0, "keine Erklärung mehr in der Karte")
        pruefe(s.evaluate(f"() => {WURZEL}.firstElementChild.id === 'pl' && {WURZEL}.querySelector('#pl-hilfe').hidden"), "Zeile mit Fragezeichen über der Karte, Bereich zu")
        s.locator('pebs-bitcoin-depot [data-pl="hilfe"]').click()
        s.wait_for_timeout(150)
        pruefe(s.evaluate(f"() => [...{WURZEL}.querySelectorAll('#pl-hilfe .pl-titel')].map((e) => e.textContent)") == ["Zu dieser Karte", "Allgemein"], "Abschnitte hinter dem Fragezeichen")
        hilfen = s.evaluate(f"() => [...{WURZEL}.querySelectorAll('#pl-hilfe details.pebs-hilfe')].map((d) => d.dataset.hilfe)")
        pruefe(hilfen == ["kennzahlen", "einschaetzung", "kurs", "depot", "verteilung", "kaeufe", "allgemein"], f"Erklärungen: {hilfen}")
        s.locator('pebs-bitcoin-depot details[data-hilfe="kurs"] > summary').click()
        s.evaluate("() => { K._modell = null; K._darstellen(); }")
        s.wait_for_timeout(200)
        pruefe(s.evaluate(f"() => {WURZEL}.querySelector('details[data-hilfe=\"kurs\"]').open"), "Erklärung bleibt beim Neuzeichnen offen")

        vorher = s.evaluate("() => ANFRAGEN")
        s.locator('pebs-bitcoin-depot button[data-aktion="aktualisieren"]').click()
        s.wait_for_timeout(150)
        laeuft = s.evaluate(f"() => {WURZEL}.querySelector('button[data-aktion=\"aktualisieren\"]').className")
        s.wait_for_timeout(1200)
        danach = s.evaluate(f"() => {WURZEL}.querySelector('button[data-aktion=\"aktualisieren\"]').className")
        stand = s.evaluate(f"() => {WURZEL}.querySelector('.stand span').textContent")
        pruefe("pebs-ak-laeuft" in laeuft and "pebs-ak-ok" in danach, f"Aktualisieren dreht sich und meldet ✓ ({laeuft} → {danach})")
        pruefe(s.evaluate("() => ANFRAGEN") == vorher + 2, "Aktualisieren lädt die Statistik neu")
        pruefe(stand.startswith("Zuletzt aktualisiert: 30.06.2026, 18:00 Uhr"), f"Zeile: {stand}")

        if breite == 360:
            # Kaufbestätigung mit Betrag und Gebühr für einen Sparplan-Kauf, danach neu laden
            s.evaluate("""() => { const e = K._modell.kaeufe.find((k) => k.art === "kauf" && k.sparplan);
              const d = new Date(e.t), z = (n) => String(n).padStart(2, "0");
              window.BELEG_TAG = e.t;
              window.POSTEN = [{ datum: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`, menge: e.btc,
                kosten_eur: 101.5, gebuehr_eur: 1.5, kurs_kauf_eur: 100 / e.btc, art: "kauf" }]; }""")
            s.locator('pebs-bitcoin-depot button[data-aktion="aktualisieren"]').click()
            s.wait_for_timeout(1500)
            beleg = s.evaluate("""() => { const e = K._modell.kaeufe.find((k) => k.t === BELEG_TAG);
              return { quelle: e.kostenQuelle, gebuehr: e.gebuehr, kosten: e.kosten,
                kpi: [...K.shadowRoot.querySelectorAll('.kpi .l')].some((l) => l.textContent.includes('Gebühren bisher')) }; }""")
            pruefe(beleg["quelle"] == "beleg" and abs(beleg["kosten"] - 101.5) < 1e-6 and abs(beleg["gebuehr"] - 1.5) < 1e-6, f"Kauf mit Beleg: {beleg}")
            pruefe(beleg["kpi"], "Kennzahl „Gebühren bisher“ erscheint mit Belegen")

        knopf = s.locator("pebs-bitcoin-depot button[data-mehr]")
        knopf.scroll_into_view_if_needed()
        lage = s.evaluate(f"() => {{ const l = {WURZEL}.querySelectorAll('.liste .kauf'); return [l.length, l[l.length - 1].getBoundingClientRect().top]; }}")
        knopf.click()
        s.wait_for_timeout(2500)
        neu = s.evaluate(f"(n) => {{ const l = {WURZEL}.querySelectorAll('.liste .kauf'); return [l.length, l[n - 1].getBoundingClientRect().top]; }}", lage[0])
        pruefe(neu[0] > lage[0] and abs(neu[1] - lage[1]) < 3, f"„Alle anzeigen“: {lage[0]} → {neu[0]} Käufe, letzter alter bleibt stehen ({lage[1]:.0f} → {neu[1]:.0f})")

        s.mouse.wheel(0, -400)
        s.wait_for_timeout(300)
        balken = s.locator('pebs-bitcoin-depot .chart[data-chart="sats"] path.balken').nth(2)
        balken.scroll_into_view_if_needed()
        balken.click()
        s.wait_for_timeout(400)
        zettel = s.evaluate(f"() => {{ const z = {WURZEL}.querySelector('.pebs-mk-zettel'); return z ? z.textContent : ''; }}")
        pruefe("sats" in zettel and "Kopieren" in zettel, "Tipp auf einen Balken öffnet den Zettel zum Kopieren")
        pruefe(not fehler, f"keine Fehler im Browser {fehler}")
        s.close()
    b.close()

print("Alles in Ordnung." if not pruefe.fehler else f"{pruefe.fehler} Prüfung(en) fehlgeschlagen.")
raise SystemExit(1 if pruefe.fehler else 0)
