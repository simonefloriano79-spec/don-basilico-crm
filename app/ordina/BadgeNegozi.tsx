"use client";

import { URL_APP_STORE, URL_PLAY_STORE } from "@/lib/app-nativa";
import { segnala } from "@/lib/eventi-app";

// Badge ufficiali degli store: sono i file di Apple e Google, vanno usati così come sono (niente ritocchi).
// Il PNG di Google ha un margine vuoto sopra e sotto (il disegno occupa 188 righe su 250): si ingrandisce
// l'immagine e si recupera il margine, così i due badge risultano alti uguali.
const ALTEZZA = 48;
const ALTA_GOOGLE = Math.round((ALTEZZA * 250) / 188);

const link: React.CSSProperties = { display: "inline-flex", alignItems: "center", height: ALTEZZA, borderRadius: 8 };

// Su iPhone solo App Store, su Android solo Google Play, dal computer tutti e due (Apple per primo).
export default function BadgeNegozi({ telefono }: { telefono: "android" | "ios" | "computer" }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
      {telefono !== "android" && (
        <a href={URL_APP_STORE} onClick={() => segnala("tocco_appstore")} style={link}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/badge-app-store.svg" alt="Scarica su App Store" width={Math.round((ALTEZZA * 119.66) / 40)} height={ALTEZZA} style={{ display: "block" }} />
        </a>
      )}
      {telefono !== "ios" && (
        <a href={URL_PLAY_STORE} onClick={() => segnala("tocco_play")} style={link}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/badge-google-play.png" alt="Disponibile su Google Play" width={Math.round((ALTA_GOOGLE * 646) / 250)} height={ALTA_GOOGLE} style={{ display: "block" }} />
        </a>
      )}
    </div>
  );
}
