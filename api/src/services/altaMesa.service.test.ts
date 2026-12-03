import { describe, expect, it } from 'vitest';
import { armarFila } from './altaMesa.service.js';
import { tokenValido } from '../middleware/integracionToken.middleware.js';

describe('armarFila', () => {
  const nombres = new Map([
    ['t1', 'Técnico Uno'],
    ['m1', 'Mesa Uno'],
  ]);

  it('mapea una hoja pendiente con sus tiempos y el ticket', () => {
    const f = armarFila(
      {
        _id: 'abc',
        codigoActa: 'CONF-1',
        cliente: 'Cliente SA',
        matricula: 'AA123BB',
        tipoServicio: 'reparacion',
        tecnicoId: 't1',
        ticketOdoo: { numero: '41390', odooId: 555 },
        completadoAt: '2026-12-03T10:00:00Z',
        completoRecibidoAt: '2026-12-03T10:04:00Z',
        altaEquipo: { mesaAyuda: { fecha: null, usuarioId: null } },
      },
      nombres,
    );
    expect(f).toMatchObject({ id: 'abc', tipoServicio: 'reparacion', tecnico: 'Técnico Uno', ticketNumero: '41390', ticketOdooId: 555, altaAt: null, altaPor: null });
    expect(f.recibidoAt).toBe('2026-12-03T10:04:00.000Z');
  });

  it('hoja vieja: sin tipoServicio es instalación y sin recibidoAt queda null', () => {
    const f = armarFila({ _id: 'x', tipoServicio: null, createdAt: '2026-10-01T00:00:00Z' }, nombres);
    expect(f.tipoServicio).toBe('instalacion');
    expect(f.recibidoAt).toBeNull();
    expect(f.creadoAt).toBe('2026-10-01T00:00:00.000Z');
    expect(f.ticketNumero).toBeNull();
    expect(f.ticketOdooId).toBeNull();
  });

  it('hoja dada de alta trae quién y cuándo', () => {
    const f = armarFila({ _id: 'y', altaEquipo: { mesaAyuda: { fecha: '2026-12-03T12:00:00Z', usuarioId: 'm1' } } }, nombres);
    expect(f.altaAt).toBe('2026-12-03T12:00:00.000Z');
    expect(f.altaPor).toBe('Mesa Uno');
  });

  it('no filtra campos sensibles: solo las claves esperadas', () => {
    const f = armarFila({ _id: 'z', post: { firma: { linkEnEspera: true } } }, nombres) as unknown as Record<string, unknown>;
    expect(Object.keys(f).sort()).toEqual(
      ['altaAt', 'altaPor', 'cliente', 'codigoActa', 'completadoAt', 'creadoAt', 'equipoModelo', 'firmaEnEspera', 'id', 'matricula', 'recibidoAt', 'tecnico', 'ticketNumero', 'ticketOdooId', 'tipoServicio'].sort(),
    );
    expect(f.firmaEnEspera).toBe(true);
  });
});

describe('tokenValido', () => {
  it('acepta solo el token exacto', () => {
    expect(tokenValido('secreto-largo-1234567890abcd', 'secreto-largo-1234567890abcd')).toBe(true);
    expect(tokenValido('otro', 'secreto-largo-1234567890abcd')).toBe(false);
    expect(tokenValido(undefined, 'secreto-largo-1234567890abcd')).toBe(false);
    expect(tokenValido('algo', undefined)).toBe(false);
    expect(tokenValido('', '')).toBe(false);
  });
});
