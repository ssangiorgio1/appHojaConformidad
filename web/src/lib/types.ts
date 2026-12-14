import type { Checklist, Equipo, SatisfaccionFirma, TipoServicio, MotivoIntervencion, CambioEquipoRazon, ActualizacionSobre, AccionElemento, DetalleElementoIntervenido, DispositivoAccion, UnidadNoRevisable } from '@wara/shared';

// Mirrors api/src/models/Usuario.ts
export type UsuarioRole = 'tecnico' | 'admin' | 'superadmin' | 'coordinacion' | 'mesa_ayuda' | 'inventario';

// Preparación del depósito (api/src/services/preparacion.ts): lo coordinado en Odoo, por día y técnico.
export interface ItemPreparar {
  clave: string;
  label: string;
  cantidad: number;
  nota?: string;
}

export interface UnidadPreparar {
  id: number;
  nombre: string;
  tecnicos: string[];
  ubicacion: string | null;
  descripcion: string | null;
  productos: { label: string; cantidad: number | null }[];
  instalar: ItemPreparar[];
  retirar: ItemPreparar[];
  avisos: string[];
  sinProducto: boolean;
  sinDatos: boolean;
}

// Carga manual del depósito (api/src/models/PreparacionCarga.ts): lo que lleva el técnico ese día (equipos, pantallas, sensores, módulos y materiales).
export type CategoriaItemCarga = 'equipo' | 'pantalla' | 'sensor_modulo';
export interface ItemCarga {
  categoria: CategoriaItemCarga;
  codigo: string;
  nombre: string;
  cantidad: number;
  serie?: string;
}
export interface MaterialCarga {
  codigo: string;
  nombre: string;
  cantidad: number;
}
// El remito del técnico para ese día: una sola lista (no repartida entre las unidades). `sinCarga`: "no lleva nada".
export interface CargaPreparacion {
  sinCarga: boolean;
  items: ItemCarga[];
  materiales: MaterialCarga[];
}

export interface TareaPreparar {
  id: number;
  titulo: string;
  tipoServicio: string | null;
  cliente: string | null;
  descripcion: string | null;
  inicio: string;
  fin: string | null;
  etapa: string | null;
  odooUrl: string;
  asignadoTarea: string | null;
  ticket: { id: number; label: string; asignado: string | null } | null;
  unidades: UnidadPreparar[];
}

// Un asiento del historial del remito (api/src/models/PreparacionHistorial.ts): se guardó el remito, se marcó "preparado" o se quitó la marca.
// Remito firmado y cerrado (api/src/models/RemitoFirmado.ts): quién entregó (guardó y cerró), quién recibió y firmó, y cuándo.
export type VinculoRecibe = 'tecnico' | 'cliente' | 'laboratorio' | 'otro';
export const VINCULO_RECIBE_LABEL: Record<VinculoRecibe, string> = { tecnico: 'Técnico', cliente: 'Cliente', laboratorio: 'Laboratorio', otro: 'Otro' };
export interface DatosFirmaRemito {
  // 'R-000001'; null/ausente en remitos firmados antes de que existiera la numeración.
  numero?: string | null;
  // true = el stock ya se movió con este remito; false = quedó algo sin mover (revisar); null/ausente = remito anterior al control de stock.
  stockActualizado?: boolean | null;
  entrega: string;
  recibe: string;
  vinculo: VinculoRecibe;
  at: string;
}

export interface EventoPreparacion {
  tipo: 'remito' | 'preparado' | 'marca_quitada' | 'firmado';
  por: string;
  at: string;
  motivo: string;
  resumen: string;
  carga: CargaPreparacion | null;
}
export interface EventoHistorialPreparacion extends EventoPreparacion {
  fecha: string;
  tecnicoId: number;
  tecnico: string;
}

export interface TecnicoDiaPreparacion {
  fecha: string;
  tecnicoId: number | null;
  tecnico: string;
  unidades: number;
  sinProducto: number;
  totalInstalar: ItemPreparar[];
  totalRetirar: ItemPreparar[];
  tareas: TareaPreparar[];
  firma: string;
  preparado: { por: string; at: string } | null;
  cambioDesdePreparado: boolean;
  carga: (CargaPreparacion & { por: string; at: string }) | null;
  // Hasta cuándo se puede editar el remito de este día y si todavía se puede; ausentes en respuestas de una API anterior (se toma como editable).
  editable?: boolean;
  editableHasta?: string;
  // Remito firmado = cerrado (no se puede modificar). null / ausente = borrador o sin remito.
  firmado?: DatosFirmaRemito | null;
  historial?: EventoPreparacion[];
}

export interface RespuestaPreparacion {
  dias: TecnicoDiaPreparacion[];
  generado: string;
  // Cuándo se leyó Odoo por última vez (la API puede responder con lo guardado). Ausente en respuestas de una API anterior.
  odooAt?: string;
}

