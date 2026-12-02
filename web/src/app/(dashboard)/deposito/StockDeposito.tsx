'use client';

import { useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ApiError, fijarMinimo, getMinimos, getStockCantidad, getStockResumen, getStockSeries, getTraspasos } from '@/lib/api';
import type { EquipoStockItem, TipoTraspaso } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import { CATALOGO } from './preparacionCarga';
import { TraspasoEditor } from './TraspasoEditor';

// Depósito: lo que hay en stock, por producto, con el árbol de productos a la izquierda (grupo → rama, con la cantidad de cada uno). Los equipos
// van por N° de serie (el tipo sale de los primeros 4 dígitos); lo demás por cantidad. Los materiales NO se cuentan. "Transferir" arma un remito y
// "Recibir devolución" un recibo: lo firma la contraparte desde su celular y recién ahí se mueve el stock. Mínimos: sin valor no hay alerta.

// ---- Árbol de productos ----
interface Rama {
  id: string;
  label: string;
}
interface Grupo {
  id: string;
  label: string;
  ramas: Rama[];
}

const ARBOL: Grupo[] = [
  {
    id: 'equipos',
    label: 'Equipos',
    ramas: [
      { id: 'gps', label: 'GPS' },
      { id: 'pantallas', label: 'Pantallas' },
      { id: 'sin_reconocer', label: 'Sin reconocer' },
    ],
  },
  {
    id: 'video',
    label: 'Video',
    ramas: [
      { id: 'grabadores', label: 'Grabadores' },
      { id: 'camaras', label: 'Cámaras' },
    ],
  },
  {
    id: 'sensores',
    label: 'Sensores',
    ramas: [
      { id: 'combustible', label: 'Combustible' },
      { id: 'ambiente', label: 'Ambiente' },
    ],
  },
  {
    id: 'modulos',
    label: 'Módulos',
    ramas: [
      { id: 'seguridad', label: 'Seguridad' },
      { id: 'identificacion', label: 'Identificación' },
    ],
  },
  { id: 'accesorios', label: 'Accesorios', ramas: [{ id: 'conectividad', label: 'Antenas y conectividad' }] },
];

// Dónde va cada sensor o módulo del catálogo (las claves son las casillas de la hoja de la PWA, con el prefijo `sm:`).
const UBICACION_EN_ARBOL: Record<string, [string, string]> = {
  'sm:mdvr': ['video', 'grabadores'],
  'sm:camarasAdas': ['video', 'camaras'],
  'sm:camarasDsm': ['video', 'camaras'],
  'sm:medComb': ['sensores', 'combustible'],
  'sm:anilloCombustible': ['sensores', 'combustible'],
  'sm:sensorTemperatura': ['sensores', 'ambiente'],
  'sm:sensorAperturaPuertas': ['sensores', 'ambiente'],
  'sm:sensorAperturaPSemi': ['sensores', 'ambiente'],
  'sm:sensorGiro': ['sensores', 'ambiente'],
  'sm:desAcopSemi': ['sensores', 'ambiente'],
  'sm:modCMotor': ['modulos', 'seguridad'],
  'sm:modBPanico': ['modulos', 'seguridad'],
  'sm:modMicrofono': ['modulos', 'seguridad'],
  'sm:modBuzzerVelocidad': ['modulos', 'seguridad'],
  'sm:trabaRobusta': ['modulos', 'seguridad'],
  'sm:modIdConductor': ['modulos', 'identificacion'],
  'sm:modRFID': ['modulos', 'identificacion'],
  'sm:modDALLAS': ['modulos', 'identificacion'],
  'sm:canbus': ['modulos', 'identificacion'],
  'sm:pantalla7': ['equipos', 'pantallas'],
  'sm:antenaGpsExt': ['accesorios', 'conectividad'],
  'sm:antenaStarlink': ['accesorios', 'conectividad'],
  'sm:moduloWifi': ['accesorios', 'conectividad'],
};

interface Producto {
  codigo: string;
  nombre: string;
  grupo: string;
  rama: string;
  conSerie: boolean;
  cantidad: number;
}

