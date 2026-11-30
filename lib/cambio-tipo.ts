// Cambio asporto ↔ domicilio su un ordine già confermato: la frase che resta nello storico dell'ordine.
const PREFISSO = "Cambio tipo: ";
export const notaCambioTipo = (da: string, a: string) =>
  `${PREFISSO}da ${da} ${a === "asporto" ? "ad asporto" : `a ${a}`}`;
export const testoCambioTipo = (nota?: string | null) =>
  nota?.startsWith(PREFISSO) ? nota.slice(PREFISSO.length) : null;