// Viaje abierto (en camino / en sitio) que nadie cerró — ver api/src/controllers/visitasAbiertas.controller.ts.
export interface VisitaAbierta {
  _id: string;
  tareaOdooId: number;
  fecha: string;
  estado: 'en_camino' | 'en_sitio';
  // El técnico la suspendió para atender otra tarea cercana (caso excepcional).
  suspendida?: boolean;
  motivoSuspension?: string;
  tecnico: { nombre: string; email: string } | null;
  cliente: string;
  // Qué tarea es en Odoo (null si Odoo no respondió) y el ticket del que nace; las hojas son las de esa tarea en cualquier estado.
  tarea: { nombre: string; etapa: string | null; url: string; unidades: { id: number; nombre: string; cerrada: boolean }[] } | null;
  ticket: { numero: string; titulo: string; url: string } | null;
  hojas: { codigoActa: string; matricula: string; estado: EstadoConformidad; tipoServicio: TipoServicio | null; unidad: string }[];
  enCaminoAt: string | null;
  enSitioAt: string | null;
  horasAbierta: number;
  hojasCompletas: number;
  otroTecnicoTermino: boolean;
  sospechosa: boolean;
}

export interface Usuario {
  _id: string;
  firebaseUid?: string;
  email: string;
  nombre: string;
  role: UsuarioRole;
  legajo: string;
  activo: boolean;
  // Mirrors api/src/models/Usuario.ts's odooUserId — el res.users de Odoo
  // que representa a este técnico en el calendario de Field Service.
  odooUserId: number | null;
  // True for the one superadmin account whose role/activo the API refuses to
  // change — see api/src/services/usuario.service.ts.
  protegido: boolean;
  // Técnico habilitado para auditar servicios de otros (sección Auditorías de la PWA).
  esAuditor?: boolean;
  createdAt: string;
  updatedAt: string;
}

// Mirrors api/src/models/Conformidad.ts — this is the server/Mongo document
// shape, distinct from @wara/shared's ConformidadRecord (the mobile app's
// local offline-first record, which carries mobile-only fields like
// syncStatus and dataUrl-based photos/signatures).
export type EstadoConformidad = 'borrador_pre' | 'pendiente_post' | 'completo';

export interface Foto {
  id: string;
  // Ausente en fotos sincronizadas antes de que el servidor empezara a
  // persistir este campo.
  slotKey?: string;
  // Ausentes cuando `motivo` está seteado (el técnico no pudo sacar esta
  // foto — ver GalleryPhotoCapture en la PWA): no hay nada subido a R2.
  url?: string;
  key?: string;
  motivo?: string;
  // Qué encontró el técnico en la foto extra del PRE — solo panel, no va al PDF.
  descripcion?: string;
  // Ausente = 'image/jpeg' (fotos existentes). 'video/webm' es un video
  // corto de verificación (Pantalla N° de serie / Cámaras ADAS, ver
  // GalleryPhotoCapture `allowVideo` en la PWA) — hay que renderizarlo como
  // <video>, no <img>.
  mimeType?: 'image/jpeg' | 'image/png' | 'video/webm';
}

export interface Firma {
  url?: string;
  key?: string;
  firmedAt?: string;
  satisfaccion?: SatisfaccionFirma | null;
  motivo?: string;
  clienteAusente?: boolean;
  nombreFirmante?: string;
  dniFirmante?: string;
  cargoFirmante?: string;
  // Firma pedida por link al celular del cliente: hecha (remota), esperando (linkEnEspera) o vencida sin firma (linkVencido).
  remota?: { via: 'link' };
  linkEnEspera?: boolean;
  linkVencido?: { venceAt: string };
}

export interface AltaCheck {
  checked: boolean;
  usuarioId: string | null;
  fecha: string | null;
}

export interface AltaEquipo {
  mesaAyuda: AltaCheck;
  coordinacion: AltaCheck;
}

export interface TicketOdoo {
  numero: string;
  odooId: number | null;
  clienteOdoo: string;
  verified: boolean;
}

// Solo se completa cuando tipoServicio es 'cambio_equipo' Y la hoja usa el
// esquema nuevo de 2 hojas vinculadas (retiro + instalación) — las hojas
// cambio_equipo históricas (1 sola hoja) no tienen esto seteado.
export interface CambioEquipo {
  rol: 'retiro' | 'instalacion';
  parejaId: string | null;
}

// Cambio de unidad (tipoServicio 'cambio_unidad'): una hoja por unidad. `completo`: las dos hojas son un solo trabajo
// (cambio completo). `desdeRetiro`: el destino instala el equipo que entregó el cliente en un acta de la unidad de origen.
export interface CambioUnidad {
  rol: 'origen' | 'destino';
  parejaId?: string | null;
  completo?: boolean;
  desdeRetiro?: { clientId: string; unidad?: string } | null;
}

