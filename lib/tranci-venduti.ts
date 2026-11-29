// Tranci venduti: quelli battuti al banco più quelli messi dentro gli ordini (annullati esclusi).
// Serve a Panoramica, Report e al contatore in cassa; i Conti fanno lo stesso calcolo sulla serata scelta.
import { prisma } from "@/lib/prisma";
import { venditeBanco } from "@/lib/banco-db";
import { NESSUN_TRANCIO, TRANCI, contaTranci, type Quantita } from "@/lib/banco";

export type TranciVenduti = { sedeId: string; createdAt: Date; q: Quantita };

export async function tranciVenduti(inizio: Date, fine?: Date, sedeId?: string): Promise<TranciVenduti[]> {
  const [righe, vendite] = await Promise.all([
    prisma.ordineItem.findMany({
      where: {
        nomeSnapshot: { in: TRANCI.map((t) => t.nome) },
        ordine: { createdAt: { gte: inizio, ...(fine && { lt: fine }) }, stato: { not: "annullato" }, ...(sedeId && { sedeId }) },
      },
      select: { nomeSnapshot: true, quantita: true, ordine: { select: { sedeId: true, createdAt: true } } },
    }),
    venditeBanco(inizio, fine, sedeId),
  ]);
  return [
    ...righe.map((r) => ({ sedeId: r.ordine.sedeId, createdAt: r.ordine.createdAt, q: contaTranci([r]) })),
    ...vendite.map((v) => ({ sedeId: v.sedeId, createdAt: v.createdAt, q: { margherita: v.margherita, farcito: v.farcito, speciale: v.speciale } })),
  ];
}

export function sommaTranci(righe: TranciVenduti[]): Quantita {
  const tot = { ...NESSUN_TRANCIO };
  for (const r of righe) {
    for (const t of TRANCI) tot[t.id] += r.q[t.id];
  }
  return tot;
}
