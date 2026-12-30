"use client";

import { annota, segnaUsciti } from "@/lib/scontrini-da-segnare";
import ScontriniLiberi from "@/components/ordini/ScontriniLiberi";

// Scontrini dal CRM. Si vede SOLO sul PC dove è stato attivato con /ordini?scontrini=1: altrove non cambia niente.
import { useCallback, useEffect, useState, useRef } from "react";
import toast from "react-hot-toast";
import {
  Chiusura, Impostazione, Metodo, Voce, confermaEsito, emettiScontrino, faiChiusura, leggiChiusura, leggiImpostazione, leggiRegistro,
  salvaImpostazione, segnaRider, datiScontrino, scontriniDi, DatiScontrino,
} from "@/lib/scontrino";

export function useScontrini(sedeDaAttivare: string) {
  const [imp, setImp] = useState<Impostazione | null>(null);
  // undefined = non ancora chiesto, null = il ponte non risponde.
  const [registro, setRegistro] = useState<Record<string, Voce> | null | undefined>(undefined);

  useEffect(() => {
    const salvata = leggiImpostazione();
    if (new URLSearchParams(window.location.search).get("scontrini") !== "1") return setImp(salvata);
    if (salvata) return setImp(salvata);
    if (!sedeDaAttivare) return;
    const nuova = { sedeId: sedeDaAttivare, acceso: true, dal: new Date().toISOString() };
    salvaImpostazione(nuova);
    setImp(nuova);
  }, [sedeDaAttivare]);

  const [chiusura, setChiusura] = useState<Chiusura | null>(null);
  const [chiudendo, setChiudendo] = useState(false);
  // Mentre la cassa stampa la chiusura il ponte non risponde ad altro: non va scambiato per "spento".
  const inChiusura = useRef(false);
  const aggiorna = useCallback(async () => {
    if (inChiusura.current) return;
    const r = await leggiRegistro();
    setRegistro(r);
    if (r) segnaUsciti(r);
    if (r) setChiusura(await leggiChiusura());
  }, []);
  useEffect(() => {
    if (!imp?.acceso) return;
    aggiorna();
    const iv = setInterval(aggiorna, 15000);
    return () => clearInterval(iv);
  }, [imp?.acceso, aggiorna]);

  const attivi = (o: any) => !!imp?.acceso && !!o && o.sedeId === imp.sedeId;

  const cambia = () => {
    if (!imp) return;
    // Riaccendendo si riparte da adesso: gli ordini chiusi a interruttore spento hanno lo scontrino fatto a parte.
    const nuova = { ...imp, acceso: !imp.acceso, dal: imp.acceso ? imp.dal : new Date().toISOString() };
    salvaImpostazione(nuova);
    setImp(nuova);
  };

  const avvisa = (o: any, v: Voce) => {
    if (v.stato === "emesso") toast.success(`Scontrino emesso · #${o.numeroOrdine}`);
    else if (v.stato === "rider") toast.success(`#${o.numeroOrdine}: scontrino già fatto dal rider`);
    else toast.error(`#${o.numeroOrdine}: ${v.messaggio ?? "scontrino non emesso"}`, { duration: 12000 });
  };

  const emettiDati = async (o: any, dati: DatiScontrino) => {
    annota(o, dati);
    avvisa(o, await emettiScontrino(dati));
    await aggiorna();
  };
  const emetti = (o: any, metodo: Metodo) => emettiDati(o, datiScontrino(o, metodo));
  const rider = async (o: any) => {
    // Lo scontrino l'ha fatto il rider: nei Conti va con il metodo segnato sull'ordine.
    annota(o, datiScontrino(o, o.metodoPagamento === "pos" ? "pos" : "contanti"));
    avvisa(o, await segnaRider(o));
    aggiorna();
  };
  const esito = async (chiave: string, uscito: boolean) => {
    await confermaEsito(chiave, uscito).catch(() => toast.error("Il programma della cassa non risponde"));
    aggiorna();
  };

  const chiudiCassa = async (ordini: any[]) => {
    const aperti = ordini.filter((o) => attivi(o) && !["consegnato", "annullato"].includes(o.stato)).length;
    const mancanti = senzaScontrino(ordini).length;
    const avvisi = [
      chiusura && `ATTENZIONE: la chiusura di stasera risulta già fatta alle ${orario(chiusura.quando)}.`,
      aperti > 0 && `Ordini ancora aperti: ${aperti}.`,
      mancanti > 0 && `Ordini senza scontrino: ${mancanti}.`,
    ].filter(Boolean);
    if (!confirm(`${avvisi.length ? avvisi.join("\n") + "\n\n" : ""}Fare la CHIUSURA FISCALE adesso?\n\nNon si può annullare.`)) return;
    setChiudendo(true);
    inChiusura.current = true;
    const c = await faiChiusura(!!chiusura);
    inChiusura.current = false;
    setChiudendo(false);
    if (c.stato === "fatta") toast.success("Chiusura fiscale fatta");
    else toast.error(c.messaggio ?? "Chiusura non riuscita", { duration: 15000 });
    aggiorna();
  };

  // Ordini chiusi da quando l'interruttore è acceso di cui il ponte non sa niente (o con errore).
  const senzaScontrino = (ordini: any[]) =>
    !imp?.acceso || !registro ? [] : ordini.filter((o) =>
      attivi(o) && o.createdAt >= imp.dal && (o.quote?.length
        // Conto diviso: ogni scontrino atteso (chi ha già pagato le sue cose lo deve avere anche a conto aperto).
        ? scontriniDi(o).some((s) => registro[s.chiave]?.stato !== "emesso")
        : o.stato === "consegnato" && !["emesso", "rider"].includes(registro[o.id]?.stato ?? "")));

  return { imp, registro, aggiorna, attivi, cambia, emetti, emettiDati, rider, esito, senzaScontrino, chiusura, chiudendo, chiudiCassa };
}

