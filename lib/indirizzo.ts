// Indirizzi scritti in cassa («V CAVALARO 75», «PZZ SALVO D'ACQUISTO 3 INT 4») resi leggibili per la navigazione (puro).

export const COMUNI_VICINI = [
  "Pescara", "Montesilvano", "Chieti", "Spoltore", "San Giovanni Teatino", "Sambuceto", "Francavilla al Mare",
  "Città Sant'Angelo", "Cappelle sul Tavo", "Cepagatti", "Silvi", "Ripa Teatina", "Pianella", "Villanova",
];

export const senzaAccenti = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const SIGLE: [RegExp, string][] = [
  [/^c\.?\s*umb(erto)?\b\.?/i, "Corso Umberto"],
  [/^v\.?le\b\.?/i, "Viale"],
  [/^v\.?\s*strd\b\.?|^v\.?\s*strada\b/i, "Strada"],
  [/^(strd|stra|str)\b\.?/i, "Strada"],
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
  // Solo dopo il civico: «VIA SCALA 3» è il nome della via.
  t = t.replace(/(\d[\w/]*)[\s,;-]+(scala|sc\.|interno|int\.?|piano|citofono|presso|c\/o)(?=[\s.:\d]|$).*$/i, "$1").trim();
  for (const [da, a] of SIGLE) {
    if (da.test(t)) { t = t.replace(da, a).replace(/\s+/g, " ").trim(); break; }
  }
  // «STR PROV S SILV» → «Strada Provinciale San Silv».
  return t.replace(/\bStrada prov\b\.?/i, "Strada Provinciale").replace(/(^|\s)S\.?\s+(?=[A-Za-z]{3})/g, "$1San ");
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

// Differenza tra due parole (lettere da cambiare): per perdonare gli errori di battitura («MARGERITA», «MILITI»).
function distanza(a: string, b: string): number {
  let riga = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nuova = [i];
    for (let j = 1; j <= b.length; j++) nuova[j] = Math.min(nuova[j - 1] + 1, riga[j] + 1, riga[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    riga = nuova;
  }
  return riga[b.length];
}

export function contieneParola(testo: string, parola: string): boolean {
  const t = senzaAccenti(testo);
  const ammesse = parola.length >= 8 ? 2 : parola.length >= 5 ? 1 : 0;
  return t.includes(parola) || t.split(/[^a-z]+/).some((p) => distanza(p, parola) <= ammesse);
}
