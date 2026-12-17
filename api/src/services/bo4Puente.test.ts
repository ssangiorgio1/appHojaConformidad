import { describe, expect, it, vi } from 'vitest';
import { avisarActaBo4, avisarVisitaBo4, avisoDeIncidencia, destinoBo4 } from './bo4Puente.js';

const aviso = { referencia: 'abc', tipo: 'no_encontrada', tareaOdooId: 1, subtareaOdooId: 2, ticketOdooId: null, unidad: 'AB123CD', tecnico: 'Ana', fecha: '2026-11-26', motivo: 'No estaba' };

describe('destinoBo4', () => {
  it('apagado sin URL o sin token', () => {
    expect(destinoBo4({})).toBeNull();
    expect(destinoBo4({ BO4_PUENTE_URL: 'http://localhost:3002/api/panel/eventos' })).toBeNull();
    expect(destinoBo4({ BO4_PUENTE_TOKEN: 't' })).toBeNull();
  });

  it('solo a un bo4 local', () => {
    expect(destinoBo4({ BO4_PUENTE_URL: 'http://localhost:3002/api/panel/eventos', BO4_PUENTE_TOKEN: 't' })?.token).toBe('t');
    expect(destinoBo4({ BO4_PUENTE_URL: 'http://127.0.0.1:3002/x', BO4_PUENTE_TOKEN: 't' })).not.toBeNull();
    expect(destinoBo4({ BO4_PUENTE_URL: 'https://bo4.wara.dev/api/panel/eventos', BO4_PUENTE_TOKEN: 't' })).toBeNull();
    expect(destinoBo4({ BO4_PUENTE_URL: 'http://192.168.0.5:3002/x', BO4_PUENTE_TOKEN: 't' })).toBeNull();
    expect(destinoBo4({ BO4_PUENTE_URL: 'no es una url', BO4_PUENTE_TOKEN: 't' })).toBeNull();
  });
});

describe('avisarVisitaBo4', () => {
  it('apagado no hace ninguna llamada', () => {
    const f = vi.spyOn(globalThis, 'fetch');
    avisarVisitaBo4(aviso, {});
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });

  it('manda el aviso con el token y devuelve enseguida', () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    avisarVisitaBo4(aviso, { BO4_PUENTE_URL: 'http://localhost:3002/api/panel/eventos', BO4_PUENTE_TOKEN: 'tok' });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe('http://localhost:3002/api/panel/eventos');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(String(init?.body))).toMatchObject({ origen: 'panel', referencia: 'abc', subtareaOdooId: 2 });
    f.mockRestore();
  });

  it('si bo4 está caído no lanza ni afecta a quien llama', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    expect(() => avisarVisitaBo4(aviso, { BO4_PUENTE_URL: 'http://localhost:3002/x', BO4_PUENTE_TOKEN: 't' })).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(err).toHaveBeenCalled();
    f.mockRestore();
    err.mockRestore();
  });
});

describe('avisarActaBo4', () => {
  it('apagado no hace ninguna llamada', () => {
    const f = vi.spyOn(globalThis, 'fetch');
    avisarActaBo4({ _id: 'a1' }, {});
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });

  it('manda el acta marcada como tal, con el token', () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    avisarActaBo4({ _id: 'a1', modalidad: 'entrega' }, { BO4_PUENTE_URL: 'http://localhost:3002/api/panel/eventos', BO4_PUENTE_TOKEN: 'tok' });
    const [, init] = f.mock.calls[0];
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(String(init?.body))).toEqual({ origen: 'panel', clase: 'acta', acta: { _id: 'a1', modalidad: 'entrega' } });
    f.mockRestore();
  });

  it('a un bo4 que no es local no manda nada', () => {
    const f = vi.spyOn(globalThis, 'fetch');
    avisarActaBo4({ _id: 'a1' }, { BO4_PUENTE_URL: 'https://bo4.wara.dev/x', BO4_PUENTE_TOKEN: 't' });
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
});

describe('avisoDeIncidencia', () => {
  const base = { _id: { toString: () => 'abc123' }, tipo: 'no_encontrada', tareaOdooId: 10, subtareaOdooId: 11, fecha: '2026-11-30' };

  it('un alta sin estado ni fechas: pendiente de reprogramar y todo lo demás vacío', () => {
    expect(avisoDeIncidencia(base, 'Ana')).toEqual({
      referencia: 'abc123', tipo: 'no_encontrada', tareaOdooId: 10, subtareaOdooId: 11, ticketOdooId: null, unidad: '', clienteNombre: '', tecnico: 'Ana', fecha: '2026-11-30', motivo: '',
      estado: 'pendiente_reprogramar', horaAgendada: null, horaFinAgendada: null, fueraDeRango: false, propuestaInicio: null, propuestaFin: null,
      reprogramadaPara: null, motivoRechazo: '', resueltaAt: null,
    });
  });

  it('una reprogramada trae la fecha nueva, cuándo se resolvió y el rango agendado, en ISO', () => {
    const a = avisoDeIncidencia({
      ...base, estado: 'reprogramada', subtareaNombre: 'AB123CD', clienteNombre: 'Cliente Demo', ticketOdooId: 7, motivo: 'No estaban', fueraDeRango: true,
      horaAgendada: new Date('2026-11-30T12:00:00Z'), horaFinAgendada: new Date('2026-11-30T13:00:00Z'),
      reprogramadaPara: new Date('2026-12-03T15:00:00Z'), resueltaAt: new Date('2026-11-30T18:00:00Z'),
    }, 'Ana');
    expect(a).toMatchObject({
      estado: 'reprogramada', unidad: 'AB123CD', clienteNombre: 'Cliente Demo', ticketOdooId: 7, motivo: 'No estaban', fueraDeRango: true,
      horaAgendada: '2026-11-30T12:00:00.000Z', horaFinAgendada: '2026-11-30T13:00:00.000Z', reprogramadaPara: '2026-12-03T15:00:00.000Z', resueltaAt: '2026-11-30T18:00:00.000Z',
    });
  });

  it('una propuesta rechazada trae la propuesta y el motivo del rechazo', () => {
    const a = avisoDeIncidencia({
      ...base, tipo: 'reprogramado_cliente', estado: 'rechazada', propuestaInicio: new Date('2026-12-01T10:00:00Z'), propuestaFin: new Date('2026-12-01T11:00:00Z'), motivoRechazo: 'Ese día no hay técnico',
    }, 'Ana');
    expect(a).toMatchObject({ estado: 'rechazada', propuestaInicio: '2026-12-01T10:00:00.000Z', propuestaFin: '2026-12-01T11:00:00.000Z', motivoRechazo: 'Ese día no hay técnico' });
  });

  it('una fecha inválida no rompe: queda en null', () => {
    expect(avisoDeIncidencia({ ...base, reprogramadaPara: new Date('no es una fecha') }, 'Ana').reprogramadaPara).toBeNull();
  });

  it('se manda con el mismo formato por el puente, así bo4 puede actualizar por referencia', () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    avisarVisitaBo4(avisoDeIncidencia({ ...base, estado: 'reprogramada', reprogramadaPara: new Date('2026-12-03T15:00:00Z') }, 'Ana'), { BO4_PUENTE_URL: 'http://localhost:3002/api/panel/eventos', BO4_PUENTE_TOKEN: 'tok' });
    expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toMatchObject({ origen: 'panel', referencia: 'abc123', estado: 'reprogramada', reprogramadaPara: '2026-12-03T15:00:00.000Z' });
    f.mockRestore();
  });
});
