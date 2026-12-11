import { describe, expect, it } from 'vitest';
import {
  colapsar,
  diferencias,
  esHoraSilenciosa,
  fechaYHoraAr,
  hoyAr,
  itemsDeTareas,
  redactarAvisos,
  redactarResumen,
  type Aviso,
  type ItemAgenda,
} from './agendaAvisos.logic.js';

const HOY = '2026-12-11';
const MANANA = '2026-12-12';
const VENTANA = [HOY, MANANA];
const it_ = (id: number, fecha: string, hora = '09:00', extra: Partial<ItemAgenda> = {}): ItemAgenda => ({
  id,
  fecha,
  hora,
  titulo: `Tarea ${id}`,
  cliente: 'Cliente SA',
  unidades: 1,
  cancelada: false,
  ...extra,
});

describe('fechas en hora de Argentina', () => {
  it('pasa de UTC a Argentina (-3) y respeta el cambio de día', () => {
    expect(fechaYHoraAr('2026-12-11 12:30:00')).toEqual({ fecha: '2026-12-11', hora: '09:30' });
    expect(fechaYHoraAr('2026-12-12 01:30:00')).toEqual({ fecha: '2026-12-11', hora: '22:30' });
  });
  it('hoyAr y el horario silencioso (22:00 a 07:00)', () => {
    expect(hoyAr(new Date('2026-12-12T01:30:00Z'))).toBe('2026-12-11');
    expect(esHoraSilenciosa(new Date('2026-12-12T01:30:00Z'))).toBe(true); // 22:30 AR
    expect(esHoraSilenciosa(new Date('2026-12-11T09:59:00Z'))).toBe(true); // 06:59 AR
    expect(esHoraSilenciosa(new Date('2026-12-11T10:00:00Z'))).toBe(false); // 07:00 AR
    expect(esHoraSilenciosa(new Date('2026-12-11T20:00:00Z'))).toBe(false); // 17:00 AR
  });
  it('itemsDeTareas toma cantidad de unidades (mínimo 1) y detecta canceladas', () => {
    const r = itemsDeTareas([
      { id: 1, title: 'A', start: '2026-12-11 12:00:00', partnerName: 'X', subtaskCount: 0, stage: 'Coordinado' },
      { id: 2, title: 'B', start: '2026-12-11 12:00:00', partnerName: null, subtaskCount: 4, stage: 'Cancelada' },
    ]);
    expect(r[0].unidades).toBe(1);
    expect(r[1]).toMatchObject({ unidades: 4, cancelada: true, cliente: '' });
  });
});

