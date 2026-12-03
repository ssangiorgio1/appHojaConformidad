import { describe, it, expect } from 'vitest';
import { agruparNotas, armarNotasUnidades } from './taskNotes.service.js';
import { taskNotesQuerySchema } from '../schemas/calendarTask.schema.js';

const row = (id: number, res_id: number, body: string | false, date = '2026-01-01 10:00:00') => ({
  id,
  res_id,
  author_id: [1, 'Ana'] as [number, string],
  date,
  body,
});

describe('agruparNotas', () => {
  it('agrupa por res_id, limpia el HTML y conserva el orden', () => {
    const m = agruparNotas([row(3, 10, '<p>Hola</p>'), row(2, 11, 'B'), row(1, 10, 'A<br/>B')]);
    expect(m.get(10)?.map((n) => n.id)).toEqual([3, 1]);
    expect(m.get(10)?.[0].texto).toBe('Hola');
    expect(m.get(10)?.[1].texto).toBe('A\nB');
    expect(m.get(11)?.length).toBe(1);
  });
  it('descarta vacías y constancias de visita fallida', () => {
    const m = agruparNotas([row(1, 10, false), row(2, 10, '<p> </p>'), row(3, 11, 'Visita fallida — x')]);
    expect(m.size).toBe(0);
  });
});

describe('armarNotasUnidades', () => {
  it('omite subtareas sin notas y no incluye la tarea padre', () => {
    const m = agruparNotas([row(1, 10, 'padre'), row(2, 11, 'u11')]);
    expect(armarNotasUnidades(m, [11, 12])).toEqual({
      '11': [{ id: 2, autor: 'Ana', fecha: '2026-01-01 10:00:00', texto: 'u11' }],
    });
  });
  it('sin subtareas devuelve {}', () => {
    expect(armarNotasUnidades(agruparNotas([row(1, 10, 'padre')]), [])).toEqual({});
  });
});

describe('taskNotesQuerySchema.subtareas', () => {
  const p = (subtareas?: string) => taskNotesQuerySchema.safeParse({ subtareas });
  it('acepta lista válida y ausencia', () => {
    expect(p('1,2, 3')).toMatchObject({ success: true, data: { subtareas: [1, 2, 3] } });
    expect(p(undefined)).toMatchObject({ success: true, data: { subtareas: undefined } });
  });
  it('rechaza mal formada, repetidos y más de 60', () => {
    expect(p('1,a').success).toBe(false);
    expect(p('1,,2').success).toBe(false);
    expect(p('0').success).toBe(false);
    expect(p('-1').success).toBe(false);
    expect(p('1,1').success).toBe(false);
    expect(p(Array.from({ length: 61 }, (_, i) => i + 1).join(',')).success).toBe(false);
    expect(p(Array.from({ length: 60 }, (_, i) => i + 1).join(',')).success).toBe(true);
  });
});