// Cambio de unidad con el equipo entregado por el cliente: la unidad vieja tiene un ACTA y la nueva una HOJA. El API arma el resumen de cada lado
// para verlo en el otro (ver api/src/services/cambioUnidadVinculo.service.ts).
export interface IncidenciaResumenDoc {
  tipo: string;
  estado: string;
  motivo: string;
  fecha: string;
  propuestaInicio: string | null;
  propuestaFin: string | null;
  motivoRechazo: string;
  motivoCancelacion?: string;
  // Quién canceló (nombre o email) y cuándo, si estado === 'cancelada'.
  canceladaPor?: string | null;
  canceladaAt?: string | null;
}
export interface DestinoActaDoc {
  _id: string;
  numero: string;
  codigoActa: string;
  matricula: string;
  status: EstadoConformidad;
  fecha: string;
  subtareaOdooId: number | null;
  incidencia: IncidenciaResumenDoc | null;
}
export interface ActaOrigenDoc {
  _id: string;
  fecha: string;
  subtareaNombre: string;
  clienteNombre: string;
  equipo: { numero: string; imei: string; estado: string };
  entregoNombre: string;
  observaciones: string;
  firmaUrl: string | null;
  pdfAt: string | null;
  tareaOdooId: number | null;
}

// Resultado acotado de GET /conformidades/cambio-equipo/retiros-pendientes —
// ver api/src/controllers/conformidades.controller.ts's getRetirosPendientes.
export interface RetiroPendiente {
  _id: string;
  numero: string;
  codigoActa: string;
  cliente: string;
  matricula: string;
  fecha: string;
}

export interface Phase {
  checklist: Checklist;
  fallaDetalle?: string;
  item6AirbagDetalle?: string;
  item6GuineDetalle?: string;
  item6AlternadorDetalle?: string;
  item6PresionDetalle?: string;
  item6TempDetalle?: string;
  item1Detalle?: string;
  item1IgnicionDetalle?: string;
  item2Detalle?: string;
  item3Detalle?: string;
  item4Detalle?: string;
  item5Detalle?: string;
  item7Detalle?: string;
  item8Detalle?: string;
  observaciones: string;
  // Solo para el panel: nunca se imprime en el PDF que ve el cliente.
  observacionesInternas?: string;
  fotos: Foto[];
  firma: Firma | null;
}

export type EstadoVerificacionEquipo = 'verificado' | 'con_problemas' | 'sin_verificar';

export interface VerificacionEquipo {
  estado: EstadoVerificacionEquipo;
  problemas: string[];
  avanzoBajoResponsabilidad: boolean;
  intentos?: number | null;
  // La unidad no tiene batería: el equipo no se pudo probar (no es "bajo responsabilidad").
  sinBateria?: boolean;
  at: string | null;
}