describe('diferencias: qué se avisa', () => {
  it('1. tarea nueva para hoy o mañana', () => {
    const r = diferencias([], [it_(1, HOY), it_(2, MANANA)], VENTANA);
    expect(r.map((a) => [a.id, a.tipo])).toEqual([[1, 'nueva'], [2, 'nueva']]);
  });
  it('2. tarea nueva para pasado mañana: no se avisa', () => {
    expect(diferencias([], [it_(1, '2026-12-13')], VENTANA)).toEqual([]);
  });
  it('2b. una tarea que ya se veía lejos y entra a la ventana avisa como movida, no como nueva', () => {
    const r = diferencias([it_(1, '2026-12-14')], [it_(1, MANANA)], VENTANA);
    expect(r).toEqual([expect.objectContaining({ tipo: 'movida', id: 1, antes: '2026-12-14' })]);
  });
  it('3. se mueve de mañana a hoy', () => {
    const r = diferencias([it_(1, MANANA)], [it_(1, HOY)], VENTANA);
    expect(r).toEqual([expect.objectContaining({ tipo: 'movida', antes: MANANA })]);
  });
  it('4. cambia la hora dentro del mismo día', () => {
    const r = diferencias([it_(1, HOY, '09:00')], [it_(1, HOY, '11:30')], VENTANA);
    expect(r).toEqual([expect.objectContaining({ tipo: 'hora', antes: '09:00' })]);
  });
  it('5. se cancela en Odoo', () => {
    const r = diferencias([it_(1, HOY)], [it_(1, HOY, '09:00', { cancelada: true })], VENTANA);
    expect(r.map((a) => a.tipo)).toEqual(['cancelada']);
  });
  it('5b. una tarea que ya estaba cancelada no se vuelve a avisar', () => {
    const c = it_(1, HOY, '09:00', { cancelada: true });
    expect(diferencias([c], [c], VENTANA)).toEqual([]);
  });
  it('6. desaparece de hoy/mañana: "ya no figura" (reasignada, archivada o movida lejos)', () => {
    expect(diferencias([it_(1, HOY)], [], VENTANA)).toEqual([expect.objectContaining({ tipo: 'retirada', haciaFecha: undefined })]);
    expect(diferencias([it_(1, HOY)], [it_(1, '2026-12-15')], VENTANA)).toEqual([expect.objectContaining({ tipo: 'retirada', haciaFecha: '2026-12-15' })]);
  });
  it('7. se agregan unidades a una tarea que ya tenía', () => {
    const r = diferencias([it_(1, HOY, '09:00', { unidades: 3 })], [it_(1, HOY, '09:00', { unidades: 5 })], VENTANA);
    expect(r).toEqual([expect.objectContaining({ tipo: 'unidades', antes: '3' })]);
  });
  it('8. sin cambios: no avisa; y bajar unidades tampoco', () => {
    expect(diferencias([it_(1, HOY), it_(2, MANANA)], [it_(1, HOY), it_(2, MANANA)], VENTANA)).toEqual([]);
    expect(diferencias([it_(1, HOY, '09:00', { unidades: 4 })], [it_(1, HOY, '09:00', { unidades: 3 })], VENTANA)).toEqual([]);
  });
  it('cambios fuera de la ventana no se avisan', () => {
    expect(diferencias([it_(1, '2026-12-14')], [it_(1, '2026-12-16')], VENTANA)).toEqual([]);
  });
});

describe('colapsar: varios cambios en un solo mensaje', () => {
  const nueva = (id: number): Aviso => ({ tipo: 'nueva', id, item: it_(id, HOY) });
  it('suma los avisos de pasadas distintas', () => {
    expect(colapsar([nueva(1)], [nueva(2)]).map((a) => a.id)).toEqual([1, 2]);
  });
  it('una nueva que cambia de hora antes de avisarse sigue siendo "nueva" con la hora final', () => {
    const r = colapsar([nueva(1)], [{ tipo: 'hora', id: 1, item: it_(1, HOY, '15:00'), antes: '09:00' }]);
    expect(r).toEqual([expect.objectContaining({ tipo: 'nueva', item: expect.objectContaining({ hora: '15:00' }) })]);
  });
  it('una nueva que se retira antes de avisarse se anula', () => {
    expect(colapsar([nueva(1)], [{ tipo: 'retirada', id: 1, item: it_(1, HOY) }])).toEqual([]);
  });
});

describe('mensajes', () => {
  const url = 'https://pwa.example';
  it('una sola nueva usa el encabezado corto y lleva el link', () => {
    const t = redactarAvisos([{ tipo: 'nueva', id: 1, item: it_(1, HOY, '09:00') }], HOY, url);
    expect(t).toContain('Tenés una tarea nueva:');
    expect(t).toContain('Cliente SA — Tarea 1 · hoy 09:00');
    expect(t).toContain(url);
  });
  it('varias: agrupa y corta en 5 con "y N más"', () => {
    const avisos: Aviso[] = Array.from({ length: 7 }, (_, i) => ({ tipo: 'nueva', id: i + 1, item: it_(i + 1, MANANA) }));
    const t = redactarAvisos(avisos, HOY, url);
    expect(t).toContain('Novedades en tu agenda:');
    expect(t.match(/🆕/g)).toHaveLength(5);
    expect(t).toContain('… y 2 más');
  });
  it('resumen del día siguiente: ordenado por hora, sin canceladas', () => {
    const t = redactarResumen([it_(2, MANANA, '14:00'), it_(1, MANANA, '08:30'), it_(3, MANANA, '10:00', { cancelada: true })], MANANA, HOY, url);
    expect(t.startsWith('Mañana tenés 2 tareas:')).toBe(true);
    expect(t.indexOf('08:30')).toBeLessThan(t.indexOf('14:00'));
    expect(t).not.toContain('Tarea 3');
  });
});
