import type { RutaAcceso, TerritorioTecnico } from "./rutasAcceso";
import type {
  CalendarTask,
  ExportesTrabajosRespuesta,
  GenerarExportesTrabajosRespuesta,
  ConformidadDoc,
  EquipoCoincidencia,
  EstadoEquipo,
  GraficasEquipo,
  FlotaResponse,
  CreateUsuarioInput,
  CreateUsuarioResponse,
  ListCalendarTasksQuery,
  ListConformidadesQuery,
  ListRetirosEquipoQuery,
  RetiroEquipoDoc,
  CargaPreparacion,
  ExportConformidadesRespuesta,
  ExportTrabajosTecnicoRespuesta,
  IncidenciaDestinatario,
  ListSubtareaIncidenciasQuery,
  OdooTechnician,
  Paginated,
  ReporteTecnico,
  ReporteVisita,
  ReporteVisitasQuery,
  RespuestaPreparacion,
  EventoHistorialPreparacion,
  RemitoListado,
  CategoriaStockCantidad,
  MovimientoCantidad,
  SaldoCantidad,
  PaginaStock,
  EquipoStockItem,
  FichaEquipo,
  MovimientoEquipo,
  ResultadoCargaEquipos,
  ResumenStockEquipos,
  EstadoLab,
  TecnicoDeposito,
  Traspaso,
  TraspasoBody,
  TipoTraspaso,
  UbicacionEquipo,
  RetiroPendiente,
  SubtareaIncidencia,
  Usuario,
  VisitaAbierta,
  UsuarioRole,
} from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function apiFetch<T>(
  path: string,
  idToken: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function getMe(idToken: string) {
  return apiFetch<Usuario>('/api/auth/me', idToken);
}

export function updateMe(idToken: string, body: { nombre?: string; legajo?: string }) {
  return apiFetch<Usuario>('/api/auth/me', idToken, { method: 'PATCH', body });
}

export function listUsuarios(idToken: string) {
  return apiFetch<Usuario[]>('/api/auth/usuarios', idToken);
}

export function createUsuario(idToken: string, body: CreateUsuarioInput) {
  return apiFetch<CreateUsuarioResponse>('/api/auth/usuarios', idToken, { method: 'POST', body });
}

export interface UpdateUsuarioBody {
  nombre?: string;
  legajo?: string;
  role?: UsuarioRole;
  activo?: boolean;
  odooUserId?: number | null;
  esAuditor?: boolean;
}

export function updateUsuario(idToken: string, id: string, patch: UpdateUsuarioBody) {
  return apiFetch<Usuario>(`/api/auth/usuarios/${id}`, idToken, { method: 'PATCH', body: patch });
}

export function resetUsuarioPassword(idToken: string, id: string) {
  return apiFetch<{ tempPassword: string }>(`/api/auth/usuarios/${id}/reset-password`, idToken, { method: 'POST' });
}

function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function listConformidades(idToken: string, query: ListConformidadesQuery = {}) {
  return apiFetch<Paginated<ConformidadDoc>>(`/api/conformidades${queryString(query)}`, idToken);
}

// Datos para exportar a Excel con los mismos filtros del listado (sin paginar). Ver exportConformidades en el API.
export function exportConformidades(idToken: string, query: Omit<ListConformidadesQuery, 'page' | 'pageSize'> = {}) {
  return apiFetch<ExportConformidadesRespuesta>(`/api/conformidades/export${queryString(query)}`, idToken);
}

export function listRetirosEquipo(idToken: string, query: ListRetirosEquipoQuery = {}) {
  return apiFetch<Paginated<RetiroEquipoDoc>>(`/api/retiros-equipo${queryString(query)}`, idToken);
}

// PDF del acta (el mismo que se adjunta al ticket de Odoo), como binario: no pasa por apiFetch porque esa función asume JSON.
export function setAltaRetiroEquipo(idToken: string, id: string, area: 'mesaAyuda' | 'coordinacion', checked: boolean) {
  return apiFetch<RetiroEquipoDoc>(`/api/retiros-equipo/${id}/alta`, idToken, { method: 'POST', body: { area, checked } });
}

export async function getRetiroEquipoPdf(idToken: string, id: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/retiros-equipo/${id}/pdf`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }
  return res.blob();
}

// PDF del remito del depósito (formato BO3): firmado, con su N° y su firma, o como borrador. Binario, no pasa por apiFetch.
export async function getRemitoPdf(idToken: string, fecha: string, tecnicoId: number): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/deposito/remitos/${fecha}/${tecnicoId}/pdf`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }
  return res.blob();
}

