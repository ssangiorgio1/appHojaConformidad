import { analizarSeries, normalizarSerie } from '@wara/shared';
import { EquipoStockModel } from '../models/EquipoStock.js';
import { EquipoStockMovimientoModel } from '../models/EquipoStockMovimiento.js';
import { PreparacionCargaModel } from '../models/PreparacionCarga.js';
import { PreparacionHistorialModel } from '../models/PreparacionHistorial.js';
import { RemitoFirmadoModel } from '../models/RemitoFirmado.js';
import { StockCantidadMovimientoModel } from '../models/StockCantidadMovimiento.js';
import { TraspasoModel } from '../models/Traspaso.js';
import type { CargaDia } from './preparacion.js';
import { lugarTexto } from './stockEquipos.service.js';
import { cantidadesDeCarga, problemasDeRecibo, problemasDeStock, seriesDeCarga, type FichaStock, type UbicacionStock } from './stockRemito.js';

// Remito del depósito ↔ stock real. Al PREPARAR (guardar) y al pedir la firma se revisa que cada serie esté en el depósito y libre; al FIRMAR
// el stock se mueve: los equipos por serie (depósito → quien recibe) y los sensores y módulos por cantidad. Los materiales no se cuentan.

const fechaCorta = (f: string) => f.split('-').reverse().slice(0, 2).join('/');

