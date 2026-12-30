import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dataValida, finestraServizio, giornoServizioOggi } from "@/lib/conti";
import { pizzeJePerSede, pizzePerSede, type PizzeSede } from "@/lib/pizze-fatte";
import { quotePerOrdini } from "@/lib/quote-db";
import { venditeBanco } from "@/lib/banco-db";
import { TRANCI, contaTranci } from "@/lib/banco";

export const dynamic = "force-dynamic";

const num = (d: any): number => Number(d?.toString?.() ?? d ?? 0) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Consegna = { ordineId: string; stato: string; consegnataAt: Date | null; fattorinoId: string | null; fattorinoNome: string | null };

// GET /api/conti?data=YYYY-MM-DD&sedeId=xxx|tutte
// Conti di una serata (dalle 5:00 alle 5:00 del giorno dopo): domicilio (con i rider), asporto, tavolo, Just Eat e totale.
// Super admin: una sede a scelta o tutte; gli altri: sempre e solo la propria sede.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  const user = session.user as any;
  const { searchParams } = new URL(req.url);

  const superAdmin = user.ruolo === "super_admin";
  if (!superAdmin && !user.sedeId) return NextResponse.json({ error: "Permesso negato" }, { status: 403 });
  const sedeParam = searchParams.get("sedeId");
  const sedeFiltro: string | undefined = superAdmin ? (sedeParam && sedeParam !== "tutte" ? sedeParam : undefined) : user.sedeId;

  const dataParam = searchParams.get("data");
  const { data, inizio, fine } = finestraServizio(dataValida(dataParam) ? dataParam : giornoServizioOggi());

  const ordini = await prisma.ordine.findMany({
    where: { ...(sedeFiltro && { sedeId: sedeFiltro }), createdAt: { gte: inizio, lt: fine }, stato: { not: "annullato" } },
    select: {
      id: true, numeroOrdine: true, sedeId: true, tipo: true, canale: true, stato: true, totale: true, costoConsegna: true,
      metodoPagamento: true, clienteNome: true, clienteIndirizzo: true, createdAt: true, sede: { select: { nome: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  // Chi ha consegnato (tabella `consegne` dell'app dei rider, stesso database): sola lettura.
  const idDomicilio = ordini.filter((o) => o.tipo === "domicilio").map((o) => o.id);
  const consegne = new Map<string, Consegna>();
  let consegneOk = true;
  if (idDomicilio.length) {
    try {
      const righe = await prisma.$queryRaw<Consegna[]>`
        SELECT c.ordine_id::text AS "ordineId", c.stato::text AS "stato", c.consegnata_at AS "consegnataAt",
               f.id::text AS "fattorinoId", f.nome AS "fattorinoNome"
        FROM consegne c LEFT JOIN fattorini f ON f.id = c.fattorino_id
        WHERE c.ordine_id = ANY(${idDomicilio}::uuid[])
      `;
      righe.forEach((r) => consegne.set(r.ordineId, r));
    } catch (e: any) {
      consegneOk = false;
      console.error("Conti: tabella consegne non leggibile:", e?.message ?? e);
    }
  }

  // Rider attivi (tabella `fattorini` dell'app dei rider): servono al menu «Assegna a…».
  let riderDisponibili: { id: string; nome: string; sedeId: string | null }[] = [];
  try {
    riderDisponibili = await prisma.$queryRaw<{ id: string; nome: string; sedeId: string | null }[]>`
      SELECT id::text AS "id", nome, sede_id::text AS "sedeId" FROM fattorini WHERE attivo = true ORDER BY nome
    `;
  } catch (e: any) {
    console.error("Conti: tabella fattorini non leggibile:", e?.message ?? e);
  }

  // Conti divisi: contanti e POS si leggono dalle quote pagate.
  const quote = await quotePerOrdini(ordini.filter((o) => o.tipo !== "domicilio").map((o) => o.id));
  const dto = ordini.map((o) => {
    const c = consegne.get(o.id);
    const q = quote.get(o.id);
    const inQuote = (m: string) => r2((q ?? []).filter((x) => x.metodo === m).reduce((a, x) => a + x.centesimi, 0) / 100);
    return {
      id: o.id, numero: o.numeroOrdine, ora: o.createdAt, sedeId: o.sedeId, sede: o.sede?.nome ?? "", tipo: o.tipo, canale: o.canale,
      stato: o.stato, totale: num(o.totale), costoConsegna: num(o.costoConsegna),
      // L'app clienti salva «carta», la cassa «pos»: per i conti sono la stessa cosa (carta con il POS).
      metodo: o.metodoPagamento === "carta" ? "pos" : o.metodoPagamento,
      cliente: o.clienteNome, indirizzo: o.clienteIndirizzo,
      diviso: q ? { contanti: inQuote("contanti"), pos: inQuote("pos") } : null,
      riderId: c?.fattorinoId ?? null, riderNome: c?.fattorinoNome ?? null, consegnaStato: c?.stato ?? null, consegnataAt: c?.consegnataAt ?? null,
    };
  });

  // ── DOMICILIO: per rider ─────────────────────────────────────────────────────────────
  const dom = dto.filter((o) => o.tipo === "domicilio");
  type Gruppo = {
    riderId: string | null; nome: string; consegne: number; totale: number; costoConsegna: number; contanti: number; pos: number;
    contantiDaVersare: number; contantiNonChiusi: number; nonChiuse: number; ordini: typeof dto;
  };
  const gruppi = new Map<string, Gruppo>();
  const totDom = { ordini: 0, totale: 0, costoConsegna: 0, contanti: 0, pos: 0, senzaMetodo: 0, contantiDaVersare: 0, contantiNonChiusi: 0, nonChiuse: 0, senzaRider: 0 };
  for (const o of dom) {
    const chiave = o.riderId ?? "nessuno";
    let g = gruppi.get(chiave);
    if (!g) {
      g = {
        riderId: o.riderId, nome: o.riderId ? (o.riderNome ?? "Rider") : "Senza rider", consegne: 0, totale: 0, costoConsegna: 0, contanti: 0, pos: 0,
        contantiDaVersare: 0, contantiNonChiusi: 0, nonChiuse: 0, ordini: [],
      };
      gruppi.set(chiave, g);
    }
    const chiusa = o.consegnaStato === "consegnata";
    g.consegne++; g.totale += o.totale; g.costoConsegna += o.costoConsegna; g.ordini.push(o);
    totDom.ordini++; totDom.totale += o.totale; totDom.costoConsegna += o.costoConsegna;
    if (o.metodo === "contanti") {
      g.contanti += o.totale; totDom.contanti += o.totale;
      if (chiusa) { g.contantiDaVersare += o.totale; totDom.contantiDaVersare += o.totale; }
      else { g.contantiNonChiusi += o.totale; totDom.contantiNonChiusi += o.totale; }
    } else if (o.metodo === "pos") { g.pos += o.totale; totDom.pos += o.totale; }
    else totDom.senzaMetodo += o.totale;
    if (o.riderId && !chiusa) { g.nonChiuse++; totDom.nonChiuse++; }
    if (!o.riderId) totDom.senzaRider++;
  }
  const rider = Array.from(gruppi.values())
    .sort((a, b) => (a.riderId === null ? 1 : 0) - (b.riderId === null ? 1 : 0) || a.nome.localeCompare(b.nome))
    .map((g) => ({
      ...g, totale: r2(g.totale), costoConsegna: r2(g.costoConsegna), contanti: r2(g.contanti), pos: r2(g.pos),
      contantiDaVersare: r2(g.contantiDaVersare), contantiNonChiusi: r2(g.contantiNonChiusi),
    }));

  // ── ASPORTO e TAVOLO ─────────────────────────────────────────────────────────────────
  const somma = (lista: typeof dto) => ({ ordini: lista.length, totale: r2(lista.reduce((a, o) => a + o.totale, 0)) });
  const asp = dto.filter((o) => o.tipo === "asporto");
  const tav = dto.filter((o) => o.tipo === "tavolo");
  // Come è stato incassato. Senza metodo: «da incassare» se l'ordine è ancora aperto, «senza metodo» se è già chiuso.
  const perMetodo = (lista: typeof dto) => {
    const m = { contanti: 0, pos: 0, daIncassare: 0, senzaMetodo: 0 };
    for (const o of lista) {
      let scoperto = 0;
      if (o.diviso) {
        m.contanti += o.diviso.contanti; m.pos += o.diviso.pos;
        scoperto = Math.max(0, r2(o.totale - o.diviso.contanti - o.diviso.pos));
      } else if (o.metodo === "contanti") m.contanti += o.totale;
      else if (o.metodo === "pos") m.pos += o.totale;
      else scoperto = o.totale;
      m[o.stato === "consegnato" ? "senzaMetodo" : "daIncassare"] += scoperto;
    }
    return { contanti: r2(m.contanti), pos: r2(m.pos), daIncassare: r2(m.daIncassare), senzaMetodo: r2(m.senzaMetodo) };
  };
  const metodiAsporto = perMetodo(asp), metodiTavolo = perMetodo(tav);
  const perCanale = (["walk_in", "telefono", "online"] as const).map((c) => ({ canale: c, ...somma(asp.filter((o) => o.canale === c)) }));

  // ── JUST EAT (inserito a mano) ───────────────────────────────────────────────────────
  let je = { ok: true, giaPagato: 0, contanti: 0, modificatoDa: null as string | null, modificatoAt: null as Date | null };
  try {
    const righe = await prisma.contiJe.findMany({ where: { giorno: new Date(data + "T00:00:00Z"), ...(sedeFiltro && { sedeId: sedeFiltro }) } });
    je = {
      ok: true,
      giaPagato: r2(righe.reduce((a, r) => a + num(r.giaPagato), 0)),
      contanti: r2(righe.reduce((a, r) => a + num(r.contanti), 0)),
      modificatoDa: sedeFiltro ? (righe[0]?.utenteNome ?? null) : null,
      modificatoAt: sedeFiltro ? (righe[0]?.updatedAt ?? null) : null,
    };
  } catch (e: any) {
    je.ok = false; // manca la tabella (SQL da eseguire in Supabase)
    console.error("Conti: tabella conti_je non leggibile:", e?.message ?? e);
  }

  // Numero di ordini Just Eat: colonna aggiunta dopo (prisma/sql/conti_je_ordini.sql), letta a parte.
  let jeOrdini: number | null = null;
  try {
    const righe = sedeFiltro
      ? await prisma.$queryRaw<{ n: number }[]>`SELECT COALESCE(SUM(ordini), 0)::int AS "n" FROM conti_je WHERE giorno = ${data}::date AND sede_id = ${sedeFiltro}::uuid`
      : await prisma.$queryRaw<{ n: number }[]>`SELECT COALESCE(SUM(ordini), 0)::int AS "n" FROM conti_je WHERE giorno = ${data}::date`;
    jeOrdini = righe[0]?.n ?? 0;
  } catch (e: any) {
    console.error("Conti: colonna ordini di conti_je non leggibile:", e?.message ?? e);
  }

  // Scontrini battuti a cifra libera (tasti «Just Eat» e «SCONTATO»). I Just Eat sono già dentro la riga Just Eat.
  const liberi = { justeat: { n: 0, contanti: 0, pos: 0 }, scontato: { n: 0, contanti: 0, pos: 0 } };
  try {
    const righe = sedeFiltro
      ? await prisma.$queryRaw<{ tipo: "justeat" | "scontato"; metodo: "contanti" | "pos"; n: number; c: number }[]>`SELECT tipo, metodo, COUNT(*)::int AS "n", SUM(centesimi)::int AS "c" FROM scontrini_liberi WHERE giorno = ${data}::date AND sede_id = ${sedeFiltro}::uuid GROUP BY tipo, metodo`
      : await prisma.$queryRaw<{ tipo: "justeat" | "scontato"; metodo: "contanti" | "pos"; n: number; c: number }[]>`SELECT tipo, metodo, COUNT(*)::int AS "n", SUM(centesimi)::int AS "c" FROM scontrini_liberi WHERE giorno = ${data}::date GROUP BY tipo, metodo`;
    for (const r of righe) { liberi[r.tipo].n += r.n; liberi[r.tipo][r.metodo] += r.c / 100; }
  } catch (e: any) {
    console.error("Conti: tabella scontrini_liberi non leggibile:", e?.message ?? e);
  }

  // «Scontrini emessi»: solo quelli davvero usciti, per categoria. Just Eat «già pagato» sta nella colonna a parte.
  const vuota = () => ({ contanti: 0, pos: 0, online: 0 });
  const scontrini = { asporto: vuota(), tavolo: vuota(), domicilio: vuota(), justeat: vuota(), scontato: vuota() };
  let scontriniOk = true;
  try {
    const righe = sedeFiltro
      ? await prisma.$queryRaw<{ categoria: "asporto" | "tavolo" | "domicilio"; contanti: number; pos: number }[]>`SELECT categoria, SUM(contanti)::int AS "contanti", SUM(pos)::int AS "pos" FROM scontrini_emessi WHERE giorno = ${data}::date AND sede_id = ${sedeFiltro}::uuid GROUP BY categoria`
      : await prisma.$queryRaw<{ categoria: "asporto" | "tavolo" | "domicilio"; contanti: number; pos: number }[]>`SELECT categoria, SUM(contanti)::int AS "contanti", SUM(pos)::int AS "pos" FROM scontrini_emessi WHERE giorno = ${data}::date GROUP BY categoria`;
    for (const r of righe) { scontrini[r.categoria].contanti = r.contanti / 100; scontrini[r.categoria].pos = r.pos / 100; }
  } catch (e: any) {
    scontriniOk = false;
    console.error("Conti: tabella scontrini_emessi non leggibile:", e?.message ?? e);
  }
  scontrini.justeat = { contanti: liberi.justeat.contanti, pos: 0, online: liberi.justeat.pos };
  scontrini.scontato = { contanti: liberi.scontato.contanti, pos: liberi.scontato.pos, online: 0 };

  // ── PIZZE: nostre (dagli ordini) + Just Eat (a mano) ─────────────────────────────────
  const nostrePerSede = await pizzePerSede(inizio, fine, sedeFiltro).catch(() => new Map<string, PizzeSede>());
  const jePizze = await pizzeJePerSede(data, sedeFiltro);
  const pizzeNostre = Array.from(nostrePerSede.values()).reduce((a, s) => a + s.pizze, 0);
  const pizzeMaxi = Array.from(nostrePerSede.values()).reduce((a, s) => a + s.maxi, 0);
  const pizzeJe = Array.from(jePizze.per.values()).reduce((a, n) => a + n, 0);
  const perTipo = (t: "asporto" | "domicilio" | "tavolo") => Array.from(nostrePerSede.values()).reduce((a, s) => a + (s[t] ?? 0), 0);
  const pizze = {
    ok: jePizze.ok, nostre: pizzeNostre, maxi: pizzeMaxi, justEat: pizzeJe, totale: pizzeNostre + pizzeJe,
    // Le nostre pizze divise per tipo di ordine (la somma dei tre dà «nostre»).
    asporto: perTipo("asporto"), domicilio: perTipo("domicilio"), tavolo: perTipo("tavolo"),
  };

  // ── BANCO (tranci): non sono ordini ──────────────────────────────────────────────────
  const vendite = await venditeBanco(inizio, fine, sedeFiltro);
  const sommaBanco = (lista: typeof vendite) => r2(lista.reduce((a, v) => a + v.totale, 0));
  const banco = {
    vendite: vendite.length, totale: sommaBanco(vendite),
    margherita: vendite.reduce((a, v) => a + v.margherita, 0),
    farcito: vendite.reduce((a, v) => a + v.farcito, 0),
    speciale: vendite.reduce((a, v) => a + v.speciale, 0),
  };

  // Tranci venduti: quelli del banco più quelli messi negli ordini (tavolo, asporto...); i loro soldi stanno già nell'ordine.
  const negliOrdini = contaTranci(await prisma.ordineItem.findMany({
    where: {
      menuItemId: null, sedeExtraId: null, nomeSnapshot: { in: TRANCI.map((t) => t.nome) },
      ordine: { ...(sedeFiltro && { sedeId: sedeFiltro }), createdAt: { gte: inizio, lt: fine }, stato: { not: "annullato" } },
    },
    select: { nomeSnapshot: true, quantita: true },
  }));
  const tranci = {
    margherita: banco.margherita + negliOrdini.margherita,
    farcito: banco.farcito + negliOrdini.farcito,
    speciale: banco.speciale + negliOrdini.speciale,
  };

  const totDomicilio = r2(totDom.totale), totAsporto = somma(asp).totale, totTavolo = somma(tav).totale;
  const totale = {
    domicilio: totDomicilio, asporto: totAsporto, tavolo: totTavolo, banco: banco.totale, justEat: r2(je.giaPagato + je.contanti),
    totalone: r2(totDomicilio + totAsporto + totTavolo + banco.totale + je.giaPagato + je.contanti),
    contantiNoti: r2(totDom.contanti + metodiAsporto.contanti + metodiTavolo.contanti + je.contanti), // domicilio, asporto, tavolo e Just Eat
    carteNote: r2(totDom.pos + metodiAsporto.pos + metodiTavolo.pos + je.giaPagato),                   // POS + Just Eat già pagato
    ordiniInCorso: dto.filter((o) => !["consegnato", "pronto"].includes(o.stato)).length,
  };

  // Super admin su «tutte le sedi»: una riga per sede.
  let perSede: any[] | null = null;
  if (!sedeFiltro) {
    const sedi = await prisma.sede.findMany({ where: { attiva: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } });
    const jePerSede = new Map<string, { g: number; c: number }>();
    try {
      const righe = await prisma.contiJe.findMany({ where: { giorno: new Date(data + "T00:00:00Z") } });
      righe.forEach((r) => jePerSede.set(r.sedeId, { g: num(r.giaPagato), c: num(r.contanti) }));
    } catch { /* tabella assente: nessuna riga Just Eat */ }
    perSede = sedi.map((s) => {
      const mie = dto.filter((o) => o.sedeId === s.id);
      const d = r2(mie.filter((o) => o.tipo === "domicilio").reduce((a, o) => a + o.totale, 0));
      const a = r2(mie.filter((o) => o.tipo === "asporto").reduce((x, o) => x + o.totale, 0));
      const t = r2(mie.filter((o) => o.tipo === "tavolo").reduce((x, o) => x + o.totale, 0));
      const j = jePerSede.get(s.id) ?? { g: 0, c: 0 };
      const b = sommaBanco(vendite.filter((v) => v.sedeId === s.id));
      const pn = nostrePerSede.get(s.id)?.pizze ?? 0, pj = jePizze.per.get(s.id) ?? 0;
      return { sedeId: s.id, nome: s.nome, domicilio: d, asporto: a, tavolo: t, banco: b, justEatGiaPagato: r2(j.g), justEatContanti: r2(j.c), totale: r2(d + a + t + b + j.g + j.c), pizzeNostre: pn, pizzeJustEat: pj, pizzeTotali: pn + pj };
    });
  }

  return NextResponse.json({
    data, sedeId: sedeFiltro ?? null, consegneOk, riderDisponibili,
    domicilio: {
      totali: {
        ...totDom, totale: totDomicilio, costoConsegna: r2(totDom.costoConsegna), contanti: r2(totDom.contanti), pos: r2(totDom.pos),
        contantiDaVersare: r2(totDom.contantiDaVersare), contantiNonChiusi: r2(totDom.contantiNonChiusi), senzaMetodo: r2(totDom.senzaMetodo),
      },
      rider,
    },
    asporto: { ...somma(asp), ...metodiAsporto, perCanale, ordini: asp },
    tavolo: { ...somma(tav), ...metodiTavolo, ordini: tav },
    banco, tranci, liberi, scontrini, scontriniOk, je: { ...je, ordini: jeOrdini }, pizze, totale, perSede,
  });
}