export function getConformidad(idToken: string, id: string) {
  return apiFetch<ConformidadDoc>(`/api/conformidades/${id}`, idToken);
}

// El backend genera el PDF con Puppeteer bajo demanda y lo devuelve como
// binario (application/pdf) — ya no se guarda en R2, así que no hay más
// `pdfReporte.url` que leer de una respuesta JSON (ver
// api/src/controllers/conformidades.controller.ts). No pasa por apiFetch
// porque esa función asume JSON.
export async function generateConformidadPdf(idToken: string, id: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/conformidades/${id}/pdf`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }
  return res.blob();
}

export function setAltaConformidad(idToken: string, id: string, area: 'mesaAyuda' | 'coordinacion', checked: boolean) {
  return apiFetch<ConformidadDoc>(`/api/conformidades/${id}/alta`, idToken, { method: 'POST', body: { area, checked } });
}

// Coordinación/admin confirman que la hoja marcada como posible duplicado no lo es: sigue su curso y se envía a Odoo.
export function liberarDuplicadoConformidad(idToken: string, id: string) {
  return apiFetch<ConformidadDoc>(`/api/conformidades/${id}/duplicado/liberar`, idToken, { method: 'POST' });
}

// Endpoint acotado para el emparejamiento de cambio de equipo — a propósito
// no pasa por listConformidades (ver api/src/controllers/conformidades.controller.ts's
// getRetirosPendientes): busca por matrícula sin importar qué técnico hizo
// la otra hoja, para poder vincularlas manualmente desde acá cuando no se
// pudo hacer en el momento en la PWA. `rol` es el rol que se busca — el
// opuesto al de la hoja que se está vinculando.
export function searchCambioEquipoPendientes(idToken: string, matricula: string, rol: 'retiro' | 'instalacion') {
  return apiFetch<{ data: RetiroPendiente[] }>(
    `/api/conformidades/cambio-equipo/retiros-pendientes?matricula=${encodeURIComponent(matricula)}&rol=${rol}`,
    idToken,
  );
}

export function linkCambioEquipoPareja(idToken: string, id: string, parejaId: string) {
  return apiFetch<ConformidadDoc>(`/api/conformidades/${id}/cambio-equipo-pareja`, idToken, {
    method: 'PATCH',
    body: { parejaId },
  });
}

function calendarQueryString(query: ListCalendarTasksQuery): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.technicianIds?.length) params.set('technicianIds', query.technicianIds.join(','));
  return `?${params.toString()}`;
}

export function listCalendarTasks(idToken: string, query: ListCalendarTasksQuery) {
  return apiFetch<{ data: CalendarTask[] }>(`/api/calendar/tasks${calendarQueryString(query)}`, idToken).then((r) => r.data);
}

// Depósito: lo coordinado para preparar, por día y técnico, y la marca "preparado".
export function getPreparacion(idToken: string, desde: string, hasta: string, forzar = false) {
  const qs = new URLSearchParams({ desde, hasta, ...(forzar ? { forzar: '1' } : {}) });
  return apiFetch<RespuestaPreparacion>(`/api/deposito/preparacion?${qs}`, idToken);
}

// Guarda lo que lleva cada unidad y los materiales (reemplaza lo anterior). `marcaQuitada`: el día estaba "preparado" y al editar
// se quitó la marca.
export function guardarCargaPreparacion(idToken: string, fecha: string, tecnicoId: number, carga: CargaPreparacion) {
  return apiFetch<{ marcaQuitada: boolean }>(`/api/deposito/preparacion/${fecha}/${tecnicoId}/carga`, idToken, { method: 'PUT', body: carga });
}

// Historial de remitos y marcas de un período (también días pasados, que ya no se pueden editar).
export function getHistorialPreparacion(idToken: string, desde: string, hasta: string, tecnicoId?: number) {
  const qs = new URLSearchParams({ desde, hasta, ...(tecnicoId ? { tecnicoId: String(tecnicoId) } : {}) });
  return apiFetch<{ eventos: EventoHistorialPreparacion[] }>(`/api/deposito/preparacion/historial?${qs}`, idToken);
}

// Buscador de remitos: lo que llevó cada técnico, de cualquier día.
export function getRemitos(idToken: string, f: { desde: string; hasta: string; tecnicoId?: number; q?: string }) {
  const qs = new URLSearchParams({ desde: f.desde, hasta: f.hasta, ...(f.tecnicoId ? { tecnicoId: String(f.tecnicoId) } : {}), ...(f.q ? { q: f.q } : {}) });
  return apiFetch<{ remitos: RemitoListado[] }>(`/api/deposito/remitos?${qs}`, idToken);
}

export function setPreparado(idToken: string, fecha: string, tecnicoId: number, preparado: boolean) {
  return apiFetch<void>(`/api/deposito/preparacion/${fecha}/${tecnicoId}`, idToken, { method: 'PUT', body: { preparado } });
}

// ---- Stock de equipos con N° de serie, cargado a mano (el tipo sale de los primeros 4 dígitos de la serie) ----
const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p.set(k, String(v));
  const t = p.toString();
  return t ? `?${t}` : '';
};
export const getStockResumen = (idToken: string) => apiFetch<ResumenStockEquipos>('/api/deposito/stock/resumen', idToken);
export const getStockSeries = (idToken: string, f: { ubicacion?: UbicacionEquipo; tipo?: string; q?: string; pagina?: number; limite?: number }) =>
  apiFetch<PaginaStock<EquipoStockItem>>(`/api/deposito/stock/series${qs(f)}`, idToken);
export const getStockFicha = (idToken: string, serie: string) => apiFetch<FichaEquipo[]>(`/api/deposito/stock/ficha${qs({ serie })}`, idToken);
export const getStockMovimientos = (idToken: string, f: { desde?: string; hasta?: string; tipo?: string; q?: string; pagina?: number; limite?: number }) =>
  apiFetch<PaginaStock<MovimientoEquipo>>(`/api/deposito/stock/movimientos${qs(f)}`, idToken);
// Carga la lista de series escaneadas o pegadas (hasta 500). Devuelve qué se cargó, qué ya existía y qué no parece una serie.
export const cargarStockEquipos = (idToken: string, series: string[], referencia: string) =>
  apiFetch<ResultadoCargaEquipos>('/api/deposito/stock/series', idToken, { method: 'POST', body: { series, referencia } });
export const bajaStockEquipo = (idToken: string, serie: string, motivo: string) =>
  apiFetch<void>('/api/deposito/stock/series/baja', idToken, { method: 'POST', body: { serie, motivo } });

// Sensores, módulos y materiales (cargados a mano). El saldo lo calcula el servidor.
export const getStockCantidad = (idToken: string) => apiFetch<{ saldos: SaldoCantidad[] }>('/api/deposito/stock/cantidad', idToken);
export const getStockCantidadMovimientos = (idToken: string, f: { codigo?: string; limite?: number } = {}) =>
  apiFetch<{ movimientos: MovimientoCantidad[] }>(`/api/deposito/stock/cantidad/movimientos${qs(f)}`, idToken);
export const registrarStockCantidad = (
  idToken: string,
  body: { tipo: 'ingreso' | 'baja' | 'ajuste'; categoria: CategoriaStockCantidad; codigo: string; nombre: string; cantidad?: number; nuevoSaldo?: number; motivo?: string; referencia?: string },
) => apiFetch<{ saldo: number; delta: number; advertencia: string | null }>('/api/deposito/stock/cantidad', idToken, { method: 'POST', body });

export function listTechnicians(idToken: string) {
  return apiFetch<{ data: OdooTechnician[] }>('/api/calendar/technicians', idToken).then((r) => r.data);
}

export function moveCalendarTask(idToken: string, taskId: number, body: { start: string; end: string }) {
  return apiFetch<void>(`/api/calendar/tasks/${taskId}/move`, idToken, { method: 'PATCH', body });
}

function reporteVisitasQueryString(query: ReporteVisitasQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function getReporteVisitas(idToken: string, query: ReporteVisitasQuery = {}) {
  return apiFetch<Paginated<ReporteVisita>>(`/api/reportes/visitas${reporteVisitasQueryString(query)}`, idToken);
}

export function getReporteTecnicos(idToken: string, query: ReporteVisitasQuery = {}) {
  return apiFetch<{ data: ReporteTecnico[] }>(`/api/reportes/tecnicos${reporteVisitasQueryString(query)}`, idToken).then(
    (r) => r.data,
  );
}

// Excel de trabajos de UN técnico en un período: trabajos hechos, visitas fallidas y retiros (ver exportTrabajosTecnico en el API).
export function exportTrabajosTecnico(idToken: string, query: { tecnicoId: string; fechaDesde: string; fechaHasta: string }) {
  return apiFetch<ExportTrabajosTecnicoRespuesta>(`/api/reportes/tecnicos/trabajos/export${reporteVisitasQueryString(query)}`, idToken);
}

// Exportes mensuales de trabajos por técnico (Excel con estilo guardado; los genera el cron del día 1 o se piden a mano).
export function listExportesTrabajos(idToken: string, mes?: string) {
  return apiFetch<ExportesTrabajosRespuesta>(`/api/reportes/exportes-trabajos${mes ? `?mes=${mes}` : ''}`, idToken);
}

export function generarExportesTrabajos(idToken: string, mes: string) {
  return apiFetch<GenerarExportesTrabajosRespuesta>('/api/reportes/exportes-trabajos/generar', idToken, { method: 'POST', body: { mes } });
}

export async function getExporteTrabajosArchivo(idToken: string, id: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/reportes/exportes-trabajos/${id}/archivo`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }
  return res.blob();
}

