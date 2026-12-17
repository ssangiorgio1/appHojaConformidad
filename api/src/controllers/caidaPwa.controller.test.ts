import { describe, it, expect, vi, beforeEach } from 'vitest';

const updateOne = vi.fn();
const find = vi.fn();
vi.mock('../models/CaidaPwa.js', () => ({ CaidaPwaModel: { updateOne: (...a: unknown[]) => updateOne(...a), find: (...a: unknown[]) => find(...a) } }));

import { listarCaidasPwa, registrarCaidaPwa } from './caidaPwa.controller.js';
import { listCaidasPwaQuerySchema, registrarCaidaPwaSchema } from '../schemas/caidaPwa.schema.js';

function res() {
  const r = { status: vi.fn(), send: vi.fn(), json: vi.fn() };
  r.status.mockReturnValue(r);
  return r;
}
const reqDe = (extra: Record<string, unknown>) => ({ user: { usuarioId: 'u1', nombre: 'Renzo', email: 'r@x.com', role: 'tecnico' }, ...extra }) as never;
const next = vi.fn();

beforeEach(() => {
  updateOne.mockReset().mockResolvedValue({});
  find.mockReset();
  next.mockReset();
});

describe('registrarCaidaPwa', () => {
  it('guarda la caída con el técnico del token (ignora cualquier tecnicoId del cuerpo) y responde 204', async () => {
    const r = res();
    const body = { sesionId: 'sesion-1234', ocurrioAt: new Date('2026-12-14T15:00:00Z'), tecnicoId: 'otro', migas: ['x'] };
    await registrarCaidaPwa(reqDe({ body }), r as never, next);
    const [filtro, update, opts] = updateOne.mock.calls[0];
    expect(filtro).toEqual({ sesionId: 'sesion-1234' });
    expect(update.$setOnInsert.tecnicoId).toBe('u1');
    expect(update.$setOnInsert.tecnicoNombre).toBe('Renzo');
    expect(opts).toEqual({ upsert: true });
    expect(r.status).toHaveBeenCalledWith(204);
  });

  it('es idempotente: usa $setOnInsert, así un reintento no pisa lo ya guardado', async () => {
    const r = res();
    await registrarCaidaPwa(reqDe({ body: { sesionId: 'sesion-1234', ocurrioAt: new Date() } }), r as never, next);
    const update = updateOne.mock.calls[0][1];
    expect(Object.keys(update)).toEqual(['$setOnInsert']);
  });
});

describe('listarCaidasPwa', () => {
  it('devuelve las más recientes primero y filtra por técnico si se pide', async () => {
    const lean = vi.fn().mockResolvedValue([{ sesionId: 'a' }]);
    const limit = vi.fn().mockReturnValue({ lean });
    const sort = vi.fn().mockReturnValue({ limit });
    find.mockReturnValue({ sort });
    const r = res();
    await listarCaidasPwa(reqDe({ query: { limit: 20, tecnicoId: 't1' } }), r as never, next);
    expect(find).toHaveBeenCalledWith({ tecnicoId: 't1' });
    expect(sort).toHaveBeenCalledWith({ ocurrioAt: -1 });
    expect(limit).toHaveBeenCalledWith(20);
    expect(r.json).toHaveBeenCalledWith({ data: [{ sesionId: 'a' }] });
  });
});

describe('esquemas', () => {
  it('exige sesionId y fecha, y completa los valores por defecto', () => {
    expect(registrarCaidaPwaSchema.safeParse({}).success).toBe(false);
    const ok = registrarCaidaPwaSchema.parse({ sesionId: 'sesion-1234', ocurrioAt: '2026-12-14T15:00:00Z' });
    expect(ok.migas).toEqual([]);
    expect(ok.ruta).toBe('');
    expect(ok.ocurrioAt).toBeInstanceOf(Date);
  });
  it('acota los tamaños: demasiadas migas, textos largos o números absurdos se rechazan', () => {
    const base = { sesionId: 'sesion-1234', ocurrioAt: '2026-12-14T15:00:00Z' };
    expect(registrarCaidaPwaSchema.safeParse({ ...base, migas: Array(13).fill('a') }).success).toBe(false);
    expect(registrarCaidaPwaSchema.safeParse({ ...base, userAgent: 'a'.repeat(301) }).success).toBe(false);
    expect(registrarCaidaPwaSchema.safeParse({ ...base, jsHeapMb: -1 }).success).toBe(false);
    expect(registrarCaidaPwaSchema.safeParse({ ...base, hoja: { tipo: 'otro' } }).success).toBe(false);
  });
  it('el listado limita a 200 y usa 100 por defecto', () => {
    expect(listCaidasPwaQuerySchema.parse({}).limit).toBe(100);
    expect(listCaidasPwaQuerySchema.safeParse({ limit: 500 }).success).toBe(false);
  });
});
