// Stock por cantidad del depósito (sensores, módulos y materiales): reglas puras, sin Mongo, para poder probarlas.
// stockCantidad.service.ts las aplica sobre el libro de movimientos (models/StockCantidadMovimiento.ts).

export type TipoMovimientoCantidad = 'ingreso' | 'baja' | 'ajuste';

export interface EntradaMovimiento {
  tipo: TipoMovimientoCantidad;
  // ingreso y baja: cuántos entran o salen (positivo).
  cantidad?: number;
  // ajuste: cuánto hay realmente después de contar.
  nuevoSaldo?: number;
  motivo: string;
}

export type ResultadoMovimiento =
  | { ok: true; delta: number; saldoDespues: number; advertencia: string | null }
  | { ok: false; error: string };

const entero = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

// Qué pasa con el saldo de un ítem al registrar un movimiento. La baja y el ajuste piden motivo (quedan en el registro). Una baja que deja el
// saldo en negativo se permite pero avisa (puede que falte cargar un ingreso): no se bloquea el trabajo del depósito.
export function calcularMovimiento(saldoActual: number, e: EntradaMovimiento): ResultadoMovimiento {
  const motivo = e.motivo.trim();
  if (e.tipo === 'ingreso') {
    if (!entero(e.cantidad) || e.cantidad < 1) return { ok: false, error: 'La cantidad que entra tiene que ser un número entero de 1 o más.' };
    return { ok: true, delta: e.cantidad, saldoDespues: saldoActual + e.cantidad, advertencia: null };
  }
  if (e.tipo === 'baja') {
    if (!entero(e.cantidad) || e.cantidad < 1) return { ok: false, error: 'La cantidad que sale tiene que ser un número entero de 1 o más.' };
    if (!motivo) return { ok: false, error: 'Contá por qué se da de baja (rotura, pérdida, uso interno...).' };
    const saldoDespues = saldoActual - e.cantidad;
    return {
      ok: true,
      delta: -e.cantidad,
      saldoDespues,
      advertencia: saldoDespues < 0 ? `Quedó en ${saldoDespues}: figuraban ${saldoActual}. Si ya había más, falta cargar un ingreso.` : null,
    };
  }
  // ajuste (conteo físico)
  if (!entero(e.nuevoSaldo) || e.nuevoSaldo < 0) return { ok: false, error: 'Escribí cuántos hay realmente (un número entero, 0 o más).' };
  if (!motivo) return { ok: false, error: 'Contá por qué se ajusta (conteo, error de carga...).' };
  const delta = e.nuevoSaldo - saldoActual;
  if (delta === 0) return { ok: false, error: 'Lo que contaste coincide con lo que figura: no hay nada que ajustar.' };
  return { ok: true, delta, saldoDespues: e.nuevoSaldo, advertencia: null };
}
