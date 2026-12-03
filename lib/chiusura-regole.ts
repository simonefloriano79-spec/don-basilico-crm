// Cosa fare di un ordine ancora attivo quando si chiude la serata (in automatico alle 23, o con il tasto «Chiudi tutti
// gli ordini attivi»). Logica pura, senza database: l'esecuzione sta in lib/chiusura-ordini.ts.
import { richiedeAccettazione } from "./accettazione";

// Un ordine dell'app appena arrivato non si annulla subito: la pizzeria deve avere il tempo di vederlo.
export const MINUTI_PRIMA_DI_ANNULLARE = 15;

export interface OrdineDaChiudere {
  stato: string;
  canale?: string | null;
  daAssistente?: boolean | null;
  createdAt: Date;
  modificatoAt?: Date | null;
  oraRichiesta: Date;
  oraConsegnaComunicata?: Date | null;
  /** La pizzeria l'ha accettato almeno una volta (per quelli modificati dal cliente e tornati «nuovo»). */
  accettatoInPassato: boolean;
}

export type EsitoChiusura =
  | "consegnato"
  | "annullato" // ordine dell'app mai accettato (solo chiusura automatica)
  | "altro_giorno" // prenotato per un giorno successivo: non si tocca
  | "da_accettare" // ordine dell'app in attesa: lo decide la pizzeria
  | "gia_chiuso";

export function orarioOrdine(o: { oraRichiesta: Date; oraConsegnaComunicata?: Date | null }): Date {
  return o.oraConsegnaComunicata ?? o.oraRichiesta;
}

export function esitoChiusura(
  o: OrdineDaChiudere,
  opzioni: { adesso: Date; fineSerata: Date; automatica: boolean }
): EsitoChiusura {
  if (o.stato === "consegnato" || o.stato === "annullato") return "gia_chiuso";
  const orario = orarioOrdine(o);
  if (orario.getTime() >= opzioni.fineSerata.getTime()) return "altro_giorno";
  if (!richiedeAccettazione(o) || o.stato !== "nuovo") return "consegnato";

  // Ordine dell'app o dell'assistente in attesa di risposta.
  if (!opzioni.automatica) return "da_accettare";
  if (o.accettatoInPassato) return "consegnato";
  const arrivato = (o.modificatoAt ?? o.createdAt).getTime();
  const appenaArrivato = opzioni.adesso.getTime() - arrivato < MINUTI_PRIMA_DI_ANNULLARE * 60000;
  if (appenaArrivato || orario.getTime() > opzioni.adesso.getTime()) return "da_accettare";
  return "annullato";
}
