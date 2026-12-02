import { VisionbloError } from '../config/visionblo.js';
import { refrescarFlota } from './flota.service.js';

// Actualiza solo la copia de la flota (patente → equipo) mientras la cookie de bo3 esté viva. Así, cuando la cookie venza, las
// patentes de unidades recientes ya están guardadas y se siguen resolviendo (ver buscarEquipos). Cada pasada pega a bo3 con la
// cookie, así que además la mantiene activa. Es un temporizador del proceso: apagado por defecto (FLOTA_REFRESCO_AUTO_MINUTOS).
// Si hay dos procesos con el mismo Mongo (Render y el servidor del laboratorio) conviene prenderlo en uno solo.

export const MIN_MINUTOS_REFRESCO = 15;
const PRIMER_REFRESCO_MS = 60_000;

type Refrescar = typeof refrescarFlota;

export interface RefrescoAuto {
  detener: () => void;
}

export function iniciarRefrescoAutomaticoFlota(
  minutos: number,
  refrescar: Refrescar = refrescarFlota,
  log: Pick<Console, 'log' | 'warn'> = console,
): RefrescoAuto | null {
  if (!minutos || minutos <= 0) return null;
  const cadaMs = Math.max(minutos, MIN_MINUTOS_REFRESCO) * 60_000;

  async function pasada() {
    try {
      const r = await refrescar();
      if ('cooldown' in r) return; // se refrescó hace poco (botón del panel): no hace falta repetir
      log.log(`FLOTA_REFRESCO_AUTO ok: ${r.unidades} unidades, ${r.escritas} escritas, ${r.eliminadas} eliminadas`);
    } catch (err) {
      // Cookie vencida o bo3 caído: se avisa en el log y se reintenta en la próxima pasada. La copia guardada sigue sirviendo.
      const codigo = err instanceof VisionbloError ? err.code : 'ERROR';
      log.warn(`FLOTA_REFRESCO_AUTO_FAILED ${codigo}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const primero = setTimeout(pasada, PRIMER_REFRESCO_MS);
  const periodico = setInterval(pasada, cadaMs);
  primero.unref();
  periodico.unref();
  return {
    detener: () => {
      clearTimeout(primero);
      clearInterval(periodico);
    },
  };
}