// Problemas del remito contra el stock (lista vacía = se puede seguir). `ctx` identifica ESTE remito para no contarse a sí mismo: el día y
// técnico (remito de Preparación) o el id del traspaso (remito libre).
export async function revisarStockDeRemito(carga: CargaDia, ctx: { fecha?: string; tecnicoId?: number; traspasoId?: string }): Promise<string[]> {
  const series = seriesDeCarga(carga);
  if (series.length === 0) return [];
  const lista = series.map((s) => s.serie);
  const fichasDb = await EquipoStockModel.find({ serie: { $in: lista } }, { serie: 1, ubicacion: 1 }).lean();
  const fichas = new Map<string, FichaStock>(fichasDb.map((f) => [f.serie, { tipo: f.ubicacion.tipo, texto: lugarTexto(f.ubicacion) }]));

  // La misma serie en el remito de otro técnico o día que todavía no se firmó (los firmados ya movieron el stock y se detectan por la ubicación).
  const propio = ctx.fecha !== undefined && ctx.tecnicoId !== undefined ? { $or: [{ fecha: { $ne: ctx.fecha } }, { tecnicoOdooId: { $ne: ctx.tecnicoId } }] } : {};
  const otras = await PreparacionCargaModel.find({ 'items.serie': { $in: lista }, ...propio }, { fecha: 1, tecnicoOdooId: 1, items: 1 }).lean();
  const enOtroRemito = new Map<string, string>();
  if (otras.length > 0) {
    const firmados = await RemitoFirmadoModel.find({ $or: otras.map((o) => ({ fecha: o.fecha, tecnicoOdooId: o.tecnicoOdooId })) }, { fecha: 1, tecnicoOdooId: 1 }).lean();
    const cerrado = new Set(firmados.map((f) => `${f.fecha}|${f.tecnicoOdooId}`));
    for (const o of otras) {
      if (cerrado.has(`${o.fecha}|${o.tecnicoOdooId}`)) continue;
      const nombre = (await PreparacionHistorialModel.findOne({ fecha: o.fecha, tecnicoOdooId: o.tecnicoOdooId }, { tecnicoNombre: 1 }).lean())?.tecnicoNombre;
      for (const i of o.items) {
        const s = normalizarSerie(i.serie ?? '');
        if (s && lista.includes(s)) enOtroRemito.set(s, `${nombre || `técnico #${o.tecnicoOdooId}`}, ${fechaCorta(o.fecha)}`);
      }
    }
  }
  // Y en un remito libre (traspaso) todavía sin firmar.
  const libres = await TraspasoModel.find(
    { tipo: 'remito', estado: 'borrador', 'carga.items.serie': { $in: lista }, ...(ctx.traspasoId ? { _id: { $ne: ctx.traspasoId } } : {}) },
    { contraparte: 1, carga: 1, createdAt: 1 },
  ).lean();
  for (const t of libres) {
    const items = ((t.carga as CargaDia | null)?.items ?? []) as CargaDia['items'];
    for (const i of items) {
      const s = normalizarSerie(i.serie ?? '');
      if (s && lista.includes(s)) enOtroRemito.set(s, `remito libre a ${t.contraparte.nombre}`);
    }
  }
  return problemasDeStock(series, fichas, enOtroRemito);
}

// Problemas de un recibo contra el stock: lo que llega no puede figurar ya en el depósito.
export async function revisarStockDeRecibo(carga: CargaDia): Promise<string[]> {
  const series = seriesDeCarga(carga);
  if (series.length === 0) return [];
  const fichasDb = await EquipoStockModel.find({ serie: { $in: series.map((s) => s.serie) } }, { serie: 1, ubicacion: 1 }).lean();
  return problemasDeRecibo(series, new Map<string, FichaStock>(fichasDb.map((f) => [f.serie, { tipo: f.ubicacion.tipo, texto: lugarTexto(f.ubicacion) }])));
}

// Mueve el stock de un remito ya firmado. Cada equipo se mueve solo si SIGUE en el depósito (update condicional: dos remitos nunca se llevan la
// misma serie). Lo que no se pudo mover vuelve en `errores` para que quede a la vista en el remito y se revise.
export async function moverStockPorRemito(p: {
  carga: CargaDia;
  receptor: UbicacionStock;
  referencia: string;
  usuarioId: unknown;
  usuarioNombre: string;
}): Promise<{ errores: string[] }> {
  const errores: string[] = [];
  const ahora = new Date();
  const por = p.usuarioId as never;
  const destino = { tipo: p.receptor.tipo, tecnicoOdooId: p.receptor.tecnicoOdooId, tecnicoNombre: p.receptor.tecnicoNombre, nombre: p.receptor.nombre };
  const quien = p.receptor.tipo === 'tecnico' ? p.receptor.tecnicoNombre : p.receptor.nombre;

  for (const s of seriesDeCarga(p.carga)) {
    const antes = await EquipoStockModel.findOneAndUpdate({ serie: s.serie, 'ubicacion.tipo': 'deposito' }, { $set: { ubicacion: destino, desde: ahora } }, { returnDocument: 'before' });
    if (!antes) {
      errores.push(`${s.serie}: ya no estaba en el depósito`);
      continue;
    }
    const mov = await EquipoStockMovimientoModel.create({
      tipo: 'entrega',
      equipoId: antes._id,
      serie: antes.serie,
      tipoEquipo: antes.tipo,
      tipoEquipoNombre: antes.tipoNombre,
      origen: { tipo: 'deposito' },
      destino,
      motivo: quien ? `Entregado a ${quien}` : '',
      referencia: p.referencia,
      por,
      porNombre: p.usuarioNombre,
    });
    await EquipoStockModel.updateOne({ _id: antes._id }, { $set: { ultimoMovimiento: mov._id } });
  }

  // Sensores y módulos por cantidad: baja del saldo del depósito (puede quedar en negativo: avisa en el remito pero no bloquea el trabajo).
  for (const c of cantidadesDeCarga(p.carga)) {
    try {
      const [r] = await StockCantidadMovimientoModel.aggregate<{ saldo: number }>([{ $match: { codigo: c.codigo } }, { $group: { _id: null, saldo: { $sum: '$cantidad' } } }]);
      await StockCantidadMovimientoModel.create({
        categoria: 'sensor_modulo',
        codigo: c.codigo,
        nombre: c.nombre,
        tipo: 'entrega',
        cantidad: -c.cantidad,
        saldoDespues: (r?.saldo ?? 0) - c.cantidad,
        motivo: quien ? `Entregado a ${quien}` : '',
        referencia: p.referencia,
        por,
        porNombre: p.usuarioNombre,
      });
    } catch (err) {
      errores.push(`${c.nombre}: no se pudo descontar (${err instanceof Error ? err.message : 'error'})`);
    }
  }
  return { errores };
}

// Mueve el stock de un RECIBO ya firmado: lo que llegó entra al depósito (o al laboratorio, a revisar). Un equipo que el stock no conocía se da
// de alta; uno que estaba afuera (técnico, cliente, laboratorio, instalado, baja) se mueve solo si SIGUE afuera. Sensores y módulos suman al
// saldo del depósito; los materiales no se cuentan. Lo que no se pudo mover vuelve en `errores`.
export async function recibirStockPorRecibo(p: {
  carga: CargaDia;
  origen: UbicacionStock;
  destino: 'deposito' | 'laboratorio';
  referencia: string;
  usuarioId: unknown;
  usuarioNombre: string;
}): Promise<{ errores: string[] }> {
  const errores: string[] = [];
  const ahora = new Date();
  const por = p.usuarioId as never;
  const origen = { tipo: p.origen.tipo, tecnicoOdooId: p.origen.tecnicoOdooId, tecnicoNombre: p.origen.tecnicoNombre, nombre: p.origen.nombre };
  const aLab = p.destino === 'laboratorio';
  const quien = p.origen.tipo === 'tecnico' ? p.origen.tecnicoNombre : p.origen.nombre;
  const motivo = quien ? `Recibido de ${quien}` : 'Recibido';
  const ubicacionNueva = { tipo: p.destino };

  for (const s of seriesDeCarga(p.carga)) {
    try {
      const ficha = await EquipoStockModel.findOne({ serie: s.serie });
      if (!ficha) {
        const tipo = analizarSeries([s.serie]).validas[0]?.tipo;
        const eq = await EquipoStockModel.create({
          serie: s.serie,
          tipo: tipo?.codigo ?? 'otro',
          tipoNombre: tipo?.nombre ?? 'Sin reconocer',
          prefijo: s.serie.slice(0, 4),
          ubicacion: ubicacionNueva,
          ...(aLab ? { estadoLab: 'en_revision' } : {}),
          desde: ahora,
        });
        const mov = await EquipoStockMovimientoModel.create({ tipo: 'devolucion', equipoId: eq._id, serie: eq.serie, tipoEquipo: eq.tipo, tipoEquipoNombre: eq.tipoNombre, origen, destino: ubicacionNueva, motivo: `${motivo} (alta por recibo)`, referencia: p.referencia, por, porNombre: p.usuarioNombre });
        await EquipoStockModel.updateOne({ _id: eq._id }, { $set: { ultimoMovimiento: mov._id } });
        continue;
      }
      const antes = await EquipoStockModel.findOneAndUpdate(
        { _id: ficha._id, 'ubicacion.tipo': { $ne: 'deposito' } },
        { $set: { ubicacion: ubicacionNueva, desde: ahora, ...(aLab ? { estadoLab: 'en_revision' } : {}) }, ...(aLab ? {} : { $unset: { estadoLab: '', notaLab: '' } }) },
        { returnDocument: 'before' },
      );
      if (!antes) {
        errores.push(`${s.serie}: ya figuraba en el depósito`);
        continue;
      }
      const mov = await EquipoStockMovimientoModel.create({ tipo: 'devolucion', equipoId: antes._id, serie: antes.serie, tipoEquipo: antes.tipo, tipoEquipoNombre: antes.tipoNombre, origen, destino: ubicacionNueva, motivo, referencia: p.referencia, por, porNombre: p.usuarioNombre });
      await EquipoStockModel.updateOne({ _id: antes._id }, { $set: { ultimoMovimiento: mov._id } });
    } catch (err) {
      errores.push(`${s.serie}: ${err instanceof Error ? err.message : 'error'}`);
    }
  }

  for (const c of cantidadesDeCarga(p.carga)) {
    try {
      const [r] = await StockCantidadMovimientoModel.aggregate<{ saldo: number }>([{ $match: { codigo: c.codigo } }, { $group: { _id: null, saldo: { $sum: '$cantidad' } } }]);
      await StockCantidadMovimientoModel.create({ categoria: 'sensor_modulo', codigo: c.codigo, nombre: c.nombre, tipo: 'devolucion', cantidad: c.cantidad, saldoDespues: (r?.saldo ?? 0) + c.cantidad, motivo, referencia: p.referencia, por, porNombre: p.usuarioNombre });
    } catch (err) {
      errores.push(`${c.nombre}: no se pudo sumar (${err instanceof Error ? err.message : 'error'})`);
    }
  }
  return { errores };
}
