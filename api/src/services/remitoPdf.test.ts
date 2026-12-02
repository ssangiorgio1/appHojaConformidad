import { describe, expect, it } from 'vitest';
import { seriesRepetidas } from './preparacion.js';
import { buildRemitoHtml, formatoNumeroRemito, gruposRemito } from './remitoPdf.js';

const carga = {
  sinCarga: false,
  items: [
    { categoria: 'equipo' as const, codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '2102336' },
    { categoria: 'equipo' as const, codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: '2102677' },
    { categoria: 'sensor_modulo' as const, codigo: 'sm:panico', nombre: 'Botón de pánico', cantidad: 3 },
  ],
  materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 2 }],
};

describe('seriesRepetidas', () => {
  it('no marca series distintas ni los equipos sin serie', () => {
    expect(seriesRepetidas(carga)).toEqual([]);
  });

  it('marca la serie repetida aunque cambien espacios o mayúsculas', () => {
    const c = { ...carga, items: [...carga.items, { ...carga.items[0], serie: ' 2102 336 ' }] };
    expect(seriesRepetidas(c)).toEqual(['2102336']);
  });
});

describe('remito en PDF', () => {
  it('numera como R-000001', () => {
    expect(formatoNumeroRemito(1)).toBe('R-000001');
    expect(formatoNumeroRemito(1234)).toBe('R-001234');
  });

  it('agrupa por categoría: cada equipo con su serie en su fila y lo demás por cantidad', () => {
    expect(gruposRemito(carga)).toEqual([
      {
        titulo: 'Equipos',
        filas: [
          { cantidad: 1, nombre: 'Equipo Full', serie: '2102336' },
          { cantidad: 1, nombre: 'Equipo Full', serie: '2102677' },
        ],
      },
      { titulo: 'Sensores y módulos', filas: [{ cantidad: 3, nombre: 'Botón de pánico' }] },
      { titulo: 'Materiales', filas: [{ cantidad: 2, nombre: 'Cinta' }] },
    ]);
  });

  it('un remito firmado muestra entrega, recibe, N° y la firma; sin firmar sale como borrador', () => {
    const firmado = buildRemitoHtml({ numero: 'R-000001', fechaRemito: '2026-12-01', entrega: 'Alejandro', recibe: 'Fernando (Cliente)', firmante: 'Fernando', vinculo: 'cliente', firmadoAt: new Date('2026-11-30T14:16:00Z'), firmaDataUrl: 'data:image/png;base64,AAAA', carga });
    expect(firmado).toContain('R-000001');
    expect(firmado).toContain('Fernando (Cliente)');
    expect(firmado).toContain('data:image/png;base64,AAAA');
    expect(firmado).not.toContain('BORRADOR');
    const borrador = buildRemitoHtml({ numero: null, fechaRemito: '2026-12-01', entrega: 'Alejandro', recibe: 'Pendiente de firma', carga });
    expect(borrador).toContain('BORRADOR');
  });

  it('escapa lo que viene de afuera', () => {
    const h = buildRemitoHtml({ numero: null, fechaRemito: '2026-12-01', entrega: '<script>1</script>', recibe: '', carga });
    expect(h).not.toContain('<script>1</script>');
  });
});
