import { ACCION_ELEMENTO_LABELS, EQUIP_ITEM_PHOTO_LABEL, detalleElementoTexto } from '@wara/shared';
import type { FilaExport, HojaExport } from './conformidadesExport.service.js';

// Excel "Trabajos del técnico" por período (panel → Reportes de técnicos). Una sola hoja con tres tablas una debajo de la otra:
//   1) los trabajos hechos (una fila por hoja de conformidad),
//   2) las visitas fallidas y reprogramaciones (SubtareaIncidencia),
//   3) los retiros / entregas de equipo (RetiroEquipo).
// Es el mismo criterio del script mensual (api/scripts/exportarTrabajosMensual.*), pero con rango libre de fechas:
//   - Cada hoja pertenece al día de su inicio; los servicios de MADRUGADA (00:00 a 05:59) cuentan como del día anterior (un servicio de las 02:00
//     del 1/12 entra en un período que termina el 30/11, y uno de las 02:00 del primer día del período queda afuera, en el día anterior).
//   - Entra al Excel de un técnico la hoja que fue su PRE, su POST o donde figura como instalador. Sin borradores de PRE ni hojas borradas.
//   - Una incidencia de una unidad que ESE MISMO DÍA tiene hoja de conformidad no es una visita fallida (el servicio se hizo): se descarta.

export interface TablaExport {
  titulo: string;
  encabezados: string[];
  filas: FilaExport[];
}
export interface HojaConSecciones extends HojaExport {
  secciones: TablaExport[];
}

export interface EquipoParaTrabajos {
  modelo?: string | null;
  imei?: string | null;
  modeloInstalado?: string | null;
  imeiInstalado?: string | null;
  controlOdometro?: string | null;
  controlHorometro?: string | null;
  equipoRetiradoSinSerie?: string | null;
  elementosRetirados?: string | null;
  [clave: string]: unknown;
}

export interface ConformidadParaTrabajos {
  _id?: unknown;
  codigoActa?: string | null;
  fecha: string;
  hora?: string | null;
  status?: string | null;
  cliente?: string | null;
  matricula?: string | null;
  tipoUnidad?: string | null;
  tipoServicio?: string | null;
  motivoIntervencion?: string | null;
  cambioEquipoRazon?: string | null;
  motivoIntervencionDetalle?: string | null;
  actualizacionSobre?: string | null;
  actualizacionNumero?: string | null;
  equipo?: EquipoParaTrabajos | null;
  elementosIntervenidos?: Record<string, string> | null;
  elementosIntervenidosDetalle?: Record<string, unknown> | null;
  cambioUnidad?: { rol?: string | null; parejaId?: unknown } | null;
  pre?: { observaciones?: string | null } | null;
  post?: { observaciones?: string | null } | null;
  ubicacionEquipo?: string | null;
  unidadNoRevisable?: { motivo?: string; detalle?: string } | null;
  extravioEquipo?: { detalle?: string } | null;
  tecnicoId?: unknown;
  tecnicoIdPost?: unknown;
  instalador?: string | null;
  ticketOdoo?: { numero?: string | null } | null;
  subtareaOdoo?: { id?: number | null; mergedTaskIds?: number[] | null } | null;
}

export interface IncidenciaParaTrabajos {
  fecha: string;
  clienteNombre?: string | null;
  subtareaNombre?: string | null;
  subtareaOdooId?: number | null;
  ticketOdooId?: number | null;
  tipo?: string | null;
  estado?: string | null;
  motivo?: string | null;
  motivoCancelacion?: string | null;
  reprogramadaPara?: Date | string | null;
}

export interface RetiroParaTrabajos {
  fecha: string;
  clienteNombre?: string | null;
  subtareaNombre?: string | null;
  ticketOdooId?: number | null;
  modalidad?: string | null;
  equipo?: { numero?: string | null; imei?: string | null; estado?: string | null } | null;
  equiposExtra?: Array<{ numero?: string | null; imei?: string | null }> | null;
  adicionales?: Array<{ nombre: string; recibido: boolean }> | null;
  entrega?: { nombre?: string | null; telefono?: string | null; lugar?: string | null } | null;
  observaciones?: string | null;
  equipoExtraviado?: boolean | null;
}

