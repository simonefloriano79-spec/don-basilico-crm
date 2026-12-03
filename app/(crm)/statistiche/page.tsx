"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { NESSUN_TRANCIO, TRANCI, pezziBanco, type Quantita } from "@/lib/banco";

type Voce = { ordini: number; pizze: number; incasso: number };

interface StatsData {
  tranci?: Quantita;
  periodo: { giorni: number; dal: string; al: string };
  graficoDati: Array<{ data: string; ordini: number; incasso: number; incassoCrm: number; incassoJe: number; pizze: number; pizzeCrm: number; pizzeJe: number; tranci: number }>;
  provenienza: { walk_in: Voce; telefono: Voce; online: Voce; justEat: { pizze: number; incasso: number }; banco: { vendite: number; incasso: number } };
  tipi: { asporto: Voce; domicilio: Voce; tavolo: Voce };
  topProdotti: Array<{ nome: string; quantita: number }>;
  topProdottiValore: Array<{ nome: string; quantita: number; importo: number }>;
  incassoPerSede: Array<{ nome: string; incasso: number }>;
  riepilogo: {
    totaleOrdini: number;
    incassoTotale: number;
    incassoCrm: number;
    incassoJustEat: number;
    mediaGiornaliera: number;
    pizze: number;
    pizzeCrm: number;
    pizzeJe: number;
  };
}

function euro(n: number) {
  return `€ ${n.toFixed(2).replace(".", ",")}`;
}

const dataIt = (d: string) => d.split("-").reverse().join("/");

const chip = (attivo: boolean): React.CSSProperties => ({
  padding: "8px 15px", borderRadius: 20, fontSize: 12.5, cursor: "pointer",
  border: `1px solid ${attivo ? "var(--text)" : "var(--border)"}`,
  background: attivo ? "var(--text)" : "#fff",
  color: attivo ? "#fff" : "var(--text-3)",
  fontFamily: "var(--font-ui)",
});
const campoData: React.CSSProperties = {
  padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 9, fontSize: 12.5, background: "#fff", fontFamily: "var(--font-ui)",
};
const riquadro: React.CSSProperties = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14 };

function Numero({ titolo, valore, nota }: { titolo: string; valore: string; nota?: string }) {
  return (
    <div style={{ ...riquadro, padding: "14px 16px", flex: "1 1 160px", minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: 1.6, textTransform: "uppercase", color: "var(--text-muted)", fontWeight: 600 }}>{titolo}</div>
      <div className="num" style={{ fontFamily: "var(--font-display)", fontSize: 26, color: "var(--text)", marginTop: 4 }}>{valore}</div>
      {nota && <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>{nota}</div>}
    </div>
  );
}

// Tabellina «voce · ordini · pizze · incasso», con la riga del totale se serve.
function Tabella({ titolo, sotto, intestazione, righe, totale }: {
  titolo: string; sotto: string; intestazione: string;
  righe: { nome: string; nota?: string; ordini: string; pizze: string; incasso: number }[];
  totale?: { ordini: string; pizze: string; incasso: number };
}) {
  const colonne: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 52px 52px 92px", gap: 8, alignItems: "baseline" };
  const destra: React.CSSProperties = { textAlign: "right", fontSize: 13, color: "var(--text-2)" };
  return (
    <div style={{ ...riquadro, padding: "18px 22px 18px" }}>
      <h3 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)", marginBottom: 4 }}>{titolo}</h3>
      <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 12 }}>{sotto}</div>
      <div style={{ ...colonne, fontSize: 9.5, letterSpacing: 1.3, textTransform: "uppercase", color: "var(--text-muted)", paddingBottom: 6 }}>
        <span>{intestazione}</span><span style={{ textAlign: "right" }}>Ordini</span><span style={{ textAlign: "right" }}>Pizze</span><span style={{ textAlign: "right" }}>Incasso</span>
      </div>
      {righe.map((r) => (
        <div key={r.nome} style={{ ...colonne, padding: "8px 0", borderTop: "1px solid var(--border-soft)" }}>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13, color: "var(--text)" }}>{r.nome}</span>
            {r.nota && <span style={{ display: "block", fontSize: 11, color: "var(--text-muted)" }}>{r.nota}</span>}
          </span>
          <span className="num" style={destra}>{r.ordini}</span>
          <span className="num" style={destra}>{r.pizze}</span>
          <span className="num" style={{ ...destra, color: "var(--text)", fontWeight: 500 }}>{euro(r.incasso)}</span>
        </div>
      ))}
      {totale && (
        <div style={{ ...colonne, paddingTop: 10, borderTop: "2px solid var(--text)" }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Totale</span>
          <span className="num" style={{ ...destra, fontWeight: 700 }}>{totale.ordini}</span>
          <span className="num" style={{ ...destra, fontWeight: 700 }}>{totale.pizze}</span>
          <span className="num" style={{ ...destra, color: "var(--text)", fontWeight: 700 }}>{euro(totale.incasso)}</span>
        </div>
      )}
    </div>
  );
}

