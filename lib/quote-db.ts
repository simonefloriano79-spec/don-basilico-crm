// Quote dei conti divisi (tabella `ordine_quote`, prisma/sql/ordine_quote.sql). Se la tabella manca, il CRM va avanti
// come prima: nessuna quota.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Quota } from "@/lib/conto-diviso";

type Db = Prisma.TransactionClient | typeof prisma;

export async function quoteDi(ordineId: string, db: Db = prisma): Promise<Quota[]> {
  return db.$queryRaw<Quota[]>`
    SELECT id::text AS "id", tipo, metodo, centesimi, parti, righe FROM ordine_quote
    WHERE ordine_id = ${ordineId}::uuid ORDER BY created_at, id
  `;
}

export async function quotePerOrdini(ids: string[]): Promise<Map<string, Quota[]>> {
  const per = new Map<string, Quota[]>();
  if (!ids.length) return per;
  try {
    const righe = await prisma.$queryRaw<(Quota & { ordineId: string })[]>`
      SELECT ordine_id::text AS "ordineId", id::text AS "id", tipo, metodo, centesimi, parti, righe FROM ordine_quote
      WHERE ordine_id = ANY(${ids}::uuid[]) ORDER BY created_at, id
    `;
    for (const { ordineId, ...q } of righe) per.set(ordineId, [...(per.get(ordineId) ?? []), q]);
  } catch (e: any) {
    console.error("Quote dei conti divisi non leggibili:", e?.message ?? e);
  }
  return per;
}

export async function conQuote<O extends { id: string }>(ordine: O): Promise<O & { quote: Quota[] }> {
  return { ...ordine, quote: (await quotePerOrdini([ordine.id])).get(ordine.id) ?? [] };
}
