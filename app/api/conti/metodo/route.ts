import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { quoteDi } from "@/lib/quote-db";

// PATCH /api/conti/metodo — { ordineId, metodo: "contanti" | "pos" }
// Segna o corregge come ha davvero pagato il cliente (domicilio, asporto, tavolo): i conti della serata si basano su questo.
export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;
  const { ordineId, metodo } = await req.json().catch(() => ({}));
  if (!ordineId || !["contanti", "pos"].includes(metodo)) return NextResponse.json({ error: "Dati non validi" }, { status: 400 });

  const ordine = await prisma.ordine.findUnique({ where: { id: ordineId }, select: { sedeId: true } });
  if (!ordine) return NextResponse.json({ error: "Ordine non trovato" }, { status: 404 });
  if (user.ruolo !== "super_admin" && ordine.sedeId !== user.sedeId) return NextResponse.json({ error: "Permesso negato" }, { status: 403 });

  if ((await quoteDi(ordineId).catch(() => [])).length) {
    return NextResponse.json({ error: "Conto diviso: contanti e POS si vedono dalle quote, nella pagina Ordini" }, { status: 400 });
  }
  await prisma.ordine.update({ where: { id: ordineId }, data: { metodoPagamento: metodo } });
  return NextResponse.json({ ok: true });
}
