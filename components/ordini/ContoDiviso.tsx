"use client";

// «Dividi il conto»: ognuno paga le sue cose, oppure quello che resta si divide in parti uguali.
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { calcolaQuota, centesimiDi, pagato, partiMancanti, pezziPagati, type MetodoQuota, type Quota, type Richiesta } from "@/lib/conto-diviso";
import { nomePerComanda } from "@/lib/ordine-utils";
import { scontriniDi } from "@/lib/scontrino";
import { StatoScontrini, type Scontrini } from "@/components/ordini/Scontrini";

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace(".", ",")}`;
const METODI: MetodoQuota[] = ["contanti", "pos"];
const NOME_METODO = { contanti: "Contanti", pos: "POS" };

const tasto = (pieno: boolean): React.CSSProperties => ({
  padding: "12px 14px", borderRadius: 10, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
  border: `1px solid ${pieno ? "var(--text)" : "var(--border)"}`, background: pieno ? "var(--text)" : "#fff", color: pieno ? "#fff" : "var(--text-3)",
  touchAction: "manipulation",
});

export default function ContoDiviso({ ordine, scontrini, onCambiato, onChiudi }: {
  ordine: any; scontrini: Scontrini; onCambiato: () => void; onChiudi: () => void;
}) {
  const [quote, setQuote] = useState<Quota[]>(ordine.quote ?? []);
  const versione = (ordine.quote ?? []).map((q: Quota) => q.id).join();
  useEffect(() => { setQuote(ordine.quote ?? []); }, [versione]);

  const inParti = quote.some((q) => q.tipo === "parti");
  const [modo, setModo] = useState<"cose" | "parti">(inParti ? "parti" : "cose");
  // Pezzi scelti dalla persona che sta pagando: quanti per ogni riga.
  const [scelti, setScelti] = useState<Record<string, number>>({});
  const mancanti = partiMancanti(quote);
  const [persone, setPersone] = useState(mancanti ? String(mancanti) : "");
  useEffect(() => { if (mancanti) setPersone(String(mancanti)); }, [quote.length]);
  const [invio, setInvio] = useState(false);

  const totale = centesimiDi(ordine.totale);
  const resta = Math.max(0, totale - pagato(quote));
  const modoAttivo = inParti ? "parti" : modo;
  const gia = pezziPagati(quote);
  const items: any[] = ordine.items ?? [];

  const richiesta: Richiesta = modoAttivo === "parti"
    ? { tipo: "parti", parti: Number(persone) }
    : { tipo: "cose", righe: Object.entries(scelti).map(([itemId, n]) => ({ itemId, n })) };
  const calcolo = calcolaQuota(ordine, quote, richiesta);
  const daPagare = "errore" in calcolo ? 0 : calcolo.centesimi;

  const incassa = async (metodo: MetodoQuota) => {
    if (invio || !daPagare) return;
    setInvio(true);
    try {
      const res = await fetch(`/api/ordini/${ordine.id}/quote`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...richiesta, metodo, gia: quote.length }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(d.error ?? "Non riesco a registrare la quota, riprova"); return onCambiato(); }
      const nuove: Quota[] = d.quote;
      const ultima = nuove[nuove.length - 1];
      setQuote(nuove);
      setScelti({});
      toast.success(`${euro(ultima.centesimi)} · ${NOME_METODO[metodo]}${d.chiuso ? " · conto chiuso" : ""}`);
      onCambiato();
      // Scontrini (solo sul PC della cassa): chi paga le sue cose ha subito il suo; le parti uguali, uno solo alla fine.
      if (scontrini.attivi(ordine)) {
        const attesi = scontriniDi({ ...ordine, quote: nuove, pagato: d.chiuso });
        const daEmettere = attesi.filter((s) => s.chiave === ultima.id || (d.chiuso && s.chiave === ordine.id));
        for (const s of daEmettere) await scontrini.emettiDati(ordine, s.dati);
      }
    } catch {
      toast.error("Connessione assente: riapri il conto per vedere se la quota è entrata");
      onCambiato();
    } finally {
      setInvio(false);
    }
  };

  // Una quota si può togliere solo finché il suo scontrino non è uscito.
  const ultima = quote[quote.length - 1];
  const suScontrino = ultima && (ultima.tipo === "cose" ? ultima.id : ordine.id);
  const bloccata = !!ultima && ["emesso", "controlla", "in_corso"].includes(scontrini.registro?.[suScontrino]?.stato ?? "");
  const togli = async () => {
    if (!confirm(`Togliere l'ultima quota (${euro(ultima.centesimi)} · ${NOME_METODO[ultima.metodo]})?`)) return;
    setInvio(true);
    const res = await fetch(`/api/ordini/${ordine.id}/quote`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    setInvio(false);
    if (!res.ok) return toast.error(d.error ?? "Non riesco a togliere la quota");
    setQuote(d.quote);
    setScelti({});
    onCambiato();
  };

  const nome = (i: any) => nomePerComanda(i.nomeSnapshot, i.noteItem);
  const tuttoIlResto = () => setScelti(Object.fromEntries(items.map((i) => [i.id, i.quantita - (gia[i.id] ?? 0)]).filter(([, n]) => (n as number) > 0)));

  return (
    <div className="con-tastierino" style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(28,29,24,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 520, maxHeight: "calc(100vh - 32px)", overflowY: "auto", background: "var(--surface)", borderRadius: 16, padding: 18, boxShadow: "0 10px 40px rgba(28,29,24,0.28)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 20 }}>
            Dividi il conto · #{ordine.numeroOrdine}{ordine.tavolo ? ` · tavolo ${ordine.tavolo}` : ""}
          </div>
          <button onClick={onChiudi} style={{ ...tasto(false), padding: "8px 14px" }}>Chiudi</button>
        </div>
        <div className="num" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "10px 0 12px", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Totale {euro(totale)} · pagato {euro(totale - resta)}</span>
          <span style={{ fontSize: 20, fontWeight: 700 }}>{resta ? `RESTA ${euro(resta)}` : "CONTO PAGATO ✓"}</span>
        </div>

        {resta > 0 && (
          <>
            {!inParti && (
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                <button onClick={() => setModo("cose")} style={{ ...tasto(modoAttivo === "cose"), flex: 1 }}>Ognuno le sue cose</button>
                <button onClick={() => { setModo("parti"); setScelti({}); }} style={{ ...tasto(modoAttivo === "parti"), flex: 1 }}>Parti uguali</button>
              </div>
            )}

            {modoAttivo === "cose" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {items.flatMap((i) => Array.from({ length: i.quantita }, (_, k) => {
                  const pagati = gia[i.id] ?? 0;
                  const fatto = k < pagati;
                  const scelto = !fatto && k < pagati + (scelti[i.id] ?? 0);
                  return (
                    <button key={`${i.id}-${k}`} disabled={fatto} aria-pressed={scelto}
                      onClick={() => setScelti((s) => ({ ...s, [i.id]: (s[i.id] ?? 0) + (scelto ? -1 : 1) }))}
                      style={{ ...tasto(scelto), display: "flex", justifyContent: "space-between", gap: 10, textAlign: "left", fontWeight: 500, ...(fatto ? { opacity: 0.45, textDecoration: "line-through", cursor: "default" } : {}) }}>
                      <span>{scelto ? "✓ " : ""}{nome(i)}</span>
                      <span className="num">{euro(centesimiDi(i.prezzoSnapshot))}</span>
                    </button>
                  );
                }))}
                <button onClick={tuttoIlResto} style={{ ...tasto(false), borderStyle: "dashed" }}>Tutto il resto</button>
              </div>
            ) : (
              <div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {[2, 3, 4].map((n) => (
                    <button key={n} onClick={() => setPersone(String(n))} style={{ ...tasto(persone === String(n)), minWidth: 56 }}>{n}</button>
                  ))}
                  <input inputMode="numeric" data-tast="n" value={persone} placeholder="Quante persone?" aria-label="Numero di persone"
                    onChange={(e) => setPersone(e.target.value.replace(/\D/g, "").slice(0, 3))}
                    style={{ flex: "1 1 140px", minWidth: 0, padding: "12px 14px", borderRadius: 10, border: "1px solid var(--border)", fontSize: 16, fontFamily: "var(--font-ui)", background: "#fff" }} />
                </div>
                {daPagare > 0 && (
                  <div className="num" style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 10 }}>
                    {Number(persone) === 1 ? "Ultima quota" : `${persone} quote da ${euro(daPagare)}${resta % Number(persone) ? " (i centesimi che avanzano vanno sull'ultima)" : ""}`}
                  </div>
                )}
              </div>
            )}

            <div style={{ position: "sticky", bottom: -18, background: "var(--surface)", paddingTop: 12, paddingBottom: 4, marginTop: 12, borderTop: "1px solid var(--border-soft)" }}>
              <div className="num" style={{ textAlign: "center", fontSize: 15, marginBottom: 8, fontWeight: 600 }}>
                {daPagare ? `Questa persona paga ${euro(daPagare)}` : "errore" in calcolo ? calcolo.errore : ""}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {METODI.map((m) => (
                  <button key={m} disabled={!daPagare || invio} onClick={() => incassa(m)} style={{ ...tasto(true), flex: 1, padding: "15px 10px", fontSize: 15, opacity: !daPagare || invio ? 0.4 : 1 }}>{NOME_METODO[m]}</button>
                ))}
              </div>
            </div>
          </>
        )}

        {quote.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 10, letterSpacing: 1.6, textTransform: "uppercase", color: "var(--text-muted)", fontWeight: 600, marginBottom: 4 }}>Quote pagate</div>
            {quote.map((q, n) => (
              <div key={q.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border-soft)", fontSize: 12.5 }}>
                <span style={{ color: "var(--text-2)" }}>
                  {n + 1}. {q.tipo === "parti" ? "Parte uguale" : q.righe.map((r) => {
                    const i = items.find((x) => x.id === r.itemId);
                    return i ? `${r.n > 1 ? `${r.n} x ` : ""}${nome(i)}` : "";
                  }).join(", ")}
                </span>
                <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{euro(q.centesimi)} · {NOME_METODO[q.metodo]}</span>
              </div>
            ))}
            {!bloccata && (
              <button onClick={togli} disabled={invio} style={{ background: "transparent", border: "none", color: "var(--danger)", fontSize: 12, cursor: "pointer", padding: "8px 0", fontFamily: "var(--font-ui)" }}>Togli l'ultima quota (tasto sbagliato)</button>
            )}
          </div>
        )}
        <div style={{ marginTop: 10 }}><StatoScontrini s={scontrini} ordine={{ ...ordine, quote, pagato: !resta }} /></div>
      </div>
    </div>
  );
}
