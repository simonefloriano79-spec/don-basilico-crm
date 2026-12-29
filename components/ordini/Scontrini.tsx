"use client";

// Scontrini dal CRM. Si vede SOLO sul PC dove è stato attivato con /ordini?scontrini=1: altrove non cambia niente.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  Impostazione, Metodo, Voce, confermaEsito, emettiScontrino, leggiImpostazione, leggiRegistro, salvaImpostazione, segnaRider,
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

  const aggiorna = useCallback(async () => setRegistro(await leggiRegistro()), []);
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

  const emetti = async (o: any, metodo: Metodo) => {
    avvisa(o, await emettiScontrino(o, metodo));
    aggiorna();
  };
  const rider = async (o: any) => {
    avvisa(o, await segnaRider(o));
    aggiorna();
  };
  const esito = async (o: any, uscito: boolean) => {
    await confermaEsito(o.id, uscito).catch(() => toast.error("Il programma della cassa non risponde"));
    aggiorna();
  };

  // Ordini chiusi da quando l'interruttore è acceso di cui il ponte non sa niente (o con errore).
  const senzaScontrino = (ordini: any[]) =>
    !imp?.acceso || !registro ? [] : ordini.filter((o) =>
      attivi(o) && o.stato === "consegnato" && o.createdAt >= imp.dal && !["emesso", "rider"].includes(registro[o.id]?.stato ?? ""));

  return { imp, registro, attivi, cambia, emetti, rider, esito, senzaScontrino };
}

export type Scontrini = ReturnType<typeof useScontrini>;

export function BarraScontrini({ s, ordini, onApri }: { s: Scontrini; ordini: any[]; onApri: (id: string) => void }) {
  if (!s.imp) return null;
  const mancanti = s.senzaScontrino(ordini);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 12, fontSize: 12.5 }}>
      <button onClick={s.cambia} style={{
        padding: "9px 14px", borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
        background: s.imp.acceso ? "var(--text)" : "#fff", color: s.imp.acceso ? "#fff" : "var(--text-3)",
        border: `1px solid ${s.imp.acceso ? "var(--text)" : "var(--border)"}`,
      }}>🧾 Scontrini dal CRM: {s.imp.acceso ? "ACCESI" : "SPENTI"}</button>
      {s.imp.acceso && s.registro === null && (
        <span style={{ color: "#a8452f", fontWeight: 600 }}>Il programma della cassa non risponde: aprilo, oppure spegni e usa Hyperetail</span>
      )}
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
    </div>
  );
}

// Nel dettaglio di un ordine chiuso: cosa è successo allo scontrino, e come rimediare.
export function ScontrinoOrdine({ s, ordine }: { s: Scontrini; ordine: any }) {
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
          [tasto("È uscito", () => s.esito(ordine, true)), tasto("Non è uscito", () => s.esito(ordine, false))]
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
