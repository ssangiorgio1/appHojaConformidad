import { describe, expect, it } from 'vitest';
import { enmascararUrlParaLog } from './enmascararUrl.js';

const TOKEN = 'abc123SECRETtoken_-XYZ';

describe('enmascararUrlParaLog', () => {
  it('oculta el token de las 4 rutas de firma, con y sin query', () => {
    const rutas = [
      '/api/publico/firma-transferencia',
      '/api/firmas-transferencia',
      '/api/publico/firma-conformidad',
      '/api/firma-conformidad',
    ];
    for (const ruta of rutas) {
      for (const sufijo of ['', '?x=1', '/firmar', '/firmar?x=1']) {
        const out = enmascararUrlParaLog(`${ruta}/${TOKEN}${sufijo}`);
        expect(out).not.toContain(TOKEN);
        expect(out).toBe(`${ruta}/***${sufijo}`);
      }
    }
  });

  it('no altera otras rutas', () => {
    for (const url of ['/health', '/api/conformidades/abc123', '/api/firma-conformidad', '/api/firma-conformidad?x=1', '/api/calendar/tasks/12/notes?ticketId=3']) {
      expect(enmascararUrlParaLog(url)).toBe(url);
    }
  });
});
