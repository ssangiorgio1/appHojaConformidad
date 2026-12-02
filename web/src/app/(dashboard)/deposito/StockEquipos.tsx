'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analizarSeries, seriesDeCsv, TIPOS_EQUIPO_STOCK } from '@wara/shared';
import { useAuth } from '@/auth/AuthContext';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Pagination } from '@/components/ui/Pagination';
import { ApiError, bajaStockEquipo, cargarStockEquipos, getStockFicha, getStockMovimientos, getStockResumen, getStockSeries } from '@/lib/api';
import type { EquipoStockItem, FichaEquipo, MovimientoEquipo, ResultadoCargaEquipos, UbicacionEquipo } from '@/lib/types';
import { useApiData } from '@/lib/useApiData';
import { EscanerQr } from './EscanerQr';

// Stock de equipos con N° de serie, cargado a mano por el depósito: se escanean o pegan las series y el tipo (Full, ECO, GS12, pantallas) se
// deduce solo de los primeros 4 dígitos (BO3 no los distingue). Cada ingreso y cada baja queda en un registro que no se borra.
// Ver docs-chimichanga.md tema 62.

const inputBase = 'rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-text outline-none focus:border-primary-400';
const fechaHora = (iso: string) =>
  new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso));
const totalPaginas = (total: number, limite: number) => Math.max(1, Math.ceil(total / limite));

