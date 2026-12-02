import { describe, expect, it } from 'vitest';
import { listSubtareaIncidenciasQuerySchema, resolveSubtareaIncidenciaSchema } from './subtareaIncidencia.schema.js';

// Coordinación puede cancelar una visita fallida / reprogramación sin fecha nueva, dejando la causa.
describe('cancelar una reprogramación', () => {
  it('exige la causa', () => {
    expect(resolveSubtareaIncidenciaSchema.safeParse({ estado: 'cancelada' }).success).toBe(false);
    expect(resolveSubtareaIncidenciaSchema.safeParse({ estado: 'cancelada', motivoCancelacion: '   ' }).success).toBe(false);
  });

  it('con la causa es válida, y no lleva fecha nueva', () => {
    const ok = resolveSubtareaIncidenciaSchema.safeParse({ estado: 'cancelada', motivoCancelacion: ' El cliente no sabe cuándo va a tener la unidad ' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.motivoCancelacion).toBe('El cliente no sabe cuándo va a tener la unidad');
    expect(resolveSubtareaIncidenciaSchema.safeParse({ estado: 'cancelada', motivoCancelacion: 'x', start: '2026-12-10 10:00:00', end: '2026-12-10 11:00:00' }).success).toBe(false);
  });

  it('se puede filtrar el listado por canceladas', () => {
    const r = listSubtareaIncidenciasQuerySchema.parse({ estado: 'cancelada' });
    expect(r.estado).toEqual(['cancelada']);
  });

  it('lo de antes no cambia: rechazar sigue pidiendo motivo y reprogramar no pide causa', () => {
    expect(resolveSubtareaIncidenciaSchema.safeParse({ estado: 'rechazada' }).success).toBe(false);
    expect(resolveSubtareaIncidenciaSchema.safeParse({ estado: 'reprogramada' }).success).toBe(true);
  });
});
