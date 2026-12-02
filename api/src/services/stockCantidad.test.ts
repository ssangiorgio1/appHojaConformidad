import { describe, expect, it } from 'vitest';
import { calcularMovimiento } from './stockCantidad.js';

describe('calcularMovimiento', () => {
  it('un ingreso suma al saldo', () => {
    expect(calcularMovimiento(3, { tipo: 'ingreso', cantidad: 10, motivo: '' })).toEqual({ ok: true, delta: 10, saldoDespues: 13, advertencia: null });
  });

  it('un ingreso necesita una cantidad entera de 1 o más', () => {
    for (const cantidad of [0, -2, 1.5, undefined]) {
      expect(calcularMovimiento(3, { tipo: 'ingreso', cantidad, motivo: '' }).ok).toBe(false);
    }
  });

  it('una baja resta y pide el motivo', () => {
    expect(calcularMovimiento(10, { tipo: 'baja', cantidad: 4, motivo: 'se rompieron' })).toEqual({ ok: true, delta: -4, saldoDespues: 6, advertencia: null });
    const sinMotivo = calcularMovimiento(10, { tipo: 'baja', cantidad: 4, motivo: '  ' });
    expect(sinMotivo).toMatchObject({ ok: false });
  });

  it('una baja que deja el saldo en negativo se permite pero avisa', () => {
    const r = calcularMovimiento(2, { tipo: 'baja', cantidad: 5, motivo: 'uso interno' });
    expect(r).toMatchObject({ ok: true, delta: -5, saldoDespues: -3 });
    expect(r.ok && r.advertencia).toContain('-3');
  });

  it('un ajuste lleva el saldo a lo contado, en cualquier sentido, y pide motivo', () => {
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 7, motivo: 'conteo' })).toEqual({ ok: true, delta: -3, saldoDespues: 7, advertencia: null });
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 12, motivo: 'conteo' })).toMatchObject({ ok: true, delta: 2, saldoDespues: 12 });
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 0, motivo: 'conteo' })).toMatchObject({ ok: true, delta: -10, saldoDespues: 0 });
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 7, motivo: '' }).ok).toBe(false);
  });

  it('un ajuste sin diferencia o con un conteo inválido se rechaza', () => {
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 10, motivo: 'conteo' })).toMatchObject({ ok: false });
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: -1, motivo: 'conteo' }).ok).toBe(false);
    expect(calcularMovimiento(10, { tipo: 'ajuste', nuevoSaldo: 2.5, motivo: 'conteo' }).ok).toBe(false);
    expect(calcularMovimiento(10, { tipo: 'ajuste', motivo: 'conteo' }).ok).toBe(false);
  });
});
