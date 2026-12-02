import { describe, expect, it } from 'vitest';
import { buildPrintHtml, newRecord, type PrintableConformidad } from '@wara/shared';

// Firma del cliente por link: el PDF la muestra igual que una firma hecha en el lugar y aclara que fue a distancia.
function hoja(post: Partial<NonNullable<PrintableConformidad['post']['firma']>>, pre: Partial<NonNullable<PrintableConformidad['pre']['firma']>> = {}): PrintableConformidad {
  const r = newRecord('x', new Date('2026-12-01T10:00:00Z'));
  return {
    ...r,
    tipoServicio: 'instalacion',
    numero: 'N-3',
    cliente: 'Cliente SA',
    matricula: 'AB 123 CD',
    pre: { ...r.pre, firma: { url: 'https://r2.example/pre.png', nombreFirmante: 'Ana Pérez', ...pre } },
    post: { ...r.post, firma: { url: 'https://r2.example/post.png', nombreFirmante: 'Fernando Correa', dniFirmante: '30123456', cargoFirmante: 'Encargado', satisfaccion: 'satisfecho', ...post } },
  } as PrintableConformidad;
}

describe('PDF: firma del cliente por link', () => {
  it('la firma por link sale como cualquier otra (la aclaración de que fue por link queda en el panel) y sigue mostrando quién firmó', async () => {
    const html = await buildPrintHtml(hoja({ remota: { via: 'link' }, firmedAt: '2026-12-01T17:32:00Z' }));
    expect(html).not.toContain('Firmada a distancia');
    expect(html).toContain('Fernando Correa');
    expect(html).toContain('DNI 30123456');
    expect(html).toContain('https://r2.example/post.png');
  });

  it('también en el PRE', async () => {
    const html = await buildPrintHtml(hoja({}, { remota: { via: 'link' }, firmedAt: '2026-12-01T13:05:00Z' }));
    expect(html).not.toContain('Firmada a distancia');
    expect(html).toContain('https://r2.example/pre.png');
  });

});

describe('PDF: firma pedida por link que no llegó', () => {
  it('si el link venció sin firma, el recuadro lo aclara', async () => {
    const html = await buildPrintHtml(hoja({ url: undefined, nombreFirmante: undefined, linkVencido: { venceAt: '2026-12-01T17:00:00Z' } }));
    expect(html).toContain('Se envió el link de la firma pero expiró por inactividad');
  });

  it('con el link en espera, el recuadro dice que la firma está pendiente', async () => {
    const html = await buildPrintHtml(hoja({ url: undefined, nombreFirmante: undefined, linkEnEspera: true }));
    expect(html).toContain('Firma pendiente: enviada por link al cliente');
  });
});
