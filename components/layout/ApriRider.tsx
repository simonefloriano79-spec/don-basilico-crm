"use client";

// Scorciatoia al pannello Rider live (mappa dei rider e consegne). È un'app separata, apposta:
// il tracciamento GPS non deve appesantire il CRM. Si apre in un'altra scheda, con le stesse credenziali.
const RIDER_LIVE_URL = "https://don-basilico-tracking.vercel.app/admin";

export function ApriRider({ dispositivo = "telefono" }: { dispositivo?: "telefono" | "computer" }) {
  const pc = dispositivo === "computer";
  return (
    <a
      href={RIDER_LIVE_URL}
      target="_blank"
      rel="noreferrer"
      style={{
        display: "flex", alignItems: "center", gap: pc ? 10 : 12, padding: pc ? "8px 10px" : "10px 14px",
        marginBottom: pc ? 8 : 10, borderRadius: pc ? 10 : 12, border: "1px solid var(--border)", background: "#fff",
        color: "var(--text)", textDecoration: "none", fontFamily: "var(--font-ui)", fontSize: pc ? 12.5 : 14, fontWeight: 600,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/crm-icons/rider-live.png" alt="" width={pc ? 30 : 36} height={pc ? 30 : 36} style={{ flexShrink: 0 }} />
      <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <span>Apri Rider</span>
        <span style={{ fontSize: pc ? 10.5 : 11.5, fontWeight: 400, color: "var(--text-3)" }}>Mappa e consegne in diretta</span>
      </span>
    </a>
  );
}
