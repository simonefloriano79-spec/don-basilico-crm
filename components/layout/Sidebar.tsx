"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Session } from "next-auth";
import styles from "./Sidebar.module.css";
import { ORDINA_BETA } from "@/lib/beta";
import { puoModificareZona } from "@/lib/zone-permessi";
import { AutoStampa } from "./AutoStampa";
import { suonaNuovoOrdine, vibraNuovoOrdine } from "@/lib/suono-ordine";
import { chiaveAnnullo, chiaveModifica, type RispostaDaAccettare } from "@/lib/avvisi-ordini";
import toast from "react-hot-toast";
import { PulsanteInstallaCrm, useInstallaCrm } from "./InstallaCrm";
import { ApriRider } from "./ApriRider";

// `pannello`: versione ridotta per il pannello ordini online (solo la voce Online); il suono lo gestisce il pannello.
interface Props { session: Session; pannello?: boolean; }

export function Sidebar({ session, pannello = false }: Props) {
  const pathname = usePathname();
  const user = session.user as any;
  const isSuperAdmin = user.ruolo === "super_admin";
  // Il gestore di una sede con zona autonoma (Chieti Scalo) non vede «Sedi»: gli diamo la scorciatoia alla zona della sua sede.
  const zonaPropria = !isSuperAdmin && !!user.sedeId && puoModificareZona(user, user.sedeId);

  // Ordini online in attesa di accettazione: contatore sulla voce "Online" + suono se ne arriva uno nuovo, se il
  // cliente ne modifica uno o se lo annulla (in questi due casi resta anche un avviso a schermo finché non lo si chiude).
  const [daAccettare, setDaAccettare] = useState(0);
  const [sospese, setSospese] = useState(0);
  const installaCrm = useInstallaCrm();
  const precedente = useRef<number | null>(null);
  const avvisati = useRef<Set<string>>(new Set());
  useEffect(() => {
    let attivo = true;
    const carica = () =>
      fetch("/api/ordini/da-accettare").then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!attivo || !d) return;
        const { modificati = [], annullati = [] } = d as RispostaDaAccettare;
        const cambi = [
          ...modificati.map((m) => ({ chiave: chiaveModifica(m.id, m.modifiche), testo: `Ordine #${m.numeroOrdine} MODIFICATO dal cliente: riaccettalo` })),
          ...annullati.map((a) => ({ chiave: chiaveAnnullo(a.id), testo: `Ordine #${a.numeroOrdine} ANNULLATO dal cliente` })),
        ];
        // Al primo controllo non si avvisa di quello che c'era già.
        const nuovi = precedente.current === null ? [] : cambi.filter((c) => !avvisati.current.has(c.chiave));
        cambi.forEach((c) => avvisati.current.add(c.chiave));
        if (!pannello) {
          nuovi.forEach((c) => toast((t) => (
            <span style={{ display: "flex", alignItems: "center", gap: 12, fontWeight: 700 }}>
              {c.testo}
              <button onClick={() => toast.dismiss(t.id)} style={{ border: "none", background: "#1c1c1a", color: "#fff", borderRadius: 8, padding: "6px 12px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>Ho visto</button>
            </span>
          ), { id: c.chiave, duration: Infinity, icon: "⚠️" }));
          if (nuovi.length || (precedente.current !== null && d.n > precedente.current)) { suonaNuovoOrdine(); vibraNuovoOrdine(); }
        }
        precedente.current = d.n;
        setDaAccettare(d.n);
        setSospese(Array.isArray(d.sospese) ? d.sospese.length : 0);
      }).catch(() => {});
    carica();
    const iv = setInterval(carica, 15000);
    return () => { attivo = false; clearInterval(iv); };
  }, []);

  const sezioniPannello = [
    {
      label: "Operatività",
      items: [
        { href: "/pannello", glyph: "☁", label: "Online" },
        // Dal pannello si deve poter tornare al resto del CRM.
        { href: "/dashboard", glyph: "←", label: "Torna al CRM" },
      ],
    },
  ];
  const sections = pannello ? sezioniPannello : [
    {
      label: "Operatività",
      items: [
        { href: "/dashboard",     glyph: "◇", label: "Panoramica"   },
        { href: "/online",        glyph: "☁", label: "Online"       },
        // Stessa lista ordini online, ma con il popup di attivazione, il suono forte e l'avviso lampeggiante (per il banco).
        { href: "/pannello",      glyph: "♪", label: "Pannello ordini", extra: true },
        { href: "/ordini",        glyph: "≡", label: "Ordini"       },
        { href: "/nuovo-ordine",  glyph: "+", label: "Nuovo ordine" },
        { href: "/kds",           glyph: "◉", label: "Cucina"       },
        { href: "/schermo-cassa", glyph: "☏", label: "Ordini vocali" },
      ],
    },
    {
      label: "Direzione",
      items: [
        { href: "/clienti",     glyph: "◍", label: "Clienti" },
        { href: "/statistiche", glyph: "▤", label: "Report"  },
        { href: "/conti",       glyph: "€", label: "Conti"   },
        { href: "/statistiche-app", glyph: "◐", label: "App ordini" },
      ],
    },
    {
      label: "Configurazione",
      items: [
        { href: "/menu",        glyph: "◆", label: "Menù"        },
        { href: "/ingredienti", glyph: "◈", label: "Ingredienti" },
        ...(zonaPropria ? [{ href: `/sedi/${user.sedeId}/zona`, glyph: "⊙", label: "Zona di consegna" }] : []),
        ...(isSuperAdmin ? [
          { href: "/sedi",   glyph: "⊙", label: "Sedi"   },
          { href: "/codici-sconto", glyph: "%", label: "Codici sconto" },
          { href: "/utenti", glyph: "◎", label: "Utenti" },
        ] : []),
      ],
    },
  ];

  const initials = (user.name ?? "??")
    .split(" ")
    .map((n: string) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <nav className={styles.sidebar}>
      <div className={styles.logo}>
        <img src="/brand/don-basilico-logo.svg" alt="Don Basilico" className={styles.logoImg} />
        <div className={styles.logoSub}>Sistema ordini</div>
      </div>

      <div className={styles.nav}>
        {!pannello && <ApriRider dispositivo="computer" />}
        {sections.map((section) => (
          <div key={section.label}>
            <div className={styles.sectionLabel}>{section.label}</div>
            {section.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`${styles.navItem} ${pathname === item.href ? styles.active : ""}`}
              >
                <span className={styles.icon}>{item.glyph}</span>
                {item.label}
                {(item.href === "/online" || (item.href === "/pannello" && !(item as any).extra)) && ORDINA_BETA && sospese === 0 && daAccettare === 0 && (
                  <span style={{ marginLeft: "auto", background: "var(--accent-bg-2)", border: "1px solid var(--accent-border)", color: "var(--text-2)", borderRadius: 20, fontSize: 10, fontWeight: 700, letterSpacing: 0.8, padding: "1px 7px" }}>
                    BETA
                  </span>
                )}
                {(item.href === "/online" || (item.href === "/pannello" && !(item as any).extra)) && sospese > 0 && (
                  <span title="Ordini online sospesi" style={{ marginLeft: "auto", background: "#fff", color: "var(--danger)", border: "1px solid var(--danger-border)", borderRadius: 20, fontSize: 10.5, fontWeight: 700, padding: "1px 7px" }}>
                    STOP
                  </span>
                )}
                {(item.href === "/online" || (item.href === "/pannello" && !(item as any).extra)) && daAccettare > 0 && (
                  <span style={{ marginLeft: "auto", background: "var(--danger)", color: "#fff", borderRadius: 20, fontSize: 11, fontWeight: 600, padding: "1px 8px" }}>
                    {daAccettare}
                  </span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </div>

      <AutoStampa sedeId={user.sedeId} isSuperAdmin={isSuperAdmin} />

      <div className={styles.footer}>
        {/* Installa il CRM sul computer (sparisce se è già aperto dall'icona). */}
        <PulsanteInstallaCrm stato={installaCrm} dispositivo="computer" />
        <Link href={pannello ? "/pannello" : "/profilo"} className={styles.userPill}>
          <div className={styles.avatar}>{initials}</div>
          <div>
            <div className={styles.userName}>{user.name}</div>
            <div className={styles.userRole}>
              {isSuperAdmin ? "super admin" : user.sedeNome ?? "operatore"}
            </div>
          </div>
        </Link>
      </div>
    </nav>
  );
}
