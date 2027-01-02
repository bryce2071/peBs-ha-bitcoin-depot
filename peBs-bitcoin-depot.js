/*
 * peBs Bitcoin-Depot – Karte für Home Assistant  –  v1.2.0
 *
 * Alles rund um den eigenen Bitcoin-Bestand auf einer Karte:
 *  - Kennzahlen: Depotwert, Gewinn/Verlust, investiert, Gebühren, Ø-Kaufpreis, Sats je Euro, Sparplan …
 *  - alle Käufe – automatisch aus dem Verlauf des Bestands erkannt (jede Zunahme = ein Kauf)
 *  - echte Beträge und Gebühren: aus den Kaufbestätigungen bzw. den Abbuchungen laut Konto, wenn
 *    „peBs Versicherungen & Verträge“ installiert ist (Dienst pebs_versicherungen.daten)
 *  - Einschätzung, ob der Kurs im Vergleich zum bisherigen Verlauf eher niedrig oder hoch ist
 *  - viele Diagramme: Kurs mit Kaufpunkten, Depotwert gegen Einsatz, Gewinn je Kauf, Sats je Kauf,
 *    Monatsrenditen, Abstand zum Hoch, Herkunft des Bestands
 *
 * Alle Daten kommen aus Home Assistant (Zustände und Langzeit-Statistiken) – keine Abfrage im Internet.
 *
 * type: custom:pebs-bitcoin-depot
 * titel: Bitcoin-Depot
 * bestand: sensor.coinbase_btc_wallet      # BTC-Bestand
 * kurs: sensor.btc_exchange_rate           # Preis für 1 BTC (z. B. in USD)
 * wechselkurs: sensor.eur_exchange_rate    # Kurs-Währung je 1 € (z. B. 1,08 USD) – leer, wenn der Kurs schon in € ist
 * gebuehren: 0                             # optional: Kaufkosten in % auf den Marktwert (Schätzung)
 * betrag_pro_kauf: 100                     # optional: so viel € hat jeder erkannte Kauf gekostet (z. B. Sparplan)
 * belege: true                             # Kaufbestätigungen und Abbuchungen aus peBs Versicherungen & Verträge nutzen
 * kaeufe:                                  # optional: Korrekturen und Ergänzungen
 *   - datum: "2025-05-10"
 *     betrag_eur: 250                      # tatsächlich bezahlt (inkl. Gebühren)
 *     notiz: Einmalkauf
 *   - datum: "2025-03-01"
 *     kurs_eur: 80000                      # Kurs damals, falls Home Assistant noch keinen hatte
 *   - datum: "2024-11-02"                  # Kauf, den Home Assistant nicht kennt (andere Börse …)
 *     btc: 0.002
 *     betrag_eur: 120
 *
 * Repo: https://github.com/bryce2071/peBs-ha-bitcoin-depot (MIT-Lizenz)
 * Die gemeinsamen peBs-Bausteine unten (Position halten, Aktualisieren-Knopf mit „Zuletzt aktualisiert“, Markieren
 * und kopieren) sind unverändert aus peBs-ha-youtube 1.22.0 übernommen – hier nicht für sich ändern.
 */

// ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
// Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
// nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
// seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
// (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
// Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
// eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
// Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
// mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
// Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
// „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
// was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
// Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
class PebsPosition {
  static anbinden(wurzel) {
    if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
    let p = PebsPosition.gebunden.get(wurzel);
    if (!p) {
      try {
        p = new PebsPosition(wurzel);
      } catch (_e) {
        return null; // Tests ohne echtes DOM: ohne Halt
      }
      PebsPosition.gebunden.set(wurzel, p);
    }
    return p;
  }

  // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
  static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
    if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
    for (const w of [el.shadowRoot, el.getRootNode?.()]) {
      const p = w && PebsPosition.gebunden.get(w);
      if (!p) continue;
      p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
      p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
    }
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return;
    const kopf = PebsPosition.kopf(el);
    const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
    let dy = 0;
    if (oben || r.top < kopf) dy = r.top - kopf - 8;
    else {
      // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
      const passt = ganz && r.height <= hoehe - kopf - 16;
      const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
      if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
    }
    if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
  }

  // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
  static kopf(start) {
    let n = start;
    for (let i = 0; i < 40 && n; i += 1) {
      const host = n.getRootNode?.()?.host;
      if (!host) break;
      if (host.localName === "hui-root") {
        const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
        if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
        break;
      }
      n = host;
    }
    try {
      const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
      return Number.isFinite(h) && h > 0 ? h : 56;
    } catch (_e) {
      return 56;
    }
  }

  // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
  static rollbar(start) {
    for (let n = start; n;) {
      n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
      if (!n || n === document.body || n === document.documentElement) break;
      let oy = "";
      try {
        oy = getComputedStyle(n).overflowY;
      } catch (_e) {
        oy = "";
      }
      if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return document.scrollingElement || document.documentElement;
  }

  // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
  static rollen(start, dy, glatt = false) {
    const s = PebsPosition.rollbar(start);
    const vorher = s.scrollTop;
    let ruhig = false;
    try {
      ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_e) {
      ruhig = false;
    }
    try {
      s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
    } catch (_e) {
      s.scrollTop += dy;
    }
    return { s, bewegt: s.scrollTop - vorher };
  }

  // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
  static merkmal(el) {
    if (!el || el.nodeType !== 1 || !el.attributes) return "";
    const teile = [];
    for (const a of el.attributes) {
      const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
        ["id", "name", "for", "href"].includes(a.name);
      if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
    }
    if (teile.length) return el.localName + teile.join("");
    const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
    return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
  }

  static global() {
    if (PebsPosition.angemeldet) return;
    PebsPosition.angemeldet = true;
    const nutzer = () => {
      const t = Date.now();
      for (const p of PebsPosition.alle) {
        if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
        p.bewegt = t;
        p.loslassen();
      }
    };
    let startY = null;
    window.addEventListener("wheel", nutzer, { passive: true, capture: true });
    window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
    window.addEventListener("touchmove", (ev) => {
      const y = ev.touches?.[0]?.clientY;
      if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
    }, { passive: true, capture: true });
    window.addEventListener("keydown", (ev) => {
      const t = ev.composedPath?.()[0];
      if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
      if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
    }, true);
    // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
    window.addEventListener("pointerdown", (ev) => {
      const pfad = ev.composedPath?.() || [];
      for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
    }, { passive: true, capture: true });
    // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
    window.addEventListener("resize", nutzer, { passive: true });
    window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
    this.oben = null; // ohne Tippen: was oben im Bild ist
    this.bewegt = 0;
    this.gerollt = 0;
    this.min = null;
    this.box = null;
    this.uhr = null;
    this.bild = 0;
    this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
    const merken = (ev) => this.tippen(ev);
    wurzel.addEventListener("pointerdown", merken, true);
    wurzel.addEventListener("click", merken, true);
    wurzel.addEventListener("change", merken, true);
    wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
    PebsPosition.global();
    this.zeichnenAbfangen();
    this.beob = new MutationObserver(() => this.neu());
    this.beob.observe(wurzel, { childList: true, subtree: true });
  }

  // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
  // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
  zeichnenAbfangen() {
    const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
      || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
    if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
    const p = this;
    Object.defineProperty(this.wurzel, "innerHTML", {
      configurable: true,
      get() { return art.get.call(this); },
      set(html) {
        const host = this.host;
        if (!p.min && host?.isConnected && host.style) {
          const h = host.getBoundingClientRect().height;
          if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
            p.min = { alt: host.style.minHeight };
            host.style.minHeight = `${Math.round(h)}px`;
          }
        }
        art.set.call(this, html);
      },
    });
  }

  // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
  unfertig() {
    const k = this.wurzel.querySelector("ha-card");
    return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
  }

  tippen(ev) {
    const jetzt = Date.now();
    if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
    const host = this.wurzel.host;
    if (!host?.isConnected) return;
    const pfad = ev.composedPath?.() || [];
    const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
    const kette = [];
    for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) kette.push(k);
    }
    // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
    kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
    const oben = this.obenFinden();
    if (oben) kette.push(oben); // zur Not: was oben im Bild ist
    const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
    const fest = weiter ? this.darueber(weiter) : null;
    if (fest) kette.splice(0, kette.length, fest);
    if (!kette.length) return;
    PebsPosition.alle.add(this);
    this.anschliessen();
    this.mindestEnde();
    this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
      hoehe: host.getBoundingClientRect().height || 0 };
    this.wecker();
  }

  // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
  darueber(knopf) {
    for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
      const oben = n.getBoundingClientRect().top;
      for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
        const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
        if (k) return { ...k, danach: null, davor: null };
      }
    }
    return null;
  }

  eintrag(el) {
    const sel = PebsPosition.merkmal(el);
    if (!sel) return null;
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return null;
    return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
      davor: this.nachbar(el, "previousElementSibling") };
  }

  nachbar(el, richtung) {
    let n = el[richtung];
    for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
      const sel = PebsPosition.merkmal(n);
      const r = n.getBoundingClientRect();
      if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
    }
    return null;
  }

  nummer(el, sel) {
    try {
      return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
    } catch (_e) {
      return 0;
    }
  }

  finden(sel, nr) {
    try {
      return this.wurzel.querySelectorAll(sel)[nr] || null;
    } catch (_e) {
      return null;
    }
  }

  // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
  neu(versuch = 0) {
    const jetzt = Date.now();
    if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
    const host = this.wurzel.host;
    if (!host?.isConnected) {
      this.mindestEnde();
      return;
    }
    const karte = versuch < 5 ? this.unfertig() : null;
    if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
      const weiter = () => this.neu(versuch + 1);
      if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
      else requestAnimationFrame(weiter);
      return;
    }
    PebsPosition.alle.add(this);
    this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
    if (jetzt < this.frei) {
      // die Karte rollt gerade selbst (zeigen) – nichts festhalten
    } else if (this.halt) {
      this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
      this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
      if (this.halten(this.halt.kette, true)) this.mindestEnde();
      this.wecker();
    } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
      this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
    }
    if (!this.halt) this.mindestEnde();
    this.oben = this.obenFinden();
  }

  halten(kette, tipp) {
    for (const k of kette) {
      let el = this.finden(k.sel, k.nr);
      let soll = k.top;
      if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
      if (!el && k.davor) {
        el = this.finden(k.davor.sel, k.davor.nr);
        soll = k.davor.top;
      }
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) continue;
      const dy = r.top - soll;
      if (Math.abs(dy) < 1) return true;
      const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
      if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
        // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
        try {
          s.scrollBy({ top: -bewegt, behavior: "instant" });
        } catch (_e) {
          s.scrollTop -= bewegt;
        }
        continue;
      }
      return true;
    }
    return !tipp;
  }

  // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
  obenFinden() {
    const host = this.wurzel.host;
    if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
    const kopf = PebsPosition.kopf(host);
    const h = host.getBoundingClientRect();
    if (h.top >= kopf || h.bottom <= kopf + 20) return null;
    const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
    let el = this.wurzel.elementFromPoint(x, kopf + 12);
    for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) return k;
    }
    return null;
  }

  anschliessen() {
    const s = PebsPosition.rollbar(this.wurzel.host);
    if (s === this.box) return;
    const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
    if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
      .removeEventListener("scroll", this.beimRollen);
    this.beimRollen = this.beimRollen || (() => {
      this.gerollt = Date.now();
      if (this.bild) return;
      this.bild = requestAnimationFrame(() => {
        this.bild = 0;
        if (!this.halt) this.oben = this.obenFinden();
      });
    });
    auf.addEventListener("scroll", this.beimRollen, { passive: true });
    this.box = s;
  }

  mindestHalten() {
    const host = this.wurzel.host;
    if (this.min || !host?.style || !this.halt?.hoehe) return;
    this.min = { alt: host.style.minHeight };
    host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
  }

  mindestEnde() {
    const host = this.wurzel.host;
    if (!this.min) return;
    if (host?.style) host.style.minHeight = this.min.alt;
    this.min = null;
  }

  wecker() {
    clearTimeout(this.uhr);
    const h = this.halt;
    if (!h) return;
    this.uhr = setTimeout(() => {
      if (this.halt === h && Date.now() >= h.ende) this.loslassen();
      else if (this.halt === h) this.wecker();
    }, Math.max(50, h.ende - Date.now() + 20));
  }

  loslassen(freigeben = true) {
    this.halt = null;
    clearTimeout(this.uhr);
    if (freigeben) this.mindestEnde();
  }
}
PebsPosition.gebunden = new WeakMap();
PebsPosition.alle = new Set();
PebsPosition.angemeldet = false;
PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
PebsPosition.MAX = 10000; // … höchstens aber so lange

// ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
// Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
// dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
// darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
// dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
// Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
// Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
// Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
// Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
// aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
// (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
// 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
class PebsAktualisieren {
  static anbinden(wurzel) {
    if (!wurzel) return null;
    let a = PebsAktualisieren.gebunden.get(wurzel);
    if (!a) {
      a = new PebsAktualisieren(wurzel);
      PebsAktualisieren.gebunden.set(wurzel, a);
    }
    return a;
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
    this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
    this.geaendert = new Set();
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsAktualisieren.STIL);
      wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
    } catch (e) {
      /* ohne eigenen Stil: nur Symbol und Text wechseln */
    }
    this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
    this.anwenden();
  }

  static merkmal(knopf) {
    if (knopf._pebsAk) return knopf._pebsAk.merkmal;
    const attr = (el) => [...el.attributes]
      .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
      .map((a) => `${a.name}=${a.value}`).join(",");
    const teile = [`${knopf.tagName}[${attr(knopf)}]`];
    for (let el = knopf.parentElement; el; el = el.parentElement) {
      const d = el.dataset || {};
      if (d.id || d.key || d.uid) {
        teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
        break;
      }
    }
    teile.push((knopf.textContent || "").trim());
    return teile.join("|");
  }

  static texte(knopf, s) {
    const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
    const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
    return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
  }

  // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
  laeuftExtern(merkmal) {
    if (typeof this.wurzel.querySelectorAll !== "function") return false;
    return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
  }

  // arbeit ausführen und den Stand am Knopf zeigen
  async aktualisieren(knopf, arbeit, optionen = {}) {
    if (!knopf || !knopf.isConnected) return arbeit();
    if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
    const merkmal = PebsAktualisieren.merkmal(knopf);
    const alt = this.staende.get(merkmal);
    if (alt && alt.phase === "laeuft") return undefined; // läuft schon
    clearTimeout(alt?.uhr);
    const { warten = 15000, ...texte } = optionen || {};
    const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
    this.staende.set(merkmal, s);
    this.anwenden();
    const start = Date.now();
    let ergebnis;
    let grund = "";
    try {
      ergebnis = await arbeit();
    } catch (e) {
      ergebnis = false;
      grund = String(e?.message || e || "");
    }
    if (ergebnis === null && !grund) {
      if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      return null;
    }
    if (typeof ergebnis === "string") grund = ergebnis;
    const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
    const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
    if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
    // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
    const bis = Date.now() + warten;
    while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
      await new Promise((fertig) => setTimeout(fertig, 250));
    }
    if (this.staende.get(merkmal) !== s) return ergebnis;
    this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
    s.phase = ok ? "ok" : "fehler";
    s.grund = ok ? "" : grund;
    this.anwenden();
    s.uhr = setTimeout(() => {
      if (this.staende.get(merkmal) === s) this.loesen(merkmal);
    }, ok ? 2200 : 6000);
    return ergebnis;
  }

  loesen(merkmal) {
    clearTimeout(this.staende.get(merkmal)?.uhr);
    this.staende.delete(merkmal);
    this.anwenden();
  }

  anwenden() {
    if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
    this.beobachter?.disconnect();
    try {
      const jetzt = Date.now();
      const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
      const gesehen = new Map(); // Merkmal → läuft laut Karte
      for (const k of knoepfe) {
        const m = PebsAktualisieren.merkmal(k);
        gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
      }
      // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
      for (const m of this.extern.keys()) {
        if (!gesehen.get(m)) this.extern.delete(m);
      }
      for (const [m, laeuft] of gesehen) {
        if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
      }
      for (const k of this.geaendert) {
        if (!k.isConnected) {
          k._pebsAkGrund?.remove();
          this.geaendert.delete(k);
        }
      }
      for (const k of knoepfe) {
        const m = PebsAktualisieren.merkmal(k);
        const s = this.staende.get(m);
        const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
        this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
      }
    } finally {
      this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
    }
  }

  zeigen(k, phase, s, beginn) {
    if (!phase) {
      if (k._pebsAk) this.zuruecksetzen(k);
      return;
    }
    const grund = phase === "fehler" && s ? s.grund : "";
    if (!k._pebsAk) {
      k._pebsAk = {
        merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
        titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
      };
      this.geaendert.add(k);
    }
    if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
    if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
      k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
    }
    k._pebsAk.phase = phase;
    k._pebsAk.grund = grund;
    const texte = PebsAktualisieren.texte(k, s);
    const vorlage = document.createElement("template");
    vorlage.innerHTML = k._pebsAk.html;
    const inhalt = vorlage.content;
    const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
    let ikon = inhalt.querySelector("ha-icon");
    if (!ikon) {
      ikon = document.createElement("ha-icon");
      const anderes = inhalt.querySelector("ha-svg-icon, svg");
      if (anderes) anderes.replaceWith(ikon);
      else inhalt.prepend(ikon);
    }
    ikon.setAttribute("icon", symbol);
    ikon.classList.add("pebs-ak-ikon");
    // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
    // weitere Texte werden leer
    let beschriftet = false;
    const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
    for (let t = gang.nextNode(); t; t = gang.nextNode()) {
      if (ikon.contains(t) || !t.nodeValue.trim()) continue;
      const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
      t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
      beschriftet = true;
    }
    k.replaceChildren(inhalt);
    k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
    k.classList.add(`pebs-ak-${phase}`);
    k.classList.toggle("pebs-ak-rund", !beschriftet);
    if (phase === "laeuft") k.setAttribute("aria-busy", "true");
    else k.removeAttribute("aria-busy");
    const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
    k.setAttribute("title", titel);
    if (!beschriftet) k.setAttribute("aria-label", titel);
    k._pebsAkGrund?.remove();
    k._pebsAkGrund = null;
    if (grund && beschriftet) {
      const g = document.createElement("span");
      g.className = "pebs-ak-grund";
      g.setAttribute("role", "alert");
      g.textContent = grund;
      if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
      else k.insertAdjacentElement("afterend", g);
      k._pebsAkGrund = g;
    }
  }

  zuruecksetzen(k) {
    const a = k._pebsAk;
    k._pebsAkGrund?.remove();
    k.innerHTML = a.html;
    k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
    k.removeAttribute("aria-busy");
    k.style.removeProperty("--pebs-ak-phase");
    if (a.titel === null) k.removeAttribute("title");
    else k.setAttribute("title", a.titel);
    if (a.aria === null) k.removeAttribute("aria-label");
    else k.setAttribute("aria-label", a.aria);
    delete k._pebsAk;
    delete k._pebsAkGrund;
    this.geaendert.delete(k);
  }
}
PebsAktualisieren.gebunden = new WeakMap();
PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
PebsAktualisieren.STIL = `
  [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
  [data-pebs-ak]:active { transform:scale(.94); }
  [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
  @media (hover: hover) {
    [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
  }
  .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
  .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
  .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
  .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
    content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
    background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
    background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
    background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
  }
  .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
  .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
  .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
    animation:pebs-ak-wackeln .45s ease-in-out; }
  .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
  .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
  @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
  @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
  @keyframes pebs-ak-puls {
    from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
    to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
  }
  @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
  @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
  @media (prefers-reduced-motion: reduce) {
    .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
    .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
  }
`;

// ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
// Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
// zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
const pebsStand = (zeit) => {
  const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
  if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
  const z = (n) => String(n).padStart(2, "0");
  return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
};
// ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

// ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
// Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
// Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
// bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
// danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
// data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
// markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
// Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
// aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
class PebsMarkieren {
  constructor(wurzel, optionen = {}) {
    this.wurzel = wurzel;
    this.opt = optionen;
    this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
    this.zettelEl = null;
    this.tippsBlatt = null;
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsMarkieren.stil(optionen));
      const neu = [blatt];
      if (optionen.tips) {
        this.tippsBlatt = new CSSStyleSheet();
        this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
        this.tippsBlatt.disabled = true;
        neu.push(this.tippsBlatt);
      }
      wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
    } catch (e) {
      /* ältere Browser: ohne eigenen Stil */
    }
    if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
    wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
    wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
    wurzel.addEventListener("click", (e) => this._klickNachher(e));
    PebsMarkieren.global();
  }

  static stil(o) {
    return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
    ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
    input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
    .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
      padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
      background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
      box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
      -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
    .pebs-mk-inhalt { overflow-wrap:anywhere; }
    .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
    .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
    .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
      border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
      color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
    .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
  }

  // Markierter Text in dieser Karte?
  markiert() {
    let s = null;
    try {
      s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
    } catch (e) {
      s = null;
    }
    if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
    const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
    if (drin(s.anchorNode) || drin(s.focusNode)) return true;
    try {
      const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
      return !!r && (drin(r.startContainer) || drin(r.endContainer));
    } catch (e) {
      return false;
    }
  }

  belegt() {
    if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
    return !!this.zettelEl || this.markiert();
  }

  // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
  halten(weiter) {
    if (!this.belegt()) return false;
    const k = String(weiter);
    this.wartet.delete(k);
    this.wartet.set(k, weiter);
    PebsMarkieren.wartende.add(this);
    return true;
  }

  nachholen() {
    if (PebsMarkieren.unten || this.belegt()) return;
    PebsMarkieren.wartende.delete(this);
    const alle = [...this.wartet.values()];
    this.wartet.clear();
    alle.forEach((f) => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  }

  // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
  _runter(e) {
    if (e.button || !this.markiert()) return;
    let weg = !!this.opt.nurIn;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.matches(PebsMarkieren.STEUERUNG)) {
        weg = true;
        break;
      }
      const st = getComputedStyle(el);
      const us = st.userSelect || st.webkitUserSelect;
      if (us && us !== "auto") {
        weg = us === "none";
        break;
      }
    }
    if (weg) {
      try {
        document.getSelection().removeAllRanges();
      } catch (e2) {
        /* nichts */
      }
    }
  }

  // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
  _klickVorher(e) {
    if (e.button || !this.markiert()) return;
    let zusammenfassung = false;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.matches(PebsMarkieren.STEUERUNG)) return;
      if (el.localName === "summary") zusammenfassung = true;
    }
    e.stopImmediatePropagation();
    e.stopPropagation();
    if (zusammenfassung) e.preventDefault();
  }

  _klickNachher(e) {
    if (e.button || this.markiert()) return;
    let quelle = null;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
      if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
      if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
    }
    if (!quelle) return;
    // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
    const pfad = e.composedPath();
    const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
    setTimeout(() => {
      if (quelle.el.isConnected && !this.markiert()) {
        this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
      }
    }, 0);
  }

  static quelle(el, mitTitel) {
    const tip = el.getAttribute("data-tip");
    if (tip && tip.trim()) return { el, html: tip };
    if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
      const t = [...el.children].find((k) => k.localName === "title");
      const text = t ? t.textContent.trim() : "";
      if (text) return { el, text };
    }
    const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
    return titel ? { el, text: titel } : null;
  }

  // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
  zeigen(inhaltWert, ereignis, el, behaelter) {
    this.zettelZu(false);
    const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
    // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
    const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
    behaelter = behaelter
      || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
      || (el && el.closest && el.closest("ha-card"))
      || this.wurzel.querySelector("ha-card")
      || [...this.wurzel.children].find(ohne)
      || this.wurzel;
    const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
    const z = document.createElement("div");
    z.className = "pebs-mk-zettel";
    z.setAttribute("role", "dialog");
    z.setAttribute("aria-label", "Werte");
    z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
      + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
      + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
    const inhalt = z.firstElementChild;
    if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
    else {
      inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
      inhalt.classList.add("pebs-mk-text");
    }
    z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const k = ev.currentTarget;
      const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
      k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
      clearTimeout(k._uhr);
      k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
    });
    z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
      ev.stopPropagation();
      this.zettelZu();
    });
    if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
    behaelter.appendChild(z);
    this.zettelEl = z;
    PebsMarkieren.offen.add(this);
    if (this.tippsBlatt) this.tippsBlatt.disabled = false;
    this._legen(z, mass, ereignis, el);
  }

  _legen(z, b, e, el) {
    const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
    const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
    const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
    const br = b.getBoundingClientRect();
    const ox = br.left + b.clientLeft;
    const oy = br.top + b.clientTop;
    const zb = z.offsetWidth;
    const zh = z.offsetHeight;
    const bb = b.clientWidth;
    const bh = b.clientHeight;
    const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
    let oben = y - oy + 16;
    if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
    const st = getComputedStyle(b);
    const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
    if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
      // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
      z.style.position = "fixed";
      const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
      const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
      z.style.left = `${fl}px`;
      z.style.top = `${fo}px`;
      const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
      z.style.left = `${2 * fl - ist.left}px`;
      z.style.top = `${2 * fo - ist.top}px`;
      return;
    }
    z.style.left = `${links}px`;
    z.style.top = `${oben}px`;
  }

  zettelZu(nachholen = true) {
    if (this.zettelEl) this.zettelEl.remove();
    this.zettelEl = null;
    PebsMarkieren.offen.delete(this);
    if (this.tippsBlatt) this.tippsBlatt.disabled = true;
    if (nachholen) PebsMarkieren.spaeter();
  }

  static async kopieren(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {
      /* weiter mit dem alten Weg */
    }
    const feld = document.createElement("textarea");
    feld.value = text;
    feld.setAttribute("readonly", "");
    feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
    document.body.appendChild(feld);
    feld.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    feld.remove();
    return ok;
  }

  static spaeter(ms = 150) {
    clearTimeout(PebsMarkieren.uhr);
    PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
  }

  static global() {
    if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    PebsMarkieren.bereit = true;
    document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
    window.addEventListener("pointerdown", (e) => {
      PebsMarkieren.unten = true;
      const pfad = e.composedPath();
      [...PebsMarkieren.offen].forEach((m) => {
        if (!pfad.includes(m.zettelEl)) m.zettelZu();
      });
      // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
      // sie sonst nicht auf und die Karte bliebe angehalten
      if (!e.button) {
        [...PebsMarkieren.wartende].forEach((m) => {
          if (!pfad.includes(m.wurzel.host) && m.markiert()) {
            try {
              document.getSelection().removeAllRanges();
            } catch (e2) {
              /* nichts */
            }
          }
        });
      }
    }, true);
    const hoch = () => {
      PebsMarkieren.unten = false;
      PebsMarkieren.spaeter(300);
    };
    window.addEventListener("pointerup", hoch, true);
    window.addEventListener("pointercancel", hoch, true);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
    }, true);
  }
}
PebsMarkieren.wartende = new Set();
PebsMarkieren.offen = new Set();
PebsMarkieren.unten = false;
PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
  + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
  + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
  + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
// ------------------------------------------------------------------ Ende „Markieren und kopieren“

