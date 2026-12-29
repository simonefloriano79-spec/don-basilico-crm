// Scontrini fiscali: il browser del PC collegato alla cassa parla con il «ponte» (ponte-cassa/) sullo stesso PC.
// Il ponte tiene il registro di cosa è uscito e non stampa mai due volte lo stesso ordine.
import { nomePerComanda } from "@/lib/ordine-utils";

const PONTE = "http://localhost:8765";
const CHIAVE = "db-scontrini";

export type Metodo = "contanti" | "pos";
export type Impostazione = { sedeId: string; acceso: boolean; dal: string };
export type Voce = { ordineId: string; stato: "emesso" | "rider" | "errore" | "controlla" | "in_corso"; numero?: string; messaggio?: string };

export function leggiImpostazione(): Impostazione | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? "null");
    return v?.sedeId ? v : null;
  } catch {
    return null;
  }
}
export function salvaImpostazione(v: Impostazione) {
  localStorage.setItem(CHIAVE, JSON.stringify(v));
}

const centesimi = (v: unknown) => Math.round((parseFloat(String(v ?? 0)) || 0) * 100);

// Righe dello scontrino: prodotti e consegna; la differenza con il totale dell'ordine è lo sconto.
export function datiScontrino(o: any, metodo: Metodo) {
  const righe = (o.items ?? [])
    .map((i: any) => {
      const nome = nomePerComanda(i.nomeSnapshot, i.noteItem);
      return { descrizione: i.quantita > 1 ? `${i.quantita} x ${nome}` : nome, centesimi: centesimi(i.prezzoSnapshot) * i.quantita };
    })
    .filter((r: { centesimi: number }) => r.centesimi > 0);
  const consegna = centesimi(o.costoConsegna);
  if (consegna > 0) righe.push({ descrizione: "Consegna", centesimi: consegna });
  const totale = centesimi(o.totale);
  const somma = righe.reduce((a: number, r: { centesimi: number }) => a + r.centesimi, 0);
  // Pagato online con carta: sullo scontrino è pagamento elettronico, qualunque tasto si tocchi.
  return { ordineId: o.id, numero: o.numeroOrdine, metodo: o.metodoPagamento === "carta" ? "pos" : metodo, righe, sconto: somma - totale, totale };
}

async function chiama(percorso: string, corpo?: unknown, attesa = corpo ? 60000 : 12000): Promise<any> {
  const res = await fetch(`${PONTE}${percorso}`, {
    method: corpo ? "POST" : "GET",
    headers: corpo ? { "Content-Type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(attesa),
  });
  if (!res.ok) throw new Error(`Ponte: ${res.status}`);
  return res.json();
}

const PONTE_MUTO = "Il programma della cassa non risponde: controlla che sia acceso";

export async function emettiScontrino(o: any, metodo: Metodo): Promise<Voce> {
  try {
    return await chiama("/scontrino", datiScontrino(o, metodo));
  } catch (e: any) {
    // Tempo scaduto: la richiesta è partita, lo scontrino potrebbe essere uscito. Toccando di nuovo decide il ponte.
    const scaduto = e?.name === "TimeoutError" || e?.name === "AbortError";
    return { ordineId: o.id, stato: scaduto ? "controlla" : "errore", messaggio: scaduto ? "La cassa non ha risposto: guarda se lo scontrino è uscito" : PONTE_MUTO };
  }
}

export async function segnaRider(o: any): Promise<Voce> {
  try {
    return await chiama("/rider", { ordineId: o.id, numero: o.numeroOrdine });
  } catch {
    return { ordineId: o.id, stato: "errore", messaggio: PONTE_MUTO };
  }
}

export async function confermaEsito(ordineId: string, uscito: boolean): Promise<void> {
  await chiama("/esito", { ordineId, uscito });
}

/** `null` = il ponte non risponde. */
export async function leggiRegistro(): Promise<Record<string, Voce> | null> {
  try {
    const d = await chiama("/registro");
    return Object.fromEntries((d.voci ?? []).map((v: Voce) => [v.ordineId, v]));
  } catch {
    return null;
  }
}

export type Chiusura = {
  stato: "fatta" | "controlla" | "errore" | "in_corso";
  quando?: string;
  invio?: "inviata" | "in_attesa" | "fallita" | "sconosciuto" | "";
  messaggio?: string;
};

/** Chiusura fiscale di stasera; `null` = non ancora fatta (o ponte spento). */
export async function leggiChiusura(): Promise<Chiusura | null> {
  try {
    return (await chiama("/chiusura")).chiusura ?? null;
  } catch {
    return null;
  }
}

export async function faiChiusura(forza: boolean): Promise<Chiusura> {
  try {
    // La cassa può metterci più di un minuto a stampare la chiusura.
    return await chiama("/chiusura", { forza }, 120000);
  } catch (e: any) {
    const scaduto = e?.name === "TimeoutError" || e?.name === "AbortError";
    return { stato: scaduto ? "controlla" : "errore", messaggio: scaduto ? "La cassa non ha risposto: guarda se la chiusura è uscita" : PONTE_MUTO };
  }
}