type Seleccion = { tipo: 'todo' } | { tipo: 'grupo'; grupo: string } | { tipo: 'rama'; grupo: string; rama: string };

const casaCon = (p: Producto, s: Seleccion) => s.tipo === 'todo' || (s.tipo === 'grupo' && p.grupo === s.grupo) || (s.tipo === 'rama' && p.grupo === s.grupo && p.rama === s.rama);

function Contador({ titulo, valor, tono }: { titulo: string; valor: number; tono?: 'warn' | 'bad' }) {
  return (
    <Card className="flex flex-col gap-0.5 px-4 py-3">
      <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{titulo}</div>
      <div className={`text-2xl font-extrabold tabular-nums ${valor === 0 ? 'text-muted' : tono === 'warn' ? 'text-warning-700' : tono === 'bad' ? 'text-bad' : ''}`}>{valor}</div>
    </Card>
  );
}

function Series({ tipo }: { tipo: string }) {
  const { data, loading, error } = useApiData((t) => getStockSeries(t, { ubicacion: 'deposito', tipo, limite: 200 }), [tipo], true);
  const items: EquipoStockItem[] = data?.items ?? [];
  if (loading && !data) return <div className="px-4 pb-3 text-[12.5px] font-semibold text-muted">Cargando series…</div>;
  if (error) return <div className="px-4 pb-3 text-[12.5px] font-semibold text-bad">{error}</div>;
  return (
    <div className="flex flex-wrap gap-1.5 px-4 pb-3">
      {items.map((i) => (
        <span key={i.id} className="rounded-md bg-neutral-100 px-2 py-1 font-mono text-[12px] font-bold">
          {i.serie}
        </span>
      ))}
      {data && data.total > items.length && <span className="self-center text-[12px] font-semibold text-muted">y {data.total - items.length} más (buscalos en Cargar equipos)</span>}
      {items.length === 0 && <span className="text-[12.5px] font-semibold text-muted">No hay series en el depósito.</span>}
    </div>
  );
}

