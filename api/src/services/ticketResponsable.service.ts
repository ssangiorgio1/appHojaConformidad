import { executeKw } from '../config/odoo.js';
import { ConformidadModel } from '../models/Conformidad.js';
import { RetiroEquipoModel } from '../models/RetiroEquipo.js';
import { HttpError } from '../middleware/error.middleware.js';
import { withTimeout } from './odooErrors.js';

// Filtro del listado "tickets asignados a X": de todos los tickets de Odoo que tienen hoja, cuáles tienen hoy como responsable
// (helpdesk.ticket.user_id) a alguno de esos usuarios. El responsable cambia en Odoo (mesa de ayuda lo pasa a coordinación), por eso se
// consulta a Odoo y no se guarda en la hoja. Resultado en memoria por poco tiempo: el listado se vuelve a pedir en cada cambio de filtro
// y de página, y no hay que cargar a Odoo con eso.
const TTL_MS = 2 * 60_000;
const LOTE = 1000;

const cache = new Map<string, { at: number; ids: number[] }>();

export function limpiarCacheTicketResponsable() {
  cache.clear();
}

export type OrigenTickets = 'conformidades' | 'retiros';

async function ticketsConDocumento(origen: OrigenTickets): Promise<number[]> {
  const ids =
    origen === 'retiros'
      ? await RetiroEquipoModel.distinct('ticketOdooId', { ticketOdooId: { $ne: null } })
      : await ConformidadModel.distinct('ticketOdoo.odooId', { deletedAt: null, 'ticketOdoo.odooId': { $ne: null } });
  return (ids as unknown[]).filter((x): x is number => typeof x === 'number');
}

// Ids (helpdesk.ticket) de los tickets con hoja (o con acta de retiro, según `origen`) cuyo responsable en Odoo es alguno de `odooUserIds`.
export async function ticketIdsDeResponsables(odooUserIds: number[], origen: OrigenTickets = 'conformidades'): Promise<number[]> {
  if (odooUserIds.length === 0) return [];
  const clave = `${origen}:${[...odooUserIds].sort((a, b) => a - b).join(',')}`;
  const hit = cache.get(clave);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ids;

  const conHoja = await ticketsConDocumento(origen);
  const out: number[] = [];
  try {
    for (let i = 0; i < conHoja.length; i += LOTE) {
      const rows = (await withTimeout(
        executeKw('helpdesk.ticket', 'search_read', [[['id', 'in', conHoja.slice(i, i + LOTE)], ['user_id', 'in', odooUserIds]]], { fields: ['id'] }),
        'ticketResponsable',
      )) as Array<{ id: number }>;
      for (const r of rows) out.push(r.id);
    }
  } catch (err) {
    // Sin Odoo no se puede saber a quién está asignado cada ticket: se avisa en vez de mostrar un listado sin filtrar como si fuera el filtrado.
    console.error('TICKET_RESPONSABLE_FAILED', err);
    throw new HttpError(502, 'No se pudo consultar a Odoo para filtrar por responsable del ticket. Probá de nuevo en un momento.');
  }
  cache.set(clave, { at: Date.now(), ids: out });
  return out;
}
