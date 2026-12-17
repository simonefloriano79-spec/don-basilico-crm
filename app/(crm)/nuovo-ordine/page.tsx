"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import { stampaBrowser } from "@/lib/print";
import { ordinaRighe } from "@/lib/ordine-righe";
import { RICHIESTE_RAPIDE, cambiaRichiesta, haRichiesta, nomeCassa } from "@/lib/nomi-cassa";
import { ordineApiPerStampa } from "@/lib/ordine-utils";
import { bozzaPiena, cancellaBozza, leggiBozza, salvaBozza } from "@/lib/bozza-cassa";
import { CATEGORIE_BABY, prezzoBaby } from "@/lib/pizza-baby";
import type { ModoTastiera } from "@/components/tastiera/Tastiera";
import CampoOra from "@/components/tastiera/CampoOra";
import ContatoreTranci from "@/components/cassa/ContatoreTranci";
import CampoCliente, { SENZA_COMPILAZIONE, type ClienteSuggerito } from "@/components/cassa/CampoCliente";
import { bevandaAmmessaInCombo, comboDisponibileIn, leggiComboConfig, testoDettaglioCombo } from "@/lib/combo";
import { prezzoAggiunte } from "@/lib/compensazione";
import { CATEGORIE_META, leggiMaxiMeta, nomeMaxiMeta, noteMeta, supplementoMaxiMeta, unaVolta } from "@/lib/maxi-meta";
import { scontoCassaValido } from "@/lib/sconto-cassa";
import Banco from "@/components/cassa/Banco";
import { SEDI_BANCO, TRANCI, idTrancio } from "@/lib/banco";
import { ID_COPERTO, NOME_COPERTO, PREZZO_COPERTO, SEDI_COPERTO, copertiValidi, eCoperto } from "@/lib/coperto";

const CAT_LABEL: Record<string, string> = {
  pizze_rosse: "Pizze rosse", pizze_bianche: "Pizze bianche", calzoni: "Calzoni",
  fritti: "Fritti", bevande: "Bevande", dolci: "Dolci", extra: "Extra", menu_speciale: "Speciali", focacce: "Focacce", combo: "Menù Combo", tranci: "Tranci",
};

const fieldSt: React.CSSProperties = {
  width: "100%", background: "var(--surface-muted)", border: "1px solid var(--border)",
  color: "var(--text)", padding: "9px 12px", borderRadius: 9, fontSize: 12.5,
  outline: "none", fontFamily: "var(--font-ui)",
};

function euro(n: number) {
  return `€ ${n.toFixed(2).replace(".", ",")}`;
}

interface Ingrediente {
  id: string; nome: string; prezzoAggiunta: number;
  isAllergene: boolean; disabilitatoInSede?: boolean; escludiCompensazione?: boolean;
  // Nome completo quando in cassa si mostra quello corto (serve per la ricerca e per rileggere i vecchi ordini).
  nomeCompleto?: string;
}
interface ImpastoCassa { id: string; nome: string; descrizione: string | null; supplemento: number; }
// In cassa il testo scritto a mano va in maiuscolo mentre si digita (la posizione del cursore resta dov'è).
const inMaius = (setter: (v: string) => void) => (e: any) => {
  const el = e.target as HTMLInputElement | HTMLTextAreaElement;
  const pos = el.selectionStart;
  setter(el.value.toUpperCase());
  requestAnimationFrame(() => { try { if (pos !== null) el.setSelectionRange(pos, pos); } catch { /* campo senza selezione */ } });
};
const CAT_IMPASTO =["menu_speciale", "pizze_rosse", "pizze_bianche", "calzoni", "focacce"];
const CAT_PIZZA =["menu_speciale", "pizze_rosse", "pizze_bianche", "calzoni", "focacce"]; // si aprono nella finestra pizza; sul riquadro niente descrizione
const CAT_MAXI =["pizze_rosse", "pizze_bianche", "menu_speciale", "focacce"]; // tutte le pizze tranne i calzoni

interface CartItem {
  impasto?: { id: string; nome: string; supplemento: number };
  cartId: string; menuItemId: string; nome: string; prezzoBase: number; qty: number;
  ingredientiRimossi: { id: string; nome: string }[];
  ingredientiAggiunti: { id: string; nome: string; prezzo: number }[];
  noteItem: string; prezzoTotaleItem: number;
  categoria: string;
  // Pizza maxi (solo sedi che la fanno) o baby (-1,50 €, solo in cassa): prezzoBase e nome sono già quelli del formato.
  taglia?: "normale" | "maxi" | "baby";
  // Solo «Menù Combo»: le scelte fatte (id di bibite e pizze) e il testo di cosa contiene, per carrello e comanda.
  combo?: { scelte: { bibite: string[]; pizze: string[] }; dettaglio: string };
  // Solo modificando un ordine già confermato: riga che non si riesce a riaprire (combo, vecchia pizza con extra non riconosciuti…).
  // Resta identica a com'era; si può cambiare solo la quantità o toglierla.
  conservaRigaId?: string;
  // Maxi metà e metà: menuItemId, ingredientiRimossi e ingredientiAggiunti sono quelli della PRIMA metà, qui la seconda.
  meta?: {
    primaNome: string; secondaId: string; secondaNome: string;
    rimossi: { id: string; nome: string }[]; aggiunti: { id: string; nome: string; prezzo: number }[];
  };
}

// Le note di una riga del carrello come finiscono sull'ordine e sulla comanda.
function noteRiga(c: CartItem): string {
  const nomi = (v: { nome: string }[]) => v.map((i) => i.nome);
  return [
    c.combo?.dettaglio ?? "",
    c.impasto ? `IMPASTO ${c.impasto.nome.toUpperCase()}` : "",
    ...(c.meta
      ? [...noteMeta(c.meta.primaNome, nomi(c.ingredientiRimossi), nomi(c.ingredientiAggiunti)),
         ...noteMeta(c.meta.secondaNome, nomi(c.meta.rimossi), nomi(c.meta.aggiunti))]
      : [c.ingredientiRimossi.length ? `Senza: ${nomi(c.ingredientiRimossi).join(", ")}` : "",
         c.ingredientiAggiunti.length ? `Con: ${nomi(c.ingredientiAggiunti).join(", ")}` : ""]),
    c.noteItem,
  ].filter(Boolean).join(" | ");
}