export default function StatistichePage() {
  const { data: session } = useSession();
  const [data, setData] = useState<StatsData | null>(null);
  const [giorni, setGiorni] = useState(7);
  // Periodo scelto a date: quando c'è vale al posto di «ultimi N giorni». `dal`/`al` sono quello che si sta scrivendo.
  const [intervallo, setIntervallo] = useState<{ dal: string; al: string } | null>(null);
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [sedi, setSedi] = useState<any[]>([]);
  const [sedeId, setSedeId] = useState("");
  const user = session?.user as any;
  const isSuperAdmin = user?.ruolo === "super_admin";

  useEffect(() => {
    if (isSuperAdmin) fetch("/api/sedi").then((r) => r.json()).then(setSedi);
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!user) return; // senza sapere chi è collegato partiva una richiesta con sede «undefined» (errore del server)
    const sedeParam = sedeId ? `&sedeId=${sedeId}` : (isSuperAdmin || !user.sedeId ? "" : `&sedeId=${user.sedeId}`);
    const periodo = intervallo ? `dal=${intervallo.dal}&al=${intervallo.al}` : `giorni=${giorni}`;
    const stop = new AbortController(); // cambiando periodo in fretta conta solo l'ultima risposta
    fetch(`/api/statistiche?${periodo}${sedeParam}`, { signal: stop.signal })
      .then(async (r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((d: StatsData) => { setData(d); setDal(d.periodo.dal); setAl(d.periodo.al); })
      .catch((e) => { if (e?.name !== "AbortError") { setData(null); toast.error("Non riesco a caricare il report"); } });
    return () => stop.abort();
  }, [giorni, intervallo, sedeId, isSuperAdmin, user?.sedeId, !user]); // eslint-disable-line react-hooks/exhaustive-deps

  const mostraPeriodo = () => {
    if (!dal || !al) return toast.error("Scegli tutte e due le date");
    setIntervallo(dal <= al ? { dal, al } : { dal: al, al: dal });
  };
  const ultimi = (g: number) => { setIntervallo(null); setGiorni(g); };

  const barre = data?.graficoDati ?? [];
  const tranci = data?.tranci ?? NESSUN_TRANCIO;
  const totTranci = pezziBanco(tranci);
  const maxIncasso = Math.max(1, ...barre.map((b) => b.incasso));
  const idxMax = barre.reduce((best, b, i) => (b.incasso > (barre[best]?.incasso ?? -1) ? i : best), 0);

  const topProdotti = data?.topProdotti ?? [];
  const maxQty = topProdotti[0]?.quantita ?? 1;
  const topValore = data?.topProdottiValore ?? [];
  const maxValore = Math.max(1, topValore[0]?.importo ?? 1);

  const mostraIncassoSede = isSuperAdmin && !sedeId && (data?.incassoPerSede?.length ?? 0) > 1;
  const maxIncassoSede = Math.max(1, ...(data?.incassoPerSede ?? []).map((s) => s.incasso));
  const tantiGiorni = barre.length > 31; // periodi lunghi: il grafico scorre di lato
  const periodoScritto = !data ? "" : data.periodo.dal === data.periodo.al ? dataIt(data.periodo.dal) : `dal ${dataIt(data.periodo.dal)} al ${dataIt(data.periodo.al)}`;
  const pro = data?.provenienza;
  const quota = (n: number) => (data && data.riepilogo.incassoTotale > 0 ? `${Math.round((n / data.riepilogo.incassoTotale) * 100)}% dell'incasso` : undefined);
  const rigaVoce = (nome: string, v: Voce, nota?: string) => ({ nome, nota, ordini: String(v.ordini), pizze: String(v.pizze), incasso: v.incasso });

  return (
    <div className="animate-in" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* FILTRI */}
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[1, 7, 14, 30].map((g) => (
            <button key={g} onClick={() => ultimi(g)} style={chip(!intervallo && giorni === g)}>{g === 1 ? "Oggi" : `Ultimi ${g} giorni`}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, color: "var(--text-2)" }}>
          <span>Dal</span>
          <input type="date" aria-label="Report dal giorno" value={dal} onChange={(e) => setDal(e.target.value)} style={campoData} />
          <span>al</span>
          <input type="date" aria-label="Report fino al giorno" value={al} onChange={(e) => setAl(e.target.value)} style={campoData} />
          <button onClick={mostraPeriodo} style={chip(!!intervallo)}>Mostra</button>
        </div>
        {isSuperAdmin && (
          <select value={sedeId} onChange={(e) => setSedeId(e.target.value)} style={{
            background: "#fff", border: "1px solid var(--border)", color: "var(--text-2)",
            padding: "8px 12px", borderRadius: 9, fontSize: 12.5, fontFamily: "var(--font-ui)",
          }}>
            <option value="">Tutte le sedi</option>
            {sedi.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        )}
        <button
          onClick={() => toast("Esportazione PDF non ancora configurata")}
          style={{
            marginLeft: "auto", background: "#fff", border: "1px solid var(--border)", color: "var(--text-2)",
            padding: "8px 15px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
          }}
        >Esporta PDF</button>
      </div>

      {/* TOTALI DEL PERIODO */}
      <div style={{ fontSize: 13, color: "var(--text)", fontWeight: 600 }}>
        {data ? `Report ${data.periodo.dal === data.periodo.al ? "del " : ""}${periodoScritto} · ${data.periodo.giorni} ${data.periodo.giorni === 1 ? "giorno" : "giorni"}` : "Carico il report…"}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Numero titolo="Incasso" valore={data ? euro(data.riepilogo.incassoTotale) : "—"} nota={data ? `Media al giorno ${euro(data.riepilogo.mediaGiornaliera)}` : undefined} />
        <Numero titolo="Pizze fatte" valore={data ? String(data.riepilogo.pizze) : "—"} nota={data ? `${data.riepilogo.pizzeCrm} nostre + ${data.riepilogo.pizzeJe} Just Eat` : undefined} />
        <Numero titolo="Ordini" valore={data ? String(data.riepilogo.totaleOrdini) : "—"} nota="Annullati esclusi, Just Eat a parte" />
      </div>

      {/* PROVENIENZA E TIPO */}
      {data && pro && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
          <Tabella
            titolo="Provenienza degli ordini" sotto="Da dove sono arrivati: asporto, domicilio e tavolo insieme" intestazione="Provenienza"
            righe={[
              rigaVoce("Cassa / banco", pro.walk_in, quota(pro.walk_in.incasso)),
              rigaVoce("Telefono", pro.telefono, quota(pro.telefono.incasso)),
              rigaVoce("App ordini", pro.online, quota(pro.online.incasso)),
              { nome: "Just Eat", nota: quota(pro.justEat.incasso), ordini: "—", pizze: String(pro.justEat.pizze), incasso: pro.justEat.incasso },
              ...(pro.banco.vendite > 0 ? [{ nome: "Tranci al banco", nota: `${pro.banco.vendite} ${pro.banco.vendite === 1 ? "vendita" : "vendite"}`, ordini: "—", pizze: "—", incasso: pro.banco.incasso }] : []),
            ]}
            totale={{ ordini: String(data.riepilogo.totaleOrdini), pizze: String(data.riepilogo.pizze), incasso: data.riepilogo.incassoTotale }}
          />
          <Tabella
            titolo="Asporto, domicilio, tavolo" sotto="Solo i nostri ordini (senza Just Eat e senza tranci al banco)" intestazione="Tipo"
            righe={[
              rigaVoce("Asporto", data.tipi.asporto),
              rigaVoce("Domicilio", data.tipi.domicilio),
              ...(data.tipi.tavolo.ordini > 0 ? [rigaVoce("Tavolo", data.tipi.tavolo)] : []),
            ]}
          />
        </div>
      )}

      {/* ISTOGRAMMA INCASSI: totale = CRM + Just Eat (inserito a mano nei Conti); la fascia chiara in alto è la parte Just Eat */}
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14 }}>
        <div style={{ padding: "18px 22px 14px", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)" }}>Incasso giornaliero</h2>
          <div style={{ textAlign: "right" }}>
            <span className="num" style={{ fontFamily: "var(--font-display)", fontSize: 26, color: "var(--text)" }}>
              {data ? euro(data.riepilogo.incassoTotale) : "—"}
            </span>
            {data && (
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                CRM {euro(data.riepilogo.incassoCrm)} + Just Eat {euro(data.riepilogo.incassoJustEat)}
              </div>
            )}
            {data && (
              <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                Sotto ogni giorno: pizze fatte (pz) = CRM + Just Eat · totale periodo {barre.reduce((a, b) => a + b.pizze, 0)}
                {totTranci > 0 && <><br />Tranci venduti (tr) · totale periodo {totTranci}</>}
              </div>
            )}
          </div>
        </div>
        <div style={{ padding: "0 22px 22px", display: "flex", alignItems: "flex-end", gap: 8, height: tantiGiorni ? 236 : 222, overflowX: tantiGiorni ? "auto" : undefined }}>
          {barre.length === 0 ? (
            <div style={{ flex: 1, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>Nessun dato</div>
          ) : barre.map((b, i) => {
            const h = Math.max(3, Math.round((b.incasso / maxIncasso) * 135));
            return (
              <div key={`${i}-${b.data}`} style={{ flex: tantiGiorni ? "0 0 40px" : 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <span className="num" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{b.incasso > 0 ? Math.round(b.incasso) : ""}</span>
                <div title={`CRM ${euro(b.incassoCrm)} + Just Eat ${euro(b.incassoJe)}`} style={{
                  width: "100%", maxWidth: 34, height: h, borderRadius: "5px 5px 2px 2px", overflow: "hidden",
                  display: "flex", flexDirection: "column",
                  background: i === idxMax && b.incasso > 0 ? "var(--accent)" : "var(--text)",
                }}>
                  {/* la parte Just Eat in alto, più chiara */}
                  {b.incassoJe > 0 && <div style={{ height: `${Math.round((b.incassoJe / b.incasso) * 100)}%`, background: "rgba(255,255,255,0.45)" }} />}
                </div>
                <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{b.data}</span>
                <span className="num" title={`Pizze: CRM ${b.pizzeCrm} + Just Eat ${b.pizzeJe}`} style={{ fontSize: 10.5, color: "var(--text-2)", fontWeight: 500, marginTop: -3 }}>{b.pizze} pz</span>
                {totTranci > 0 && <span className="num" style={{ fontSize: 10.5, color: "var(--accent-ink)", fontWeight: 500, marginTop: -5 }}>{b.tranci} tr</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: 16 }}>
        {/* TRANCI VENDUTI (solo se nel periodo e nella sede scelta ce ne sono) */}
        {totTranci > 0 && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "18px 22px 22px" }}>
            <h3 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)", marginBottom: 4 }}>Tranci venduti</h3>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 14 }}>Al banco e dentro gli ordini</div>
            {TRANCI.map((t) => (
              <div key={t.id} style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, fontSize: 13, color: "var(--text)" }}>
                <span>{t.nome}</span><span className="num">{tranci[t.id]}</span>
              </div>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: "1px solid var(--border-soft)", paddingTop: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700 }}>Totale</span>
              <span className="num" style={{ fontFamily: "var(--font-display)", fontSize: 24 }}>{totTranci}</span>
            </div>
          </div>
        )}

        {/* TOP PRODOTTI */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "18px 22px 22px" }}>
          <h3 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)", marginBottom: 16 }}>Più venduti</h3>
          {topProdotti.length === 0 ? (
            <div style={{ textAlign: "center", padding: 32, color: "var(--text-muted)", fontSize: 13 }}>Nessun dato</div>
          ) : topProdotti.map((p, i) => (
            <div key={p.nome} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span className="num" style={{ fontSize: 11.5, color: "var(--text-muted)", width: 16, flexShrink: 0 }}>{i + 1}</span>
              <span style={{ fontSize: 13, color: "var(--text)", width: 150, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.nome}</span>
              <div style={{ flex: 1, height: 6, background: "var(--border-soft)", borderRadius: 3, overflow: "hidden", maxWidth: 110 }}>
                <div style={{ height: "100%", width: `${Math.round((p.quantita / maxQty) * 100)}%`, background: i === 0 ? "var(--accent)" : "var(--text)", borderRadius: 3 }} />
              </div>
              <span className="num" style={{ fontSize: 12.5, color: "var(--text-2)", marginLeft: "auto", flexShrink: 0 }}>{p.quantita}</span>
            </div>
          ))}
        </div>

        {/* TOP PRODOTTI PER VALORE */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "18px 22px 22px" }}>
          <h3 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)", marginBottom: 4 }}>Più venduti a valore</h3>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 14 }}>Incassato da ogni prodotto (prezzo × pezzi, senza consegna e sconti)</div>
          {topValore.length === 0 ? (
            <div style={{ textAlign: "center", padding: 32, color: "var(--text-muted)", fontSize: 13 }}>Nessun dato</div>
          ) : topValore.map((p, i) => (
            <div key={p.nome} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span className="num" style={{ fontSize: 11.5, color: "var(--text-muted)", width: 16, flexShrink: 0 }}>{i + 1}</span>
              <span style={{ fontSize: 13, color: "var(--text)", width: 150, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.nome}</span>
              <div style={{ flex: 1, height: 6, background: "var(--border-soft)", borderRadius: 3, overflow: "hidden", maxWidth: 110 }}>
                <div style={{ height: "100%", width: `${Math.round((p.importo / maxValore) * 100)}%`, background: i === 0 ? "var(--accent)" : "var(--text)", borderRadius: 3 }} />
              </div>
              <span className="num" style={{ fontSize: 12.5, color: "var(--text-2)", marginLeft: "auto", flexShrink: 0 }}>{euro(p.importo)}</span>
            </div>
          ))}
        </div>

        {/* INCASSO PER SEDE */}
        {mostraIncassoSede && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "18px 22px 22px" }}>
            <h3 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 500, color: "var(--text)", marginBottom: 16 }}>Incasso per sede</h3>
            {(data?.incassoPerSede ?? []).map((s) => (
              <div key={s.nome} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <span style={{ fontSize: 13, color: "var(--text)", width: 120, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.nome}</span>
                <div style={{ flex: 1, height: 6, background: "var(--border-soft)", borderRadius: 3, overflow: "hidden", maxWidth: 130 }}>
                  <div style={{ height: "100%", width: `${Math.round((s.incasso / maxIncassoSede) * 100)}%`, background: "var(--text)", borderRadius: 3 }} />
                </div>
                <span className="num" style={{ fontSize: 12.5, color: "var(--text-2)", marginLeft: "auto", flexShrink: 0 }}>{euro(s.incasso)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