export type Scontrini = ReturnType<typeof useScontrini>;

const orario = (d?: string) => (d ? new Date(d).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : "?");

const INVIO: Record<string, { testo: string; colore: string }> = {
  inviata: { testo: "inviata all'Agenzia ✓", colore: "#4d7c1c" },
  in_attesa: { testo: "invio all'Agenzia in corso…", colore: "#b4762a" },
  fallita: { testo: "INVIO ALL'AGENZIA FALLITO: chiama l'assistenza della cassa", colore: "#a8452f" },
  sconosciuto: { testo: "invio da controllare sulla cassa", colore: "#b4762a" },
};

function EsitoChiusura({ c }: { c: Chiusura }) {
  if (c.stato !== "fatta") return <span style={{ color: "#a8452f", fontWeight: 600 }}>{c.messaggio ?? "Chiusura da controllare sulla cassa"}</span>;
  const invio = INVIO[c.invio || "sconosciuto"] ?? INVIO.sconosciuto;
  return <span style={{ color: invio.colore, fontWeight: 600 }}>Chiusura fatta alle {orario(c.quando)} · {invio.testo}</span>;
}

export function BarraScontrini({ s, ordini, onApri }: { s: Scontrini; ordini: any[]; onApri: (id: string) => void }) {
  if (!s.imp) return null;
  const mancanti = s.senzaScontrino(ordini);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12, fontSize: 12.5 }}>
      <button onClick={s.cambia} style={{
        padding: "9px 14px", borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
        background: s.imp.acceso ? "var(--text)" : "#fff", color: s.imp.acceso ? "#fff" : "var(--text-3)",
        border: `1px solid ${s.imp.acceso ? "var(--text)" : "var(--border)"}`,
      }}>Scontrini dal CRM: {s.imp.acceso ? "ACCESI" : "SPENTI"}</button>
      {s.imp.acceso && s.registro === null && (
        <span style={{ color: "#a8452f", fontWeight: 600 }}>Il programma della cassa non risponde: aprilo, oppure spegni e usa Hyperetail</span>
      )}
      {s.imp.acceso && <ScontriniLiberi s={s} />}
      {mancanti.length > 0 && (
        <span style={{ color: "#a8452f", fontWeight: 600 }}>
          {mancanti.length === 1 ? "1 ordine senza scontrino:" : `${mancanti.length} ordini senza scontrino:`}{" "}
          {mancanti.slice(0, 8).map((o) => (
            <button key={o.id} onClick={() => onApri(o.id)} style={{
              marginRight: 6, border: "1px solid #a8452f", background: "#fff", color: "#a8452f", borderRadius: 7, padding: "3px 8px", fontWeight: 600, cursor: "pointer",
            }}>#{o.numeroOrdine}</button>
          ))}
        </span>
      )}
      {s.imp.acceso && s.registro && (
        <span style={{ marginLeft: "auto", display: "inline-flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 10 }}>
          {s.chiusura && <EsitoChiusura c={s.chiusura} />}
          <button onClick={() => s.chiudiCassa(ordini)} disabled={s.chiudendo} style={{
            padding: "9px 14px", borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: s.chiudendo ? "wait" : "pointer",
            fontFamily: "var(--font-ui)", background: "#fff", color: "#a8452f", border: "1px solid #a8452f", opacity: s.chiudendo ? 0.6 : 1,
          }}>{s.chiudendo ? "Chiusura in corso…" : "Chiusura fiscale"}</button>
        </span>
      )}
    </div>
  );
}

