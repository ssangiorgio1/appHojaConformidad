// Excel mensual de trabajos por técnico (uno por técnico, mismo formato que Trabajos_Gabriel_Scaloni_10-13nov2026.xlsx). SOLO LECTURA de Mongo.
//
// Uso (a fin de mes):   PERMITIR_BASE_REAL=1 tsx scripts/exportarTrabajosMensual.ts <AAAA-MM> [carpeta de salida]
//   Ej.: PERMITIR_BASE_REAL=1 tsx scripts/exportarTrabajosMensual.ts 2026-11
//   Sin carpeta de salida: C:\Users\<usuario>\Downloads\Trabajos_tecnicos_<AAAA-MM>
//
// Qué cuenta en el mes:
//   - Cada hoja pertenece al día de su inicio (fecha + hora locales). Los servicios de MADRUGADA (de 00:00 a 05:59) cuentan como del día
//     anterior: un trabajo de la noche del 30/11 que pasó al 1/12 entra en noviembre, y uno de las 02:00 del 1/11 entra en octubre.
//     En Observaciones se aclara "Madrugada: ..." para esas hojas.
//   - Una hoja entra al Excel de un técnico si fue su PRE o su POST (tecnicoId / tecnicoIdPost) o figura como instalador.
//   - Se excluyen las hojas borradas y los borradores de PRE (no son servicios hechos). Las pendientes de POST entran marcadas en amarillo.
//   - Debajo de los trabajos va una tabla con las VISITAS FALLIDAS / reprogramaciones del técnico (SubtareaIncidencia, por su fecha y tecnicoId).
//     Un técnico sin hojas pero con visitas fallidas también recibe su Excel.
//   - Se excluyen técnicos de la lista EXCLUIDOS y los usuarios de prueba.
// El armado del .xlsx lo hace scripts/exportarTrabajosMensual.py (openpyxl); este script solo junta los datos y lo llama.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { ACCION_ELEMENTO_LABELS, EQUIP_ITEM_PHOTO_LABEL, detalleElementoTexto } from '@wara/shared';
import { connectDB } from '../src/config/db.js';
import { ConformidadModel } from '../src/models/Conformidad.js';
import { SubtareaIncidenciaModel } from '../src/models/SubtareaIncidencia.js';
import { UsuarioModel } from '../src/models/Usuario.js';

const EXCLUIDOS = ['Renzo Gonzalez', 'Pablo Gonzalez', 'Fernando Correa'];
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const excluidos = new Set(EXCLUIDOS.map(norm));
const esPrueba = (nombre: string) => /prueba/i.test(nombre);

const mes = process.argv[2];
if (!mes || !/^\d{4}-\d{2}$/.test(mes)) {
  console.error('Uso: tsx scripts/exportarTrabajosMensual.ts <AAAA-MM> [carpeta de salida]');
  process.exit(1);
}
const salida = process.argv[3] ?? path.join(os.homedir(), 'Downloads', `Trabajos_tecnicos_${mes}`);
fs.mkdirSync(salida, { recursive: true });

// Instante local de inicio de la hoja, corrido 6 h atrás: así la madrugada cae en el día anterior.
function diaDeTurno(fecha: string, hora: string): string {
  const [h, m] = (hora || '12:00').split(':').map(Number);
  const d = new Date(Date.UTC(+fecha.slice(0, 4), +fecha.slice(5, 7) - 1, +fecha.slice(8, 10), h ?? 12, m ?? 0));
  d.setUTCHours(d.getUTCHours() - 6);
  return d.toISOString().slice(0, 10);
}
const esMadrugada = (hora: string) => (Number((hora || '12:00').split(':')[0]) || 12) < 6;

// Desde 2 días antes del mes hasta 2 días después: sobra para atrapar la madrugada de los bordes; el filtro fino es diaDeTurno.
const [anio, mm] = mes.split('-').map(Number) as [number, number];
const pad = (n: number) => String(n).padStart(2, '0');
const desde = new Date(Date.UTC(anio, mm - 1, 1) - 2 * 864e5).toISOString().slice(0, 10);
const hasta = new Date(Date.UTC(anio, mm, 1) + 2 * 864e5).toISOString().slice(0, 10);

await connectDB();
const tecnicos = (await UsuarioModel.find({ role: 'tecnico' }, { nombre: 1 }).lean()) as Array<{ _id: mongoose.Types.ObjectId; nombre: string }>;
const elegibles = tecnicos.filter((t) => !excluidos.has(norm(t.nombre)) && !esPrueba(t.nombre));
const nombrePorId = new Map(tecnicos.map((t) => [String(t._id), t.nombre]));

const docs = (await ConformidadModel.find({ fecha: { $gte: desde, $lte: hasta }, deletedAt: null, status: { $ne: 'borrador_pre' } }).sort({ fecha: 1, hora: 1 }).lean()) as any[];
// Una incidencia (ej. PRE cancelado) de una unidad que ESE MISMO DÍA tiene hoja de conformidad no fue una visita fallida: el servicio se hizo
// (típico: se canceló el PRE por tipo de servicio mal elegido y la hoja se cargó aparte). Se descartan.
const hojaDelDia = new Set(docs.flatMap((d) => [d.subtareaOdoo?.id, ...(d.subtareaOdoo?.mergedTaskIds ?? [])].filter(Boolean).map((id: number) => `${id}|${d.fecha}`)));
const incidencias = ((await SubtareaIncidenciaModel.find({ fecha: { $gte: desde, $lte: hasta } }).sort({ fecha: 1 }).lean()) as any[]).filter(
  (i) => !hojaDelDia.has(`${i.subtareaOdooId}|${i.fecha}`),
);
const porId = new Map(docs.map((d) => [String(d._id), d]));

