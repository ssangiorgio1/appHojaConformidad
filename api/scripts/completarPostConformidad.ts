// Completa EXTRAORDINARIAMENTE el POST de una conformidad que ya tiene el PRE hecho desde la app (status pendiente_post).
// Hermano de cargarConformidad.ts (que crea la hoja entera desde cero). NO toca Odoo: ni marca la subtarea, ni cierra
// la visita, ni sube el PDF al ticket; el PDF queda en carpetaPdf (o junto a la config) y se sube a mano.
//
// Uso (Atlas real): PERMITIR_BASE_REAL=1 tsx scripts/completarPostConformidad.ts <config.json> [--pasos 1,2,3,4|todo]
// Sin --pasos corre solo el 1 (resumen, no escribe). Ejemplo de config: scripts/conformidades-extra/post-KRSW79.json
//
// Pasos: 1 resumen (no escribe) · 2 subir fotos POST a R2 (<config>.estado.json) · 3 completar POST en Mongo · 4 PDF
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { ConformidadModel } from '../src/models/Conformidad.js';
import { buildObjectKey, uploadBuffer } from '../src/services/r2.service.js';
import { buildConformidadPdfBuffer } from '../src/services/pdf.service.js';

interface FotoCfg {
  slot: string;
  archivo: string;
}
interface Config {
  codigoActa: string;
  fechaPost: string; // YYYY-MM-DD
  horaPost: string; // HH:MM
  copiarChecklistPre?: boolean; // default true: el POST repite checklist y detalles del PRE
  observacionesPost?: string;
  // No figuran en el PDF (solo panel).
  observacionesInternasPost?: string;
  // Correcciones de lo que cargó el técnico en el PRE (opcionales).
  tipoServicio?: 'instalacion' | 'desinstalacion' | 'reparacion' | 'cambio_equipo';
  matricula?: string;
  // Slot de foto PRE -> slot nuevo (ej. al pasar de reparación a instalación, 'estado_equipo_prereparacion' -> 'extra').
  reasignarSlotsPre?: Record<string, string>;
  equipo: Record<string, string>;
  carpetaFotos: string;
  fotosPost: FotoCfg[];
  carpetaPdf?: string;
}
interface FotoSubida {
  id: string;
  slotKey: string;
  url: string;
  key: string;
  mimeType: 'image/jpeg';
}

const DETALLES = ['item1Detalle', 'item2Detalle', 'item3Detalle', 'item4Detalle', 'item5Detalle', 'fallaDetalle', 'item6AirbagDetalle', 'item6GuineDetalle', 'item6AlternadorDetalle', 'item6PresionDetalle', 'item6TempDetalle', 'item7Detalle', 'item8Detalle'] as const;

