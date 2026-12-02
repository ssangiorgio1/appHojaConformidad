import { describe, expect, it } from 'vitest';
import { env } from '../config/env.js';
import { patchConformidadSchema } from './conformidad.schema.js';

// La PWA manda la firma pedida por link con estas marcas: el servidor las acepta (si no, la hoja no se podría cerrar sin esperar al cliente).
describe('patch de una conformidad con la firma pedida por link', () => {
  it('acepta "en espera" y "link vencido" en la firma del POST', () => {
    const r = patchConformidadSchema.parse({ post: { firma: { linkEnEspera: true } } });
    expect(r.post?.firma).toMatchObject({ linkEnEspera: true });
    const v = patchConformidadSchema.parse({ post: { firma: { linkVencido: { venceAt: '2026-12-01T17:00:00.000Z' } } } });
    expect(v.post?.firma?.linkVencido?.venceAt).toBeInstanceOf(Date);
  });

  it('acepta la firma hecha por link, con su marca', () => {
    const r = patchConformidadSchema.parse({ pre: { firma: { url: `${env.R2_PUBLIC_BASE_URL.split('/').filter(Boolean).length ? env.R2_PUBLIC_BASE_URL.replace(/\/+$/, '') : ''}/firmas/x.png`, remota: { via: 'link' }, nombreFirmante: 'Ana' } } });
    expect(r.pre?.firma?.remota).toEqual({ via: 'link' });
  });
});
