import { normalizarSerie } from '@wara/shared';
import { EquipoStockModel } from '../models/EquipoStock.js';
import { EquipoStockMovimientoModel } from '../models/EquipoStockMovimiento.js';
import { StockMinimoModel } from '../models/StockMinimo.js';

// Laboratorio: equipos que llegaron con un recibo para revisar. Pasan por en revisión → en reparación → listo, y recién "listo" puede volver al
// depósito. Cada cambio queda en el libro de movimientos. Mínimos de stock: por producto, los edita inventario (sin valor = sin alerta).
type Usuario = { id: unknown; nombre: string };
export type EstadoLab = 'en_revision' | 'en_reparacion' | 'listo';

const ETIQUETA: Record<EstadoLab, string> = { en_revision: 'En revisión', en_reparacion: 'En reparación', listo: 'Listo (probado)' };

export async function cambiarEstadoLab(serieTexto: string, estado: EstadoLab, nota: string, u: Usuario): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const serie = normalizarSerie(serieTexto);
  const eq = await EquipoStockModel.findOne({ serie });
  if (!eq) return { ok: false, error: `El N° ${serie} no figura en el stock.`, status: 404 };
  if (eq.ubicacion.tipo !== 'laboratorio') return { ok: false, error: `El N° ${serie} no está en el laboratorio.`, status: 409 };
  const mov = await EquipoStockMovimientoModel.create({
    tipo: 'laboratorio',
    equipoId: eq._id,
    serie: eq.serie,
    tipoEquipo: eq.tipo,
    tipoEquipoNombre: eq.tipoNombre,
    origen: { tipo: 'laboratorio' },
    destino: { tipo: 'laboratorio' },
    motivo: `${ETIQUETA[estado]}${nota.trim() ? `: ${nota.trim()}` : ''}`,
    por: u.id as never,
    porNombre: u.nombre,
  });
  await EquipoStockModel.updateOne({ _id: eq._id }, { $set: { estadoLab: estado, notaLab: nota.trim(), ultimoMovimiento: mov._id } });
  return { ok: true };
}

// Un equipo probado ("listo") vuelve al depósito.
export async function labADeposito(serieTexto: string, u: Usuario): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const serie = normalizarSerie(serieTexto);
  const eq = await EquipoStockModel.findOne({ serie });
  if (!eq) return { ok: false, error: `El N° ${serie} no figura en el stock.`, status: 404 };
  if (eq.ubicacion.tipo !== 'laboratorio') return { ok: false, error: `El N° ${serie} no está en el laboratorio.`, status: 409 };
  if (eq.estadoLab !== 'listo') return { ok: false, error: 'Solo vuelve al depósito un equipo marcado como "Listo (probado)".', status: 409 };
  const mov = await EquipoStockMovimientoModel.create({
    tipo: 'devolucion',
    equipoId: eq._id,
    serie: eq.serie,
    tipoEquipo: eq.tipo,
    tipoEquipoNombre: eq.tipoNombre,
    origen: { tipo: 'laboratorio' },
    destino: { tipo: 'deposito' },
    motivo: 'Probado en el laboratorio: vuelve al depósito',
    por: u.id as never,
    porNombre: u.nombre,
  });
  await EquipoStockModel.updateOne({ _id: eq._id }, { $set: { ubicacion: { tipo: 'deposito' }, desde: new Date(), ultimoMovimiento: mov._id }, $unset: { estadoLab: '', notaLab: '' } });
  return { ok: true };
}

export async function listarMinimos(): Promise<{ codigo: string; minimo: number }[]> {
  const filas = await StockMinimoModel.find({}, { codigo: 1, minimo: 1 }).sort({ codigo: 1 }).lean();
  return filas.map((f) => ({ codigo: f.codigo, minimo: f.minimo }));
}

// minimo null = sacar la alerta de ese producto.
export async function fijarMinimo(codigo: string, minimo: number | null, u: Usuario): Promise<void> {
  if (minimo === null) {
    await StockMinimoModel.deleteOne({ codigo });
    return;
  }
  await StockMinimoModel.updateOne({ codigo }, { $set: { minimo, actualizadoPorNombre: u.nombre } }, { upsert: true });
}