export interface ConformidadDoc {
  // Solo el destino de un cambio de unidad con el equipo entregado por el cliente: su acta de origen y el último reporte de esta unidad.
  actaOrigen?: ActaOrigenDoc | null;
  incidencia?: IncidenciaResumenDoc | null;
  // Posible duplicado de otra hoja de la misma unidad y día; 'pendiente' frena el envío a Odoo hasta que se libere.
  duplicado?: { de: string; estado: 'pendiente' | 'liberada'; detectadoAt: string; revisadoAt: string | null } | null;
  _id: string;
  clientId: string;
  codigoActa: string;
  tipoServicio: TipoServicio | null;
  motivoIntervencion?: MotivoIntervencion | null;
  motivoIntervencionDetalle?: string;
  actualizacionSobre?: ActualizacionSobre | null;
  actualizacionNumero?: string;
  elementosIntervenidos?: Record<string, AccionElemento>;
  elementosIntervenidosDetalle?: Record<string, DetalleElementoIntervenido>;
  // Reinicio / actualización: qué se reinició o actualizó -> N° de serie (ver DispositivoAccion en @wara/shared).
  dispositivosAccion?: Partial<Record<DispositivoAccion, string>>;
  // Dónde quedó instalado el equipo (texto libre del técnico, junto a la foto de ubicación). No va al PDF.
  ubicacionEquipo?: string;
  // Desinstalación de una unidad destruida, chocada o incendiada: se salteó el checklist (ver UnidadNoRevisable en @wara/shared).
  unidadNoRevisable?: UnidadNoRevisable | null;
  // Acta de equipo no encontrado (extravío): se fue a intervenir el equipo y no estaba; PRE y POST vacíos.
  extravioEquipo?: { detalle: string; equipo?: { modelo: string; imei: string } } | null;
  // Desinstalación: el cliente avisó que ya habían desinstalado el equipo y no lo encuentra o lo perdió.
  cambioEquipoRazon?: CambioEquipoRazon | null;
  cambioEquipoRazonDetalle?: string;
  // Intervención que además instala un sensor o módulo (ver ocultaCambioEquipoEnPdf en @wara/shared).
  instalaSensorModulo?: boolean;
  // Intervención que requiere otro técnico; procesadaAt/subtareaNuevaOdooId/error los completa la API al crear la subtarea en Odoo.
  derivacion?: { requerida: boolean; motivo: string; procesadaAt?: string | null; subtareaNuevaOdooId?: number | null; error?: string } | null;
  numero: string;
  cliente: string;
  fecha: string;
  hora: string;
  fechaHora?: string;
  matricula: string;
  // Ausente = 'vehiculo'. 'otro_equipo': surtidor, generador, etc. (sin patente ni tablero).
  tipoUnidad?: 'vehiculo' | 'otro_equipo';
  instalador: string;
  tecnicoId?: string;
  responsableEmpresa: string;
  status: EstadoConformidad;
  origen: string;
  pre: Phase;
  post: Phase;
  equipo: Equipo;
  altaEquipo: AltaEquipo;
  ticketOdoo: TicketOdoo | null;
  cambioEquipo: CambioEquipo | null;
  cambioUnidad?: CambioUnidad | null;
  // Verificación del equipo en el paso de control de la PWA. `avanzoBajoResponsabilidad`: el técnico avanzó igual
  // con el equipo sin confirmar. null/ausente = hoja anterior a este dato.
  verificacionEquipo?: VerificacionEquipo | null;
  // Auditoría de equipo contra bo3: 'no_coincide' = el equipo cargado figura en otra unidad (o la unidad tiene otro equipo).
  validacionUnidad?: { estado: 'coincide' | 'no_coincide' | 'sin_unidad'; detalle: string; at?: string | null } | null;
  // Set once the app has generated and uploaded the PDF report (see
  // mobile/src/sync/sync.ts) — null until then, e.g. for borrador_pre records.
  pdfReporte: { url: string; key: string } | null;
  // Horas reales en el teléfono del técnico (fin del PRE y firma del POST) y cuándo el servidor recibió la hoja completa.
  // createdAt es cuándo llegó el PRE. Ausentes en hojas anteriores a este dato. Ver lib/llegadaTarde.ts.
  preFinalizadoAt?: string | null;
  completadoAt?: string | null;
  completoRecibidoAt?: string | null;
  // Última llegada al servidor (el PRE, o el POST si ya está completa). Hojas anteriores: scripts/backfillLlegadaAt.ts del API.
  llegadaAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUsuarioInput {
  email: string;
  nombre: string;
  legajo?: string;
  role: UsuarioRole;
  activo: boolean;
}

export interface CreateUsuarioResponse {
  usuario: Usuario;
  tempPassword?: string;
}

export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// Mirrors api/src/services/calendarTask.service.ts
export interface CalendarSubtask {
  id: number;
  name: string;
  stage: string | null;
  technicianName: string | null;
  isClosed: boolean;
  description: string | null;
  odooUrl: string;
}

export interface CalendarTask {
  id: number;
  // Identifica sin ambigüedad ESTA franja puntual (`${id}:${start}:${end}`)
  // — el mismo `id` de Odoo puede aparecer en más de una CalendarTask a la
  // vez (una por cada fecha real distinta entre las subtareas del lote, ver
  // calendarTask.service.ts en el API). Usarlo como key de React y como
  // identidad de estado (drag, pendingMoves), nunca `id` solo.
  occurrenceKey: string;
  // true cuando esta franja no es la fecha propia de la tarea padre en Odoo
  // — nació de que 1+ subtareas se reprogramaron a otra fecha. De solo
  // lectura en el calendario del panel (ver CalendarGrid.tsx): para
  // reprogramarla más se usa Incidencias → Reprogramar.
  isSplitOccurrence: boolean;
  title: string;
  start: string;
  end: string | null;
  technicianId: number | null;
  technicianName: string | null;
  partnerName: string | null;
  stage: string | null;
  description: string | null;
  odooUrl: string;
  subtaskCount: number;
  subtasks: CalendarSubtask[];
  // El helpdesk.ticket del que nace esta tarea de FSM, cuando existe (ver
  // calendarTask.service.ts) — no todas las tareas vienen de un ticket.
  ticketOdoo: { id: number; label: string } | null;
}

export interface OdooTechnician {
  id: number;
  name: string;
}

export interface ListCalendarTasksQuery {
  from: string;
  to: string;
  technicianIds?: number[];
}

// Mirrors api/src/schemas/conformidad.schema.ts's listConformidadesQuerySchema
export interface ListConformidadesQuery {
  page?: number;
  pageSize?: number;
  status?: EstadoConformidad;
  tipoServicio?: TipoServicio;
  // Uno o varios técnicos: ids separados por coma ("a,b,c").
  tecnicoId?: string;
  matricula?: string;
  imei?: string;
  numero?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  search?: string;
  altaMesaAyuda?: 'pendiente' | 'hecho';
  altaCoordinacion?: 'pendiente' | 'hecho';
  // Orden del listado: por fecha del servicio (default) o por cuándo llegó la hoja al servidor.
  orden?: 'servicio' | 'llegada';
  // Tickets cuyo responsable actual en Odoo es una o varias de estas personas: claves separadas por coma ("analia,cinthya,mesa_ayuda").
  ticketResponsable?: string;
  cambioEquipoPendiente?: boolean;
  verificacionEquipo?: EstadoVerificacionEquipo | 'bajo_responsabilidad';
}

// Acta de retiro / entrega de equipo (la hace el técnico desde la PWA, sin PRE ni POST). Ver api/src/models/RetiroEquipo.ts.
export type ModalidadRetiro = 'entrega' | 'deja_para_retirar';
export type EstadoEquipoRetiro = 'completo' | 'danado' | 'incompleto';

export interface RetiroEquipoDoc {
  _id: string;
  tareaOdooId: number;
  subtareaOdooId: number | null;
  subtareaNombre: string;
  ticketOdooId: number | null;
  clienteNombre: string;
  // El listado trae al técnico ya resuelto (nombre y email).
  tecnicoId: { _id: string; nombre?: string; email?: string } | string | null;
  fecha: string; // YYYY-MM-DD
  modalidad: ModalidadRetiro;
  equipo?: { numero?: string; imei?: string; estado?: EstadoEquipoRetiro | '' };
  equiposExtra?: Array<{ numero?: string; imei?: string }>;
  adicionales?: Array<{ nombre: string; recibido: boolean }>;
  entrega?: { nombre?: string; telefono?: string; lugar?: string };
  observaciones?: string;
  // El equipo entregado se instala en otra unidad (cambio de unidad). Dato interno: no figura en el acta ni en Odoo.
  reinstalaEnOtraUnidad?: boolean;
  // La hoja de la unidad nueva donde se instala ese equipo (solo en el listado de actas, solo si reinstalaEnOtraUnidad).
  destino?: DestinoActaDoc | null;
  // El cliente avisó que ya había desinstalado el equipo, pero no lo encuentra o lo extravió: no se recibió ningún equipo.
  equipoExtraviado?: boolean;
  firma?: { url?: string; nombreFirmante?: string; motivo?: string; firmedAt?: string } | null;
  altaEquipo?: AltaEquipo;
  fotos?: Array<{ url: string }>;
  // Envío del PDF del acta al ticket de Odoo (best-effort): cuándo salió, o por qué falló.
  pdfAt?: string | null;
  pdfError?: string;
  createdAt: string;
}

// Mirrors api/src/schemas/retiroEquipo.schema.ts's listRetirosEquipoQuerySchema
export interface ListRetirosEquipoQuery {
  page?: number;
  pageSize?: number;
  fechaDesde?: string;
  fechaHasta?: string;
  modalidad?: ModalidadRetiro;
  // Uno o varios técnicos: ids separados por coma ("a,b,c").
  tecnicoId?: string;
  search?: string;
  altaMesaAyuda?: 'pendiente' | 'hecho';
  altaCoordinacion?: 'pendiente' | 'hecho';
  // Claves separadas por coma: "analia,cinthya,mesa_ayuda".
  ticketResponsable?: string;
}

// Una hoja del Excel ya armada: texto, o número cuando es un dato para sumar o promediar. '' = celda vacía.
export interface HojaExport {
  nombre: string;
  encabezados: string[];
  filas: Array<Array<string | number>>;
  // Tablas extra que van en la MISMA hoja, debajo de la principal (cada una con su título y su encabezado).
  secciones?: Array<{ titulo: string; encabezados: string[]; filas: Array<Array<string | number>> }>;
}

// Respuesta de GET /api/reportes/tecnicos/trabajos/export: el Excel de trabajos de un técnico en un período (conformidades, visitas fallidas
// y retiros de equipo en una sola hoja).
export interface ExportTrabajosTecnicoRespuesta {
  tecnico: string;
  hojas: HojaExport[];
  resumen: { trabajos: number; fallidas: number; retiros: number; madrugada: number };
}

// Exportes mensuales de trabajos por técnico (GET /api/reportes/exportes-trabajos): Excel con estilo, guardados en el servidor.
export interface ExporteTrabajosItem {
  id: string;
  mes: string;
  tecnicoId: string;
  tecnicoNombre: string;
  nombreArchivo: string;
  resumen: { trabajos: number; fallidas: number; retiros: number; madrugada: number };
  origen: 'cron' | 'manual';
  generadoEn: string;
}
export interface ExportesTrabajosRespuesta {
  meses: string[];
  mes: string | null;
  items: ExporteTrabajosItem[];
}
export interface GenerarExportesTrabajosRespuesta {
  mes: string;
  generados: Array<{ tecnico: string; trabajos: number; fallidas: number; retiros: number }>;
  sinActividad: number;
}

// Respuesta de GET /api/conformidades/export: todo lo que muestra el listado con los filtros del momento, en las hojas del Excel
// (la primera con una fila por conformidad, la segunda con una por cada elemento instalado). `total` cuenta conformidades;
// `recortado`: había más que el tope del servidor y el archivo trae solo las primeras.
export interface ExportConformidadesRespuesta {
  hojas: HojaExport[];
  total: number;
  recortado: boolean;
}

// Mirrors api/src/schemas/reporte.schema.ts
export interface ReporteVisitasQuery {
  tecnicoId?: string;
  fechaDesde?: string;
  fechaHasta?: string;
  // Solo lo usa /reportes/visitas — /reportes/tecnicos los ignora (ver
  // api/src/schemas/reporte.schema.ts).
  page?: number;
  pageSize?: number;
}

// Mirrors api/src/services/reportes.service.ts — un renglón por VIAJE
// (VisitaNotificacion), no por Conformidad: una tarea de lote genera varias
// Conformidades para el mismo viaje, así que agrupar por Conformidad inflaba
// "visitas" y duplicaba Salió/Llegó/Terminó. Cliente/tarea siguen viniendo
// de una Conformidad (de exhibición nomás) porque VisitaNotificacion no los
// tiene.
export interface ReporteVisita {
  visitaId: string;
  tareaOdooId: number;
  tareaNombre: string | null;
  cliente: string | null;
  tecnico: string | null;
  estado: 'pendiente' | 'en_camino' | 'en_sitio' | 'completo' | null;
  // false = el técnico cortó este viaje (canceló el borrador antes de
  // terminar, o nunca volvió) sin llegar a 'completo' — sigue siendo un
  // viaje real, no se borra, pero conviene distinguirlo de uno en curso.
  abierta: boolean;
  fecha: string | null;
  hora: string | null;
  enCaminoAt: string | null;
  enSitioAt: string | null;
  completoAt: string | null;
  minutosTraslado: number | null;
  // Tiempo TOTAL en el lugar (llegada → cierre) — incluye instalar todas las
  // unidades del lote más cualquier otro tiempo ahí que no es instalación
  // pura. Ver minutosInstalandoTotal para esa parte sola.
  minutosEnSitio: number | null;
  // Suma estimada de cuánto se tardó instalando cada unidad del lote (ver
  // `unidades` y api/src/services/reportes.service.ts's minutosInstalandoUnidad).
  minutosInstalandoTotal: number | null;
  unidades: ReporteVisitaUnidad[];
}

export interface ReporteVisitaUnidad {
  subtareaOdooId: number | null;
  subtareaNombre: string | null;
  minutosInstalando: number | null;
}

// Mirrors api/src/services/reportes.service.ts getReporteTecnicos — un
// renglón por técnico (no por visita) con sus promedios de tiempo de campo
// y la carga de tareas/subtareas asignada en Odoo Field Service.
export interface ReporteTecnico {
  tecnicoId: string;
  tecnico: string;
  vinculadoOdoo: boolean;
  visitas: number;
  minutosTrasladoProm: number | null;
  minutosEnSitioProm: number | null;
  minutosInstalandoProm: number | null;
  tareasTotal: number;
  tareasCompletadas: number;
  tareasPendientes: number;
  subtareasTotal: number;
  subtareasCompletadas: number;
  subtareasPendientes: number;
}

// Mirrors api/src/models/SubtareaIncidencia.ts — una unidad de un lote que el
// técnico no encontró en el lugar (no genera Conformidad, ver
// ALCANCE_BACKOFFICE.md §14). Coordinación la ve acá para reprogramarla en
// Odoo y marcarla resuelta.
export type EstadoSubtareaIncidencia = 'pendiente_reprogramar' | 'propuesta_pendiente' | 'rechazada' | 'reprogramada' | 'cancelada';

export interface ListSubtareaIncidenciasQuery {
  // Uno o varios estados separados por coma.
  estado?: string;
  page?: number;
  pageSize?: number;
}

export interface SubtareaIncidencia {
  _id: string;
  tareaOdooId: number;
  subtareaOdooId: number;
  subtareaNombre: string;
  // Populado server-side (nombre/email) — ver getSubtareaIncidencias.
  tecnicoId: { _id: string; nombre: string; email: string } | null;
  fecha: string;
  motivo: string;
  estado: EstadoSubtareaIncidencia;
  // 'pre_cancelado': el técnico empezó el PRE y no pudo seguir; puede traer una propuesta de nueva fecha y hora.
  tipo?: 'no_encontrada' | 'pre_cancelado' | 'requiere_otro_tecnico' | 'reprogramado_cliente';
  // 'reprogramado_cliente': el cliente pidió reprogramar en el lugar; la fecha elegida va en propuestaInicio/Fin.
  firmaCliente?: { url: string; nombre: string; dni: string; sinFirma: boolean; motivoSinFirma: string };
  propuestaInicio?: string | null;
  propuestaFin?: string | null;
  motivoRechazo?: string;
  // 'cancelada': coordinación la dio por terminada sin fecha nueva; esta es la causa (quién y cuándo, en resueltaPor / resueltaAt).
  motivoCancelacion?: string;
  clienteNombre?: string;
  ticketOdooId?: number | null;
  // Si el PDF de reprogramación no pudo adjuntarse al ticket de Odoo (la reprogramación igual quedó hecha).
  pdfReprogramacionAt?: string | null;
  pdfReprogramacionError?: string;
  // El API lo manda populado; string (id) en datos o respuestas viejas.
  resueltaPor: { _id: string; nombre?: string; email?: string } | string | null;
  resueltaAt: string | null;
  // Nueva fecha y hora de la visita reprogramada; null en las anteriores a este dato.
  reprogramadaPara?: string | null;
  createdAt: string;
  updatedAt: string;
  // Armados server-side (ver getSubtareaIncidencias) — llevan directo a la
  // subtarea (la unidad puntual a reprogramar) o a la tarea/lote padre en Odoo.
  subtareaOdooUrl: string;
  tareaOdooUrl: string;
}

// Quién recibe el mail.activity de "reprogramar" en Odoo cuando se reporta
// una SubtareaIncidencia (ver IncidenciaDestinatario.ts en el API) —
// configurable desde el panel, independiente de tener cuenta en la app.
export interface IncidenciaDestinatario {
  _id: string;
  odooUserId: number;
  nombre: string;
  createdAt: string;
}

// Flota de VisionBLO (movil/mapa + estado de abono del cliente) — ver flota.service.ts en el
// API. `ultimoReporte` en segundos unix (null = nunca reportó).
export type FlotaCategoria =
  | 'baja_con_corte'
  | 'baja'
  | 'corte_reportando'
  | 'corte_sin_reportar'
  | 'sin_reportar_24h'
  | 'sin_reportar_48h'
  | 'sin_reportar_72h'
  | 'activo_reportando';

export interface FlotaUnidad {
  movilId: number;
  equipoId: number | null;
  nombre: string;
  matricula: string | null;
  interno: string | null;
  clienteId: number;
  clienteNombre: string | null;
  latitud: number;
  longitud: number;
  ultimoReporte: number | null;
  categoria: FlotaCategoria;
  tramoReporte: 'ok' | 'mas_1_dia' | 'mas_1_semana' | 'nunca';
}

export interface FlotaResponse {
  actualizadoAt: string | null;
  unidades: FlotaUnidad[];
}

// Estado en vivo de un equipo (bo3: diagnóstico + módulos + historial) — ver
// equipoEstado.service.ts en el API. Para técnicos el API recorta `posicion` y `movil.cliente`.
export interface ModuloDetectado {
  serie: string;
  descripcion: string;
  advertencia: string | null;
}

export interface EventoEquipo {
  fecha: string;
  evento: string;
  datos: Record<string, unknown>;
}

export interface EstadoEquipo {
  consultadoAt: string;
  equipoId: number;
  nombre?: string | null;
  serie: string | null;
  imei: string | null;
  iccid: string | null;
  simTelefono: string | null;
  simOperador: string | null;
  ultimoReporte: string | null;
  posicion: { latitud: number; longitud: number; fecha: string | null } | null;
  ignicion: { encendida: boolean; fecha: string | null } | null;
  voltajeCargador: number | null;
  bateriaInterna: number | null;
  senalDbm: number | null;
  // Última posición con satélites y HDOP (precisión: más bajo es mejor); null si no hay posición.
  gps?: { satelites: number | null; hdop: number | null; fecha: string } | null;
  posicionFecha?: string | null;
  firmware: { version: string | null; fecha: string | null; actualizacionDisponible: boolean; detalleActualizacion: string | null };
  senalesVistas: { pantalla: boolean; rfid: boolean; fuel: boolean; sim: boolean; corteMotor: boolean; panico: string | null };
  movil: { cliente: string; movil: string; matricula: string | null; baja: boolean; bajaCliente: boolean; corteDeServicio: boolean } | null;
  modulos: { fecha: string | null; detectados: ModuloDetectado[] };
  eventosRecientes: EventoEquipo[];
}

export interface EquipoCoincidencia {
  equipoId: number;
  descripcion: string;
}

// Gráficas de estado de un equipo en un día (bo3 equipo/graficas, consulta en vivo, no se guarda).
export type PuntoGrafica = [number, number | null];

export interface GraficasEquipo {
  equipoId: number;
  fecha: string;
  desde: string;
  hasta: string;
  consultadoAt: string;
  series: {
    bateriaInterna: PuntoGrafica[];
    cargador: PuntoGrafica[];
    senalDbm: PuntoGrafica[];
    velocidad: PuntoGrafica[];
    satelites: PuntoGrafica[];
    hdop: PuntoGrafica[];
    ignicion: PuntoGrafica[];
    presenciaCargador: PuntoGrafica[];
    combustible1: PuntoGrafica[];
    combustible2: PuntoGrafica[];
    combustible3: PuntoGrafica[];
  };
}

// ---- Stock de equipos con N° de serie, cargado a mano (api/src/models/EquipoStock.ts y EquipoStockMovimiento.ts) ----
export type UbicacionEquipo = 'deposito' | 'tecnico' | 'laboratorio' | 'cliente' | 'instalado' | 'baja';
export interface LugarEquipo {
  tipo: UbicacionEquipo | 'externo';
  tecnicoOdooId?: number;
  tecnicoNombre?: string;
  // Cliente o persona del laboratorio que recibió.
  nombre?: string;
}
export interface ResumenStockEquipos {
  deposito: number;
  laboratorio: number;
  enTecnicos: number;
  instalados: number;
  bajas: number;
  depositoPorTipo: { tipo: string; nombre: string; cantidad: number }[];
  ultimoMovimientoAt: string | null;
}
export interface EquipoStockItem {
  id: string;
  serie: string;
  tipo: string;
  tipoNombre: string;
  prefijo: string;
  ubicacion: LugarEquipo;
  ubicacionTexto: string;
  desde: string;
  // Solo en el laboratorio: en qué paso de la revisión está y la nota.
  estadoLab?: EstadoLab | null;
  notaLab?: string;
}
export type EstadoLab = 'en_revision' | 'en_reparacion' | 'listo';
export const ESTADO_LAB_LABEL: Record<EstadoLab, string> = { en_revision: 'En revisión', en_reparacion: 'En reparación', listo: 'Listo (probado)' };
export interface MovimientoEquipo {
  id: string;
  tipo: 'ingreso' | 'baja' | 'entrega' | 'devolucion' | 'laboratorio' | 'instalacion';
  serie: string;
  tipoEquipo: string;
  origen: LugarEquipo;
  destino: LugarEquipo;
  motivo: string;
  referencia: string;
  por: string;
  at: string;
}
export interface FichaEquipo extends EquipoStockItem {
  movimientos: MovimientoEquipo[];
}
export interface PaginaStock<T> {
  total: number;
  pagina: number;
  limite: number;
  items: T[];
}
export interface ResultadoCargaEquipos {
  cargados: { serie: string; tipo: string }[];
  reingresados: string[];
  yaExistian: { serie: string; donde: string }[];
  repetidas: string[];
  invalidas: string[];
  sinReconocer: string[];
}

// Stock por cantidad del depósito (sensores, módulos y materiales), cargado a mano: api/src/models/StockCantidadMovimiento.ts.
export type CategoriaStockCantidad = 'sensor_modulo' | 'material';
export interface SaldoCantidad {
  categoria: CategoriaStockCantidad;
  codigo: string;
  nombre: string;
  saldo: number;
  movimientos: number;
  ultimoAt: string;
}
export interface MovimientoCantidad {
  id: string;
  at: string;
  categoria: CategoriaStockCantidad;
  codigo: string;
  nombre: string;
  // 'entrega' = salió con un remito firmado (la referencia es el N° de remito).
  tipo: 'ingreso' | 'baja' | 'ajuste' | 'entrega' | 'devolucion';
  cantidad: number;
  saldoDespues: number;
  motivo: string;
  referencia: string;
  por: string;
}

// Remito hecho (api/src/services/preparacion.service.ts › listarRemitos): lo que llevó un técnico un día, con sus versiones.
export interface RemitoListado {
  fecha: string;
  tecnicoId: number;
  tecnico: string;
  carga: CargaPreparacion;
  resumen: string;
  preparado: { por: string; at: string } | null;
  // 'firmado' = cerrado por la firma de quien lo recibió; 'borrador' = guardado pero sin firmar. Ausentes en respuestas de una API anterior.
  estado?: 'borrador' | 'firmado';
  firmado?: DatosFirmaRemito | null;
  guardadoPor?: string;
  ultimoCambio: { por: string; at: string };
  versiones: EventoPreparacion[];
}


// ---- Remitos libres y recibos del depósito (api/src/models/Traspaso.ts) ----
export type TipoTraspaso = 'remito' | 'recibo';
export interface ContraparteTraspaso {
  tipo: 'tecnico' | 'cliente' | 'laboratorio';
  tecnicoOdooId?: number | null;
  nombre: string;
}
export interface Traspaso {
  id: string;
  tipo: TipoTraspaso;
  estado: 'borrador' | 'firmado';
  // 'R-000001' / 'RC-000001' al firmar; null en el borrador.
  numero: string | null;
  contraparte: ContraparteTraspaso;
  destinoEquipos: 'deposito' | 'laboratorio';
  carga: CargaPreparacion;
  notas: string;
  creadoPorNombre: string;
  creadoAt: string;
  firmado: { nombre: string; vinculo: VinculoRecibe; at: string } | null;
  stockActualizado: boolean | null;
  stockErrores: string[];
}
export interface TraspasoBody {
  contraparte: ContraparteTraspaso;
  destinoEquipos: 'deposito' | 'laboratorio';
  carga: CargaPreparacion;
  notas: string;
}
export const TIPO_CONTRAPARTE_LABEL: Record<ContraparteTraspaso['tipo'], string> = { tecnico: 'Técnico', cliente: 'Cliente', laboratorio: 'Laboratorio' };
export interface TecnicoDeposito {
  odooId: number;
  nombre: string;
}
