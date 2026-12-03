import { describe, expect, it } from 'vitest';
import { resumirIncidencia, ultimaIncidencia } from './cambioUnidadVinculo.service.js';

describe('vínculo entre el acta de entrega y la hoja de la unidad nueva', () => {
  it('de varios reportes de la misma unidad se queda con el más reciente', () => {
    const r = ultimaIncidencia([
      { motivo: 'viejo', createdAt: new Date('2026-11-28') },
      { motivo: 'nuevo', createdAt: new Date('2026-12-01') },
      { motivo: 'medio', createdAt: new Date('2026-11-30') },
    ]);
    expect(r?.motivo).toBe('nuevo');
    expect(ultimaIncidencia([])).toBeNull();
  });

  it('resume el reporte con la propuesta de fecha y sin inventar datos', () => {
    expect(resumirIncidencia(null)).toBeNull();
    const r = resumirIncidencia({ subtareaOdooId: 1, tipo: 'pre_cancelado', estado: 'propuesta_pendiente', motivo: 'batería', fecha: '2026-12-01', propuestaInicio: new Date('2026-12-03T13:00:00Z') });
    expect(r).toMatchObject({ tipo: 'pre_cancelado', estado: 'propuesta_pendiente', motivo: 'batería', propuestaInicio: '2026-12-03T13:00:00.000Z', propuestaFin: null });
    expect(resumirIncidencia({ subtareaOdooId: 1 })).toMatchObject({ tipo: 'no_encontrada', estado: 'pendiente_reprogramar', motivo: '' });
  });

  it('suma quién y cuándo canceló solo si está cancelada', () => {
    const cancelada = resumirIncidencia(
      { subtareaOdooId: 1, estado: 'cancelada', motivoCancelacion: 'sin fecha', resueltaAt: new Date('2026-12-02T15:00:00Z') },
      'Ana Coordinación',
    );
    expect(cancelada).toMatchObject({ motivoCancelacion: 'sin fecha', canceladaPor: 'Ana Coordinación', canceladaAt: '2026-12-02T15:00:00.000Z' });
    // Cancelada pero sin usuario resuelto: canceladaPor null, la fecha igual sale.
    expect(resumirIncidencia({ subtareaOdooId: 1, estado: 'cancelada', resueltaAt: new Date('2026-12-02T15:00:00Z') })).toMatchObject({ canceladaPor: null, canceladaAt: '2026-12-02T15:00:00.000Z' });
    // No cancelada: aunque tenga resueltaAt (rechazada/reprogramada) no se informa como cancelación.
    expect(resumirIncidencia({ subtareaOdooId: 1, estado: 'rechazada', resueltaAt: new Date('2026-12-02T15:00:00Z') }, 'Ana')).toMatchObject({ canceladaPor: null, canceladaAt: null });
    expect(resumirIncidencia({ subtareaOdooId: 1 })).toMatchObject({ canceladaPor: null, canceladaAt: null });
  });
});