// Conto diviso: una riga per ogni scontrino, con il tasto per rimediare se non è uscito.
export function StatoScontrini({ s, ordine }: { s: Scontrini; ordine: any }) {
  if (!s.attivi(ordine) || !ordine.quote?.length || s.registro === undefined) return null;
  if (s.registro === null) {
    return <div style={{ fontSize: 12, fontWeight: 600, color: "#a8452f", textAlign: "center" }}>Scontrini non verificabili: il programma della cassa non risponde</div>;
  }
  const bottone = (testo: string, onClick: () => void) => (
    <button key={testo} onClick={onClick} style={{
      background: "#fff", color: "var(--text)", border: "1px solid var(--border)", padding: "7px 12px",
      borderRadius: 9, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
    }}>{testo}</button>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {scontriniDi(ordine).map((a) => {
        const voce = s.registro![a.chiave];
        const ok = voce?.stato === "emesso";
        return (
          <div key={a.chiave} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, color: ok ? "#4d7c1c" : "#a8452f" }}>
            <span>{ok ? "✓ " : ""}Scontrino {a.titolo} (€ {(a.dati.totale / 100).toFixed(2).replace(".", ",")}){ok ? (voce.numero ? ` n. ${voce.numero}` : "") : `: ${voce?.messaggio || "non emesso"}`}</span>
            {!ok && (voce?.stato === "controlla"
              ? [bottone("È uscito", () => s.esito(a.chiave, true)), bottone("Non è uscito", () => s.esito(a.chiave, false))]
              : bottone("Emetti", () => s.emettiDati(ordine, a.dati)))}
          </div>
        );
      })}
    </div>
  );
}

// Nel dettaglio di un ordine chiuso: cosa è successo allo scontrino, e come rimediare.
export function ScontrinoOrdine({ s, ordine }: { s: Scontrini; ordine: any }) {
  if (ordine.quote?.length) return <StatoScontrini s={s} ordine={ordine} />;
  if (!s.attivi(ordine) || ordine.stato !== "consegnato" || s.registro === undefined) return null;
  if (s.registro === null) {
    return <div style={{ fontSize: 12, fontWeight: 600, color: "#a8452f", textAlign: "center" }}>Scontrino non verificabile: il programma della cassa non risponde</div>;
  }
  const voce = s.registro[ordine.id];
  const tasto = (testo: string, onClick: () => void) => (
    <button key={testo} onClick={onClick} style={{
      flex: 1, background: "#fff", color: "var(--text)", border: "1px solid var(--border)", padding: "10px",
      borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
    }}>{testo}</button>
  );
  if (voce?.stato === "emesso" || voce?.stato === "rider") {
    return (
      <div style={{ fontSize: 12.5, fontWeight: 600, color: "#4d7c1c", textAlign: "center" }}>
        {voce.stato === "rider" ? "✓ Scontrino fatto dal rider" : `✓ Scontrino emesso${voce.numero ? ` (n. ${voce.numero})` : ""}`}
      </div>
    );
  }
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: "#a8452f", marginBottom: 6, textAlign: "center" }}>
        {voce?.messaggio || "Scontrino non emesso"}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {voce?.stato === "controlla" ? (
          [tasto("È uscito", () => s.esito(ordine.id, true)), tasto("Non è uscito", () => s.esito(ordine.id, false))]
        ) : (
          [
            tasto("Emetti: contanti", () => s.emetti(ordine, "contanti")),
            tasto("Emetti: POS", () => s.emetti(ordine, "pos")),
            ...(ordine.tipo === "domicilio" ? [tasto("Già fatto dal rider", () => s.rider(ordine))] : []),
          ]
        )}
      </div>
    </div>
  );
}
