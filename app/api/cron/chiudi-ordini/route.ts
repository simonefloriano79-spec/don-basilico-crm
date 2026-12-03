import { NextRequest, NextResponse } from "next/server";
import { chiudiOrdiniAttivi } from "@/lib/chiusura-ordini";
import { partiLocali } from "@/lib/slot-ritiro";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/cron/chiudi-ordini — lanciato da Vercel (vercel.json): alle 23 di Roma chiude gli ordini rimasti attivi.
// Vercel ragiona in UTC, quindi è programmato sia alle 21 sia alle 22: d'inverno vale quello delle 22, d'estate quello
// delle 21 (il secondo, a mezzanotte, raccoglie solo gli ultimi). Fuori da 23:00–05:00 non fa niente.
export async function GET(req: NextRequest) {
  const segreto = process.env.CRON_SECRET;
  if (!segreto) {
    console.error("Chiusura automatica: manca la variabile CRON_SECRET su Vercel");
    return NextResponse.json({ error: "Chiusura automatica non configurata" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${segreto}`) {
    return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  }

  const { ore } = partiLocali(new Date());
  if (ore < 23 && ore >= 5) return NextResponse.json({ ok: true, saltato: "Non sono ancora le 23" });

  const esito = await chiudiOrdiniAttivi({ automatica: true });
  console.log("Chiusura automatica ordini:", JSON.stringify(esito));
  return NextResponse.json({ ok: true, ...esito });
}
