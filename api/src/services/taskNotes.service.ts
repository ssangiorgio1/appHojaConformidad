import { executeKw } from '../config/odoo.js';
import { cached } from '../config/odooSchemaCache.js';
import { withTimeout } from './odooErrors.js';

export interface TaskNote {
  id: number;
  autor: string | null;
  fecha: string;
  texto: string;
}

export interface TaskNotes {
  tarea: TaskNote[];
  ticket: TaskNote[];
  // Notas internas de cada unidad (subtarea), por id; solo ids con al menos una nota.
  unidades: Record<string, TaskNote[]>;
}

// A diferencia del stripHtml de calendarTask.service.ts (que colapsa todo a
// una sola línea, para descripciones cortas), acá SÍ hay que respetar los
// saltos de línea del texto original de Odoo — el técnico que escribió la
// nota los usa para separar ideas (ver fixesVarios.md) y perderlos deja un
// bloque de texto ilegible.
function stripHtml(html: string | false): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Identifica el subtipo "Nota" del chatter (mail.message.subtype) — junto
// con message_type='comment', es como se distingue una nota interna escrita
// a mano (mesa de ayuda/coordinación) de todo el resto de mail.message:
// notificaciones automáticas (asignación, cambio de etapa, "tarea creada") y
// nuestros propios posteos de "Hoja de conformidad completada" (esos van con
// otro subtipo, 'Conversaciones'/mt_comment).
//
// Antes esto se resolvía vía el external id estable 'mail.mt_note' en
// ir.model.data, pero la cuenta de servicio de Odoo no tiene el grupo
// "Administración/Permisos de acceso" que ese modelo exige para lectura —
// la llamada tiraba error SIEMPRE, getTaskNotes() nunca devolvía notas (el
// front lo traga en un catch y no muestra nada, sin avisar del error). Se
// busca en cambio directo en mail.message.subtype por name='Nota' +
// res_model=false + internal=true, que es el mismo registro (id 2 en esta
// base) y sí es legible por un usuario normal. name='Nota' es la traducción
// es_AR (mismo lang que fuerza executeKw) — 'Actividades' (id 3) es el único
// otro subtipo con res_model=false + internal=true, así que hace falta el
// nombre para no ambigüar entre los dos.
// Cacheado porque este id no cambia en la vida de la instancia.
async function getNoteSubtypeId(): Promise<number | null> {
  return cached('notes:mt_note_subtype_id', 60 * 60 * 1000, async () => {
    const rows = (await withTimeout(
      executeKw(
        'mail.message.subtype',
        'search_read',
        [[['res_model', '=', false], ['internal', '=', true], ['name', '=', 'Nota']]],
        { fields: ['id'], limit: 1 },
      ),
      'getNoteSubtypeId',
    )) as Array<{ id: number }>;
    return rows[0]?.id ?? null;
  });
}

interface MailRow {
  id: number;
  res_id: number;
  author_id: [number, string] | false;
  date: string;
  body: string | false;
}

const MAX_NOTAS_POR_RECURSO = 50;

// Función pura: agrupa por res_id los mensajes (ya ordenados por fecha desc por
// Odoo), limpia el texto y descarta vacíos y constancias de visita fallida.
// Un recurso sin notas no aparece en el resultado.
export function agruparNotas(rows: MailRow[]): Map<number, TaskNote[]> {
  const out = new Map<number, TaskNote[]>();
  for (const r of rows) {
    const texto = stripHtml(r.body);
    // La constancia de visita fallida se publica como nota interna para que no llegue por correo (ver
    // pushReprogramacionToTicket): no es una nota de mesa de ayuda, no se muestra acá.
    if (!texto || texto.startsWith('Visita fallida —')) continue;
    const lista = out.get(r.res_id) ?? [];
    if (lista.length >= MAX_NOTAS_POR_RECURSO) continue;
    lista.push({ id: r.id, autor: Array.isArray(r.author_id) ? r.author_id[1] : null, fecha: r.date, texto });
    out.set(r.res_id, lista);
  }
  return out;
}

// UNA sola búsqueda de mail.message para todos los res_id pedidos del mismo modelo.
async function notesFor(
  model: 'project.task' | 'helpdesk.ticket',
  resIds: number[],
  subtypeId: number,
): Promise<Map<number, TaskNote[]>> {
  const ids = [...new Set(resIds)];
  if (!ids.length) return new Map();
  const rows = (await withTimeout(
    executeKw(
      'mail.message',
      'search_read',
      [
        [
          ['model', '=', model],
          ['res_id', ids.length === 1 ? '=' : 'in', ids.length === 1 ? ids[0] : ids],
          ['message_type', '=', 'comment'],
          ['subtype_id', '=', subtypeId],
        ],
      ],
      { fields: ['id', 'res_id', 'author_id', 'date', 'body'], order: 'date desc', limit: MAX_NOTAS_POR_RECURSO * ids.length },
    ),
    `taskNotes:${model}`,
  )) as MailRow[];
  return agruparNotas(rows);
}

// Arma la respuesta a partir de lo agrupado: `unidades` solo trae subtareas con notas.
export function armarNotasUnidades(porTarea: Map<number, TaskNote[]>, subtareas: number[]): Record<string, TaskNote[]> {
  const unidades: Record<string, TaskNote[]> = {};
  for (const id of subtareas) {
    const notas = porTarea.get(id);
    if (notas?.length) unidades[String(id)] = notas;
  }
  return unidades;
}

// Dos fuentes distintas del mismo mecanismo: mesa de ayuda anota sobre el
// TICKET (helpdesk.ticket), coordinación anota sobre la TAREA (project.task)
// — ver fixesVarios.md punto 5. `ticketOdooId` es opcional porque no toda
// tarea de FSM nace de un ticket.
export async function getTaskNotes(
  tareaOdooId: number,
  ticketOdooId: number | null,
  subtareas: number[] = [],
): Promise<TaskNotes> {
  const subtypeId = await getNoteSubtypeId();
  if (!subtypeId) return { tarea: [], ticket: [], unidades: {} };

  // La tarea padre y las subtareas salen de la misma búsqueda (res_id in [...]).
  const [porTarea, porTicket] = await Promise.all([
    notesFor('project.task', [tareaOdooId, ...subtareas], subtypeId),
    ticketOdooId ? notesFor('helpdesk.ticket', [ticketOdooId], subtypeId) : Promise.resolve(new Map<number, TaskNote[]>()),
  ]);
  return {
    tarea: porTarea.get(tareaOdooId) ?? [],
    ticket: ticketOdooId ? (porTicket.get(ticketOdooId) ?? []) : [],
    unidades: armarNotasUnidades(porTarea, subtareas),
  };
}