const etiqueta = (k: string, e: Record<string, any>) => {
  const cant = String(e[`${k}Cantidad`] ?? '').trim();
  return (EQUIP_ITEM_PHOTO_LABEL[k] ?? k) + (cant ? ` x${cant}` : '');
};

function aplanar(d: any) {
  const e = d.equipo ?? {};
  const instalados = Object.keys(EQUIP_ITEM_PHOTO_LABEL).filter((k) => e[k] && !k.endsWith('Cantidad')).map((k) => etiqueta(k, e));
  const retirados = String(e.elementosRetirados ?? '').split(',').map((k) => k.trim()).filter((k) => EQUIP_ITEM_PHOTO_LABEL[k]).map((k) => EQUIP_ITEM_PHOTO_LABEL[k]!);
  const intervenidos = Object.entries(d.elementosIntervenidos ?? {}).map(([k, accion]) => {
    const det = detalleElementoTexto(accion as any, d.elementosIntervenidosDetalle?.[k]);
    return `${EQUIP_ITEM_PHOTO_LABEL[k] ?? k}: ${ACCION_ELEMENTO_LABELS[accion as keyof typeof ACCION_ELEMENTO_LABELS] ?? accion}${det ? ` (${det})` : ''}`;
  });
  const pareja = d.cambioUnidad?.parejaId ? porId.get(String(d.cambioUnidad.parejaId)) : undefined;
  return {
    codigoActa: d.codigoActa,
    ticket: d.ticketOdoo?.numero ?? '',
    fecha: d.fecha,
    hora: d.hora ?? '',
    madrugada: esMadrugada(d.hora ?? ''),
    status: d.status,
    cliente: d.cliente ?? '',
    matricula: d.matricula ?? '',
    tipoUnidad: d.tipoUnidad ?? 'vehiculo',
    tipoServicio: d.tipoServicio ?? 'instalacion',
    motivo: d.motivoIntervencion ?? null,
    razon: d.cambioEquipoRazon ?? null,
    diagnostico: d.motivoIntervencionDetalle ?? '',
    actualizacionSobre: d.actualizacionSobre ?? null,
    actualizacionNumero: d.actualizacionNumero ?? '',
    modelo: e.modelo ?? '',
    imei: e.imei ?? '',
    modeloInstalado: e.modeloInstalado ?? '',
    imeiInstalado: e.imeiInstalado ?? '',
    odometro: e.controlOdometro ?? '',
    horometro: e.controlHorometro ?? '',
    equipoRetiradoSinSerie: e.equipoRetiradoSinSerie ?? '',
    instalados,
    retirados,
    intervenidos,
    preObs: d.pre?.observaciones ?? '',
    postObs: d.post?.observaciones ?? '',
    ubicacion: d.ubicacionEquipo ?? '',
    unidadNoRevisable: d.unidadNoRevisable ?? null,
    extravio: d.extravioEquipo ?? null,
    cuRol: d.cambioUnidad?.rol ?? null,
    pareja: pareja ? { codigoActa: pareja.codigoActa, fecha: pareja.fecha } : null,
    tecnicoPre: nombrePorId.get(String(d.tecnicoId)) ?? d.instalador ?? '',
    tecnicoPost: d.tecnicoIdPost ? (nombrePorId.get(String(d.tecnicoIdPost)) ?? '') : '',
  };
}

const salidaTecnicos: Array<{ nombre: string; hojas: ReturnType<typeof aplanar>[]; fallidas: unknown[] }> = [];
for (const t of elegibles) {
  const mias = docs.filter(
    (d) =>
      (String(d.tecnicoId) === String(t._id) || String(d.tecnicoIdPost) === String(t._id) || norm(d.instalador ?? '') === norm(t.nombre)) &&
      diaDeTurno(d.fecha, d.hora).startsWith(mes),
  );
  const fallidas = incidencias
    .filter((i) => String(i.tecnicoId) === String(t._id) && String(i.fecha).startsWith(mes))
    .map((i) => ({
      fecha: i.fecha,
      cliente: i.clienteNombre ?? '',
      ticket: i.ticketOdooId ?? '',
      unidad: i.subtareaNombre ?? '',
      tipo: i.tipo ?? 'no_encontrada',
      estado: i.estado ?? '',
      motivo: i.motivo ?? '',
      motivoCancelacion: i.motivoCancelacion ?? '',
      reprogramadaPara: i.reprogramadaPara ? new Date(i.reprogramadaPara).toISOString() : null,
    }));
  salidaTecnicos.push({ nombre: t.nombre, hojas: mias.map(aplanar), fallidas });
}
await mongoose.disconnect();

const jsonPath = path.join(os.tmpdir(), `trabajos_mensual_${mes}.json`);
fs.writeFileSync(jsonPath, JSON.stringify({ mes, tecnicos: salidaTecnicos }), 'utf8');
const py = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'exportarTrabajosMensual.py');
execFileSync('python', [py, jsonPath, salida], { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
console.log(`\nExcluidos: ${EXCLUIDOS.join(', ')}. Carpeta: ${salida}`);
process.exit(0);