export const ENCABEZADOS_TRABAJOS = [
  'Fecha',
  'Nombre del cliente',
  'Patente',
  'Unidad',
  'Tipo de servicio',
  'Equipo instalado (N°)',
  'IMEI instalado',
  'Equipo retirado / desinstalado (N°)',
  'Odómetro / horómetro',
  'Acta',
  'Ticket',
  'Observaciones',
];
export const ENCABEZADOS_FALLIDAS = ['Fecha', 'Nombre del cliente', 'Patente', 'Unidad', 'Tipo de visita', 'Estado', 'Reprogramada para', 'Ticket', 'Motivo'];
export const ENCABEZADOS_RETIROS = ['Fecha', 'Nombre del cliente', 'Unidad', 'Ticket', 'Modalidad', 'Equipos (N° / IMEI)', 'Estado del equipo', 'Adicionales', 'Entrega / lugar', 'Observaciones'];

const RAZON: Record<string, string> = {
  equipo_danado: ' (equipo dañado)',
  pantalla_danada: ' (pantalla dañada)',
  actualizacion_4g: ' (3G a 4G)',
  gps_a_pantalla: ' (GPS a Pantalla)',
  pantalla_a_gps: ' (Pantalla a GPS)',
  orden_interna: ' (orden interna)',
};
const MOTIVO: Record<string, string | null> = {
  reparacion_equipo: 'reparación de equipo',
  reinicio_manual: 'revisión y reinicio manual',
  actualizacion_firmware: 'actualización de firmware',
  revisar_ramales: 'revisión de ramales / cableado',
  cambio_sensor_modulo: 'cambio o reparación de sensor / módulo',
  otro: null,
};
const TIPO_VISITA: Record<string, string> = {
  no_encontrada: 'Visita fallida – unidad no encontrada',
  pre_cancelado: 'Visita fallida – PRE cancelado',
  llegada_tarde: 'Reprogramada – llegada tarde (sin cargo)',
  requiere_otro_tecnico: 'Derivada a otro técnico',
  reprogramado_cliente: 'Visita fallida – reprogramada a pedido del cliente',
};
const ESTADO_VISITA: Record<string, string> = {
  pendiente_reprogramar: 'Pendiente de reprogramar',
  propuesta_pendiente: 'Propuesta pendiente',
  rechazada: 'Propuesta rechazada',
  reprogramada: 'Reprogramada',
  cancelada: 'Cancelada',
};
const ESTADO_EQUIPO: Record<string, string> = { completo: 'Completo', danado: 'Dañado', incompleto: 'Incompleto' };
const TRIVIAL = /^(sin (observaciones|novedades?|novedad)|son observaciones|sin obs\.?)\s*\.?$/i;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function limpiar(t: string | null | undefined): string | null {
  const s = (t ?? '').replace(/\s+/g, ' ').trim();
  return !s || TRIVIAL.test(s) ? null : s;
}
const punt = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

