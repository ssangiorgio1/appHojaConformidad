// Responsables de ticket (helpdesk.ticket.user_id en Odoo) por los que el panel filtra el listado de conformidades: coordinación (separada en
// sus dos personas) y mesa de ayuda. Los ids son los de res.users en Odoo (verificados 2026-12-04). Si alguien cambia de usuario en Odoo,
// se actualiza acá y en RESPONSABLES_TICKET_OPCIONES del panel (web/src/app/(dashboard)/conformidades/page.tsx).
export const RESPONSABLES_TICKET = {
  analia: { nombre: 'Analía Arenas', odooUserId: 291 },
  cinthya: { nombre: 'Cinthya Ponce', odooUserId: 21 },
  mesa_ayuda: { nombre: 'Mesa de Ayuda', odooUserId: 14 },
} as const;

export type ClaveResponsableTicket = keyof typeof RESPONSABLES_TICKET;

export const CLAVES_RESPONSABLE_TICKET = Object.keys(RESPONSABLES_TICKET) as ClaveResponsableTicket[];

// "analia,mesa_ayuda" -> ids de res.users en Odoo. Una clave desconocida se ignora (no coincide con nadie); sin ninguna válida, devuelve [].
export function odooUserIdsDeResponsables(claves: string | undefined): number[] {
  if (!claves) return [];
  const ids = new Set<number>();
  for (const c of claves.split(',')) {
    const r = RESPONSABLES_TICKET[c.trim() as ClaveResponsableTicket];
    if (r) ids.add(r.odooUserId);
  }
  return [...ids];
}