export function StockDeposito() {
  const { usuario, getIdToken } = useAuth();
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';
  const resumen = useApiData((t) => getStockResumen(t), [], true);
  const cantidad = useApiData((t) => getStockCantidad(t), [], true);
  const minimos = useApiData((t) => getMinimos(t), [], true);
  const abiertos = useApiData((t) => getTraspasos(t, { estado: 'borrador' }), [], true);
  const [seleccion, setSeleccion] = useState<Seleccion>({ tipo: 'todo' });
  const [soloBajo, setSoloBajo] = useState(false);
  const [q, setQ] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);
  const [editandoMin, setEditandoMin] = useState<string | null>(null);
  const [valorMin, setValorMin] = useState('');
  const [errorMin, setErrorMin] = useState('');
  const [editor, setEditor] = useState<TipoTraspaso | null>(null);

  const minimoDe = useMemo(() => new Map((minimos.data?.minimos ?? []).map((m) => [m.codigo, m.minimo])), [minimos.data]);

  const productos = useMemo<Producto[]>(() => {
    const equipos: Producto[] = (resumen.data?.depositoPorTipo ?? []).map((t) => ({
      codigo: t.tipo,
      nombre: t.nombre,
      grupo: 'equipos',
      rama: t.tipo.startsWith('pantalla') ? 'pantallas' : t.tipo === 'otro' ? 'sin_reconocer' : 'gps',
      conSerie: true,
      cantidad: t.cantidad,
    }));
    const saldos = new Map((cantidad.data?.saldos ?? []).map((s) => [s.codigo, s.saldo]));
    // Todo el catálogo de sensores y módulos figura, aunque nunca se haya cargado (con 0). Los materiales no se cuentan.
    const resto: Producto[] = CATALOGO.sensor_modulo.map(([codigo, nombre]) => {
      const [grupo, rama] = UBICACION_EN_ARBOL[codigo] ?? ['accesorios', 'conectividad'];
      return { codigo, nombre, grupo, rama, conSerie: false, cantidad: saldos.get(codigo) ?? 0 };
    });
    return [...equipos, ...resto];
  }, [resumen.data, cantidad.data]);

  const esBajo = (p: Producto) => minimoDe.has(p.codigo) && p.cantidad < (minimoDe.get(p.codigo) ?? 0);
  const bajos = productos.filter(esBajo).length;
  const total = (f: (p: Producto) => boolean) => productos.filter(f).reduce((n, p) => n + p.cantidad, 0);
  const visibles = productos.filter((p) => casaCon(p, seleccion) && (!soloBajo || esBajo(p)) && (!q.trim() || `${p.nombre} ${p.codigo}`.toLowerCase().includes(q.trim().toLowerCase())));

  const recargar = () => {
    void resumen.refetch();
    void cantidad.refetch();
    void abiertos.refetch();
  };

  async function guardarMinimo(codigo: string) {
    setErrorMin('');
    const t = valorMin.trim();
    const n = t === '' ? null : Number(t);
    if (n !== null && (!Number.isInteger(n) || n < 0)) return setErrorMin('El mínimo es un número entero de 0 o más (vacío = sin alerta).');
    try {
      await fijarMinimo(await getIdToken(), codigo, n);
      await minimos.refetch();
      setEditandoMin(null);
    } catch (e) {
      setErrorMin(e instanceof ApiError ? e.message : 'No se pudo guardar el mínimo.');
    }
  }

  const cargando = (resumen.loading && !resumen.data) || (cantidad.loading && !cantidad.data);
  const error = resumen.error || cantidad.error;
  const titulo = (() => {
    if (seleccion.tipo === 'todo') return 'Todo el depósito';
    const g = ARBOL.find((x) => x.id === seleccion.grupo);
    if (seleccion.tipo === 'grupo') return g?.label ?? '';
    return g?.ramas.find((r) => r.id === seleccion.rama)?.label ?? '';
  })();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Contador titulo="Equipos con serie" valor={resumen.data?.deposito ?? 0} />
        <Contador titulo="En laboratorio" valor={resumen.data?.laboratorio ?? 0} tono="warn" />
        <Contador titulo="Productos con stock bajo" valor={bajos} tono="bad" />
        <Contador titulo="Remitos y recibos abiertos" valor={abiertos.data?.traspasos.length ?? 0} tono="warn" />
      </div>

      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Card className="flex h-fit flex-col gap-0.5 p-3">
          <div className="px-2 pb-1.5 text-[12px] font-extrabold uppercase tracking-wide text-muted">Árbol de productos</div>
          <button
            type="button"
            onClick={() => setSeleccion({ tipo: 'todo' })}
            className={`mb-1 flex items-center justify-between rounded-lg px-3 py-2 text-left text-[14px] font-extrabold ${seleccion.tipo === 'todo' ? 'bg-primary-50 text-primary-700' : ''}`}
          >
            <span>Todo el depósito</span>
            <span className="tabular-nums text-[13px] font-bold">{total(() => true)}</span>
          </button>
          {ARBOL.map((g) => {
            const ramas = g.ramas.filter((r) => r.id !== 'sin_reconocer' || total((p) => p.grupo === g.id && p.rama === r.id) > 0);
            const grupoActivo = seleccion.tipo === 'grupo' && seleccion.grupo === g.id;
            return (
              <div key={g.id} className="flex flex-col">
                <button
                  type="button"
                  onClick={() => setSeleccion({ tipo: 'grupo', grupo: g.id })}
                  className={`mt-1 flex items-center justify-between rounded-lg px-3 py-2 text-left text-[14px] font-extrabold ${grupoActivo ? 'bg-primary-50 text-primary-700' : ''}`}
                >
                  <span>{g.label}</span>
                  <span className="tabular-nums text-[13px] font-bold">{total((p) => p.grupo === g.id)}</span>
                </button>
                <div className="ml-4 flex flex-col border-l border-neutral-300 pl-2">
                  {ramas.map((r) => {
                    const activa = seleccion.tipo === 'rama' && seleccion.grupo === g.id && seleccion.rama === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSeleccion({ tipo: 'rama', grupo: g.id, rama: r.id })}
                        className={`flex items-center justify-between rounded-md px-3 py-1.5 text-left text-[13px] font-semibold ${activa ? 'bg-primary-50 text-primary-700' : 'text-muted hover:text-text'}`}
                      >
                        <span>{r.label}</span>
                        <span className="tabular-nums">{total((p) => p.grupo === g.id && p.rama === r.id)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="px-3 pt-3 text-[11px] font-semibold text-muted">Los materiales (cinta, precintos, ramales) no se cuentan: van en el remito solo como detalle.</div>
        </Card>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-lg font-extrabold">{titulo}</div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto…" className="rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold outline-none focus:border-primary-400" aria-label="Buscar producto" />
            <label className="flex items-center gap-1.5 text-[13px] font-bold text-muted">
              <input type="checkbox" checked={soloBajo} onChange={(e) => setSoloBajo(e.target.checked)} />
              Solo stock bajo
            </label>
            {puedeEditar && (
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" className="border border-neutral-300 text-xs" onClick={() => setEditor('recibo')}>
                  Recibir devolución
                </Button>
                <Button className="text-xs" onClick={() => setEditor('remito')}>
                  Transferir
                </Button>
              </div>
            )}
          </div>
          {errorMin && <div className="text-[12px] font-semibold text-danger-700">{errorMin}</div>}

          <Card className="overflow-hidden p-0">
            {cargando && <div className="p-4 text-sm font-semibold text-muted">Cargando…</div>}
            {!cargando && visibles.length === 0 && <div className="p-6 text-center text-sm font-semibold text-muted">No hay productos con ese filtro.</div>}
            {visibles.map((p) => {
              const min = minimoDe.get(p.codigo);
              return (
                <div key={p.codigo} className="border-t border-neutral-200 first:border-t-0">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-extrabold">{p.nombre}</div>
                      <div className="text-[12px] font-semibold text-muted">
                        {p.codigo} · {p.conSerie ? 'con n° de serie' : 'por cantidad'}
                        {min !== undefined ? ` · mínimo ${min}` : ''}
                      </div>
                    </div>
                    {esBajo(p) && <Badge tone="warn">Stock bajo (mín. {min})</Badge>}
                    {puedeEditar &&
                      (editandoMin === p.codigo ? (
                        <span className="flex items-center gap-1.5">
                          <input value={valorMin} onChange={(e) => setValorMin(e.target.value)} inputMode="numeric" placeholder="Mínimo" className="w-20 rounded-md border border-neutral-300 px-2 py-1 text-[13px] font-semibold outline-none focus:border-primary-400" aria-label={`Mínimo de ${p.nombre}`} />
                          <Button className="px-2.5 py-1 text-xs" onClick={() => void guardarMinimo(p.codigo)}>
                            Guardar
                          </Button>
                          <button type="button" className="text-xs font-bold text-muted" onClick={() => setEditandoMin(null)}>
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="text-xs font-bold text-primary-600"
                          onClick={() => {
                            setEditandoMin(p.codigo);
                            setValorMin(min === undefined ? '' : String(min));
                            setErrorMin('');
                          }}
                        >
                          {min === undefined ? 'Poner mínimo' : 'Cambiar mínimo'}
                        </button>
                      ))}
                    <div className={`w-14 text-right text-2xl font-extrabold tabular-nums ${p.cantidad === 0 ? 'text-muted' : ''}`}>{p.cantidad}</div>
                    {p.conSerie && p.cantidad > 0 && (
                      <button type="button" className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-[13px] font-bold" onClick={() => setAbierta(abierta === p.codigo ? null : p.codigo)}>
                        Series {abierta === p.codigo ? '▴' : '▾'}
                      </button>
                    )}
                  </div>
                  {abierta === p.codigo && <Series tipo={p.codigo} />}
                </div>
              );
            })}
          </Card>
        </div>
      </div>

      {editor && <TraspasoEditor tipo={editor} onClose={() => setEditor(null)} onCambio={recargar} />}
    </div>
  );
}
