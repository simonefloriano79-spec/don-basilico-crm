"use client";

import { useEffect, useState } from "react";

// Eliminazione dell'account direttamente dall'app (Apple 5.1.1(v) e Google Play): visibile solo a chi è collegato.
export default function EliminaAccountBottone() {
  const [collegato, setCollegato] = useState<boolean | null>(null);
  const [conferma, setConferma] = useState(false);
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState("");
  const [fatto, setFatto] = useState(false);

  useEffect(() => {
    fetch("/api/ordina/sessione")
      .then((r) => r.json())
      .then((d) => setCollegato(!!d?.cliente))
      .catch(() => setCollegato(false));
  }, []);

  async function elimina() {
    setInCorso(true);
    setErrore("");
    try {
      const r = await fetch("/api/ordina/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conferma: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErrore(d?.error || "Non siamo riusciti a eliminare l'account, riprova.");
        setInCorso(false);
        return;
      }
      setFatto(true);
    } catch {
      setErrore("Connessione assente, riprova.");
      setInCorso(false);
    }
  }

  const riquadro: React.CSSProperties = { border: "1px solid var(--border, #E3E1D6)", borderRadius: 16, padding: 18, margin: "18px 0", background: "#fff" };
  const bottone: React.CSSProperties = { minHeight: 48, padding: "12px 20px", borderRadius: 14, fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: "none" };

  if (collegato === null) return null;

  if (fatto) {
    return (
      <div style={riquadro} role="status">
        <p style={{ fontSize: 15, margin: "0 0 12px", color: "var(--text)" }}>
          <strong>Account eliminato.</strong> Abbiamo cancellato i tuoi dati personali, la tessera e le notifiche. Puoi comunque ordinare di nuovo quando vuoi, registrandoti da capo.
        </p>
        <a href="/ordina" style={{ ...bottone, display: "inline-block", background: "#1C1F18", color: "#fff", textDecoration: "none" }}>Torna alla home</a>
      </div>
    );
  }

  if (!collegato) {
    return (
      <div style={riquadro}>
        <p style={{ fontSize: 14, margin: "0 0 12px", color: "var(--text-2)" }}>Per eliminare l'account dall'app devi prima accedere con il tuo numero di telefono.</p>
        <a href="/ordina" style={{ ...bottone, display: "inline-block", background: "#1C1F18", color: "#fff", textDecoration: "none" }}>Accedi</a>
      </div>
    );
  }

  return (
    <div style={riquadro}>
      {!conferma ? (
        <>
          <p style={{ fontSize: 14, margin: "0 0 12px", color: "var(--text-2)" }}>Puoi eliminare subito il tuo account da qui, senza scrivere a nessuno.</p>
          <button type="button" onClick={() => setConferma(true)} style={{ ...bottone, background: "#B3261E", color: "#fff" }}>
            Elimina il mio account
          </button>
        </>
      ) : (
        <div role="alertdialog" aria-live="polite">
          <p style={{ fontSize: 15, margin: "0 0 8px", color: "var(--text)" }}><strong>Sei sicuro?</strong></p>
          <p style={{ fontSize: 14, margin: "0 0 14px", color: "var(--text-2)" }}>
            Cancelleremo nome, telefono, indirizzi, tessera fedeltà con timbri e sconti, consensi e notifiche. L'operazione non si può annullare.
          </p>
          {errore && <p style={{ fontSize: 14, margin: "0 0 12px", color: "#B3261E" }}>{errore}</p>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" onClick={elimina} disabled={inCorso} style={{ ...bottone, background: "#B3261E", color: "#fff", opacity: inCorso ? 0.6 : 1 }}>
              {inCorso ? "Elimino…" : "Sì, elimina definitivamente"}
            </button>
            <button type="button" onClick={() => { setConferma(false); setErrore(""); }} disabled={inCorso} style={{ ...bottone, background: "#F1F0E8", color: "#1C1F18" }}>
              Annulla
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
