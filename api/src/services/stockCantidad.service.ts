import { StockCantidadMovimientoModel } from '../models/StockCantidadMovimiento.js';
import { calcularMovimiento, type EntradaMovimiento } from './stockCantidad.js';

// Stock por cantidad del depósito (sensores, módulos y materiales), cargado a mano. Ver stockCantidad.ts (reglas) y el modelo (libro).

export interface SaldoCantidad {
  categoria: 'sensor_modulo' | 'material';
  codigo: string;
  nombre: string;
  saldo: number;
  movimientos: number;
  ultimoAt: string;
}

export interface MovimientoCantidad {
  id: string;
  at: string;
  categoria: 'sensor_modulo' | 'material';
  codigo: string;
  nombre: string;
  tipo: 'ingreso' | 'baja' | 'ajuste' | 'entrega' | 'devolucion';
  cantidad: number;
  saldoDespues: number;
  motivo: string;
  referencia: string;
  por: string;
}

// Saldo de cada ítem que alguna vez tuvo un movimiento (los del catálogo que nunca se cargaron los completa el panel, con 0).
export async function saldosCantidad(): Promise<SaldoCantidad[]> {
  const filas = await StockCantidadMovimientoModel.aggregate<{ _id: string; categoria: SaldoCantidad['categoria']; nombre: string; saldo: number; n: number; ultimo: Date }>([
    { $sort: { createdAt: 1 } },
    { $group: { _id: '$codigo', categoria: { $last: '$categoria' }, nombre: { $last: '$nombre' }, saldo: { $sum: '$cantidad' }, n: { $sum: 1 }, ultimo: { $max: '$createdAt' } } },
    { $sort: { nombre: 1 } },
  ]);
  return filas.map((f) => ({ categoria: f.categoria, codigo: f._id, nombre: f.nombre, saldo: f.saldo, movimientos: f.n, ultimoAt: f.ultimo.toISOString() }));
}

async function saldoDe(codigo: string): Promise<number> {
  const [r] = await StockCantidadMovimientoModel.aggregate<{ saldo: number }>([{ $match: { codigo } }, { $group: { _id: null, saldo: { $sum: '$cantidad' } } }]);
  return r?.saldo ?? 0;
}

export async function registrarMovimientoCantidad(
  p: { categoria: 'sensor_modulo' | 'material'; codigo: string; nombre: string; referencia: string } & EntradaMovimiento,
  usuario: { id: unknown; nombre: string },
): Promise<{ ok: true; saldo: number; delta: number; advertencia: string | null } | { ok: false; error: string }> {
  const actual = await saldoDe(p.codigo);
  const r = calcularMovimiento(actual, p);
  if (!r.ok) return r;
  await StockCantidadMovimientoModel.create({
    categoria: p.categoria,
    codigo: p.codigo,
    nombre: p.nombre,
    tipo: p.tipo,
    cantidad: r.delta,
    saldoDespues: r.saldoDespues,
    motivo: p.motivo.trim(),
    referencia: p.referencia.trim(),
    por: usuario.id as never,
    porNombre: usuario.nombre,
  });
  return { ok: true, saldo: r.saldoDespues, delta: r.delta, advertencia: r.advertencia };
}

export async function movimientosCantidad(f: { codigo?: string; limite?: number }): Promise<MovimientoCantidad[]> {
  const filas = await StockCantidadMovimientoModel.find(f.codigo ? { codigo: f.codigo } : {})
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(f.limite ?? 50, 1), 500))
    .lean();
  return filas.map((m) => ({
    id: String(m._id),
    at: (m.createdAt as Date).toISOString(),
    categoria: m.categoria,
    codigo: m.codigo,
    nombre: m.nombre,
    tipo: m.tipo,
    cantidad: m.cantidad,
    saldoDespues: m.saldoDespues,
    motivo: m.motivo ?? '',
    referencia: m.referencia ?? '',
    por: m.porNombre ?? '',
  }));
}
