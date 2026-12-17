// Puente con bo4: la API le avisa a bo4 de lo que pasa en la app de técnicos (una visita fallida de una unidad, un acta de retiro o
// entrega de equipo) para que lo deje en la ficha de la intervención y en la vista Actas. SOLO PARA EL TRABAJO DE bo4 (rama `bo4`): no existe en master.
//
// Reglas, para que nunca afecte a la app:
//  - Apagado salvo que BO4_PUENTE_URL y BO4_PUENTE_TOKEN estén puestos.
//  - Solo a un bo4 LOCAL (localhost / 127.0.0.1): una URL de otro lado se ignora.
//  - No espera ni bloquea: el aviso sale en segundo plano, con un timeout corto, sin reintentos.
//  - Nunca lanza: cualquier error se registra y se sigue.

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const TIMEOUT_MS = 3000;

export interface AvisoVisitaBo4 {
  referencia: string;
  tipo: string;
  tareaOdooId: number;
  subtareaOdooId: number;
  ticketOdooId: number | null;
  unidad: string;
  /** El cliente de la tarea (el nombre que tiene en Odoo). */
  clienteNombre?: string;
  tecnico: string;
  /** El día de la visita (YYYY-MM-DD). */
  fecha: string;
  motivo: string;
  // Lo que sigue lo trae el aviso desde que bo4 muestra Reprogramaciones. Todo opcional: un bo4 más viejo lo ignora. Las fechas son
  // instantes ISO (UTC) o null.
  /** pendiente_reprogramar, propuesta_pendiente, rechazada o reprogramada. */
  estado?: string;
  horaAgendada?: string | null;
  horaFinAgendada?: string | null;
  /** Llegó después de que terminó el rango agendado: no es visita fallida (sin cargo). */
  fueraDeRango?: boolean;
  /** La fecha que propone el técnico o que eligió el cliente. */
  propuestaInicio?: string | null;
  propuestaFin?: string | null;
  /** La fecha nueva, cuando coordinación reprogramó. */
  reprogramadaPara?: string | null;
  motivoRechazo?: string;
  resueltaAt?: string | null;
}

/** Lo que `avisoDeIncidencia` lee de una incidencia (SubtareaIncidencia): sirve el documento de Mongoose y un objeto plano. */
export interface IncidenciaParaBo4 {
  _id: { toString(): string };
  tipo: string;
  tareaOdooId: number;
  subtareaOdooId: number;
  ticketOdooId?: number | null;
  subtareaNombre?: string | null;
  clienteNombre?: string | null;
  fecha: string;
  motivo?: string | null;
  estado?: string | null;
  horaAgendada?: Date | null;
  horaFinAgendada?: Date | null;
  fueraDeRango?: boolean | null;
  propuestaInicio?: Date | null;
  propuestaFin?: Date | null;
  reprogramadaPara?: Date | null;
  motivoRechazo?: string | null;
  resueltaAt?: Date | null;
}

const iso = (d: Date | null | undefined): string | null => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null);

/**
 * El aviso de una incidencia tal como está AHORA. Lo usan el alta (el técnico reporta) y cada cambio de estado (coordinación acepta,
 * rechaza o reprograma): el `referencia` es siempre el de la incidencia, así bo4 actualiza lo que ya tiene en vez de duplicarlo.
 */
export function avisoDeIncidencia(inc: IncidenciaParaBo4, tecnico: string): AvisoVisitaBo4 {
  return {
    referencia: inc._id.toString(),
    tipo: inc.tipo,
    tareaOdooId: inc.tareaOdooId,
    subtareaOdooId: inc.subtareaOdooId,
    ticketOdooId: inc.ticketOdooId ?? null,
    unidad: inc.subtareaNombre ?? '',
    clienteNombre: inc.clienteNombre ?? '',
    tecnico,
    fecha: inc.fecha,
    motivo: inc.motivo ?? '',
    estado: inc.estado ?? 'pendiente_reprogramar',
    horaAgendada: iso(inc.horaAgendada),
    horaFinAgendada: iso(inc.horaFinAgendada),
    fueraDeRango: inc.fueraDeRango === true,
    propuestaInicio: iso(inc.propuestaInicio),
    propuestaFin: iso(inc.propuestaFin),
    reprogramadaPara: iso(inc.reprogramadaPara),
    motivoRechazo: inc.motivoRechazo ?? '',
    resueltaAt: iso(inc.resueltaAt),
  };
}

/** A dónde avisar, o null si el puente está apagado o la URL no es de un bo4 local. */
export function destinoBo4(entorno: NodeJS.ProcessEnv = process.env): { url: string; token: string } | null {
  const url = entorno.BO4_PUENTE_URL;
  const token = entorno.BO4_PUENTE_TOKEN;
  if (!url || !token) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' || !HOSTS_LOCALES.has(u.hostname.toLowerCase())) return null;
    return { url: u.toString(), token };
  } catch {
    return null;
  }
}

/** Manda un aviso en segundo plano: sin esperar, con timeout corto, sin reintentos y sin lanzar nunca. */
function enviar(cuerpo: Record<string, unknown>, referencia: string, entorno: NodeJS.ProcessEnv): void {
  const destino = destinoBo4(entorno);
  if (!destino) return;
  void fetch(destino.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${destino.token}` },
    body: JSON.stringify({ origen: 'panel', ...cuerpo }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
    .then((res) => {
      if (!res.ok) console.error('BO4_PUENTE_RESPUESTA', res.status, referencia);
    })
    .catch((err) => console.error('BO4_PUENTE_FALLO', referencia, err instanceof Error ? err.message : err));
}

/** Avisa de una visita fallida. Devuelve enseguida: lo que pase con el aviso no afecta a quien lo llama. */
export function avisarVisitaBo4(aviso: AvisoVisitaBo4, entorno: NodeJS.ProcessEnv = process.env): void {
  enviar({ ...aviso }, aviso.referencia, entorno);
}

/**
 * Avisa de un acta de retiro o entrega de equipo recién guardada: el documento tal cual está en Mongo, con el técnico ya resuelto
 * (nombre y correo), para que bo4 la deje en la vista Actas. `clase: 'acta'` la distingue de una visita fallida.
 */
export function avisarActaBo4(acta: Record<string, unknown>, entorno: NodeJS.ProcessEnv = process.env): void {
  enviar({ clase: 'acta', acta }, String(acta._id ?? ''), entorno);
}

/**
 * Avisa de una hoja de conformidad tal como quedó tras un cambio del técnico (se guardó PRE, se completó POST): el documento tal cual
 * está en Mongo, con el técnico ya resuelto. bo4 la guarda, la enlaza con la intervención de su tarea de Odoo y, cuando pasa a
 * completa, lo deja anotado en la ficha. `clase: 'conformidad'` la distingue de una visita fallida o un acta.
 */
export function avisarConformidadBo4(conformidad: Record<string, unknown>, entorno: NodeJS.ProcessEnv = process.env): void {
  enviar({ clase: 'conformidad', conformidad }, String(conformidad._id ?? ''), entorno);
}