export function listVisitasAbiertas(idToken: string) {
  return apiFetch<{ data: VisitaAbierta[] }>('/api/visitas-abiertas', idToken);
}

// Cierra el viaje sin avisar al cliente ni tocar Odoo (ver visitasAbiertas.controller.ts en la API).
export function cerrarVisitaAbierta(idToken: string, id: string) {
  return apiFetch<{ ok: true }>(`/api/visitas-abiertas/${id}/cerrar`, idToken, { method: 'POST' });
}

export function listSubtareaIncidencias(idToken: string, query: ListSubtareaIncidenciasQuery = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return apiFetch<Paginated<SubtareaIncidencia>>(`/api/subtareas/incidencias${qs ? `?${qs}` : ''}`, idToken);
}

// Sin start/end: solo tilda el check en Mongo (coordinación que ya
// reprogramó a mano en Odoo). Con start/end (+ technicianId opcional): el
// backend además reprograma la subtarea en Odoo antes de marcarla resuelta —
// ver ReprogramarIncidenciaPanel. `parentDateMoved` viene en `false` cuando el
// backend a propósito NO movió la fecha de la tarea padre del lote (hay otra
// unidad todavía activa en otra fecha) — el panel usa esto para avisarle a
// coordinación que puede hacer falta mover la tarea completa a mano en Odoo.
export function resolveSubtareaIncidencia(
  idToken: string,
  id: string,
  body: { start?: string; end?: string; technicianId?: number } = {},
) {
  return apiFetch<SubtareaIncidencia & { parentDateMoved?: boolean }>(`/api/subtareas/incidencias/${id}`, idToken, {
    method: 'PATCH',
    body: { estado: 'reprogramada', ...body },
  });
}

