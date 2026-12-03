import { describe, expect, it } from 'vitest';
import {
  estadosDesdeLosQuePuedeCancelarse,
  mensajeNoSePuedeCancelar,
  puedeCancelarse,
  puedeReprogramarse,
  puedeRechazarse,
} from './transicionIncidencia.js';

describe('transiciones de una incidencia', () => {
  it('cancelar solo desde pendiente, propuesta pendiente o rechazada', () => {
    expect([...estadosDesdeLosQuePuedeCancelarse].sort()).toEqual(['pendiente_reprogramar', 'propuesta_pendiente', 'rechazada']);
    expect(puedeCancelarse('reprogramada')).toBe(false);
    expect(puedeCancelarse('cancelada')).toBe(false);
  });

  it('rechazar solo con propuesta pendiente', () => {
    expect(puedeRechazarse('propuesta_pendiente')).toBe(true);
    for (const e of ['pendiente_reprogramar', 'rechazada', 'reprogramada', 'cancelada']) expect(puedeRechazarse(e)).toBe(false);
  });

  it('una cancelada no se reprograma; el resto sigue pudiendo (incluso re-mover una ya reprogramada)', () => {
    expect(puedeReprogramarse('cancelada')).toBe(false);
    for (const e of ['pendiente_reprogramar', 'propuesta_pendiente', 'rechazada', 'reprogramada']) expect(puedeReprogramarse(e)).toBe(true);
  });

  it('mensajes en español según el estado', () => {
    expect(mensajeNoSePuedeCancelar('cancelada')).toMatch(/ya está cancelada/);
    expect(mensajeNoSePuedeCancelar('reprogramada')).toMatch(/ya se reprogramó/);
    expect(mensajeNoSePuedeCancelar('x')).toMatch(/cambió de estado/);
  });
});
