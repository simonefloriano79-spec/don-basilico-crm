import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { pizzeJePerGiorno, pizzeRiga } from "@/lib/pizze-fatte";
import { leggiComboConfig } from "@/lib/combo";
import { venditeBanco } from "@/lib/banco-db";
import { NOME_COPERTO } from "@/lib/coperto";
import { sommaTranci, tranciVenduti } from "@/lib/tranci-venduti";
import { finestraServizio, giornoServizioOggi } from "@/lib/conti";
import { giorniDelPeriodo } from "@/lib/report-periodo";

const r2 = (n: number) => Math.round(n * 100) / 100;
type Voce = { ordini: number; pizze: number; incasso: number };
const voce = (): Voce => ({ ordini: 0, pizze: 0, incasso: 0 });

// GET /api/statistiche?giorni=7&sedeId=xxx  oppure  ?dal=yyyy-MM-dd&al=yyyy-MM-dd
// I giorni sono serate di lavoro (dalle 5:00 alle 5:00, ora di Roma), come nei Conti.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });

  const user = session.user as any;
  const { searchParams } = new URL(req.url);
  const sedeId = searchParams.get("sedeId");

  const sedeFilter = user.ruolo === "super_admin" ? (sedeId || undefined) : user.sedeId;

  const elenco = giorniDelPeriodo(
    { dal: searchParams.get("dal"), al: searchParams.get("al"), giorni: searchParams.get("giorni") },
    giornoServizioOggi()
  );
  const dal = elenco[0], al = elenco[elenco.length - 1];
  const { inizio } = finestraServizio(dal);
  const { fine } = finestraServizio(al);

  // Raggruppa per giorno
  // `incasso` = incasso totale del giorno (CRM + Just Eat); `incassoCrm` e `incassoJe` ne sono le due parti.
  const perGiorno: Record<string, { data: string; ordini: number; incasso: number; incassoCrm: number; incassoJe: number; pizze: number; pizzeCrm: number; pizzeJe: number; tranci: number }> = {};
  for (const d of elenco) {
    const [y, m, g] = d.split("-").map(Number);
    perGiorno[d] = { data: format(new Date(y, m - 1, g), "EEE d/M", { locale: it }), ordini: 0, incasso: 0, incassoCrm: 0, incassoJe: 0, pizze: 0, pizzeCrm: 0, pizzeJe: 0, tranci: 0 };
  }

  // Ordini del periodo (annullati esclusi), con le righe per contare le pizze (maxi = 1, combo = pizze contenute).
  const ordini = await prisma.ordine.findMany({
    where: { ...(sedeFilter && { sedeId: sedeFilter }), createdAt: { gte: inizio, lt: fine }, stato: { not: "annullato" } },
    select: {
      createdAt: true, totale: true, canale: true, tipo: true,
      sede: { select: { nome: true } },
      items: { select: { quantita: true, nomeSnapshot: true, menuItem: { select: { categoria: true, comboConfig: true } }, sedeExtra: { select: { categoria: true } } } },
    },
  });

  // Provenienza (da dove è arrivato l'ordine) e tipo (come esce dalla pizzeria): stessi nomi dei Conti.
  const canali: Record<"walk_in" | "telefono" | "online", Voce> = { walk_in: voce(), telefono: voce(), online: voce() };
  const tipi: Record<"asporto" | "domicilio" | "tavolo", Voce> = { asporto: voce(), domicilio: voce(), tavolo: voce() };
  const incassoPerSedeMap: Record<string, number> = {};
  const aggiungiSede = (nome: string, importo: number) => { incassoPerSedeMap[nome] = (incassoPerSedeMap[nome] ?? 0) + importo; };

  for (const o of ordini) {
    const g = perGiorno[giornoServizioOggi(o.createdAt)];
    if (!g) continue;
    const totale = parseFloat(o.totale.toString());
    const pizze = o.items.reduce(
      (a, i) => a + pizzeRiga(i.menuItem?.categoria ?? i.sedeExtra?.categoria, i.nomeSnapshot, i.quantita, leggiComboConfig(i.menuItem?.comboConfig)?.pizze).pizze, 0);
    g.ordini++; g.incasso += totale; g.incassoCrm += totale; g.pizze += pizze; g.pizzeCrm += pizze;
    for (const v of [canali[o.canale as keyof typeof canali], tipi[o.tipo as keyof typeof tipi]]) {
      if (v) { v.ordini++; v.pizze += pizze; v.incasso += totale; }
    }
    aggiungiSede(o.sede?.nome?.replace("Don Basilico ", "") ?? "—", totale);
  }

  (await pizzeJePerGiorno(dal, sedeFilter)).forEach((n, giorno) => {
    const g = perGiorno[giorno];
    if (g) { g.pizzeJe += n; g.pizze += n; }
  });

  const sedi = await prisma.sede.findMany({ select: { id: true, nome: true } });
  const nomeSede = new Map(sedi.map((s) => [s.id, s.nome.replace("Don Basilico ", "")]));

  // Incasso Just Eat inserito a mano nei Conti (già pagato + contanti), per serata e per sede. Se manca la tabella: zero.
  let jeTotale = 0;
  try {
    const righeJe = await prisma.contiJe.findMany({
      where: { giorno: { gte: new Date(dal + "T00:00:00Z"), lte: new Date(al + "T00:00:00Z") }, ...(sedeFilter && { sedeId: sedeFilter }) },
      select: { sedeId: true, giorno: true, giaPagato: true, contanti: true },
    });
    for (const r of righeJe) {
      const importo = parseFloat(r.giaPagato.toString()) + parseFloat(r.contanti.toString());
      const d = r.giorno.toISOString().slice(0, 10);
      if (!perGiorno[d] || !importo) continue;
      perGiorno[d].incassoJe += importo;
      perGiorno[d].incasso += importo;
      jeTotale += importo;
      aggiungiSede(nomeSede.get(r.sedeId) ?? "—", importo);
    }
  } catch (e: any) {
    console.error("Statistiche: Just Eat non leggibile:", e?.message ?? e);
  }

  // Top prodotti nel periodo
  // Per prodotto: pezzi venduti e importo (prezzo della riga × quantità, senza consegna né sconti sull'ordine).
  const righe = await prisma.ordineItem.findMany({
    where: {
      nomeSnapshot: { not: NOME_COPERTO },
      ordine: {
        createdAt: { gte: inizio, lt: fine },
        stato: { not: "annullato" },
        ...(sedeFilter && { sedeId: sedeFilter }),
      },
    },
    select: { nomeSnapshot: true, quantita: true, prezzoSnapshot: true },
  });
  const perProdotto = new Map<string, { nome: string; quantita: number; importo: number }>();
  for (const r of righe) {
    const p = perProdotto.get(r.nomeSnapshot) ?? { nome: r.nomeSnapshot, quantita: 0, importo: 0 };
    p.quantita += r.quantita;
    p.importo += parseFloat(r.prezzoSnapshot.toString()) * r.quantita;
    perProdotto.set(r.nomeSnapshot, p);
  }
  const prodotti = Array.from(perProdotto.values());
  const topProdotti = [...prodotti].sort((a, b) => b.quantita - a.quantita).slice(0, 10);
  const topProdottiValore = [...prodotti]
    .map((p) => ({ ...p, importo: r2(p.importo) }))
    .sort((a, b) => b.importo - a.importo)
    .slice(0, 10);

  // Vendite al banco (tranci): incasso del CRM senza ordine.
  const vendite = await venditeBanco(inizio, fine, sedeFilter);
  const banco = { vendite: 0, incasso: 0 };
  for (const v of vendite) {
    const g = perGiorno[giornoServizioOggi(v.createdAt)];
    if (!g) continue;
    g.incasso += v.totale;
    g.incassoCrm += v.totale;
    banco.vendite++;
    banco.incasso += v.totale;
    aggiungiSede(nomeSede.get(v.sedeId) ?? "—", v.totale);
  }

  // Tranci venduti nel periodo (banco + ordini), per giorno e per tipo.
  const tranci = await tranciVenduti(inizio, fine, sedeFilter).catch(() => []);
  for (const t of tranci) {
    const g = perGiorno[giornoServizioOggi(t.createdAt)];
    if (g) g.tranci += t.q.margherita + t.q.farcito + t.q.speciale;
  }

  const giorni = Object.values(perGiorno);
  const somma = (campo: "ordini" | "incasso" | "incassoCrm" | "pizze" | "pizzeCrm" | "pizzeJe") => giorni.reduce((a, g) => a + g[campo], 0);
  const incassoTotale = r2(somma("incasso"));
  const arrotonda = (v: Voce): Voce => ({ ...v, incasso: r2(v.incasso) });

  return NextResponse.json({
    periodo: { giorni: elenco.length, dal, al },
    graficoDati: giorni,
    topProdotti: topProdotti.map((p) => ({ nome: p.nome, quantita: p.quantita })),
    topProdottiValore: topProdottiValore.map((p) => ({ nome: p.nome, quantita: p.quantita, importo: p.importo })),
    incassoPerSede: Object.entries(incassoPerSedeMap).map(([nome, incasso]) => ({ nome, incasso: r2(incasso) })).sort((a, b) => b.incasso - a.incasso),
    tranci: sommaTranci(tranci),
    provenienza: {
      walk_in: arrotonda(canali.walk_in), telefono: arrotonda(canali.telefono), online: arrotonda(canali.online),
      // Di Just Eat si conoscono solo incasso e pizze (inseriti a mano nei Conti), non il numero di ordini.
      justEat: { pizze: somma("pizzeJe"), incasso: r2(jeTotale) },
      banco: { vendite: banco.vendite, incasso: r2(banco.incasso) },
    },
    tipi: { asporto: arrotonda(tipi.asporto), domicilio: arrotonda(tipi.domicilio), tavolo: arrotonda(tipi.tavolo) },
    riepilogo: {
      totaleOrdini: somma("ordini"),
      incassoTotale,
      incassoCrm: r2(somma("incassoCrm")),
      incassoJustEat: r2(jeTotale),
      mediaGiornaliera: r2(incassoTotale / elenco.length),
      pizze: somma("pizze"), pizzeCrm: somma("pizzeCrm"), pizzeJe: somma("pizzeJe"),
    },
  });
}
