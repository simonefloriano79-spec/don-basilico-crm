import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { giornoServizioOggi } from "@/lib/conti";

// POST /api/conti/scontrino-emesso — segna uno scontrino di un ordine GIÀ USCITO (o fatto dal rider), per i Conti.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;
  const b = await req.json().catch(() => ({}));

  const id = String(b.id ?? ""), sedeId = String(b.sedeId ?? "");
  const contanti = Math.round(Number(b.contanti)), pos = Math.round(Number(b.pos));
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(sedeId) || !["asporto", "tavolo", "domicilio"].includes(b.categoria)
    || !(contanti >= 0 && pos >= 0 && contanti + pos > 0 && contanti + pos < 10_000_000)) {
    return NextResponse.json({ error: "Dati non validi" }, { status: 400 });
  }
  if (user.ruolo !== "super_admin" && user.sedeId !== sedeId) return NextResponse.json({ error: "Permesso negato" }, { status: 403 });
  const quando = new Date(b.quando);
  const giorno = giornoServizioOggi(Number.isNaN(quando.getTime()) ? new Date() : quando);

  try {
    await prisma.$executeRaw`
      INSERT INTO scontrini_emessi (id, sede_id, giorno, categoria, contanti, pos)
      VALUES (${id}::uuid, ${sedeId}::uuid, ${giorno}::date, ${b.categoria}, ${contanti}, ${pos})
      ON CONFLICT (id) DO NOTHING
    `;
  } catch (e: any) {
    console.error("Scontrino emesso non registrato:", e?.message ?? e);
    return NextResponse.json({ error: "Non riesco a segnare lo scontrino nei Conti: riprovo da solo" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