// ── Modale configurazione pizza ───────────────────────────────
function PizzaModal({ item, menu, tuttiIngredienti, sedeId, maxi, iniziale, onConferma, onChiudi }: {
  item: any; menu: any[]; tuttiIngredienti: Ingrediente[]; sedeId: string; maxi: number | null;
  // Se c'è, si sta MODIFICANDO una pizza già nel carrello: parte dalle sue scelte e ne tiene lo stesso posto (cartId).
  iniziale?: CartItem | null;
  onConferma: (c: CartItem) => void; onChiudi: () => void;
}) {
  const ingredientiDi = (m: any): Ingrediente[] => (m?.ingredienti ?? []).map((ii: any) => ii.ingrediente ?? ii).map((i: Ingrediente) => ({ ...i, nome: nomeCassa(i.nome) }));
  const baseIngs = ingredientiDi(item);
  const [rimossi, setRimossi] = useState<Set<string>>(new Set((iniziale?.ingredientiRimossi ?? []).map((i) => i.id)));
  const [aggiunti, setAggiunti] = useState<Map<string, Ingrediente>>(() => {
    const m = new Map<string, Ingrediente>();
    for (const a of iniziale?.ingredientiAggiunti ?? []) {
      const ing = tuttiIngredienti.find((t) => t.id === a.id);
      if (ing) m.set(a.id, ing);
    }
    return m;
  });
  const [nota, setNota] = useState(iniziale?.noteItem ?? "");
  const [qty, setQty] = useState(iniziale?.qty ?? 1);
  // Metà e metà (solo maxi): la seconda pizza, le sue scelte e quale metà si sta componendo.
  const [seconda, setSeconda] = useState<any>(() => (iniziale?.meta ? menu.find((m) => m.id === iniziale.meta!.secondaId) ?? null : null));
  const [rimossi2, setRimossi2] = useState<Set<string>>(new Set((iniziale?.meta?.rimossi ?? []).map((i) => i.id)));
  const [aggiunti2, setAggiunti2] = useState<Map<string, Ingrediente>>(() => {
    const m = new Map<string, Ingrediente>();
    for (const a of iniziale?.meta?.aggiunti ?? []) {
      const ing = tuttiIngredienti.find((t) => t.id === a.id);
      if (ing) m.set(a.id, ing);
    }
    return m;
  });
  const [lato, setLato] = useState<0 | 1>(0);
  const [scegliMeta, setScegliMeta] = useState(false);
  const [cercaMeta, setCercaMeta] = useState("");
  const [search, setSearch] = useState("");
  const [impasti, setImpasti] = useState<ImpastoCassa[]>([]);
  const [impastoId, setImpastoId] = useState<string | null>(iniziale?.impasto?.id ?? null);
  useEffect(() => {
    if (!sedeId || !CAT_IMPASTO.includes(item.categoria)) return;
    fetch(`/api/impasti?sedeId=${sedeId}`).then((r) => r.json()).then((d) => setImpasti(d.impasti ?? [])).catch(() => {});
  }, [sedeId, item.categoria]);
  const impastoScelto = impasti.find((x) => x.id === impastoId) ?? null;

  // Formato: la pizza è sempre NORMALE; in alto a destra due piccoli bottoni (Baby / Maxi) sono una scelta in più, che si può
  // togliere ritoccandoli. Baby solo su rosse e bianche; Maxi solo se la sede la fa. Se non è possibile nessuno, non si vedono.
  // Maxi: tutte le pizze tranne i calzoni, solo nelle sedi che la fanno; prezzo della pizza ed extra si moltiplicano
  // (di norma ×2); il supplemento dell'impasto resta quello normale.
  // Baby: solo in cassa, 1,50 € in meno della pizza normale; extra e impasto restano ai prezzi normali.
  const [taglia, setTaglia] = useState<"normale" | "maxi" | "baby">(iniziale?.taglia ?? "normale");
  const babyPossibile = CATEGORIE_BABY.has(item.categoria);
  const maxiPossibile = !!maxi && CAT_MAXI.includes(item.categoria);
  const prezzoNormale = parseFloat(item.prezzoEffettivo ?? item.prezzoBase);
  const moltTaglia = taglia === "maxi" && maxi ? maxi : 1;
  const metaPossibile = maxiPossibile && CATEGORIE_META.has(item.categoria);
  const meta = taglia === "maxi" && metaPossibile ? seconda : null;
  const baseIngs2 = ingredientiDi(meta);
  const tolti1 = baseIngs.filter((i) => rimossi.has(i.id));
  const tolti2 = baseIngs2.filter((i) => rimossi2.has(i.id));
  // La metà che si sta componendo: i tasti «rimuovi» e «aggiungi» lavorano su questa.
  const suSeconda = !!meta && lato === 1;
  const ingsLato = suSeconda ? baseIngs2 : baseIngs;
  const rimossiLato = suSeconda ? rimossi2 : rimossi;
  const setRimossiLato = suSeconda ? setRimossi2 : setRimossi;
  const aggiuntiLato = suSeconda ? aggiunti2 : aggiunti;
  const setAggiuntiLato = suSeconda ? setAggiunti2 : setAggiunti;
  const extra = tuttiIngredienti.filter((i) => !rimossiLato.has(i.id) && !i.disabilitatoInSede
    && `${i.nome} ${i.nomeCompleto ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const pizzeMeta = menu.filter((m) => CATEGORIE_META.has(m.categoria) && m.disponibileInSede !== false
    && m.nome.toLowerCase().includes(cercaMeta.toLowerCase())).sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  const prezzoDi = (m: any) => parseFloat(m.prezzoEffettivo ?? m.prezzoBase);

  const prezzoBase = meta ? prezzoNormale + prezzoDi(meta) : taglia === "baby" ? prezzoBaby(prezzoNormale) : prezzoNormale * moltTaglia;
  // Compensazione e cambio di mozzarella: regole in lib/compensazione.ts (le stesse dell'app e del server).
  const prezzoExtra = meta
    ? supplementoMaxiMeta(unaVolta(Array.from(aggiunti.values()), Array.from(aggiunti2.values())), unaVolta(tolti1, tolti2), moltTaglia)
    : prezzoAggiunte(Array.from(aggiunti.values()), tolti1).supplemento * moltTaglia;
  const supplementoImpasto = impastoScelto?.supplemento ?? 0;
  const totale = (prezzoBase + prezzoExtra + supplementoImpasto) * qty;

  const corto = (i: Ingrediente) => ({ id: i.id, nome: i.nome });
  const conPrezzo = (i: Ingrediente) => ({ id: i.id, nome: i.nome, prezzo: parseFloat(i.prezzoAggiunta?.toString() ?? "0") });
  const conferma = () => {
    onConferma({
      cartId: iniziale?.cartId ?? crypto.randomUUID(), menuItemId: item.id,
      nome: meta ? nomeMaxiMeta(item.nome, meta.nome) : taglia === "maxi" ? `${item.nome} (Maxi)` : taglia === "baby" ? `${item.nome} (Baby)` : item.nome,
      categoria: item.categoria, taglia,
      prezzoBase, qty,
      ingredientiRimossi: tolti1.map(corto),
      ingredientiAggiunti: Array.from(aggiunti.values()).map(conPrezzo),
      meta: meta ? { primaNome: item.nome, secondaId: meta.id, secondaNome: meta.nome, rimossi: tolti2.map(corto), aggiunti: Array.from(aggiunti2.values()).map(conPrezzo) } : undefined,
      noteItem: nota, prezzoTotaleItem: prezzoBase + prezzoExtra + supplementoImpasto,
      impasto: impastoScelto ? { id: impastoScelto.id, nome: impastoScelto.nome, supplemento: impastoScelto.supplemento } : undefined,
    });
  };

  return createPortal(
    <div className="cassa-maiuscolo con-tastierino" style={{ position: "fixed", inset: 0, background: "rgba(28,29,24,0.55)", zIndex: 200, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
      onClick={onChiudi}>
      <div style={{ background: "var(--surface)", borderRadius: "20px 20px 0 0", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden", margin: "0 auto", width: "100%", maxWidth: 720 }}
        onClick={(e) => e.stopPropagation()}>

        <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 0" }}>
          <div style={{ width: 40, height: 4, borderRadius: 2, background: "var(--border)" }} />
        </div>

        <div style={{ padding: "12px 20px 14px", borderBottom: "1px solid var(--border-soft)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 20, color: "var(--text)" }}>{item.nome}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{item.descrizione}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
              {/* Di base la pizza è normale: Baby / Maxi sono una scelta in più, in alto a destra; ritoccando si torna alla normale. */}
              {([["baby", babyPossibile, prezzoBaby(prezzoNormale)], ["maxi", maxiPossibile, prezzoNormale * (maxi ?? 1)]] as const)
                .filter(([, possibile]) => possibile)
                .map(([t, , prezzoT]) => {
                  const on = taglia === t;
                  return (
                    <button key={t} onClick={() => setTaglia(on ? "normale" : t)} style={{
                      padding: "4px 10px", borderRadius: 14, fontSize: 11.5, fontWeight: 600, cursor: "pointer", border: "1.5px solid", fontFamily: "var(--font-ui)",
                      background: on ? "var(--text)" : "#fff", color: on ? "#fff" : "var(--text-3)", borderColor: on ? "var(--text)" : "var(--border)",
                    }}>
                      {t === "baby" ? "Baby" : "Maxi"} <span className="num" style={{ opacity: 0.85, fontWeight: 500 }}>{euro(prezzoT)}</span>
                    </button>
                  );
                })}
              <button onClick={onChiudi} style={{ background: "#fff", border: "1px solid var(--border)", color: "var(--text-3)", width: 32, height: 32, borderRadius: "50%", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>✕</button>
            </div>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
          {/* Maxi metà e metà: si sceglie la seconda pizza, poi si compone una metà alla volta. */}
          {taglia === "maxi" && metaPossibile && (
            <div style={{ marginBottom: 18 }}>
              {!meta && !scegliMeta && (
                <button onClick={() => { setScegliMeta(true); setCercaMeta(""); }} style={{ width: "100%", padding: "11px 14px", borderRadius: 10, border: "1.5px dashed var(--accent-border)", background: "var(--accent-bg-2)", color: "var(--accent-ink)", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)" }}>½ Metà e metà</button>
              )}
              {meta && !scegliMeta && (
                <>
                  <div style={{ display: "flex", gap: 8 }}>
                    {([[0, item.nome, prezzoNormale], [1, meta.nome, prezzoDi(meta)]] as const).map(([n, nomeMeta, p]) => (
                      <button key={n} onClick={() => setLato(n)} style={{
                        flex: 1, minWidth: 0, padding: "10px 8px", borderRadius: 10, border: "2px solid", cursor: "pointer", fontFamily: "var(--font-ui)",
                        background: lato === n ? "var(--text)" : "#fff", color: lato === n ? "#fff" : "var(--text-2)", borderColor: lato === n ? "var(--text)" : "var(--border)",
                      }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600 }}>½ {nomeMeta}</div>
                        <div className="num" style={{ fontSize: 11.5, opacity: 0.8 }}>{euro(p)}</div>
                      </button>
                    ))}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
                    <button onClick={() => { setScegliMeta(true); setCercaMeta(""); }} style={{ background: "none", border: "none", color: "var(--accent-ink)", fontSize: 12, cursor: "pointer", padding: "4px 0", fontFamily: "var(--font-ui)" }}>Cambia la seconda</button>
                    <button onClick={() => { setSeconda(null); setLato(0); setRimossi2(new Set()); setAggiunti2(new Map()); }} style={{ background: "none", border: "none", color: "var(--danger)", fontSize: 12, cursor: "pointer", padding: "4px 0", fontFamily: "var(--font-ui)" }}>✕ Togli metà e metà</button>
                  </div>
                </>
              )}
              {scegliMeta && (
                <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text)" }}>Altra metà di {item.nome}?</span>
                    <button onClick={() => setScegliMeta(false)} style={{ background: "#fff", border: "1px solid var(--border)", color: "var(--text-3)", borderRadius: 8, padding: "5px 10px", fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Annulla</button>
                  </div>
                  <input style={{ ...fieldSt, background: "#fff", marginBottom: 8 }} placeholder="Cerca pizza…" value={cercaMeta} onChange={(e) => setCercaMeta(e.target.value)} />
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8, maxHeight: 260, overflowY: "auto" }}>
                    {pizzeMeta.map((m) => (
                      <button key={m.id} onClick={() => { setSeconda(m); setRimossi2(new Set()); setAggiunti2(new Map()); setScegliMeta(false); setLato(1); setSearch(""); }}
                        style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "10px 12px", borderRadius: 9, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 12.5, cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)" }}>
                        <span>{m.nome}</span><span className="num" style={{ flexShrink: 0 }}>{euro(prezzoDi(m))}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {impasti.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.7, marginBottom: 8, fontWeight: 500 }}>Impasto</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button onClick={() => setImpastoId(null)} style={{ padding: "7px 14px", borderRadius: 20, fontSize: 12.5, cursor: "pointer", border: "1.5px solid", background: impastoId === null ? "var(--text)" : "#fff", color: impastoId === null ? "#fff" : "var(--text)", borderColor: impastoId === null ? "var(--text)" : "var(--border)" }}>Classico · incluso</button>
                {impasti.map((x) => (
                  <button key={x.id} onClick={() => setImpastoId(x.id)} style={{ padding: "7px 14px", borderRadius: 20, fontSize: 12.5, cursor: "pointer", border: "1.5px solid", background: impastoId === x.id ? "var(--text)" : "#fff", color: impastoId === x.id ? "#fff" : "var(--text)", borderColor: impastoId === x.id ? "var(--text)" : "var(--border)" }}>{x.nome} · +{euro(x.supplemento)}</button>
                ))}
              </div>
            </div>
          )}
          {ingsLato.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.7, marginBottom: 8, fontWeight: 500 }}>
                Tocca per rimuovere{meta ? ` · ½ ${suSeconda ? meta.nome : item.nome}` : ""}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {ingsLato.map((ing) => {
                  const removed = rimossiLato.has(ing.id);
                  return (
                    <button key={ing.id} onClick={() => {
                      const n = new Set(rimossiLato); n.has(ing.id) ? n.delete(ing.id) : n.add(ing.id); setRimossiLato(n);
                    }} style={{
                      padding: "6px 13px", borderRadius: 20, fontSize: 12.5, border: "1px solid", cursor: "pointer",
                      background: removed ? "var(--danger-bg)" : "var(--accent-bg)",
                      borderColor: removed ? "var(--danger-border)" : "var(--accent-border)",
                      color: removed ? "var(--danger)" : "var(--accent-ink)",
                      textDecoration: removed ? "line-through" : "none",
                    }}>{ing.nome}</button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.7, marginBottom: 8, fontWeight: 500 }}>
              Aggiungi extra{meta ? ` · ½ ${suSeconda ? meta.nome : item.nome}` : ""}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              {RICHIESTE_RAPIDE.map((r) => {
                const on = haRichiesta(nota, r);
                return (
                  <button key={r} onClick={() => setNota((n) => cambiaRichiesta(n, r))} style={{
                    padding: "7px 14px", borderRadius: 20, fontSize: 12.5, fontWeight: 600, border: "1.5px solid", cursor: "pointer",
                    background: on ? "var(--text)" : "#fff", color: on ? "#fff" : "var(--text)", borderColor: on ? "var(--text)" : "var(--border)",
                  }}>{r}</button>
                );
              })}
            </div>
            <div style={{ position: "relative", marginBottom: 10 }}>
              <span style={{ position: "absolute", left: 12, top: 10, color: "var(--text-faint)", fontSize: 13 }}>⌕</span>
              <input
                style={{ ...fieldSt, paddingLeft: 34, background: "#fff" }}
                placeholder="Cerca ingrediente…"
                value={search} onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {extra.map((ing) => {
                const added = aggiuntiLato.has(ing.id);
                const prezzo = parseFloat(ing.prezzoAggiunta?.toString() ?? "0");
                return (
                  <button key={ing.id} onClick={() => {
                    const n = new Map(aggiuntiLato); n.has(ing.id) ? n.delete(ing.id) : n.set(ing.id, ing); setAggiuntiLato(n);
                  }} style={{
                    padding: "6px 13px", borderRadius: 20, fontSize: 12.5, border: "1px solid", cursor: "pointer",
                    background: added ? "var(--accent-bg)" : "var(--surface-muted)",
                    borderColor: added ? "var(--accent-border)" : "var(--border)",
                    color: added ? "var(--accent-ink)" : "var(--text-3)",
                  }}>
                    {ing.nome}
                    {prezzo > 0 && <span className="num" style={{ fontSize: 11.5, marginLeft: 5 }}>+{euro(prezzo * moltTaglia)}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <input style={fieldSt}
            placeholder="Note (es. ben cotta, senza sale…)" value={nota} onChange={inMaius(setNota)} />
        </div>

        <div className="via-col-tastierino" style={{ padding: "14px 20px", borderTop: "1px solid var(--border-soft)", background: "var(--surface-muted)", paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button onClick={() => setQty((q) => Math.max(1, q - 1))} style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 16, cursor: "pointer" }}>−</button>
              <span className="num" style={{ fontSize: 15, fontWeight: 500, minWidth: 20, textAlign: "center" }}>{qty}</span>
              <button onClick={() => setQty((q) => q + 1)} style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 16, cursor: "pointer" }}>+</button>
            </div>
            <div style={{ marginLeft: "auto", textAlign: "right" }}>
              <div className="num" style={{ fontFamily: "var(--font-display)", fontSize: 22, color: "var(--text)" }}>{euro(totale)}</div>
              {prezzoExtra > 0 && <div className="num" style={{ fontSize: 11, color: "var(--text-muted)" }}>+{euro(prezzoExtra)} extra</div>}
            </div>
          </div>
          <button onClick={conferma} style={{ width: "100%", background: "var(--text)", color: "#fff", border: "none", padding: 14, borderRadius: 9, fontSize: 14, fontWeight: 500, cursor: "pointer", fontFamily: "var(--font-ui)" }}>
            {iniziale ? "Salva modifiche" : "Aggiungi al carrello"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── «Menù Combo»: prezzo fisso, la cassiera sceglie con il cliente le bibite (e le pizze speciali, dove previste) ──
function ComboModal({ item, menu, onConferma, onChiudi }: {
  item: any; menu: any[]; onConferma: (c: CartItem) => void; onChiudi: () => void;
}) {
  const cfg = leggiComboConfig(item.comboConfig)!;
  const perId = new Map(menu.map((m) => [m.id, m]));
  const fissi = cfg.componenti.flatMap((c) => Array<string>(c.qta).fill(perId.get(c.id)?.nome ?? "prodotto"));
  const bibiteOpz = menu.filter((m) => !m.sedeId && m.categoria === "bevande" && bevandaAmmessaInCombo(m.nome)).sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  const pizzeOpz = menu.filter((m) => !m.sedeId && m.categoria === "menu_speciale").sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  const [bibite, setBibite] = useState<Record<string, number>>({});
  const [pizze, setPizze] = useState<Record<string, number>>({});
  const [nota, setNota] = useState("");
  const [qty, setQty] = useState(1);
  const somma = (o: Record<string, number>) => Object.values(o).reduce((a, n) => a + n, 0);
  const nBibite = somma(bibite), nPizze = somma(pizze);
  const completo = nBibite === cfg.bibite && nPizze === cfg.pizzeSpeciali;
  const espandi = (o: Record<string, number>) => Object.entries(o).flatMap(([id, n]) => Array<string>(n).fill(id));
  const prezzo = parseFloat(item.prezzoEffettivo ?? item.prezzoBase);
  const mancano = [
    cfg.pizzeSpeciali > nPizze ? `${cfg.pizzeSpeciali - nPizze} ${cfg.pizzeSpeciali - nPizze === 1 ? "pizza" : "pizze"}` : "",
    cfg.bibite > nBibite ? `${cfg.bibite - nBibite} ${cfg.bibite - nBibite === 1 ? "bibita" : "bibite"}` : "",
  ].filter(Boolean).join(" e ");

  const cambia = (stato: Record<string, number>, set: (o: Record<string, number>) => void, id: string, delta: number, max: number) => {
    const nuovo = (stato[id] ?? 0) + delta;
    if (nuovo < 0 || (delta > 0 && somma(stato) >= max)) return;
    const copia = { ...stato };
    if (nuovo === 0) delete copia[id]; else copia[id] = nuovo;
    set(copia);
  };
  const btn: React.CSSProperties = { width: 30, height: 30, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 15, cursor: "pointer" };
  const riga = (it: any, stato: Record<string, number>, set: (o: Record<string, number>) => void, max: number) => {
    const n = stato[it.id] ?? 0;
    const pieno = somma(stato) >= max;
    return (
      <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: "1px solid var(--border-soft)", background: n ? "var(--accent-bg-2)" : "#fff" }}>
        <span style={{ flex: 1, fontSize: 13, fontWeight: n ? 600 : 400, color: "var(--text)" }}>{it.nome}</span>
        {n > 0 && (<>
          <button onClick={() => cambia(stato, set, it.id, -1, max)} style={btn}>−</button>
          <span className="num" style={{ minWidth: 14, textAlign: "center", fontSize: 13, fontWeight: 600 }}>{n}</span>
        </>)}
        <button onClick={() => cambia(stato, set, it.id, 1, max)} disabled={pieno}
          style={{ ...btn, background: pieno ? "var(--border)" : "var(--accent)", border: "none", color: pieno ? "var(--text-faint)" : "var(--text)", cursor: pieno ? "default" : "pointer" }}>+</button>
      </div>
    );
  };
  const titolo = (testo: string, fatte: number, tot: number) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "16px 0 8px" }}>
      <span style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.7, fontWeight: 500 }}>{testo}</span>
      <span className="num" style={{ fontSize: 12, fontWeight: 600, color: fatte === tot ? "var(--accent-ink)" : "var(--text-muted)" }}>{fatte} di {tot}</span>
    </div>
  );

  const conferma = () => {
    const scelte = { bibite: espandi(bibite), pizze: espandi(pizze) };
    onConferma({
      cartId: crypto.randomUUID(), menuItemId: item.id, nome: item.nome, categoria: "combo",
      prezzoBase: prezzo, qty, ingredientiRimossi: [], ingredientiAggiunti: [], noteItem: nota.trim(), prezzoTotaleItem: prezzo,
      combo: {
        scelte,
        dettaglio: testoDettaglioCombo(fissi, { bibite: scelte.bibite.map((id) => perId.get(id)?.nome ?? ""), pizze: scelte.pizze.map((id) => perId.get(id)?.nome ?? "") }),
      },
    });
  };

  return createPortal(
    <div className="cassa-maiuscolo con-tastierino" style={{ position: "fixed", inset: 0, background: "rgba(28,29,24,0.55)", zIndex: 200, display: "flex", flexDirection: "column", justifyContent: "flex-end" }} onClick={onChiudi}>
      <div style={{ background: "var(--surface)", borderRadius: "20px 20px 0 0", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden", margin: "0 auto", width: "100%", maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 0" }}><div style={{ width: 40, height: 4, borderRadius: 2, background: "var(--border)" }} /></div>
        <div style={{ padding: "12px 20px 14px", borderBottom: "1px solid var(--border-soft)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 20, color: "var(--text)" }}>{item.nome}</div>
            <div className="num" style={{ fontSize: 13, color: "var(--text-2)", marginTop: 2, fontWeight: 500 }}>{euro(prezzo)}</div>
          </div>
          <button onClick={onChiudi} style={{ background: "#fff", border: "1px solid var(--border)", color: "var(--text-3)", width: 32, height: 32, borderRadius: "50%", fontSize: 14, cursor: "pointer", flexShrink: 0 }}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "4px 20px 16px" }}>
          <div style={{ background: "var(--surface-muted)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", marginTop: 12, fontSize: 12.5, lineHeight: 1.5, color: "var(--text-2)" }}>
            <strong style={{ color: "var(--text)" }}>Comprende:</strong>{" "}
            {[
              fissi.length ? fissi.join(", ") : "",
              cfg.pizzeSpeciali > 0 ? `${cfg.pizzeSpeciali} pizze speciali a scelta` : "",
              cfg.bibite > 0 ? `${cfg.bibite} ${cfg.bibite === 1 ? "bibita" : "bibite"} da 33cl a scelta` : "",
            ].filter(Boolean).join(" + ")}
          </div>
          {cfg.pizzeSpeciali > 0 && (<>
            {titolo("Pizze speciali", nPizze, cfg.pizzeSpeciali)}
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>{pizzeOpz.map((it) => riga(it, pizze, setPizze, cfg.pizzeSpeciali))}</div>
          </>)}
          {cfg.bibite > 0 && (<>
            {titolo(cfg.bibite === 1 ? "Bibita" : "Bibite", nBibite, cfg.bibite)}
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>{bibiteOpz.map((it) => riga(it, bibite, setBibite, cfg.bibite))}</div>
          </>)}
          <input style={{ ...fieldSt, marginTop: 14 }} placeholder="Note (es. senza ghiaccio…)" value={nota} onChange={inMaius(setNota)} />
        </div>

        <div className="via-col-tastierino" style={{ padding: "14px 20px", borderTop: "1px solid var(--border-soft)", background: "var(--surface-muted)", paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
          {!completo && <div style={{ fontSize: 12.5, color: "var(--danger)", textAlign: "center", marginBottom: 10 }}>Manca da scegliere: {mancano}</div>}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button onClick={() => setQty((q) => Math.max(1, q - 1))} style={{ ...btn, width: 32, height: 32 }}>−</button>
              <span className="num" style={{ fontSize: 15, fontWeight: 500, minWidth: 20, textAlign: "center" }}>{qty}</span>
              <button onClick={() => setQty((q) => q + 1)} style={{ ...btn, width: 32, height: 32 }}>+</button>
            </div>
            <div className="num" style={{ marginLeft: "auto", fontFamily: "var(--font-display)", fontSize: 22, color: "var(--text)" }}>{euro(prezzo * qty)}</div>
          </div>
          <button onClick={conferma} disabled={!completo} style={{ width: "100%", background: completo ? "var(--text)" : "var(--border)", color: completo ? "#fff" : "var(--text-faint)", border: "none", padding: 14, borderRadius: 9, fontSize: 14, fontWeight: 500, cursor: completo ? "pointer" : "default", fontFamily: "var(--font-ui)" }}>
            Aggiungi al carrello
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// Promemoria per la cassiera: prima di confermare, se nel carrello non c'è un fritto / una bevanda, glielo ricorda
// con le stesse parole dell'app (le legge al cliente). Ogni domanda si fa una volta sola per ordine.
const DOMANDE: Record<string, { testo: string; sub: string }> = {
  fritti: { testo: "Vuoi aggiungere un fritto da sgranocchiare?", sub: "Olive ascolane, supplì, patatine…" },
  bevande: { testo: "Gradisci qualcosa da bere?", sub: "Acqua, bibite, birra…" },
};

// ── Modale scelta orario di consegna ────────────────────────────
function OrarioConsegnaModal({ tipo, oraConsegna, modConsegna, onSalva, onRimuovi, onChiudi }: {
  tipo: string; oraConsegna: string; modConsegna: string;
  onSalva: (ora: string, modalita: string) => void; onRimuovi: () => void; onChiudi: () => void;
}) {
  const [ora, setOra] = useState(oraConsegna);
  const [modalita, setModalita] = useState(modConsegna === "non_prima" ? "non_prima" : "alle_ore");
  const asporto = tipo === "asporto";

  return createPortal(
    <div className="cassa-maiuscolo con-tastierino" style={{ position: "fixed", inset: 0, background: "rgba(28,29,24,0.55)", zIndex: 210, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
      onClick={onChiudi}>
      <div style={{ background: "var(--surface)", borderRadius: 20, display: "flex", flexDirection: "column", width: "100%", maxWidth: 420 }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "20px 20px 16px" }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 18, color: "var(--text)", marginBottom: 14 }}>{asporto ? "Orario di ritiro" : "Orario di consegna"}</div>

          <label style={{ display: "block", fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.6, marginBottom: 6 }}>{asporto ? "Il cliente ritira alle" : "Orario comunicato al cliente"}</label>
          <CampoOra style={{ ...fieldSt, marginBottom: asporto ? 18 : 14 }} value={ora} onChange={setOra} />

          {/* Asporto: solo l'ora a cui passa il cliente (niente «alle ore / non prima»). */}
          {!asporto && <label style={{ display: "block", fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 1.6, marginBottom: 6 }}>Modalità</label>}
          <div style={{ display: asporto ? "none" : "flex", gap: 8, marginBottom: 18 }}>
            {([["alle_ore", "Alle ore"], ["non_prima", "Non prima"]] as const).map(([val, label]) => (
              <button key={val} onClick={() => setModalita(val)} style={{
                flex: 1, padding: "10px", borderRadius: 9, border: "1px solid",
                fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
                background: modalita === val ? "var(--accent-bg-2)" : "#fff",
                borderColor: modalita === val ? "var(--accent-border)" : "var(--border)",
                color: modalita === val ? "var(--accent-ink)" : "var(--text-3)",
              }}>{label}</button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 10, paddingBottom: "max(4px, env(safe-area-inset-bottom))" }}>
            {oraConsegna && (
              <button onClick={onRimuovi} style={{ background: "#fff", border: "1px solid var(--danger-border)", color: "var(--danger)", padding: "11px 16px", borderRadius: 9, cursor: "pointer", fontFamily: "var(--font-ui)", fontSize: 12.5 }}>Rimuovi</button>
            )}
            <button onClick={() => ora && onSalva(ora, asporto ? "alle_ore" : modalita)} disabled={!ora} style={{
              flex: 1, background: ora ? "var(--text)" : "var(--border)", color: ora ? "#fff" : "var(--text-faint)",
              border: "none", padding: "11px 16px", borderRadius: 9, fontSize: 13, fontWeight: 500,
              cursor: ora ? "pointer" : "default", fontFamily: "var(--font-ui)",
            }}>Salva</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Ricerca/creazione cliente (domicilio) ──────────────────────
const MESSAGGI_DOMICILIO = ["Resto a 50 euro", "Citofono rotto, chiamare", "Chiamare all'arrivo", "TAGLIATE"];

// Il domicilio di solito arriva per telefono, il resto da chi è in pizzeria: quel tasto sta a sinistra ed è già scelto.
const canalePredefinito = (tipo: string): "walk_in" | "telefono" => (tipo === "domicilio" ? "telefono" : "walk_in");

function CartContents({ cart, setCart, canale, setCanale, tipo, setTipo, tavolo, setTavolo, clienteNome, setClienteNome, clienteTel, setClienteTel, clienteIndirizzo, setClienteIndirizzo, nomeCitofono, setNomeCitofono, note, setNote, costoConsegna, setCostoConsegna, sconto, setSconto, oraConsegna, modConsegna, onApriOrario, onModifica, onScegliCliente, noteDomicilio, setNoteDomicilio, metodoPagamento, setMetodoPagamento, onConferma, loading, justSent, inModifica, onEsciModifica, ripresa, onCancellaBozza, onBanco, conCoperto, coperti, setCoperti, tipoOriginale, onCambiaTipo }: any) {
  // Che tastierino aprire su questo campo (components/tastiera): lettere o solo numeri.
  const tast = (m: ModoTastiera) => ({ "data-tast": m, inputMode: (m === "n" ? "numeric" : "text") as "numeric" | "text", autoComplete: SENZA_COMPILAZIONE });
  const totCoperto = conCoperto ? coperti * PREZZO_COPERTO : 0;
  const subtotale = cart.reduce((a: number, c: CartItem) => a + c.prezzoTotaleItem * c.qty, 0) + totCoperto;
  const consegna = tipo === "domicilio" ? (parseFloat(costoConsegna) || 0) : 0;
  const scontato = scontoCassaValido(sconto, subtotale + consegna);
  const totale = subtotale + consegna - scontato;
  // Al domicilio, scrivendo il nome sul citofono o il telefono escono i clienti: un tocco compila tutto.
  const campoTelefono = (
    <CampoCliente cerca={tipo === "domicilio" ? "telefono" : null} onScegli={onScegliCliente}
      {...tast("n")} style={fieldSt} placeholder="Telefono" value={clienteTel} onChange={(e: any) => setClienteTel(e.target.value)} />
  );
  const campoCitofono = (
    <CampoCliente cerca="nome" onScegli={onScegliCliente} {...tast("t")} style={fieldSt} placeholder="Nome sul citofono"
      value={nomeCitofono || clienteNome} onChange={inMaius((v: string) => { setNomeCitofono(v); setClienteNome(v); })} />
  );
  return (
    <>
      {/* Campi ordine + lista prodotti: un'unica area scrollabile, così quando
          i campi del domicilio (orario, note, ecc.) si allungano non "spingono"
          fuori vista i prodotti già aggiunti al carrello — solo il riepilogo/
          conferma in fondo resta fisso. */}
      <div data-tast-carrello style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 10, borderBottom: "1px solid var(--border-soft)" }}>
        {inModifica && (
          <div style={{ background: "var(--accent-bg-2)", border: "1px solid var(--accent-border)", borderRadius: 10, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, fontSize: 12.5, color: "var(--text)", lineHeight: 1.35 }}>
              <strong>✎ Modifichi l'ordine #{inModifica}</strong><br />
              <span style={{ color: "var(--text-3)", fontSize: 11.5 }}>Aggiungi, togli o cambia le pizze, poi «Salva modifiche»: la comanda esce di nuovo.</span>
              {tipoOriginale && tipo !== tipoOriginale && (
                <span style={{ display: "block", marginTop: 4, color: "var(--danger)", fontSize: 11.5, fontWeight: 600 }}>
                  {tipo === "asporto" ? "Da domicilio ad asporto: il costo di consegna viene tolto." : "Da asporto a domicilio: controlla indirizzo, costo e orario."}
                </span>
              )}
            </div>
            <button onClick={onEsciModifica} style={{ border: "1px solid var(--border)", background: "#fff", color: "var(--text-3)", borderRadius: 8, padding: "6px 10px", fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Esci</button>
          </div>
        )}
        {ripresa && !inModifica && (
          <div style={{ background: ripresa === "controlla" ? "var(--danger-bg)" : "var(--accent-bg-2)", border: `1px solid ${ripresa === "controlla" ? "var(--danger-border)" : "var(--accent-border)"}`, borderRadius: 10, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, fontSize: 12.5, color: "var(--text)", lineHeight: 1.35 }}>
              <strong>↺ Ordine ripreso</strong><br />
              <span style={{ color: ripresa === "controlla" ? "var(--danger)" : "var(--text-3)", fontSize: 11.5 }}>
                {ripresa === "controlla" ? "Stava partendo: guarda in «Ordini» se c'è già, prima di confermarlo di nuovo." : "Non era stato confermato."}
              </span>
            </div>
            <button onClick={onCancellaBozza} style={{ border: "1px solid var(--border)", background: "#fff", color: "var(--danger)", borderRadius: 8, padding: "6px 10px", fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Cancella</button>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, ...(inModifica ? { pointerEvents: "none", opacity: 0.55 } : {}) }}>
          {(canalePredefinito(tipo) === "telefono" ? (["telefono", "walk_in"] as const) : (["walk_in", "telefono"] as const)).map((c) => (
            <button key={c} onClick={() => setCanale(c)} style={{
              flex: 1, padding: "9px", borderRadius: 9, border: "1px solid",
              fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
              background: canale === c ? "var(--text)" : "#fff",
              borderColor: canale === c ? "var(--text)" : "var(--border)",
              color: canale === c ? "#fff" : "var(--text-3)",
            }}>{c === "walk_in" ? "Walk-in" : "Telefono"}</button>
          ))}
        </div>
        {/* Modificando un ordine si può passare solo tra asporto e domicilio; il tavolo resta tavolo. */}
        <div style={{ display: "flex", gap: 6 }}>
          {(["asporto", "domicilio", "tavolo"] as const).map((t) => (
            <button key={t} onClick={() => onCambiaTipo(t)} disabled={!!inModifica && (t === "tavolo" || tipoOriginale === "tavolo")} style={{
              opacity: inModifica && (t === "tavolo" || tipoOriginale === "tavolo") ? 0.55 : 1,
              flex: 1, padding: "7px 3px", borderRadius: 8, border: "1px solid",
              fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)", textTransform: "capitalize",
              background: tipo === t ? "var(--accent-bg-2)" : "transparent",
              borderColor: tipo === t ? "var(--accent-border)" : "var(--border)",
              color: tipo === t ? "var(--text)" : "var(--text-3)",
            }}>{t}</button>
          ))}
          {onBanco && (
            <button onClick={onBanco} style={{
              flex: 1, padding: "7px 3px", borderRadius: 8, border: "1px solid var(--border)",
              fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)", background: "transparent", color: "var(--text-3)",
            }}>Banco</button>
          )}
        </div>
        {tipo === "tavolo" && (
          <input {...tast("t")} style={{ ...fieldSt, borderColor: "var(--accent-border)", fontWeight: 600 }} placeholder="Tavolo * (numero o nome)" value={tavolo} onChange={inMaius(setTavolo)} />
        )}
        {/* Coperto: si parte da zero e le persone vanno contate prima di confermare (rosso finché non lo si fa). */}
        {conCoperto && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 9, border: `1px solid ${coperti ? "var(--accent-border)" : "var(--danger-border)"}`, background: coperti ? "var(--accent-bg-2)" : "var(--danger-bg)" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Coperto *</div>
              <div style={{ fontSize: 11, color: coperti ? "var(--text-3)" : "var(--danger)" }}>{coperti ? `${euro(PREZZO_COPERTO)} a persona` : "Quante persone?"}</div>
            </div>
            <button type="button" aria-label="Una persona in meno" onClick={() => setCoperti((n: number) => copertiValidi(n - 1))} style={{ width: 38, height: 38, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 19, cursor: "pointer" }}>−</button>
            <span className="num" style={{ fontSize: 18, fontWeight: 600, minWidth: 24, textAlign: "center" }}>{coperti}</span>
            <button type="button" aria-label="Una persona in più" onClick={() => setCoperti((n: number) => copertiValidi(n + 1))} style={{ width: 38, height: 38, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 19, cursor: "pointer" }}>+</button>
          </div>
        )}
        {/* Al domicilio il nome è uno solo: quello sul citofono. */}
        {tipo !== "domicilio" && (
          <input {...tast("t")} style={fieldSt} placeholder="Nome cliente" value={clienteNome} onChange={inMaius(setClienteNome)} />
        )}
        {/* Al domicilio qui c'è il nome sul citofono e il telefono sta sotto l'indirizzo; negli altri casi c'è il telefono. */}
        {tipo === "domicilio" ? campoCitofono : campoTelefono}
        {/* Asporto: a che ora passa il cliente a ritirare (vuoto = subito, come sempre). */}
        {tipo === "asporto" && (
          <button onClick={onApriOrario} style={{
            display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%",
            background: "#fff", border: "1px solid var(--border)", color: "var(--text-2)",
            padding: "9px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
          }}>
            <span>Orario di ritiro</span>
            <span className="num" style={{ fontWeight: 500, color: oraConsegna ? "var(--text)" : "var(--text-faint)" }}>
              {oraConsegna ? `Alle ${oraConsegna}` : "Subito"}
            </span>
          </button>
        )}
        {tipo === "domicilio" && (
          <>
            {/* Per via si cerca solo partendo da zero: con telefono o nome già scritti è un indirizzo nuovo da digitare. */}
            <CampoCliente cerca={!clienteTel && !nomeCitofono && !clienteNome ? "indirizzo" : null} onScegli={onScegliCliente}
              {...tast("t")} style={fieldSt} placeholder="Indirizzo *" value={clienteIndirizzo} onChange={inMaius(setClienteIndirizzo)} />
            {campoTelefono}
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 12.5, color: "var(--text-2)", flex: 1 }}>Costo consegna</span>
              <div style={{ position: "relative", width: 90 }}>
                <span style={{ position: "absolute", left: 10, top: 9, color: "var(--text-muted)", fontSize: 12.5 }}>€</span>
                <input
                  type="text" {...tast("n")}
                  style={{ ...fieldSt, paddingLeft: 22, textAlign: "right" }}
                  value={costoConsegna}
                  onChange={(e: any) => setCostoConsegna(e.target.value.replace(",", "."))}
                />
              </div>
            </div>

            <button onClick={onApriOrario} style={{
              display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%",
              background: "#fff", border: "1px solid var(--border)", color: "var(--text-2)",
              padding: "9px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
            }}>
              <span>Orario di consegna</span>
              <span className="num" style={{ fontWeight: 500, color: oraConsegna ? "var(--text)" : "var(--text-faint)" }}>
                {oraConsegna ? `${modConsegna === "non_prima" ? "Non prima " : ""}${oraConsegna}` : "Non impostato"}
              </span>
            </button>

            <textarea {...tast("t")} style={{ ...fieldSt, resize: "none" } as any} rows={2} placeholder="Note per la consegna (es. citofono, piano...)"
              value={noteDomicilio} onChange={inMaius(setNoteDomicilio)} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {MESSAGGI_DOMICILIO.map((msg) => (
                <button key={msg} onClick={() => setNoteDomicilio((p: string) => p.includes(msg) ? p : (p ? `${p}, ${msg}` : msg))} style={{
                  padding: "5px 11px", borderRadius: 20, fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)",
                  border: "1px solid var(--border)", background: "var(--surface-muted)", color: "var(--text-3)",
                }}>{msg}</button>
              ))}
            </div>
          </>
        )}
      </div>

      <div style={{ padding: "14px 20px" }}>
        {cart.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 0", color: "var(--text-faint)", fontSize: 13 }}>
            Tocca una pizza dal menù per iniziare l'ordine
          </div>
        ) : ordinaRighe<CartItem>(cart, (c) => [c.categoria, c.nome]).map((item: CartItem) => (
          <div key={item.cartId} style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text)" }}>{item.nome}</div>
                {item.combo && <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>{item.combo.dettaglio}</div>}
                <div className="num" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{euro(item.prezzoTotaleItem)} cad.</div>
                {item.impasto && <div style={{ fontSize: 11, color: "var(--text)", fontWeight: 600 }}>Impasto {item.impasto.nome} (+{euro(item.impasto.supplemento)})</div>}
                {(item.meta
                  ? [[item.meta.primaNome, item.ingredientiRimossi, item.ingredientiAggiunti], [item.meta.secondaNome, item.meta.rimossi, item.meta.aggiunti]] as const
                  : [["", item.ingredientiRimossi, item.ingredientiAggiunti]] as const
                ).map(([meta, senza, con], n) => (
                  <div key={n}>
                    {meta && <div style={{ fontSize: 11, color: "var(--text)", fontWeight: 600 }}>½ {meta}</div>}
                    {senza.length > 0 && <div style={{ fontSize: 11, color: "var(--danger)" }}>Senza: {senza.map((i) => i.nome).join(", ")}</div>}
                    {con.length > 0 && <div style={{ fontSize: 11, color: "var(--accent-ink)" }}>Con: {con.map((i) => i.nome).join(", ")}</div>}
                  </div>
                ))}
                {item.noteItem && <div style={{ fontSize: 11, color: "var(--text-3)" }}>Note: {item.noteItem}</div>}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <button onClick={() => setCart((p: CartItem[]) => { const ex = p.find((c) => c.cartId === item.cartId); if (!ex) return p; return ex.qty === 1 ? p.filter((c) => c.cartId !== item.cartId) : p.map((c) => c.cartId === item.cartId ? { ...c, qty: c.qty - 1 } : c); })}
                  style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 17, cursor: "pointer" }}>−</button>
                <span className="num" style={{ fontSize: 14, minWidth: 18, textAlign: "center" }}>{item.qty}</span>
                <button onClick={() => setCart((p: CartItem[]) => p.map((c) => c.cartId === item.cartId ? { ...c, qty: c.qty + 1 } : c))}
                  style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)", fontSize: 17, cursor: "pointer" }}>+</button>
              </div>
              <span className="num" style={{ fontSize: 13, fontWeight: 500, color: "var(--text)", minWidth: 56, textAlign: "right", flexShrink: 0 }}>{euro(item.prezzoTotaleItem * item.qty)}</span>
            </div>
            {/* Modifica la pizza (ingredienti, formato, impasto, note) oppure toglila del tutto, qualunque sia la quantità. */}
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              {CAT_PIZZA.includes(item.categoria) && !item.combo && !item.conservaRigaId && onModifica && (
                <button onClick={() => onModifica(item)} style={{
                  padding: "6px 14px", borderRadius: 8, border: "1px solid var(--border)", background: "#fff", color: "var(--text)",
                  fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
                }}>✎ Modifica</button>
              )}
              <button onClick={() => setCart((p: CartItem[]) => p.filter((c) => c.cartId !== item.cartId))} style={{
                padding: "6px 14px", borderRadius: 8, border: "1px solid var(--danger-border)", background: "var(--danger-bg)", color: "var(--danger)",
                fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)",
              }}>✕ Togli</button>
            </div>
          </div>
        ))}
        {cart.length > 0 && (
          <textarea {...tast("t")} style={{ ...fieldSt, resize: "none", marginTop: 4 } as any} rows={2} placeholder="Note ordine…" value={note} onChange={inMaius(setNote)} />
        )}
        {/* All'asporto la scorciatoia «TAGLIATE» finisce nelle note dell'ordine (al domicilio è tra le note di consegna). */}
        {cart.length > 0 && tipo === "asporto" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {["TAGLIATE"].map((msg) => (
              <button key={msg} onClick={() => setNote((p: string) => p.includes(msg) ? p : (p ? `${p}, ${msg}` : msg))} style={{
                padding: "5px 11px", borderRadius: 20, fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)",
                border: "1px solid var(--border)", background: "var(--surface-muted)", color: "var(--text-3)",
              }}>{msg}</button>
            ))}
          </div>
        )}
      </div>
      </div>

      <div style={{ padding: "16px 20px", borderTop: "1px solid var(--border-soft)", paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {(["contanti", "pos"] as const).map((m) => (
            <button key={m} onClick={() => setMetodoPagamento(m)} style={{
              flex: 1, padding: "9px", borderRadius: 9, border: "1px solid",
              fontSize: 12.5, cursor: "pointer", fontFamily: "var(--font-ui)",
              background: metodoPagamento === m ? "var(--text)" : "#fff",
              borderColor: metodoPagamento === m ? "var(--text)" : "var(--border)",
              color: metodoPagamento === m ? "#fff" : "var(--text-3)",
            }}>{m === "contanti" ? "Contanti" : "POS"}</button>
          ))}
        </div>
        {totCoperto > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Coperto × {coperti}</span>
            <span className="num" style={{ fontSize: 12.5, color: "var(--text-2)" }}>{euro(totCoperto)}</span>
          </div>
        )}
        {consegna > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Consegna</span>
            <span className="num" style={{ fontSize: 12.5, color: "var(--text-2)" }}>{euro(consegna)}</span>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 12.5, color: "var(--text-muted)", flex: 1 }}>Sconto</span>
          <div style={{ position: "relative", width: 90 }}>
            <span style={{ position: "absolute", left: 10, top: 9, color: "var(--text-muted)", fontSize: 12.5 }}>−€</span>
            <input type="text" {...tast("n")} inputMode="decimal" aria-label="Sconto in euro" placeholder="0"
              style={{ ...fieldSt, paddingLeft: 28, textAlign: "right" }}
              value={sconto} onChange={(e: any) => setSconto(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))} />
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Totale</span>
          <span className="num" style={{ fontFamily: "var(--font-display)", fontSize: 28, color: "var(--text)" }}>{euro(totale)}</span>
        </div>
        <button onClick={onConferma} disabled={loading || cart.length === 0} style={{
          width: "100%", border: "none", padding: 14, borderRadius: 9, fontSize: 13, fontWeight: 500,
          cursor: cart.length === 0 ? "default" : "pointer", fontFamily: "var(--font-ui)",
          background: justSent ? "var(--accent)" : cart.length === 0 ? "var(--border)" : "var(--text)",
          color: cart.length === 0 ? "var(--text-faint)" : "#fff",
        }}>
          {loading ? "Invio…" : justSent ? (inModifica ? "✓ Modifiche salvate" : "✓ Ordine confermato") : (inModifica ? "Salva modifiche" : "Conferma ordine")}
        </button>
      </div>
    </>
  );
}

// ── Pagina principale ────────────────────────────────────────
export default function NuovoOrdinePage() {
  const { data: session } = useSession();
  const router = useRouter();
  const user = session?.user as any;
  const isSuperAdmin = user?.ruolo === "super_admin";

  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [ingredienti, setIngredienti] = useState<Ingrediente[]>([]);
  const [sedi, setSedi] = useState<any[]>([]);
  const [sedeSelezionata, setSede] = useState(user?.sedeId ?? "");
  const [catFiltro, setCatFiltro] = useState("pizze_rosse");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [canale, setCanale] = useState<"walk_in" | "telefono">("walk_in");
  const [tipo, setTipo] = useState<"asporto" | "domicilio" | "tavolo">("asporto");
  const [tavolo, setTavolo] = useState("");
  const [coperti, setCoperti] = useState(0); // persone al tavolo, dove si paga il coperto
  const [clienteNome, setClienteNome] = useState("");
  const [clienteTel, setClienteTel] = useState("");
  const [clienteIndirizzo, setAddr] = useState("");
  const [nomeCitofono, setNomeCitofono] = useState("");
  const [costoConsegna, setCostoConsegna] = useState("1.50");
  const [sconto, setSconto] = useState("");
  // Vendita al banco (tranci): schermata a parte, l'ordine che si sta prendendo resta com'è.
  const [banco, setBanco] = useState(false);
  const [note, setNote] = useState("");
  const [noteDomicilio, setNoteDomicilio] = useState("");
  const [oraConsegna, setOraConsegna] = useState("");
  const [modConsegna, setModConsegna] = useState("");
  const [metodoPagamento, setMetodoPagamento] = useState<"contanti" | "pos" | "">("");
  const [showOrarioModal, setShowOrarioModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [pizzaModal, setPizzaModal] = useState<any>(null);
  // Riga del carrello che si sta modificando (riapre la finestra della pizza con le scelte già fatte).
  const [rigaInModifica, setRigaInModifica] = useState<CartItem | null>(null);
  const [showCart, setShowCart] = useState(false);
  const [cercaPizza, setCercaPizza] = useState("");
  const [comboModal, setComboModal] = useState<any>(null);
  // Moltiplicatore della pizza maxi in questa sede (null = la sede non la fa).
  const [maxi, setMaxi] = useState<number | null>(null);
  // Promemoria fritto/bevanda: quali domande sono già state fatte per questo ordine e quale è aperta ora.
  const [domandeFatte, setDomandeFatte] = useState<string[]>([]);
  const [domandaAperta, setDomandaAperta] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/sedi").then((r) => r.json()).then((d) => setSedi(Array.isArray(d) ? d : []));
  }, []);

  // ── Modifica di un ordine già confermato (/nuovo-ordine?modifica=ID, dal tasto «Modifica ordine» in Ordini) ──
  // Il cliente richiama dopo qualche minuto: aggiunge, toglie o cambia una pizza. L'ordine si ricarica nel carrello con
  // le stesse scelte e, al salvataggio, sostituisce le righe (stesso numero ordine) e la comanda esce di nuovo.
  const [ordineMod, setOrdineMod] = useState<any>(null);
  const [modCaricata, setModCaricata] = useState(false);
  const [menuDellaSede, setMenuDellaSede] = useState("");
  useEffect(() => {
    const id = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("modifica") : null;
    if (!id) return;
    fetch(`/api/ordini/${id}`).then(async (r) => {
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.id) { toast.error(d?.error ?? "Non riesco ad aprire l'ordine da modificare"); return; }
      if (["consegnato", "annullato"].includes(d.stato)) { toast.error("Questo ordine è già chiuso: non si può più modificare"); return; }
      if (d.canale === "online" || d.daAssistente) { toast.error("Gli ordini dell'app o dell'assistente vocale non si modificano da qui"); return; }
      if (d.stripePaymentId || parseFloat(d.scontoFedelta ?? 0) > 0 || parseFloat(d.scontoCodice ?? 0) > 0) { toast.error("Ordine con pagamento online o sconto applicato: non si può modificare da qui"); return; }
      setSede(d.sedeId);
      setCanale(d.canale === "telefono" ? "telefono" : "walk_in");
      setTipo(d.tipo);
      setTavolo(d.tavolo ?? "");
      setClienteNome(d.clienteNome && d.clienteNome !== "Cliente anonimo" && !/^Tavolo /i.test(d.clienteNome) ? d.clienteNome : "");
      setClienteTel(d.clienteTelefono ?? "");
      setAddr(d.clienteIndirizzo ?? "");
      setNomeCitofono(d.nomeCitofono ?? "");
      setNote(d.note ?? "");
      setNoteDomicilio(d.noteDomicilio ?? "");
      setCostoConsegna(String(parseFloat(d.costoConsegna ?? 0) || 0));
      setSconto(parseFloat(d.scontoCassa ?? 0) > 0 ? String(parseFloat(d.scontoCassa)) : "");
      setMetodoPagamento(d.metodoPagamento === "pos" || d.metodoPagamento === "contanti" ? d.metodoPagamento : "");
      if (d.oraConsegnaComunicata) {
        const t = new Date(d.oraConsegnaComunicata);
        setOraConsegna(`${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`);
        setModConsegna(d.modalitaConsegna ?? "");
      }
      setOrdineMod(d);
    }).catch(() => toast.error("Non riesco ad aprire l'ordine da modificare"));
  }, []);

  // La sede si decide DOPO che la sessione è pronta: chi lavora in una sede usa sempre la propria (altrimenti, con la pagina
  // ricaricata, la cassa poteva partire dalla prima sede della lista e il server rifiutava l'ordine con «Permesso negato»);
  // solo il super admin parte dalla prima sede e può cambiarla dal menu.
  useEffect(() => {
    if (!user) return;
    if (!isSuperAdmin && user.sedeId) { if (sedeSelezionata !== user.sedeId) setSede(user.sedeId); return; }
    if (!sedeSelezionata && sedi.length > 0) setSede(sedi[0].id);
  }, [user, isSuperAdmin, sedi, sedeSelezionata]);

  // Menù e ingredienti della sede: si ricaricano da soli ogni 30 secondi e quando si torna sulla scheda, così chi sta
  // prendendo un ordine vede subito un prodotto o un ingrediente segnato esaurito da un collega.
  const caricaMenuSede = useCallback(() => {
    if (!sedeSelezionata) return;
    fetch(`/api/menu?sedeId=${sedeSelezionata}`).then((r) => r.json()).then((d) => {
      setMaxi(d.maxi?.moltiplicatore ?? null);
      setMenuItems((d.items ?? []).filter((i: any) => i.isAttivo));
      setMenuDellaSede(sedeSelezionata);
    }).catch(() => {});
    fetch(`/api/ingredienti?sedeId=${sedeSelezionata}`).then((r) => r.json()).then((d) =>
      setIngredienti(Array.isArray(d) ? d
        .map((i: Ingrediente) => ({ ...i, nome: nomeCassa(i.nome), nomeCompleto: i.nome }))
        .sort((a: Ingrediente, b: Ingrediente) => a.nome.localeCompare(b.nome, "it", { sensitivity: "base" })) : [])).catch(() => {});
  }, [sedeSelezionata]);

  useEffect(() => {
    caricaMenuSede();
    const iv = setInterval(caricaMenuSede, 30000);
    const alRitorno = () => { if (document.visibilityState === "visible") caricaMenuSede(); };
    document.addEventListener("visibilitychange", alRitorno);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", alRitorno); };
  }, [caricaMenuSede]);

  // ── Ordine in corso salvato sul computer della cassa (lib/bozza-cassa.ts) ──
  // bozzaSede = sede per cui il ripristino è già stato fatto: finché è vuota non si salva niente (altrimenti la pagina
  // appena aperta, ancora vuota, cancellerebbe l'ordine salvato). Modificando un ordine confermato non si usa.
  const [bozzaSede, setBozzaSede] = useState("");
  const [ripresa, setRipresa] = useState<"" | "ripreso" | "controlla">("");
  const inviatoRef = useRef(false);
  const urlDiModifica = () => !!new URLSearchParams(window.location.search).get("modifica");

  useEffect(() => {
    if (!user || !sedeSelezionata || bozzaSede === sedeSelezionata || ordineMod || urlDiModifica()) return;
    if (!isSuperAdmin && user.sedeId && sedeSelezionata !== user.sedeId) return;
    // Il super admin che cambia sede porta con sé il carrello: la copia della sede di prima non serve più.
    if (bozzaSede) { cancellaBozza(bozzaSede); setBozzaSede(sedeSelezionata); return; }
    const b = leggiBozza(sedeSelezionata);
    if (b) {
      setCart(b.cart as CartItem[]); setCanale(b.canale); setTipo(b.tipo); setTavolo(b.tavolo); setClienteNome(b.clienteNome);
      setClienteTel(b.clienteTel); setAddr(b.clienteIndirizzo); setNomeCitofono(b.nomeCitofono); setCostoConsegna(b.costoConsegna); setSconto(b.sconto ?? "");
      setNote(b.note); setNoteDomicilio(b.noteDomicilio); setOraConsegna(b.oraConsegna); setModConsegna(b.modConsegna);
      setCoperti(copertiValidi(b.coperti));
      setMetodoPagamento(b.metodoPagamento); setDomandeFatte(b.domandeFatte ?? []);
      setRipresa(b.daControllare ? "controlla" : "ripreso");
      toast(b.daControllare ? "Ordine ripreso: controlla in «Ordini» che non ci sia già" : "Ordine in corso ripreso", { id: "bozza", duration: 5000 });
    }
    setBozzaSede(sedeSelezionata);
  }, [user, isSuperAdmin, sedeSelezionata, bozzaSede, ordineMod]);

  useEffect(() => {
    if (!bozzaSede || bozzaSede !== sedeSelezionata || ordineMod || inviatoRef.current || urlDiModifica()) return;
    salvaBozza(bozzaSede, {
      cart, canale, tipo, tavolo, coperti, clienteNome, clienteTel, clienteIndirizzo, nomeCitofono, costoConsegna, sconto, note, noteDomicilio,
      oraConsegna, modConsegna, metodoPagamento, domandeFatte, daControllare: loading || ripresa === "controlla",
    });
  }, [bozzaSede, sedeSelezionata, ordineMod, cart, canale, tipo, tavolo, coperti, clienteNome, clienteTel, clienteIndirizzo, nomeCitofono,
    costoConsegna, sconto, note, noteDomicilio, oraConsegna, modConsegna, metodoPagamento, domandeFatte, loading, ripresa]);

  // Tutto da capo: dopo la conferma, oppure col tasto «Cancella» sull'ordine ripreso.
  const svuotaOrdine = () => {
    setCart([]); setTavolo(""); setCoperti(0); setClienteNome(""); setClienteTel(""); setAddr(""); setNomeCitofono(""); setCostoConsegna("1.50"); setSconto("");
    setNote(""); setNoteDomicilio(""); setOraConsegna(""); setModConsegna(""); setMetodoPagamento(""); setDomandeFatte([]);
    setRipresa(""); setShowCart(false); setCanale(canalePredefinito(tipo));
  };

  // Se mentre si modifica un ordine si va su «Nuovo ordine» dal menù laterale, la pagina resta la stessa: si esce dalla
  // modifica e si riparte da zero, altrimenti il nuovo ordine sovrascriverebbe quello vecchio.
  useEffect(() => {
    if (!ordineMod) return;
    const iv = setInterval(() => {
      if (new URLSearchParams(window.location.search).get("modifica")) return;
      setOrdineMod(null); setModCaricata(false); setCart([]); setTavolo(""); setCoperti(0); setClienteNome(""); setClienteTel(""); setAddr("");
      setNomeCitofono(""); setCostoConsegna("1.50"); setSconto(""); setNote(""); setNoteDomicilio(""); setOraConsegna(""); setModConsegna(""); setMetodoPagamento("");
      setCanale("walk_in"); setTipo("asporto"); setShowCart(false);
      setRipresa(""); setBozzaSede("");
    }, 400);
    return () => clearInterval(iv);
  }, [ordineMod]);

  // Quando il menù della sede è pronto, le righe dell'ordine da modificare diventano righe del carrello (una sola volta).
  useEffect(() => {
    if (!ordineMod || modCaricata) return;
    if (menuDellaSede !== ordineMod.sedeId || !menuItems.length || !ingredienti.length) return;
    setModCaricata(true);
    (async () => {
      const impasti: ImpastoCassa[] = await fetch(`/api/impasti?sedeId=${ordineMod.sedeId}`).then((r) => r.json()).then((d) => d.impasti ?? []).catch(() => []);
      setCoperti(copertiValidi((ordineMod.items ?? []).filter(eCoperto).reduce((a: number, it: any) => a + it.quantita, 0)));
      const righe: CartItem[] = (ordineMod.items ?? []).filter((it: any) => !eCoperto(it)).map((it: any): CartItem => {
        const prezzoRiga = parseFloat(it.prezzoSnapshot) || 0;
        const m = it.menuItemId ? menuItems.find((x) => x.id === it.menuItemId) : null;
        const noteRiga: string = it.noteItem ?? "";
        const parti = noteRiga.split("|").map((s) => s.trim()).filter(Boolean);
        const libera = parti.filter((p) => !/^IMPASTO /i.test(p) && !/^(senza|con):/i.test(p)).join(" | ");
        // Riga da tenere com'è: combo, prodotto non più nel menù, extra di sede, oppure extra/impasto che non si riconoscono.
        const bloccata = (): CartItem => ({
          cartId: crypto.randomUUID(), menuItemId: it.menuItemId ?? "", nome: it.nomeSnapshot, categoria: m?.categoria ?? it.menuItem?.categoria ?? it.sedeExtra?.categoria ?? "extra",
          prezzoBase: prezzoRiga, qty: it.quantita, ingredientiRimossi: [], ingredientiAggiunti: [], noteItem: noteRiga, prezzoTotaleItem: prezzoRiga,
          conservaRigaId: it.id,
        });
        // Maxi metà e metà: si ricostruisce dalle scelte salvate (se manca qualcosa resta com'è).
        const mm = leggiMaxiMeta(it.comboScelte);
        if (mm && m) {
          const altra = menuItems.find((x) => x.id === mm.secondaId);
          const voci = (ids: string[]) => ids.map((id) => ingredienti.find((x) => x.id === id));
          const gruppi = [mm.rimossi, mm.aggiunti, mm.rimossi2, mm.aggiunti2].map(voci);
          const imp = it.impastoId ? impasti.find((x) => x.id === it.impastoId) : undefined;
          if (!altra || (it.impastoId && !imp) || gruppi.some((g) => g.some((x) => !x))) return bloccata();
          const [via1, piu1, via2, piu2] = gruppi as Ingrediente[][];
          const corto = (i: Ingrediente) => ({ id: i.id, nome: i.nome });
          const conPrezzo = (i: Ingrediente) => ({ id: i.id, nome: i.nome, prezzo: i.prezzoAggiunta });
          return {
            cartId: crypto.randomUUID(), menuItemId: m.id, nome: nomeMaxiMeta(m.nome, altra.nome), categoria: m.categoria, taglia: "maxi",
            prezzoBase: prezzoRiga, qty: it.quantita, noteItem: mm.nota, prezzoTotaleItem: prezzoRiga,
            ingredientiRimossi: via1.map(corto), ingredientiAggiunti: piu1.map(conPrezzo),
            meta: { primaNome: m.nome, secondaId: altra.id, secondaNome: altra.nome, rimossi: via2.map(corto), aggiunti: piu2.map(conPrezzo) },
            impasto: imp ? { id: imp.id, nome: imp.nome, supplemento: imp.supplemento } : undefined,
          };
        }
        if (!m || it.sedeExtraId || m.categoria === "combo" || it.comboScelte) return bloccata();

        // Extra: ids salvati (ordini nuovi) oppure, per quelli vecchi, i nomi scritti nella nota «Con: …».
        let aggiunti: { id: string; nome: string; prezzo: number }[] = [];
        if ((it.ingredientiAggiunti ?? []).length) {
          for (const id of it.ingredientiAggiunti as string[]) {
            const ing = ingredienti.find((x) => x.id === id);
            if (!ing) return bloccata();
            aggiunti.push({ id, nome: ing.nome, prezzo: ing.prezzoAggiunta });
          }
        } else {
          const con = parti.find((p) => /^con:/i.test(p));
          if (con) {
            for (const nome of con.replace(/^con:\s*/i, "").split(",").map((s) => s.trim()).filter(Boolean)) {
              const ing = ingredienti.find((x) => [x.nome, x.nomeCompleto].some((n) => n?.trim().toLowerCase() === nome.toLowerCase()));
              if (!ing) return bloccata();
              aggiunti.push({ id: ing.id, nome: ing.nome, prezzo: ing.prezzoAggiunta });
            }
          }
        }
        const baseIngs: Ingrediente[] = (m.ingredienti ?? []).map((ii: any) => ii.ingrediente ?? ii).map((i: Ingrediente) => ({ ...i, nome: nomeCassa(i.nome) }));
        const rimossi: { id: string; nome: string }[] = [];
        for (const id of (it.ingredientiRimossi ?? []) as string[]) {
          const ing = baseIngs.find((x) => x.id === id) ?? ingredienti.find((x) => x.id === id);
          if (!ing) return bloccata();
          rimossi.push({ id, nome: ing.nome });
        }
        let impasto: CartItem["impasto"];
        if (it.impastoId || it.impasto) {
          const imp = impasti.find((x) => x.id === it.impastoId) ?? impasti.find((x) => x.nome === it.impasto);
          if (!imp) return bloccata();
          impasto = { id: imp.id, nome: imp.nome, supplemento: imp.supplemento };
        }
        const taglia: "normale" | "maxi" | "baby" = /\(baby\)/i.test(it.nomeSnapshot) ? "baby" : /\(maxi\)/i.test(it.nomeSnapshot) ? "maxi" : "normale";
        return {
          cartId: crypto.randomUUID(), menuItemId: m.id, nome: taglia === "maxi" ? `${m.nome} (Maxi)` : taglia === "baby" ? `${m.nome} (Baby)` : m.nome,
          categoria: m.categoria, taglia, prezzoBase: prezzoRiga, qty: it.quantita,
          ingredientiRimossi: rimossi, ingredientiAggiunti: aggiunti, noteItem: libera, prezzoTotaleItem: prezzoRiga, impasto,
        };
      });
      setCart(righe);
    })();
  }, [ordineMod, modCaricata, menuDellaSede, menuItems, ingredienti]);

  // In cassa "Speciali" viene dopo i calzoni; sul sito clienti (OrdinaFlow) è invece la prima sezione.
  const cats = ["pizze_rosse", "pizze_bianche", "calzoni", "focacce", "tranci", "menu_speciale", "combo", "fritti", "dolci", "bevande", "extra"];
  // Disattivato in questa sede (permanente) = non si vede; esaurito oggi o senza un ingrediente = resta, in grigio.
  // (menuItems resta completo: serve per riaprire un ordine che contiene un prodotto disattivato nel frattempo.)
  // Dove c'è il banco, i tranci si possono mettere anche in un ordine (es. al tavolo: pizze al piatto e tranci nello stesso conto).
  const conTranci = SEDI_BANCO.includes(sedi.find((s) => s.id === sedeSelezionata)?.slug);
  const visibili = [
    ...menuItems.filter((m) => m.attivoInSede !== false),
    ...(conTranci ? TRANCI.map((t) => ({ id: idTrancio(t.id), nome: t.nome, categoria: "tranci", prezzoBase: t.prezzo })) : []),
  ] as any[];
  const catsPresenti = cats.filter((c) => visibili.some((m) => m.categoria === c));
  const isSezionePizze = catFiltro === "pizze_rosse" || catFiltro === "pizze_bianche";
  // In ordine alfabetico dentro ogni sezione, per leggere e cercare più in fretta.
  const itemsFiltrati = visibili.filter((m) => m.categoria === catFiltro
    && (!isSezionePizze || m.nome.toLowerCase().includes(cercaPizza.toLowerCase())))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it", { sensitivity: "base" }));
  const cartQty = cart.reduce((a, c) => a + c.qty, 0);
  const conCoperto = tipo === "tavolo" && SEDI_COPERTO.includes(sedi.find((s) => s.id === sedeSelezionata)?.slug);
  const totCoperto = conCoperto ? coperti * PREZZO_COPERTO : 0;
  const subtotale = cart.reduce((a, c) => a + c.prezzoTotaleItem * c.qty, 0) + totCoperto;
  const deliveryFee = tipo === "domicilio" ? (parseFloat(costoConsegna) || 0) : 0;
  const scontato = scontoCassaValido(sconto, subtotale + deliveryFee);
  const totale = subtotale + deliveryFee - scontato;
  const nomeSede = sedi.find((s) => s.id === sedeSelezionata)?.nome ?? "";
  const haBanco = !ordineMod && SEDI_BANCO.includes(sedi.find((s) => s.id === sedeSelezionata)?.slug);
  // Prodotti attivi e non esauriti in questa sede: da qui si sceglie per i combo e si decide se un combo si può vendere.
  const disponibili = menuItems.filter((m) => m.disponibileInSede !== false);

  const handleClick = (item: any) => {
    if (item.disponibileInSede === false) return;
    if (item.categoria === "combo") { if (comboDisponibileIn(item, disponibili)) setComboModal(item); return; }
    const isPizza = CAT_PIZZA.includes(item.categoria);
    if (isPizza) { setPizzaModal(item); return; }
    const prezzo = parseFloat(item.prezzoEffettivo ?? item.prezzoBase);
    setCart((prev) => {
      const ex = prev.find((c) => c.menuItemId === item.id && !c.ingredientiAggiunti.length && !c.ingredientiRimossi.length);
      if (ex) return prev.map((c) => c.cartId === ex.cartId ? { ...c, qty: c.qty + 1 } : c);
      return [...prev, { cartId: crypto.randomUUID(), menuItemId: item.id, nome: item.nome, categoria: item.categoria, prezzoBase: prezzo, qty: 1, ingredientiRimossi: [], ingredientiAggiunti: [], noteItem: "", prezzoTotaleItem: prezzo }];
    });
  };

  const prossimaDomanda = (chiesti: string[]) =>
    (["fritti", "bevande"] as const).find((cat) =>
      !chiesti.includes(cat) && !cart.some((c) => c.categoria === cat || c.categoria === "combo") && disponibili.some((m) => m.categoria === cat));

  // «Conferma ordine»: prima i controlli e, se manca un fritto o una bevanda, la domanda per il cliente; poi l'invio vero.
  const confermaOrdine = () => {
    if (!cart.length) return toast.error("Aggiungi almeno un prodotto");
    if (ordineMod && tipo === "domicilio" && ordineMod.tipo !== "domicilio" && !clienteIndirizzo.trim()) return toast.error("Scrivi l'indirizzo per la consegna");
    if (tipo === "tavolo" && !tavolo.trim()) return toast.error("Indica il tavolo (numero o nome)");
    if (conCoperto && !coperti) return toast.error("Coperto: scegli quante persone sono");
    const cat = ordineMod ? null : prossimaDomanda(domandeFatte); // modificando un ordine non si ripetono le domande fritto/bevanda
    if (cat) { setDomandaAperta(cat); return; }
    inviaOrdine();
  };
  // Sì: si apre la sezione del menù e la cassiera aggiunge (poi preme di nuovo «Conferma»). No: domanda successiva, infine l'invio.
  const rispondiDomanda = (cat: string, si: boolean) => {
    const fatte = [...domandeFatte, cat];
    setDomandeFatte(fatte);
    setDomandaAperta(null);
    if (si) { setCatFiltro(cat); setCercaPizza(""); setShowCart(false); return; }
    const prossima = prossimaDomanda(fatte);
    if (prossima) setDomandaAperta(prossima); else inviaOrdine();
  };

  const inviaOrdine = async () => {
    if (!cart.length) return toast.error("Aggiungi almeno un prodotto");
    if (tipo === "tavolo" && !tavolo.trim()) return toast.error("Indica il tavolo (numero o nome)");
    if (conCoperto && !coperti) return toast.error("Coperto: scegli quante persone sono");
    // Da telefono/tablet non si stampa: la comanda esce dal PC con la stampa automatica attiva.
    const stampaQui = typeof window !== "undefined" && window.innerWidth > 900;
    setLoading(true);
    let oraConsegnaISO: string | null = null;
    // L'orario si comunica al domicilio (consegna) e all'asporto (ritiro); al tavolo no.
    const conOrario = tipo === "domicilio" || tipo === "asporto";
    // Asporto: sempre «ritiro alle ore» (nel box orario non c'è la scelta appena possibile / non prima).
    const modalitaInvio = tipo === "asporto" ? (oraConsegna ? "alle_ore" : null) : tipo === "domicilio" ? (modConsegna || null) : null;
    if (conOrario && oraConsegna) {
      const [h, m] = oraConsegna.split(":").map(Number);
      const d = new Date();
      d.setHours(h, m, 0, 0);
      oraConsegnaISO = d.toISOString();
    }
    const res = await fetch(ordineMod ? `/api/ordini/${ordineMod.id}` : "/api/ordini", {
      method: ordineMod ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sedeId: sedeSelezionata, canale, tipo,
        clienteNome: clienteNome || (tipo === "tavolo" ? `Tavolo ${tavolo.trim()}` : "Cliente anonimo"),
        tavolo: tipo === "tavolo" ? tavolo.trim() : null,
        stampato: stampaQui,
        clienteTelefono: clienteTel || null,
        clienteIndirizzo: tipo === "domicilio" ? clienteIndirizzo : null,
        nomeCitofono: tipo === "domicilio" ? (nomeCitofono || clienteNome || null) : null,
        note: note || null,
        noteDomicilio: tipo === "domicilio" ? (noteDomicilio || null) : null,
        oraConsegnaComunicata: oraConsegnaISO,
        modalitaConsegna: modalitaInvio,
        metodoPagamento: metodoPagamento || null,
        costoConsegna: deliveryFee,
        sconto: scontato,
        items: [...cart.map((c) => c.conservaRigaId ? { conservaRigaId: c.conservaRigaId, quantita: c.qty } : ({
          menuItemId: c.menuItemId,
          nomeSnapshot: c.meta ? c.nome : c.nome + (c.ingredientiAggiunti.length ? ` +${c.ingredientiAggiunti.map((i) => i.nome).join("+")}` : "") + (c.ingredientiRimossi.length ? ` -${c.ingredientiRimossi.map((i) => i.nome).join("-")}` : ""),
          quantita: c.qty,
          // Del combo il dettaglio lo scrive il server: qui basta la nota della cassiera.
          noteItem: (c.combo ? c.noteItem : noteRiga(c)) || null,
          ...(c.meta ? { meta: { secondaId: c.meta.secondaId, rimossi2: c.meta.rimossi.map((i) => i.id), aggiunti2: c.meta.aggiunti.map((i) => i.id), nota: c.noteItem } } : {}),
          ingredientiRimossi: c.ingredientiRimossi.map((i) => i.id),
          ingredientiAggiuntiIds: c.ingredientiAggiunti.map((i) => i.id),
          impastoId: c.impasto?.id,
          ...(c.combo ? { comboScelte: c.combo.scelte } : {}),
          ...(c.taglia === "maxi" ? { taglia: "maxi" } : c.taglia === "baby" ? { taglia: "baby" } : {}),
        })),
        ...(conCoperto && coperti ? [{ menuItemId: ID_COPERTO, nomeSnapshot: NOME_COPERTO, quantita: coperti }] : [])],
      }),
    });
    if (res.ok && !ordineMod) { inviatoRef.current = true; cancellaBozza(sedeSelezionata); }
    setLoading(false);
    if (res.ok) {
      const ordine = await res.json();
      if (ordineMod) {
        // Modifica di un ordine già confermato: la comanda esce di nuovo (con «ORDINE MODIFICATO») dal PC; da telefono/tablet
        // la ristampa la fa la stampa automatica del PC della cassa. Poi si torna alla lista ordini.
        toast.success(`Ordine #${ordine.numeroOrdine} modificato`);
        if (ordine.riderDaAvvisare) toast(`Avvisa ${ordine.riderDaAvvisare}: la consegna #${ordine.numeroOrdine} ora è un ritiro`, { icon: "🛵", duration: 20000 });
        if (stampaQui) await stampaBrowser(ordineApiPerStampa(ordine));
        setJustSent(true);
        setTimeout(() => router.push("/ordini"), 900);
        return;
      }
      toast.success(`Ordine #${ordine.numeroOrdine} creato`);
      if (stampaQui) await stampaBrowser({
        numero: ordine.numeroOrdine, ordineId: ordine.id, sede: nomeSede, canale, tipo, tavolo: tipo === "tavolo" ? tavolo.trim() : undefined, cliente: clienteNome || (tipo === "tavolo" ? `Tavolo ${tavolo.trim()}` : "Cliente anonimo"), telefono: clienteTel, indirizzo: clienteIndirizzo,
        nomeCitofono: tipo === "domicilio" ? (nomeCitofono || clienteNome || undefined) : undefined,
        items: [...ordinaRighe(cart, (c) => [c.categoria, c.nome]).map((c) => ({
          nome: c.nome, qty: c.qty, prezzo: c.prezzoTotaleItem,
          note: noteRiga(c) || undefined,
        })), ...(conCoperto && coperti ? [{ nome: NOME_COPERTO, qty: coperti, prezzo: PREZZO_COPERTO }] : [])],
        totale, costoConsegna: deliveryFee, scontoCassa: scontato || undefined, note,
        noteDomicilio: tipo === "domicilio" ? noteDomicilio : undefined,
        oraConsegnaComunicata: conOrario ? oraConsegna || undefined : undefined,
        modalitaConsegna: (modalitaInvio as any) || undefined,
        metodoPagamento: metodoPagamento || undefined,
        ora: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
      });
      setJustSent(true);
      setTimeout(() => setJustSent(false), 1800);
      inviatoRef.current = false;
      svuotaOrdine();
    } else {
      // Il server dice perché (es. «Capricciosa non è disponibile: Prosciutto cotto è finito in questa sede»): si mostra per intero
      // e si aggiorna subito il menù, così il prodotto risulta già non disponibile.
      const errore = await res.json().catch(() => null);
      toast.error(errore?.error ? String(errore.error) : "Errore nella creazione dell'ordine", { duration: 8000 });
      caricaMenuSede();
    }
  };

  // Cliente scelto dall'elenco sotto il campo. La nota del cliente scelto prima (scelta sbagliata) si toglie.
  const notaCliente = useRef("");
  function scegliCliente(c: ClienteSuggerito) {
    const nome = [c.nome, c.cognome].filter(Boolean).join(" ");
    setClienteNome(nome); setClienteTel(c.telefono ?? ""); setAddr(c.indirizzoDefault ?? "");
    // Il nome del cliente è anche il nome sul citofono (così si lavora al telefono): si compila da solo, resta modificabile.
    setNomeCitofono(nome);
    const prima = notaCliente.current;
    const nota = c.note ?? "";
    notaCliente.current = nota;
    setNoteDomicilio((p) => {
      const base = prima && p.includes(prima) ? p.replace(prima, "").replace(/, ,/g, ",").replace(/^[\s,]+|[\s,]+$/g, "") : p;
      return !nota || base.includes(nota) ? base : base ? `${base}, ${nota}` : nota;
    });
  }

  // Tasti asporto / domicilio / tavolo. Su un ordine nuovo cambia anche il canale proposto; modificando un ordine il canale
  // resta il suo e si sistema quello che dipende dal tipo.
  const cambiaTipo = (t: "asporto" | "domicilio" | "tavolo") => {
    if (t === tipo) return;
    setTipo(t);
    if (!ordineMod) { setCanale(canalePredefinito(t)); return; }
    if (t === "domicilio" && ordineMod.tipo !== "domicilio" && !(parseFloat(costoConsegna) > 0)) setCostoConsegna("1.50");
    if (t === "asporto" && ordineMod.tipo === "domicilio") {
      if (!clienteNome && nomeCitofono) setClienteNome(nomeCitofono);
      // «TAGLIATE» al domicilio sta tra le note di consegna: all'asporto passa nelle note dell'ordine.
      if (noteDomicilio.includes("TAGLIATE") && !note.includes("TAGLIATE")) setNote(note ? `${note}, TAGLIATE` : "TAGLIATE");
    }
    // L'ora del ritiro non è l'ora della consegna: si ricontrolla.
    if (t !== ordineMod.tipo) setShowOrarioModal(true);
  };

  const cartProps = {
    tipoOriginale: ordineMod?.tipo ?? null, onCambiaTipo: cambiaTipo,
    onBanco: haBanco ? () => { setShowCart(false); setBanco(true); } : undefined,
    conCoperto, coperti, setCoperti,
    cart, setCart, canale, setCanale, tipo, setTipo, tavolo, setTavolo, clienteNome, setClienteNome, clienteTel, setClienteTel,
    clienteIndirizzo, setClienteIndirizzo: setAddr, nomeCitofono, setNomeCitofono, note, setNote, costoConsegna, setCostoConsegna, sconto, setSconto,
    oraConsegna, modConsegna, onApriOrario: () => setShowOrarioModal(true),
    onModifica: (riga: CartItem) => {
      const voce = menuItems.find((m) => m.id === riga.menuItemId);
      if (!voce) return toast.error("Questa pizza non è più nel menù: toglila e aggiungila di nuovo");
      setRigaInModifica(riga); setPizzaModal(voce); setShowCart(false);
    },
    onScegliCliente: scegliCliente,
    noteDomicilio, setNoteDomicilio, metodoPagamento, setMetodoPagamento, onConferma: confermaOrdine, loading, justSent,
    inModifica: ordineMod?.numeroOrdine ?? null,
    ripresa: bozzaPiena({ cart, tavolo, clienteNome, clienteTel, clienteIndirizzo, nomeCitofono, note, noteDomicilio, sconto }) ? ripresa : "",
    onCancellaBozza: () => { if (confirm("Cancello l'ordine ripreso?")) svuotaOrdine(); },
    onEsciModifica: () => { if (confirm("Esci senza salvare le modifiche?")) router.push("/ordini"); },
  };

  if (banco && haBanco) {
    return (
      <div className="animate-in cassa-maiuscolo" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <style>{".cassa-maiuscolo, .cassa-maiuscolo * { text-transform: uppercase; }"}</style>
        {isSuperAdmin && (
          <select value={sedeSelezionata} onChange={(e) => setSede(e.target.value)} style={{ ...fieldSt, background: "#fff", width: 260 }}>
            {sedi.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        )}
        <Banco sedeId={sedeSelezionata} scelta={
          <div style={{ display: "flex", gap: 6 }}>
            {(["asporto", "domicilio", "tavolo", "banco"] as const).map((t) => (
              <button key={t} onClick={() => { if (t === "banco") return; setBanco(false); if (t !== tipo) { setTipo(t); setCanale(canalePredefinito(t)); } }} style={{
                flex: 1, padding: "9px 4px", borderRadius: 8, border: "1px solid", fontSize: 11.5, cursor: "pointer", fontFamily: "var(--font-ui)",
                background: t === "banco" ? "var(--text)" : "transparent",
                borderColor: t === "banco" ? "var(--text)" : "var(--border)",
                color: t === "banco" ? "#fff" : "var(--text-3)",
              }}>{t}</button>
            ))}
          </div>
        } />
      </div>
    );
  }

  return (
    <div className="animate-in cassa-maiuscolo" style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
      {/* In cassa si scrive e si legge tutto in maiuscolo (solo qui: l'app ordini resta com'è). */}
      <style>{".cassa-maiuscolo, .cassa-maiuscolo * { text-transform: uppercase; }"}</style>
      <div data-tast-area style={{ flex: 1, minWidth: 0 }}>
        {isSuperAdmin && (
          <select value={sedeSelezionata} onChange={(e) => setSede(e.target.value)} style={{ ...fieldSt, background: "#fff", marginBottom: 12, width: 260 }}>
            {sedi.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        )}

        {haBanco && (
          <div className="cart-mobile-fab" style={{ display: "none", marginBottom: 12 }}>
            <button onClick={() => setBanco(true)} style={{ width: "100%", padding: 12, borderRadius: 10, border: "1px solid var(--accent-border)", background: "var(--accent-bg-2)", color: "var(--accent-ink)", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Banco (tranci)</button>
          </div>
        )}
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 12 }}>
          {catsPresenti.map((c) => (
            <button key={c} onClick={() => { setCatFiltro(c); setCercaPizza(""); }} style={{
              flexShrink: 0, padding: "8px 15px", borderRadius: 20, fontSize: 12.5, cursor: "pointer",
              border: "1px solid", fontFamily: "var(--font-ui)", whiteSpace: "nowrap",
              background: catFiltro === c ? "var(--text)" : "#fff",
              borderColor: catFiltro === c ? "var(--text)" : "var(--border)",
              color: catFiltro === c ? "#fff" : "var(--text-3)",
            }}>{CAT_LABEL[c] ?? c}</button>
          ))}
        </div>

        {isSezionePizze && (
          <div style={{ position: "relative", marginBottom: 12 }}>
            <span style={{ position: "absolute", left: 12, top: 10, color: "var(--text-faint)", fontSize: 13 }}>⌕</span>
            <input
              style={{ ...fieldSt, paddingLeft: 34, background: "#fff" }}
              placeholder="Cerca pizza…"
              value={cercaPizza} onChange={(e) => setCercaPizza(e.target.value)}
            />
          </div>
        )}

        {catFiltro === "tranci" && conTranci && (
          <div style={{ marginBottom: 12 }}><ContatoreTranci sedeId={sedeSelezionata} aggiorna={justSent} /></div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 12 }}>
          {itemsFiltrati.map((item) => {
            const prezzo = parseFloat(item.prezzoEffettivo ?? item.prezzoBase);
            const nInCart = cart.filter((c) => c.menuItemId === item.id).reduce((a, c) => a + c.qty, 0);
            const esaurito = item.disponibileInSede === false || (item.categoria === "combo" && !comboDisponibileIn(item, disponibili));
            return (
              <div key={item.id} onClick={() => handleClick(item)} style={{
                background: "#fff", border: `1px solid ${nInCart > 0 ? "var(--accent)" : "var(--border)"}`,
                borderRadius: 12, padding: 14, cursor: esaurito ? "default" : "pointer", position: "relative",
                userSelect: "none", opacity: esaurito ? 0.55 : 1,
              }}>
                {nInCart > 0 && (
                  <div className="num" style={{ position: "absolute", top: 10, right: 10, background: "var(--text)", color: "#fff", width: 20, height: 20, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 500 }}>{nInCart}</div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span style={{ fontFamily: "var(--font-display)", fontSize: 16, color: "var(--text)" }}>{item.nome}</span>
                  <span className="num" style={{ fontSize: 14, fontWeight: 500, color: "var(--text)", flexShrink: 0 }}>{euro(prezzo)}</span>
                </div>
                {/* Sulle pizze niente descrizione (in cassa le conoscono a memoria): resta nella finestra della pizza. */}
                {item.descrizione && !CAT_PIZZA.includes(item.categoria) && <div style={{ fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.45, marginTop: 6 }}>{item.descrizione}</div>}
                {esaurito &&<div style={{ fontSize: 10.5, color: "var(--danger)", marginTop: 6 }}>{item.categoria === "combo" && item.disponibileInSede !== false ? "Non disponibile: manca un prodotto in sede" : "Esaurito in sede"}</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Carrello desktop */}
      <div className="cart-desktop" style={{
        width: 352, flexShrink: 0, position: "sticky", top: 0,
        background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14,
        display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 52px)",
      }}>
        <CartContents {...cartProps} />
      </div>

      {/* FAB carrello mobile */}
      <div className="cart-mobile-fab" style={{ display: "none", position: "fixed", bottom: 80, left: 16, right: 16, zIndex: 100 }}>
        {cartQty > 0 && (
          <button onClick={() => setShowCart(true)} style={{
            width: "100%", background: "var(--text)", color: "#fff", border: "none",
            padding: "14px 18px", borderRadius: 12, fontSize: 14, fontWeight: 500, cursor: "pointer",
            display: "flex", justifyContent: "space-between", alignItems: "center",
          }}>
            <span>{cartQty} {cartQty === 1 ? "prodotto" : "prodotti"}</span>
            <span className="num" style={{ fontSize: 15 }}>{euro(totale)} →</span>
          </button>
        )}
      </div>

      {pizzaModal && (
        <PizzaModal key={rigaInModifica?.cartId ?? "nuova"} item={pizzaModal} menu={menuItems} tuttiIngredienti={ingredienti} sedeId={sedeSelezionata} maxi={maxi} iniziale={rigaInModifica}
          onConferma={(c) => {
            if (rigaInModifica) { setCart((p) => p.map((x) => x.cartId === c.cartId ? c : x)); toast.success(`${c.nome} modificato`, { duration: 1000 }); }
            else { setCart((p) => [...p, c]); toast.success(`${c.nome} aggiunto`, { duration: 1000 }); }
            setPizzaModal(null); setRigaInModifica(null);
          }}
          onChiudi={() => { setPizzaModal(null); setRigaInModifica(null); }} />
      )}
      {comboModal && (
        <ComboModal item={comboModal} menu={disponibili}
          onConferma={(c) => { setCart((p) => [...p, c]); setComboModal(null); toast.success(`${c.nome} aggiunto`, { duration: 1000 }); }}
          onChiudi={() => setComboModal(null)} />
      )}
      {domandaAperta && DOMANDE[domandaAperta] && createPortal(
        // Nessun «tocca fuori per chiudere»: una risposta accidentale potrebbe confermare l'ordine.
        <div className="cassa-maiuscolo con-tastierino" style={{ position: "fixed", inset: 0, background: "rgba(28,29,24,0.55)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ background: "var(--surface)", borderRadius: 20, width: "100%", maxWidth: 400, padding: "22px 20px 20px", textAlign: "center" }}>
            <div style={{ fontSize: 10, color: "var(--accent-ink)", textTransform: "uppercase", letterSpacing: 1.8, fontWeight: 600, marginBottom: 10 }}>Chiedi al cliente</div>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 22, color: "var(--text)", lineHeight: 1.25 }}>{DOMANDE[domandaAperta].testo}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", margin: "8px 0 20px" }}>{DOMANDE[domandaAperta].sub}</div>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => rispondiDomanda(domandaAperta, false)} style={{ flex: 1, padding: "14px 8px", borderRadius: 10, border: "1px solid var(--border)", background: "#fff", color: "var(--text-2)", fontSize: 14, cursor: "pointer", fontFamily: "var(--font-ui)" }}>No, grazie</button>
              <button onClick={() => rispondiDomanda(domandaAperta, true)} style={{ flex: 1, padding: "14px 8px", borderRadius: 10, border: "1px solid var(--text)", background: "var(--text)", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Sì, aggiungo</button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {showCart && createPortal(
        <div className="cassa-maiuscolo con-tastierino" style={{ position: "fixed", inset: 0, background: "rgba(28,29,24,0.55)", zIndex: 200, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
          onClick={() => setShowCart(false)}>
          <div style={{ background: "var(--surface)", borderRadius: "20px 20px 0 0", maxHeight: "92vh", display: "flex", flexDirection: "column" }}
            onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 0" }}>
              <div style={{ width: 40, height: 4, borderRadius: 2, background: "var(--border)" }} />
            </div>
            <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--border-soft)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "var(--font-display)", fontSize: 18, color: "var(--text)" }}>Carrello ({cart.length})</span>
              <button onClick={() => setShowCart(false)} style={{ background: "#fff", border: "1px solid var(--border)", color: "var(--text-3)", width: 30, height: 30, borderRadius: "50%", fontSize: 13, cursor: "pointer" }}>✕</button>
            </div>
            <CartContents {...cartProps} />
          </div>
        </div>,
        document.body
      )}
      {showOrarioModal && (
        <OrarioConsegnaModal
          tipo={tipo} oraConsegna={oraConsegna} modConsegna={modConsegna}
          onSalva={(ora, modalita) => { setOraConsegna(ora); setModConsegna(modalita); setShowOrarioModal(false); }}
          onRimuovi={() => { setOraConsegna(""); setModConsegna(""); setShowOrarioModal(false); }}
          onChiudi={() => setShowOrarioModal(false)}
        />
      )}
    </div>
  );
}