// Coordinación rechaza la propuesta de reprogramación del técnico: no toca Odoo, deja el motivo y la unidad queda
// para reprogramar a mano (pestaña Pendientes).
export function rechazarPropuestaIncidencia(idToken: string, id: string, motivoRechazo: string) {
  return apiFetch<SubtareaIncidencia>(`/api/subtareas/incidencias/${id}`, idToken, {
    method: 'PATCH',
    body: { estado: 'rechazada', motivoRechazo },
  });
}

// Coordinación da por terminada la visita fallida / reprogramación SIN fecha nueva y deja la causa (ej. el cliente no sabe cuándo va a tener
// la unidad y lo que sigue es otro servicio). No toca Odoo.
export function cancelarIncidencia(idToken: string, id: string, motivoCancelacion: string) {
  return apiFetch<SubtareaIncidencia>(`/api/subtareas/incidencias/${id}`, idToken, {
    method: 'PATCH',
    body: { estado: 'cancelada', motivoCancelacion },
  });
}

export function listIncidenciaDestinatarios(idToken: string) {
  return apiFetch<{ data: IncidenciaDestinatario[] }>('/api/incidencia-destinatarios', idToken).then((r) => r.data);
}

export function createIncidenciaDestinatario(idToken: string, body: { odooUserId: number; nombre: string }) {
  return apiFetch<IncidenciaDestinatario>('/api/incidencia-destinatarios', idToken, { method: 'POST', body });
}

export function deleteIncidenciaDestinatario(idToken: string, id: string) {
  return apiFetch<void>(`/api/incidencia-destinatarios/${id}`, idToken, { method: 'DELETE' });
}

export function searchOdooUsers(idToken: string, q: string) {
  return apiFetch<{ data: OdooTechnician[] }>(
    `/api/incidencia-destinatarios/buscar-odoo?q=${encodeURIComponent(q)}`,
    idToken,
  ).then((r) => r.data);
}

export function getFlota(idToken: string) {
  return apiFetch<FlotaResponse>('/api/flota', idToken);
}

