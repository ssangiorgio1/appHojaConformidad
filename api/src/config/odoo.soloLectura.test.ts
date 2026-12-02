import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const envMock = vi.hoisted(() => ({
  env: { ODOO_URL: 'https://odoo.test', ODOO_DB: 'db', ODOO_EMAIL: 'api@test', ODOO_API_KEY: 'k', ODOO_SOLO_LECTURA: true },
}));
vi.mock('./env.js', () => envMock);

import { asegurarLectura, executeKw, executeKwAsCredentials, METODOS_DE_LECTURA } from './odoo.js';

describe('ODOO_SOLO_LECTURA', () => {
  it('deja pasar los métodos de lectura', () => {
    for (const m of ['read', 'search', 'search_read', 'search_count', 'fields_get', 'name_get', 'name_search', 'read_group', 'check_access_rights']) {
      expect(() => asegurarLectura('project.task', m, true)).not.toThrow();
    }
  });

  it('frena cualquier método que no sea de lectura', () => {
    for (const m of ['create', 'write', 'unlink', 'copy', 'message_post', 'action_assign', 'button_confirm', 'execute', 'cualquier_cosa_nueva']) {
      expect(() => asegurarLectura('helpdesk.ticket', m, true)).toThrow(/solo lectura.*helpdesk\.ticket\.\w+/);
    }
  });

  it('apagado, no frena nada', () => {
    expect(() => asegurarLectura('helpdesk.ticket', 'write', false)).not.toThrow();
  });

  it('la lista de permitidos no incluye nada que escriba', () => {
    for (const m of METODOS_DE_LECTURA) expect(m).not.toMatch(/create|write|unlink|post|action|button|copy|set_/);
  });
});

describe('executeKw con la API en solo lectura', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    envMock.env.ODOO_SOLO_LECTURA = true;
    fetchMock.mockReset();
    // authenticate → uid 7; execute_kw → []
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
      const { params } = JSON.parse(init.body);
      const result = params.method === 'authenticate' ? 7 : [];
      return { status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result }) };
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('una escritura falla ANTES de salir hacia Odoo (ni siquiera se autentica)', async () => {
    await expect(executeKw('helpdesk.ticket', 'message_post', [[1]], { body: 'x' })).rejects.toThrow('solo lectura');
    await expect(executeKwAsCredentials('l', 'p', 'project.task', 'write', [[1], { name: 'x' }])).rejects.toThrow('solo lectura');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('una lectura sí sale hacia Odoo', async () => {
    await expect(executeKw('project.task', 'search_read', [[]], { fields: ['name'] })).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('con el interruptor apagado una escritura sale (comportamiento de siempre)', async () => {
    envMock.env.ODOO_SOLO_LECTURA = false;
    await expect(executeKw('project.task', 'write', [[1], { name: 'x' }])).resolves.toEqual([]);
  });
});
