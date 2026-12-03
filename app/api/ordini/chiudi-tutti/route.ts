import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { anteprimaChiusura, chiudiOrdiniAttivi } from "@/lib/chiusura-ordini";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Ogni sede chiude solo i suoi ordini; il super admin una sede a scelta, oppure tutte.
async function chi(sedeRichiesta: string | null) {
  const session = await getServerSession(authOptions);
  if (!session) return { errore: NextResponse.json({ error: "Non autorizzato" }, { status: 401 }) } as const;
  const user = session.user as any;
  if (user.ruolo === "super_admin") {
    if (sedeRichiesta && !/^[0-9a-f-]{36}$/i.test(sedeRichiesta)) return { errore: NextResponse.json({ error: "Sede non valida" }, { status: 400 }) } as const;
    return { user, sedeId: sedeRichiesta || null } as const;
  }
  if (!user.sedeId) return { errore: NextResponse.json({ error: "Permesso negato" }, { status: 403 }) } as const;
  return { user, sedeId: user.sedeId as string } as const;
}

// GET /api/ordini/chiudi-tutti?sedeId= — quanti ordini si chiuderebbero (non tocca niente).
export async function GET(req: NextRequest) {
  const r = await chi(req.nextUrl.searchParams.get("sedeId"));
  if ("errore" in r) return r.errore;
  return NextResponse.json(await anteprimaChiusura(r.sedeId));
}

// POST /api/ordini/chiudi-tutti { sedeId? } — segna «consegnato» tutti gli ordini attivi (tranne quelli dell'app da
// accettare e le prenotazioni per i giorni successivi).
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const r = await chi(typeof body.sedeId === "string" ? body.sedeId : null);
  if ("errore" in r) return r.errore;
  return NextResponse.json({ ok: true, ...(await chiudiOrdiniAttivi({ sedeId: r.sedeId, automatica: false, utenteId: r.user.id })) });
}