export function refrescarFlota(idToken: string) {
  return apiFetch<{ unidades: number; porCategoria: Record<string, number>; actualizadoAt: string }>(
    '/api/flota/refrescar',
    idToken,
    { method: 'POST' },
  );
}

export function buscarEquipos(idToken: string, q: string) {
  return apiFetch<{ data: EquipoCoincidencia[] }>(`/api/equipos/buscar?q=${encodeURIComponent(q)}`, idToken).then((r) => r.data);
}

// El QR de algunas etiquetas trae solo el IMEI: la API consulta la herramienta de stock para sacar el número de equipo.
export function getNumeroEquipoPorImei(idToken: string, imei: string) {
  return apiFetch<{ numEquipo: string | null }>(`/api/equipos/numero-por-imei?imei=${encodeURIComponent(imei)}`, idToken).then((r) => r.numEquipo);
}

// Rutas de acceso rápido y territorios por técnico (planificación de visitas), guardados en el sistema.
export type RutaAccesoInput = Pick<RutaAcceso, 'nombre' | 'color' | 'anchoKm' | 'puntos' | 'activa'>;
// Trazo por las calles que pasa por los puntos marcados, sin guardar nada (vista previa al marcar).
export function previsualizarRutaAcceso(idToken: string, puntos: Array<[number, number]>) {
  return apiFetch<{ trazo: Array<[number, number]>; km: number; porCalle: boolean }>('/api/planificacion/rutas/previsualizar', idToken, { method: 'POST', body: { puntos } });
}
export interface TerritorioInput {
  tecnicoNombre: string;
  rutas: string[];
  departamentos: string[];
  distritos: string[];
}
export function listRutasAcceso(idToken: string) {
  return apiFetch<{ data: RutaAcceso[] }>('/api/planificacion/rutas', idToken).then((r) => r.data);
}
export function createRutaAcceso(idToken: string, body: RutaAccesoInput) {
  return apiFetch<RutaAcceso>('/api/planificacion/rutas', idToken, { method: 'POST', body });
}
export function updateRutaAcceso(idToken: string, id: string, body: RutaAccesoInput) {
  return apiFetch<RutaAcceso>(`/api/planificacion/rutas/${id}`, idToken, { method: 'PUT', body });
}
export function deleteRutaAcceso(idToken: string, id: string) {
  return apiFetch<void>(`/api/planificacion/rutas/${id}`, idToken, { method: 'DELETE' });
}
export function listTerritorios(idToken: string) {
  return apiFetch<{ data: TerritorioTecnico[] }>('/api/planificacion/territorios', idToken).then((r) => r.data);
}
export function saveTerritorio(idToken: string, tecnicoId: string, body: TerritorioInput) {
  return apiFetch<TerritorioTecnico | void>(`/api/planificacion/territorios/${tecnicoId}`, idToken, { method: 'PUT', body });
}

// Rutas por calle (servidor OSRM configurado en la API con ROUTING_URL). Sin él `disponible` es false.
export interface ParadaRecorrido {
  id: string | number;
  posicion: number;
  kmDesdeAnterior: number;
  minDesdeAnterior: number;
  kmAcumulado: number;
}
export interface Recorrido {
  paradas: ParadaRecorrido[];
  totalKm: number;
  totalMin: number;
  vuelta: { km: number; min: number } | null;
  /** Traza por las calles, como [longitud, latitud]. */
  geometria: Array<[number, number]>;
}
/** Tramo que hacen juntos todos los técnicos, de la oficina al punto donde se separan. */
export interface TramoCompartido {
  km: number;
  min: number;
  geometria: Array<[number, number]>;
}
export interface RecorridoTecnico extends Recorrido {
  /** Posición del técnico en la lista pedida (0 = el primero). */
  tecnico: number;
}
export function getRuteoEstado(idToken: string) {
  return apiFetch<{ disponible: boolean }>('/api/ruteo/estado', idToken).then((r) => r.disponible);
}
export function ordenarVisitasPorCalle(
  idToken: string,
  origen: { latitud: number; longitud: number },
  puntos: { id: string | number; latitud: number; longitud: number }[],
  volver: boolean,
) {
  return apiFetch<Recorrido>('/api/ruteo/visitas', idToken, { method: 'POST', body: { origen, puntos, volver } });
}

// Reparte los puntos entre `cantidad` técnicos (por zonas alrededor del origen) y arma el recorrido de cada uno.
// cercania = de la unidad más cercana a la siguiente más cercana; optimo = el recorrido más corto en total.
export type CriterioOrden = 'cercania' | 'optimo';