const cfgPath = path.resolve(process.argv[2] ?? '');
if (!process.argv[2] || !fs.existsSync(cfgPath)) {
  console.error('Uso: tsx scripts/completarPostConformidad.ts <config.json> [--pasos 1,2,3,4|todo]');
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Config;
const estadoPath = cfgPath.replace(/\.json$/i, '') + '.estado.json';
const fotoPath = (x: FotoCfg) => path.resolve(cfg.carpetaFotos, x.archivo);
const buscar = async () => {
  const doc = await ConformidadModel.findOne({ codigoActa: cfg.codigoActa, deletedAt: null });
  if (!doc) throw new Error(`No existe ${cfg.codigoActa}`);
  return doc;
};

async function paso1() {
  const doc = await buscar();
  console.log(`${doc.codigoActa}  ${doc.tipoServicio}  ${doc.matricula}  ${doc.cliente}  status=${doc.status}  ticket ${doc.ticketOdoo?.numero ?? '-'}`);
  console.log(`PRE: ${doc.pre.fotos.length} fotos · POST actual: ${doc.post.fotos.length} fotos, firma ${doc.post.firma ? 'sí' : 'no'}`);
  for (const x of cfg.fotosPost) console.log(`  POST ${x.slot.padEnd(14)} ${fs.existsSync(fotoPath(x)) ? 'ok   ' : 'FALTA'} ${x.archivo}`);
  console.log('equipo a setear:', cfg.equipo);
  if (cfg.tipoServicio && cfg.tipoServicio !== doc.tipoServicio) console.log(`tipoServicio: ${doc.tipoServicio} -> ${cfg.tipoServicio}`);
  if (cfg.matricula && cfg.matricula.toUpperCase() !== doc.matricula) console.log(`matricula: ${doc.matricula} -> ${cfg.matricula.toUpperCase()}`);
  for (const [de, a] of Object.entries(cfg.reasignarSlotsPre ?? {})) {
    const n = doc.pre.fotos.filter((f) => f.slotKey === de).length;
    if (n) console.log(`fotos PRE: ${n} de '${de}' -> '${a}'`);
  }
  console.log(`observaciones POST (PDF): ${cfg.observacionesPost ?? ''}`);
  console.log(`observaciones internas POST (no PDF): ${cfg.observacionesInternasPost ?? ''}`);
  console.log(`fotos subidas (estado.json): ${fs.existsSync(estadoPath) ? 'sí' : 'no'}`);
}

async function paso2() {
  const doc = await buscar();
  for (const x of cfg.fotosPost) if (!fs.existsSync(fotoPath(x))) throw new Error(`No existe ${fotoPath(x)}`);
  const out: FotoSubida[] = [];
  for (let i = 0; i < cfg.fotosPost.length; i++) {
    const x = cfg.fotosPost[i];
    const key = buildObjectKey({ codigoActa: doc.codigoActa, localId: doc.clientId, fecha: doc.fecha, fase: 'post', tipo: 'foto', contentType: 'image/jpeg', indice: i });
    const { publicUrl } = await uploadBuffer(key, fs.readFileSync(fotoPath(x)), 'image/jpeg');
    out.push({ id: `${doc.clientId}-post-extra-${i}`, slotKey: x.slot, url: publicUrl, key, mimeType: 'image/jpeg' });
    console.log(`  subida post ${x.slot}`);
  }
  fs.writeFileSync(estadoPath, JSON.stringify({ post: out }, null, 1));
  console.log(`URLs guardadas en ${estadoPath}`);
}

async function paso3() {
  if (!fs.existsSync(estadoPath)) throw new Error('Primero corré el paso 2 (subir fotos).');
  const { post: fotos } = JSON.parse(fs.readFileSync(estadoPath, 'utf8')) as { post: FotoSubida[] };
  const doc = await buscar();
  if (doc.status === 'borrador_pre') throw new Error('El PRE no está terminado.');
  if (cfg.copiarChecklistPre !== false) {
    Object.assign(doc.post.checklist, JSON.parse(JSON.stringify(doc.pre.checklist)));
    const pre = doc.pre as unknown as Record<string, string>;
    const post = doc.post as unknown as Record<string, string>;
    for (const k of DETALLES) post[k] = pre[k] ?? '';
  }
  doc.post.observaciones = cfg.observacionesPost ?? '';
  if (cfg.observacionesInternasPost !== undefined) doc.post.observacionesInternas = cfg.observacionesInternasPost;
  if (cfg.tipoServicio) doc.tipoServicio = cfg.tipoServicio;
  if (cfg.matricula) doc.matricula = cfg.matricula;
  if (cfg.reasignarSlotsPre) {
    for (const f of doc.pre.fotos) if (f.slotKey && cfg.reasignarSlotsPre[f.slotKey]) f.slotKey = cfg.reasignarSlotsPre[f.slotKey];
    doc.markModified('pre');
  }
  doc.post.fotos = fotos as unknown as typeof doc.post.fotos;
  doc.post.firma = {
    firmedAt: new Date(`${cfg.fechaPost}T${cfg.horaPost}:00-03:00`),
    satisfaccion: null,
    motivo: 'POST cargado de forma extraordinaria',
    clienteAusente: true,
  } as unknown as typeof doc.post.firma;
  Object.assign(doc.equipo, cfg.equipo);
  doc.status = 'completo';
  doc.markModified('post');
  doc.markModified('equipo');
  await doc.save();
  console.log('Completada', doc.codigoActa, String(doc._id));
}

async function paso4() {
  const doc = await buscar();
  const pdf = await buildConformidadPdfBuffer(doc.toObject() as unknown as Parameters<typeof buildConformidadPdfBuffer>[0]);
  const out = path.join(cfg.carpetaPdf ?? path.dirname(cfgPath), `Conformidad-${doc.matricula}-${doc.codigoActa}.pdf`);
  fs.writeFileSync(out, pdf);
  console.log('PDF:', out, `${(pdf.length / 1024).toFixed(0)} KB`);
}

const PASOS: Record<string, () => Promise<void>> = { '1': paso1, '2': paso2, '3': paso3, '4': paso4 };

async function main() {
  const i = process.argv.indexOf('--pasos');
  const arg = i >= 0 ? process.argv[i + 1] : '1';
  const lista = arg === 'todo' ? ['1', '2', '3', '4'] : arg.split(',').map((s) => s.trim());
  await connectDB();
  try {
    for (const p of lista) {
      if (!PASOS[p]) throw new Error(`Paso inválido: ${p}`);
      console.log(`\n=== Paso ${p} ===`);
      await PASOS[p]();
    }
  } finally {
    await mongoose.disconnect();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
