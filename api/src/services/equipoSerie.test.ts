import { describe, expect, it } from 'vitest';
import { analizarSeries, normalizarSerie, pareceSerie, prefijoDeSerie, seriesDeCsv, tipoDeSerie } from '@wara/shared';

describe('tipoDeSerie: el tipo sale de los primeros 4 dígitos', () => {
  it('reconoce Full, ECO, GS12 y pantallas por el lote', () => {
    expect(tipoDeSerie('2603123')?.codigo).toBe('equipo:full');
    expect(tipoDeSerie('2006899')?.codigo).toBe('equipo:full');
    expect(tipoDeSerie('2404123')?.codigo).toBe('equipo:eco');
    expect(tipoDeSerie('2303456')?.codigo).toBe('equipo:eco');
    expect(tipoDeSerie('24004663')?.codigo).toBeUndefined(); // 2400 no es un lote conocido
    expect(tipoDeSerie('2407123')?.codigo).toBe('equipo:gs12');
    expect(tipoDeSerie('2601001')?.codigo).toBe('equipo:gs12');
    expect(tipoDeSerie('2504118')?.codigo).toBe('pantalla:10');
    expect(tipoDeSerie('A3300123')).toBeNull(); // la pantalla de 7" es un módulo, no un equipo
  });

  it('no importa el espacio ni las minúsculas', () => {
    expect(tipoDeSerie(' 2603 123 ')?.codigo).toBe('equipo:full');
  });

  it('un lote que no está en la tabla da null (se carga igual, como "sin reconocer")', () => {
    expect(tipoDeSerie('1911123')).toBeNull();
    expect(tipoDeSerie('2603')).toBeNull(); // faltan dígitos después del lote
    expect(tipoDeSerie('ABC')).toBeNull();
  });

  it('prefijo y normalización', () => {
    expect(prefijoDeSerie(' 2603 123')).toBe('2603');
    expect(normalizarSerie(' ab 12\n34 ')).toBe('AB1234');
  });
});

describe('analizarSeries', () => {
  it('separa por línea, espacio, coma o punto y coma, y le pone el tipo a cada una', () => {
    const r = analizarSeries('2603123\n2404456, 2407789;2504118');
    expect(r.validas.map((v) => [v.serie, v.tipo?.nombre])).toEqual([
      ['2603123', 'Equipo Full'],
      ['2404456', 'Equipo ECO'],
      ['2407789', 'Equipo GS12'],
      ['2504118', 'Pantalla 10"'],
    ]);
    expect(r.repetidas).toEqual([]);
    expect(r.invalidas).toEqual([]);
  });

  it('avisa las repetidas dentro de la lista (una sola vez) y las que no parecen una serie', () => {
    const r = analizarSeries(['2603123', '2603123', ' 2603 123 ', 'hola', '12']);
    expect(r.validas.map((v) => v.serie)).toEqual(['2603123']);
    expect(r.repetidas).toEqual(['2603123']);
    expect(r.invalidas).toEqual(['HOLA', '12']);
  });

  it('un lote desconocido es válido pero sin tipo', () => {
    const r = analizarSeries('1911123');
    expect(r.validas).toEqual([{ serie: '1911123', tipo: null }]);
  });

  it('pareceSerie pide 6 dígitos como mínimo', () => {
    expect(pareceSerie('2603123')).toBe(true);
    expect(pareceSerie('AB12')).toBe(false);
    expect(pareceSerie('ABCDEFGHIJ')).toBe(false);
  });
});

describe('seriesDeCsv', () => {
  it('toma la columna de la serie y saltea los títulos', () => {
    expect(seriesDeCsv('fecha;N° de serie;modelo\n01/11;2603123;Full\n01/11;2404456;ECO')).toEqual(['2603123', '2404456']);
  });
  it('sin títulos usa la primera columna; acepta comas, comillas, BOM y CRLF', () => {
    expect(seriesDeCsv('﻿"2603123",x\r\n2404456,y\r\n\r\n')).toEqual(['2603123', '2404456']);
  });
  it('una sola columna con título', () => {
    expect(seriesDeCsv('Serie\n2603123\n2407789')).toEqual(['2603123', '2407789']);
  });
});