function useDebounced<T>(valor: T, ms = 350): T {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

const TONO_UBICACION: Record<string, BadgeTone> = { deposito: 'ok', tecnico: 'primary', laboratorio: 'warn', cliente: 'neutral', instalado: 'neutral', baja: 'bad' };
const TIPO_MOV: Record<MovimientoEquipo['tipo'], { label: string; tone: BadgeTone }> = {
  ingreso: { label: 'Ingreso', tone: 'ok' },
  baja: { label: 'Baja', tone: 'bad' },
  entrega: { label: 'Entrega', tone: 'primary' },
  devolucion: { label: 'Devolución', tone: 'ok' },
  laboratorio: { label: 'Laboratorio', tone: 'warn' },
  instalacion: { label: 'Instalado', tone: 'neutral' },
};

function Contador({ titulo, valor, nota, destacado }: { titulo: string; valor: number | string; nota?: string; destacado?: boolean }) {
  return (
    <Card className={`flex flex-col gap-0.5 px-4 py-3 ${destacado ? 'border-l-4 border-primary-600' : ''}`}>
      <div className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{titulo}</div>
      <div className={`text-2xl font-extrabold tabular-nums ${valor === 0 ? 'text-muted' : ''}`}>{valor}</div>
      {nota && <div className="text-[11.5px] font-semibold text-muted">{nota}</div>}
    </Card>
  );
}

function ListaMovimientos({ items }: { items: MovimientoEquipo[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((m) => (
        <li key={m.id} className="rounded-md bg-neutral-50 px-3 py-2 text-[12.5px]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={TIPO_MOV[m.tipo].tone}>{TIPO_MOV[m.tipo].label}</Badge>
              <span className="font-mono font-extrabold">{m.serie}</span>
              {m.tipoEquipo && <span className="text-muted">{m.tipoEquipo}</span>}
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
  );
}

// ---- Cargar equipos ----
// La lista se arma de a poco (escribiendo o con pistola + Enter, escaneando el QR con la cámara, pegando o subiendo un CSV) y se ve separada por tipo
// antes de guardar. Nada se guarda hasta tocar "Cargar".
const ORDEN_TIPOS = [...TIPOS_EQUIPO_STOCK.map((t) => t.nombre), 'Sin reconocer'];

function CargarEquipos({ onCargado }: { onCargado: () => void }) {
  const { getIdToken } = useAuth();
  const [series, setSeries] = useState<string[]>([]);
  const [entrada, setEntrada] = useState('');
  const [referencia, setReferencia] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [escaneando, setEscaneando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoCargaEquipos | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  // Suma series a la lista: normaliza, saltea las repetidas y avisa lo que no parece un N° de serie.
  const agregar = useCallback((textos: string[]) => {
    const a = analizarSeries(textos);
    setSeries((actual) => {
      const ya = new Set(actual);
      const nuevas = a.validas.map((v) => v.serie).filter((x) => !ya.has(x));
      return [...actual, ...nuevas];
    });
    const partes: string[] = [];
    if (a.invalidas.length) partes.push(`No parecen un N° de serie (se saltearon): ${a.invalidas.join(', ')}`);
    setAviso(partes.length ? partes.join(' · ') : null);
    setResultado(null);
  }, []);

  const grupos = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const v of analizarSeries(series).validas) {
      const n = v.tipo?.nombre ?? 'Sin reconocer';
      m.set(n, [...(m.get(n) ?? []), v.serie]);
    }
    return ORDEN_TIPOS.filter((n) => m.has(n)).map((n) => [n, m.get(n)!] as const);
  }, [series]);

  async function leerCsv(f: File | undefined) {
    if (!f) return;
    try {
      const filas = seriesDeCsv(await f.text());
      if (filas.length === 0) setAviso('El CSV no tiene ninguna serie.');
      else {
        agregar(filas);
        setAviso((a) => `CSV leído: ${filas.length} ${filas.length === 1 ? 'fila' : 'filas'}.${a ? ` ${a}` : ''}`);
      }
    } catch {
      setAviso('No se pudo leer el archivo.');
    }
    if (archivoRef.current) archivoRef.current.value = '';
  }

  async function cargar() {
    if (enviando || series.length === 0) return;
    setEnviando(true);
    setError(null);
    try {
      const r = await cargarStockEquipos(await getIdToken(), series, referencia.trim());
      setResultado(r);
      setSeries([]);
      setAviso(null);
      onCargado();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudieron cargar los equipos.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="text-[14px] font-extrabold">Cargar equipos al depósito</div>
      <div className="text-[12.5px] font-semibold text-muted">
        Sumá los N° de serie de cualquiera de estas formas: escribir (o pistola) y Enter, escanear el QR con la cámara, pegar una lista o subir un CSV. Se ordenan por tipo según los
        primeros 4 dígitos y no se guardan hasta tocar &quot;Cargar&quot;.
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={entrada}
          onChange={(e) => setEntrada(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (entrada.trim()) agregar([entrada]);
              setEntrada('');
            }
          }}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (/[\s,;]/.test(t.trim())) {
              e.preventDefault();
              agregar(t.split(/[\s,;]+/));
            }
          }}
          placeholder="N° de serie y Enter (o pegá una lista)"
          aria-label="N° de serie a sumar"
          className={`${inputBase} w-72 font-mono`}
        />
        <Button variant="ghost" className="border border-neutral-300 px-3 py-1.5 text-xs" onClick={() => setEscaneando(true)}>
          Escanear QR
        </Button>
        <Button variant="ghost" className="border border-neutral-300 px-3 py-1.5 text-xs" onClick={() => archivoRef.current?.click()}>
          Subir CSV
        </Button>
        <input ref={archivoRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={(e) => void leerCsv(e.target.files?.[0])} />
        {series.length > 0 && (
          <button type="button" onClick={() => setSeries([])} className="ml-auto text-xs font-bold text-muted hover:text-bad">
            Vaciar lista
          </button>
        )}
      </div>
      {aviso && <div className="text-[12.5px] font-semibold text-warning-700">{aviso}</div>}

      {grupos.length === 0 ? (
        <div className="rounded-md border border-dashed border-neutral-300 px-4 py-5 text-center text-[13px] font-semibold text-muted">Todavía no sumaste ningún equipo.</div>
      ) : (
        <div className="grid gap-2.5 md:grid-cols-2">
          {grupos.map(([nombre, lista]) => (
            <div key={nombre} className={`flex flex-col gap-2 rounded-md border p-3 ${nombre === 'Sin reconocer' ? 'border-warning-300 bg-warning-50' : 'border-neutral-200'}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-extrabold">{nombre}</span>
                <span className="text-[12px] font-extrabold tabular-nums text-muted">{lista.length}</span>
              </div>
              {nombre === 'Sin reconocer' && <div className="text-[11.5px] font-semibold text-warning-700">Su comienzo no está en la tabla de tipos: se carga igual.</div>}
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {lista.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 rounded-full bg-neutral-100 py-0.5 pl-2.5 pr-1.5 font-mono text-[12px] font-bold">
                    {s}
                    <button type="button" onClick={() => setSeries((x) => x.filter((y) => y !== s))} aria-label={`Quitar ${s}`} className="rounded-full px-1 text-muted hover:text-bad">
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-[12px] font-bold text-muted">
          Remito, factura o lote (opcional)
          <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={80} placeholder="Ej. remito de fábrica 0003-00045" className={`${inputBase} w-full`} />
        </label>
        <Button className="px-4 py-2 text-xs" disabled={enviando || series.length === 0} onClick={() => void cargar()}>
          {enviando ? 'Cargando…' : series.length > 0 ? `Cargar ${series.length} ${series.length === 1 ? 'equipo' : 'equipos'}` : 'Cargar'}
        </Button>
      </div>
      {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}
      {resultado && (
        <div className="flex flex-col gap-1 rounded-md bg-neutral-50 px-3 py-2 text-[12.5px] font-semibold">
          <div className="text-success-700">
            Cargados: {resultado.cargados.length}
            {resultado.reingresados.length > 0 ? ` · volvieron al depósito (estaban dados de baja): ${resultado.reingresados.join(', ')}` : ''}
          </div>
          {resultado.yaExistian.length > 0 && (
            <div className="text-warning-700">Ya figuraban (no se tocaron): {resultado.yaExistian.map((x) => `${x.serie} (${x.donde.toLowerCase()})`).join(', ')}</div>
          )}
          {resultado.sinReconocer.length > 0 && <div className="text-warning-700">Sin reconocer el tipo: {resultado.sinReconocer.join(', ')}</div>}
        </div>
      )}
      {escaneando && <EscanerQr onSerie={(s) => agregar([s])} onCerrar={() => setEscaneando(false)} />}
    </Card>
  );
}

// ---- Dónde está un equipo ----
function BuscadorEquipo() {
  const { getIdToken } = useAuth();
  const [q, setQ] = useState('');
  const [fichas, setFichas] = useState<FichaEquipo[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buscar() {
    if (!q.trim()) return;
    setBuscando(true);
    setError(null);
    try {
      setFichas(await getStockFicha(await getIdToken(), q.trim()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo buscar.');
    } finally {
      setBuscando(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="text-[14px] font-extrabold">¿Dónde está este equipo?</div>
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void buscar()}
          placeholder="N° de serie (completo o un pedazo)"
          className={`${inputBase} w-full max-w-sm font-mono`}
          aria-label="Buscar un equipo por N° de serie"
        />
        <Button className="px-4 py-1.5 text-xs" disabled={buscando || !q.trim()} onClick={() => void buscar()}>
          {buscando ? 'Buscando…' : 'Buscar'}
        </Button>
      </div>
      {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}
      {fichas && fichas.length === 0 && <div className="text-[12.5px] font-semibold text-muted">No hay ningún equipo con ese N° de serie.</div>}
      {fichas?.map((f) => (
        <div key={f.id} className="flex flex-col gap-2 rounded-md border border-neutral-200 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[14px] font-extrabold">{f.serie}</span>
            <span className="text-[12.5px] font-semibold text-muted">{f.tipoNombre}</span>
            <Badge tone={TONO_UBICACION[f.ubicacion.tipo] ?? 'neutral'}>{f.ubicacionTexto}</Badge>
            <span className="text-[11.5px] font-semibold text-muted">desde {fechaHora(f.desde)}</span>
          </div>
          <ListaMovimientos items={f.movimientos} />
        </div>
      ))}
    </Card>
  );
}

// ---- Listado ----
const POR_PAGINA = 50;

function Listado({ puedeEditar, onCambio }: { puedeEditar: boolean; onCambio: () => void }) {
  const { getIdToken } = useAuth();
  const [ubicacion, setUbicacion] = useState<'' | UbicacionEquipo>('deposito');
  const [tipo, setTipo] = useState('');
  const [q, setQ] = useState('');
  const [pagina, setPagina] = useState(1);
  const qd = useDebounced(q);
  const { data, loading, error, refetch } = useApiData(
    (t) => getStockSeries(t, { ubicacion: ubicacion || undefined, tipo: tipo || undefined, q: qd || undefined, pagina, limite: POR_PAGINA }),
    [ubicacion, tipo, qd, pagina],
  );
  const [bajando, setBajando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorBaja, setErrorBaja] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function darDeBaja(serie: string) {
    if (!motivo.trim()) return setErrorBaja('Contá por qué se da de baja.');
    setEnviando(true);
    setErrorBaja(null);
    try {
      await bajaStockEquipo(await getIdToken(), serie, motivo.trim());
      setBajando(null);
      setMotivo('');
      await refetch();
      onCambio();
    } catch (err) {
      setErrorBaja(err instanceof ApiError ? err.message : 'No se pudo dar de baja.');
    } finally {
      setEnviando(false);
    }
  }

  const filas: EquipoStockItem[] = data?.items ?? [];
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-2 text-[14px] font-extrabold">Equipos cargados</div>
        <select value={ubicacion} onChange={(e) => { setUbicacion(e.target.value as '' | UbicacionEquipo); setPagina(1); }} className={inputBase} aria-label="Estado">
          <option value="deposito">En el depósito</option>
          <option value="baja">Dados de baja</option>
          <option value="">Todos</option>
        </select>
        <select value={tipo} onChange={(e) => { setTipo(e.target.value); setPagina(1); }} className={inputBase} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {TIPOS_EQUIPO_STOCK.map((t) => (
            <option key={t.codigo} value={t.codigo}>
              {t.nombre}
            </option>
          ))}
          <option value="otro">Sin reconocer</option>
        </select>
        <input value={q} onChange={(e) => { setQ(e.target.value); setPagina(1); }} placeholder="Buscar N° de serie…" className={`${inputBase} w-48 font-mono`} aria-label="Buscar" />
        {data && <span className="text-[12px] font-semibold text-muted">{data.total} {data.total === 1 ? 'equipo' : 'equipos'}</span>}
      </div>
      {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}
      {data && filas.length === 0 && <div className="py-6 text-center text-[13px] font-semibold text-muted">No hay equipos con ese filtro. {ubicacion === 'deposito' && !q && !tipo ? 'Cargá los primeros con el cuadro de arriba.' : ''}</div>}
      {filas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] font-extrabold uppercase tracking-wide text-muted">
                <th className="py-2 pr-3">N° de serie</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Dónde está</th>
                <th className="py-2 pr-3">Desde</th>
                {puedeEditar && <th className="py-2 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {filas.map((e) => (
                <tr key={e.id} className="border-b border-neutral-100 align-top last:border-b-0">
                  <td className="py-2 pr-3 font-mono font-extrabold">{e.serie}</td>
                  <td className="py-2 pr-3 font-semibold">{e.tipoNombre}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={TONO_UBICACION[e.ubicacion.tipo] ?? 'neutral'}>{e.ubicacionTexto}</Badge>
                  </td>
                  <td className="py-2 pr-3 font-semibold text-muted">{fechaHora(e.desde)}</td>
                  {puedeEditar && (
                    <td className="py-2 text-right">
                      {e.ubicacion.tipo === 'deposito' &&
                        (bajando === e.serie ? (
                          <div className="flex flex-col items-end gap-1.5">
                            <input
                              value={motivo}
                              onChange={(ev) => setMotivo(ev.target.value)}
                              onKeyDown={(ev) => ev.key === 'Enter' && void darDeBaja(e.serie)}
                              maxLength={200}
                              placeholder="Motivo (rotura, pérdida…)"
                              className={`${inputBase} w-56`}
                              autoFocus
                            />
                            {errorBaja && <span className="text-[11.5px] font-semibold text-bad">{errorBaja}</span>}
                            <span className="flex gap-1.5">
                              <button type="button" disabled={enviando} onClick={() => void darDeBaja(e.serie)} className="rounded-md bg-primary-50 px-2.5 py-1 text-[12px] font-bold text-primary-700 hover:bg-primary-100">
                                {enviando ? 'Guardando…' : 'Confirmar baja'}
                              </button>
                              <button type="button" disabled={enviando} onClick={() => setBajando(null)} className="rounded-md px-2.5 py-1 text-[12px] font-bold text-muted hover:bg-neutral-100">
                                Cancelar
                              </button>
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setBajando(e.serie);
                              setMotivo('');
                              setErrorBaja(null);
                            }}
                            className="rounded-md px-2.5 py-1 text-[12px] font-bold text-muted hover:bg-neutral-100 hover:text-bad"
                          >
                            Baja
                          </button>
                        ))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!data && loading && <div className="py-6 text-center text-[13px] font-semibold text-muted">Cargando…</div>}
      {data && <Pagination page={pagina} totalPages={totalPaginas(data.total, data.limite)} onPageChange={setPagina} />}
    </Card>
  );
}

// ---- Últimos movimientos ----
function Movimientos() {
  const [pagina, setPagina] = useState(1);
  const { data, loading, error } = useApiData((t) => getStockMovimientos(t, { pagina, limite: 20 }), [pagina]);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="text-[14px] font-extrabold">Movimientos</div>
      {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}
      {data && data.items.length === 0 && <div className="text-[12.5px] font-semibold text-muted">Todavía no se cargó ningún equipo.</div>}
      {data && data.items.length > 0 && <ListaMovimientos items={data.items} />}
      {!data && loading && <div className="text-[13px] font-semibold text-muted">Cargando…</div>}
      {data && <Pagination page={pagina} totalPages={totalPaginas(data.total, data.limite)} onPageChange={setPagina} />}
    </Card>
  );
}

export function StockEquipos() {
  const { usuario } = useAuth();
  const puedeEditar = usuario?.role === 'inventario' || usuario?.role === 'admin' || usuario?.role === 'superadmin';
  const resumen = useApiData((t) => getStockResumen(t), [], true, 'stock-equipos-resumen');
  // Cambia al cargar o dar de baja: el listado y los movimientos se vuelven a pedir.
  const [version, setVersion] = useState(0);
  const r = resumen.data;

  async function cambio() {
    await resumen.refetch();
    setVersion((v) => v + 1);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-3xl text-sm font-semibold text-muted">
        Equipos con N° de serie del depósito. Se cargan a mano (escaneando o pegando las series): el tipo se deduce de los primeros 4 dígitos. Cada ingreso y cada baja queda en el
        registro y no se puede borrar.
      </div>
      {resumen.error && <Card className="p-4 text-sm font-semibold text-bad">{resumen.error}</Card>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Contador titulo="En el depósito" valor={r?.deposito ?? '…'} destacado nota={r?.ultimoMovimientoAt ? `Último movimiento: ${fechaHora(r.ultimoMovimientoAt)}` : 'Todavía no se cargó nada'} />
        {(r?.depositoPorTipo ?? TIPOS_EQUIPO_STOCK.map((t) => ({ tipo: t.codigo, nombre: t.nombre, cantidad: 0 }))).map((t) => (
          <Contador key={t.tipo} titulo={t.nombre} valor={r ? t.cantidad : '…'} />
        ))}
        {r && r.bajas > 0 && <Contador titulo="Dados de baja" valor={r.bajas} />}
      </div>

      {puedeEditar && <CargarEquipos onCargado={() => void cambio()} />}
      <BuscadorEquipo key={`b${version}`} />
      <Listado key={`l${version}`} puedeEditar={puedeEditar} onCambio={() => void cambio()} />
      <Movimientos key={`m${version}`} />
    </div>
  );
}
