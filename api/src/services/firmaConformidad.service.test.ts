import { beforeEach, describe, expect, it, vi } from 'vitest';

const modelo = vi.hoisted(() => ({
  findOne: vi.fn(),
  findOneAndUpdate: vi.fn(),
  updateOne: vi.fn(),
  deleteMany: vi.fn(),
  create: vi.fn(),
}));
vi.mock('../models/FirmaConformidad.js', () => ({ FirmaConformidadModel: modelo }));
vi.mock('../utils/firmaPng.js', () => ({ firmaTieneTrazo: vi.fn(async () => true) }));
vi.mock('./r2.service.js', () => ({ buildObjectKey: vi.fn(() => 'firmas/k.png'), uploadBuffer: vi.fn() }));

import {
  RECLAMO_VENCE_MS,
  estadoFirma,
  filtroReclamo,
  filtroSinFirmar,
  firmarPublico,
  reclamoAbandonado,
  reclamoEnCurso,
  verPublico,
} from './firmaConformidad.service.js';

const ahora = new Date('2026-12-03T12:00:00.000Z');
const haceMs = (ms: number) => new Date(ahora.getTime() - ms);
const FIRMA = { url: 'u', key: 'k', nombreFirmante: 'n', dniFirmante: '1', cargoFirmante: 'c' };

describe('reclamoEnCurso / reclamoAbandonado', () => {
  it('sin firmedAt no hay reclamo', () => {
    expect(reclamoEnCurso({}, ahora)).toBe(false);
    expect(reclamoAbandonado({}, ahora)).toBe(false);
    expect(reclamoAbandonado({ firmedAt: null }, ahora)).toBe(false);
  });
  it('firmedAt reciente sin firma: en curso', () => {
    const p = { firmedAt: haceMs(10_000) };
    expect(reclamoEnCurso(p, ahora)).toBe(true);
    expect(reclamoAbandonado(p, ahora)).toBe(false);
  });
  it('firmedAt viejo sin firma: abandonado', () => {
    const p = { firmedAt: haceMs(RECLAMO_VENCE_MS + 1) };
    expect(reclamoAbandonado(p, ahora)).toBe(true);
    expect(reclamoEnCurso(p, ahora)).toBe(false);
  });
  it('justo en el límite sigue en curso', () => {
    expect(reclamoEnCurso({ firmedAt: haceMs(RECLAMO_VENCE_MS) }, ahora)).toBe(true);
  });
  it('firmedAt y firma: firmado de verdad, nunca abandonado ni en curso, aunque sea viejo', () => {
    for (const ms of [1_000, RECLAMO_VENCE_MS * 100]) {
      const p = { firmedAt: haceMs(ms), firma: FIRMA };
      expect(reclamoAbandonado(p, ahora)).toBe(false);
      expect(reclamoEnCurso(p, ahora)).toBe(false);
    }
  });
});

describe('filtros', () => {
  it('filtroSinFirmar acepta sin firmedAt o con firmedAt viejo sin firma', () => {
    const f = filtroSinFirmar(ahora);
    expect(f.$or[0]).toEqual({ firmedAt: { $exists: false } });
    expect(f.$or[1]).toEqual({ firmedAt: { $lt: haceMs(RECLAMO_VENCE_MS) }, firma: { $exists: false } });
  });
  it('filtroReclamo exige venceAt futuro junto al $or', () => {
    const f = filtroReclamo('id1', ahora);
    expect(f._id).toBe('id1');
    expect(f.venceAt).toEqual({ $gt: ahora });
    expect(f.$or).toHaveLength(2);
  });
});

const pedidoBase = (extra: object = {}) => ({
  _id: 'p1',
  token: 't',
  clientId: 'c1',
  fecha: '2026-12-03',
  fase: 'pre' as const,
  creadaPor: 'u1',
  venceAt: new Date(Date.now() + 3_600_000),
  ...extra,
});
const datos = { firma: 'data:image/png;base64,AAAA', nombreFirmante: 'n', dniFirmante: '1', cargoFirmante: 'c' } as never;

beforeEach(() => {
  Object.values(modelo).forEach((m) => m.mockReset());
  vi.restoreAllMocks();
});

