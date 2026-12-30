"use client";

// Tasti «Just Eat» e «SCONTATO»: scontrino a cifra libera, senza copiare l'ordine in cassa.
// Ogni scontrino resta annotato su questo PC finché non è uscito E segnato nei Conti: non si perde niente.
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { emettiScontrino, type Metodo } from "@/lib/scontrino";
import type { Scontrini } from "@/components/ordini/Scontrini";

type Tipo = "justeat" | "scontato";
type Libero = { id: string; sedeId: string; tipo: Tipo; metodo: Metodo; centesimi: number; quando: string };

const CHIAVE = "db-scontrini-liberi";
const NOME: Record<Tipo, string> = { justeat: "Just Eat", scontato: "SCONTATO" };
// La riga stampata sullo scontrino.
const DESCRIZIONE: Record<Tipo, string> = { justeat: "Ordine Just Eat", scontato: "Prodotti vari" };
const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace(".", ",")}`;

function leggi(): Libero[] {
  try { return JSON.parse(localStorage.getItem(CHIAVE) ?? "[]"); } catch { return []; }
}

const tasto = (pieno: boolean): React.CSSProperties => ({
  padding: "9px 16px", borderRadius: 9, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "var(--font-ui)",
  border: "1.5px solid var(--text)", background: pieno ? "var(--text)" : "#fff", color: pieno ? "#fff" : "var(--text)",
});

export default function ScontriniLiberi({ s }: { s: Scontrini }) {
  const [sospesi, setSospesi] = useState<Libero[]>([]);
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [cifra, setCifra] = useState("");
  const [invio, setInvio] = useState(false);
  // Lo scontrino che la cassa sta stampando adesso: finché stampa non compare nessuna scritta.
  const [inStampa, setInStampa] = useState("");
  const registrando = useRef(new Set<string>());

  useEffect(() => { setSospesi(leggi()); }, []);
  const salva = (lista: Libero[]) => { localStorage.setItem(CHIAVE, JSON.stringify(lista)); setSospesi(lista); };
  const togli = (id: string) => salva(leggi().filter((x) => x.id !== id));

  // Quelli usciti dalla cassa si segnano nei Conti; se la connessione manca si riprova al giro dopo.
  useEffect(() => {
    for (const x of leggi()) {
      if (s.registro?.[x.id]?.stato !== "emesso" || registrando.current.has(x.id)) continue;
      registrando.current.add(x.id);
      fetch("/api/conti/scontrino-libero", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) })
        .then((r) => { if (r.ok) togli(x.id); })
        .catch(() => {})
        .finally(() => registrando.current.delete(x.id));
    }
  }, [s.registro]);

  const centesimi = Math.round((Number(cifra.replace(",", ".")) || 0) * 100);
  const datiDi = (x: Libero) => ({
    ordineId: x.id, numero: 0, metodo: x.metodo, sconto: 0, totale: x.centesimi,
    righe: [{ descrizione: DESCRIZIONE[x.tipo], centesimi: x.centesimi }],
  });

  const stampa = async (x: Libero) => {
    setInvio(true);
    setInStampa(x.id);
    const v = await emettiScontrino(datiDi(x));
    if (v.stato === "emesso") toast.success(`Scontrino ${NOME[x.tipo]} emesso · ${euro(x.centesimi)}`);
    else toast.error(v.messaggio ?? "Scontrino non emesso", { duration: 12000 });
    await s.aggiorna();
    setInStampa("");
    setInvio(false);
  };

  const emetti = async (metodo: Metodo) => {
    if (!tipo || !s.imp || invio || centesimi <= 0) return;
    if (centesimi > 30000 && !confirm(`Stai per battere ${euro(centesimi)}. Confermi?`)) return;
    const x: Libero = { id: crypto.randomUUID(), sedeId: s.imp.sedeId, tipo, metodo, centesimi, quando: new Date().toISOString() };
    salva([...leggi(), x]);
    setTipo(null);
    setCifra("");
    await stampa(x);
  };

  return (
    <>
      {(["justeat", "scontato"] as const).map((t) => (
        <button key={t} onClick={() => { setTipo(t); setCifra(""); }} style={{ ...tasto(false), background: t === "justeat" ? "#ff8000" : "var(--accent)", borderColor: t === "justeat" ? "#ff8000" : "var(--accent)", color: "#000" }}>{NOME[t]}</button>
      ))}

      {sospesi.map((x) => {
        const voce = s.registro?.[x.id];
        const uscito = voce?.stato === "emesso";
        // Mentre la cassa stampa non si mostra niente.
        if (!uscito && (x.id === inStampa || voce?.stato === "in_corso")) return null;
        return (
          <span key={x.id} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6, color: "#a8452f", fontWeight: 600 }}>
            {NOME[x.tipo]} {euro(x.centesimi)}: {uscito ? "uscito, lo sto segnando nei Conti…" : voce?.messaggio || "scontrino non emesso"}
            {!uscito && (voce?.stato === "controlla" ? (
              <>
                <button onClick={() => s.esito(x.id, true)} style={tasto(false)}>È uscito</button>
                <button onClick={() => s.esito(x.id, false)} style={tasto(false)}>Non è uscito</button>
              </>
            ) : (
              <>
                <button onClick={() => stampa(x)} disabled={invio} style={tasto(false)}>Riprova</button>
                <button onClick={() => { if (confirm(`Scartare lo scontrino di ${euro(x.centesimi)}? Non è uscito e non verrà contato.`)) togli(x.id); }} style={tasto(false)}>Scarta</button>
              </>
            ))}
          </span>
        );
      })}

      {tipo && (
        <div className="con-tastierino" style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(28,29,24,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ width: "100%", maxWidth: 400, background: "var(--surface)", borderRadius: 16, padding: 18, boxShadow: "0 10px 40px rgba(28,29,24,0.28)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 10 }}>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 20 }}>Scontrino {NOME[tipo]}</div>
              <button onClick={() => setTipo(null)} style={tasto(false)}>Chiudi</button>
            </div>
            <input autoFocus inputMode="decimal" data-tast="n" value={cifra} placeholder="0,00" aria-label="Cifra da scontrinare"
              onChange={(e) => {
                const v = e.target.value.replace(/\./g, ",").replace(/[^\d,]/g, "");
                if (/^\d{0,5}(,\d{0,2})?$/.test(v)) setCifra(v);
              }}
              style={{ width: "100%", padding: "14px 16px", borderRadius: 10, border: "1px solid var(--border)", fontSize: 30, textAlign: "right", fontFamily: "var(--font-ui)", background: "#fff", marginBottom: 12 }} />
            <div style={{ display: "flex", gap: 8 }}>
              {([["contanti", "Contanti"], ["pos", tipo === "justeat" ? "Già pagato online" : "POS"]] as const).map(([m, nome]) => (
                <button key={m} disabled={centesimi <= 0 || invio} onClick={() => emetti(m)}
                  style={{ ...tasto(true), flex: 1, padding: "14px 8px", opacity: centesimi <= 0 || invio ? 0.4 : 1 }}>
                  {nome}{centesimi > 0 ? ` · ${euro(centesimi)}` : ""}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 8, textAlign: "center" }}>Toccando il tasto lo scontrino esce subito.</div>
          </div>
        </div>
      )}
    </>
  );
}
