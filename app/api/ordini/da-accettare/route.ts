import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { FILTRO_ACCETTAZIONE } from "@/lib/accettazione";

// Un annullamento del cliente resta da segnalare per 3 ore (come nella lista «attivi» della pagina Ordini).
const ORE_ANNULLATI = 3;

// GET /api/ordini/da-accettare — quanti ordini online attendono l'accettazione
// (della sede dell'utente, o di tutte per il super admin): per il contatore in sidebar.
// Segnala anche le modifiche e gli annullamenti fatti dal cliente, che devono far suonare la cassa.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;

  const righe = await prisma.ordine.findMany({
    where: {
      AND: [
        FILTRO_ACCETTAZIONE,
        {
          OR: [
            { stato: "nuovo" },
            {
              stato: "annullato",
              modificatoAt: { gte: new Date(Date.now() - ORE_ANNULLATI * 3600 * 1000) },
              // Solo quelli annullati dal cliente (app o telefono): quelli che annulla la cassa non devono suonare.
              statiLog: { some: { stato: "annullato", note: { startsWith: "Annullato dal cliente" } } },
            },
          ],
        },
      ],
      ...(user.ruolo !== "super_admin" && user.sedeId ? { sedeId: user.sedeId } : {}),
    },
    select: { id: true, numeroOrdine: true, stato: true, modificheCliente: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  // `ids`: gli ordini in attesa, così il pannello sa quali ha già mostrato (smette di suonare per quelli visualizzati).
  const inAttesa = righe.filter((o) => o.stato === "nuovo");
  const n = inAttesa.length;
  const ids = inAttesa.map((o) => o.id);
  const modificati = inAttesa
    .filter((o) => o.modificheCliente > 0)
    .map((o) => ({ id: o.id, numeroOrdine: o.numeroOrdine, modifiche: o.modificheCliente }));
  const annullati = righe.filter((o) => o.stato === "annullato").map((o) => ({ id: o.id, numeroOrdine: o.numeroOrdine }));

  const sospese = await prisma.sede.findMany({
    where: { attiva: true, ordiniOnlineAttivi: false, ...(user.ruolo !== "super_admin" && user.sedeId ? { id: user.sedeId } : {}) },
    select: { id: true, nome: true },
  });
  return NextResponse.json({ n, ids, modificati, annullati, sospese });
}
