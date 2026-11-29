import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { destinazioneConsegna } from "@/lib/naviga";

export const dynamic = "force-dynamic";

// GET /api/naviga/:idOrdine        → { destinazione, esito, comune } (lo chiede l'app dei rider)
// GET /api/naviga/:idOrdine?vai=1  → apre direttamente Google Maps (link nella pagina Ordini del CRM)
// Senza accesso, come il QR dello scontrino: l'id dell'ordine è lungo e casuale, e vale solo per consegne recenti.
const CORS = { "Access-Control-Allow-Origin": "https://don-basilico-tracking.vercel.app", Vary: "Origin" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DUE_GIORNI = 48 * 3600 * 1000;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const nonTrovato = NextResponse.json({ error: "Consegna non trovata" }, { status: 404, headers: CORS });
  if (!UUID.test(params.id)) return nonTrovato;
  const ordine = await prisma.ordine.findUnique({
    where: { id: params.id },
    select: { tipo: true, clienteIndirizzo: true, createdAt: true, sede: { select: { id: true, citta: true } } },
  });
  if (!ordine || ordine.tipo !== "domicilio" || !ordine.clienteIndirizzo?.trim() || Date.now() - ordine.createdAt.getTime() > DUE_GIORNI) return nonTrovato;

  const esito = await destinazioneConsegna(ordine.clienteIndirizzo, ordine.sede);
  if (req.nextUrl.searchParams.get("vai")) {
    return NextResponse.redirect(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(esito.destinazione)}`, 302);
  }
  return NextResponse.json(esito, { headers: CORS });
}
