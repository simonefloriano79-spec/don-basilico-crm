import { NextRequest, NextResponse } from "next/server";
import { chiudiOrdiniAttivi } from "@/lib/chiusura-ordini";
import { partiLocali } from "@/lib/slot-ritiro";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/cron/chiudi-ordini — lanciato da Vercel (vercel.json): alle 23 di Roma chiude gli ordini rimasti attivi.
// Vercel ragiona in UTC, quindi è programmato sia alle 21 sia alle 22: d'inverno vale quello delle 22, d'estate quello
// delle 21 (il secondo, a mezzanotte, raccoglie solo gli ultimi). Fuori da 23:00–05:00 non fa niente.
//
// Senza chiave per scelta del titolare (4/12/2026): si controlla solo che la richiesta si presenti come il lavoro
// programmato di Vercel. Ferma browser e robot di passaggio, non chi la imita apposta; anche in quel caso succede solo
// quello che succede comunque alle 23. Se un giorno si imposta CRON_SECRET su Vercel, viene richiesta quella.
export async function GET(req: NextRequest) {
  const segreto = process.env.CRON_SECRET;
  const ammesso = segreto
    ? req.headers.get("authorization") === `Bearer ${segreto}`
    : (req.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (!ammesso) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });

  const { ore } = partiLocali(new Date());
  if (ore < 23 && ore >= 5) return NextResponse.json({ ok: true, saltato: "Non sono ancora le 23" });

  const esito = await chiudiOrdiniAttivi({ automatica: true });
  // I numeri restano nel registro di Vercel, non nella risposta.
  console.log("Chiusura automatica ordini:", JSON.stringify(esito));
  return NextResponse.json({ ok: true });
}
