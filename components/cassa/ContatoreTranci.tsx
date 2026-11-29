"use client";

// Contatore in cassa: tranci venduti stasera (al banco e dentro gli ordini), per tipo e in totale.
import { useEffect, useState } from "react";
import { TRANCI, pezziBanco, type Quantita } from "@/lib/banco";

// `aggiorna`: un valore che cambia dopo ogni vendita, così il numero si ricalcola subito.
export default function ContatoreTranci({ sedeId, aggiorna }: { sedeId: string; aggiorna?: unknown }) {
  const [q, setQ] = useState<Quantita | null>(null);

  useEffect(() => { setQ(null); }, [sedeId]);
  useEffect(() => {
    let vivo = true;
    const carica = async () => {
      const res = await fetch(`/api/banco?sedeId=${sedeId}&conta=1`).catch(() => null);
      if (vivo && res?.ok) setQ(await res.json());
    };
    carica();
    const giro = setInterval(carica, 60000); // anche gli ordini presi da un altro computer o dall'app
    return () => { vivo = false; clearInterval(giro); };
  }, [sedeId, aggiorna]);

  const numero = (n: number | string, nome: string, forte = false) => (
    <div key={nome} style={{ textAlign: "center", minWidth: 78 }}>
      <div className="num" style={{ fontFamily: "var(--font-display)", fontSize: forte ? 30 : 24, color: "var(--text)", lineHeight: 1.1 }}>{n}</div>
      <div style={{ fontSize: 11, color: forte ? "var(--text)" : "var(--text-muted)", fontWeight: forte ? 700 : 400, marginTop: 2 }}>{nome}</div>
    </div>
  );

  return (
    <div style={{ background: "var(--accent-bg-2)", border: "1px solid var(--accent-border)", borderRadius: 12, padding: "10px 14px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <span style={{ fontSize: 12.5, color: "var(--accent-ink)", fontWeight: 600, flex: "1 1 140px" }}>Tranci venduti stasera</span>
      {TRANCI.map((t) => numero(q ? q[t.id] : "—", t.id))}
      {numero(q ? pezziBanco(q) : "—", "totale", true)}
    </div>
  );
}
