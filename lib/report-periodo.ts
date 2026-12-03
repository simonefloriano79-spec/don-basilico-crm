// Periodo dei Report: «ultimi N giorni» oppure «dal… al…». I giorni sono serate di lavoro (dalle 5:00 alle 5:00),
// come nei Conti. Logica pura sulle date scritte yyyy-MM-dd.

export const MASSIMO_GIORNI = 366;

const valida = (s: string | null | undefined): s is string => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function spostaGiorno(data: string, giorni: number): string {
  const d = new Date(data + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + giorni);
  return d.toISOString().slice(0, 10);
}

/** Elenco dei giorni del periodo, dal più vecchio. `oggi` = serata in corso. Date invertite si raddrizzano,
 *  quelle future si fermano a oggi, e non si va oltre MASSIMO_GIORNI. */
export function giorniDelPeriodo(richiesta: { dal?: string | null; al?: string | null; giorni?: string | null }, oggi: string): string[] {
  let al = oggi;
  let dal: string;
  if (valida(richiesta.dal) || valida(richiesta.al)) {
    dal = valida(richiesta.dal) ? richiesta.dal : (richiesta.al as string);
    al = valida(richiesta.al) ? richiesta.al : oggi;
    if (dal > al) [dal, al] = [al, dal];
    if (al > oggi) al = oggi;
    if (dal > al) dal = al;
  } else {
    const n = Math.min(MASSIMO_GIORNI, Math.max(1, parseInt(richiesta.giorni ?? "7", 10) || 7));
    dal = spostaGiorno(al, -(n - 1));
  }
  const limite = spostaGiorno(al, -(MASSIMO_GIORNI - 1));
  if (dal < limite) dal = limite;
  const elenco: string[] = [];
  for (let g = dal; g <= al; g = spostaGiorno(g, 1)) elenco.push(g);
  return elenco;
}
