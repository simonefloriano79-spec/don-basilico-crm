// Indirizzi scritti in cassa («V CAVALARO 75», «PZZ SALVO D'ACQUISTO 3 INT 4») resi leggibili per la navigazione (puro).

export const COMUNI_VICINI = [
  "Pescara", "Montesilvano", "Chieti", "Spoltore", "San Giovanni Teatino", "Sambuceto", "Francavilla al Mare",
  "Città Sant'Angelo", "Cappelle sul Tavo", "Cepagatti", "Silvi", "Ripa Teatina", "Pianella", "Villanova",
];

export const senzaAccenti = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const SIGLE: [RegExp, string][] = [
  [/^v\.?le\b\.?/i, "Viale"],
  [/^v\.?\s*strd\b\.?|^v\.?\s*strada\b/i, "Strada"],
  [/^strd\b\.?/i, "Strada"],
  [/^v\.?(?=\s)/i, "Via"],
  [/^v\./i, "Via "],
  [/^(p\.?zz?a|pzz|p\.?za|p\.le|piazzale)\b\.?/i, "Piazza"],
  [/^(c\.?so|cso)\b\.?/i, "Corso"],
  [/^(c\.?da|cda)\b\.?/i, "Contrada"],
  [/^(l\.?go|lgo)\b\.?/i, "Largo"],
];

// Toglie ciò che serve al fattorino ma confonde le mappe (scala, interno, piano…) e scioglie le sigle.
export function pulisciIndirizzo(indirizzo: string): string {
  let t = indirizzo.replace(/\s+/g, " ").trim();
  t = t.replace(/[\s,;-]+\b(scala|sc\.|interno|int\.?|piano|citofono|presso|c\/o)(?=[\s.:\d]|$).*$/i, "").trim();
  for (const [da, a] of SIGLE) {
    if (da.test(t)) { t = t.replace(da, a).replace(/\s+/g, " ").trim(); break; }
  }
  return t;
}

// Il comune è già scritto in fondo («…, Pescara», «… 76 Silvi»)? «VIA PESCARA 4» no: lì è il nome della via.
export function comuneScritto(indirizzo: string): string | null {
  const t = senzaAccenti(indirizzo).replace(/\s*\(?\b(pe|ch|te)\b\)?\s*$/, "").replace(/\b6[456]\d{3}\b/g, "").trim();
  for (const c of COMUNI_VICINI) {
    const nome = senzaAccenti(c).replace(/'/g, "'?");
    if (new RegExp(`(,\\s*|\\d[\\w/]*\\s+)${nome}(\\s+(scalo|alta|marina|colli))?$`).test(t)) return c;
  }
  return null;
}

const GENERICHE = new Set(["via", "viale", "piazza", "corso", "strada", "contrada", "largo", "vico", "vicolo", "traversa", "statale", "provinciale", "nazionale", "numero", "snc", "dei", "del", "della", "delle", "degli", "san", "santa"]);

// La parola più caratteristica della via: il risultato di Google la deve contenere, altrimenti è un'altra strada.
export function parolaDellaVia(indirizzo: string): string | null {
  const comune = comuneScritto(indirizzo);
  let t = senzaAccenti(pulisciIndirizzo(indirizzo));
  if (comune) t = t.replace(new RegExp(`${senzaAccenti(comune)}.*$`), "");
  const parole = t.split(/[^a-z]+/).filter((p) => p.length >= 4 && !GENERICHE.has(p));
  return parole.sort((a, b) => b.length - a.length)[0] ?? null;
}