export function ordenarVisitasVariosTecnicos(
  idToken: string,
  origen: { latitud: number; longitud: number },
  // `tecnicos`: posiciones (0 = el primero) de los técnicos a los que ya les corresponde por su territorio (con varios, la zona se comparte).
  puntos: { id: string | number; latitud: number; longitud: number; tecnicos?: number[] }[],
  cantidad: number,
  volver: boolean,
  criterio: CriterioOrden = 'cercania',
  // `primeroId`: la primera visita; `desdeOficina` false = el recorrido empieza en ella, sin el viaje desde la oficina.
  opciones: {
    primeroId?: string | number;
    desdeOficina?: boolean;
    // `vias`: por técnico, puntos [longitud, latitud] de una ruta de acceso por donde pasa (la API los corta hasta donde le sirven).
    vias?: Array<Array<[number, number]>>;
    // `juntosHasta`: los técnicos van juntos hasta ese punto y ahí se separan.
    juntosHasta?: { latitud: number; longitud: number };
  } = {},
) {
  return apiFetch<{ recorridos: RecorridoTecnico[]; compartido: TramoCompartido | null }>('/api/ruteo/visitas-varios-tecnicos', idToken, {
    method: 'POST',
    body: { origen, puntos, cantidad, volver, criterio, ...opciones },
  });
}

// Número de equipo (serie del diagnóstico) de varios equipos; null si bo3 no lo devolvió.
export interface SerieEquipo {
  serie: string | null;
  nombre: string | null;
}
export function getSeriesEquipos(idToken: string, equipoIds: number[]) {
  return apiFetch<{ series: Record<string, SerieEquipo | null> }>('/api/equipos/series', idToken, { method: 'POST', body: { equipoIds } }).then((r) => r.series);
}

export function getEstadoEquipo(idToken: string, equipoId: number, forzar = false) {
  return apiFetch<EstadoEquipo>(`/api/equipos/${equipoId}/estado${forzar ? '?forzar=1' : ''}`, idToken);
}

export function getGraficasEquipo(idToken: string, equipoId: number, desde: string, hasta: string = desde) {
  return apiFetch<GraficasEquipo>(`/api/equipos/${equipoId}/graficas?desde=${desde}&hasta=${hasta}`, idToken);
}

// ---- Firma de hojas de ruta del depósito desde el celular del técnico ----
export type PedidoFirmaInput = {
  transferenciaId: string;
  tecnicoNombre: string;
  sentido: 'a_tecnico' | 'a_deposito';
  lineas: { nombre: string; cantidad: number; series?: string[] }[];
};

export type PedidoFirmaPublico = {
  transferenciaId: string;
  tecnicoNombre: string;
  sentido: 'a_tecnico' | 'a_deposito';
  lineas: { nombre: string; cantidad: number; series: string[] }[];
  firmada: boolean;
  // Solo remitos del depósito: día del remito y quién entrega.
  remito?: { fecha: string; entrega: string } | null;
  // Solo remitos libres y recibos: qué documento es, quién lo armó y quién tiene que firmar.
  traspaso?: { tipo: 'remito' | 'recibo'; entrega: string; contraparte: string } | null;
};

export function crearPedidoFirma(idToken: string, body: PedidoFirmaInput) {
  return apiFetch<{ token: string; expiresAt: string }>('/api/firmas-transferencia', idToken, { method: 'POST', body });
}

// Remitos del depósito: cerrar el remito pidiendo la firma de quien lo recibe (devuelve el token del link) y ver la imagen de la firma.
export function pedirFirmaRemito(idToken: string, fecha: string, tecnicoId: number) {
  return apiFetch<{ token: string; expiresAt: string }>(`/api/deposito/preparacion/${fecha}/${tecnicoId}/firma`, idToken, { method: 'POST' });
}

export function getFirmaRemito(idToken: string, fecha: string, tecnicoId: number) {
  return apiFetch<{ firma: string }>(`/api/deposito/remitos/${fecha}/${tecnicoId}/firma`, idToken);
}

export function getEstadoPedidoFirma(idToken: string, token: string) {
  return apiFetch<{ firmada: boolean; firma: string | null; firmedAt: string | null }>(`/api/firmas-transferencia/${encodeURIComponent(token)}`, idToken);
}

