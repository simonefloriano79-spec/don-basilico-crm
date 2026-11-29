// Dove mandare il navigatore del rider: l'indirizzo si cerca DENTRO la zona di consegna della pizzeria, così una via con
// lo stesso nome in un altro paese non può vincere. Se non si trova niente di sicuro, si manda il testo col comune.
import { prisma } from "@/lib/prisma";
import { COMUNI_VICINI, comuneScritto, parolaDellaVia, pulisciIndirizzo, senzaAccenti } from "@/lib/indirizzo";

export type Destinazione = { destinazione: string; esito: "punto" | "via" | "testo"; comune: string | null };

// Comuni da provare, per prima la città della pizzeria.
const VICINI: Record<string, string[]> = {
  pescara: ["Montesilvano", "Spoltore", "San Giovanni Teatino", "Francavilla al Mare"],
  montesilvano: ["Pescara", "Città Sant'Angelo", "Silvi", "Cappelle sul Tavo"],
  chieti: ["San Giovanni Teatino", "Cepagatti", "Ripa Teatina", "Pescara"],
};
const TIPI_PUNTO = ["street_address", "premise", "subpremise", "establishment", "point_of_interest"];
const TIPI_VIA = [...TIPI_PUNTO, "route", "intersection"];

const cittaSede = (citta: string) => (/^chieti/i.test(citta) ? "Chieti" : citta);

export function testoDiRipiego(indirizzo: string, citta: string): string {
  const t = pulisciIndirizzo(indirizzo);
  return comuneScritto(t) ? t : `${t}, ${cittaSede(citta)}`;
}

async function nellaZona(sedeId: string, lat: number, lng: number): Promise<boolean> {
  const r = await prisma.$queryRaw<{ dentro: boolean }[]>`
    SELECT CASE
      WHEN zona IS NOT NULL THEN ST_Contains(zona::geometry, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326))
      ELSE ST_DistanceSphere(ST_MakePoint(lng::float8, lat::float8), ST_MakePoint(${lng}::float8, ${lat}::float8)) <= COALESCE(raggio_km, 5) * 1000
    END AS dentro
    FROM sedi_copertura WHERE sede_id = ${sedeId}::uuid`;
  // Sede senza zona disegnata: si accetta ciò che sta nei dintorni (area di Pescara e Chieti).
  return r.length ? !!r[0].dentro : lat > 42.25 && lat < 42.6 && lng > 13.95 && lng < 14.35;
}

async function cercaGoogle(testo: string): Promise<any[]> {
  const chiave = process.env.GOOGLE_MAPS_API_KEY;
  if (!chiave) throw new Error("GOOGLE_MAPS_API_KEY non configurata");
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", testo);
  url.searchParams.set("region", "it");
  url.searchParams.set("components", "country:IT");
  url.searchParams.set("bounds", "42.25,13.95|42.60,14.35");
  url.searchParams.set("key", chiave);
  const data = await (await fetch(url.toString(), { signal: AbortSignal.timeout(6000) })).json();
  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") throw new Error(`Google: ${data.status}`);
  return data.results ?? [];
}

const comuneDi = (r: any): string | null =>
  (r.address_components ?? []).find((c: any) => c.types.includes("administrative_area_level_3"))?.long_name
  ?? (r.address_components ?? []).find((c: any) => c.types.includes("locality"))?.long_name ?? null;

export async function destinazioneConsegna(indirizzo: string, sede: { id: string; citta: string }): Promise<Destinazione> {
  const pulito = pulisciIndirizzo(indirizzo);
  const ripiego: Destinazione = { destinazione: testoDiRipiego(indirizzo, sede.citta), esito: "testo", comune: null };
  const parola = parolaDellaVia(indirizzo);
  const citta = cittaSede(sede.citta);
  const vicini = VICINI[senzaAccenti(citta)] ?? COMUNI_VICINI.slice(0, 4);
  const tentativi = comuneScritto(pulito) ? [pulito] : [`${pulito}, ${citta}`, pulito, ...vicini.map((c) => `${pulito}, ${c}`)];

  let soloVia: Destinazione | null = null;
  try {
    for (const testo of tentativi) {
      for (const r of await cercaGoogle(testo)) {
        const tipi: string[] = r.types ?? [];
        if (!tipi.some((t) => TIPI_VIA.includes(t))) continue;
        if (parola && !senzaAccenti(r.formatted_address ?? "").includes(parola)) continue;
        const { lat, lng } = r.geometry.location;
        if (!(await nellaZona(sede.id, lat, lng))) continue;
        const comune = comuneDi(r);
        const preciso = tipi.some((t) => TIPI_PUNTO.includes(t)) || ["ROOFTOP", "RANGE_INTERPOLATED"].includes(r.geometry.location_type);
        if (preciso) return { destinazione: `${lat},${lng}`, esito: "punto", comune };
        // Trovata solo la via: si tiene il civico scritto in cassa e si aggiunge il comune giusto.
        soloVia ??= { destinazione: comuneScritto(pulito) || !comune ? pulito : `${pulito}, ${comune}`, esito: "via", comune };
      }
      if (soloVia) return soloVia;
    }
  } catch (e: any) {
    console.error("Navigazione: ricerca indirizzo non riuscita:", e?.message ?? e);
  }
  return ripiego;
}