describe('lecturas', () => {
  it('reclamo abandonado se ve como no firmado en verPublico', async () => {
    modelo.findOne.mockResolvedValue(pedidoBase({ firmedAt: new Date(Date.now() - RECLAMO_VENCE_MS - 5_000) }));
    await expect(verPublico('t')).resolves.toMatchObject({ fase: 'pre' });
  });
  it('reclamo abandonado con link vencido: 410', async () => {
    modelo.findOne.mockResolvedValue(pedidoBase({ firmedAt: haceMs(RECLAMO_VENCE_MS * 2), venceAt: new Date(Date.now() - 1000) }));
    await expect(verPublico('t')).rejects.toMatchObject({ status: 410 });
  });
  it('reclamo en curso: 409 con mensaje de procesando', async () => {
    modelo.findOne.mockResolvedValue(pedidoBase({ firmedAt: new Date() }));
    await expect(verPublico('t')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('procesando') });
  });
  it('realmente firmado: 409 con el texto exacto', async () => {
    modelo.findOne.mockResolvedValue(pedidoBase({ firmedAt: haceMs(RECLAMO_VENCE_MS * 10), firma: FIRMA }));
    await expect(verPublico('t')).rejects.toMatchObject({ status: 409, message: 'Esta hoja ya fue firmada.' });
  });
  it('estadoFirma: reclamo abandonado o en curso es pendiente, y vencida si pasó venceAt', async () => {
    const lean = (v: unknown) => ({ lean: async () => v });
    modelo.findOne.mockReturnValueOnce(lean(pedidoBase({ firmedAt: haceMs(RECLAMO_VENCE_MS * 2) })));
    await expect(estadoFirma('t', 'u1')).resolves.toMatchObject({ estado: 'pendiente' });
    modelo.findOne.mockReturnValueOnce(lean(pedidoBase({ firmedAt: new Date() })));
    await expect(estadoFirma('t', 'u1')).resolves.toMatchObject({ estado: 'pendiente' });
    modelo.findOne.mockReturnValueOnce(lean(pedidoBase({ firmedAt: haceMs(RECLAMO_VENCE_MS * 2), venceAt: new Date(Date.now() - 1000) })));
    await expect(estadoFirma('t', 'u1')).resolves.toMatchObject({ estado: 'vencida' });
  });
});

describe('firmarPublico', () => {
  it('reclama un reclamo abandonado y guarda la firma condicionada al dueño (mismo firmedAt)', async () => {
    const previo = pedidoBase({ firmedAt: haceMs(RECLAMO_VENCE_MS * 2) });
    modelo.findOne.mockResolvedValue(previo);
    modelo.findOneAndUpdate.mockImplementation(async (_f: unknown, upd: { $set: { firmedAt: Date } }) => ({ ...previo, firmedAt: upd.$set.firmedAt }));
    modelo.updateOne.mockResolvedValue({ matchedCount: 1 });
    const subir = vi.fn(async () => ({ publicUrl: 'https://r2/x.png' })) as never;

    const r = await firmarPublico('t', datos, '1.1.1.1', 'ua', subir);
    expect(r).toMatchObject({ fase: 'pre', clientId: 'c1' });
    const filtroReclamoUsado = modelo.findOneAndUpdate.mock.calls[0][0];
    expect(filtroReclamoUsado.$or).toHaveLength(2);
    const nuevoFirmedAt = modelo.findOneAndUpdate.mock.calls[0][1].$set.firmedAt as Date;
    expect(modelo.updateOne.mock.calls[0][0]).toEqual({ _id: 'p1', firmedAt: nuevoFirmedAt, firma: { $exists: false } });
  });

  it('si el guardado condicionado no matchea (otro reclamó): 409 y no revierte', async () => {
    const previo = pedidoBase();
    modelo.findOne.mockResolvedValue(previo);
    modelo.findOneAndUpdate.mockResolvedValue(previo);
    modelo.updateOne.mockResolvedValue({ matchedCount: 0 });
    const subir = vi.fn(async () => ({ publicUrl: 'u' })) as never;

    await expect(firmarPublico('t', datos, 'ip', 'ua', subir)).rejects.toMatchObject({ status: 409, message: 'Esta hoja ya fue firmada o el link venció.' });
    expect(modelo.updateOne).toHaveBeenCalledTimes(1);
  });

  it('si R2 falla y la reversión también: sale el 502 original y se loguean ambos', async () => {
    const previo = pedidoBase();
    modelo.findOne.mockResolvedValue(previo);
    modelo.findOneAndUpdate.mockResolvedValue(previo);
    modelo.updateOne.mockRejectedValue(new Error('mongo caído'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const subir = vi.fn(async () => {
      throw new Error('R2 caído');
    }) as never;

    await expect(firmarPublico('t', datos, 'ip', 'ua', subir)).rejects.toMatchObject({ status: 502 });
    const etiquetas = log.mock.calls.map((c) => c[0]);
    expect(etiquetas).toContain('FIRMA_CONFORMIDAD_FALLO');
    expect(etiquetas).toContain('FIRMA_CONFORMIDAD_REVERSION_FALLO');
    expect(modelo.updateOne.mock.calls[0][0].firmedAt).toBeInstanceOf(Date);
  });
});
