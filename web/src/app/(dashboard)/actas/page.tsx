'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { MultiSelectBuscable } from '@/components/ui/MultiSelectBuscable';
import { Pagination } from '@/components/ui/Pagination';
import { IconChevronDown, IconDocument, IconSearch, IconX } from '@/components/ui/Icons';
import { getRetiroEquipoPdf, listRetirosEquipo, listUsuarios, setAltaRetiroEquipo } from '@/lib/api';
import { useApiData } from '@/lib/useApiData';
import { useAuth } from '@/auth/AuthContext';
import { formatFechaHora, formatIsoDateTime } from '@/lib/format';
import { TareaIdLink, TicketIdLink } from '@/components/TicketOdooLink';
import { AltaCheckToggle, canToggleAlta } from '@/components/AltaCheckToggle';
import { ReporteUnidad } from '@/components/ReporteUnidad';
import { RESPONSABLES_TICKET_OPCIONES } from '@/lib/responsablesTicket';
import Link from 'next/link';
import type { EstadoEquipoRetiro, ModalidadRetiro, RetiroEquipoDoc } from '@/lib/types';

const PAGE_SIZE = 20;

// 'entrega' = el cliente le da el equipo en mano al técnico (es un RETIRO para la empresa); 'deja_para_retirar' = el técnico lo deja.
const MODALIDAD_LABEL: Record<ModalidadRetiro, string> = {
  entrega: 'Retiro · lo entregó el cliente',
  deja_para_retirar: 'Entrega · lo dejó el técnico',
};
const MODALIDAD_TONE: Record<ModalidadRetiro, BadgeTone> = { entrega: 'ok', deja_para_retirar: 'neutral' };

const ESTADO_EQUIPO_LABEL: Record<EstadoEquipoRetiro, string> = { completo: 'Completo', incompleto: 'Incompleto', danado: 'Dañado' };
const ESTADO_EQUIPO_TONE: Record<EstadoEquipoRetiro, BadgeTone> = { completo: 'ok', incompleto: 'warn', danado: 'bad' };

const DESTINO_ESTADO: Record<string, string> = { borrador_pre: 'borrador del PRE', pendiente_post: 'PRE hecho, falta el POST', completo: 'completa' };

function nombreTecnico(a: RetiroEquipoDoc): string {
  const t = a.tecnicoId;
  if (!t) return '—';
  if (typeof t === 'string') return t.slice(-6);
  return t.nombre || t.email || '—';
}

// N° de equipo del acta, con un "+N" si se entregaron más (el primero va en `equipo`, el resto en `equiposExtra`).
function equipoResumen(a: RetiroEquipoDoc): string {
  if (a.equipoExtraviado) return 'No se recibió: extraviado';
  const principal = a.equipo?.numero || a.equipo?.imei || '';
  const extras = (a.equiposExtra ?? []).length;
  if (!principal && !extras) return '—';
  return extras ? `${principal || 'sin N°'} +${extras}` : principal;
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">{etiqueta}</div>
      <div className="text-[12.5px] font-semibold">{children}</div>
    </div>
  );
}

// Estado del envío del PDF al ticket de Odoo, para que coordinación vea si el acta llegó o por qué no.
function EstadoPdfTicket({ a }: { a: RetiroEquipoDoc }) {
  if (!a.ticketOdooId) return <span className="text-muted">Sin ticket vinculado: el acta no se adjuntó a Odoo</span>;
  if (a.pdfAt) return <span>Adjunto al ticket <TicketIdLink id={a.ticketOdooId} /> · {formatIsoDateTime(a.pdfAt)}</span>;
  if (a.pdfError) return <span className="text-bad">No se pudo adjuntar al ticket <TicketIdLink id={a.ticketOdooId} />: {a.pdfError}</span>;
  return <span className="text-muted">Pendiente de adjuntar al ticket <TicketIdLink id={a.ticketOdooId} /></span>;
}

