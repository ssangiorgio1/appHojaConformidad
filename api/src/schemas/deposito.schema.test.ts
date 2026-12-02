import { describe, expect, it } from 'vitest';
import { cargaBodySchema } from './deposito.schema.js';

const item = { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '2603123' };

describe('cargaBodySchema', () => {
  it('acepta un remito normal y completa la serie vacía', () => {
    const r = cargaBodySchema.parse({
      sinCarga: false,
      items: [item, { ...item, serie: undefined }],
      materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 3 }],
    });
    expect(r.items[1].serie).toBe('');
  });

  it('acepta "no lleva nada" sin ítems', () => {
    expect(cargaBodySchema.safeParse({ sinCarga: true, items: [], materiales: [] }).success).toBe(true);
  });

  it('rechaza categorías inventadas, cantidades fuera de rango y textos vacíos o larguísimos', () => {
    const base = { sinCarga: false, materiales: [] };
    expect(cargaBodySchema.safeParse({ ...base, items: [{ ...item, categoria: 'otra' }] }).success).toBe(false);
    expect(cargaBodySchema.safeParse({ ...base, items: [{ ...item, cantidad: 0 }] }).success).toBe(false);
    expect(cargaBodySchema.safeParse({ ...base, items: [{ ...item, cantidad: 100 }] }).success).toBe(false);
    expect(cargaBodySchema.safeParse({ ...base, items: [{ ...item, nombre: '   ' }] }).success).toBe(false);
    expect(cargaBodySchema.safeParse({ ...base, items: [{ ...item, serie: 'x'.repeat(41) }] }).success).toBe(false);
  });

  it('limita la cantidad de ítems y materiales', () => {
    expect(cargaBodySchema.safeParse({ sinCarga: false, items: Array.from({ length: 121 }, () => item), materiales: [] }).success).toBe(false);
    expect(cargaBodySchema.safeParse({ sinCarga: false, items: [], materiales: Array.from({ length: 41 }, () => ({ codigo: 'a', nombre: 'b', cantidad: 1 })) }).success).toBe(false);
  });
});
