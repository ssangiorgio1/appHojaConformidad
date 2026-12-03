import { z } from 'zod';

export const listCalendarTasksQuerySchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  // Lista de ids separados por coma (ej. "39,64,83") — un solo query param
  // en vez de technicianId repetido, para no depender de cómo Express
  // parsea arrays en la query string.
  technicianIds: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0)
        : undefined,
    ),
});

export type ListCalendarTasksQuery = z.infer<typeof listCalendarTasksQuerySchema>;

export const moveCalendarTaskSchema = z
  .object({
    start: z.string().min(1),
    end: z.string().min(1),
  })
  .refine((d) => d.end > d.start, { message: 'end debe ser posterior a start', path: ['end'] });

export type MoveCalendarTaskInput = z.infer<typeof moveCalendarTaskSchema>;

export const taskIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const taskNotesQuerySchema = z.object({
  // El id del ticket de Odoo ya lo tiene el cliente (viene en la misma
  // CalendarTask que pide las notas) — evita que el server tenga que leer
  // de nuevo la tarea a Odoo solo para resolver helpdesk_ticket_id.
  ticketId: z.coerce.number().int().positive().optional(),
  // Ids de las subtareas (unidades) separados por coma, ej. "12,13". Máximo 60,
  // enteros positivos, sin repetidos; si viene mal formada, 400.
  subtareas: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === '') return undefined;
      const partes = v.split(',').map((s) => s.trim());
      if (partes.some((s) => !/^[1-9]\d{0,14}$/.test(s))) {
        ctx.addIssue({ code: 'custom', message: 'subtareas debe ser una lista de enteros positivos separados por coma' });
        return z.NEVER;
      }
      const ids = partes.map(Number);
      if (ids.length > 60) {
        ctx.addIssue({ code: 'custom', message: 'subtareas admite como máximo 60 ids' });
        return z.NEVER;
      }
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: 'custom', message: 'subtareas no admite ids repetidos' });
        return z.NEVER;
      }
      return ids;
    }),
});

export type TaskNotesQuery = z.infer<typeof taskNotesQuerySchema>;
