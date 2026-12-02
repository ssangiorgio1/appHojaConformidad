import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./flota.service.js', () => ({ refrescarFlota: vi.fn() }));
vi.mock('../config/visionblo.js', () => {
  class VisionbloError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { VisionbloError };
});

import { VisionbloError } from '../config/visionblo.js';
import { iniciarRefrescoAutomaticoFlota } from './flotaAuto.service.js';

const OK = { unidades: 10, escritas: 2, eliminadas: 0, porCategoria: {}, actualizadoAt: '2026-11-24T12:00:00.000Z' };
const log = () => ({ log: vi.fn(), warn: vi.fn() });

describe('refresco automático de la flota', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('apagado (0 minutos): no programa nada', () => {
    const refrescar = vi.fn();
    expect(iniciarRefrescoAutomaticoFlota(0, refrescar as never, log())).toBeNull();
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(refrescar).not.toHaveBeenCalled();
  });

  it('refresca al minuto de arrancar y después cada N minutos', async () => {
    const refrescar = vi.fn().mockResolvedValue(OK);
    const r = iniciarRefrescoAutomaticoFlota(30, refrescar as never, log());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refrescar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(refrescar).toHaveBeenCalledTimes(2);
    r?.detener();
    await vi.advanceTimersByTimeAsync(2 * 3_600_000);
    expect(refrescar).toHaveBeenCalledTimes(2);
  });

  it('el intervalo mínimo es 15 minutos', async () => {
    const refrescar = vi.fn().mockResolvedValue(OK);
    iniciarRefrescoAutomaticoFlota(1, refrescar as never, log());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refrescar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(refrescar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(refrescar).toHaveBeenCalledTimes(2);
  });

  it('con la cookie vencida avisa en el log y sigue intentando en la próxima pasada', async () => {
    const refrescar = vi.fn().mockRejectedValueOnce(new VisionbloError('SESSION_EXPIRED', 'venció')).mockResolvedValue(OK);
    const l = log();
    iniciarRefrescoAutomaticoFlota(15, refrescar as never, l);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(l.warn).toHaveBeenCalledWith(expect.stringContaining('FLOTA_REFRESCO_AUTO_FAILED SESSION_EXPIRED'));
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(l.log).toHaveBeenCalledWith(expect.stringContaining('FLOTA_REFRESCO_AUTO ok: 10 unidades'));
  });

  it('si se refrescó hace poco (cooldown) no hace ruido', async () => {
    const refrescar = vi.fn().mockResolvedValue({ cooldown: 90 });
    const l = log();
    iniciarRefrescoAutomaticoFlota(15, refrescar as never, l);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(l.log).not.toHaveBeenCalled();
    expect(l.warn).not.toHaveBeenCalled();
  });
});
