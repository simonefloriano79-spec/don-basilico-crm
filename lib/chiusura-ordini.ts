// Chiusura degli ordini rimasti attivi. Usata dal lavoro automatico delle 23 (app/api/cron/chiudi-ordini) e dal tasto
// «Chiudi tutti gli ordini attivi» (app/api/ordini/chiudi-tutti). Le regole stanno in lib/chiusura-regole.ts.
// Le consegne dell'app rider (tabella `consegne`) non si toccano; al cliente non parte nessuna notifica.
import { prisma } from "@/lib/prisma";
import { richiedeAccettazione } from "@/lib/accettazione";
import { timbraOrdine, ripristinaSconto } from "@/lib/fedelta";
import { finestraServizio, giornoServizioOggi } from "@/lib/conti";
import { esitoChiusura, orarioOrdine } from "@/lib/chiusura-regole";

async function valuta(opzioni: { sedeId?: string | null; automatica: boolean; adesso: Date }) {
  const { fine } = finestraServizio(giornoServizioOggi(opzioni.adesso));
  const attivi = await prisma.ordine.findMany({
    where: {
      ...(opzioni.sedeId && { sedeId: opzioni.sedeId }),
      stato: { notIn: ["consegnato", "annullato"] },
      createdAt: { lt: fine },
    },
    select: {
      id: true, stato: true, canale: true, daAssistente: true, createdAt: true, modificatoAt: true,
      oraRichiesta: true, oraConsegnaComunicata: true,
      statiLog: { where: { stato: "confermato" }, select: { id: true }, take: 1 },
    },
  });
  return attivi.map((o) => ({
    ordine: o,
    esito: esitoChiusura(
      { ...o, accettatoInPassato: o.statiLog.length > 0 },
      { adesso: opzioni.adesso, fineSerata: fine, automatica: opzioni.automatica }
    ),
  }));
}

/** Quanti ordini chiuderebbe il tasto, senza toccare niente (serve per la domanda di conferma). */
export async function anteprimaChiusura(sedeId?: string | null, adesso: Date = new Date()) {
  const valutati = await valuta({ sedeId, automatica: false, adesso });
  const daChiudere = valutati.filter((v) => v.esito === "consegnato");
  return {
    daChiudere: daChiudere.length,
    prenotatiPiuTardi: daChiudere.filter((v) => orarioOrdine(v.ordine).getTime() > adesso.getTime()).length,
    daAccettare: valutati.filter((v) => v.esito === "da_accettare").length,
  };
}

export async function chiudiOrdiniAttivi(opzioni: { sedeId?: string | null; automatica: boolean; utenteId?: string; adesso?: Date }) {
  const adesso = opzioni.adesso ?? new Date();
  const valutati = await valuta({ sedeId: opzioni.sedeId, automatica: opzioni.automatica, adesso });

  // 1) Consegnati (anche migliaia alla prima esecuzione: si aggiornano a blocchi).
  const daConsegnare = valutati.filter((v) => v.esito === "consegnato").map((v) => v.ordine);
  const nota = opzioni.automatica ? "Chiuso in automatico a fine serata" : "Chiuso con «Chiudi tutti gli ordini attivi»";
  let consegnati = 0;
  for (let i = 0; i < daConsegnare.length; i += 500) {
    const ids = daConsegnare.slice(i, i + 500).map((o) => o.id);
    consegnati += await prisma.$transaction(async (tx) => {
      // Riletti dentro la transazione: chi nel frattempo è stato chiuso o annullato resta com'è.
      const ancora = await tx.ordine.findMany({ where: { id: { in: ids }, stato: { notIn: ["consegnato", "annullato"] } }, select: { id: true } });
      if (!ancora.length) return 0;
      const veri = ancora.map((o) => o.id);
      await tx.ordine.updateMany({ where: { id: { in: veri } }, data: { stato: "consegnato" } });
      await tx.ordineStatoLog.createMany({ data: veri.map((id) => ({ ordineId: id, stato: "consegnato" as const, utenteId: opzioni.utenteId ?? null, note: nota })) });
      return veri.length;
    });
  }
  // Tessera fedeltà: stesso timbro di quando si preme «consegnato» a mano (idempotente, solo app e assistente).
  for (const o of daConsegnare.filter((o) => richiedeAccettazione(o))) {
    await timbraOrdine(o.id).catch((e) => console.error("Chiusura: timbro fedeltà non assegnato", o.id, e?.message ?? e));
  }

  // 2) Ordini dell'app mai accettati: annullati, e lo sconto eventualmente usato torna al cliente.
  let annullati = 0;
  for (const { ordine } of valutati.filter((v) => v.esito === "annullato")) {
    const fatto = await prisma.$transaction(async (tx) => {
      // Solo se è ancora in attesa (la pizzeria potrebbe averlo accettato proprio adesso).
      // modificatoAt si azzera: altrimenti risulterebbe «annullato dal cliente».
      const r = await tx.ordine.updateMany({ where: { id: ordine.id, stato: "nuovo" }, data: { stato: "annullato", modificatoAt: null } });
      if (!r.count) return false;
      await tx.ordineStatoLog.create({ data: { ordineId: ordine.id, stato: "annullato", note: "Annullato in automatico a fine serata: mai accettato" } });
      return true;
    });
    if (!fatto) continue;
    annullati++;
    await ripristinaSconto(ordine.id).catch((e) => console.error("Chiusura: sconto fedeltà non ripristinato", ordine.id, e?.message ?? e));
  }

  return {
    consegnati,
    annullati,
    daAccettare: valutati.filter((v) => v.esito === "da_accettare").length,
    altroGiorno: valutati.filter((v) => v.esito === "altro_giorno").length,
  };
}
