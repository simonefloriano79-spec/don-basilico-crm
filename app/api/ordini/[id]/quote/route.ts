import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { calcolaQuota, centesimiDi, pagato, type Richiesta } from "@/lib/conto-diviso";
import { quoteDi } from "@/lib/quote-db";
import { richiedeAccettazione } from "@/lib/accettazione";
import { timbraOrdine } from "@/lib/fedelta";

// POST /api/ordini/[id]/quote — incassa una quota del conto diviso. L'ultima chiude l'ordine.
// DELETE — toglie l'ultima quota (tasto sbagliato): l'ordine torna aperto.

class Rifiuto extends Error {
  constructor(message: string, public stato = 400) { super(message); }
}

async function conOrdineBloccato<T>(id: string, fare: (tx: any, ordine: any, utente: any) => Promise<T>) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;
  try {
    const esito = await prisma.$transaction(async (tx) => {
      // Blocco sulla riga dell'ordine: due tocchi (o due tablet) non incassano due volte la stessa quota.
      await tx.$queryRaw`SELECT id FROM ordini WHERE id = ${id}::uuid FOR UPDATE`;
      const ordine = await tx.ordine.findUnique({ where: { id }, include: { items: true } });
      if (!ordine) throw new Rifiuto("Ordine non trovato", 404);
      if (user.ruolo !== "super_admin" && ordine.sedeId !== user.sedeId) throw new Rifiuto("Permesso negato", 403);
      if (ordine.tipo === "domicilio") throw new Rifiuto("Il conto si divide solo per asporto e tavolo");
      if (ordine.stato === "annullato") throw new Rifiuto("Ordine annullato");
      return fare(tx, ordine, user);
    });
    return NextResponse.json(esito);
  } catch (e: any) {
    if (e instanceof Rifiuto) return NextResponse.json({ error: e.message }, { status: e.stato });
    console.error("Conto diviso:", e?.message ?? e);
    const manca = String(e?.message).includes("ordine_quote");
    return NextResponse.json({ error: manca ? "Il conto diviso non è ancora attivo (manca l'aggiornamento del database)" : "Non riesco a registrare la quota, riprova" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json();
  if (!["contanti", "pos"].includes(body.metodo)) return NextResponse.json({ error: "Contanti o POS?" }, { status: 400 });
  const richiesta: Richiesta = body.tipo === "parti"
    ? { tipo: "parti", parti: Number(body.parti) }
    : { tipo: "cose", righe: Array.isArray(body.righe) ? body.righe : [] };

  let chiuso = false;
  const risposta = await conOrdineBloccato(params.id, async (tx, ordine, user) => {
    if (ordine.pagato || ordine.stato === "consegnato") throw new Rifiuto("Il conto risulta già chiuso", 409);
    if (richiedeAccettazione(ordine) && ordine.stato === "nuovo") throw new Rifiuto("Prima accetta l'ordine");
    const quote = await quoteDi(ordine.id, tx);
    // La cassa dice quante quote vedeva: se nel frattempo ne è entrata un'altra, si ricarica.
    if (body.gia !== quote.length) throw new Rifiuto("Il conto è cambiato: controlla le quote e riprova", 409);
    const q = calcolaQuota(ordine, quote, richiesta);
    if ("errore" in q) throw new Rifiuto(q.errore);

    await tx.$executeRaw`
      INSERT INTO ordine_quote (ordine_id, tipo, metodo, centesimi, parti, righe, utente_id, created_at)
      VALUES (${ordine.id}::uuid, ${richiesta.tipo}, ${body.metodo}, ${q.centesimi}, ${q.parti}, ${JSON.stringify(q.righe)}::jsonb, ${user.id ?? null}::uuid, clock_timestamp())
    `;
    const tutte = await quoteDi(ordine.id, tx);
    const resta = centesimiDi(ordine.totale) - pagato(tutte);
    chiuso = resta <= 0;
    if (chiuso) {
      const metodi = new Set(tutte.map((x) => x.metodo));
      await tx.ordine.update({
        where: { id: ordine.id },
        data: { stato: "consegnato", pagato: true, metodoPagamento: metodi.size === 1 ? body.metodo : "misto" },
      });
      await tx.ordineStatoLog.create({ data: { ordineId: ordine.id, stato: "consegnato", utenteId: user.id, note: `Conto diviso in ${tutte.length} quote` } });
    }
    return { quote: tutte, chiuso };
  });
  if (chiuso) await timbraOrdine(params.id).catch((e) => console.error("Timbro fedeltà non assegnato", e));
  return risposta;
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return conOrdineBloccato(params.id, async (tx, ordine, user) => {
    const quote = await quoteDi(ordine.id, tx);
    const ultima = quote[quote.length - 1];
    if (!ultima) throw new Rifiuto("Non ci sono quote da togliere");
    await tx.$executeRaw`DELETE FROM ordine_quote WHERE id = ${ultima.id}::uuid`;
    if (ordine.pagato) {
      await tx.ordine.update({ where: { id: ordine.id }, data: { stato: "pronto", pagato: false, metodoPagamento: null } });
      await tx.ordineStatoLog.create({ data: { ordineId: ordine.id, stato: "pronto", utenteId: user.id, note: "Tolta l'ultima quota: conto riaperto" } });
    }
    return { quote: quote.slice(0, -1), chiuso: false };
  });
}
