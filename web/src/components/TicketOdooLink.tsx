import type { TicketOdoo } from '@/lib/types';

// Dirección base de Odoo; null si no está configurada (así no se arman links "undefined/odoo/...").
const baseOdoo = (): string | null => process.env.NEXT_PUBLIC_ODOO_BASE_URL?.replace(/\/+$/, '') || null;

// Link directo al ticket en Odoo (mismo armado que el detalle de la hoja). Sin odooId (hojas viejas) se prueba con el número.
export function ticketOdooUrl(ticket: TicketOdoo | null | undefined): string | null {
  const base = baseOdoo();
  if (!ticket?.numero || !base) return null;
  return `${base}/odoo/all-tickets/${ticket.odooId ?? ticket.numero}`;
}

// "#41640 ↗" que abre el ticket en otra pestaña. Corta la propagación del click para que, dentro de una fila de la
// tabla, no despliegue ni seleccione la fila.
export function TicketOdooLink({ ticket, className = '' }: { ticket: TicketOdoo | null | undefined; className?: string }) {
  const url = ticketOdooUrl(ticket);
  if (!url) return <span className={`text-muted ${className}`}>—</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title="Abrir el ticket en Odoo"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-0.5 font-bold text-primary hover:underline ${className}`}
    >
      #{ticket?.numero}
      <span aria-hidden className="text-[0.85em]">↗</span>
    </a>
  );
}

// ---- Links a partir de un id suelto (actas de retiro/entrega, donde el ticket y la tarea llegan como número) ----

// Ticket de ayuda (helpdesk.ticket) por su id de Odoo: mismo armado que ticketOdooUrl().
export function ticketOdooUrlPorId(id: number | null | undefined): string | null {
  const base = baseOdoo();
  return id && base ? `${base}/odoo/all-tickets/${id}` : null;
}

// Tarea o subtarea de Field Service (project.task) por su id de Odoo: mismo armado que odooTaskUrl() de la API
// (calendarTask.service.ts), que es el que ya usan la agenda y las incidencias del panel.
export function tareaOdooUrlPorId(id: number | null | undefined): string | null {
  const base = baseOdoo();
  return id && base ? `${base}/web#model=project.task&id=${id}&view_type=form` : null;
}

function EnlaceOdoo({ url, texto, titulo, className }: { url: string | null; texto: string; titulo: string; className: string }) {
  // Sin la dirección de Odoo configurada (o sin id) no hay a dónde ir: se muestra el texto plano, como antes.
  if (!url) return <span className={className}>{texto}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={titulo}
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-0.5 font-bold text-primary hover:underline ${className}`}
    >
      {texto}
      <span aria-hidden className="text-[0.85em]">↗</span>
    </a>
  );
}

// "#41914 ↗": abre el ticket en Odoo en otra pestaña (sin desplegar ni seleccionar la fila donde esté).
export function TicketIdLink({ id, className = '' }: { id: number | null | undefined; className?: string }) {
  return <EnlaceOdoo url={ticketOdooUrlPorId(id)} texto={`#${id}`} titulo="Abrir el ticket en Odoo" className={className} />;
}

// "#25564 ↗" (o "unidad #25565 ↗" con `prefijo`): abre la tarea o subtarea en Odoo en otra pestaña.
export function TareaIdLink({ id, prefijo = '', className = '' }: { id: number | null | undefined; prefijo?: string; className?: string }) {
  return <EnlaceOdoo url={tareaOdooUrlPorId(id)} texto={`${prefijo}#${id}`} titulo="Abrir la tarea en Odoo" className={className} />;
}