// Sin sesión: la página del celular solo tiene el token del link.
// En el celular "localhost" es el propio celular: si la API está configurada como localhost y el panel se abrió por la
// IP de la PC (red local), se usa esa misma IP para hablarle a la API.
function apiUrlParaCelular() {
  if (typeof window === 'undefined') return API_URL;
  const u = new URL(API_URL);
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (local && !['localhost', '127.0.0.1'].includes(window.location.hostname)) u.hostname = window.location.hostname;
  // Se conserva el path: en producción la API cuelga de un prefijo (https://…/conformidad, lo agrega el proxy de NetBird) y con
  // solo `u.origin` el link de firma pedía /api/publico/… sin el prefijo y el proxy contestaba 404 (que el navegador muestra como error de CORS).
  return u.origin + u.pathname.replace(/\/+$/, '');
}

// Texto exacto que devuelve la API (409) cuando el link de firma de conformidad ya se usó. Ver api/src/services/firmaConformidad.service.ts.
export const MENSAJE_API_YA_FIRMADA = 'Esta hoja ya fue firmada.';

// Mensaje en español para el cliente (páginas públicas del celular, sin login). 404/409/410 conservan el texto propio que manda la API
// (ya viene en español); 400, 429, 5xx y los cortes de red (status 0) usan textos fijos, porque la API devuelve "Validation failed" en
// inglés o, con el límite de pedidos, ni siquiera JSON. Función pura, sin dependencias.
export function mensajeErrorPublico(status: number, textoApi?: unknown): string {
  const propio = typeof textoApi === 'string' ? textoApi.trim() : '';
  if ((status === 404 || status === 409 || status === 410) && propio) return propio;
  if (status === 400) return 'Revisá los datos que cargaste e intentá de nuevo.';
  if (status === 429) return 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.';
  if (status === 404) return 'El link no existe o ya venció.';
  if (status === 410) return 'El link venció. Pedile al técnico que te mande uno nuevo.';
  return 'No se pudo enviar. Revisá tu conexión e intentá de nuevo.';
}

