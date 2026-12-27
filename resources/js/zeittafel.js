// Zeittafel der Bildwerkstatt, nach dem Vorbild einer von Hand auf Millimeterpapier gezeichneten Ahnentafel: Die Zeit läuft von
// oben nach unten, jede Person ist ein Balken von der Geburt bis zum Tod, Hochzeiten sind waagrechte Linien, an denen die Kinder
// hängen. Direkte Vorfahren sind breit und farbig, ihre Geschwister schmal. Maße in Einheiten: 1 = Breite eines breiten Balkens.
import { t } from 'lb/text.js';
import { LB, JETZT, zeitFuerAnsicht, passtZeitgeschehen } from 'lb/daten.js';

const BREIT = 1, SCHMAL = 0.5, LUFT = 0.17;
const JAHR_MIN = 0.11;           // so viel Höhe braucht ein Jahr mindestens, damit Name und Beruf in ein Leben passen
const KOPF = 1.9, FUSS = 0.7, RAND = 1.5;   // Platz für Überschrift und Jahreszahlen, wächst mit der Zahl der Personen
const GROSS_AB = 70, GROSS_BIS = 3;
const BLATT = 0.02;              // Rand des Blattes als Anteil der Höhe
const HAND = 'LB Zeichner';

// --- Schrift ---------------------------------------------------------------------------------------------------------
let handFertig = false, handLaden = null;
/** Die Handschrift einmal laden; bis dahin (oder wenn sie fehlt) gilt die Grundschrift */
function handschrift() {
  if (handFertig || !LB.handschrift || typeof FontFace === 'undefined') return null;
  return handLaden ??= new FontFace(HAND, `url("${LB.handschrift}")`).load()
    .then(s => { document.fonts.add(s); }, () => { /* dann eben ohne */ }).then(() => { handFertig = true; });
}

const messer = document.createElement('canvas').getContext('2d');
const mass = (text, groesse, schrift) => { messer.font = `100px ${schrift}`; return messer.measureText(text).width / 100 * groesse; };

