// Cosa deve far suonare la cassa per gli ordini dell'app e dell'assistente: un ordine nuovo, una MODIFICA del cliente
// e un ANNULLAMENTO del cliente. Ogni avviso ha la sua «chiave»: aver visto l'ordine non zittisce la modifica o
// l'annullamento arrivati dopo. File senza dipendenze: lo usano il pannello e la barra laterale.

export interface OrdineAvviso {
  id: string;
  numeroOrdine: number;
}
export interface OrdineModificato extends OrdineAvviso {
  modifiche: number;
}

export interface RispostaDaAccettare {
  ids?: string[];                  // ordini in attesa di accettazione (nuovi o modificati)
  modificati?: OrdineModificato[]; // tra quelli in attesa, i modificati dal cliente
  annullati?: OrdineAvviso[];      // annullati dal cliente nelle ultime ore
}

export const chiaveModifica = (id: string, modifiche: number) => `${id}:m${modifiche}`;
export const chiaveAnnullo = (id: string) => `${id}:annullato`;

/** Le chiavi degli ordini in attesa: quella di un ordine modificato cambia a ogni modifica. */
export function chiaviInAttesa(d: RispostaDaAccettare): string[] {
  const modifiche = new Map((d.modificati ?? []).map((m) => [m.id, m.modifiche]));
  return (d.ids ?? []).map((id) => {
    const n = modifiche.get(id);
    return n ? chiaveModifica(id, n) : id;
  });
}
