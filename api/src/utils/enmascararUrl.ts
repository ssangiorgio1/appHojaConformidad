// Rutas cuyo último segmento es un token secreto (quien lo tiene puede firmar): no deben escribirse en los logs de acceso.
const RUTAS_CON_TOKEN = /(\/api\/(?:publico\/firma-transferencia|firmas-transferencia|publico\/firma-conformidad|firma-conformidad)\/)[^/?#\s]+/;

// Devuelve la URL tal cual salvo que sea una ruta con token, en cuyo caso el token se reemplaza por "***" (con o sin query).
export function enmascararUrlParaLog(url: string): string {
  return url.replace(RUTAS_CON_TOKEN, '$1***');
}