(() => {
  const TAG = "pebs-bitcoin-depot";
  const EDITOR_TAG = "pebs-bitcoin-depot-editor";
  const VERSION = "1.4.1";
  if (customElements.get(TAG)) return;

  const SATS = 1e8;
  const TAG_MS = 86400000;
  const ORANGE = "#f7931a";
  const GRUEN = "var(--success-color, #43a047)";
  const ROT = "var(--error-color, #db4437)";
  const GRAU = "var(--secondary-text-color, #727272)";
  const LINIE = "var(--divider-color, rgba(127,127,127,.25))";

  const STANDARD = {
    titel: "Bitcoin-Depot",
    bestand: "sensor.coinbase_btc_wallet",
    kurs: "sensor.btc_exchange_rate",
    wechselkurs: "sensor.eur_exchange_rate",
    gebuehren: 0,
    belege: true,
  };
  const BELOHNUNG = "#ab47bc";

  // ------------------------------------------------------------------ Zugeklappte Erklärungen

  const HILFE_ALLGEMEIN = [
    "<b>Kleines Fragezeichen am Kasten (neu in 1.4):</b> Die Erklärung zu einem einzelnen Kasten steht jetzt direkt dort – hinter dem kleinen grünen <b>Fragezeichen</b> rechts in seiner Überschrift (Kurs eher niedrig oder hoch?, Kursverlauf, Depotwert und Einsatz, Wo der Kurs heute steht, Deine Käufe). Tippen öffnet sie grün umrandet direkt darunter, ein zweiter Tipp oder „Zuklappen“ schließt sie. Die Erklärung zu den Kennzahlen und „Wichtig zu wissen“ stehen weiter hinter dem großen Fragezeichen über der Karte.",
    "<b>Fragezeichen und Zahnrad (neu in 1.3):</b> Alle Erklärungen stehen jetzt hinter dem <b>Fragezeichen</b> rechts über der Karte – immer nur die zu dem, was gerade offen ist, und darunter „Allgemein“. Das <b>Zahnrad</b> daneben öffnet die Einstellungen; bei dieser Karte sind das die Schalter „Im Menü mitzählen“. Nur die beiden Zeichen öffnen. Der Bereich geht direkt darunter auf (Erklärungen grün, Einstellungen blau umrandet) und lässt sich oben und unten über die Zeile mit dem Pfeil schließen.",
    "<b>Auf- und Zuklappen (neu in 1.3):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“; ein Tipp auf die offene Überschrift schließt sie ebenfalls. Neu in 1.3.1: Aufklappbare Zeilen sind hinterlegt (zugeklappt grau, offen hellgrün bzw. in den Einstellungen hellblau) und schmaler, in den Einstellungen gibt es keine Trennlinien und Leerräume mehr vor den Überschriften, und die Versionsnummer steht rechts in der Kopfzeile neben dem Pfeil.",
    "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, zeichnet sich die Karte nicht neu, damit die Markierung bleibt; danach holt sie es nach.",
    "<b>Ansicht bleibt stehen:</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist.",
    "<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.",
    "Alle Werte kommen aus Home Assistant: Bestand und Kurs aus den Sensoren, die Verläufe aus der Langzeitstatistik. Die Karte fragt nichts im Internet ab.",
    "<b>Käufe</b> erkennt die Karte selbst: Jede Zunahme des Bestands ist ein Kauf, jede Abnahme ein Abgang, der erste gespeicherte Wert ist der Startbestand.",
    "<b>Kaufbeträge</b>: Ist „peBs Versicherungen &amp; Verträge“ installiert, kommen Betrag und Gebühr aus den Kaufbestätigungen (Mails), sonst aus der Abbuchung laut Konto. Selbst eingetragene Beträge haben Vorrang. Ohne Angaben rechnet die Karte Menge × Tageskurs ohne Gebühren und markiert den Betrag mit ≈.",
    "Im Karteneditor lassen sich die Belege abschalten („Echte Beträge aus Kaufbestätigungen und Konto nutzen“) und Beträge, Gebühren in % oder ein fester Betrag je Kauf eintragen.",
    "Ein <b>*</b> am Kurs heißt: von Hand nachgetragen, weil Home Assistant an dem Tag noch keinen Kurs gespeichert hatte.",
    "Der Kurs oben ist immer aktuell. Verläufe und Belege lädt die Karte beim Öffnen und alle 30 Minuten neu – mit „Aktualisieren“ sofort.",
    "Texte und Zahlen lassen sich markieren und kopieren. Ein Tipp in ein Diagramm öffnet einen Zettel mit den Werten und „Kopieren“.",
    "Alles sind Kennzahlen aus dem bisherigen Verlauf – keine Vorhersage und keine Anlageberatung.",
  ];
  const HILFE_KENNZAHLEN = [
    "<b>Depotwert</b>: Bestand × aktueller Kurs, darunter die Änderung in den letzten 24 Stunden.",
    "<b>Gewinn / Verlust</b> und <b>Eingesetzt</b>: was die bewerteten Käufe heute wert sind, gegen das, was sie gekostet haben.",
    "<b>Ø-Kaufpreis</b>: Einsatz geteilt durch die gekaufte Menge; Abgänge verringern den Einsatz anteilig. <b>Bis zur Gewinnzone</b>: so weit muss der Kurs bis zum Ø-Kaufpreis steigen.",
    "<b>Sats für 1 €</b>: so viele Satoshi gibt es heute für einen Euro (1 BTC = 100 Mio. sats), darunter der Schnitt deiner Käufe.",
    "<b>Sparplan</b>: erkannt ab drei Käufen am gleichen Tag im Monat (±2 Tage) mit ähnlichem Betrag; darunter der nächste Termin.",
    "<b>Schwankung 30 T</b>: wie stark der Tageskurs in den letzten 30 Tagen geschwankt hat, aufs Jahr gerechnet.",
    "<b>Hoch</b> und <b>Tief</b>: höchster bzw. niedrigster Tageskurs, seit Home Assistant den Kurs speichert.",
    "<b>Gebühren bisher</b> (nur mit Belegen): Summe der Gebühren laut Kaufbestätigungen und ihr Anteil je Kauf.",
  ];
  const HILFE_EINSCHAETZUNG = [
    "Verglichen wird nur mit dem Kursverlauf, den Home Assistant gespeichert hat – höchstens mit dem letzten Jahr.",
    "<b>An wie vielen Tagen war BTC teurer?</b> Je mehr Tage teurer waren, desto niedriger ist der Kurs heute.",
    "<b>Lage zwischen Tief und Hoch</b>: 0 % steht für das Tief, 100 % für das Hoch des Zeitraums.",
    "<b>Kurs ÷ 200-Tage-Schnitt</b>: unter 1 liegt der Kurs unter seinem Schnitt der letzten 200 Tage, ab 1,5 gilt er als hoch.",
    "Die Stufe von „Sehr niedrig“ bis „Sehr hoch“ ergibt sich je zur Hälfte aus den teureren Tagen und dem 200-Tage-Schnitt.",
  ];
  const HILFE_KURS = [
    "Den Zeitraum oben rechts wählen: 7 und 30 Tage stündlich, länger mit Tageswerten.",
    "Orange Punkte sind deine Käufe zum damaligen Kurs, die gestrichelte blaue Linie ist dein Ø-Kaufpreis – liegt er weit außerhalb, steht nur ein Pfeil mit dem Wert am Rand.",
    "Die graue Linie ab 90 Tagen ist der Schnitt der letzten 200 Tage.",
    "Finger oder Maus über dem Diagramm zeigt die Werte, ein Tipp öffnet sie zum Kopieren.",
  ];
  const HILFE_DEPOT = [
    "Orange: Wert deines Bestands an jedem Tag. Blau: das bis dahin eingesetzte Geld.",
    "Grün dazwischen heißt mehr wert als eingesetzt, Rot weniger. Stufen in der blauen Linie sind Käufe.",
  ];
  const HILFE_VERTEILUNG = [
    "Jeder Balken zählt die Tage, an denen der Tageskurs in diesem Bereich lag.",
    "Der orange Balken „heute“ ist der Bereich des aktuellen Kurses: Steht er weit links, war BTC an den meisten Tagen teurer.",
  ];
  const HILFE_KAEUFE = [
    "Rechts steht, wie sich der einzelne Kauf bis heute entwickelt hat, darunter Kaufwert → Wert heute.",
    "Marken: <b>Sparplan</b>, <b>Einmalkauf</b>, <b>Startbestand</b> (erster Wert in Home Assistant), <b>nachgetragen</b> (von Hand ergänzt), <b>Belohnung</b> (geschenkt, zählt nicht als Kauf) und <b>Abgang</b>.",
    "In der Zeile steht, woher der Betrag kommt: laut Beleg, laut Konto, eingetragen oder Pauschale; ≈ heißt geschätzt. Unter der Liste steht, wie viele Beträge woher stammen.",
    "Genaue Beträge, den damaligen Kurs oder Käufe, die Home Assistant nicht kennt, trägst du im Karteneditor unter „Käufe korrigieren oder ergänzen“ ein.",
  ];

  // ------------------------------------------------------------------ Hilfen

  const zahl = (v) => {
    if (v === null || v === undefined || v === "") return NaN;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  };
  const ok = (v) => typeof v === "number" && Number.isFinite(v);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const zeitVon = (r) => (typeof r.start === "number" ? r.start : Date.parse(r.start));
  const tagSchluessel = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const monatSchluessel = (t) => tagSchluessel(t).slice(0, 7);
  const datumAus = (s) => {
    // "2025-03-01" → lokale Mitternacht (auch ein Datum-Objekt aus dem YAML-Editor)
    if (s instanceof Date) return new Date(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()).getTime();
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || "").trim());
    if (!m) return NaN;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  };
  const klemme = (v, a, b) => Math.min(b, Math.max(a, v));
  const median = (a) => {
    const s = a.filter(ok).sort((x, y) => x - y);
    if (!s.length) return NaN;
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  // Zahlen und Daten auf Deutsch (bzw. in der Sprache von Home Assistant)
  class Format {
    constructor(loc) {
      this.loc = loc || "de-DE";
      this._c = {};
    }
    _nf(min, max) {
      const k = `${min}|${max}`;
      if (!this._c[k]) {
        try {
          this._c[k] = new Intl.NumberFormat(this.loc, { minimumFractionDigits: min, maximumFractionDigits: max });
        } catch (e) {
          this._c[k] = new Intl.NumberFormat("de-DE", { minimumFractionDigits: min, maximumFractionDigits: max });
        }
      }
      return this._c[k];
    }
    zahl(v, min = 0, max = min) {
      return ok(v) ? this._nf(min, max).format(v).replace("-", "−") : "–";
    }
    eur(v, nachkomma) {
      if (!ok(v)) return "–";
      const d = nachkomma !== undefined ? nachkomma : Math.abs(v) >= 1000 ? 0 : 2;
      return `${this.zahl(v, d, d)} €`;
    }
    eurVz(v, nachkomma) {
      if (!ok(v)) return "–";
      return (v > 0 ? "+" : v < 0 ? "−" : "±") + this.eur(Math.abs(v), nachkomma);
    }
    pct(v, d = 1) {
      return ok(v) ? `${this.zahl(v * 100, d, d)} %` : "–";
    }
    pctVz(v, d = 1) {
      if (!ok(v)) return "–";
      return (v > 0 ? "+" : v < 0 ? "−" : "±") + `${this.zahl(Math.abs(v) * 100, d, d)} %`;
    }
    btc(v) {
      if (!ok(v)) return "–";
      return this.zahl(v, 2, 8);
    }
    sats(v) {
      return ok(v) ? this.zahl(Math.round(v), 0, 0) : "–";
    }
    datum(t, art = "kurz") {
      if (!ok(t)) return "–";
      const opt =
        art === "lang"
          ? { day: "2-digit", month: "2-digit", year: "numeric" }
          : art === "monat"
            ? { month: "short", year: "2-digit" }
            : art === "monatkurz"
              ? { month: "short" }
              : art === "tagmonat"
                ? { day: "2-digit", month: "2-digit" }
                : art === "zeit"
                  ? { hour: "2-digit", minute: "2-digit" }
                  : { day: "2-digit", month: "2-digit", year: "2-digit" };
      const k = `d|${art}`;
      if (!this._c[k]) {
        try {
          this._c[k] = new Intl.DateTimeFormat(this.loc, opt);
        } catch (e) {
          this._c[k] = new Intl.DateTimeFormat("de-DE", opt);
        }
      }
      return this._c[k].format(new Date(t));
    }
  }

  // ------------------------------------------------------------------ Rechnen

  // Wert aus einer Tagesreihe am nächsten zu Zeitpunkt t (innerhalb von max Tagen)
  function wertNahe(reihe, t, maxTage = 3) {
    if (!reihe.length) return NaN;
    let lo = 0;
    let hi = reihe.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (reihe[m][0] < t) lo = m + 1;
      else hi = m;
    }
    let best = lo;
    if (lo > 0 && Math.abs(reihe[lo - 1][0] - t) < Math.abs(reihe[lo][0] - t)) best = lo - 1;
    return Math.abs(reihe[best][0] - t) <= maxTage * TAG_MS ? reihe[best][1] : NaN;
  }

  /**
   * Rechnet aus Konfiguration, aktuellen Zuständen und Statistiken alles, was die Karte zeigt.
   * Reine Funktion – lässt sich ohne Home Assistant testen.
   */
  function berechne(cfg, states, roh, jetzt) {
    const st = (id) => (id && states[id] ? states[id].state : undefined);
    const preisRoh = zahl(st(cfg.kurs));
    const fxJetzt = cfg.wechselkurs ? zahl(st(cfg.wechselkurs)) : 1;
    const preis = preisRoh / fxJetzt; // € je BTC
    const bestandLive = zahl(st(cfg.bestand));

    const tage = (roh && roh.tage) || {};
    const stunden = (roh && roh.stunden) || {};

    // --- Kurs je Tag in € (Mittel, Tief, Hoch)
    const fxTag = new Map();
    for (const r of (cfg.wechselkurs && tage[cfg.wechselkurs]) || []) {
      if (ok(r.mean) && r.mean > 0) fxTag.set(tagSchluessel(zeitVon(r)), r.mean);
    }
    const preisTage = []; // [t, mittel, tief, hoch]
    let fxLetzt = ok(fxJetzt) ? fxJetzt : NaN;
    const kursTage = (tage[cfg.kurs] || []).slice().sort((a, b) => zeitVon(a) - zeitVon(b));
    // Wechselkurs für Tage ohne eigenen Wert: den nächsten bekannten nehmen
    let fxVorher = NaN;
    for (const r of kursTage) {
      const t = zeitVon(r);
      let f = cfg.wechselkurs ? fxTag.get(tagSchluessel(t)) : 1;
      if (!ok(f)) f = ok(fxVorher) ? fxVorher : fxLetzt;
      else fxVorher = f;
      if (!ok(f) || !ok(r.mean)) continue;
      preisTage.push([t, r.mean / f, (ok(r.min) ? r.min : r.mean) / f, (ok(r.max) ? r.max : r.mean) / f]);
    }

    // --- Kurs je Stunde in € (für 24 h und 7/30 Tage)
    const fxStd = new Map();
    for (const r of (cfg.wechselkurs && stunden[cfg.wechselkurs]) || []) {
      if (ok(r.mean) && r.mean > 0) fxStd.set(zeitVon(r), r.mean);
    }
    const preisStunden = [];
    fxVorher = NaN;
    for (const r of (stunden[cfg.kurs] || []).slice().sort((a, b) => zeitVon(a) - zeitVon(b))) {
      const t = zeitVon(r);
      let f = cfg.wechselkurs ? fxStd.get(t) : 1;
      if (!ok(f)) f = ok(fxVorher) ? fxVorher : fxJetzt;
      else fxVorher = f;
      if (!ok(f) || !ok(r.mean)) continue;
      preisStunden.push([t + 1800000, r.mean / f]); // Mitte der Stunde
    }
    if (ok(preis)) preisStunden.push([jetzt, preis]);

    // --- Bestand je Tag und daraus die Käufe
    const bestandTage = [];
    for (const r of (tage[cfg.bestand] || []).slice().sort((a, b) => zeitVon(a) - zeitVon(b))) {
      if (ok(r.state)) bestandTage.push([zeitVon(r), r.state]);
    }
    const kaeufe = [];
    let vorher = null;
    for (const [t, s] of bestandTage) {
      if (vorher === null) {
        if (s > 1e-10) kaeufe.push({ t, btc: s, art: "start" });
      } else {
        const d = s - vorher;
        if (Math.abs(d) > 1e-9) kaeufe.push({ t, btc: d, art: d > 0 ? "kauf" : "abgang" });
      }
      vorher = s;
    }
    // Kauf in der laufenden Stunde, den die Statistik noch nicht kennt
    if (ok(bestandLive) && vorher !== null && Math.abs(bestandLive - vorher) > 1e-9) {
      const d = bestandLive - vorher;
      kaeufe.push({ t: jetzt, btc: d, art: d > 0 ? "kauf" : "abgang", live: true });
    }
    if (!bestandTage.length && ok(bestandLive) && bestandLive > 0) {
      kaeufe.push({ t: jetzt, btc: bestandLive, art: "start" });
    }

    // --- Korrekturen und Ergänzungen aus der Konfiguration
    const extra = Array.isArray(cfg.kaeufe) ? cfg.kaeufe : [];
    for (const k of extra) {
      if (!k || typeof k !== "object") continue;
      const t = datumAus(k.datum);
      if (!ok(t)) continue;
      const btc = zahl(k.btc);
      // passender erkannter Kauf am selben Tag (oder ±1 Tag)
      let treffer = null;
      let abstand = Infinity;
      for (const e of kaeufe) {
        if (e.art === "abgang" || e.manuell) continue;
        const a = Math.abs(datumAus(tagSchluessel(e.t)) - t);
        if (a <= TAG_MS + 3600000 && a < abstand) {
          treffer = e;
          abstand = a;
        }
      }
      if (treffer && !(ok(btc) && Math.abs(btc - treffer.btc) > 1e-9 && abstand > 0)) {
        if (ok(zahl(k.betrag_eur))) treffer.betragCfg = zahl(k.betrag_eur);
        if (ok(zahl(k.kurs_eur))) treffer.kursCfg = zahl(k.kurs_eur);
        if (k.notiz) treffer.notiz = String(k.notiz);
      } else if (ok(btc) && btc > 0) {
        kaeufe.push({
          t,
          btc,
          art: "kauf",
          manuell: true,
          betragCfg: ok(zahl(k.betrag_eur)) ? zahl(k.betrag_eur) : undefined,
          kursCfg: ok(zahl(k.kurs_eur)) ? zahl(k.kurs_eur) : undefined,
          notiz: k.notiz ? String(k.notiz) : "",
        });
      }
    }
    kaeufe.sort((a, b) => a.t - b.t);

    // --- Kaufbestätigungen (Mails, eigene Einträge) aus „peBs Versicherungen & Verträge“ zuordnen
    const belege = (roh && roh.belege) || null;
    const tagVon = (t) => datumAus(tagSchluessel(t));
    // Teilmenge der Kandidaten, deren Summe am nächsten am Ziel liegt (mehrere Käufe an einem Tag = eine Zunahme)
    const teilmenge = (kandidaten, ziel, wert, toleranz) => {
      const n = Math.min(kandidaten.length, 12);
      let best = 0;
      let abw = Infinity;
      for (let maske = 1; maske < 1 << n; maske++) {
        let s = 0;
        for (let i = 0; i < n; i++) if (maske & (1 << i)) s += wert(kandidaten[i]);
        const a = Math.abs(s - ziel);
        if (a < abw - 1e-12) {
          abw = a;
          best = maske;
        }
      }
      return best && abw <= toleranz ? kandidaten.filter((_, i) => best & (1 << i)) : null;
    };
    const postenOffen = [];
    for (const p of (belege && Array.isArray(belege.posten) && belege.posten) || []) {
      if (!p || typeof p !== "object" || (p.art && p.art !== "kauf" && p.art !== "reward")) continue;
      const t = datumAus(p.datum);
      const menge = zahl(p.menge);
      if (!ok(t) || !ok(menge) || menge <= 0) continue;
      postenOffen.push({
        t,
        menge,
        kosten: zahl(p.kosten_eur),
        gebuehr: zahl(p.gebuehr_eur),
        kurs: zahl(p.kurs_kauf_eur),
        belohnung: p.art === "reward",
      });
    }
    const postenAnzahl = postenOffen.length;
    for (const e of kaeufe) {
      if (!postenOffen.length) break;
      if (e.art === "abgang" || e.manuell || !(e.btc > 0)) continue;
      const tag = tagVon(e.t);
      const kandidaten = postenOffen.filter((p) =>
        e.art === "start" ? p.t <= tag + TAG_MS : p.t >= tag - 3 * TAG_MS && p.t <= tag + TAG_MS
      );
      if (!kandidaten.length) continue;
      const treffer = teilmenge(kandidaten, e.btc, (p) => p.menge, Math.max(5e-7, e.btc * 0.01));
      if (!treffer) continue;
      for (const p of treffer) postenOffen.splice(postenOffen.indexOf(p), 1);
      const gekauft = treffer.filter((p) => !p.belohnung);
      const mitKurs = gekauft.filter((p) => ok(p.kurs));
      const mengeMitKurs = mitKurs.reduce((s, p) => s + p.menge, 0);
      e.beleg = {
        posten: treffer,
        kaeufe: gekauft.length,
        belohnung: !gekauft.length,
        kosten: gekauft.every((p) => ok(p.kosten)) ? gekauft.reduce((s, p) => s + p.kosten, 0) : NaN,
        gebuehr: gekauft.some((p) => ok(p.gebuehr)) ? gekauft.reduce((s, p) => s + (ok(p.gebuehr) ? p.gebuehr : 0), 0) : NaN,
        kurs: mengeMitKurs > 0 ? mitKurs.reduce((s, p) => s + p.kurs * p.menge, 0) / mengeMitKurs : NaN,
      };
      if (e.beleg.belohnung) e.belohnung = true;
    }
    // Belege, zu denen der Bestand keine Zunahme zeigt (vor Beginn der Aufzeichnung zählen sie zum Startbestand)
    const ersterTag = bestandTage.length ? tagVon(bestandTage[0][0]) : Infinity;
    const belegeOhneZunahme = postenOffen.filter((p) => p.t > ersterTag + TAG_MS).length;

    // --- Bewertung der Käufe
    const gebuehr = ok(zahl(cfg.gebuehren)) ? zahl(cfg.gebuehren) / 100 : 0;
    const pauschal = zahl(cfg.betrag_pro_kauf);
    const kursAm = (t) => {
      const k = tagSchluessel(t);
      for (let i = preisTage.length - 1; i >= 0; i--) {
        const key = tagSchluessel(preisTage[i][0]);
        if (key === k) return preisTage[i][1];
        if (key < k) break;
      }
      return NaN;
    };

    // --- Abbuchungen laut Konto (Finanzguru-Export) – für Käufe ohne Kaufbestätigung
    const zahlungenOffen = [];
    for (const z of (belege && Array.isArray(belege.zahlungen) && belege.zahlungen) || []) {
      if (!z || typeof z !== "object" || z.art !== "kauf") continue;
      const t = datumAus(z.datum);
      const betrag = zahl(z.betrag_eur);
      if (ok(t) && ok(betrag) && betrag > 0) zahlungenOffen.push({ t, betrag });
    }
    const abbuchungWeg = (betrag, t) => {
      // Abbuchung, die zu einem schon belegten Kauf gehört, nicht noch einmal verwenden
      const z = zahlungenOffen.find((x) => Math.abs(x.betrag - betrag) < 0.02 && x.t >= t - 3 * TAG_MS && x.t <= t + 5 * TAG_MS);
      if (z) zahlungenOffen.splice(zahlungenOffen.indexOf(z), 1);
    };
    for (const e of kaeufe) {
      if (e.art === "abgang") continue;
      if (ok(e.betragCfg)) abbuchungWeg(e.betragCfg, tagVon(e.t));
      else if (e.beleg) for (const p of e.beleg.posten) if (!p.belohnung && ok(p.kosten)) abbuchungWeg(p.kosten, p.t);
    }
    for (const e of kaeufe) {
      if (!zahlungenOffen.length) break;
      if (e.art !== "kauf" || e.manuell || e.beleg || ok(e.betragCfg) || !(e.btc > 0)) continue;
      const tag = tagVon(e.t);
      const kandidaten = zahlungenOffen.filter((z) => z.t >= tag - 3 * TAG_MS && z.t <= tag + 5 * TAG_MS);
      if (!kandidaten.length) continue;
      const k = ok(e.kursCfg) ? e.kursCfg : e.live ? preis : kursAm(e.t);
      const markt = e.btc * k;
      // Betrag muss zum Marktwert passen (Gebühren und Kursschwankung am Tag eingerechnet)
      const treffer = ok(markt)
        ? teilmenge(kandidaten, markt, (z) => z.betrag, markt * 0.12)
        : kandidaten.length === 1
          ? kandidaten
          : null;
      if (!treffer) continue;
      for (const z of treffer) zahlungenOffen.splice(zahlungenOffen.indexOf(z), 1);
      e.konto = treffer.reduce((s, z) => s + z.betrag, 0);
    }

    for (const e of kaeufe) {
      if (e.art === "abgang") continue;
      let kurs = ok(e.kursCfg) ? e.kursCfg : e.live ? preis : kursAm(e.t);
      e.kursQuelle = ok(e.kursCfg) ? "konfig" : ok(kurs) ? "statistik" : null;
      let kosten = NaN;
      let quelle = null;
      e.gebuehr = NaN;
      const b = e.beleg;
      if (ok(e.betragCfg)) {
        kosten = e.betragCfg;
        quelle = "betrag";
        if (!ok(e.kursCfg) && e.btc > 0) kurs = kosten / e.btc; // Einstandskurs inkl. Kosten
        if (b && ok(b.kosten) && ok(b.gebuehr) && Math.abs(b.kosten - kosten) < 0.02) e.gebuehr = b.gebuehr;
      } else if (b && b.belohnung) {
        kosten = 0; // geschenkt (z. B. Lern-Belohnung) – nichts bezahlt
        quelle = "belohnung";
      } else if (b && ok(b.kosten)) {
        kosten = b.kosten;
        quelle = "beleg";
        if (!ok(e.kursCfg)) {
          if (ok(b.kurs)) {
            kurs = b.kurs; // tatsächlicher Kaufkurs ohne Gebühr
            e.kursQuelle = "beleg";
          } else if (e.btc > 0) kurs = kosten / e.btc;
        }
        e.gebuehr = b.gebuehr;
      } else if (ok(e.konto)) {
        kosten = e.konto;
        quelle = "konto";
        if (!ok(e.kursCfg) && e.btc > 0) kurs = kosten / e.btc; // Einstandskurs inkl. Kosten
      } else if (ok(pauschal) && e.art === "kauf" && !e.manuell) {
        kosten = pauschal;
        quelle = "pauschal";
      } else if (ok(kurs)) {
        kosten = e.btc * kurs * (1 + gebuehr);
        quelle = ok(e.kursCfg) ? "konfig" : "markt";
      }
      e.kurs = kurs;
      e.kosten = kosten;
      e.kostenQuelle = quelle;
      e.einstand = ok(kosten) && e.btc > 0 ? kosten / e.btc : NaN;
      e.wertHeute = e.btc * preis;
      e.pl = ok(kosten) ? e.wertHeute - kosten : NaN;
      e.plPct = ok(kosten) && kosten > 0 ? e.wertHeute / kosten - 1 : NaN;
      e.sats = e.btc * SATS;
    }

    // --- Sparplan erkennen (gleicher Tag im Monat, ähnlicher Betrag, mind. 3 Mal)
    let sparplan = null;
    const regel = kaeufe.filter((e) => e.art === "kauf" && !e.manuell && !e.live && !e.belohnung);
    if (regel.length >= 3) {
      const zaehl = {};
      for (const e of regel) {
        const d = new Date(e.t).getDate();
        zaehl[d] = (zaehl[d] || 0) + 1;
      }
      const [tagStr, anzahl] = Object.entries(zaehl).sort((a, b) => b[1] - a[1])[0];
      const tag = Number(tagStr);
      if (anzahl >= 3) {
        const passend = regel.filter((e) => Math.abs(new Date(e.t).getDate() - tag) <= 2);
        const betragMed = median(passend.map((e) => (ok(e.kosten) ? e.kosten : NaN)));
        const btcMed = median(passend.map((e) => e.btc));
        for (const e of passend) {
          const wert = ok(e.kosten) && ok(betragMed) ? e.kosten / betragMed : e.btc / btcMed;
          if (wert > 0.6 && wert < 1.6) e.sparplan = true;
        }
        const sp = kaeufe.filter((e) => e.sparplan);
        if (sp.length >= 3) {
          const letzter = sp[sp.length - 1].t;
          const heute = new Date(jetzt);
          let naechster = new Date(heute.getFullYear(), heute.getMonth(), tag).getTime();
          if (naechster <= jetzt - TAG_MS / 2) naechster = new Date(heute.getFullYear(), heute.getMonth() + 1, tag).getTime();
          sparplan = {
            tag,
            betrag: median(sp.map((e) => e.kosten)),
            anzahl: sp.length,
            seit: sp[0].t,
            letzter,
            naechster: jetzt - letzter < 45 * TAG_MS ? naechster : NaN,
          };
        }
      }
    }
    for (const e of kaeufe) {
      e.gruppe =
        e.art === "abgang"
          ? "Abgang"
          : e.art === "start"
            ? "Vor Aufzeichnung"
            : e.manuell
              ? "Nachgetragen"
              : e.belohnung
                ? "Belohnung"
                : e.sparplan
                  ? "Sparplan"
                  : "Einmalkauf";
    }

    // --- Summen (Durchschnittskosten-Methode, Abgänge verringern den Einsatz anteilig)
    let btcBewertet = 0;
    let einsatz = 0;
    let btcOhneKurs = 0;
    let anzahl = 0;
    let gebuehrSumme = 0;
    let gebuehrBasis = 0;
    let gebuehrKaeufe = 0;
    for (const e of kaeufe) {
      if (e.art === "abgang") {
        const raus = Math.min(-e.btc, btcBewertet);
        if (btcBewertet > 0) einsatz -= (einsatz / btcBewertet) * raus;
        btcBewertet -= raus;
        continue;
      }
      // mehrere belegte Käufe in einer Zunahme zählen einzeln, Belohnungen nicht als Kauf
      anzahl += e.beleg ? e.beleg.kaeufe : e.belohnung ? 0 : 1;
      if (ok(e.gebuehr) && ok(e.kosten) && e.kosten > 0) {
        gebuehrSumme += e.gebuehr;
        gebuehrBasis += e.kosten;
        gebuehrKaeufe += e.beleg ? e.beleg.kaeufe : 1;
      }
      if (ok(e.kosten)) {
        btcBewertet += e.btc;
        einsatz += e.kosten;
      } else btcOhneKurs += e.btc;
    }
    const bestand = ok(bestandLive) ? bestandLive : bestandTage.length ? bestandTage[bestandTage.length - 1][1] : NaN;
    const wert = bestand * preis;
    const schnitt = btcBewertet > 0 ? einsatz / btcBewertet : NaN;
    const wertBewertet = btcBewertet * preis;
    const pl = btcBewertet > 0 ? wertBewertet - einsatz : NaN;
    const plPct = einsatz > 0 ? wertBewertet / einsatz - 1 : NaN;

    // --- Veränderungen
    const preisReihe = preisTage.map((p) => [p[0], p[1]]);
    const aenderung = (tageZurueck) => {
      const alt = wertNahe(preisReihe, jetzt - tageZurueck * TAG_MS, Math.max(2, tageZurueck * 0.1));
      return ok(alt) && ok(preis) ? preis / alt - 1 : NaN;
    };
    const vor24 = wertNahe(preisStunden, jetzt - TAG_MS, 0.2);
    const a24 = ok(vor24) && ok(preis) ? preis / vor24 - 1 : NaN;

    // --- Einschätzung: Kurs eher niedrig oder hoch
    const fenster = preisTage.filter((p) => p[0] >= jetzt - 365 * TAG_MS);
    let einschaetzung = null;
    if (fenster.length >= 30 && ok(preis)) {
      const teurer = fenster.filter((p) => p[1] > preis).length;
      const perzentil = teurer / fenster.length; // Anteil Tage, an denen BTC teurer war
      const letzte = preisTage.slice(-200).map((p) => p[1]);
      const sma200 = letzte.reduce((s, v) => s + v, 0) / letzte.length;
      const mayer = preis / sma200;
      let tief = Infinity;
      let hoch = -Infinity;
      let tiefT = NaN;
      let hochT = NaN;
      for (const p of fenster) {
        if (p[2] < tief) {
          tief = p[2];
          tiefT = p[0];
        }
        if (p[3] > hoch) {
          hoch = p[3];
          hochT = p[0];
        }
      }
      const lage = hoch > tief ? klemme((preis - tief) / (hoch - tief), 0, 1) : 0.5;
      const mayerTeil = klemme((1.5 - mayer) / 0.9, 0, 1);
      const score = 0.5 * perzentil + 0.5 * mayerTeil; // 1 = niedrig, 0 = hoch
      const stufen = [
        [0.8, "Sehr niedrig", "sehr-guenstig"],
        [0.6, "Eher niedrig", "guenstig"],
        [0.4, "Mittel", "mittel"],
        [0.2, "Eher hoch", "teuer"],
        [-1, "Sehr hoch", "sehr-teuer"],
      ];
      const stufe = stufen.find((s) => score >= s[0]);
      einschaetzung = {
        perzentil,
        sma200,
        mayer,
        tief,
        tiefT,
        hoch,
        hochT,
        lage,
        score,
        stufe: stufe[1],
        klasse: stufe[2],
        seit: fenster[0][0],
        tage: fenster.length,
        langeGenug: preisTage.length >= 200,
      };
    }

    // --- Hoch und Tief in den Daten (Tagesmittel) und Abstand
    let hochAlle = -Infinity;
    let hochAlleT = NaN;
    let tiefAlle = Infinity;
    let tiefAlleT = NaN;
    for (const p of preisTage) {
      if (p[1] > hochAlle) {
        hochAlle = p[1];
        hochAlleT = p[0];
      }
      if (p[1] < tiefAlle) {
        tiefAlle = p[1];
        tiefAlleT = p[0];
      }
    }
    const abstandHoch = ok(preis) && hochAlle > 0 ? preis / Math.max(hochAlle, preis) - 1 : NaN;

    // --- Reihen für Diagramme
    const jetztTag = (reihe, v) => (ok(v) && reihe.length && reihe[reihe.length - 1][0] < jetzt - 3600000 ? [...reihe, [jetzt, v]] : reihe);
    const kursReihe = jetztTag(preisReihe, preis);

    const sma200Reihe = [];
    let summe = 0;
    for (let i = 0; i < preisTage.length; i++) {
      summe += preisTage[i][1];
      if (i >= 200) summe -= preisTage[i - 200][1];
      if (i >= 199) sma200Reihe.push([preisTage[i][0], summe / 200]);
    }

    const ddReihe = [];
    let lauf = -Infinity;
    for (const [t, v] of kursReihe) {
      lauf = Math.max(lauf, v);
      ddReihe.push([t, v / lauf - 1]);
    }

    // Depotwert und Einsatz je Tag
    const depotReihe = [];
    const einsatzReihe = [];
    if (preisTage.length) {
      let bi = 0;
      let bAkt = NaN;
      let ki = 0;
      let eAkt = 0;
      let btcAkt = 0;
      const tageMitJetzt = jetztTag(preisReihe, preis);
      for (const [t, v] of tageMitJetzt) {
        const tagEnde = t >= jetzt - 3600000 ? jetzt + 1 : datumAus(tagSchluessel(t)) + TAG_MS - 1;
        while (bi < bestandTage.length && bestandTage[bi][0] <= tagEnde - TAG_MS + 2) {
          bAkt = bestandTage[bi][1];
          bi++;
        }
        while (ki < kaeufe.length && kaeufe[ki].t <= tagEnde) {
          const e = kaeufe[ki];
          if (e.art === "abgang") {
            const raus = Math.min(-e.btc, btcAkt);
            if (btcAkt > 0) eAkt -= (eAkt / btcAkt) * raus;
            btcAkt -= raus;
          } else if (ok(e.kosten)) {
            eAkt += e.kosten;
            btcAkt += e.btc;
          }
          ki++;
        }
        const b = t >= jetzt - 3600000 && ok(bestandLive) ? bestandLive : bAkt;
        if (ok(b)) depotReihe.push([t, b * v]);
        einsatzReihe.push([t, eAkt]);
      }
    }

    // Monatsrenditen
    const monate = [];
    const proMonat = new Map();
    for (const [t, v] of kursReihe) {
      const k = monatSchluessel(t);
      if (!proMonat.has(k)) proMonat.set(k, { k, erst: v, letzt: v, t });
      else proMonat.get(k).letzt = v;
    }
    let vorMonat = null;
    for (const m of proMonat.values()) {
      const basis = vorMonat ? vorMonat.letzt : m.erst;
      monate.push({ k: m.k, t: m.t, rendite: m.letzt / basis - 1, teilweise: !vorMonat });
      vorMonat = m;
    }
    if (monate.length) monate[monate.length - 1].laufend = true;

    // Schwankung der letzten 30 Tage (aufs Jahr gerechnet)
    let vola = NaN;
    const r30 = preisTage.slice(-31).map((p) => p[1]);
    if (r30.length >= 10) {
      const lr = [];
      for (let i = 1; i < r30.length; i++) lr.push(Math.log(r30[i] / r30[i - 1]));
      const mw = lr.reduce((s, v) => s + v, 0) / lr.length;
      const va = lr.reduce((s, v) => s + (v - mw) ** 2, 0) / Math.max(1, lr.length - 1);
      vola = Math.sqrt(va) * Math.sqrt(365);
    }

    // Herkunft des Bestands
    const farben = { Sparplan: ORANGE, Einmalkauf: "#5c6bc0", "Vor Aufzeichnung": "#9e9e9e", Nachgetragen: "#26a69a", Belohnung: BELOHNUNG };
    const herkunftMap = new Map();
    for (const e of kaeufe) {
      if (e.art === "abgang") continue;
      herkunftMap.set(e.gruppe, (herkunftMap.get(e.gruppe) || 0) + e.btc);
    }
    const herkunft = [...herkunftMap.entries()]
      .map(([label, btc]) => ({ label, btc, farbe: farben[label] || "#8d6e63" }))
      .sort((a, b) => b.btc - a.btc);

    return {
      preis,
      preisRoh,
      fx: fxJetzt,
      bestand,
      wert,
      wert24: ok(a24) && ok(bestand) ? bestand * (preis - preis / (1 + a24)) : NaN,
      aenderung: { h24: a24, d7: aenderung(7), d30: aenderung(30), d90: aenderung(90), d365: aenderung(365) },
      kaeufe,
      summen: {
        einsatz,
        btcBewertet,
        btcOhneKurs,
        schnitt,
        pl,
        plPct,
        anzahl,
        wertBewertet,
        gebuehren: gebuehrKaeufe ? { summe: gebuehrSumme, anteil: gebuehrBasis > 0 ? gebuehrSumme / gebuehrBasis : NaN, kaeufe: gebuehrKaeufe } : null,
      },
      belege: belege ? { posten: postenAnzahl, ohneZunahme: belegeOhneZunahme, zahlungen: (belege.zahlungen || []).length } : null,
      sparplan,
      einschaetzung,
      hochAlle,
      hochAlleT,
      tiefAlle: ok(preis) ? Math.min(tiefAlle, preis) : tiefAlle,
      tiefAlleT: ok(preis) && preis < tiefAlle ? jetzt : tiefAlleT,
      abstandHoch,
      ersterKauf: kaeufe.length ? kaeufe[0].t : NaN,
      vola,
      herkunft,
      monate,
      reihen: {
        kurs: kursReihe,
        stunden: preisStunden,
        sma200: sma200Reihe,
        dd: ddReihe,
        depot: depotReihe,
        einsatz: einsatzReihe,
      },
      ersterKurs: preisTage.length ? preisTage[0][0] : NaN,
      jetzt,
    };
  }

  // ------------------------------------------------------------------ Diagramme (SVG)

  function schritte(min, max, n = 4) {
    if (!ok(min) || !ok(max)) return { lo: 0, hi: 1, ticks: [0, 1] };
    if (min === max) {
      const d = Math.abs(min) * 0.05 || 1;
      min -= d;
      max += d;
    }
    const roh = (max - min) / n;
    const mag = 10 ** Math.floor(Math.log10(roh));
    const norm = roh / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
    return { lo, hi, ticks };
  }

  const pfad = (punkte) => {
    let d = "";
    let offen = false;
    for (const p of punkte) {
      if (!p) {
        offen = false;
        continue;
      }
      d += `${offen ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      offen = true;
    }
    return d;
  };

  let svgZaehler = 0;

  /**
   * Liniendiagramm über der Zeit.
   * o = { breite, hoehe, serien:[{punkte:[[t,v]], farbe, flaeche, strich, dicke, name, fmt}],
   *       marker:[{t, v, titel}], hlinien:[{v, farbe, text}], yFmt, xFmt, plFuellung:{wert, basis},
   *       yMin, yMax, nullLinie }
   * gibt { svg, tip } zurück – tip enthält, was der Tooltip braucht
   */
  function linienDiagramm(o) {
    const B = Math.max(200, o.breite);
    const H = o.hoehe || 200;
    const id = `pbd${++svgZaehler}`;
    const alle = o.serien.flatMap((s) => s.punkte);
    if (alle.length < 2) return { svg: `<div class="leer">Noch zu wenig Daten</div>`, tip: null };
    let tmin = Infinity;
    let tmax = -Infinity;
    let vmin = Infinity;
    let vmax = -Infinity;
    for (const [t, v] of alle) {
      if (!ok(v)) continue;
      tmin = Math.min(tmin, t);
      tmax = Math.max(tmax, t);
      vmin = Math.min(vmin, v);
      vmax = Math.max(vmax, v);
    }
    const spanneDaten = vmax - vmin;
    for (const h of o.hlinien || []) {
      h._drin = ok(h.v) && (h.immer || (h.v > vmin - spanneDaten * 0.35 && h.v < vmax + spanneDaten * 0.35));
      if (h._drin) {
        vmin = Math.min(vmin, h.v);
        vmax = Math.max(vmax, h.v);
      }
    }
    if (ok(o.yMin)) vmin = Math.min(vmin, o.yMin);
    if (ok(o.yMax)) vmax = Math.max(vmax, o.yMax);
    if (tmax <= tmin) tmax = tmin + 1;
    const sk = schritte(vmin, vmax, H < 170 ? 3 : 4);
    const yFmt = o.yFmt || ((v) => String(v));
    const linksBreite = Math.max(...sk.ticks.map((v) => yFmt(v).length)) * 6.4 + 10;
    const L = Math.min(70, Math.max(34, linksBreite));
    const R = o.rechts || 10;
    const T = 10;
    const U = 22;
    const X = (t) => L + ((t - tmin) / (tmax - tmin)) * (B - L - R);
    const Y = (v) => T + (1 - (v - sk.lo) / (sk.hi - sk.lo)) * (H - T - U);
    let s = `<svg class="diagramm" width="${B}" height="${H}" viewBox="0 0 ${B} ${H}" role="img">`;
    s += `<defs>`;
    o.serien.forEach((se, i) => {
      if (se.flaeche) {
        s += `<linearGradient id="${id}g${i}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${se.farbe}" stop-opacity="${se.deckkraft ?? 0.35}"/><stop offset="1" stop-color="${se.farbe}" stop-opacity="0"/></linearGradient>`;
      }
    });
    s += `</defs>`;
    // Gitter und y-Beschriftung
    for (const v of sk.ticks) {
      const y = Y(v);
      s += `<line x1="${L}" x2="${B - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="gitter"/>`;
      s += `<text x="${L - 6}" y="${(y + 3.5).toFixed(1)}" class="achse" text-anchor="end">${esc(yFmt(v))}</text>`;
    }
    if (o.nullLinie && sk.lo < 0 && sk.hi > 0) {
      s += `<line x1="${L}" x2="${B - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" class="null"/>`;
    }
    // x-Beschriftung
    const xFmt = o.xFmt || ((t) => new Date(t).toLocaleDateString());
    const anzahlX = Math.max(2, Math.min(6, Math.floor((B - L - R) / 80)));
    for (let i = 0; i <= anzahlX; i++) {
      const t = tmin + ((tmax - tmin) * i) / anzahlX;
      const x = X(t);
      const anker = i === 0 ? "start" : i === anzahlX ? "end" : "middle";
      s += `<text x="${x.toFixed(1)}" y="${H - 6}" class="achse" text-anchor="${anker}">${esc(xFmt(t, tmax - tmin))}</text>`;
    }
    // Gewinn/Verlust-Füllung zwischen zwei Serien
    if (o.plFuellung) {
      const w = o.serien[o.plFuellung.wert].punkte.filter((p) => ok(p[1]));
      const b = o.serien[o.plFuellung.basis].punkte.filter((p) => ok(p[1]));
      if (w.length > 1 && b.length > 1) {
        const wp = w.map((p) => [X(p[0]), Y(p[1])]);
        const bp = b.map((p) => [X(p[0]), Y(p[1])]);
        const flaeche = pfad(wp) + bp.reverse().map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("") + "Z";
        const basisLinie = pfad(b.map((p) => [X(p[0]), Y(p[1])]));
        const ersteX = X(b[0][0]).toFixed(1);
        const letzteX = X(b[b.length - 1][0]).toFixed(1);
        s += `<clipPath id="${id}ob"><path d="${basisLinie}L${letzteX},0L${ersteX},0Z"/></clipPath>`;
        s += `<clipPath id="${id}un"><path d="${basisLinie}L${letzteX},${H}L${ersteX},${H}Z"/></clipPath>`;
        s += `<path d="${flaeche}" clip-path="url(#${id}ob)" style="fill:${GRUEN};fill-opacity:.28"/>`;
        s += `<path d="${flaeche}" clip-path="url(#${id}un)" style="fill:${ROT};fill-opacity:.28"/>`;
      }
    }
    // Serien
    o.serien.forEach((se, i) => {
      const pk = se.punkte.map((p) => (ok(p[1]) ? [X(p[0]), Y(p[1])] : null));
      const d = pfad(pk);
      if (!d) return;
      if (se.flaeche) {
        const ok2 = pk.filter(Boolean);
        const basisY = Y(Math.max(sk.lo, Math.min(sk.hi, se.flaecheBis ?? sk.lo)));
        const fuellung = ok(se.flaecheDeckkraft) ? `fill:${se.farbe};fill-opacity:${se.flaecheDeckkraft}` : `fill:url(#${id}g${i})`;
        s += `<path d="${d}L${ok2[ok2.length - 1][0].toFixed(1)},${basisY.toFixed(1)}L${ok2[0][0].toFixed(1)},${basisY.toFixed(1)}Z" style="${fuellung}"/>`;
      }
      s += `<path d="${d}" class="linie" style="stroke:${se.farbe};stroke-width:${se.dicke || 2}${se.strich ? `;stroke-dasharray:${se.strich}` : ""}"/>`;
    });
    // waagrechte Linien (z. B. Ø-Kaufpreis)
    for (const h of o.hlinien || []) {
      if (!ok(h.v)) continue;
      if (!h._drin || h.v < sk.lo || h.v > sk.hi) {
        // Linie liegt weit außerhalb – nur ein Hinweis am Rand
        if (h.text) {
          const oben = h.v > sk.hi;
          s += `<text x="${B - R - 4}" y="${oben ? T + 11 : H - U - 5}" class="hlabel" text-anchor="end" style="fill:${h.farbe}">${oben ? "↑" : "↓"} ${esc(h.text)}</text>`;
        }
        continue;
      }
      const y = Y(h.v).toFixed(1);
      s += `<line x1="${L}" x2="${B - R}" y1="${y}" y2="${y}" style="stroke:${h.farbe};stroke-width:1.5;stroke-dasharray:6 4"/>`;
      if (h.text) {
        s += `<text x="${B - R - 4}" y="${(Number(y) - 5).toFixed(1)}" class="hlabel" text-anchor="end" style="fill:${h.farbe}">${esc(h.text)}</text>`;
      }
    }
    // Marker (z. B. Käufe)
    for (const m of o.marker || []) {
      if (!ok(m.v) || m.t < tmin || m.t > tmax) continue;
      s += `<circle cx="${X(m.t).toFixed(1)}" cy="${Y(m.v).toFixed(1)}" r="${m.r || 4.5}" class="marker" style="fill:${m.farbe || ORANGE}"><title>${esc(m.titel || "")}</title></circle>`;
    }
    // Tooltip-Ebene
    s += `<line class="tipLinie" x1="0" x2="0" y1="${T}" y2="${H - U}" style="display:none"/>`;
    o.serien.forEach((se, i) => {
      if (se.tip === false) return;
      s += `<circle class="tipPunkt" data-i="${i}" r="4" style="display:none;fill:${se.farbe}"/>`;
    });
    s += `<rect class="tipFlaeche" x="${L}" y="0" width="${B - L - R}" height="${H - U}" fill="transparent"/>`;
    s += `</svg>`;
    const tip = {
      art: "linie",
      L,
      R,
      B,
      tmin,
      tmax,
      X,
      Y,
      serien: o.serien,
      kopf: o.tipKopf,
      zeilen: o.tipZeilen,
    };
    return { svg: s, tip };
  }

  /**
   * Balkendiagramm.
   * o = { breite, hoehe, balken:[{label, v, farbe, tip}], yFmt, nullLinie }
   */
  function balkenDiagramm(o) {
    const B = Math.max(200, o.breite);
    const H = o.hoehe || 180;
    const bal = o.balken.filter((b) => ok(b.v));
    if (!bal.length) return { svg: `<div class="leer">Noch keine Daten</div>`, tip: null };
    const vmin = Math.min(0, ...bal.map((b) => b.v));
    const vmax = Math.max(0, ...bal.map((b) => b.v)) * (bal.some((b) => b.text) ? 1.18 : 1);
    const sk = schritte(vmin, vmax, H < 170 ? 3 : 4);
    const yFmt = o.yFmt || ((v) => String(v));
    const L = Math.min(70, Math.max(34, Math.max(...sk.ticks.map((v) => yFmt(v).length)) * 6.4 + 10));
    const R = 8;
    const T = 10;
    const U = 22;
    const Y = (v) => T + (1 - (v - sk.lo) / (sk.hi - sk.lo)) * (H - T - U);
    const slot = (B - L - R) / bal.length;
    const bw = Math.max(2, Math.min(38, slot * 0.68));
    let s = `<svg class="diagramm" width="${B}" height="${H}" viewBox="0 0 ${B} ${H}" role="img">`;
    for (const v of sk.ticks) {
      const y = Y(v);
      s += `<line x1="${L}" x2="${B - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="gitter"/>`;
      s += `<text x="${L - 6}" y="${(y + 3.5).toFixed(1)}" class="achse" text-anchor="end">${esc(yFmt(v))}</text>`;
    }
    const y0 = Y(0);
    s += `<line x1="${L}" x2="${B - R}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" class="null"/>`;
    const jedes = Math.max(1, Math.ceil(bal.length / Math.max(1, Math.floor((B - L - R) / 38))));
    bal.forEach((b, i) => {
      const x = L + slot * i + (slot - bw) / 2;
      const y = Y(b.v);
      const top = Math.min(y, y0);
      const h = Math.max(1, Math.abs(y - y0));
      const r = Math.min(4, bw / 3, h / 2);
      // oben bzw. unten abgerundet
      const pfadB =
        b.v >= 0
          ? `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${top + h}Z`
          : `M${x},${top}V${top + h - r}Q${x},${top + h} ${x + r},${top + h}H${x + bw - r}Q${x + bw},${top + h} ${x + bw},${top + h - r}V${top}Z`;
      s += `<path d="${pfadB}" class="balken" data-i="${i}" style="fill:${b.farbe || ORANGE}"><title>${esc(b.tip || "")}</title></path>`;
      if (b.text) {
        s += `<text x="${(x + bw / 2).toFixed(1)}" y="${(b.v >= 0 ? top - 5 : top + h + 13).toFixed(1)}" class="hlabel" text-anchor="middle" style="fill:${b.farbe || ORANGE}">${esc(b.text)}</text>`;
      }
      if (i % jedes === 0) {
        s += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" class="achse" text-anchor="middle">${esc(b.label)}</text>`;
      }
    });
    s += `</svg>`;
    return { svg: s, tip: { art: "balken", L, R, B, slot, balken: bal } };
  }

  /** Ring-Diagramm */
  function ringDiagramm(teile, groesse, mitteOben, mitteUnten) {
    const S = groesse;
    const r = S / 2 - 6;
    const dicke = Math.max(14, S * 0.16);
    const summe = teile.reduce((a, t) => a + t.v, 0);
    let s = `<svg class="ring" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`;
    s += `<circle cx="${S / 2}" cy="${S / 2}" r="${r - dicke / 2}" fill="none" style="stroke:${LINIE}" stroke-width="${dicke}"/>`;
    let start = -Math.PI / 2;
    for (const t of teile) {
      if (!(t.v > 0) || !(summe > 0)) continue;
      const anteil = t.v / summe;
      const ende = start + anteil * Math.PI * 2 - (teile.length > 1 ? 0.02 : 0);
      const rr = r - dicke / 2;
      const x1 = S / 2 + rr * Math.cos(start);
      const y1 = S / 2 + rr * Math.sin(start);
      const x2 = S / 2 + rr * Math.cos(ende);
      const y2 = S / 2 + rr * Math.sin(ende);
      const gross = ende - start > Math.PI ? 1 : 0;
      if (anteil > 0.999) {
        s += `<circle cx="${S / 2}" cy="${S / 2}" r="${rr}" fill="none" style="stroke:${t.farbe}" stroke-width="${dicke}"/>`;
      } else {
        s += `<path d="M${x1.toFixed(2)},${y1.toFixed(2)}A${rr},${rr} 0 ${gross} 1 ${x2.toFixed(2)},${y2.toFixed(2)}" fill="none" style="stroke:${t.farbe}" stroke-width="${dicke}" stroke-linecap="butt"><title>${esc(t.label)}</title></path>`;
      }
      start += anteil * Math.PI * 2;
    }
    s += `<text x="${S / 2}" y="${S / 2 - 2}" text-anchor="middle" class="ringGross">${esc(mitteOben)}</text>`;
    s += `<text x="${S / 2}" y="${S / 2 + 16}" text-anchor="middle" class="ringKlein">${esc(mitteUnten)}</text>`;
    s += `</svg>`;
    return s;
  }

  /** Halbkreis-Anzeige: wert 0 = niedrig (links, grün) … 1 = hoch (rechts, rot) */
  function tacho(wert, breite) {
    const B = Math.min(300, Math.max(200, breite));
    const r = B / 2 - 22;
    const cx = B / 2;
    const cy = r + 14;
    const H = cy + 28;
    const id = `pbt${++svgZaehler}`;
    const bogen = (a0, a1) => {
      const p0 = [cx + r * Math.cos(Math.PI - a0 * Math.PI), cy - r * Math.sin(Math.PI - a0 * Math.PI)];
      const p1 = [cx + r * Math.cos(Math.PI - a1 * Math.PI), cy - r * Math.sin(Math.PI - a1 * Math.PI)];
      return `M${p0[0].toFixed(1)},${p0[1].toFixed(1)}A${r},${r} 0 0 1 ${p1[0].toFixed(1)},${p1[1].toFixed(1)}`;
    };
    const w = klemme(ok(wert) ? wert : 0.5, 0, 1);
    const winkel = Math.PI - w * Math.PI;
    const nx = cx + (r - 6) * Math.cos(winkel);
    const ny = cy - (r - 6) * Math.sin(winkel);
    let s = `<svg class="tacho" width="${B}" height="${H}" viewBox="0 0 ${B} ${H}">`;
    s += `<defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#2e7d32"/><stop offset=".3" stop-color="#7cb342"/><stop offset=".5" stop-color="#fdd835"/><stop offset=".72" stop-color="#fb8c00"/><stop offset="1" stop-color="#e53935"/></linearGradient></defs>`;
    s += `<path d="${bogen(0, 1)}" fill="none" stroke="url(#${id})" stroke-width="16" stroke-linecap="round"/>`;
    for (const m of [0.2, 0.4, 0.6, 0.8]) {
      const a = Math.PI - m * Math.PI;
      s += `<line x1="${(cx + (r - 12) * Math.cos(a)).toFixed(1)}" y1="${(cy - (r - 12) * Math.sin(a)).toFixed(1)}" x2="${(cx + (r + 12) * Math.cos(a)).toFixed(1)}" y2="${(cy - (r + 12) * Math.sin(a)).toFixed(1)}" style="stroke:var(--card-background-color, #fff)" stroke-width="2"/>`;
    }
    s += `<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" class="nadel"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="7" class="nadelPunkt"/>`;
    s += `<text x="${cx - r}" y="${cy + 24}" text-anchor="middle" class="achse">niedrig</text>`;
    s += `<text x="${cx + r}" y="${cy + 24}" text-anchor="middle" class="achse">hoch</text>`;
    s += `</svg>`;
    return s;
  }

  // ------------------------------------------------------------------ Aussehen

  const STYLE = `
    :host { display: block; }
    ha-card { padding: 16px; container-type: inline-size; overflow: hidden; }
    .kopf { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
    .logo { flex: none; width: 42px; height: 42px; border-radius: 50%; background: ${ORANGE}; color: #fff;
      display: grid; place-items: center; font-size: 24px; font-weight: 700; box-shadow: 0 2px 8px rgba(247,147,26,.35); }
    .titel { flex: 1; min-width: 0; }
    .titel .h { font-size: 1.35rem; font-weight: 600; line-height: 1.2; }
    .titel .u { font-size: .82rem; color: var(--secondary-text-color); margin-top: 2px; }
    .kurs { text-align: right; }
    .kurs .p { font-size: 1.35rem; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .kurs .u { font-size: .82rem; color: var(--secondary-text-color); white-space: nowrap; }
    .chip { display: inline-block; padding: 1px 7px; border-radius: 10px; font-size: .78rem; font-weight: 600; }
    .plus { color: ${GRUEN}; }
    .minus { color: ${ROT}; }
    .chip.plus { background: rgba(67,160,71,.14); }
    .chip.minus { background: rgba(219,68,55,.14); }
    .chip.neutral { background: rgba(127,127,127,.14); color: var(--secondary-text-color); }

    .kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(150px, 46%), 1fr)); gap: 8px; margin-bottom: 14px; }
    .kpi { background: var(--secondary-background-color, rgba(127,127,127,.08)); border-radius: 12px; padding: 10px 12px; min-width: 0; }
    .kpi .l { font-size: .78rem; color: var(--secondary-text-color); display: flex; align-items: center; gap: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi .l ha-icon { --mdc-icon-size: 15px; color: ${ORANGE}; }
    .kpi .w { font-size: 1.22rem; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi .s { font-size: .78rem; color: var(--secondary-text-color); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    .raster { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); grid-auto-flow: row dense; gap: 12px; align-items: start; }
    .box { border: 1px solid var(--divider-color, rgba(127,127,127,.25)); border-radius: 14px; padding: 12px 12px 8px; min-width: 0; }
    .box.breit { grid-column: 1 / -1; }
    @container (min-width: 720px) { .box.zwei { grid-column: span 2; } }
    .box h3 { margin: 0 0 2px; font-size: 1rem; font-weight: 600; display: flex; align-items: center; gap: 6px; }
    .box h3 ha-icon { --mdc-icon-size: 18px; color: ${ORANGE}; }
    .box .info { font-size: .8rem; color: var(--secondary-text-color); margin-bottom: 8px; }
    .kopfzeile { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; flex-wrap: wrap; }
    .tabs { display: flex; gap: 2px; background: var(--secondary-background-color, rgba(127,127,127,.1)); border-radius: 10px; padding: 2px; }
    .tabs button { border: 0; background: transparent; color: var(--secondary-text-color); font: inherit; font-size: .8rem;
      padding: 4px 9px; border-radius: 8px; cursor: pointer; }
    .tabs button.an { background: var(--card-background-color, #fff); color: var(--primary-text-color); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.15); }

    .chart { position: relative; width: 100%; min-height: 60px; touch-action: pan-y; }
    svg.diagramm { display: block; overflow: visible; }
    svg .gitter { stroke: var(--divider-color, rgba(127,127,127,.2)); stroke-width: 1; }
    svg .null { stroke: var(--secondary-text-color); stroke-opacity: .5; stroke-width: 1; }
    svg .achse { fill: var(--secondary-text-color); font-size: 11px; font-family: inherit; }
    svg .hlabel { font-size: 11px; font-weight: 600; font-family: inherit; paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-width: 3px; }
    svg .linie { fill: none; stroke-linejoin: round; stroke-linecap: round; }
    svg .marker { stroke: var(--card-background-color, #fff); stroke-width: 2; }
    svg .tipLinie { stroke: var(--secondary-text-color); stroke-width: 1; stroke-dasharray: 3 3; }
    svg .tipPunkt { stroke: var(--card-background-color, #fff); stroke-width: 2; }
    svg .balken { transition: opacity .15s; }
    svg .balken.aus { opacity: .45; }
    .tip { position: absolute; top: 4px; pointer-events: none; background: var(--card-background-color, #fff);
      border: 1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius: 8px; padding: 6px 8px; font-size: .78rem;
      box-shadow: 0 2px 10px rgba(0,0,0,.18); white-space: nowrap; z-index: 2; display: none; }
    .tip b { display: block; margin-bottom: 2px; }
    .tip .z { display: flex; align-items: center; gap: 6px; }
    .tip .f { width: 8px; height: 8px; border-radius: 50%; flex: none; }
    .legende { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: .78rem; color: var(--secondary-text-color); margin: 4px 0 2px; }
    .legende span { display: inline-flex; align-items: center; gap: 5px; }
    .legende i { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
    .legende i.punkt { width: 9px; height: 9px; border-radius: 50%; }
    .legende i.strich { background: none !important; border-top: 2px dashed; height: 0; }
    .leer { color: var(--secondary-text-color); font-size: .85rem; padding: 18px 0; text-align: center; }

    .einsch { display: flex; flex-direction: column; align-items: center; }
    .urteil { font-size: 1.35rem; font-weight: 700; margin-top: -4px; }
    .urteil.sehr-guenstig, .urteil.guenstig { color: ${GRUEN}; }
    .urteil.mittel { color: #f9a825; }
    .urteil.teuer, .urteil.sehr-teuer { color: ${ROT}; }
    .urteilU { font-size: .8rem; color: var(--secondary-text-color); margin-bottom: 8px; text-align: center; }
    svg .nadel { stroke: var(--primary-text-color); stroke-width: 3; stroke-linecap: round; }
    svg .nadelPunkt { fill: var(--primary-text-color); }
    .zeilen { width: 100%; display: flex; flex-direction: column; gap: 8px; }
    .zeile { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; font-size: .86rem; }
    .zeile .n { color: var(--secondary-text-color); }
    .zeile .v { font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; }
    .zeile .bar { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: var(--divider-color, rgba(127,127,127,.2)); position: relative; overflow: visible; }
    .zeile .bar .fuell { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; }
    .zeile .bar .strich { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--primary-text-color); border-radius: 1px; }
    .hinweis { font-size: .74rem; color: var(--secondary-text-color); margin-top: 8px; text-align: center; }

    .ringbox { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; justify-content: center; padding: 4px 0 6px; }
    svg .ringGross { font-size: 15px; font-weight: 700; fill: var(--primary-text-color); font-family: inherit; }
    svg .ringKlein { font-size: 11px; fill: var(--secondary-text-color); font-family: inherit; }
    .ringleg { display: flex; flex-direction: column; gap: 6px; font-size: .85rem; min-width: 150px; }
    .ringleg div { display: grid; grid-template-columns: 12px 1fr auto; gap: 8px; align-items: center; }
    .ringleg i { width: 12px; height: 12px; border-radius: 3px; }
    .ringleg .v { font-variant-numeric: tabular-nums; color: var(--secondary-text-color); }

    .liste { display: flex; flex-direction: column; }
    .kauf { display: grid; grid-template-columns: 1fr auto; gap: 1px 10px; padding: 8px 2px; border-bottom: 1px solid var(--divider-color, rgba(127,127,127,.2)); align-items: center; }
    .kauf:last-child { border-bottom: 0; }
    .kauf .d { font-weight: 600; font-size: .9rem; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .kauf .m { font-size: .8rem; color: var(--secondary-text-color); }
    .kauf .r { text-align: right; font-variant-numeric: tabular-nums; }
    .kauf .r .g { font-weight: 700; font-size: .92rem; }
    .kauf .r .k { font-size: .78rem; color: var(--secondary-text-color); }
    .marke { font-size: .68rem; font-weight: 600; padding: 1px 6px; border-radius: 8px; background: rgba(247,147,26,.16); color: ${ORANGE}; }
    .marke.grau { background: rgba(127,127,127,.15); color: var(--secondary-text-color); }
    .marke.blau { background: rgba(92,107,192,.16); color: #5c6bc0; }
    .marke.lila { background: rgba(171,71,188,.16); color: ${BELOHNUNG}; }
    .summe { display: grid; grid-template-columns: 1fr auto; padding: 10px 2px 4px; font-weight: 700; border-top: 2px solid var(--divider-color, rgba(127,127,127,.3)); }
    .mehr { margin-top: 6px; text-align: center; }
    .mehr button { border: 0; background: transparent; color: var(--primary-color, ${ORANGE}); font: inherit; font-size: .85rem; cursor: pointer; padding: 6px 10px; }
    .fuss { font-size: .74rem; color: var(--secondary-text-color); margin-top: 12px; text-align: center; line-height: 1.4; }
    .fehler { color: ${ROT}; font-size: .85rem; padding: 8px 0; }
    .lade { color: var(--secondary-text-color); padding: 24px 0; text-align: center; }

    .stand { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin: -4px 0 12px;
      font-size: .8rem; color: var(--secondary-text-color); }
    button.akt { border: 1px solid var(--divider-color, rgba(127,127,127,.3)); background: transparent; color: var(--primary-text-color);
      border-radius: 18px; padding: 4px 12px; font: inherit; font-size: .8rem; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
    button.akt ha-icon { --mdc-icon-size: 16px; }
    .stand button.akt { margin-left: auto; }
    .hilfe-kpi { margin: -6px 0 14px; }
    .hilfe-unter { margin-top: 8px; }
    .allgemein { margin-top: 12px; }
    .pebs-mk-inhalt .z { display: flex; align-items: center; gap: 6px; }
    .pebs-mk-inhalt .f { width: 8px; height: 8px; border-radius: 50%; flex: none; }
    /* Kleines Fragezeichen am Abschnitt (gleich in allen peBs-Karten mit Abschnitts-Erklärungen) */
    .hk-knopf { flex: none; align-self: center; width: 40px; height: 40px; margin: -9px -8px -9px auto; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--success-color, #43a047); cursor: pointer; display: inline-grid; place-items: center; font: inherit; vertical-align: middle; }
    .hk-knopf ha-icon, h2 .hk-knopf ha-icon, h3 .hk-knopf ha-icon, h4 .hk-knopf ha-icon { --mdc-icon-size: 22px; color: var(--success-color, #43a047); }
    .hk-knopf:hover, .hk-knopf:focus-visible { background: color-mix(in srgb, var(--success-color, #43a047) 18%, transparent); outline: none; }
    .hk-kopf { display: flex; align-items: center; gap: 6px; }
    .kopfzeile > .hk-knopf { margin: -6px -6px -6px 0; align-self: flex-start; }
    .hk-text { margin: 6px 0 8px; border: 2px solid var(--success-color, #43a047); border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--success-color, #43a047) 9%, var(--card-background-color, #fff)); font-weight: 400; text-align: left; }
    .hk-text[hidden] { display: none; }
    .hk-inhalt { padding: 8px 12px; font-size: 13px; line-height: 1.45; color: var(--primary-text-color); }
    .hk-inhalt ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; } .hk-inhalt p { margin: 6px 0 0; } .hk-inhalt b { font-weight: 600; }
    .hk-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--success-color, #43a047); color: #fff; font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
    .hk-zu ha-icon { color: #fff; --mdc-icon-size: 16px; }
    details.pebs-hilfe { border: 1px dashed var(--divider-color); border-radius: 10px; padding: 6px 10px; }
    details.pebs-hilfe > summary { cursor: pointer; list-style: none; display: flex; gap: 6px; align-items: center;
      color: var(--primary-color); font-size: .9em; font-weight: 500; }
    details.pebs-hilfe > summary::-webkit-details-marker { display: none; }
    details.pebs-hilfe > summary ha-icon { --mdc-icon-size: 18px; flex: none; }
    details.pebs-hilfe .pebs-hilfe-pfeil { margin-left: auto; display: inline-flex; transition: transform .2s; }
    details.pebs-hilfe[open] .pebs-hilfe-pfeil { transform: rotate(180deg); }
    .pebs-hilfe-text { font-size: .88em; line-height: 1.45; padding-top: 6px; color: var(--primary-text-color); }
    .pebs-hilfe-text ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
    .pebs-hilfe-text p { margin: 6px 0 0; }
    .pebs-hilfe-text b { font-weight: 500; }

    @container (max-width: 420px) {
      ha-card { padding: 12px; }
      .titel .h { font-size: 1.15rem; }
      .kurs .p { font-size: 1.15rem; }
      .kpi .w { font-size: 1.08rem; }
    }
  `;

  // ------------------------------------------------------------------ Karte

  // ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
  // Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
  // lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
  // eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
  // mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
  // nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
  // (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
  // „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
  // Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
  // oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
  // „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
  // Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
  // Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
  // der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
  // Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
  class PebsKlappen {
    static anbinden(wurzel) {
      if (!wurzel) return null;
      let k = PebsKlappen.gebunden.get(wurzel);
      if (!k) {
        k = new PebsKlappen(wurzel);
        PebsKlappen.gebunden.set(wurzel, k);
      }
      return k;
    }

    constructor(wurzel) {
      this.wurzel = wurzel;
      try {
        const blatt = new CSSStyleSheet();
        blatt.replaceSync(PebsKlappen.stil());
        wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
      } catch (e) {
        return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
      }
      if (typeof wurzel.addEventListener !== "function") return;
      wurzel.addEventListener("click", (e) => this.klick(e));
      wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
      wurzel.addEventListener("keydown", (e) => {
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
        e.preventDefault();
        e.target.click();
      });
    }

    // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
    static kopf(auf, wort = false, innen = false) {
      return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
    }

    // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
    static kopfKlein(auf) {
      return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
    }

    // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
    static fuss(angaben, text = "Zuklappen") {
      return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
    }

    // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
    fussKlick(e) {
      const f = e.target?.closest?.(".pebs-klapp-fuss");
      if (!f || typeof requestAnimationFrame !== "function") return;
      const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
      if (!daten.length) return;
      const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
      const wahl = daten.map((a) => `[${a.name}]`).join("");
      const zeigen = (rest) => {
        const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
        if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
          const r = kopf.getBoundingClientRect();
          const hoehe = window.innerHeight || document.documentElement.clientHeight;
          if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
        } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
      };
      requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
    }

    // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
    klick(e) {
      const d = e.target;
      if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
      if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
      e.preventDefault();
      d.open = false;
      const kopf = d.querySelector(":scope > summary") || d;
      const zeigen = () => {
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
      else zeigen();
    }

    static inZeileUnten(d, y) {
      const r = d.getBoundingClientRect();
      let hoehe = 40, rand = 0;
      try {
        const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
        const px = (v) => parseFloat(v) || 0;
        hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
        rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
      } catch (e) {
        /* dann mit den üblichen Maßen */
      }
      return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
    }

    static pfeil(pfad) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }

    static stil() {
      const K = `details:not([data-pebs-klapp="aus"])`;
      const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
      const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
      return `
        ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
          min-height: 28px; -webkit-tap-highlight-color: transparent; }
        ${K} > summary::-webkit-details-marker { display: none; }
        ${K} > summary::marker { content: ""; }
        ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
          margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
        ${K}[open] > summary::after { background-image: ${hoch}; }
        ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
          margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
          color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
          background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
          -webkit-tap-highlight-color: transparent; }
        [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
        [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
          padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
          -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
        [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
        [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
          margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
          white-space: nowrap; pointer-events: none; }
        [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
        [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
        [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
          border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
          mask: ${runter} center / 16px 16px no-repeat; }
        [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
        :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
        :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
        .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
          min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
          color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
          background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
          -webkit-tap-highlight-color: transparent; }
        @media (max-width: 480px) {
          [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
          [data-pebs-kopf][data-pebs-wort]::before { display: none; }
        }
      `;
    }
  }
  PebsKlappen.gebunden = new WeakMap();
  // ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

  // ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
  // Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
  // Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
  // geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
  // Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
  // ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
  // Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
  //
  // Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
  //   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
  //     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
  //   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
  //   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
  //            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
  //   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
  //   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
  //   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
  //            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
  //   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
  //            zeichnet nur der Baustein seine Zeile und Bereiche neu.
  //   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
  // Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
  // an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
  // PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
  class PebsLeiste {
    static stand(karte) {
      return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
    }

    static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

    static oeffnen(karte, name, auf = true, zeichnen = true) {
      const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
      if (p[n] === !!auf) return;
      p[n] = !!auf;
      if (!zeichnen) return;
      if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
    }

    // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
    static platz(karte) {
      const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
      p.mz = Date.now();
      if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
      return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
    }

    static mzDa(p) { return Date.now() - p.mz < 20000; }

    static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

    static bauen(karte) {
      const p = PebsLeiste.stand(karte);
      if (p.knoten) return p.knoten;
      const k = p.knoten = document.createElement("div");
      k.id = "pl";
      const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
      k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
      return k;
    }

    static binden(karte) {
      const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
      if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
      p.gebunden = true;
      w.addEventListener("click", (ev) => {
        const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
        if (!el || !p.knoten?.contains(el)) return;
        ev.stopPropagation();
        const a = el.dataset.pl;
        if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
        else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
        else if (a === "hilfe-zu" || a === "einst-zu") {
          PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
          // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
          if (el.dataset.unten) {
            const z = p.knoten.querySelector("#pl-leiste");
            if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
          }
        }
      }, true);
    }

    static leiste(karte) {
      const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
      const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
      if (!mitEinst && p.einst) p.einst = false;
      const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
      if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
    }

    static zeichnen(karte, opt = {}) {
      const w = karte.shadowRoot;
      if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
      const p = PebsLeiste.stand(karte);
      p.opt = opt;
      const k = PebsLeiste.bauen(karte);
      PebsLeiste.binden(karte);
      if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
      // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
      k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
      PebsLeiste.leiste(karte);
      const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
      const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
      // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
      einst.hidden = !p.einst;
      const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
      const ziel = k.querySelector("#pl-einst-inhalt");
      // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
      const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
      if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
      ziel.hidden = !eigen;
      const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
      hilfe.hidden = !hilfeAuf;
      const hilfeHtml = hilfeAuf
        ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
          + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
        : "";
      // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
      if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
    }

    static stil() {
      const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
      return `
        #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
        .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
        .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
        .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
        .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
        .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
        .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
          margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
        .pl[hidden], .pl-inhalt[hidden] { display: none; }
        .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
        .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
        .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
        .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
        .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
        .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
        .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
        .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
        .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
        /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
        #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
        /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
        #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
        /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
        #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
        #pl .pl-einst .panel > .p-title:first-child { display: none; }
        /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
        #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
        #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
        #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
        #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
        #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
        #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
        #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
        #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
        #pl .pl-hilfe details p { margin: 6px 0 0; }
        /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
        .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
        #pl .pl details > summary { background-color: var(--pl-zeile); }
        #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
        #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
        #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
        #pl .pl-hilfe details > summary::after { right: 12px; }
        #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
        #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
        /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
        #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
        /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
        #pl .pl-einst .pl-inhalt { padding-top: 0; }
        #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
        #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
        #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
        #pl .pl-einst #pl-einst-inhalt hr { display: none; }
        #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
        @media print { #pl { display: none; } }
      `;
    }
  }
  // ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

  class BitcoinDepot extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      PebsPosition.anbinden(this.shadowRoot);
      this._mk = new PebsMarkieren(this.shadowRoot, { tips: ".tip" });
      PebsAktualisieren.anbinden(this.shadowRoot);
      PebsKlappen.anbinden(this.shadowRoot);
      this._bereich = "90";
      this._alleKaeufe = false;
      this._tips = {};
      this._breite = 0;
      this.shadowRoot.addEventListener("click", (ev) => this._klick(ev));
    }

    static getConfigElement() {
      return document.createElement(EDITOR_TAG);
    }

    static getStubConfig() {
      return { ...STANDARD };
    }

    setConfig(config) {
      if (!config || typeof config !== "object") throw new Error("Ungültige Konfiguration.");
      if (config.kaeufe !== undefined && config.kaeufe !== null && !Array.isArray(config.kaeufe)) {
        throw new Error("'kaeufe' muss eine Liste sein.");
      }
      const alt = this._config;
      this._config = { ...STANDARD, ...config, kaeufe: Array.isArray(config.kaeufe) ? config.kaeufe : [] };
      const neuLaden =
        !alt ||
        alt.bestand !== this._config.bestand ||
        alt.kurs !== this._config.kurs ||
        alt.wechselkurs !== this._config.wechselkurs ||
        alt.belege !== this._config.belege;
      if (neuLaden) this._roh = null;
      this._modell = null;
      if (this._hass && neuLaden) this._laden();
      else this._darstellen();
    }

    set hass(hass) {
      const alt = this._hass;
      this._hass = hass;
      if (!this._config) return;
      this._fmt = this._fmt && this._fmt.loc === this._sprache() ? this._fmt : new Format(this._sprache());
      if (!alt) {
        this._laden();
        return;
      }
      const ids = [this._config.kurs, this._config.bestand, this._config.wechselkurs].filter(Boolean);
      const geaendert = ids.some((id) => alt.states[id] !== hass.states[id]);
      if (geaendert && Date.now() - (this._letzteDarstellung || 0) > 20000) {
        this._modell = null;
        this._darstellen();
      }
    }

    get hass() {
      return this._hass;
    }

    _sprache() {
      const h = this._hass;
      const l = (h && ((h.locale && h.locale.language) || h.language)) || "de";
      return l === "de" ? "de-DE" : l;
    }

    connectedCallback() {
      if (!this._uhr) {
        this._uhr = setInterval(() => this._laden(), 30 * 60 * 1000);
      }
      if (!this._ro && typeof ResizeObserver !== "undefined") {
        this._ro = new ResizeObserver(() => {
          const b = this.clientWidth;
          if (Math.abs(b - this._breite) > 8) {
            this._breite = b;
            clearTimeout(this._roTimer);
            this._roTimer = setTimeout(() => this._zeichnen(), 120);
          }
        });
        this._ro.observe(this);
      }
    }

    disconnectedCallback() {
      clearInterval(this._uhr);
      this._uhr = null;
      if (this._ro) {
        this._ro.disconnect();
        this._ro = null;
      }
    }

    getCardSize() {
      return 24;
    }

    getGridOptions() {
      return { columns: "full", rows: "auto", min_columns: 6 };
    }

    // ---------- Daten

    _laden(manuell = false) {
      if (!this._hass || !this._config) return Promise.resolve();
      if (this._ladeVersprechen) return this._ladeVersprechen;
      this._laedt = true;
      if (!manuell) {
        // Laden im Hintergrund (Start, alle 30 Minuten): der Knopf dreht sich mit
        const k = this.shadowRoot.querySelector('button[data-aktion="aktualisieren"]');
        if (k) k.setAttribute("data-pebs-ak", "laeuft");
      }
      this._ladeVersprechen = this._holen();
      return this._ladeVersprechen;
    }

    async _holen() {
      const c = this._config;
      try {
        const ids = [c.bestand, c.kurs, c.wechselkurs].filter(Boolean);
        const [tage, stunden, belege] = await Promise.all([
          this._hass.callWS({
            type: "recorder/statistics_during_period",
            start_time: new Date(Date.UTC(2009, 0, 1)).toISOString(),
            end_time: new Date(Date.now() + 3600000).toISOString(),
            statistic_ids: ids,
            period: "day",
            types: ["mean", "min", "max", "state"],
          }),
          this._hass.callWS({
            type: "recorder/statistics_during_period",
            start_time: new Date(Date.now() - 31 * TAG_MS).toISOString(),
            end_time: new Date(Date.now() + 3600000).toISOString(),
            statistic_ids: [c.kurs, c.wechselkurs].filter(Boolean),
            period: "hour",
            types: ["mean"],
          }),
          this._belegeLaden(),
        ]);
        this._roh = { tage: tage || {}, stunden: stunden || {}, belege };
        this._fehler = null;
        this._geladenAm = Date.now();
      } catch (e) {
        this._fehler = (e && (e.message || e.code)) || String(e);
        if (!this._roh) this._roh = { tage: {}, stunden: {} };
      } finally {
        this._laedt = false;
        this._ladeVersprechen = null;
      }
      this._modell = null;
      this._darstellen();
    }

    // Kaufbestätigungen und Abbuchungen aus „peBs Versicherungen & Verträge“ (wenn installiert)
    async _belegeLaden() {
      const h = this._hass;
      if (!h || this._config.belege === false) return null;
      const dienste = h.services && h.services.pebs_versicherungen;
      if (!dienste || !dienste.daten) return null;
      try {
        const r = await h.callWS({
          type: "call_service",
          domain: "pebs_versicherungen",
          service: "daten",
          service_data: { teile: ["krypto"] },
          return_response: true,
        });
        const k = r && r.response && r.response.krypto;
        if (!k || typeof k !== "object") return null;
        return {
          posten: Array.isArray(k.posten) ? k.posten : [],
          zahlungen: Array.isArray(k.zahlungen) ? k.zahlungen : [],
        };
      } catch (e) {
        return null; // ohne Belege rechnet die Karte wie bisher
      }
    }

    _rechnen() {
      if (!this._modell && this._hass && this._roh) {
        try {
          this._modell = berechne(this._config, this._hass.states, this._roh, Date.now());
        } catch (e) {
          this._fehler = `Rechenfehler: ${e.message}`;
          this._modell = null;
        }
      }
      return this._modell;
    }

    // ---------- Klicks (Zeitraum, Liste)

    _klick(ev) {
      const ak = ev.target.closest('button[data-aktion="aktualisieren"]');
      if (ak) {
        PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(ak, async () => {
          await this._laden(true);
          return this._fehler ? `Verlauf nicht geladen: ${this._fehler}` : true;
        });
        return;
      }
      const b = ev.target.closest("button[data-bereich]");
      if (b) {
        this._bereich = b.dataset.bereich;
        this.shadowRoot.querySelectorAll("button[data-bereich]").forEach((x) => x.classList.toggle("an", x === b));
        this._zeichnen("kurs");
        return;
      }
      const m = ev.target.closest("button[data-mehr]");
      if (m) {
        this._alleKaeufe = !this._alleKaeufe;
        this._darstellen();
      }
    }

    // ab 1.3.0: Platz für die Schalter von „peBs Menü-Zahlen“ im Einstellungsbereich hinter dem Zahnrad
    pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
    get pebsVersion() { return VERSION; } // steht rechts in der Kopfzeile des grünen und des blauen Bereichs

    // ---------- Darstellen

    _darstellen() {
      if (!this._config) return;
      if (this._mk && this._mk.halten(() => this._darstellen())) return; // erst nach dem Markieren bzw. dem Zettel
      const root = this.shadowRoot;
      const c = this._config;
      if (!this._hass || !this._roh) {
        root.innerHTML = `<style>${STYLE}</style><ha-card><div class="lade">Bitcoin-Daten werden geladen …</div></ha-card>`;
        PebsLeiste.zeichnen(this, {});
        return;
      }
      const m = this._rechnen();
      this._letzteDarstellung = Date.now();
      const f = this._fmt || (this._fmt = new Format(this._sprache()));
      if (!m || !ok(m.preis)) {
        root.innerHTML = `<style>${STYLE}</style><ha-card><div class="fehler">${esc(
          this._fehler || `Kein Kurs – bitte die Entität „${c.kurs}“ prüfen.`
        )}</div></ha-card>`;
        PebsLeiste.zeichnen(this, {});
        return;
      }
      const su = m.summen;
      const vz = (v) => (ok(v) ? (v > 0 ? "plus" : v < 0 ? "minus" : "") : "");
      const chip = (v) => `<span class="chip ${ok(v) ? (v > 0 ? "plus" : v < 0 ? "minus" : "neutral") : "neutral"}">${f.pctVz(v)}</span>`;

      // Kennzahlen
      const kpi = (icon, label, wert, unter, klasse = "") =>
        `<div class="kpi"><div class="l"><ha-icon icon="${icon}"></ha-icon>${esc(label)}</div><div class="w ${klasse}">${wert}</div><div class="s">${unter}</div></div>`;
      const bisPlus = ok(su.schnitt) ? su.schnitt / m.preis - 1 : NaN;
      const satsJetzt = SATS / m.preis;
      const satsSchnitt = ok(su.schnitt) ? SATS / su.schnitt : NaN;
      const sp = m.sparplan;
      const kpis = [
        kpi("mdi:wallet-outline", "Depotwert", f.eur(m.wert), ok(m.wert24) ? `24 h: <span class="${vz(m.wert24)}">${f.eurVz(m.wert24)}</span>` : "&nbsp;"),
        kpi(
          "mdi:scale-balance",
          "Gewinn / Verlust",
          f.eurVz(su.pl),
          `<span class="${vz(su.plPct)}">${f.pctVz(su.plPct)}</span> auf den Einsatz`,
          vz(su.pl)
        ),
        kpi("mdi:cash-multiple", "Eingesetzt", f.eur(su.einsatz), `${su.anzahl} Käufe${su.btcOhneKurs > 0 ? " · einige ohne Kurs" : ""}`),
        su.gebuehren
          ? kpi(
              "mdi:receipt-text-outline",
              "Gebühren bisher",
              f.eur(su.gebuehren.summe),
              `${f.pct(su.gebuehren.anteil, 2)} je Kauf · ${su.gebuehren.kaeufe} Belege`,
              "minus"
            )
          : "",
        kpi("mdi:bitcoin", "Bestand", `${f.btc(m.bestand)} BTC`, `${f.sats(m.bestand * SATS)} sats`),
        kpi(
          "mdi:tag-outline",
          "Ø-Kaufpreis",
          f.eur(su.schnitt, 0),
          ok(su.schnitt) ? `Kurs ${m.preis < su.schnitt ? "liegt" : "liegt"} ${f.pct(Math.abs(m.preis / su.schnitt - 1), 0)} ${m.preis < su.schnitt ? "darunter" : "darüber"}` : "&nbsp;"
        ),
        kpi(
          "mdi:flag-checkered",
          "Bis zur Gewinnzone",
          ok(bisPlus) ? (bisPlus > 0 ? `${f.pctVz(bisPlus, 0)}` : "im Plus") : "–",
          ok(su.schnitt) ? (bisPlus > 0 ? `BTC muss auf ${f.eur(su.schnitt, 0)}` : `Puffer ${f.pct(-bisPlus / (1 + bisPlus), 0)}`) : "&nbsp;",
          ok(bisPlus) ? (bisPlus > 0 ? "minus" : "plus") : ""
        ),
        kpi("mdi:circle-multiple-outline", "Sats für 1 €", f.sats(satsJetzt), ok(satsSchnitt) ? `Ø bisher ${f.sats(satsSchnitt)}` : "&nbsp;"),
        sp
          ? kpi(
              "mdi:calendar-sync",
              "Sparplan",
              `am ${sp.tag}. · ${f.eur(sp.betrag, 0)}`,
              ok(sp.naechster) ? `nächster Kauf ${f.datum(sp.naechster, "tagmonat")}` : `${sp.anzahl} Käufe`
            )
          : kpi("mdi:calendar-sync", "Käufe", `${su.anzahl}`, "kein Sparplan erkannt"),
        kpi("mdi:pulse", "Schwankung 30 T", f.pct(m.vola, 0), "aufs Jahr gerechnet"),
        kpi(
          "mdi:trophy-outline",
          "Hoch in den Daten",
          f.eur(m.hochAlle, 0),
          ok(m.abstandHoch) ? `<span class="${vz(m.abstandHoch)}">${f.pctVz(m.abstandHoch, 0)}</span> · am ${f.datum(m.hochAlleT, "kurz")}` : "&nbsp;"
        ),
        kpi(
          "mdi:arrow-down-bold-circle-outline",
          "Tief in den Daten",
          f.eur(m.tiefAlle, 0),
          ok(m.tiefAlle)
            ? m.tiefAlleT === m.jetzt
              ? "gerade eben – neues Tief"
              : tagSchluessel(m.tiefAlleT) === tagSchluessel(m.jetzt)
                ? `heute · jetzt <span class="${vz(m.preis / m.tiefAlle - 1)}">${f.pctVz(m.preis / m.tiefAlle - 1, 1)}</span>`
                : `<span class="${vz(m.preis / m.tiefAlle - 1)}">${f.pctVz(m.preis / m.tiefAlle - 1, 0)}</span> · am ${f.datum(m.tiefAlleT, "kurz")}`
            : "&nbsp;"
        ),
        kpi(
          "mdi:calendar-start",
          "Dabei seit",
          ok(m.ersterKauf) ? f.datum(m.ersterKauf, "monat") : "–",
          ok(m.ersterKauf) ? `${f.zahl(Math.round((m.jetzt - m.ersterKauf) / TAG_MS), 0, 0)} Tage · ${su.anzahl} Käufe` : "&nbsp;"
        ),
      ].join("");

      // Einschätzung
      const e = m.einschaetzung;
      let einschHtml = `<div class="leer">Für eine Einschätzung braucht es mindestens 30 Tage Kursverlauf.</div>`;
      if (e) {
        const mayerPos = klemme((e.mayer - 0.4) / 2.2, 0, 1); // Skala 0,4 … 2,6
        einschHtml = `
          <div class="einsch">
            <div class="chart" data-chart="tacho" style="display:flex;justify-content:center"></div>
            <div class="urteil ${e.klasse}">${esc(e.stufe)}</div>
            <div class="urteilU">im Vergleich zum Verlauf seit ${f.datum(e.seit, "lang")}</div>
            <div class="zeilen">
              <div class="zeile">
                <span class="n">An wie vielen Tagen war BTC teurer?</span><span class="v">${f.pct(e.perzentil, e.perzentil > 0.99 || e.perzentil < 0.01 ? 1 : 0)}</span>
                <div class="bar"><div class="fuell" style="width:${(e.perzentil * 100).toFixed(1)}%;background:${GRUEN}"></div></div>
              </div>
              <div class="zeile">
                <span class="n">Lage zwischen Tief und Hoch</span><span class="v">${f.pct(e.lage, 0)}</span>
                <div class="bar"><div class="fuell" style="width:100%;background:linear-gradient(90deg,#43a047,#fdd835,#e53935);opacity:.55"></div><div class="strich" style="left:calc(${(e.lage * 100).toFixed(1)}% - 1px)"></div></div>
                <span class="n" style="font-size:.74rem">Tief ${f.eur(e.tief, 0)}</span><span class="n" style="font-size:.74rem;text-align:right">Hoch ${f.eur(e.hoch, 0)}</span>
              </div>
              <div class="zeile">
                <span class="n">Kurs ÷ 200-Tage-Schnitt${e.langeGenug ? "" : " (noch kürzer)"}</span><span class="v">${f.zahl(e.mayer, 2, 2)}</span>
                <div class="bar"><div class="fuell" style="width:100%;background:linear-gradient(90deg,#43a047 0%,#7cb342 22%,#fdd835 45%,#fb8c00 70%,#e53935 100%);opacity:.55"></div><div class="strich" style="left:calc(${(mayerPos * 100).toFixed(1)}% - 1px)"></div></div>
                <span class="n" style="font-size:.74rem">unter 1 = unter dem Schnitt</span><span class="n" style="font-size:.74rem;text-align:right">Schnitt ${f.eur(e.sma200, 0)}</span>
              </div>
              ${
                ok(su.schnitt)
                  ? `<div class="zeile"><span class="n">Dein Ø-Kaufpreis</span><span class="v">${f.eur(su.schnitt, 0)}</span>
                     <span class="n" style="grid-column:1/-1;font-size:.78rem">${
                       m.preis < su.schnitt ? "Ein Kauf zum heutigen Kurs würde deinen Ø-Kaufpreis senken." : "Ein Kauf zum heutigen Kurs würde deinen Ø-Kaufpreis erhöhen."
                     }</span></div>`
                  : ""
              }
            </div>
            <div class="hinweis">Nur Kennzahlen aus dem bisherigen Kursverlauf – keine Anlageberatung.</div>
          </div>`;
      }

      // Käufe
      const kaeufe = m.kaeufe.slice().reverse();
      const sichtbar = this._alleKaeufe ? kaeufe : kaeufe.slice(0, 6);
      const markeFuer = (k) =>
        k.gruppe === "Sparplan"
          ? `<span class="marke">Sparplan</span>`
          : k.gruppe === "Vor Aufzeichnung"
            ? `<span class="marke grau">Startbestand</span>`
            : k.gruppe === "Abgang"
              ? `<span class="marke grau">Abgang</span>`
              : k.gruppe === "Nachgetragen"
                ? `<span class="marke blau">nachgetragen</span>`
                : k.gruppe === "Belohnung"
                  ? `<span class="marke lila">Belohnung</span>`
                  : `<span class="marke blau">Einmalkauf</span>`;
      const QUELLE_TXT = { beleg: "laut Beleg", konto: "laut Konto", betrag: "eingetragen", pauschal: "Pauschale" };
      const kaufZeile = (k) => {
        if (k.art === "abgang") {
          return `<div class="kauf"><div><div class="d">${f.datum(k.t, "lang")} ${markeFuer(k)}</div><div class="m">${f.sats(-k.sats)} sats raus</div></div><div class="r"></div></div>`;
        }
        const geschaetzt = k.kostenQuelle === "konfig" || k.kursQuelle === "konfig";
        const kursTxt = ok(k.kurs) ? `zu ${f.eur(k.kurs, 0)}${geschaetzt && k.kostenQuelle !== "betrag" ? "*" : ""}` : "Kurs unbekannt";
        const teile = [`${f.sats(k.sats)} sats`, kursTxt];
        if (k.beleg && k.beleg.kaeufe > 1) teile.push(`${k.beleg.kaeufe} Käufe`);
        if (ok(k.gebuehr)) teile.push(`Gebühr ${f.eur(k.gebuehr)}`);
        if (QUELLE_TXT[k.kostenQuelle]) teile.push(QUELLE_TXT[k.kostenQuelle]);
        if (k.notiz) teile.push(esc(k.notiz));
        const schaetzung = k.kostenQuelle === "markt" || k.kostenQuelle === "konfig" ? "≈ " : "";
        const rechts =
          k.kostenQuelle === "belohnung"
            ? `<div class="g plus">geschenkt</div><div class="k">heute ${f.eur(k.wertHeute)}</div>`
            : `<div class="g ${vz(k.pl)}">${ok(k.plPct) ? f.pctVz(k.plPct, 0) : "–"}</div>
               <div class="k">${ok(k.kosten) ? `${schaetzung}${f.eur(k.kosten)} → ${f.eur(k.wertHeute)}` : f.eur(k.wertHeute)}</div>`;
        return `<div class="kauf">
            <div>
              <div class="d">${f.datum(k.t, "lang")} ${markeFuer(k)}</div>
              <div class="m">${teile.join(" · ")}</div>
            </div>
            <div class="r">${rechts}</div>
          </div>`;
      };
      // Woher die Kaufbeträge stammen
      const anzahlQuelle = (q) => m.kaeufe.filter((k) => k.art !== "abgang" && k.kostenQuelle === q).length;
      const quellenTeile = [];
      const nBeleg = anzahlQuelle("beleg");
      const nKonto = anzahlQuelle("konto");
      const nBetrag = anzahlQuelle("betrag");
      const nPauschal = anzahlQuelle("pauschal");
      const nSchaetz = anzahlQuelle("markt") + anzahlQuelle("konfig");
      if (nBeleg) quellenTeile.push(`${nBeleg}× aus der Kaufbestätigung (inkl. Gebühr)`);
      if (nKonto) quellenTeile.push(`${nKonto}× laut Abbuchung auf dem Konto`);
      if (nBetrag) quellenTeile.push(`${nBetrag}× selbst eingetragen`);
      if (nPauschal) quellenTeile.push(`${nPauschal}× mit ${f.eur(zahl(c.betrag_pro_kauf))} je Kauf`);
      if (nSchaetz)
        quellenTeile.push(
          `${nSchaetz}× geschätzt (≈ Menge × Tageskurs${zahl(c.gebuehren) > 0 ? ` + ${f.zahl(zahl(c.gebuehren), 0, 2)} % Kosten` : ", ohne Gebühren"})`
        );
      const quellenHinweis = quellenTeile.length
        ? `Kaufbeträge: ${quellenTeile.join(" · ")}.${nSchaetz ? " Genaue Beträge lassen sich im Editor nachtragen." : ""}`
        : "";
      const belegHinweis = m.belege
        ? `Belege und Abbuchungen kommen aus „peBs Versicherungen &amp; Verträge“ (${m.belege.posten} Belege${
            m.belege.zahlungen ? `, ${m.belege.zahlungen} Abbuchungen laut Konto` : ""
          }).${
            m.belege.ohneZunahme
              ? ` ${m.belege.ohneZunahme === 1 ? "Ein Beleg passt" : `${m.belege.ohneZunahme} Belege passen`} zu keiner Zunahme des Bestands – bitte Menge oder Datum prüfen.`
              : ""
          }`
        : "";
      const kaufHtml = `
        <div class="liste">${sichtbar.map(kaufZeile).join("")}</div>
        ${kaeufe.length > 6 ? `<div class="mehr"><button type="button" data-mehr${this._alleKaeufe ? "" : " data-pebs-weiter"}>${this._alleKaeufe ? "Weniger anzeigen" : `Alle ${kaeufe.length} anzeigen`}</button></div>` : ""}
        <div class="summe"><span>${su.anzahl} Käufe · ${f.eur(su.einsatz)} eingesetzt</span><span class="${vz(su.pl)}">${f.eurVz(su.pl)}</span></div>
        ${
          m.kaeufe.some((k) => k.kursQuelle === "konfig" && k.kostenQuelle !== "betrag")
            ? `<div class="hinweis">* Kurs nachgetragen (aus der Konfiguration), weil Home Assistant damals noch keinen Kurs gespeichert hat.</div>`
            : ""
        }
        ${quellenHinweis ? `<div class="hinweis">${quellenHinweis}</div>` : ""}
        ${belegHinweis ? `<div class="hinweis">${belegHinweis}</div>` : ""}`;

      // Herkunft
      const summeHerkunft = m.herkunft.reduce((a, h) => a + h.btc, 0);
      const herkunftHtml = `
        <div class="ringbox">
          <div class="chart" data-chart="ring" style="width:auto"></div>
          <div class="ringleg">${m.herkunft
            .map(
              (h) =>
                `<div><i style="background:${h.farbe}"></i><span>${esc(h.label)}</span><span class="v">${f.pct(summeHerkunft > 0 ? h.btc / summeHerkunft : NaN, 0)}</span></div>`
            )
            .join("")}</div>
        </div>`;

      const tabs = [
        ["7", "7 T"],
        ["30", "30 T"],
        ["90", "90 T"],
        ["365", "1 J"],
        ["alle", "Alles"],
      ]
        .map(([k, l]) => `<button data-bereich="${k}" class="${this._bereich === k ? "an" : ""}">${l}</button>`)
        .join("");

      const box = (icon, titel, info, inhalt, klasse = "", extra = "") =>
        `<section class="box ${klasse || ""}"><div class="kopfzeile"><div><h3><ha-icon icon="${icon}"></ha-icon>${esc(titel)}</h3>${
          info ? `<div class="info">${info}</div>` : ""
        }</div>${extra}</div>${inhalt}</section>`;
      // ab 1.3.0: Erklärungen stehen hinter dem Fragezeichen über der Karte – hier nur sammeln (mit dem Namen des Kastens)
      this._plTeile = [];
      const hilfe = (key, punkte, titel = "So funktioniert's") => { this._hilfe(key, titel, punkte); return ""; };
      // ab 1.4.0: Erklärung eines Kastens hinter dem kleinen Fragezeichen in seiner Überschrift
      const boxHk = (key, punkte, icon, titel, info, inhalt, klasse = "", extra = "") => {
        const hk = this._hilfeK(key, titel, punkte);
        return box(icon, titel, info, hk.text + inhalt, klasse, extra + hk.knopf);
      };

      root.innerHTML = `
        <style>${STYLE}</style>
        <ha-card>
          <div class="kopf">
            <div class="logo">₿</div>
            <div class="titel"><div class="h">${esc(c.titel || "Bitcoin-Depot")}</div></div>
            <div class="kurs"><div class="p">${f.eur(m.preis, 0)}</div><div class="u">${chip(m.aenderung.h24)} 24 h${
              ok(m.preisRoh) && ok(m.fx) && m.fx !== 1 ? ` · ${f.zahl(m.preisRoh, 0, 0)} $` : ""
            }</div></div>
          </div>
          <div class="stand"><span>${esc(pebsStand(this._geladenAm))}${this._fehler ? ` · <span class="minus">Verlauf nicht geladen</span>` : ""}</span><button type="button" class="akt" data-aktion="aktualisieren" data-pebs-ak${this._laedt ? '="laeuft"' : ""}><ha-icon icon="mdi:refresh"></ha-icon><span>Aktualisieren</span></button></div>
          <div class="kpis">${kpis}</div>
${hilfe("kennzahlen", HILFE_KENNZAHLEN, "Kennzahlen – so funktioniert's")}          <div class="raster">
            ${boxHk("einschaetzung", HILFE_EINSCHAETZUNG, "mdi:speedometer", "Kurs eher niedrig oder hoch?", "", einschHtml)}
            ${boxHk("kurs", HILFE_KURS,
              "mdi:chart-areaspline",
              "Kursverlauf",
              `7 T ${chip(m.aenderung.d7)} · 30 T ${chip(m.aenderung.d30)} · 90 T ${chip(m.aenderung.d90)}`,
              `<div class="legende"><span><i style="background:${ORANGE}"></i>Kurs in €</span><span><i class="punkt" style="background:${ORANGE}"></i>deine Käufe</span><span><i class="strich" style="border-color:#5c6bc0"></i>dein Ø-Kaufpreis</span><span><i style="background:#9e9e9e"></i>200-Tage-Schnitt</span></div><div class="chart" data-chart="kurs"></div>`,
              "zwei",
              `<div class="tabs">${tabs}</div>`
            )}
            ${boxHk("depot", HILFE_DEPOT,
              "mdi:finance",
              "Depotwert und Einsatz",
              "Grün: mehr wert als eingesetzt · Rot: weniger",
              `<div class="legende"><span><i style="background:${ORANGE}"></i>Depotwert</span><span><i style="background:#5c6bc0"></i>eingesetzt</span></div><div class="chart" data-chart="depot"></div>`,
              "zwei"
            )}
            ${boxHk("verteilung", HILFE_VERTEILUNG,
              "mdi:chart-histogram",
              "Wo der Kurs heute steht",
              ok(m.ersterKurs) ? `An wie vielen Tagen seit ${f.datum(m.ersterKurs, "monat")} der Kurs in welchem Bereich lag – orange: heute` : "",
              `<div class="chart" data-chart="verteilung"></div>`
            )}
            ${box("mdi:chart-bar", "Gewinn / Verlust je Kauf", "Wie sich jeder einzelne Kauf bis heute entwickelt hat", `<div class="chart" data-chart="kaufpl"></div>`)}
            ${box("mdi:circle-multiple-outline", "Sats je Kauf", "Bei niedrigem Kurs gibt es für das gleiche Geld mehr Sats", `<div class="chart" data-chart="sats"></div>`)}
            ${box("mdi:calendar-month-outline", "Monatsrenditen", "Kursveränderung je Monat", `<div class="chart" data-chart="monate"></div>`)}
            ${box("mdi:arrow-collapse-down", "Abstand zum Hoch", "Wie weit der Kurs unter seinem bisherigen Höchststand lag", `<div class="chart" data-chart="dd"></div>`)}
            ${box("mdi:chart-donut", "Woher dein Bestand kommt", "Anteil am Bestand nach Art des Kaufs", herkunftHtml)}
            ${boxHk("kaeufe", HILFE_KAEUFE, "mdi:format-list-bulleted", "Deine Käufe", "Neueste zuerst – erkannt aus dem Verlauf deines Bestands", kaufHtml)}
          </div>
          <div class="fuss">${this._fehler ? `Verlauf: ${esc(this._fehler)}<br>` : ""}peBs Bitcoin-Depot ${VERSION} · Kurs ${esc(c.kurs)}${
            c.wechselkurs ? ` ÷ ${esc(c.wechselkurs)}` : ""
          } · Bestand ${esc(c.bestand)} · Verläufe aus der Statistik von Home Assistant</div>
        </ha-card>`;
      const kartenHilfe = this._plTeile.join("");
      this._plTeile = null;
      PebsLeiste.zeichnen(this, {
        hilfe: () => [["Zu dieser Karte", kartenHilfe], ["Allgemein", this._hilfe("allgemein", "Wichtig zu wissen", HILFE_ALLGEMEIN)]],
        neu: () => this._darstellen(),
      });
      requestAnimationFrame(() => this._zeichnen());
    }

    /* Zugeklappte Erklärung; ob offen oder zu, bleibt beim Neuzeichnen erhalten. Leere Punkte (false, "") fallen weg. */
    /* Kleines Fragezeichen am Abschnitt (ab 1.4.0, Wunsch des Nutzers vom 31.12.2026, gleich in allen peBs-Karten mit
       Abschnitts-Erklärungen): Die Erklärung eines einzelnen Abschnitts steht nicht oben hinter dem großen Fragezeichen,
       sondern hinter einem kleinen grünen Fragezeichen rechts in der Überschrift des Abschnitts. Liefert { knopf, text }:
       knopf gehört in die Überschrift, text direkt darunter. Tippen öffnet und schließt ohne Neuzeichnen; was offen ist,
       bleibt beim Neuzeichnen offen (_hkOffen). */
    _hilfeK(key, titel, punkte, nachsatz = "") {
      const liste = (punkte || []).filter(Boolean);
      if (!liste.length && !nachsatz) return { knopf: "", text: "" };
      if (!this._hkOffen) {
        this._hkOffen = new Set();
        (this.shadowRoot || this).addEventListener("click", (ev) => {
          const b = ev.target && ev.target.closest ? ev.target.closest("[data-hk]") : null;
          if (!b) return;
          ev.preventDefault();
          ev.stopPropagation();
          const k = b.dataset.hk, auf = !this._hkOffen.has(k), wurzel = this.shadowRoot || this;
          if (auf) this._hkOffen.add(k); else this._hkOffen.delete(k);
          wurzel.querySelectorAll(".hk-knopf").forEach((x) => {
            if (x.dataset.hk !== k) return;
            x.classList.toggle("an", auf);
            x.setAttribute("aria-expanded", String(auf));
            const i = x.querySelector("ha-icon");
            if (i) i.setAttribute("icon", auf ? "mdi:help-circle" : "mdi:help-circle-outline");
          });
          wurzel.querySelectorAll(".hk-text").forEach((x) => { if (x.dataset.hkText === k) x.hidden = !auf; });
        }, true);
      }
      const auf = this._hkOffen.has(String(key));
      const k = String(key).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const knopf = `<button type="button" class="hk-knopf${auf ? " an" : ""}" data-hk="${k}" aria-expanded="${auf}" aria-label="Erklärung: ${titel}" title="Erklärung: ${titel}"><ha-icon icon="${auf ? "mdi:help-circle" : "mdi:help-circle-outline"}"></ha-icon></button>`;
      const text = `<div class="hk-text" data-hk-text="${k}"${auf ? "" : " hidden"}><div class="hk-inhalt"><ul>${liste.map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div><button type="button" class="hk-zu" data-hk="${k}"><ha-icon icon="mdi:chevron-up"></ha-icon>Zuklappen</button></div>`;
      return { knopf, text };
    }

    _hilfe(key, titel, punkte, nachsatz = "") {
      if (!this._hilfeOffen) {
        this._hilfeOffen = new Set();
        const wurzel = this.shadowRoot || this;
        // Der Klick merkt den neuen Zustand sofort (falls gleich neu gezeichnet wird), „toggle“ gleicht danach ab.
        wurzel.addEventListener("click", (ev) => {
          const d = ev.target.closest ? ev.target.closest("summary")?.parentElement : null;
          if (d?.dataset?.hilfe) { if (d.open) this._hilfeOffen.delete(d.dataset.hilfe); else this._hilfeOffen.add(d.dataset.hilfe); }
        }, true);
        wurzel.addEventListener("toggle", (ev) => {
          const d = ev.target;
          if (d?.dataset?.hilfe) { if (d.open) this._hilfeOffen.add(d.dataset.hilfe); else this._hilfeOffen.delete(d.dataset.hilfe); }
        }, true);
      }
      const html = `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary>${this._icon("mdi:help-circle-outline", "?")}<span>${titel}</span><span class="pebs-hilfe-pfeil">${this._icon("mdi:chevron-down", "▾")}</span></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
      if (this._plTeile && key !== "allgemein") { this._plTeile.push(html); return ""; } // ab 1.3.0: hinter das Fragezeichen
      return html;
    }

    _icon(name, ersatz) {
      return customElements.get("ha-icon") ? `<ha-icon icon="${esc(name)}"></ha-icon>` : `<span class="ersatz">${ersatz}</span>`;
    }

    // ---------- Diagramme zeichnen (nach dem Layout, in passender Breite)

    _zeichnen(nur) {
      const m = this._modell;
      if (!m) return;
      if (this._mk && this._mk.halten(() => this._zeichnen())) return; // erst nach dem Markieren bzw. dem Zettel
      const f = this._fmt;
      const root = this.shadowRoot;
      const breiteVon = (el) => Math.floor(el.clientWidth || el.getBoundingClientRect().width || 300);
      const eurAchse = (v) => (Math.abs(v) >= 10000 ? `${f.zahl(v / 1000, 0, 0)} T€` : f.eur(v, 0));
      const datumAchse = (t, spanne) => (spanne > 120 * TAG_MS ? f.datum(t, "monat") : spanne > 3 * TAG_MS ? f.datum(t, "tagmonat") : f.datum(t, "zeit"));
      const setze = (name, ergebnis) => {
        const el = root.querySelector(`.chart[data-chart="${name}"]`);
        if (!el) return;
        el.innerHTML = `${ergebnis.svg}<div class="tip"></div>`;
        this._tips[name] = ergebnis.tip;
        this._tipAnbinden(el, name);
      };
      const alle = (name) => !nur || nur === name;

      // Tacho
      if (alle("tacho") && m.einschaetzung) {
        const el = root.querySelector(`.chart[data-chart="tacho"]`);
        if (el) el.innerHTML = tacho(1 - m.einschaetzung.score, Math.min(280, breiteVon(el.parentElement)));
      }

      // Kursverlauf
      if (alle("kurs")) {
        const el = root.querySelector(`.chart[data-chart="kurs"]`);
        if (el) {
          const b = this._bereich;
          const tage = b === "alle" ? Infinity : Number(b);
          const ab = m.jetzt - tage * TAG_MS;
          const quelle = tage <= 30 ? m.reihen.stunden : m.reihen.kurs;
          const kursPunkte = quelle.filter((p) => p[0] >= ab);
          const sma = tage >= 90 ? m.reihen.sma200.filter((p) => p[0] >= ab) : [];
          const marker = m.kaeufe
            .filter((k) => k.art !== "abgang" && ok(k.kurs) && k.t >= ab)
            .map((k) => ({ t: k.t, v: k.kurs, titel: `${f.datum(k.t, "lang")}: ${f.sats(k.sats)} sats zu ${f.eur(k.kurs, 0)}` }));
          const serien = [{ punkte: kursPunkte, farbe: ORANGE, flaeche: true, dicke: 2.2, name: "Kurs", fmt: (v) => f.eur(v, 0) }];
          if (sma.length > 1) serien.push({ punkte: sma, farbe: "#9e9e9e", dicke: 1.4, name: "200-T-Schnitt", fmt: (v) => f.eur(v, 0) });
          const erg = linienDiagramm({
            breite: breiteVon(el),
            hoehe: breiteVon(el) > 600 ? 300 : 230,
            serien,
            marker,
            hlinien: ok(m.summen.schnitt) ? [{ v: m.summen.schnitt, farbe: "#5c6bc0", text: `Ø ${f.eur(m.summen.schnitt, 0)}` }] : [],
            yFmt: eurAchse,
            xFmt: datumAchse,
            tipKopf: (t) => (tage <= 30 ? `${f.datum(t, "tagmonat")} ${f.datum(t, "zeit")}` : f.datum(t, "lang")),
          });
          setze("kurs", erg);
        }
      }

      // Depotwert und Einsatz
      if (alle("depot")) {
        const el = root.querySelector(`.chart[data-chart="depot"]`);
        if (el) {
          const erg = linienDiagramm({
            breite: breiteVon(el),
            hoehe: 210,
            serien: [
              { punkte: m.reihen.depot, farbe: ORANGE, dicke: 2.2, name: "Depotwert", fmt: (v) => f.eur(v, 0) },
              { punkte: m.reihen.einsatz, farbe: "#5c6bc0", dicke: 1.8, name: "eingesetzt", fmt: (v) => f.eur(v, 0) },
            ],
            plFuellung: { wert: 0, basis: 1 },
            yMin: 0,
            yFmt: (v) => f.eur(v, 0),
            xFmt: datumAchse,
            tipKopf: (t) => f.datum(t, "lang"),
            tipZeilen: (werte) => {
              const [w, e] = werte;
              return ok(w) && ok(e) ? [[`Differenz`, f.eurVz(w - e, 0), w - e >= 0 ? GRUEN : ROT]] : [];
            },
          });
          setze("depot", erg);
        }
      }

      const kaufListe = m.kaeufe.filter((k) => k.art !== "abgang");
      const monatsLabel = (t) => {
        const kurz = f.datum(t, "monatkurz");
        return kurz.replace(".", "");
      };

      // Verteilung der Tageskurse – wo steht der Kurs heute?
      if (alle("verteilung")) {
        const el = root.querySelector(`.chart[data-chart="verteilung"]`);
        if (el) {
          const werte = m.reihen.kurs.filter((p) => p[0] < m.jetzt - 3600000).map((p) => p[1]);
          if (werte.length >= 10) {
            const breite = breiteVon(el);
            const ziel = klemme(Math.floor((breite - 50) / 34), 5, 14);
            const sk = schritte(Math.min(...werte, m.preis), Math.max(...werte, m.preis), ziel);
            const step = sk.ticks.length > 1 ? sk.ticks[1] - sk.ticks[0] : 1;
            const balken = [];
            for (let a = sk.lo; a < sk.hi - step / 2; a += step) {
              const b = a + step;
              const letzter = b >= sk.hi - step / 2;
              const drin = (v) => v >= a && (v < b || (letzter && v <= b));
              const anzahl = werte.filter(drin).length;
              const heute = drin(m.preis);
              balken.push({
                label: step >= 1000 ? `${f.zahl(a / 1000, 0, 1)} T€` : f.zahl(a, 0, 0),
                v: anzahl,
                farbe: heute ? ORANGE : "#7986cb",
                text: heute ? "heute" : "",
                tip: `${f.eur(a, 0)} bis ${f.eur(b, 0)}: ${anzahl} Tage${heute ? " – hier steht der Kurs heute" : ""}`,
              });
            }
            setze("verteilung", balkenDiagramm({ breite, hoehe: 190, balken, yFmt: (v) => f.zahl(v, 0, 0) }));
          } else {
            el.innerHTML = `<div class="leer">Noch zu wenig Kursverlauf</div>`;
          }
        }
      }

      // Gewinn/Verlust je Kauf
      if (alle("kaufpl")) {
        const el = root.querySelector(`.chart[data-chart="kaufpl"]`);
        if (el) {
          const erg = balkenDiagramm({
            breite: breiteVon(el),
            hoehe: 190,
            balken: kaufListe.filter((k) => !k.belohnung).map((k) => ({
              label: monatsLabel(k.t),
              v: ok(k.plPct) ? k.plPct * 100 : NaN,
              farbe: ok(k.plPct) && k.plPct >= 0 ? GRUEN : ROT,
              tip: `${f.datum(k.t, "lang")}: ${f.pctVz(k.plPct, 1)} (${f.eurVz(k.pl)})`,
            })),
            yFmt: (v) => `${f.zahl(v, 0, 0)} %`,
          });
          setze("kaufpl", erg);
        }
      }

      // Sats je Kauf
      if (alle("sats")) {
        const el = root.querySelector(`.chart[data-chart="sats"]`);
        if (el) {
          const erg = balkenDiagramm({
            breite: breiteVon(el),
            hoehe: 190,
            balken: kaufListe.map((k) => ({
              label: monatsLabel(k.t),
              v: k.sats,
              farbe: k.sparplan ? ORANGE : k.belohnung ? BELOHNUNG : k.art === "start" ? "#9e9e9e" : "#5c6bc0",
              tip: `${f.datum(k.t, "lang")}: ${f.sats(k.sats)} sats${ok(k.kurs) ? ` zu ${f.eur(k.kurs, 0)}` : ""}${ok(k.kosten) ? ` für ${f.eur(k.kosten)}` : ""}`,
            })),
            yFmt: (v) => (v >= 1e6 ? `${f.zahl(v / 1e6, 1, 1)} Mio.` : v >= 1000 ? `${f.zahl(v / 1000, 0, 0)} Tsd.` : f.zahl(v, 0, 0)),
          });
          setze("sats", erg);
        }
      }

      // Monatsrenditen
      if (alle("monate")) {
        const el = root.querySelector(`.chart[data-chart="monate"]`);
        if (el) {
          const erg = balkenDiagramm({
            breite: breiteVon(el),
            hoehe: 190,
            balken: m.monate.map((mo) => ({
              label: monatsLabel(mo.t),
              v: mo.rendite * 100,
              farbe: mo.rendite >= 0 ? GRUEN : ROT,
              tip: `${f.datum(mo.t, "monat")}: ${f.pctVz(mo.rendite, 1)}${mo.laufend ? " (laufend)" : mo.teilweise ? " (ab Aufzeichnung)" : ""}`,
            })),
            yFmt: (v) => `${f.zahl(v, 0, 0)} %`,
          });
          setze("monate", erg);
        }
      }

      // Abstand zum Hoch
      if (alle("dd")) {
        const el = root.querySelector(`.chart[data-chart="dd"]`);
        if (el) {
          const erg = linienDiagramm({
            breite: breiteVon(el),
            hoehe: 190,
            serien: [
              {
                punkte: m.reihen.dd.map((p) => [p[0], p[1] * 100]),
                farbe: ROT,
                flaeche: true,
                flaecheBis: 0,
                flaecheDeckkraft: 0.16,
                dicke: 1.8,
                name: "Abstand",
                fmt: (v) => `${f.zahl(v, 1, 1)} %`,
              },
            ],
            yMax: 0,
            yFmt: (v) => `${f.zahl(v, 0, 0)} %`,
            xFmt: datumAchse,
            tipKopf: (t) => f.datum(t, "lang"),
          });
          setze("dd", erg);
        }
      }

      // Herkunft (Ring)
      if (alle("ring")) {
        const el = root.querySelector(`.chart[data-chart="ring"]`);
        if (el) {
          const sats = m.bestand * SATS;
          el.innerHTML = ringDiagramm(
            m.herkunft.map((h) => ({ label: h.label, v: h.btc, farbe: h.farbe })),
            150,
            sats >= 1e6 ? `${f.zahl(sats / 1e6, 2, 2)} Mio.` : f.sats(sats),
            "sats"
          );
        }
      }
    }

    // ---------- Tooltip: Finger oder Maus über dem Diagramm

    _tipAnbinden(el, name) {
      const svg = el.querySelector("svg");
      const tipEl = el.querySelector(".tip");
      if (!svg || !tipEl) return;
      const aus = () => {
        tipEl.style.display = "none";
        svg.querySelectorAll(".tipLinie,.tipPunkt").forEach((x) => (x.style.display = "none"));
        svg.querySelectorAll(".balken").forEach((x) => x.classList.remove("aus"));
      };
      const zeigen = (ev) => {
        const t = this._tips[name];
        if (!t) return;
        const box = svg.getBoundingClientRect();
        const x = (ev.clientX - box.left) * (t.B / box.width);
        if (t.art === "linie") this._tipLinie(svg, tipEl, t, x, box);
        else this._tipBalken(svg, tipEl, t, x, box);
      };
      svg.addEventListener("pointermove", zeigen);
      svg.addEventListener("pointerdown", zeigen);
      svg.addEventListener("pointerleave", aus);
      svg.addEventListener("pointercancel", aus);
    }

    _tipLinie(svg, tipEl, t, x, box) {
      const f = this._fmt;
      const xKlemm = klemme(x, t.L, t.B - t.R);
      const zeit = t.tmin + ((xKlemm - t.L) / (t.B - t.L - t.R)) * (t.tmax - t.tmin);
      const werte = [];
      let zeitPunkt = zeit;
      t.serien.forEach((se, i) => {
        const p = se.punkte;
        if (!p.length) {
          werte[i] = NaN;
          return;
        }
        let lo = 0;
        let hi = p.length - 1;
        while (lo < hi) {
          const mm = (lo + hi) >> 1;
          if (p[mm][0] < zeit) lo = mm + 1;
          else hi = mm;
        }
        if (lo > 0 && Math.abs(p[lo - 1][0] - zeit) < Math.abs(p[lo][0] - zeit)) lo -= 1;
        werte[i] = p[lo][1];
        if (i === 0) zeitPunkt = p[lo][0];
        const kreis = svg.querySelector(`.tipPunkt[data-i="${i}"]`);
        if (kreis && ok(p[lo][1])) {
          kreis.setAttribute("cx", t.X(p[lo][0]).toFixed(1));
          kreis.setAttribute("cy", t.Y(p[lo][1]).toFixed(1));
          kreis.style.display = "";
        }
      });
      const linie = svg.querySelector(".tipLinie");
      if (linie) {
        const lx = t.X(zeitPunkt).toFixed(1);
        linie.setAttribute("x1", lx);
        linie.setAttribute("x2", lx);
        linie.style.display = "";
      }
      let html = `<b>${esc(t.kopf ? t.kopf(zeitPunkt) : f.datum(zeitPunkt, "lang"))}</b>`;
      t.serien.forEach((se, i) => {
        if (se.tip === false || !ok(werte[i])) return;
        html += `<div class="z"><span class="f" style="background:${se.farbe}"></span>${esc(se.name || "")}: <b style="display:inline">${esc(
          se.fmt ? se.fmt(werte[i]) : String(werte[i])
        )}</b></div>`;
      });
      if (t.zeilen) {
        for (const [n, v, farbe] of t.zeilen(werte)) {
          html += `<div class="z"><span class="f" style="background:${farbe || "transparent"}"></span>${esc(n)}: <b style="display:inline">${esc(v)}</b></div>`;
        }
      }
      tipEl.innerHTML = html;
      tipEl.style.display = "block";
      const flaeche = svg.querySelector(".tipFlaeche");
      if (flaeche) flaeche.setAttribute("data-tip", html); // ein Tipp öffnet die Werte im Zettel zum Kopieren
      const pxX = (t.X(zeitPunkt) / t.B) * box.width;
      const bt = tipEl.offsetWidth;
      tipEl.style.left = `${klemme(pxX > box.width / 2 ? pxX - bt - 12 : pxX + 12, 0, Math.max(0, box.width - bt))}px`;
    }

    _tipBalken(svg, tipEl, t, x, box) {
      const i = Math.floor((x - t.L) / t.slot);
      if (i < 0 || i >= t.balken.length) {
        tipEl.style.display = "none";
        return;
      }
      svg.querySelectorAll(".balken").forEach((b) => b.classList.toggle("aus", Number(b.dataset.i) !== i));
      tipEl.innerHTML = esc(t.balken[i].tip || "");
      tipEl.style.display = "block";
      const pxX = ((t.L + t.slot * (i + 0.5)) / t.B) * box.width;
      const bt = tipEl.offsetWidth;
      tipEl.style.left = `${klemme(pxX - bt / 2, 0, Math.max(0, box.width - bt))}px`;
    }
  }

  // ------------------------------------------------------------------ Editor

  let formVersprechen = null;
  function haFormLaden() {
    if (!formVersprechen) {
      formVersprechen = (async () => {
        try {
          if (window.loadCardHelpers) {
            const helpers = await window.loadCardHelpers();
            const c = await helpers.createCardElement({ type: "entities", entities: [] });
            if (c && c.constructor && c.constructor.getConfigElement) await c.constructor.getConfigElement();
          }
        } catch (e) {
          /* egal – ha-form kommt dann mit dem Editor */
        }
      })();
    }
    return formVersprechen.then(() => customElements.whenDefined("ha-form"));
  }

  const SCHEMA = [
    { name: "titel", selector: { text: {} } },
    { name: "bestand", selector: { entity: { domain: "sensor" } } },
    { name: "kurs", selector: { entity: { domain: "sensor" } } },
    { name: "wechselkurs", selector: { entity: { domain: "sensor" } } },
    {
      name: "",
      type: "grid",
      schema: [
        { name: "gebuehren", selector: { number: { min: 0, max: 20, step: 0.01, mode: "box", unit_of_measurement: "%" } } },
        { name: "betrag_pro_kauf", selector: { number: { min: 0, step: 0.01, mode: "box", unit_of_measurement: "€" } } },
      ],
    },
    { name: "belege", selector: { boolean: {} } },
  ];
  const KAUF_SCHEMA = [
    {
      name: "",
      type: "grid",
      schema: [
        { name: "datum", selector: { date: {} } },
        { name: "btc", selector: { number: { min: 0, step: 0.00000001, mode: "box" } } },
      ],
    },
    {
      name: "",
      type: "grid",
      schema: [
        { name: "betrag_eur", selector: { number: { min: 0, step: 0.01, mode: "box", unit_of_measurement: "€" } } },
        { name: "kurs_eur", selector: { number: { min: 0, step: 1, mode: "box", unit_of_measurement: "€" } } },
      ],
    },
    { name: "notiz", selector: { text: {} } },
  ];
  const LABEL = {
    titel: "Überschrift",
    bestand: "BTC-Bestand (Sensor)",
    kurs: "Preis für 1 BTC (Sensor)",
    wechselkurs: "Wechselkurs: Kurs-Währung je 1 € (leer, wenn der Kurs schon in € ist)",
    gebuehren: "Kaufkosten (Schätzung)",
    betrag_pro_kauf: "Betrag je erkanntem Kauf",
    belege: "Echte Beträge aus Kaufbestätigungen und Konto nutzen",
    datum: "Datum",
    btc: "Menge in BTC (nur für Käufe, die HA nicht kennt)",
    betrag_eur: "Bezahlt (inkl. Gebühren)",
    kurs_eur: "Kurs damals (€ je BTC)",
    notiz: "Notiz",
  };
  const HILFE = {
    gebuehren: "Wird auf den Marktwert jedes Kaufs aufgeschlagen, wenn kein Betrag eingetragen ist.",
    betrag_pro_kauf: "Für Sparpläne mit festem Betrag, z. B. 100 € – gilt für alle automatisch erkannten Käufe.",
    belege:
      "Aus „peBs Versicherungen & Verträge“: Betrag und Gebühr aus den Kaufbestätigungen (Mails), sonst die Abbuchung laut Konto. Eingetragene Beträge haben Vorrang.",
  };

  const EDITOR_STYLE = `
    :host { display: block; }
    .h { font-weight: 600; margin: 18px 0 4px; }
    .t { color: var(--secondary-text-color); font-size: .88rem; margin-bottom: 10px; }
    .zeile { border: 1px solid var(--divider-color); border-radius: 12px; padding: 8px 12px 12px; margin-bottom: 12px; }
    .zk { display: flex; justify-content: space-between; align-items: center; font-size: .9rem; color: var(--secondary-text-color); margin-bottom: 4px; }
    button { cursor: pointer; font: inherit; color: var(--primary-text-color); background: transparent; border: 1px solid var(--divider-color); border-radius: 8px; padding: 6px 12px; }
    button.weg { border: 0; padding: 4px; --mdc-icon-size: 20px; }
  `;

  class BitcoinDepotEditor extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._cfg = {};
    }

    set hass(h) {
      this._hass = h;
      this.shadowRoot.querySelectorAll("ha-form").forEach((f) => {
        f.hass = h;
      });
    }

    setConfig(cfg) {
      this._cfg = { ...(cfg || {}) };
      if (this._gebaut) this._fuellen();
    }

    connectedCallback() {
      if (this._gestartet) return;
      this._gestartet = true;
      haFormLaden().then(() => this._bauen());
    }

    _bauen() {
      const r = this.shadowRoot;
      r.innerHTML = `<style>${EDITOR_STYLE}</style><div class="haupt"></div>
        <div class="h">Käufe korrigieren oder ergänzen</div>
        <div class="t">Käufe werden automatisch aus dem Verlauf des Bestands erkannt. Hier lassen sich für ein Datum der tatsächlich bezahlte Betrag oder der damalige Kurs eintragen – oder Käufe ergänzen, die Home Assistant nicht kennt (dann mit Menge in BTC).</div>
        <div class="liste"></div>
        <button class="neu" type="button">Eintrag hinzufügen</button>`;
      const f = document.createElement("ha-form");
      f.schema = SCHEMA;
      f.computeLabel = (s) => LABEL[s.name] || s.name;
      f.computeHelper = (s) => HILFE[s.name];
      f.hass = this._hass;
      f.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const v = ev.detail.value || {};
        const neu = { ...this._cfg };
        for (const k of ["titel", "bestand", "kurs"]) {
          if (v[k]) neu[k] = v[k];
          else delete neu[k];
        }
        // leerer Wechselkurs = der Kurs ist schon in € (bewusst gespeichert, sonst gilt der Standard)
        neu.wechselkurs = v.wechselkurs ? v.wechselkurs : "";
        for (const k of ["gebuehren", "betrag_pro_kauf"]) {
          if (v[k] !== undefined && v[k] !== null && v[k] !== "") neu[k] = Number(v[k]);
          else delete neu[k];
        }
        this._senden(neu);
      });
      r.querySelector(".haupt").appendChild(f);
      this._form = f;
      r.querySelector(".neu").addEventListener("click", () => {
        const liste = Array.isArray(this._cfg.kaeufe) ? [...this._cfg.kaeufe] : [];
        liste.push({ datum: new Date().toISOString().slice(0, 10) });
        this._senden({ ...this._cfg, kaeufe: liste });
        this._listeBauen();
      });
      this._gebaut = true;
      this._fuellen();
    }

    _fuellen() {
      if (!this._form) return;
      const c = this._cfg;
      this._form.data = {
        titel: c.titel ?? STANDARD.titel,
        bestand: c.bestand ?? STANDARD.bestand,
        kurs: c.kurs ?? STANDARD.kurs,
        wechselkurs: c.wechselkurs ?? STANDARD.wechselkurs,
        gebuehren: c.gebuehren,
        betrag_pro_kauf: c.betrag_pro_kauf,
      };
      const anzahl = Array.isArray(c.kaeufe) ? c.kaeufe.length : 0;
      if (this.shadowRoot.querySelectorAll(".zeile").length !== anzahl) this._listeBauen();
    }

    _listeBauen() {
      const box = this.shadowRoot.querySelector(".liste");
      if (!box) return;
      box.innerHTML = "";
      const liste = Array.isArray(this._cfg.kaeufe) ? this._cfg.kaeufe : [];
      liste.forEach((k, i) => {
        const z = document.createElement("div");
        z.className = "zeile";
        z.innerHTML = `<div class="zk"><span>Eintrag ${i + 1}</span><button class="weg" type="button" title="Entfernen"><ha-icon icon="mdi:delete"></ha-icon></button></div>`;
        const f = document.createElement("ha-form");
        f.schema = KAUF_SCHEMA;
        f.computeLabel = (s) => LABEL[s.name] || s.name;
        f.hass = this._hass;
        f.data = { ...k };
        f.addEventListener("value-changed", (ev) => {
          ev.stopPropagation();
          const v = ev.detail.value || {};
          const sauber = {};
          for (const key of ["datum", "btc", "betrag_eur", "kurs_eur", "notiz"]) {
            if (v[key] !== undefined && v[key] !== null && v[key] !== "") sauber[key] = v[key];
          }
          const neu = [...(this._cfg.kaeufe || [])];
          neu[i] = sauber;
          this._senden({ ...this._cfg, kaeufe: neu });
        });
        z.querySelector(".weg").addEventListener("click", () => {
          const neu = [...(this._cfg.kaeufe || [])];
          neu.splice(i, 1);
          this._senden({ ...this._cfg, kaeufe: neu });
          this._listeBauen();
        });
        z.appendChild(f);
        box.appendChild(z);
      });
    }

    _senden(cfg) {
      const ordnung = ["type", "titel", "bestand", "kurs", "wechselkurs", "gebuehren", "betrag_pro_kauf", "kaeufe"];
      const sortiert = {};
      for (const k of ordnung) if (cfg[k] !== undefined) sortiert[k] = cfg[k];
      for (const k of Object.keys(cfg)) if (!(k in sortiert)) sortiert[k] = cfg[k];
      if (Array.isArray(sortiert.kaeufe) && !sortiert.kaeufe.length) delete sortiert.kaeufe;
      this._cfg = sortiert;
      this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: sortiert }, bubbles: true, composed: true }));
    }
  }

  // ------------------------------------------------------------------ Anmelden

  customElements.define(TAG, BitcoinDepot);
  if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, BitcoinDepotEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: TAG,
    name: "peBs Bitcoin-Depot",
    description: "Bitcoin-Bestand mit Wert, Gewinn/Verlust, allen Käufen, Einschätzung „Kurs eher niedrig oder hoch“ und vielen Diagrammen.",
    preview: false,
  });
  // für Tests
  window.__pebsBitcoinDepot = { berechne, VERSION };
  console.info(`%c PEBS-BITCOIN-DEPOT %c ${VERSION} `, "color:#fff;background:#f7931a;font-weight:600", "color:#f7931a");
})();
