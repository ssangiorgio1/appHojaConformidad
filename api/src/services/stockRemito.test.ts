import { describe, expect, it } from 'vitest';
import type { CargaDia } from './preparacion.js';
import { cantidadesDeCarga, equiposSinSerie, motivoProblemasDeStock, problemasDeRecibo, problemasDeStock, receptorDeVinculo, seriesDeCarga, ubicacionDeContraparte } from './stockRemito.js';

const carga: CargaDia = {
  sinCarga: false,
  items: [
    { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1, serie: ' 2102 336 ' },
    { categoria: 'equipo', codigo: 'equipo:full', nombre: 'Equipo Full', cantidad: 1 },
    { categoria: 'pantalla', codigo: 'pantalla:10', nombre: 'Pantalla 10"', cantidad: 2 },
    { categoria: 'sensor_modulo', codigo: 'sm:modBPanico', nombre: 'Botón de pánico', cantidad: 2 },
    { categoria: 'sensor_modulo', codigo: 'sm:modBPanico', nombre: 'Botón de pánico', cantidad: 1 },
  ],
  materiales: [{ codigo: 'mat:cinta', nombre: 'Cinta', cantidad: 5 }],
};

describe('lo que el remito mueve del stock', () => {
  it('toma como series solo equipos y pantallas con N° de serie, normalizadas', () => {
    expect(seriesDeCarga(carga)).toEqual([{ serie: '2102336', nombre: 'Equipo Full', categoria: 'equipo' }]);
  });

  it('un equipo sin serie hay que corregirlo; una pantalla sin serie no', () => {
    expect(equiposSinSerie(carga)).toEqual(['Equipo Full']);
  });

  it('suma sensores y módulos por código y deja afuera los materiales', () => {
    expect(cantidadesDeCarga(carga)).toEqual([{ codigo: 'sm:modBPanico', nombre: 'Botón de pánico', cantidad: 3 }]);
  });
});

describe('receptorDeVinculo', () => {
  const d = { tecnicoId: 7, tecnicoNombre: 'Joaquín', recibeNombre: 'Fernando' };
  it('el técnico recibe a su nombre; el laboratorio y el cliente, a nombre de quien firmó', () => {
    expect(receptorDeVinculo('tecnico', d)).toEqual({ tipo: 'tecnico', tecnicoOdooId: 7, tecnicoNombre: 'Joaquín' });
    expect(receptorDeVinculo('laboratorio', d)).toEqual({ tipo: 'laboratorio', nombre: 'Fernando' });
    expect(receptorDeVinculo('cliente', d)).toEqual({ tipo: 'cliente', nombre: 'Fernando' });
    expect(receptorDeVinculo('otro', d)).toEqual({ tipo: 'cliente', nombre: 'Fernando' });
  });
});

describe('problemasDeStock', () => {
  const series = [
    { serie: '2102336', nombre: 'Equipo Full', categoria: 'equipo' as const },
    { serie: '2603001', nombre: 'Equipo Full', categoria: 'equipo' as const },
    { serie: '2404005', nombre: 'Equipo ECO', categoria: 'equipo' as const },
    { serie: '2407009', nombre: 'Equipo GS12', categoria: 'equipo' as const },
  ];

  it('no marca nada cuando todo está en el depósito y libre', () => {
    const fichas = new Map(series.map((s) => [s.serie, { tipo: 'deposito', texto: 'En el depósito' }]));
    expect(problemasDeStock(series, fichas, new Map())).toEqual([]);
  });

  it('avisa lo que no figura, lo que no está en el depósito y lo que ya está en otro remito', () => {
    const fichas = new Map([
      ['2603001', { tipo: 'tecnico', texto: 'Con Carlos' }],
      ['2404005', { tipo: 'deposito', texto: 'En el depósito' }],
      ['2407009', { tipo: 'deposito', texto: 'En el depósito' }],
    ]);
    const p = problemasDeStock(series, fichas, new Map([['2407009', 'Carlos Méndez, 01/12']]));
    expect(p).toHaveLength(3);
    expect(p[0]).toContain('2102336');
    expect(p[0]).toContain('no figura en el stock');
    expect(p[1]).toContain('(Con Carlos)');
    expect(p[2]).toContain('otro remito sin firmar: Carlos Méndez, 01/12');
  });

  it('resume cuando hay muchos', () => {
    const m = motivoProblemasDeStock(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(m).toBe('a b c d (y 2 más)');
  });
});

describe('remitos libres y recibos', () => {
  it('la contraparte de un remito libre define dónde queda el stock', () => {
    expect(ubicacionDeContraparte({ tipo: 'tecnico', tecnicoOdooId: 7, nombre: 'Carlos' })).toEqual({ tipo: 'tecnico', tecnicoOdooId: 7, tecnicoNombre: 'Carlos' });
    expect(ubicacionDeContraparte({ tipo: 'cliente', nombre: 'Transportes SA' })).toEqual({ tipo: 'cliente', nombre: 'Transportes SA' });
    expect(ubicacionDeContraparte({ tipo: 'laboratorio', nombre: 'Lab' })).toEqual({ tipo: 'laboratorio', nombre: 'Lab' });
  });

  it('un recibo acepta lo que estaba afuera o no se conocía, pero no lo que ya está en el depósito', () => {
    const series = [
      { serie: '2603001', nombre: 'Equipo Full', categoria: 'equipo' as const },
      { serie: '2603002', nombre: 'Equipo Full', categoria: 'equipo' as const },
      { serie: '2603003', nombre: 'Equipo Full', categoria: 'equipo' as const },
    ];
    const fichas = new Map([
      ['2603001', { tipo: 'deposito', texto: 'En el depósito' }],
      ['2603002', { tipo: 'tecnico', texto: 'Con Carlos' }],
    ]);
    const p = problemasDeRecibo(series, fichas);
    expect(p).toHaveLength(1);
    expect(p[0]).toContain('2603001');
  });
});
