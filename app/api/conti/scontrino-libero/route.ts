import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { giornoServizioOggi } from "@/lib/conti";

// POST /api/conti/scontrino-libero — registra uno scontrino a cifra libera GIÀ USCITO dalla cassa.
// Quelli «Just Eat» si sommano alla riga Just Eat dei Conti di quella serata (che resta correggibile a mano).
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;
  const b = await req.json().catch(() => ({}));

  const id = String(b.id ?? ""), sedeId = String(b.sedeId ?? "");
  const centesimi = Math.round(Number(b.centesimi));
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(sedeId) || !["justeat", "scontato"].includes(b.tipo)
    || !["contanti", "pos"].includes(b.metodo) || !(centesimi > 0 && centesimi < 10_000_000)) {
    return NextResponse.json({ error: "Dati non validi" }, { status: 400 });
  }
  if (user.ruolo !== "super_admin" && user.sedeId !== sedeId) return NextResponse.json({ error: "Permesso negato" }, { status: 403 });
  // La serata è quella in cui è stato battuto, anche se la registrazione arriva più tardi.
  const quando = new Date(b.quando);
  const giorno = giornoServizioOggi(Number.isNaN(quando.getTime()) ? new Date() : quando);
  const giaPagato = b.metodo === "pos" ? centesimi / 100 : 0;
  const contanti = b.metodo === "contanti" ? centesimi / 100 : 0;

  try {
    await prisma.$transaction(async (tx) => {
      const nuovo = await tx.$executeRaw`
        INSERT INTO scontrini_liberi (id, sede_id, giorno, tipo, metodo, centesimi, utente_id)
        VALUES (${id}::uuid, ${sedeId}::uuid, ${giorno}::date, ${b.tipo}, ${b.metodo}, ${centesimi}, ${user.id ?? null}::uuid)
        ON CONFLICT (id) DO NOTHING
      `;
      if (!nuovo || b.tipo !== "justeat") return;
      await tx.$executeRaw`
        INSERT INTO conti_je (sede_id, giorno, gia_pagato, contanti, ordini, utente_nome, updated_at)
        VALUES (${sedeId}::uuid, ${giorno}::date, ${giaPagato}, ${contanti}, 1, ${user.name ?? null}, now())
        ON CONFLICT (sede_id, giorno) DO UPDATE SET
          gia_pagato = conti_je.gia_pagato + ${giaPagato}, contanti = conti_je.contanti + ${contanti},
          ordini = conti_je.ordini + 1, utente_nome = ${user.name ?? null}, updated_at = now()
      `;
    });
  } catch (e: any) {
    console.error("Scontrino libero non registrato:", e?.message ?? e);
    return NextResponse.json({ error: "Scontrino uscito, ma non riesco a segnarlo nei Conti: riprovo da solo" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