// Qué pasó, en una frase: quién sacó el equipo y cómo llegó a WARA (el cliente lo desinstaló y lo entregó, o lo dejó para que lo retiren).
function queSeHizo(a: RetiroEquipoDoc): string {
  const entrega = a.entrega ?? {};
  if (a.equipoExtraviado) return 'El cliente ya había desinstalado el equipo por su cuenta, pero no lo encuentra o lo extravió: no se recibió ningún equipo.';
  if (a.modalidad === 'entrega') {
    return `El cliente desinstaló el equipo por su cuenta y se lo entregó al técnico${entrega.nombre ? ` (entrega: ${entrega.nombre})` : ''}.`;
  }
  const donde = [entrega.nombre && `con ${entrega.nombre}`, entrega.lugar && `en ${entrega.lugar}`].filter(Boolean).join(' ');
  return `El técnico entregó el equipo al cliente${donde ? `: queda ${donde}` : ''}. No se intervino la unidad.`;
}

function DetalleActa({
  a,
  usuarioRole,
  usuarioNombre,
  onToggleAlta,
}: {
  a: RetiroEquipoDoc;
  usuarioRole: string | undefined;
  usuarioNombre: (usuarioId: string) => string;
  onToggleAlta: (a: RetiroEquipoDoc, area: 'mesaAyuda' | 'coordinacion', checked: boolean) => Promise<void>;
}) {
  const recibidos = (a.adicionales ?? []).filter((x) => x.recibido).map((x) => x.nombre);
  const faltantes = (a.adicionales ?? []).filter((x) => !x.recibido).map((x) => x.nombre);
  const extras = a.equiposExtra ?? [];
  const entrega = a.entrega ?? {};
  const fotos = a.fotos ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-md border border-line bg-surface px-3 py-2 text-[12.5px] font-semibold">
        <span className="mr-1.5 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Qué se hizo</span>
        {queSeHizo(a)}
      </div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
        <Dato etiqueta={a.modalidad === 'entrega' ? 'Quién entrega' : 'Queda con'}>{entrega.nombre || '—'}</Dato>
        <Dato etiqueta="Teléfono">{entrega.telefono || '—'}</Dato>
        {a.modalidad === 'deja_para_retirar' && <Dato etiqueta="Dónde queda">{entrega.lugar || '—'}</Dato>}
        {a.equipoExtraviado ? (
          <Dato etiqueta="Equipo">El cliente avisó que ya lo había desinstalado, pero no lo encuentra o lo extravió. No se recibió ningún equipo.</Dato>
        ) : (
          <Dato etiqueta="Equipo">
            N° {a.equipo?.numero || '—'}
            {a.equipo?.imei ? <span className="text-muted"> · IMEI {a.equipo.imei}</span> : null}
          </Dato>
        )}
        {extras.length > 0 && (
          <Dato etiqueta={`Otros equipos (${extras.length})`}>
            <ul>
              {extras.map((e, i) => (
                <li key={i}>
                  N° {e.numero || '—'}
                  {e.imei ? <span className="text-muted"> · IMEI {e.imei}</span> : null}
                </li>
              ))}
            </ul>
          </Dato>
        )}
        {(recibidos.length > 0 || faltantes.length > 0) && (
          <Dato etiqueta="Adicionales">
            {recibidos.length > 0 && <div>Recibidos: {recibidos.join(', ')}</div>}
            {faltantes.length > 0 && <div className="text-bad">Faltan: {faltantes.join(', ')}</div>}
          </Dato>
        )}
        {a.observaciones && <Dato etiqueta={a.equipoExtraviado ? 'Qué pasó (interno, no sale en el PDF)' : 'Observaciones'}>{a.observaciones}</Dato>}
        {a.reinstalaEnOtraUnidad && (
          <Dato etiqueta="Destino del equipo">
            {a.destino ? (
              <div className="flex flex-col gap-1.5">
                <div>
                  Se instala en la unidad nueva:{' '}
                  <Link href={`/conformidades/${a.destino._id}`} className="font-bold text-primary hover:underline">
                    hoja #{a.destino.numero || a.destino.codigoActa}
                    {a.destino.matricula ? ` (${a.destino.matricula})` : ''}
                  </Link>{' '}
                  <span className="text-muted">· {DESTINO_ESTADO[a.destino.status] ?? a.destino.status}</span>
                </div>
                {a.destino.incidencia && <ReporteUnidad i={a.destino.incidencia} />}
              </div>
            ) : (
              <span className="text-muted">Se instala en otra unidad del cliente (cambio de unidad). Todavía no se creó la hoja de la unidad nueva.</span>
            )}
          </Dato>
        )}
        {(['mesaAyuda', 'coordinacion'] as const).map((area) => (
          <Dato key={area} etiqueta={`Alta · ${area === 'mesaAyuda' ? 'Mesa de ayuda' : 'Coordinación'}`}>
            <AltaCheckToggle
              area={area}
              value={a.altaEquipo?.[area] ?? { checked: false, usuarioId: null, fecha: null }}
              canToggle={canToggleAlta(usuarioRole, area)}
              usuarioNombre={usuarioNombre}
              onToggle={(checked) => onToggleAlta(a, area, checked)}
              showDetail
            />
          </Dato>
        ))}
        <Dato etiqueta="Tarea de Odoo">
          <TareaIdLink id={a.tareaOdooId} />
          {a.subtareaOdooId ? <span className="text-muted"> · <TareaIdLink id={a.subtareaOdooId} prefijo="unidad " /></span> : null}
        </Dato>
        <Dato etiqueta="PDF en el ticket">
          <EstadoPdfTicket a={a} />
        </Dato>
        <Dato etiqueta="Firma">
          {a.firma?.url ? (
            <div className="flex flex-col gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- firma en el bucket público, tamaño chico */}
              <img src={a.firma.url} alt="Firma" className="h-14 w-32 rounded border border-line bg-white object-contain" />
              {a.firma.nombreFirmante && <span className="text-muted">{a.firma.nombreFirmante}</span>}
            </div>
          ) : (
            <span className="text-muted">Sin firma{a.firma?.motivo ? `: ${a.firma.motivo}` : ''}</span>
          )}
        </Dato>
      </div>
      {fotos.length > 0 && (
        <div>
          <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Fotos ({fotos.length})</div>
          <div className="flex flex-wrap gap-2">
            {fotos.map((f, i) => (
              <a key={i} href={f.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura de una foto del bucket público */}
                <img src={f.url} alt={`Foto ${i + 1}`} className="h-20 w-28 rounded border border-line object-cover" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ActasPage() {
  const { getIdToken, usuario } = useAuth();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [modalidad, setModalidad] = useState<ModalidadRetiro | ''>('');
  const [tecnicoIds, setTecnicoIds] = useState<string[]>([]);
  const [responsables, setResponsables] = useState<string[]>([]);
  const [altaMesaAyuda, setAltaMesaAyuda] = useState<'pendiente' | 'hecho' | ''>('');
  const [altaCoordinacion, setAltaCoordinacion] = useState<'pendiente' | 'hecho' | ''>('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [page, setPage] = useState(1);
  const [showFiltros, setShowFiltros] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [pdfEnCurso, setPdfEnCurso] = useState<string | null>(null);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);

  // Desde la hoja de la unidad nueva se llega con ?q=<N° de equipo>: arranca ya filtrado por ese acta.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- toma el filtro de la URL una sola vez, al abrir
    if (q) setSearch(q);
  }, []);

  // Espera una pausa al tipear antes de pedir al API (no una consulta por tecla).
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: usuariosData } = useApiData((idToken) => listUsuarios(idToken), []);
  const tecnicoOpciones = useMemo(
    () =>
      (usuariosData ?? [])
        .filter((u) => u.role === 'tecnico')
        .map((u) => ({ value: u._id, label: u.nombre || u.email }))
        .sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' })),
    [usuariosData],
  );
  const usuarioNombre = useMemo(() => {
    const map = new Map((usuariosData ?? []).map((u) => [u._id, u.nombre || u.email]));
    return (usuarioId: string) => map.get(usuarioId) ?? usuarioId.slice(-6);
  }, [usuariosData]);
  const tecnicoNombrePorId = useMemo(() => new Map(tecnicoOpciones.map((o) => [o.value, o.label])), [tecnicoOpciones]);

  const tecnicoIdsParam = tecnicoIds.join(',');
  const responsablesParam = responsables.join(',');
  const { data, loading, error, setData } = useApiData(
    (idToken) =>
      listRetirosEquipo(idToken, {
        page,
        pageSize: PAGE_SIZE,
        search: debouncedSearch || undefined,
        modalidad: modalidad || undefined,
        tecnicoId: tecnicoIdsParam || undefined,
        ticketResponsable: responsablesParam || undefined,
        altaMesaAyuda: altaMesaAyuda || undefined,
        altaCoordinacion: altaCoordinacion || undefined,
        fechaDesde: fechaDesde || undefined,
        fechaHasta: fechaHasta || undefined,
      }),
    [page, debouncedSearch, modalidad, tecnicoIdsParam, responsablesParam, altaMesaAyuda, altaCoordinacion, fechaDesde, fechaHasta],
  );

  // Se reemplaza solo el acta tocada con la respuesta del servidor (sin recargar la lista ni perder las filas desplegadas).
  async function handleToggleAlta(a: RetiroEquipoDoc, area: 'mesaAyuda' | 'coordinacion', checked: boolean) {
    const updated = await setAltaRetiroEquipo(await getIdToken(), a._id, area, checked);
    setData((prev) => (prev ? { ...prev, data: prev.data.map((x) => (x._id === a._id ? { ...x, altaEquipo: updated.altaEquipo } : x)) } : prev));
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // La pestaña se abre antes de pedir el PDF (si no, el navegador bloquea la ventana); si falla, se cierra y se avisa.
  async function verPdf(a: RetiroEquipoDoc) {
    if (pdfEnCurso) return;
    setPdfEnCurso(a._id);
    setErrorPdf(null);
    const win = window.open('', '_blank');
    try {
      const blob = await getRetiroEquipoPdf(await getIdToken(), a._id);
      const blobUrl = URL.createObjectURL(blob);
      if (win && !win.closed) {
        win.location.href = blobUrl;
      } else {
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `${a.modalidad === 'entrega' ? 'retiro' : 'entrega'}_equipo_${a.subtareaNombre || a._id}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (err) {
      win?.close();
      setErrorPdf(err instanceof Error ? err.message : 'No se pudo abrir el PDF.');
    } finally {
      setPdfEnCurso(null);
    }
  }

  const activeFilters = useMemo(
    () =>
      [
        search && { key: 'search', label: `Buscar: "${search}"`, onRemove: () => setSearch('') },
        tecnicoIds.length > 0 && {
          key: 'tecnico',
          label: `${tecnicoIds.length === 1 ? 'Técnico' : 'Técnicos'}: ${tecnicoIds.map((id) => tecnicoNombrePorId.get(id) ?? id.slice(-6)).join(', ')}`,
          onRemove: () => setTecnicoIds([]),
        },
        responsables.length > 0 && {
          key: 'responsables',
          label: `Ticket asignado a: ${responsables.map((c) => RESPONSABLES_TICKET_OPCIONES.find((o) => o.value === c)?.label ?? c).join(', ')}`,
          onRemove: () => setResponsables([]),
        },
        altaMesaAyuda && { key: 'altaMA', label: `Alta MA: ${altaMesaAyuda === 'hecho' ? 'Hecho' : 'Pendiente'}`, onRemove: () => setAltaMesaAyuda('') },
        altaCoordinacion && { key: 'altaCoord', label: `Alta Coord: ${altaCoordinacion === 'hecho' ? 'Hecho' : 'Pendiente'}`, onRemove: () => setAltaCoordinacion('') },
        modalidad && { key: 'modalidad', label: MODALIDAD_LABEL[modalidad], onRemove: () => setModalidad('') },
        fechaDesde && { key: 'desde', label: `Desde ${formatFechaHora(fechaDesde)}`, onRemove: () => setFechaDesde('') },
        fechaHasta && { key: 'hasta', label: `Hasta ${formatFechaHora(fechaHasta)}`, onRemove: () => setFechaHasta('') },
      ].filter((f): f is { key: string; label: string; onRemove: () => void } => Boolean(f)),
    [search, tecnicoIds, responsables, altaMesaAyuda, altaCoordinacion, modalidad, fechaDesde, fechaHasta, tecnicoNombrePorId],
  );

  function limpiarFiltros() {
    setPage(1);
    setSearch('');
    setTecnicoIds([]);
    setResponsables([]);
    setAltaMesaAyuda('');
    setAltaCoordinacion('');
    setModalidad('');
    setFechaDesde('');
    setFechaHasta('');
  }

  const botonPdf = (a: RetiroEquipoDoc) => (
    <button
      type="button"
      onClick={() => verPdf(a)}
      disabled={pdfEnCurso !== null}
      title="Ver el PDF del acta"
      aria-label="Ver el PDF del acta"
      className="flex h-[34px] w-[34px] items-center justify-center rounded-md bg-surface shadow-soft-sm disabled:opacity-40"
    >
      <IconDocument size={16} />
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="text-2xl font-extrabold">Actas de retiro y entrega</div>
        <div className="mt-0.5 text-sm font-semibold text-muted">
          {data ? `${data.total} actas` : 'Cargando...'} · El cliente entrega un equipo (retiro) o el técnico lo deja entregado, sin intervenir la unidad.
        </div>
      </div>

      <Card small className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="text-[13px] font-extrabold">Filtros</div>
            {activeFilters.length > 0 && <Badge tone="primary">{activeFilters.length}</Badge>}
          </div>
          <button
            type="button"
            onClick={() => setShowFiltros((v) => !v)}
            aria-expanded={showFiltros}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-bold text-primary sm:hidden"
          >
            {showFiltros ? 'Ocultar' : 'Más filtros'}
            <IconChevronDown className={`transition-transform ${showFiltros ? 'rotate-180' : ''}`} />
          </button>
          {activeFilters.length > 0 && (
            <button type="button" onClick={limpiarFiltros} className="flex items-center gap-1 text-[11.5px] font-bold text-muted hover:text-text">
              <IconX size={12} />
              Limpiar filtros
            </button>
          )}
        </div>

        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
          <Input
            className="pl-10"
            placeholder="Unidad, cliente, N° de equipo, IMEI, quién entrega o N° de ticket..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>

        <div className={`${showFiltros ? 'grid' : 'hidden'} grid-cols-2 gap-3 sm:grid sm:grid-cols-4`}>
          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Técnico</div>
            <MultiSelectBuscable
              opciones={tecnicoOpciones}
              seleccionados={tecnicoIds}
              onChange={(ids) => {
                setPage(1);
                setTecnicoIds(ids);
              }}
              todosLabel="Todos"
              plural="técnicos"
              buscarPlaceholder="Escribí el nombre del técnico..."
              sinResultadosLabel="Ningún técnico coincide"
            />
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Ticket asignado a</div>
            <MultiSelectBuscable
              opciones={RESPONSABLES_TICKET_OPCIONES}
              seleccionados={responsables}
              onChange={(v) => {
                setPage(1);
                setResponsables(v);
              }}
              todosLabel="Todos"
              plural="personas"
              buscarPlaceholder="Escribí el nombre..."
              sinResultadosLabel="Nadie coincide"
            />
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Alta mesa de ayuda</div>
            <Select
              value={altaMesaAyuda}
              onChange={(e) => {
                setPage(1);
                setAltaMesaAyuda(e.target.value as 'pendiente' | 'hecho' | '');
              }}
            >
              <option value="">Todos</option>
              <option value="pendiente">Pendiente</option>
              <option value="hecho">Hecho</option>
            </Select>
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Alta coordinación</div>
            <Select
              value={altaCoordinacion}
              onChange={(e) => {
                setPage(1);
                setAltaCoordinacion(e.target.value as 'pendiente' | 'hecho' | '');
              }}
            >
              <option value="">Todos</option>
              <option value="pendiente">Pendiente</option>
              <option value="hecho">Hecho</option>
            </Select>
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Tipo</div>
            <Select
              value={modalidad}
              onChange={(e) => {
                setPage(1);
                setModalidad(e.target.value as ModalidadRetiro | '');
              }}
            >
              <option value="">Todos</option>
              <option value="entrega">{MODALIDAD_LABEL.entrega}</option>
              <option value="deja_para_retirar">{MODALIDAD_LABEL.deja_para_retirar}</option>
            </Select>
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Desde</div>
            <Input
              type="date"
              value={fechaDesde}
              max={fechaHasta || undefined}
              onChange={(e) => {
                setPage(1);
                setFechaDesde(e.target.value);
              }}
            />
          </div>

          <div>
            <div className="mb-1 text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Hasta</div>
            <Input
              type="date"
              value={fechaHasta}
              min={fechaDesde || undefined}
              onChange={(e) => {
                setPage(1);
                setFechaHasta(e.target.value);
              }}
            />
          </div>
        </div>

        {activeFilters.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
            {activeFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={f.onRemove}
                className="flex items-center gap-1.5 rounded-full bg-bg px-3 py-1 text-[11.5px] font-bold text-text shadow-inset"
              >
                {f.label}
                <IconX size={11} />
              </button>
            ))}
          </div>
        )}
      </Card>

      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}
      {errorPdf && <Card className="p-4 text-sm font-semibold text-bad">{errorPdf}</Card>}

      {/* < lg: una tarjeta por acta. */}
      <div className={`flex flex-col gap-3 transition-opacity lg:hidden ${loading && data ? 'opacity-60' : ''}`}>
        {loading && !data && <Card className="p-4 text-sm font-semibold text-muted">Cargando...</Card>}
        {!loading && data?.data.length === 0 && <Card className="p-4 text-sm font-semibold text-muted">No se encontraron actas.</Card>}
        {data?.data.map((a) => {
          const expanded = expandedIds.has(a._id);
          return (
            <Card key={a._id} className="overflow-hidden">
              <div className="flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-extrabold">{a.subtareaNombre || 'Sin unidad'}</div>
                    <div className="truncate text-[13px] font-semibold text-muted">{a.clienteNombre || '—'}</div>
                  </div>
                  <Badge tone={MODALIDAD_TONE[a.modalidad]}>{a.modalidad === 'entrega' ? 'Retiro' : 'Entrega'}</Badge>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] font-semibold">
                  <div className="truncate text-muted">Equipo: <span className="text-text">{equipoResumen(a)}</span></div>
                  <div className="truncate text-muted">Ticket: <span className="text-text">{a.ticketOdooId ? <TicketIdLink id={a.ticketOdooId} /> : '—'}</span></div>
                  <div className="truncate text-muted">Téc.: <span className="text-text">{nombreTecnico(a)}</span></div>
                  <div className="truncate text-muted">{formatIsoDateTime(a.createdAt)}</div>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(a._id)}
                    aria-expanded={expanded}
                    className="flex min-h-10 items-center gap-1 rounded-md px-2 text-[12.5px] font-bold text-muted"
                  >
                    {expanded ? 'Ocultar detalle' : 'Ver detalle'}
                    <IconChevronDown className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                  {botonPdf(a)}
                </div>
              </div>
              {expanded && (
                <div className="border-t border-line bg-bg p-4">
                  <DetalleActa a={a} usuarioRole={usuario?.role} usuarioNombre={usuarioNombre} onToggleAlta={handleToggleAlta} />
                </div>
              )}
            </Card>
          );
        })}
        {data && (
          <Card className="pb-4">
            <Pagination page={page} totalPages={data.totalPages} onPageChange={setPage} />
          </Card>
        )}
      </div>

      <Card className="hidden p-2.5 pb-4 lg:block">
        <div className="overflow-x-auto">
          <div className="min-w-[1300px]">
            <div className="grid grid-cols-[32px_1.3fr_1.4fr_0.8fr_1.4fr_1fr_1.2fr_1fr_0.9fr_0.9fr_60px] pb-2.5 pt-4">
              {['', 'Unidad', 'Cliente', 'Ticket', 'Tipo', 'Equipo', 'Técnico', 'Fecha', 'Alta MA', 'Alta Coord', ''].map((h, i) => (
                <div key={i} className="px-3.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">
                  {h}
                </div>
              ))}
            </div>

            {loading && !data && <div className="px-3 py-6 text-sm font-semibold text-muted">Cargando...</div>}
            {!loading && data?.data.length === 0 && <div className="px-3 py-6 text-sm font-semibold text-muted">No se encontraron actas.</div>}

            <div className={`transition-opacity ${loading && data ? 'opacity-60' : ''}`}>
              {data?.data.map((a) => {
                const expanded = expandedIds.has(a._id);
                const estado = a.equipo?.estado || '';
                return (
                  <div key={a._id} className="border-t border-line">
                    <div
                      onClick={(e) => {
                        const selection = window.getSelection()?.toString();
                        if (selection && selection.trim().length > 0) return;
                        const target = e.target as HTMLElement | null;
                        if (target?.closest('button, a, input, [role="button"], label')) return;
                        toggleExpanded(a._id);
                      }}
                      className="grid cursor-pointer grid-cols-[32px_1.3fr_1.4fr_0.8fr_1.4fr_1fr_1.2fr_1fr_0.9fr_0.9fr_60px] items-center hover:bg-neutral-50/70"
                    >
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(a._id)}
                          title={expanded ? 'Ocultar detalle' : 'Ver detalle'}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-bg"
                        >
                          <IconChevronDown className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                      <div className="p-3.5 text-[13px] font-bold text-primary">{a.subtareaNombre || 'Sin unidad'}</div>
                      <div className="p-3.5 text-[13px] font-semibold">{a.clienteNombre || '—'}</div>
                      <div className="p-3.5 text-[13px] font-semibold text-muted">{a.ticketOdooId ? <TicketIdLink id={a.ticketOdooId} /> : '—'}</div>
                      <div className="flex flex-col items-start gap-1 p-3.5">
                        <Badge tone={MODALIDAD_TONE[a.modalidad]}>{MODALIDAD_LABEL[a.modalidad]}</Badge>
                        {a.equipoExtraviado && <Badge tone="bad">Equipo extraviado</Badge>}
                        {estado && <Badge tone={ESTADO_EQUIPO_TONE[estado]}>Equipo {ESTADO_EQUIPO_LABEL[estado].toLowerCase()}</Badge>}
                      </div>
                      <div className="p-3.5 text-[13px] font-semibold">{equipoResumen(a)}</div>
                      <div className="p-3.5 text-[13px] font-semibold text-muted">{nombreTecnico(a)}</div>
                      <div className="p-3.5 text-[13px] font-semibold text-muted">{formatIsoDateTime(a.createdAt)}</div>
                      {(['mesaAyuda', 'coordinacion'] as const).map((area) => (
                        <div key={area} className="p-3.5">
                          <AltaCheckToggle
                            area={area}
                            value={a.altaEquipo?.[area] ?? { checked: false, usuarioId: null, fecha: null }}
                            canToggle={canToggleAlta(usuario?.role, area) && expanded}
                            usuarioNombre={usuarioNombre}
                            onToggle={(checked) => handleToggleAlta(a, area, checked)}
                            titleOverride={canToggleAlta(usuario?.role, area) && !expanded ? 'Desplegá la fila (flecha a la izquierda) para revisar el acta antes de marcarla.' : undefined}
                            showDetail
                          />
                        </div>
                      ))}
                      <div className="p-3.5">{botonPdf(a)}</div>
                    </div>

                    {expanded && (
                      <div className="border-t border-line bg-bg px-4 py-4">
                        <DetalleActa a={a} usuarioRole={usuario?.role} usuarioNombre={usuarioNombre} onToggleAlta={handleToggleAlta} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {data && <Pagination page={page} totalPages={data.totalPages} onPageChange={setPage} />}
      </Card>
    </div>
  );
}