export function fechaDdMmAaaa(f: string): string {
  return `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
}

// Fecha de calendario del turno: la hora de inicio corrida 6 h atrás, así la madrugada cae en el día anterior.
export function diaDeTurno(fecha: string, hora: string | null | undefined): string {
  const [h, m] = (hora || '12:00').split(':').map(Number);
  const d = new Date(Date.UTC(+fecha.slice(0, 4), +fecha.slice(5, 7) - 1, +fecha.slice(8, 10), h ?? 12, m ?? 0));
  d.setUTCHours(d.getUTCHours() - 6);
  return d.toISOString().slice(0, 10);
}
export const esMadrugada = (hora: string | null | undefined) => (Number((hora || '12:00').split(':')[0]) || 12) < 6;

// Separa "AB 123 CD  N° INTERNO 02" en patente y resto (nombre/n° interno de la unidad).
export function splitUnidad(mat: string | null | undefined): { patente: string | null; unidad: string | null } {
  const s = (mat ?? '').toUpperCase();
  let raw: string | null = null;
  let pat: string | null = null;
  let m = /(?<![A-Z0-9])([A-Z]{2})\s?(\d{3})\s?([A-Z]{2})(?![A-Z0-9])/.exec(s);
  if (m) {
    raw = m[0];
    pat = `${m[1]} ${m[2]} ${m[3]}`;
  } else if ((m = /(?<![A-Z0-9])([A-Z]{3})\s?(\d{3})(?![A-Z0-9])/.exec(s))) {
    raw = m[0];
    pat = `${m[1]} ${m[2]}`;
  }
  if (pat && raw) {
    const resto = s
      .replace(raw, ' ')
      .replace(/\bPATENTE\b/g, ' ')
      .replace(/[\s\-–]+/g, ' ')
      .trim()
      .replace(/^-+|-+$/g, '')
      .replace(/^M(?=\d{3}-)/, '');
    return { patente: pat, unidad: resto || null };
  }
  return { patente: null, unidad: (mat ?? '').trim() || null };
}

function fmtNum(v: string | null | undefined): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const [ent, dec] = s.split('.');
    return String(Number(ent)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? `,${dec}` : '');
  }
  return s;
}

function odometro(h: ConformidadParaTrabajos): string | null {
  const e = h.equipo ?? {};
  const hs = (e.controlHorometro ?? '').trim();
  const o = (e.controlOdometro ?? '').trim();
  if (hs) {
    const n = fmtNum(hs)!;
    return /^[\d.,]+$/.test(n) ? `${n} hs` : n;
  }
  if (!o) return null;
  const n = fmtNum(o)!;
  if (!/^[\d.,]+$/.test(n)) return n;
  return h.tipoUnidad === 'otro_equipo' ? `${n} hs` : `${n} km`;
}

function etiquetaItem(k: string, e: Record<string, unknown>): string {
  const cant = String(e[`${k}Cantidad`] ?? '').trim();
  return (EQUIP_ITEM_PHOTO_LABEL[k] ?? k) + (cant ? ` x${cant}` : '');
}

export interface FilaTrabajo {
  fila: FilaExport;
  orden: string;
  madrugada: boolean;
  aConfirmar: boolean;
}

export function filaDeTrabajo(
  h: ConformidadParaTrabajos,
  pareja: { codigoActa?: string | null; fecha: string } | undefined,
  nombreDe: (id: unknown) => string,
): FilaTrabajo {
  const e = (h.equipo ?? {}) as Record<string, unknown> & EquipoParaTrabajos;
  const t = h.tipoServicio ?? 'instalacion';
  const cu = h.cambioUnidad?.rol ?? null;
  const instalados = Object.keys(EQUIP_ITEM_PHOTO_LABEL)
    .filter((k) => e[k] && !k.endsWith('Cantidad'))
    .map((k) => etiquetaItem(k, e));
  const retirados = String(e.elementosRetirados ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => EQUIP_ITEM_PHOTO_LABEL[k])
    .map((k) => EQUIP_ITEM_PHOTO_LABEL[k]!);
  const intervenidos = Object.entries(h.elementosIntervenidos ?? {}).map(([k, accion]) => {
    const det = detalleElementoTexto(accion as never, h.elementosIntervenidosDetalle?.[k] as never);
    return `${EQUIP_ITEM_PHOTO_LABEL[k] ?? k}: ${ACCION_ELEMENTO_LABELS[accion as keyof typeof ACCION_ELEMENTO_LABELS] ?? accion}${det ? ` (${det})` : ''}`;
  });
  const modelo = e.modelo ?? '';
  const imei = e.imei ?? '';
  const obs: string[] = [];
  let aConfirmar = false;
  let tipo: string;
  let instN: string | null = null;
  let instImei: string | null = null;
  let ret: string | null = null;
  const { patente, unidad } = splitUnidad(h.matricula);

  if (t === 'instalacion') {
    tipo = 'Instalación';
    instN = modelo || null;
    instImei = imei || null;
    if (instalados.length) obs.push(`Elementos instalados: ${instalados.join(', ')}.`);
    if (h.status !== 'completo') {
      tipo += ' – SIN TERMINAR';
      obs.push('Sin POST en la app (la hoja quedó pendiente de POST).');
      aConfirmar = true;
    }
  } else if (t === 'desinstalacion') {
    tipo = 'Desinstalación';
    ret = modelo || null;
    if (retirados.length) obs.push(`Elementos adicionales retirados: ${retirados.join(', ')}.`);
    if (e.equipoRetiradoSinSerie) obs.push(`Retirado sin N° de serie: ${e.equipoRetiradoSinSerie}.`);
  } else if (t === 'cambio_unidad') {
    if (cu === 'origen') {
      tipo = 'Cambio de unidad – retiro en origen';
      ret = modelo || null;
      if (retirados.length) obs.push(`Elementos adicionales retirados: ${retirados.join(', ')}.`);
    } else {
      tipo = 'Cambio de unidad – instalación en destino';
      instN = modelo || null;
      instImei = imei || null;
      if (instalados.length) obs.push(`Elementos instalados: ${instalados.join(', ')}.`);
    }
    if (pareja) obs.push(`Vinculada al acta ${cu === 'origen' ? 'de destino' : 'de origen'} ${pareja.codigoActa ?? ''} (${fechaDdMmAaaa(pareja.fecha)}).`);
  } else {
    // reparación / cambio de equipo
    if (h.motivoIntervencion === 'cambio_equipo' || e.modeloInstalado) {
      tipo = `Intervención – cambio de equipo${RAZON[h.cambioEquipoRazon ?? ''] ?? ''}`;
      ret = modelo || null;
      instN = e.modeloInstalado || null;
      instImei = e.imeiInstalado || null;
    } else {
      const et = MOTIVO[h.motivoIntervencion ?? ''];
      tipo = `Intervención${et ? ` – ${et}` : ''}`;
      if (h.motivoIntervencion === 'actualizacion_firmware' && h.actualizacionSobre) tipo += ` (${h.actualizacionSobre})`;
      if (modelo) obs.push(`No se cambió el equipo GPS: el de la unidad es ${modelo}${imei ? ` (IMEI ${imei})` : ''}.`);
    }
    if (h.actualizacionNumero) obs.push(`N° de la pantalla actualizada: ${h.actualizacionNumero}.`);
    if (intervenidos.length) obs.push(`Elementos reemplazados/reparados: ${intervenidos.join('; ')}.`);
    if (instalados.length) obs.push(`Elementos instalados: ${instalados.join(', ')}.`);
    const det = limpiar(h.motivoIntervencionDetalle);
    if (det) obs.push(`Diagnóstico: ${punt(det)}`);
  }
  if (h.unidadNoRevisable) {
    const u = h.unidadNoRevisable;
    obs.push(`Unidad no revisable (checklist omitido): ${u.motivo ?? ''}${u.detalle ? ` – ${u.detalle}` : ''}.`);
  }
  if (h.extravioEquipo) {
    obs.push(`Equipo extraviado: ${h.extravioEquipo.detalle ?? ''}.`);
    aConfirmar = true;
  }
  let pre = limpiar(h.pre?.observaciones);
  const post = limpiar(h.post?.observaciones);
  if (post && pre && post.toLowerCase() === pre.toLowerCase()) pre = null;
  if (pre) obs.push(`PRE: ${punt(pre)}`);
  if (post) obs.push(`POST: ${punt(post)}`);
  if ((h.ubicacionEquipo ?? '').trim()) obs.push(`Ubicación del equipo: ${(h.ubicacionEquipo ?? '').trim()}.`);
  const tecPre = nombreDe(h.tecnicoId) || h.instalador || '';
  const tecPost = h.tecnicoIdPost ? nombreDe(h.tecnicoIdPost) : '';
  if (tecPost && tecPost !== tecPre) obs.push(`PRE: ${tecPre}; POST cerrado por ${tecPost}.`);
  const madrugada = esMadrugada(h.hora);
  if (madrugada) obs.push(`Madrugada: hecho el ${fechaDdMmAaaa(h.fecha)} a las ${h.hora}; cuenta como servicio del día anterior.`);

  return {
    orden: `${h.fecha} ${h.hora ?? ''}`,
    madrugada,
    aConfirmar,
    fila: [
      fechaDdMmAaaa(h.fecha),
      h.cliente ?? '',
      patente ?? '',
      unidad ?? '',
      tipo,
      instN ?? '',
      instImei ?? '',
      ret ?? '',
      odometro(h) ?? '',
      h.codigoActa ?? '',
      h.ticketOdoo?.numero ?? '',
      obs.join(' '),
    ],
  };
}

export function filaDeFallida(i: IncidenciaParaTrabajos): FilaExport {
  const { patente, unidad } = splitUnidad(i.subtareaNombre);
  const rp = i.reprogramadaPara ? new Date(i.reprogramadaPara) : null;
  const motivo = (i.motivo ?? '') + (i.motivoCancelacion ? ` Cancelada: ${i.motivoCancelacion}` : '');
  return [
    fechaDdMmAaaa(i.fecha),
    i.clienteNombre ?? '',
    patente ?? '',
    patente ? (unidad ?? '') : (i.subtareaNombre ?? ''),
    TIPO_VISITA[i.tipo ?? ''] ?? i.tipo ?? '',
    ESTADO_VISITA[i.estado ?? ''] ?? i.estado ?? '',
    rp ? fechaDdMmAaaa(rp.toISOString().slice(0, 10)) : '',
    i.ticketOdooId ?? '',
    motivo.trim(),
  ];
}

export function filaDeRetiro(r: RetiroParaTrabajos): FilaExport {
  const eq = (x: { numero?: string | null; imei?: string | null }) => [x.numero, x.imei ? `IMEI ${x.imei}` : ''].filter(Boolean).join(' / ');
  const equipos = [r.equipo ?? {}, ...(r.equiposExtra ?? [])].map(eq).filter(Boolean).join('; ');
  const adicionales = (r.adicionales ?? []).map((a) => `${a.nombre} (${a.recibido ? 'recibido' : 'falta'})`).join(', ');
  const entrega = [r.entrega?.nombre, r.entrega?.telefono, r.entrega?.lugar].filter(Boolean).join(' · ');
  return [
    fechaDdMmAaaa(r.fecha),
    r.clienteNombre ?? '',
    r.subtareaNombre ?? '',
    r.ticketOdooId ?? '',
    r.equipoExtraviado ? 'Equipo extraviado (no se recibió)' : r.modalidad === 'deja_para_retirar' ? 'Lo deja para retirar' : 'El cliente lo entrega',
    equipos,
    ESTADO_EQUIPO[r.equipo?.estado ?? ''] ?? r.equipo?.estado ?? '',
    adicionales,
    entrega,
    r.observaciones ?? '',
  ];
}

// Una incidencia de una unidad que ese mismo día tiene hoja no es visita fallida. `hojasDelDia`: claves `${subtareaOdooId}|${fecha}`.
export function claveHojaDelDia(subtareaId: number | null | undefined, fecha: string): string {
  return `${subtareaId}|${fecha}`;
}

export interface ArmarTrabajosTecnicoInput {
  tecnicoNombre: string;
  desde: string;
  hasta: string;
  conformidades: ConformidadParaTrabajos[];
  incidencias: IncidenciaParaTrabajos[];
  retiros: RetiroParaTrabajos[];
  parejas: Map<string, { codigoActa?: string | null; fecha: string }>;
  hojasDelDia: Set<string>;
  nombreDe: (id: unknown) => string;
  tecnicoId: string;
}

export interface TrabajosTecnicoArmado {
  hoja: HojaConSecciones;
  resumen: { trabajos: number; fallidas: number; retiros: number; madrugada: number };
}

export function armarTrabajosTecnico(inp: ArmarTrabajosTecnicoInput): TrabajosTecnicoArmado {
  const miNombre = norm(inp.tecnicoNombre);
  const propias = inp.conformidades.filter(
    (d) =>
      (String(d.tecnicoId) === inp.tecnicoId || String(d.tecnicoIdPost) === inp.tecnicoId || norm(d.instalador ?? '') === miNombre) &&
      d.status !== 'borrador_pre' &&
      diaDeTurno(d.fecha, d.hora) >= inp.desde &&
      diaDeTurno(d.fecha, d.hora) <= inp.hasta,
  );
  const trabajos = propias
    .map((d) => filaDeTrabajo(d, d.cambioUnidad?.parejaId ? inp.parejas.get(String(d.cambioUnidad.parejaId)) : undefined, inp.nombreDe))
    .sort((a, b) => a.orden.localeCompare(b.orden));
  const fallidas = inp.incidencias
    .filter((i) => i.fecha >= inp.desde && i.fecha <= inp.hasta && !inp.hojasDelDia.has(claveHojaDelDia(i.subtareaOdooId, i.fecha)))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const retiros = inp.retiros.filter((r) => r.fecha >= inp.desde && r.fecha <= inp.hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const madrugada = trabajos.filter((t) => t.madrugada).length;

  const secciones: TablaExport[] = [];
  if (fallidas.length) secciones.push({ titulo: `Visitas fallidas y reprogramaciones (${fallidas.length})`, encabezados: ENCABEZADOS_FALLIDAS, filas: fallidas.map(filaDeFallida) });
  if (retiros.length) secciones.push({ titulo: `Retiros / entregas de equipo (${retiros.length})`, encabezados: ENCABEZADOS_RETIROS, filas: retiros.map(filaDeRetiro) });
  secciones.push({
    titulo: 'Notas',
    encabezados: [`Técnico: ${inp.tecnicoNombre} · Período ${fechaDdMmAaaa(inp.desde)} al ${fechaDdMmAaaa(inp.hasta)} · Trabajos: ${trabajos.length} · Visitas fallidas: ${fallidas.length} · Retiros: ${retiros.length}`],
    filas: [
      ['Los servicios de madrugada (00:00 a 05:59) cuentan como del día anterior; la fecha de la columna A es la real y se aclara en Observaciones.' + (madrugada ? ` En este archivo: ${madrugada}.` : '')],
      ['Las visitas fallidas de una unidad que ese mismo día tiene hoja de conformidad no se cuentan (el servicio se hizo).'],
      ['"SIN TERMINAR" o equipo extraviado: dato a confirmar.'],
    ],
  });

  return {
    hoja: { nombre: 'Trabajos', encabezados: ENCABEZADOS_TRABAJOS, filas: trabajos.map((t) => t.fila), secciones },
    resumen: { trabajos: trabajos.length, fallidas: fallidas.length, retiros: retiros.length, madrugada },
  };
}
