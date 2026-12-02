'use client';

import { useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ApiError, getStockCantidad, getStockCantidadMovimientos, registrarStockCantidad } from '@/lib/api';
import type { CategoriaStockCantidad, MovimientoCantidad } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import { CATALOGO, MATERIALES } from './preparacionCarga';

// Stock por cantidad del depósito: sensores, módulos y materiales. BO3 no los tiene, así que se cargan a mano: ingreso (entra), baja (se
// descarta) y ajuste (se contó y no coincide). Cada movimiento queda en un registro que no se borra. Los equipos con N° de serie van aparte
// (se copian de BO3). Ver docs-chimichanga.md tema 62.

const inputBase = 'rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-text outline-none focus:border-primary-400';
const CATEGORIA_LABEL: Record<CategoriaStockCantidad, string> = { sensor_modulo: 'Sensor / módulo', material: 'Material' };
const TIPO_LABEL = { ingreso: 'Ingreso', baja: 'Baja', ajuste: 'Ajuste', entrega: 'Entrega (remito)', devolucion: 'Devolución (recibo)' } as const;
const TIPO_TONO = { ingreso: 'ok', baja: 'bad', ajuste: 'warn', entrega: 'primary', devolucion: 'ok' } as const;

const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso));
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const slug = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

interface Fila {
  categoria: CategoriaStockCantidad;
  codigo: string;
  nombre: string;
  saldo: number;
  movimientos: number;
  ultimoAt: string | null;
}

// Lo que se está haciendo con un ítem: el formulario de abajo de los filtros.
interface Accion {
  tipo: 'ingreso' | 'baja' | 'ajuste';
  categoria: CategoriaStockCantidad;
  codigo: string;
  nombre: string;
  saldo: number;
  // Material que todavía no está en el catálogo: se escribe el nombre.
  nuevo?: boolean;
}

