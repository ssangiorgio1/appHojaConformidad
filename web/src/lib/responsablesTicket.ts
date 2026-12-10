// Responsables de ticket (helpdesk.ticket.user_id en Odoo) por los que se filtran los listados del panel: coordinación, separada en sus dos
// personas, y mesa de ayuda. Las claves son las de api/src/config/responsablesTicket.ts (ahí están los ids de Odoo): si cambia una, cambiarla en
// los dos lados.
export const RESPONSABLES_TICKET_OPCIONES = [
  { value: 'analia', label: 'Analía Arenas (Coordinación)' },
  { value: 'cinthya', label: 'Cinthya Ponce (Coordinación)' },
  { value: 'mesa_ayuda', label: 'Mesa de Ayuda' },
];
