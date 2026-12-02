import { describe, expect, it } from 'vitest';
import { buildRetiroEquipoHtml, type RetiroEquipoPdfData } from './retiroEquipoPdf.js';

const base: RetiroEquipoPdfData = {
  subtareaNombre: 'AD880CC',
  clienteNombre: 'Millan <S.A.>',
  ticketNumero: 39522,
  tecnicoNombre: 'Renzo',
  modalidad: 'entrega',
  fechaHora: new Date('2026-10-07T20:35:00Z'),
  equipo: { numero: '2006670', imei: '868817044905212', estado: 'completo' },
  adicionales: [
    { nombre: 'BP', recibido: true },
    { nombre: 'RFID', recibido: false },
  ],
  entrega: { nombre: 'Juan', telefono: '261 6595787' },
};

describe('buildRetiroEquipoHtml', () => {
  // El acta se adjunta al ticket y la ve el cliente: que el equipo se reinstale en otra unidad es un dato interno de la app.
  it('el acta no menciona que el equipo se instala en otra unidad', () => {
    const html = buildRetiroEquipoHtml({ ...base, reinstalaEnOtraUnidad: true } as RetiroEquipoPdfData);
    expect(html).not.toContain('otra unidad');
    expect(html).not.toContain('cambio de unidad');
  });
  it('lleva la patente, el ticket y escapa el HTML', () => {
    const html = buildRetiroEquipoHtml(base);
    expect(html).toContain('AD880CC');
    expect(html).toContain('#39522');
    expect(html).toContain('Millan &lt;S.A.&gt;');
    expect(html).not.toContain('<S.A.>');
  });
  it('separa adicionales recibidos y faltantes', () => {
    const html = buildRetiroEquipoHtml(base);
    expect(html).toContain('Recibidos');
    expect(html).toContain('Faltantes');
    expect(html).toContain('RFID');
  });
  it('el texto cambia según la modalidad', () => {
    expect(buildRetiroEquipoHtml(base)).toContain('en mano');
    expect(buildRetiroEquipoHtml({ ...base, modalidad: 'deja_para_retirar', entrega: { lugar: 'Portería' } })).toContain('dejó el equipo entregado');
  });
  it('el título dice retiro o entrega según la modalidad, sin barra intermedia', () => {
    const retiro = buildRetiroEquipoHtml(base);
    expect(retiro).toContain('Acta de retiro de equipo');
    expect(retiro).not.toContain('retiro / entrega');
    const entrega = buildRetiroEquipoHtml({ ...base, modalidad: 'deja_para_retirar', entrega: { lugar: 'Portería' } });
    expect(entrega).toContain('Acta de entrega de equipo');
    expect(entrega).not.toContain('retiro / entrega');
  });
  it('con el equipo extraviado, lo que cuenta el técnico es interno: el PDF del cliente no lo lleva', () => {
    const html = buildRetiroEquipoHtml({ ...base, equipoExtraviado: true, observaciones: 'dice que lo sacó un mecánico' });
    expect(html).toContain('El equipo no se encontró');
    expect(html).not.toContain('dice que lo sacó un mecánico');
    expect(html).not.toContain('Observaciones');
  });
  it('en un retiro normal las observaciones sí salen en el PDF', () => {
    expect(buildRetiroEquipoHtml({ ...base, observaciones: 'Faltaba el precinto' })).toContain('Faltaba el precinto');
  });
  it('sin firma muestra el motivo', () => {
    const html = buildRetiroEquipoHtml({ ...base, firma: { motivo: 'No había nadie' } });
    expect(html).toContain('Sin persona para firmar');
    expect(html).toContain('No había nadie');
  });
  it('con firma muestra la imagen', () => {
    expect(buildRetiroEquipoHtml({ ...base, firma: { url: 'https://r2.test/f.png', nombreFirmante: 'Juan' } })).toContain('class="firma"');
  });
  it('incluye las fotos del equipo si hay', () => {
    const html = buildRetiroEquipoHtml({ ...base, fotos: [{ url: 'https://r2.example/a.jpg' }] });
    expect(html).toContain('<h2>Fotos</h2>');
    expect(html).toContain('https://r2.example/a.jpg');
    expect(buildRetiroEquipoHtml(base)).not.toContain('<h2>Fotos</h2>');
  });
  it('lista los equipos extra', () => {
    const html = buildRetiroEquipoHtml({ ...base, equiposExtra: [{ numero: '999', imei: '123456' }] });
    expect(html).toContain('Equipo 2 N°');
    expect(html).toContain('123456');
  });
});