export function StockCantidad() {
  const { usuario, getIdToken } = useAuth();
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';
  const saldos = useApiData((t) => getStockCantidad(t), [], true, 'stock-cantidad');
  const movs = useApiData((t) => getStockCantidadMovimientos(t, { limite: 30 }), [], true, 'stock-cantidad-mov');

  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState<'' | CategoriaStockCantidad>('');
  const [soloConStock, setSoloConStock] = useState(false);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [cantidad, setCantidad] = useState('');
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tono: 'ok' | 'aviso'; texto: string } | null>(null);

  // Todo el catálogo (aunque nunca se haya cargado, con 0: es lo que está "para cargar") más lo que se cargó fuera del catálogo.
  const filas = useMemo<Fila[]>(() => {
    const porCodigo = new Map((saldos.data?.saldos ?? []).map((s) => [s.codigo, s]));
    const out: Fila[] = [];
    const vistos = new Set<string>();
    const agregar = (cat: CategoriaStockCantidad, codigo: string, nombre: string) => {
      const s = porCodigo.get(codigo);
      vistos.add(codigo);
      out.push({ categoria: cat, codigo, nombre: s?.nombre ?? nombre, saldo: s?.saldo ?? 0, movimientos: s?.movimientos ?? 0, ultimoAt: s?.ultimoAt ?? null });
    };
    for (const [codigo, nombre] of CATALOGO.sensor_modulo) agregar('sensor_modulo', codigo, nombre);
    for (const [codigo, nombre] of MATERIALES) agregar('material', codigo, nombre);
    for (const s of saldos.data?.saldos ?? []) if (!vistos.has(s.codigo)) agregar(s.categoria, s.codigo, s.nombre);
    return out;
  }, [saldos.data]);

  const visibles = useMemo(() => {
    const t = normalizar(q.trim());
    return filas.filter((f) => (!categoria || f.categoria === categoria) && (!soloConStock || f.saldo !== 0) && (!t || normalizar(f.nombre).includes(t)));
  }, [filas, q, categoria, soloConStock]);

  const conStock = filas.filter((f) => f.saldo > 0).length;

  function abrir(a: Accion) {
    setAccion(a);
    setCantidad('');
    setNombreNuevo('');
    setMotivo('');
    setReferencia('');
    setError(null);
    setAviso(null);
  }

  async function enviar() {
    if (!accion) return;
    const n = Number(cantidad);
    const nombre = accion.nuevo ? nombreNuevo.trim() : accion.nombre;
    const codigo = accion.nuevo ? `mat:${slug(nombre)}` : accion.codigo;
    if (!nombre || !codigo.replace('mat:', '')) return setError('Escribí el nombre del material.');
    if (!Number.isInteger(n) || cantidad.trim() === '') return setError(accion.tipo === 'ajuste' ? 'Escribí cuántos hay realmente.' : 'Escribí la cantidad.');
    setEnviando(true);
    setError(null);
    try {
      const r = await registrarStockCantidad(await getIdToken(), {
        tipo: accion.tipo,
        categoria: accion.categoria,
        codigo,
        nombre,
        ...(accion.tipo === 'ajuste' ? { nuevoSaldo: n } : { cantidad: n }),
        motivo: motivo.trim(),
        referencia: referencia.trim(),
      });
      setAviso(
        r.advertencia
          ? { tono: 'aviso', texto: `${nombre}: ${r.advertencia}` }
          : { tono: 'ok', texto: `${nombre}: ${r.delta > 0 ? '+' : ''}${r.delta}. Ahora hay ${r.saldo}.` },
      );
      setAccion(null);
      await Promise.all([saldos.refetch(), movs.refetch()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar el movimiento.');
    } finally {
      setEnviando(false);
    }
  }

  const titulo = accion
    ? accion.tipo === 'ingreso'
      ? `Cargar stock · ${accion.nuevo ? 'material nuevo' : accion.nombre}`
      : accion.tipo === 'baja'
        ? `Dar de baja · ${accion.nombre}`
        : `Ajustar por conteo · ${accion.nombre}`
    : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-3xl text-sm font-semibold text-muted">
        Sensores, módulos y materiales del depósito. BO3 no los tiene, así que se cargan acá: <b>Cargar</b> cuando entran, <b>Baja</b> cuando se descartan y{' '}
        <b>Ajustar</b> cuando se cuenta y no coincide. Cada movimiento queda en el registro y no se puede borrar.
      </div>

      {saldos.error && <Card className="p-4 text-sm font-semibold text-bad">{saldos.error}</Card>}
      {aviso && <Card className={`p-3 text-[13px] font-semibold ${aviso.tono === 'ok' ? 'text-success-700' : 'text-warning-700'}`}>{aviso.texto}</Card>}

      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar sensor, módulo o material…" className={`${inputBase} w-64`} aria-label="Buscar" />
        <select value={categoria} onChange={(e) => setCategoria(e.target.value as '' | CategoriaStockCantidad)} className={inputBase} aria-label="Tipo">
          <option value="">Todos</option>
          <option value="sensor_modulo">Sensores y módulos</option>
          <option value="material">Materiales</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted">
          <input type="checkbox" checked={soloConStock} onChange={(e) => setSoloConStock(e.target.checked)} />
          Solo con stock
        </label>
        <span className="text-[12px] font-semibold text-muted">
          {conStock} {conStock === 1 ? 'ítem con stock' : 'ítems con stock'} de {filas.length}
        </span>
        {puedeEditar && (
          <Button variant="ghost" className="ml-auto border border-neutral-300 px-3 py-1.5 text-xs" onClick={() => abrir({ tipo: 'ingreso', categoria: 'material', codigo: '', nombre: '', saldo: 0, nuevo: true })}>
            + Material nuevo
          </Button>
        )}
      </div>

      {accion && (
        <Card className="flex flex-col gap-3 border-l-4 border-primary-600 p-4">
          <div className="text-[14px] font-extrabold">{titulo}</div>
          {accion.tipo !== 'ingreso' && (
            <div className="text-[12.5px] font-semibold text-muted">Figuran {accion.saldo} en el depósito.</div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            {accion.nuevo && (
              <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
                Nombre del material
                <input value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)} maxLength={80} placeholder="Ej. Conectores" className={`${inputBase} w-56`} autoFocus />
              </label>
            )}
            <label className="flex flex-col gap-1 text-[12px] font-bold text-muted">
              {accion.tipo === 'ajuste' ? 'Cuántos hay realmente' : accion.tipo === 'baja' ? 'Cuántos salen' : 'Cuántos entran'}
              <input
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value.replace(/\D/g, '').slice(0, 7))}
                inputMode="numeric"
                className={`${inputBase} w-28`}
                autoFocus={!accion.nuevo}
                onKeyDown={(e) => e.key === 'Enter' && void enviar()}
              />
            </label>
            <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-[12px] font-bold text-muted">
              {accion.tipo === 'ingreso' ? 'Remito o factura (opcional)' : 'Motivo *'}
              <input
                value={accion.tipo === 'ingreso' ? referencia : motivo}
                onChange={(e) => (accion.tipo === 'ingreso' ? setReferencia(e.target.value) : setMotivo(e.target.value))}
                maxLength={accion.tipo === 'ingreso' ? 80 : 200}
                placeholder={accion.tipo === 'baja' ? 'Ej. se rompieron al sacarlos' : accion.tipo === 'ajuste' ? 'Ej. conteo del 26/11' : 'Ej. remito 0001-00123'}
                className={`${inputBase} w-full`}
                onKeyDown={(e) => e.key === 'Enter' && void enviar()}
              />
            </label>
          </div>
          {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}
          <div className="flex gap-2">
            <Button className="px-4 py-1.5 text-xs" disabled={enviando} onClick={() => void enviar()}>
              {enviando ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button variant="ghost" className="border border-neutral-300 px-4 py-1.5 text-xs" disabled={enviando} onClick={() => setAccion(null)}>
              Cancelar
            </Button>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden p-0">
        <div className="hidden grid-cols-[minmax(0,2fr)_9rem_6rem_minmax(0,1.4fr)] gap-x-3 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-[11px] font-extrabold uppercase tracking-wide text-muted md:grid">
          <span>Ítem</span>
          <span>Tipo</span>
          <span className="text-right">En depósito</span>
          <span className="text-right">{puedeEditar ? 'Acciones' : 'Último movimiento'}</span>
        </div>
        {saldos.loading && !saldos.data ? (
          <div className="px-4 py-6 text-center text-[13px] font-semibold text-muted">Cargando…</div>
        ) : visibles.length === 0 ? (
          <div className="px-4 py-6 text-center text-[13px] font-semibold text-muted">No hay nada con ese filtro.</div>
        ) : (
          visibles.map((f) => (
            <div key={f.codigo} className="grid grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-neutral-100 px-4 py-2.5 last:border-b-0 md:grid-cols-[minmax(0,2fr)_9rem_6rem_minmax(0,1.4fr)]">
              <span className="text-[13.5px] font-bold">{f.nombre}</span>
              <span className="text-[12.5px] font-semibold text-muted">{CATEGORIA_LABEL[f.categoria]}</span>
              <span className={`text-[15px] font-extrabold tabular-nums md:text-right ${f.saldo < 0 ? 'text-bad' : f.saldo === 0 ? 'text-muted' : ''}`}>{f.saldo}</span>
              {puedeEditar ? (
                <span className="flex flex-wrap gap-1.5 md:justify-end">
                  <button type="button" className="rounded-md bg-primary-50 px-2.5 py-1 text-[12px] font-bold text-primary-700 hover:bg-primary-100" onClick={() => abrir({ tipo: 'ingreso', categoria: f.categoria, codigo: f.codigo, nombre: f.nombre, saldo: f.saldo })}>
                    Cargar
                  </button>
                  <button type="button" disabled={f.saldo <= 0} className="rounded-md px-2.5 py-1 text-[12px] font-bold text-muted hover:bg-neutral-100 hover:text-bad disabled:opacity-40" onClick={() => abrir({ tipo: 'baja', categoria: f.categoria, codigo: f.codigo, nombre: f.nombre, saldo: f.saldo })}>
                    Baja
                  </button>
                  <button type="button" className="rounded-md px-2.5 py-1 text-[12px] font-bold text-muted hover:bg-neutral-100 hover:text-text" onClick={() => abrir({ tipo: 'ajuste', categoria: f.categoria, codigo: f.codigo, nombre: f.nombre, saldo: f.saldo })}>
                    Ajustar
                  </button>
                </span>
              ) : (
                <span className="text-[12px] font-semibold text-muted md:text-right">{f.ultimoAt ? fechaHora(f.ultimoAt) : 'Sin movimientos'}</span>
              )}
            </div>
          ))
        )}
      </Card>

      <div className="flex flex-col gap-2">
        <div className="text-[12px] font-extrabold uppercase tracking-wide text-muted">Últimos movimientos</div>
        {movs.data && movs.data.movimientos.length === 0 && <div className="text-[12.5px] font-semibold text-muted">Todavía no se cargó nada.</div>}
        <ul className="flex flex-col gap-1.5">
          {(movs.data?.movimientos ?? []).map((m: MovimientoCantidad) => (
            <li key={m.id} className="rounded-md bg-neutral-50 px-3 py-2 text-[12.5px]">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={TIPO_TONO[m.tipo]}>{TIPO_LABEL[m.tipo]}</Badge>
                  <span className="font-extrabold">{m.nombre}</span>
                  <span className={`font-extrabold tabular-nums ${m.cantidad < 0 ? 'text-bad' : 'text-success-700'}`}>{m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}</span>
                  <span className="text-muted">→ quedan {m.saldoDespues}</span>
                </span>
                <span className="text-[11.5px] font-semibold text-muted">
                  {fechaHora(m.at)} · {m.por || '—'}
                </span>
              </div>
              {(m.motivo || m.referencia) && (
                <div className="mt-0.5 font-medium text-text">
                  {m.motivo}
                  {m.motivo && m.referencia ? ' · ' : ''}
                  {m.referencia ? `Ref. ${m.referencia}` : ''}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