/** Feste Zufallszahl (0 bis 1) zu einem Text: Vorschau und fertiges Bild sehen gleich aus */
function streuung(text) {
  let h = 2166136261;
  for (const c of text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// --- Personen --------------------------------------------------------------------------------------------------------
/** Hauptperson, ihre Vorfahren und (auf Wunsch) die Geschwister von allen, deren Eltern im Bild sind */
export function zeittafelAuswahl(root, { vorfahren = 0, geschwister = false, aus = [], mehr = [] } = {}) {
  const abgewaehlt = new Set(aus), weiter = new Set(mehr), nach = new Map(), eintraege = [];
  const neu = (p, werte) => {
    const e = { p, sosa: 0, geburt: p.geburt ?? p.jahrE ?? 0, aus: p !== root && abgewaehlt.has(p.id), eltern: [null, null], ...werte };
    e.weg = e.aus || !!werte.von?.weg;
    nach.set(p, e);
    eintraege.push(e);
    return e;
  };
  let stufe = [neu(root, { ebene: 0, seite: 'm', von: null, art: 'start', sosa: 1 })];
  while (stufe.length) {
    const naechste = [];
    for (const x of stufe) {
      if (x.ebene >= vorfahren && !weiter.has(x.p.id)) continue;
      [x.p.vaterP, x.p.mutterP].forEach((p, i) => {
        if (!p) return;
        if (nach.has(p)) { x.eltern[i] = nach.get(p); return; }   // Ahnenschwund: ein Balken, aber beide Linien
        x.eltern[i] = neu(p, { ebene: x.ebene + 1, seite: x.ebene ? x.seite : i ? 'r' : 'l', von: x, art: 'eltern', sosa: x.sosa * 2 + i });
        naechste.push(x.eltern[i]);
      });
    }
    stufe = naechste;
  }
  if (geschwister) for (const e of [...eintraege]) {
    const eltern = e.eltern.filter(Boolean);
    for (const p of new Set(eltern.flatMap(x => x.p.kinderP ?? []))) {
      if (nach.has(p)) continue;
      const g = neu(p, { ebene: e.ebene, seite: e.seite, von: eltern[0], art: 'geschwister', bei: e });
      g.weg = g.aus || eltern.every(x => x.weg);
      // 1: halb über den Vater, 2: halb über die Mutter
      g.halb = p.vaterP === e.p.vaterP && p.mutterP === e.p.mutterP ? 0 : e.eltern[0] && p.vaterP === e.p.vaterP ? 1 : 2;
    }
  }
  return eintraege;
}

/** Lebensspanne: fehlt ein Datum, bleibt der Balken an dieser Seite offen */
function leben(p) {
  const von = p.geburt ?? p.jahrE, verstorben = (p.ereignisse ?? []).some(e => e.art === 'DEAT' || e.art === 'BURI');
  if (p.tod != null) return { von, bis: Math.max(p.tod, von + 0.4), geburt: p.geburt, tod: p.tod };
  if (von > JETZT - 100 && !verstorben) return { von, bis: JETZT, geburt: p.geburt, tod: null };
  return { von, bis: Math.min(JETZT, von + 60), geburt: p.geburt, tod: null };
}

const ereignis = (p, ...arten) => arten.map(a => (p.ereignisse ?? []).find(e => e.art === a && e.ort?.name)).find(Boolean);
const kurzOrt = e => String(e?.ort?.name ?? '').split(/[,(]/)[0].trim();
/** Von mehreren Berufen der, der am häufigsten vorkommt (auch in längeren Einträgen), bei Gleichstand der ohne Jahr; Kriegsdienst nur,
 *  wenn sonst nichts bekannt ist. Lange Einträge enden vor dem Ort oder Betrieb. */
function beruf(p) {
  const alle = (p.ereignisse ?? []).filter(e => e.art === 'OCCU' && e.wert).map(e => ({ jahr: e.jahr, wert: String(e.wert) }));
  let bester = '', hoechste = -Infinity;
  alle.forEach(({ jahr, wert }, i) => {
    let kurz = wert.split(/[,;:(„»"']/)[0].trim();
    if (kurz.length > 24) kurz = kurz.split(/ (?:in|im|an|am|auf|bei|beim|mit|der|des|zu|at|of) /)[0].trim();
    if (!kurz || kurz.length > 40) return;
    const klein = kurz.toLowerCase(), dienst = /soldat|wehrdienst|kriegsdienst|militär|soldier/.test(klein), satz = kurz[0] !== kurz[0].toUpperCase() || /^(nach|während|als) /i.test(kurz);
    const punkte = alle.filter(x => x.wert.toLowerCase().includes(klein)).length * 10 + (jahr ? 0 : 5) - i * 0.01 - (dienst ? 100 : 0) - (satz ? 200 : 0);
    if (punkte > hoechste) { hoechste = punkte; bester = satz ? '' : kurz; }
  });
  return bester;
}
const vorname = p => (p.name.vorname && p.name.vorname !== '?' ? p.name.vorname : p.name.rufname || '?');
const nachname = p => (p.name.nachname && p.name.nachname !== '?' ? p.name.nachname : '');
const kurzName = p => [p.rufname, nachname(p)].filter(Boolean).join(' ');

/** Hochzeit zweier Personen, sonst null */
function hochzeit(a, b) {
  if (!a) return null;
  const alle = (a.ereignisse ?? []).filter(e => e.art === 'MARR');
  return alle.find(e => b && e.wert === b.name.voll) ?? (alle.length === 1 && (a.partnerP ?? []).length < 2 ? alle[0] : null);
}

/** Aus- und Einwanderungen mit Jahr. Der Ort ist das Ziel; steht bei der Auswanderung der alte Wohnort, zählt „nach …“ im Eintrag,
 *  sonst der Name des Ereignisses. */
function wege(p) {
  const liste = [], alle = p.ereignisse ?? [];
  for (const e of alle) {
    if ((e.art !== 'EMIG' && e.art !== 'IMMI') || !e.jahr) continue;
    const ort = kurzOrt(e), alt = e.art === 'EMIG' && alle.some(x => x !== e && x.ort && kurzOrt(x) === ort && (x.art === 'BIRT' || x.art === 'CHR' || (x.jahr && x.jahr < e.jahr)));
    const nach = /(?:^|\s)(?:nach|to|naar|cap a)\s+([^,;(]+)/i.exec(String(e.wert ?? ''))?.[1].trim();
    const weg = { jahr: e.jahr, ort: (alt || !ort ? nach : ort) || e.titel || '' }, vor = liste.at(-1);
    if (vor && weg.jahr - vor.jahr <= 1) liste.pop();   // Aus- und Einwanderung derselben Reise
    liste.push(weg);
  }
  return liste;
}

// --- Todeszeichen ----------------------------------------------------------------------------------------------------
// Unter dem Balken hängt ein Zeichen für die Todesursache. Die ersten sechzehn stehen so auf der Vorlage, die übrigen sind ergänzt.
// Strichzüge und Punkte in einem Kästchen: x von -1 bis 1, y von 0 (am Balken) bis 2.
const bogen = (x, y, rx, ry, von, bis) => Array.from({ length: 13 }, (_, i) => { const w = (von + (bis - von) * i / 12) * Math.PI; return [x + rx * Math.cos(w), y + ry * Math.sin(w)]; });
const stiel = bis => [[0, 0], [0, bis]], wanne = [[-0.8, 0.1], [-0.8, 1], [0.8, 1], [0.8, 0.1]];
const TODE = [
  { name: 'Altersschwäche', muster: /alters|old age|senil|ouderdom|vellesa/i, zuege: [stiel(1.9), [[-0.75, 1], [0.75, 1]]] },
  { name: 'Kinderkrankheit (Fraisen)', muster: /kinderkrank|frais|gichter|krämpfe|convuls|stuipen/i, zuege: [wanne], punkte: [[0, 1.6]] },
  { name: 'Bräune (Diphtherie)', muster: /bräune|d[iy]ph?th?er|croup|kroep/i, zuege: [wanne], punkte: [[-0.4, 1.6], [0.4, 1.6]] },
  { name: 'Scharlach', muster: /scharlach|scarlet|roodvonk|escarlat/i, zuege: [wanne], punkte: [[-0.45, 1.45], [0.45, 1.45], [0, 1.9]] },
  { name: 'Typhus', muster: /typh|tyfus|tifus|nervenfieber/i, zuege: [stiel(0.7), [...bogen(0, 1.05, 0.45, 0.35, -0.1, -1.5), ...bogen(0, 1.68, 0.45, 0.32, -0.5, 0.9)]] },
  { name: 'Tuberkulose', muster: /\btbc?\b|tuber[ck]|schwindsucht|auszehrung|consumption|\btering|phthis|\btisi/i, zuege: [stiel(0.8), bogen(0, 1.3, 0.48, 0.48, -0.5, 1.5)] },
  { name: 'Lungenentzündung', muster: /lungenentz|pneumon|longontsteking|pulmonia/i, zuege: [stiel(0.8), bogen(0, 1.3, 0.48, 0.48, -0.5, 1.5), [[-1, 1.45], [1, 1.45]]] },
  { name: 'Wassersucht', muster: /wassersucht|dropsy|waterzucht|h[iy]drop/i, zuege: [stiel(1.8), bogen(0, 1.1, 0.8, 0.7, 1, 0)] },
  { name: 'Krebs', muster: /krebs|kar[cz]inom|tumou?r|geschwulst|leuk[äa]?e?mi|cancer|kanker|càncer/i, zuege: [stiel(1.5), [[-0.85, 1.65], [0.35, 1.45]]] },
  { name: 'Myom', muster: /(?:geschwulst.*)?(?:my|mi)om|fibroid/i, zuege: [stiel(1.75), bogen(0, 1.35, 0.6, 0.4, -0.5, 0.5)] },
  { name: 'Asthma', muster: /asthma|astma|engbrüst|c\.?o\.?p\.?d|emphysem/i, zuege: [stiel(0.8), bogen(0, 1.7, 0.85, 0.9, 1, 2)], punkte: [[0, 1.6]] },
  { name: 'Herzleiden', muster: /herz|heart|cardiac|hart(?:aanval|falen|kwaal|infarct)|infar[ck]t|del cor/i, zuege: [stiel(1.35), bogen(-0.42, 1.35, 0.42, 0.55, 2, 1), bogen(0.42, 1.35, 0.42, 0.55, 1, 2), [[-0.84, 1.35], [-0.84, 1.85]], [[0.84, 1.35], [0.84, 1.85]]] },
  { name: 'gefallen', muster: /gefallen|heldentod|kriegstod|killed in action|gesneuveld|mort en combat/i, zuege: [stiel(0.95), [[-0.85, 0.95], [0.85, 0.95]], [[-0.65, 1.85], [0, 0.95], [0.65, 1.85]]] },
  { name: 'Unfall', muster: /unfall|verunglückt|accident|ongeluk|ongeval|ertrunken|drown|verdronken|erstickt|abgestürzt/i, zuege: [stiel(0.95), [[-0.75, 1.85], [0, 0.95], [0.75, 1.85]]] },
  { name: 'Totschlag', muster: /erschlagen|to[td]schlag|ermordet|\bmord|murder|vermoord|doodslag|assassin/i, zuege: [stiel(0.95), [[-0.75, 1.85], [0, 0.95], [0.75, 1.85]]], punkte: [[0, 1.75]] },
  { name: 'Engelmacherei', muster: /engelmacher|abtreibung|abortion|abortus|avortament/i, zuege: [stiel(1.7), [[-1, 1.75], [-0.5, 1.15], [0, 1.7], [0.5, 1.15], [1, 1.75]]] },
  { name: 'Deportation, Lager', muster: /deport|verschlepp|zwangsarbeit|arbeitslager|konzentrationslager|concentration camp|concentratiekamp|gulag|holocaust/i, zuege: [stiel(0.75), [[-0.75, 1.85], [-0.75, 0.75], [0.75, 0.75], [0.75, 1.85]]] },
  { name: 'Schlaganfall, Kreislauf', muster: /schlaganfall|hirnschlag|schlagflu|hirnblutung|apople|stroke|beroerte|arterioskler|kreislauf|ictus/i, zuege: [stiel(0.95), bogen(0, 1.85, 0.8, 0.6, 1, 2)] },
  { name: 'Seuche (Cholera, Pocken, Grippe …)', muster: /[ck]h?olera|\bruhr|d[iy]sent|\bpest\b|plague|pocken|blattern|smallpox|pokken|verola|grippe?\b|influenza|\bflu\b|griep/i, zuege: [stiel(1.05)], punkte: [[-0.6, 1.5], [0, 1.5], [0.6, 1.5]] },
  { name: 'Kindbett', muster: /wochenbett|kindbett|child ?b(?:irth|ed)|puerper|kraambed/i, zuege: [stiel(0.6), bogen(0, 0.95, 0.85, 0.9, 1, 0)], punkte: [[0, 1.25]] },
];
const TOD_ANDERS = { name: 'andere Ursache', zuege: [stiel(0.75), [[-0.65, 0.75], [0.65, 0.75], [0, 1.8], [-0.65, 0.75]]] };
/** Zeichen zur Todesursache, sonst null; stehen mehrere Ursachen da, zählt die erste */
function todeszeichen(p) {
  const ursache = String((p.ereignisse ?? []).find(e => e.art === 'DEAT' && e.ursache)?.ursache ?? '').trim();
  if (!ursache || /^\W*(?:un(?:be)?kannt|unknown|onbekend|desconegu\w+|nicht bekannt)?\W*$/i.test(ursache)) return null;
  let bestes = TOD_ANDERS, stelle = Infinity;
  for (const z of TODE) { const i = ursache.search(z.muster); if (i >= 0 && i <= stelle) { stelle = i; bestes = z; } }
  return bestes;
}
const ZEICHEN = { breit: 0.21, schmal: 0.15 };   // halbe Breite; so hoch wie breit

// --- Anordnung -------------------------------------------------------------------------------------------------------
const auf = (a, b) => a.geburt - b.geburt, ab = (a, b) => b.geburt - a.geburt;

/** Von links nach rechts: Vaterseite, Geschwister, Person, Mutterseite. Die Geschwister stehen auf der Seite, zu der die eigene
 *  Hochzeitslinie der Person nicht führt: beim Vater links, bei der Mutter rechts, die jüngsten außen. */
function reihe(sichtbar, start) {
  const da = new Set(sichtbar), geschwister = new Map();
  for (const e of sichtbar) if (e.art === 'geschwister') geschwister.set(e.bei, [...(geschwister.get(e.bei) ?? []), e]);
  const block = (e, links) => {
    const [v, m] = e.eltern.map(x => (x && x.von === e && da.has(x) ? x : null)), g = geschwister.get(e) ?? [];
    const voll = g.filter(x => !x.halb).sort(links ? ab : auf);
    return [...(v ? block(v, true) : []), ...g.filter(x => x.halb === 1).sort(ab), ...(links ? [...voll, e] : [e, ...voll]),
      ...g.filter(x => x.halb === 2).sort(auf), ...(m ? block(m, false) : [])];
  };
  return block(start, true);
}

/** Familien des Bildes: Eltern (ein oder zwei Balken), ihre Kinder und das Jahr der Hochzeitslinie */
function familienVon(plaetze) {
  const nach = new Map(plaetze.map(q => [q.e, q])), gruppen = new Map();
  for (const q of plaetze) {
    const p = q.e.p, [v, m] = (q.e.art === 'geschwister' ? q.e.bei : q.e).eltern.map(x => nach.get(x) ?? null);
    const vater = v && p.vaterP === v.e.p ? v : null, mutter = m && p.mutterP === m.e.p ? m : null;
    if (!vater && !mutter) continue;
    const schluessel = `${p.vaterP?.id ?? '-'}+${p.mutterP?.id ?? '-'}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { vater, mutter, kinder: [], ehe: hochzeit(p.vaterP, p.mutterP) ?? hochzeit(p.mutterP, p.vaterP),
      fremd: !vater ? p.vaterP : !mutter ? p.mutterP : null });
    gruppen.get(schluessel).kinder.push(q);
  }
  for (const f of gruppen.values()) {
    f.geschaetzt = f.ehe?.jahr == null;
    f.jahr = f.ehe?.jahr ?? Math.min(...f.kinder.map(q => q.leben.von)) - 1.5;
  }
  return [...gruppen.values()];
}

/** Die ausführlichste Fassung, die in die Länge passt, sonst null */
function passend(fassungen, frei, gross, klein, schrift) {
  for (const text of fassungen) {
    const lang = mass(text, 1, schrift), gr = Math.min(gross, frei / lang);
    if (gr >= klein) return { text, gr, lang: gr * lang };
  }
  return null;
}

/** Texte in den Balken: Name mit Beruf, dazu Orte (breite Balken) oder Ehepartner (schmale) */
function beschriften(q, sy, schrift) {
  const p = q.e.p, l = q.leben, was = beruf(p), frei = (l.bis - l.von) * sy - (q.breit ? 0.6 : 0.4) - (l.tod != null ? (q.breit ? 0.42 : 0.28) : 0.1);
  if (q.breit) {
    const name = [nachname(p), vorname(p)].filter(Boolean).join(' ').toLocaleUpperCase('de');
    q.name = passend([was ? `${name} · ${was}` : name, name], frei, 0.4, 0.26, schrift);
    const raum = frei - 0.46, orte = [ereignis(p, 'BIRT', 'CHR', 'BAPM'), ereignis(p, 'DEAT', 'BURI')].map(kurzOrt)
      .map(text => (text ? { text, gr: 0.3, lang: mass(text, 0.3, schrift) } : null));
    if (orte[0] && orte[1] && orte[0].lang + orte[1].lang + 0.4 > raum) orte[orte[0].lang <= raum ? 1 : 0] = null;
    q.orte = orte.map(o => (o && o.lang <= raum ? o : null));
  } else {
    const paare = (p.partnerP ?? []).map(kurzName).filter(Boolean).map(n => ` ∞ ${n}`), name = vorname(p);
    q.name = passend([`${name}${was ? ` · ${was}` : ''}${paare.join('')}`, `${name}${paare.join('')}`, `${name}${paare[0] ?? ''}`, name], frei, 0.32, 0.22, schrift);
  }
  q.textAb = q.breit ? 0.54 : 0.36;
  if (!q.name) {   // zu kurzes Leben: der Name mit den Jahren unter dem Balken
    const jahre = l.geburt == null && l.tod != null ? `† ${l.tod}` : [...new Set([l.geburt, l.tod].filter(x => x != null))].join('–'), text = [vorname(p), jahre].filter(Boolean).join(' ');
    q.name = { text, gr: 0.25, lang: mass(text, 0.25, schrift), darunter: true };
    q.textAb = (l.bis - l.von) * sy + 0.14 + (q.fuss ?? 0);
  }
  q.textBis = l.von + (q.textAb + q.name.lang) / sy;
}

function anordnen(eintraege, { verhaeltnis = 16 / 9, zeit = [], verziert = true, grundschrift = 'serif', zeichen = true, sprueche = [] } = {}) {
  const warten = verziert ? handschrift() : null, schrift = !verziert ? grundschrift : handFertig ? `"${HAND}", sans-serif` : 'sans-serif';
  const sichtbar = eintraege.filter(e => !e.weg), start = sichtbar.find(e => e.art === 'start');
  const plaetze = reihe(sichtbar, start).map(e => ({ e, x: 0, y: 0, d: 1, breit: e.art !== 'geschwister', b: e.art !== 'geschwister' ? BREIT : SCHMAL, leben: leben(e.p) }));
  for (const q of plaetze) {
    q.wege = wege(q.e.p).filter(w => w.jahr > q.leben.von && w.jahr < q.leben.bis);
    q.zeichen = zeichen ? todeszeichen(q.e.p) : null;
    q.fuss = q.zeichen ? 2 * (q.breit ? ZEICHEN.breit : ZEICHEN.schmal) + 0.06 : 0;
  }
  const spruch = sprueche.map(s => String(s ?? '').split('\n').map(x => x.trim()).filter(Boolean));
  const KOPFHOCH = Math.max(KOPF, 0.5 + Math.max(...spruch.map(z => z.length), 0) * SPRUCH_ZEILE);
  const familien = familienVon(plaetze), nr = new Map(plaetze.map((q, i) => [q, i])), n = plaetze.length;
  const frueh = Math.min(...plaetze.map(q => q.leben.von), ...familien.map(f => f.jahr));
  const anfang = Math.floor((frueh - 4) / 10) * 10, ende = Math.max(JETZT, ...plaetze.map(q => q.leben.bis)) + 3, jahre = ende - anfang;
  const raum = (verhaeltnis - 2 * BLATT) / (1 - 2 * BLATT);   // Seitenverhältnis der nutzbaren Fläche, siehe male()
  // Vater, Kinder und Mutter stehen nie übereinander, auch wenn ihre Zeiten sich nicht überschneiden
  const eng = new Map();
  const setze = (a, b, w) => { const i = nr.get(a), j = nr.get(b), s = Math.min(i, j) * n + Math.max(i, j); eng.set(s, Math.max(eng.get(s) ?? 0, w)); };
  for (const f of familien) {
    for (const q of f.kinder) {
      q.ab = Math.min(q.leben.von, f.jahr);
      for (const el of [f.vater, f.mutter]) if (el) setze(el, q, (el.b + q.b) / 2 + 0.12);
    }
    if (f.vater && f.mutter) setze(f.vater, f.mutter, 2.6);
  }
  let sy = 0.2, breite = 1, gross = 1, legende = null, streifen = 0;
  const einpassen = () => { for (let runde = 0; runde < 5; runde++) {
    for (const q of plaetze) beschriften(q, sy, schrift);
    const luft = 0.15 / sy, von = plaetze.map(q => (q.ab ?? q.leben.von) - luft), bis = plaetze.map(q => Math.max(q.leben.bis + q.fuss / sy, q.textBis) + luft);
    const noetig = (i, j) => Math.max(von[i] < bis[j] && von[j] < bis[i] ? (plaetze[i].b + plaetze[j].b) / 2 + LUFT : 0, eng.get(i * n + j) ?? 0);
    // einmal alles so weit links wie möglich, einmal so weit rechts; die Mitte daraus hält alle Abstände ein
    const links = new Array(n).fill(0), rechts = new Array(n).fill(0);
    for (let j = 0; j < n; j++) for (let i = 0; i < j; i++) links[j] = Math.max(links[j], links[i] + noetig(i, j));
    const ganz = Math.max(...links);
    for (let i = n - 1; i >= 0; i--) { rechts[i] = ganz; for (let j = i + 1; j < n; j++) rechts[i] = Math.min(rechts[i], rechts[j] - noetig(i, j)); }
    gross = Math.max(1, Math.min(GROSS_BIS, ganz / GROSS_AB));
    const mindest = raum * (jahre * JAHR_MIN + KOPFHOCH * gross + FUSS + streifen) - 2 * RAND * gross - BREIT, dehnen = ganz > 0 ? Math.max(1, mindest / ganz) : 1;
    plaetze.forEach((q, i) => { q.x = (links[i] + rechts[i]) / 2 * dehnen; });
    breite = Math.max(mindest, ganz) + BREIT + 2 * RAND * gross;
    sy = (breite / raum - KOPFHOCH * gross - FUSS - streifen) / jahre;
  } };
  einpassen();
  const Y = j => (j - anfang) * sy;
  let box;
  const setzen = () => {
    for (const q of plaetze) {
      beschriften(q, sy, schrift);
      q.balken = { b: q.b, oben: Y(q.leben.von), unten: Y(q.leben.bis) };
      q.y = (q.balken.oben + q.balken.unten) / 2;
    }
    const mitte = (Math.min(...plaetze.map(q => q.x)) + Math.max(...plaetze.map(q => q.x))) / 2;
    box = { x0: mitte - breite / 2, y0: -KOPFHOCH * gross, x1: mitte + breite / 2, y1: Y(ende) + FUSS + streifen };
  };
  setzen();
  // Legende wie auf der Vorlage unten in eine freie Ecke; ist keine frei, bekommt sie einen eigenen Streifen
  const eintrag = legendeVon(plaetze, schrift);
  if (eintrag.length) {
    legende = legendeInEcke(eintrag, { plaetze, familien, box, Y, gross });
    if (!legende) {
      const reihen = legendeInReihen(eintrag, breite - 3 * RAND * gross, gross);
      streifen = reihen.hoch;
      einpassen();
      setzen();
      legende = { ...reihen, x: box.x0 + 1.5 * RAND * gross, y: box.y1 - streifen };
    }
  }
  // nur, was einer der Vorfahren miterlebt haben kann: passende Gegend und damals am Leben
  const ahnen = plaetze.filter(q => q.breit).map(q => q.e.p), erlebt = z => ahnen.some(p => (z.bis ?? z.jahr) >= p.jahrE && z.jahr <= p.ende && passtZeitgeschehen(z, p));
  const ereignisse = zeitFuerAnsicht(ahnen, zeit.filter(z => z.jahr >= anfang + 4 && z.jahr <= JETZT && erlebt(z)));
  return { plaetze, kanten: [], familien: [], box, kontur: [], kleinstes: 1, ohnePaare: true, eigenesBild: true, eigenerTitel: true, blatt: BLATT, textHoehe: 0.22, warten,
    hinten: k => malen(k, { plaetze, familien, box, Y, sy, anfang, ende, ereignisse, start, gross, legende, spruch }) };
}

// --- Zeichnen --------------------------------------------------------------------------------------------------------
const PAPIER = { grund: '#ebe9df', rand: '#ddd3bd', tinte: '#2a2930', blei: '#6c6a6e', mann: '196, 88, 84', frau: '72, 120, 170',
  titel: '#7b3a68', gruen: '#4d6a32', blau: '#2f4e9c', netz: '84, 118, 108' };

/** Freie Abschnitte einer waagrechten Bahn (y1 bis y2) zwischen Kästen { x, y, b, h } */
function luecken(kaesten, x1, x2, y1, y2) {
  const zu = kaesten.filter(c => c.y <= y2 && c.y + c.h >= y1 && c.x < x2 && c.x + c.b > x1).sort((a, b) => a.x - b.x), frei = [];
  let x = x1;
  for (const c of zu) { if (c.x > x) frei.push([x, c.x]); x = Math.max(x, c.x + c.b); }
  if (x < x2) frei.push([x, x2]);
  return frei;
}

const SPRUCH_GROSS = 0.5, SPRUCH_ZEILE = 0.64, LEGENDE_GROSS = 0.34, LEGENDE_ZEILE = 0.56;
/** Einträge der Legende: nur Zeichen, die im Bild vorkommen */
function legendeVon(plaetze, schrift) {
  const da = new Set(plaetze.map(q => q.zeichen).filter(Boolean)), liste = [...TODE, TOD_ANDERS].filter(z => da.has(z)).map(z => ({ zeichen: z, text: t(z.name) }));
  if (plaetze.some(q => q.wege.length)) liste.push({ weg: true, text: t('Aus- und Einwanderung') });
  return liste.map(e => ({ ...e, lang: mass(e.text, LEGENDE_GROSS, schrift) }));
}
/** Als Spalten in der linken oder rechten unteren Ecke, wenn dort kein Balken und keine Linie liegt; sonst null */
function legendeInEcke(eintrag, { plaetze, familien, box, Y, gross }) {
  const m = Math.min(1.8, gross), zeile = LEGENDE_ZEILE * m, belegt = [];
  for (const q of plaetze) belegt.push([q.x - q.b / 2, q.balken.oben, q.x + q.b / 2, Math.max(q.balken.unten + q.fuss, Y(q.textBis))]);
  for (const f of familien) {
    const alle = [f.vater, f.mutter, ...f.kinder].filter(Boolean), xs = alle.map(q => q.x);
    belegt.push([Math.min(...xs), Y(f.jahr) - 0.5, Math.max(...xs), Y(f.jahr)]);
    for (const q of f.kinder) belegt.push([q.x, Y(f.jahr), q.x, q.balken.oben]);
  }
  for (const spalten of [1, 2, 3]) {
    const je = Math.ceil(eintrag.length / spalten), breit = [];
    for (let i = 0; i < eintrag.length; i += je) breit.push((0.85 + Math.max(...eintrag.slice(i, i + je).map(e => e.lang))) * m + 0.4 * m);
    const b = breit.reduce((x, y) => x + y, 0), h = je * zeile, y = box.y1 - 0.3 - h;
    for (const x of [box.x0 + 1.35 * gross, box.x1 - 1.35 * gross - b]) {
      if (belegt.some(([x0, y0, x1, y1]) => x0 < x + b + 0.2 && x1 > x - 0.2 && y0 < y + h && y1 > y - 0.3)) continue;
      return { x, y, b, h, m, plaetze: eintrag.map((e, i) => ({ ...e, x: breit.slice(0, Math.floor(i / je)).reduce((s, w) => s + w, 0), y: (i % je + 0.5) * zeile })) };
    }
  }
  return null;
}
/** Nebeneinander in so vielen Reihen wie nötig */
function legendeInReihen(eintrag, platz, gross) {
  const m = Math.min(1.8, gross), zeile = LEGENDE_ZEILE * m, liste = [];
  let x = 0, y = 0;
  for (const e of eintrag) {
    const b = (0.85 + e.lang + 0.5) * m;
    if (x && x + b > platz) { x = 0; y++; }
    liste.push({ ...e, x, y: (y + 0.5) * zeile });
    x += b;
  }
  return { b: platz, h: (y + 1) * zeile, hoch: (y + 1) * zeile + 0.2, m, plaetze: liste };
}

function malen(k, { plaetze, familien, box, Y, sy, anfang, ende, ereignisse, start, gross, legende, spruch }) {
  const { g, f, m } = k, papier = k.verziert;
  const F = papier ? PAPIER : { grund: k.grund.innen ?? k.grund.leer, tinte: k.grund.text, blei: k.grund.text2, mann: '205, 105, 95', frau: '90, 150, 205',
    titel: k.grund.text, gruen: k.stil.linienfarbe, blau: k.grund.text2, netz: '128, 128, 128' };
  const schrift = papier && handFertig ? `"${HAND}", sans-serif` : k.SCHRIFT;
  const px = u => u * m, X = x => f([x, 0])[0], YP = j => f([0, Y(j)])[1];
  const satz = gr => { g.font = `${px(gr)}px ${schrift}`; };
  // die Handschrift ist sehr dünn: wie mit der Tuschefeder etwas nachziehen
  const schreibe = (text, x, y, gr, feder = 0.035) => {
    g.fillText(text, x, y);
    if (!papier) return;
    g.strokeStyle = g.fillStyle;
    g.lineWidth = px(gr) * feder;
    g.lineJoin = 'round';
    g.strokeText(text, x, y);
  };
  const strich = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  const malZeichen = (z, x, y, halb) => {   // hängt mit der Oberkante bei y
    g.strokeStyle = g.fillStyle = F.tinte;
    g.lineWidth = Math.max(0.9, halb * 0.24);
    g.lineCap = g.lineJoin = 'round';
    for (const zug of z.zuege) { g.beginPath(); zug.forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](x + u * halb, y + v * halb)); g.stroke(); }
    for (const [u, v] of z.punkte ?? []) { g.beginPath(); g.arc(x + u * halb, y + v * halb, halb * 0.17, 0, 2 * Math.PI); g.fill(); }
    g.lineCap = 'butt';
  };
  const malWeg = (x1, x2, y) => {   // blaue Strichpunktlinie
    g.strokeStyle = F.blau;
    g.lineWidth = Math.max(0.9, px(0.045));
    g.setLineDash([px(0.2), px(0.07), px(0.05), px(0.07)]);
    strich(x1, y, x2, y);
    g.setLineDash([]);
  };
  g.lineCap = 'butt';
  if (papier) {
    const v = g.createRadialGradient(k.b / 2, k.h / 2, k.h * 0.45, k.b / 2, k.h / 2, Math.hypot(k.b, k.h) / 2);
    v.addColorStop(0, F.grund);
    v.addColorStop(1, F.rand);
    g.fillStyle = v;
    g.fillRect(0, 0, k.b, k.h);
  }

  // 1. Hochzeitslinien und Striche zu den Kindern, hinter den Balken
  const linien = [], balken = [], schilder = [], links = X(box.x0), rechts = X(box.x1);
  // Namen unter kurzen Balken: dort setzt die Linie aus
  const unterschriften = plaetze.filter(q => q.name.darunter).map(q => ({ x: X(q.x) - px(0.17), y: YP(q.leben.von) + px(q.textAb - 0.05), b: px(0.34), h: px(q.name.lang + 0.1) }));
  for (const q of plaetze) if (q.zeichen) unterschriften.push({ x: X(q.x) - px(0.25), y: YP(q.leben.bis), b: px(0.5), h: px(q.fuss) });
  const tafel = legende && { x: X(box.x0) + px(legende.x - box.x0 - 0.15), y: f([0, legende.y])[1] - px(0.1), b: px(legende.b + 0.3), h: px(legende.h + 0.2) };
  g.strokeStyle = F.tinte;
  for (const fam of familien) {
    const y = fam.y = YP(fam.jahr), xs = [fam.vater, fam.mutter, ...fam.kinder].filter(Boolean).map(q => X(q.x));
    fam.x1 = Math.min(...xs);
    fam.x2 = Math.max(...xs);
    g.lineWidth = Math.max(1, px(0.035));
    g.setLineDash(fam.geschaetzt ? [px(0.16), px(0.1)] : []);
    for (const [a, b] of luecken(unterschriften, fam.x1, fam.x2, y, y)) strich(a, y, b, y);
    g.setLineDash([]);
    g.lineWidth = Math.max(0.8, px(0.028));
    linien.push({ x: fam.x1, y: y - px(0.1), b: fam.x2 - fam.x1, h: px(0.2) });
    for (const q of fam.kinder) {
      const x = X(q.x), oben = YP(q.leben.von);
      if (oben <= y) continue;
      strich(x, y, x, oben);
      linien.push({ x: x - px(0.05), y, b: px(0.1), h: oben - y });
    }
  }

  // 2. Balken deckend anlegen, darüber das Millimeternetz: ein Kästchen ist ein Jahr, kräftiger alle 10 Jahre
  const kasten = plaetze.map(q => ({ q, x: X(q.x) - px(q.b / 2), y: YP(q.leben.von), b: px(q.b), h: YP(q.leben.bis) - YP(q.leben.von) }));
  g.fillStyle = F.grund;
  for (const c of kasten) g.fillRect(c.x, c.y, c.b, c.h);
  const [nx, ny] = f([0, 0]);
  const netz = (jeder, deckung, staerke) => {
    const w = px(sy) * jeder;
    if (w * k.schaerfe < 2.6) return;
    g.strokeStyle = `rgba(${F.netz}, ${deckung})`;
    g.lineWidth = Math.max(0.5, staerke * k.einheit);
    g.beginPath();
    if (papier) for (let x = nx - Math.ceil(nx / w) * w; x < k.b; x += w) { g.moveTo(x, 0); g.lineTo(x, k.h); }
    for (let y = ny - Math.ceil(ny / w) * w; y < k.h; y += w) { g.moveTo(papier ? 0 : links, y); g.lineTo(papier ? k.b : rechts, y); }
    g.stroke();
  };
  if (papier) { netz(1, 0.17, 0.5); netz(5, 0.12, 0.6); netz(10, 0.22, 0.8); } else netz(10, 0.14, 0.7);

  // 3. Jahreszahlen an beiden Rändern
  const stufe = ende - anfang > 90 ? 50 : 10;
  for (let j = Math.ceil(anfang / stufe) * stufe; j <= ende; j += stufe) {
    const y = YP(j);
    g.strokeStyle = F.blei;
    g.globalAlpha = 0.55;
    g.lineWidth = Math.max(0.8, px(0.022));
    for (const [a, b] of luecken(tafel ? [...kasten, tafel] : kasten, links + px(1.05 * gross), rechts - px(1.05 * gross), y, y)) strich(a, y, b, y);
    g.globalAlpha = 1;
    satz(0.46 * gross);
    g.fillStyle = F.tinte;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    schreibe(String(j), links + px(0.05), y, 0.46 * gross);
    g.textAlign = 'right';
    schreibe(String(j), rechts - px(0.05), y, 0.46 * gross);
  }

  // 4. Balken: Farbe wie mit Buntstift, Umriss, Schrift
  for (const { q, x, y, b, h } of kasten) {
    const l = q.leben, farbe = q.e.p.geschlecht === 'M' ? F.mann : q.e.p.geschlecht === 'F' ? F.frau : null, kraft = q.breit ? 1 : 0.55;
    balken.push({ x: x - px(0.08), y: y - px(0.05), b: b + px(0.16), h: Math.max(h + px(q.fuss), YP(q.textBis) - y) + px(0.15) });
    if (q.zeichen) malZeichen(q.zeichen, x + b / 2, y + h, px(q.breit ? ZEICHEN.breit : ZEICHEN.schmal));
    if (farbe) {
      g.fillStyle = `rgba(${farbe}, ${(papier ? 0.2 : 0.32) * kraft})`;
      g.fillRect(x, y, b, h);
      if (papier) {
        g.save();
        g.beginPath();
        g.rect(x, y, b, h);
        g.clip();
        g.strokeStyle = `rgba(${farbe}, ${0.2 * kraft})`;
        g.lineWidth = px(0.05);
        g.beginPath();
        for (let s = -b; s < h; s += px(0.075 + k.zufall() * 0.05)) { g.moveTo(x, y + s + b * 0.7); g.lineTo(x + b, y + s + px(k.zufall() * 0.08)); }
        g.stroke();
        g.restore();
      }
    }
    g.strokeStyle = F.tinte;
    g.lineWidth = Math.max(0.8, px(q.breit ? 0.045 : 0.026));
    g.beginPath();
    g.moveTo(x, y + h);
    g.lineTo(x, y);
    if (l.geburt != null) g.lineTo(x + b, y); else g.moveTo(x + b, y);   // unbekannt: offen
    g.lineTo(x + b, y + h);
    if (l.tod != null) g.lineTo(x, y + h);
    g.stroke();

    const zahl = q.breit ? 0.36 : 0.21;
    g.fillStyle = F.tinte;
    g.textAlign = 'center';
    satz(zahl);
    if (l.geburt != null && h > px(zahl * 1.2)) { g.textBaseline = 'top'; schreibe(String(l.geburt), x + b / 2, y + px(0.08), zahl); }
    if (l.tod != null && h > px(zahl * (l.geburt != null ? 2.6 : 1.2)) ) { g.textBaseline = 'alphabetic'; schreibe(String(l.tod), x + b / 2, y + h - px(0.08), zahl); }
    // gedreht, von oben nach unten zu lesen: rechts der Name, links Ahnennummer und Orte
    const gedreht = (text, gr, quer, laengs) => {
      g.save();
      g.translate(x + b / 2 + px(quer), y + px(laengs));
      g.rotate(Math.PI / 2);
      satz(gr);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      schreibe(text, 0, 0, gr);
      g.restore();
    };
    gedreht(q.name.text, q.name.gr, q.breit && !q.name.darunter ? 0.2 : 0, q.textAb);
    // Umzüge: Linie quer über den Balken, darunter in Blau der neue Ort, wenn er noch Platz hat
    const [von, bis] = q.orte ?? [];
    let frei = q.breit ? 0.98 + (von ? von.lang + 0.15 : 0) : q.textAb + q.name.lang + 0.15;
    const schluss = h / m - (l.tod != null ? (q.breit ? 0.48 : 0.3) : 0.12) - (bis ? bis.lang + 0.15 : 0);
    for (const w of q.wege) {
      const ab = (w.jahr - l.von) * sy, gr = q.breit ? 0.3 : 0.26, lang = mass(w.ort, gr, schrift), wo = Math.max(ab + 0.12, frei);
      malWeg(x - px(q.breit ? 0.15 : 0.08), x + b + px(q.breit ? 0.15 : 0.08), y + px(ab));
      if (!w.ort || q.name.darunter || wo + lang > schluss) continue;
      g.fillStyle = F.blau;
      gedreht(w.ort, gr, q.breit ? -0.25 : 0, wo);
      g.fillStyle = F.tinte;
      frei = wo + lang + 0.15;
    }
    if (!q.breit) continue;
    if (h > px(0.9)) {
      satz(0.32);
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillStyle = F.titel;
      schreibe(String(q.e.sosa), x + b / 2 - px(0.25), y + px(0.53), 0.32, 0.06);
      g.fillStyle = F.tinte;
    }
    if (von) gedreht(von.text, von.gr, -0.25, 0.98);
    if (bis) gedreht(bis.text, bis.gr, -0.25, h / m - (l.tod != null ? 0.48 : 0.12) - bis.lang);
  }

  // 5. Hochzeiten: Punkte an den Balken, Jahr und Ort in der breitesten Lücke über der Linie
  g.fillStyle = F.tinte;
  const punkt = (x, y) => { g.beginPath(); g.arc(x, y, px(0.065), 0, 2 * Math.PI); g.fill(); };
  for (const fam of familien) {
    const mitte = (fam.x1 + fam.x2) / 2;
    for (const q of [fam.vater, fam.mutter]) if (q) punkt(X(q.x) + (X(q.x) < mitte ? 1 : -1) * px(q.b / 2), fam.y);
    for (const q of fam.kinder) if (q.leben.von <= fam.jahr) punkt(X(q.x) + (X(q.x) < mitte ? 1 : -1) * px(q.b / 2), fam.y);   // vor der Hochzeit geboren
    const jahr = fam.geschaetzt ? '' : String(fam.ehe.jahr), ort = kurzOrt(fam.ehe), fremd = fam.fremd ? kurzName(fam.fremd) : '';
    const texte = [[jahr, fremd, ort], [jahr, fremd || ort], [jahr]].map(l => ['∞', ...l].filter(Boolean).join(' '));
    const frei = luecken([...balken, ...schilder], fam.x1, fam.x2, fam.y - px(0.42), fam.y - px(0.04)).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (!frei) continue;
    const platz = (frei[1] - frei[0]) / m - 0.16;
    let wahl = null;
    for (const text of texte) for (const gr of [0.38, 0.31, 0.24]) if (!wahl && mass(text, gr, schrift) <= platz) wahl = { text, gr };
    if (!wahl) continue;
    satz(wahl.gr);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const x = (frei[0] + frei[1]) / 2, w = px(mass(wahl.text, wahl.gr, schrift));
    schreibe(wahl.text, x, fam.y - px(0.09), wahl.gr);
    schilder.push({ x: x - w / 2, y: fam.y - px(0.45), b: w, h: px(0.45) });
  }

  // Legende der Zeichen
  if (legende) {
    schilder.push(tafel);
    const x0 = X(box.x0) + px(legende.x - box.x0), y0 = f([0, legende.y])[1], u = legende.m;
    for (const e of legende.plaetze) {
      const x = x0 + px(e.x), y = y0 + px(e.y);
      if (e.weg) malWeg(x - px(0.05 * u), x + px(0.55 * u), y);
      else malZeichen(e.zeichen, x + px(0.25 * u), y - px(0.2 * u), px(0.2 * u));
      satz(LEGENDE_GROSS * u);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = e.weg ? F.blau : F.tinte;
      schreibe(e.text, x + px(0.75 * u), y, LEGENDE_GROSS * u);
    }
  }

  // 6. Zeitgeschehen in die freien Stellen beim jeweiligen Jahr: Eigenes und Regionales grün, Europa und Welt blau
  const rang = z => (z.eigen ? 0 : z.regionen.some(r => r === 'welt' || r === 'europa') ? 2 : 1), gr = 0.34 * Math.min(1.8, gross), hoch = px(gr * 0.75);
  for (const z of [...ereignisse].sort((a, b) => rang(a) - rang(b) || a.jahr - b.jahr)) {
    const text = /\d{4}/.test(z.titel) ? z.titel : `${z.titel} ${z.jahr}`, w = px(mass(text, gr, schrift)), y = YP(z.jahr);
    const frei = luecken([...balken, ...linien, ...schilder], links + px(1.2 * gross), rechts - px(1.2 * gross), y - hoch, y + hoch).filter(([a, b]) => b - a >= w + px(0.5));
    if (!frei.length) continue;
    const [a, b] = frei[Math.floor(streuung(text) * frei.length)], x = a + px(0.25) + (b - a - w - px(0.5)) * streuung(`${z.jahr}${text}`);
    satz(gr);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = rang(z) < 2 ? F.gruen : F.blau;
    schreibe(text, x, y, gr);
    schilder.push({ x: x - px(0.2), y: y - hoch, b: w + px(0.4), h: 2 * hoch });
  }

  // 7. Überschrift: die eigene oder die Familiennamen der Eltern
  const namen = [...new Set([start.p.vaterP, start.p.mutterP].filter(Boolean).map(nachname).filter(Boolean))].join(' – ') || nachname(start.p);
  const titel = `· ${((k.stil.titel ?? '').trim() || t('Ahnentafel: {namen}', { namen })).toLocaleUpperCase('de')} ·`;
  const hoehe = Math.min(1.1 * gross, (box.x1 - box.x0) * (spruch.some(z => z.length) ? 0.46 : 0.7) / mass(titel, 1, schrift));
  satz(hoehe);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = F.titel;
  schreibe(titel, X((box.x0 + box.x1) / 2), f([0, box.y0 + KOPF * gross * 0.42])[1], hoehe);

  // 8. Sprüche in den oberen Ecken, der linke wie auf der Vorlage Zeile um Zeile eingerückt
  spruch.forEach((zeilen, rechtsOben) => {
    if (!zeilen.length) return;
    const text = zeilen.map(z => z.toLocaleUpperCase('de')), n = text.length;
    if (rechtsOben) text[n - 1] += ' ·'; else { text[0] = `· ${text[0]}`; text[n - 1] += ' ·'; }
    const ein = i => (!rechtsOben && i % 2 ? 0.9 : 0), breit = Math.max(...text.map((z, i) => mass(z, SPRUCH_GROSS, schrift) + ein(i)));
    const gr = SPRUCH_GROSS * gross * Math.min(1, (box.x1 - box.x0) * 0.23 / (breit * gross)), v = gr / SPRUCH_GROSS;
    satz(gr);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = F.tinte;
    text.forEach((z, i) => schreibe(z, (rechtsOben ? rechts - px(breit * v + 0.3) : links + px(0.3)) + px(ein(i) * v), f([0, box.y0])[1] + px((0.4 + i * SPRUCH_ZEILE) * v), gr));
  });
}

const kasten = (x, y, b, h) => ({ zug: [[x, y], [x + b, y], [x + b, y + h], [x, y + h]], zu: true }), linie = (...zug) => ({ zug, zu: false });
export const ZEITTAFEL = {
  name: 'Zeittafel', tipp: 'Jedes Leben ein Balken auf der Zeitachse von oben nach unten, Hochzeiten als Linien, daran die Kinder',
  anordnen, auswahl: zeittafelAuswahl, box: { x0: -2, y0: -1.5, x1: 2, y1: 1.5 }, streng: true, ohnePaare: true, zierName: 'Millimeterpapier und Handschrift',
  anfang: { geschwister: true }, zeichen: true, ohne: ['nachkommen', 'partner', 'rahmen', 'namen', 'linien', 'portraets'],
  kontur: () => [kasten(-1.7, -1.3, 0.45, 1.7), kasten(1.2, -1.1, 0.45, 1.7), linie([-1.25, -0.5], [1.2, -0.5]), linie([-0.05, -0.5], [-0.05, -0.2]),
    kasten(-0.28, -0.2, 0.45, 1.5), linie([-0.75, -0.5], [-0.75, 0]), kasten(-0.87, 0, 0.24, 1.1), linie([0.6, -0.5], [0.6, 0.1]), kasten(0.48, 0.1, 0.24, 0.9)],
};
