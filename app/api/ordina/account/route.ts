import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clienteIdDaRichiesta, CUSTOMER_SESSION_COOKIE } from "@/lib/customer-auth/session";

// DELETE /api/ordina/account — il cliente elimina il proprio account dall'app (richiesto da Apple e Google).
// Si cancellano anagrafica, tessera, consensi e iscrizioni alle notifiche. Gli ordini restano per gli obblighi
// fiscali, ma senza più nome, telefono, indirizzo e note: non sono più collegabili alla persona.
export async function DELETE(req: NextRequest) {
  const clienteId = clienteIdDaRichiesta(req);
  if (!clienteId) return NextResponse.json({ error: "Sessione scaduta, accedi di nuovo" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (body.conferma !== true) return NextResponse.json({ error: "Conferma richiesta" }, { status: 400 });

  const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } });
  if (!cliente) {
    // Già eliminato: chiudiamo comunque la sessione.
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(CUSTOMER_SESSION_COOKIE);
    return res;
  }

  // Con un ordine ancora in corso la pizzeria ha bisogno del recapito per consegnarlo.
  const inCorso = await prisma.ordine.count({
    where: { clienteId, stato: { in: ["nuovo", "confermato", "in_preparazione", "pronto"] } },
  });
  if (inCorso > 0) {
    return NextResponse.json(
      { error: "Hai un ordine ancora in corso: potrai eliminare l'account quando sarà consegnato." },
      { status: 409 },
    );
  }

  try {
    await prisma.$transaction([
      prisma.ordine.updateMany({
        where: { clienteId },
        data: {
          clienteId: null,
          clienteNome: "Cliente eliminato",
          clienteTelefono: null,
          clienteIndirizzo: null,
          nomeCitofono: null,
          note: null,
          noteDomicilio: null,
        },
      }),
      prisma.pushIscrizione.deleteMany({ where: { clienteId } }),
      prisma.pushTokenNativo.deleteMany({ where: { clienteId } }),
      prisma.cliente.delete({ where: { id: clienteId } }),
    ]);
  } catch (error: any) {
    console.error("Errore eliminazione account cliente", error);
    return NextResponse.json({ error: "Non siamo riusciti a eliminare l'account, riprova tra poco." }, { status: 500 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.delete(CUSTOMER_SESSION_COOKIE);
  return res;
}
