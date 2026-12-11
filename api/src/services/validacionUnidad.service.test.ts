import { describe, expect, it } from 'vitest';
import { evaluarEquipoUnidad } from './validacionUnidad.service.js';

const base = { equipoId: 1, matricula: 'AG 817 PU', incluirCliente: true };
const propia = { nombre: 'AG 817 PU', matricula: 'AG817PU', clienteNombre: 'ALMA SRL', equipoId: 1 };
const ajena = { nombre: '4070 - MB OH 1621LE/55', matricula: '', clienteNombre: 'Andesmar', equipoId: 1 };

describe('evaluarEquipoUnidad', () => {
  it('coincide cuando bo3 tiene el equipo en esa patente', () => {
    expect(evaluarEquipoUnidad({ ...base, modo: 'mismo_equipo', delEquipo: [propia], deLaUnidad: [propia] }).estado).toBe('coincide');
  });
  it('avisa si el equipo figura en otra unidad', () => {
    const r = evaluarEquipoUnidad({ ...base, modo: 'mismo_equipo', delEquipo: [ajena], deLaUnidad: [{ ...propia, equipoId: 2 }] });
    expect(r.estado).toBe('no_coincide');
    expect(r.detalle).toContain('Andesmar');
  });
  it('al técnico no se le muestra el cliente', () => {
    const r = evaluarEquipoUnidad({ ...base, incluirCliente: false, modo: 'equipo_nuevo', delEquipo: [ajena], deLaUnidad: [] });
    expect(r.estado).toBe('no_coincide');
    expect(r.detalle).not.toContain('Andesmar');
  });
  it('mismo equipo: avisa si la unidad tiene otro equipo', () => {
    const r = evaluarEquipoUnidad({ ...base, modo: 'mismo_equipo', delEquipo: [], deLaUnidad: [{ ...propia, equipoId: 2 }] });
    expect(r.estado).toBe('no_coincide');
  });
  it('equipo nuevo: que la unidad tenga el equipo anterior no avisa', () => {
    const r = evaluarEquipoUnidad({ ...base, modo: 'equipo_nuevo', delEquipo: [], deLaUnidad: [{ ...propia, equipoId: 2 }] });
    expect(r.estado).toBe('sin_unidad');
  });
  it('equipo sin unidad en bo3 no es discrepancia', () => {
    expect(evaluarEquipoUnidad({ ...base, modo: 'mismo_equipo', delEquipo: [], deLaUnidad: [] }).estado).toBe('sin_unidad');
  });
  it('matrícula compuesta "interno (patente)": el equipo de esa misma unidad coincide', () => {
    const u = { nombre: 'L700-022', matricula: 'OBS928', clienteNombre: 'DICETOURS SRL', equipoId: 1 };
    const r = evaluarEquipoUnidad({ ...base, matricula: '700-022 (OBS928)', modo: 'mismo_equipo', delEquipo: [u], deLaUnidad: [u] });
    expect(r.estado).toBe('coincide');
  });
  it('matrícula compuesta: si el equipo está en una unidad distinta sigue avisando', () => {
    const r = evaluarEquipoUnidad({ ...base, matricula: '700-022 (OBS928)', modo: 'mismo_equipo', delEquipo: [ajena], deLaUnidad: [] });
    expect(r.estado).toBe('no_coincide');
  });
  it('matrícula "interno patente" separada solo por espacio: el equipo de esa misma unidad coincide', () => {
    const u = { nombre: 'M800-037', matricula: 'AC 326 QU', clienteNombre: 'Empresa Maipú', equipoId: 1 };
    const r = evaluarEquipoUnidad({ ...base, matricula: '800-037 AC 326 QU', modo: 'mismo_equipo', delEquipo: [u], deLaUnidad: [u] });
    expect(r.estado).toBe('coincide');
  });
  it('matrícula "interno patente": si el equipo está en otra unidad sigue avisando', () => {
    const r = evaluarEquipoUnidad({ ...base, matricula: '800-037 AC 326 QU', modo: 'mismo_equipo', delEquipo: [ajena], deLaUnidad: [] });
    expect(r.estado).toBe('no_coincide');
  });
  it('sin patente no valida', () => {
    expect(evaluarEquipoUnidad({ ...base, matricula: '', modo: 'mismo_equipo', delEquipo: [ajena], deLaUnidad: [] }).estado).toBe('sin_unidad');
  });
});