async function publicFetch<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiUrlParaCelular()}${path}`, {
      method: init?.method ?? 'GET',
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, mensajeErrorPublico(0));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, mensajeErrorPublico(res.status, body?.error));
  }
  return res.json() as Promise<T>;
}

export function getPedidoFirmaPublico(token: string) {
  return publicFetch<PedidoFirmaPublico>(`/api/publico/firma-transferencia/${encodeURIComponent(token)}`);
}

export function firmarPedidoPublico(token: string, firma: string, recibe?: { recibeNombre: string; recibeVinculo: string }) {
  return publicFetch<{ ok: true }>(`/api/publico/firma-transferencia/${encodeURIComponent(token)}`, { method: 'POST', body: { firma, ...recibe } });
}

// ---- Remitos libres y recibos, laboratorio y mínimos de stock ----
export const getTecnicosDeposito = (idToken: string) => apiFetch<{ tecnicos: TecnicoDeposito[] }>('/api/deposito/tecnicos', idToken);

export const getTraspasos = (idToken: string, f: { tipo?: TipoTraspaso; estado?: 'borrador' | 'firmado'; q?: string; limite?: number } = {}) =>
  apiFetch<{ traspasos: Traspaso[] }>(`/api/deposito/traspasos${qs(f)}`, idToken);
export const crearTraspaso = (idToken: string, tipo: TipoTraspaso, body: TraspasoBody) =>
  apiFetch<{ id: string }>('/api/deposito/traspasos', idToken, { method: 'POST', body: { tipo, ...body } });
export const actualizarTraspaso = (idToken: string, id: string, body: TraspasoBody) => apiFetch<void>(`/api/deposito/traspasos/${id}`, idToken, { method: 'PUT', body });
export const descartarTraspaso = (idToken: string, id: string) => apiFetch<void>(`/api/deposito/traspasos/${id}`, idToken, { method: 'DELETE' });
export const pedirFirmaTraspaso = (idToken: string, id: string) => apiFetch<{ token: string; expiresAt: string }>(`/api/deposito/traspasos/${id}/firma`, idToken, { method: 'POST' });
export const getFirmaTraspaso = (idToken: string, id: string) => apiFetch<{ firma: string }>(`/api/deposito/traspasos/${id}/firma`, idToken);
export async function getTraspasoPdf(idToken: string, id: string): Promise<Blob> {
  const res = await fetch(`${API_URL}/api/deposito/traspasos/${id}/pdf`, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? res.statusText);
  }
  return res.blob();
}

export const putLabEstado = (idToken: string, serie: string, estado: EstadoLab, nota: string) =>
  apiFetch<void>(`/api/deposito/stock/laboratorio/${encodeURIComponent(serie)}/estado`, idToken, { method: 'PUT', body: { estado, nota } });
export const postLabADeposito = (idToken: string, serie: string) => apiFetch<void>(`/api/deposito/stock/laboratorio/${encodeURIComponent(serie)}/a-deposito`, idToken, { method: 'POST' });

export const getMinimos = (idToken: string) => apiFetch<{ minimos: { codigo: string; minimo: number }[] }>('/api/deposito/stock/minimos', idToken);
// minimo null = sacar la alerta de ese producto.
export const fijarMinimo = (idToken: string, codigo: string, minimo: number | null) =>
  apiFetch<void>(`/api/deposito/stock/minimos/${encodeURIComponent(codigo)}`, idToken, { method: 'PUT', body: { minimo } });

// ---- Firma de una conformidad por link (página pública para el celular del cliente) ----
export interface FirmaConformidadPublica {
  fase: 'pre' | 'post';
  venceAt: string;
  cliente: string;
  matricula: string;
  tecnico: string;
  resumen: Record<string, unknown>;
}

export function getFirmaConformidadPublica(token: string) {
  return publicFetch<FirmaConformidadPublica>(`/api/publico/firma-conformidad/${encodeURIComponent(token)}`);
}

export function firmarConformidadPublica(
  token: string,
  body: { nombreFirmante: string; dniFirmante: string; cargoFirmante: string; satisfaccion?: 'satisfecho' | 'insatisfecho'; motivo?: string; firma: string },
): Promise<{ ok: true; yaFirmada?: true }> {
  return publicFetch<{ ok: true }>(`/api/publico/firma-conformidad/${encodeURIComponent(token)}`, { method: 'POST', body }).catch((e) => {
    // El cliente reintentó tras una respuesta perdida: la firma ya quedó. Solo ese 409 exacto cuenta como éxito; el otro 409 de la API
    // ("ya fue firmada o el link venció") es ambiguo y sigue siendo error.
    if (e instanceof ApiError && e.status === 409 && e.message === MENSAJE_API_YA_FIRMADA) return { ok: true as const, yaFirmada: true as const };
    throw e;
  });
}

// --- Auditorías presenciales (uso interno) ----------------------------------------------------------------------------

export interface PasoAuditoriaDoc {
  clave: string;
  declarado: string;
  estado: 'pendiente' | 'ok' | 'observacion' | 'na';
  encontrado: string;
  coincide: boolean | null;
  comentario: string;
  discrepancias?: string[];
  motivos?: Array<{ item: string; motivo: string }>;
  fotos: Array<{ url: string; key: string; texto?: string }>;
}

export type AuditoriaEstado = 'pendiente' | 'en_curso' | 'hecha' | 'cancelada';

export interface AuditoriaDoc {
  _id: string;
  conformidadId: string;
  servicio: { codigoActa: string; cliente: string; matricula: string; fecha: string; tipoServicio: string | null };
  tecnicoId: string;
  tecnicoNombre: string;
  auditorId: string;
  auditorNombre: string;
  origen: 'asignada' | 'propia';
  nota: string;
  venceAt: string | null;
  estado: AuditoriaEstado;
  pasos: PasoAuditoriaDoc[];
  puntaje: number | null;
  puntajeSugerido: number | null;
  resultado: 'aprobada' | 'con_observaciones' | null;
  comentarioGeneral: string;
  iniciadaAt: string | null;
  cerradaAt: string | null;
  updatedAt: string;
}

export interface ResumenTecnicoAuditoria {
  tecnicoId: string;
  tecnicoNombre: string;
  auditorias: number;
  promedio: number;
  conObservaciones: number;
  ultima: string | null;
}

export function listAuditorias(idToken: string, query: { estado?: AuditoriaEstado; auditorId?: string; tecnicoId?: string } = {}) {
  return apiFetch<{ items: AuditoriaDoc[] }>(`/api/auditorias${queryString(query)}`, idToken);
}

export function getResumenTecnicosAuditoria(idToken: string) {
  return apiFetch<{ items: ResumenTecnicoAuditoria[] }>('/api/auditorias/resumen-tecnicos', idToken);
}

export function asignarAuditoria(idToken: string, body: { conformidadId: string; auditorId: string; nota?: string; venceAt?: string }) {
  return apiFetch<AuditoriaDoc>('/api/auditorias', idToken, { method: 'POST', body });
}

export function cancelarAuditoria(idToken: string, id: string) {
  return apiFetch<AuditoriaDoc>(`/api/auditorias/${id}/cancelar`, idToken, { method: 'POST' });
}
