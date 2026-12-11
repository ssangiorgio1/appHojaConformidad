'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { IconChevronDown, IconPlus } from '@/components/ui/Icons';
import { AsignarAuditoriaPanel } from '@/components/AsignarAuditoriaPanel';
import { cancelarAuditoria, getResumenTecnicosAuditoria, listAuditorias, type AuditoriaDoc, type AuditoriaEstado, type PasoAuditoriaDoc } from '@/lib/api';
import { useApiData } from '@/lib/useApiData';
import { useAuth } from '@/auth/AuthContext';
import { formatFechaHora } from '@/lib/format';

// Auditorías presenciales (uso interno): coordinación asigna, sigue el avance y ve el puntaje por técnico. El técnico auditado nunca lo ve.

const ESTADO_LABEL: Record<AuditoriaEstado, string> = { pendiente: 'Pendiente', en_curso: 'En curso', hecha: 'Hecha', cancelada: 'Cancelada' };
const ESTADO_TONE: Record<AuditoriaEstado, BadgeTone> = { pendiente: 'warn', en_curso: 'primary', hecha: 'ok', cancelada: 'neutral' };

const PASO_TITULO: Record<string, string> = {
  pre_checklist: 'Controles del PRE',
  pre_fotos: 'Fotos del PRE',
  equipo: 'Equipo instalado',
  post_checklist: 'Controles del POST',
  post_fotos: 'Fotos del POST',
  instalacion: 'Instalación a la vista',
  funcionamiento: 'Funcionamiento',
};
const PASO_ESTADO: Record<PasoAuditoriaDoc['estado'], { label: string; tone: BadgeTone }> = {
  pendiente: { label: 'Pendiente', tone: 'neutral' },
  ok: { label: 'Conforme', tone: 'ok' },
  observacion: { label: 'Observación', tone: 'bad' },
  na: { label: 'No aplica', tone: 'neutral' },
};

function tonoPuntaje(n: number): BadgeTone {
  return n >= 4 ? 'ok' : n >= 3 ? 'warn' : 'bad';
}

function Detalle({ a, onCancelar }: { a: AuditoriaDoc; onCancelar: () => void }) {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="grid grid-cols-2 gap-3 text-[12.5px] sm:grid-cols-4">
        <div><div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Hoja</div><div className="font-semibold">{a.servicio.codigoActa}</div></div>
        <div><div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Servicio hecho por</div><div className="font-semibold">{a.tecnicoNombre || '—'}</div></div>
        <div><div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">Auditor</div><div className="font-semibold">{a.auditorNombre || '—'}{a.origen === 'propia' ? ' (por su cuenta)' : ''}</div></div>
        <div><div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">{a.cerradaAt ? 'Cerrada' : 'Actualizada'}</div><div className="font-semibold">{formatFechaHora(a.cerradaAt ?? a.updatedAt)}</div></div>
      </div>
      {a.nota && <div className="text-[12.5px]"><span className="font-bold">Nota de coordinación:</span> {a.nota}</div>}

      <div className="flex flex-col gap-2">
        {a.pasos.map((p) => (
          <div key={p.clave} className="rounded-md bg-surface p-3 shadow-inset">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-extrabold">{PASO_TITULO[p.clave] ?? p.clave}</div>
              <Badge tone={PASO_ESTADO[p.estado].tone}>{PASO_ESTADO[p.estado].label}</Badge>
            </div>
            <div className="mt-1 text-[12px] text-muted">Técnico cargó: <span className="font-semibold text-text">{p.declarado || '—'}</span></div>
            {p.encontrado && (
              <div className="text-[12px] text-muted">
                Auditor vio: <span className="font-semibold text-text">{p.encontrado}</span>
                {p.coincide === true && ' · coincide'}
                {p.coincide === false && ' · NO coincide'}
              </div>
            )}
            {p.discrepancias && p.discrepancias.length > 0 && (
              <ul className="mt-1.5 list-disc pl-5 text-[12.5px] font-semibold text-danger-700">
                {p.discrepancias.map((d) => {
                  const motivo = p.motivos?.find((m) => m.item === d)?.motivo;
                  return <li key={d}>No coincide: {d}{motivo ? <span className="block font-medium text-text">Motivo: {motivo}</span> : null}</li>;
                })}
              </ul>
            )}
            {p.comentario && <div className="mt-1 text-[12.5px] font-semibold">{p.comentario}</div>}
            {p.fotos.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-3">
                {p.fotos.map((f) => (
                  <a key={f.key} href={f.url} target="_blank" rel="noopener noreferrer" className="w-28">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt={f.texto || 'Foto de la auditoría'} className="h-20 w-28 rounded-md object-cover" />
                    {f.texto && <span className="mt-1 block text-[11.5px] font-semibold leading-tight text-text">{f.texto}</span>}
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {a.comentarioGeneral && <div className="text-[12.5px]"><span className="font-bold">Comentario general:</span> {a.comentarioGeneral}</div>}
      {(a.estado === 'pendiente' || a.estado === 'en_curso') && (
        <div>
          <Button variant="ghost" onClick={onCancelar}>Cancelar auditoría</Button>
        </div>
      )}
    </div>
  );
}

function Fila({ a, onCancelar }: { a: AuditoriaDoc; onCancelar: () => void }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <Card small className="flex flex-col gap-3 p-4">
      <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} className="flex w-full items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <div className="truncate text-[14px] font-extrabold">{a.servicio.matricula || a.servicio.codigoActa} · {a.servicio.cliente || 'Sin cliente'}</div>
          <div className="text-[12.5px] font-semibold text-muted">
            Hizo {a.tecnicoNombre || '—'} · audita {a.auditorNombre || '—'} · {a.servicio.fecha}
          </div>
        </div>
        <div className="flex flex-none items-center gap-2">
          {a.puntaje != null && <Badge tone={tonoPuntaje(a.puntaje)}>{a.puntaje}/5</Badge>}
          <Badge tone={ESTADO_TONE[a.estado]}>{ESTADO_LABEL[a.estado]}</Badge>
          <IconChevronDown className={`text-muted transition-transform ${abierta ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {abierta && <Detalle a={a} onCancelar={onCancelar} />}
    </Card>
  );
}

export default function AuditoriasPage() {
  const { getIdToken } = useAuth();
  const [vista, setVista] = useState<'lista' | 'tecnicos'>('lista');
  const [estado, setEstado] = useState<AuditoriaEstado | ''>('');
  const [asignando, setAsignando] = useState(false);

  const lista = useApiData((t) => listAuditorias(t, estado ? { estado } : {}), [estado]);
  const resumen = useApiData(getResumenTecnicosAuditoria, []);

  async function cancelar(id: string) {
    await cancelarAuditoria(await getIdToken(), id);
    lista.refetch();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-2xl font-extrabold">Auditorías</div>
          <div className="mt-0.5 text-sm font-semibold text-muted">Revisiones presenciales de servicios hechos por los técnicos. Uso interno: no las ve el técnico ni el cliente.</div>
        </div>
        <Button onClick={() => setAsignando(true)} className="flex-none">
          <span className="flex items-center gap-1.5"><IconPlus /> Asignar</span>
        </Button>
      </div>

      <div className="flex gap-2">
        {(['lista', 'tecnicos'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setVista(v)}
            className={`rounded-md px-4 py-2 text-[13px] font-bold ${vista === v ? 'bg-primary-600 text-white' : 'bg-surface text-muted shadow-soft-sm'}`}
          >
            {v === 'lista' ? 'Auditorías' : 'Puntaje por técnico'}
          </button>
        ))}
      </div>

      {vista === 'lista' && (
        <>
          <div className="max-w-[220px]">
            <Select value={estado} onChange={(e) => setEstado(e.target.value as AuditoriaEstado | '')}>
              <option value="">Todos los estados</option>
              {(Object.keys(ESTADO_LABEL) as AuditoriaEstado[]).map((e) => (
                <option key={e} value={e}>{ESTADO_LABEL[e]}</option>
              ))}
            </Select>
          </div>
          {lista.error && <div className="text-[13px] font-semibold text-bad">{lista.error}</div>}
          {lista.data && lista.data.items.length === 0 && <div className="text-sm font-semibold text-muted">Todavía no hay auditorías.</div>}
          <div className="flex flex-col gap-2.5">
            {lista.data?.items.map((a) => <Fila key={a._id} a={a} onCancelar={() => cancelar(a._id)} />)}
          </div>
        </>
      )}

      {vista === 'tecnicos' && (
        <Card small className="overflow-x-auto p-4">
          {resumen.error && <div className="text-[13px] font-semibold text-bad">{resumen.error}</div>}
          {resumen.data && resumen.data.items.length === 0 && <div className="text-sm font-semibold text-muted">Todavía no hay auditorías cerradas.</div>}
          {resumen.data && resumen.data.items.length > 0 && (
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted">
                  <th className="py-2 pr-3">Técnico</th>
                  <th className="py-2 pr-3">Promedio</th>
                  <th className="py-2 pr-3">Auditorías</th>
                  <th className="py-2 pr-3">Con observaciones</th>
                  <th className="py-2">Última</th>
                </tr>
              </thead>
              <tbody>
                {resumen.data.items.map((r) => (
                  <tr key={r.tecnicoId} className="border-t border-line">
                    <td className="py-2.5 pr-3 font-bold">{r.tecnicoNombre || '—'}</td>
                    <td className="py-2.5 pr-3"><Badge tone={tonoPuntaje(r.promedio)}>{r.promedio.toFixed(1)}/5</Badge></td>
                    <td className="py-2.5 pr-3">
                      {r.auditorias}
                      {r.auditorias < 3 && <span className="ml-1.5 text-[11px] font-semibold text-muted">(pocas para promediar)</span>}
                    </td>
                    <td className="py-2.5 pr-3">{r.conObservaciones}</td>
                    <td className="py-2.5">{r.ultima ? formatFechaHora(r.ultima) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {asignando && (
        <AsignarAuditoriaPanel
          onClose={() => setAsignando(false)}
          onCreated={() => {
            setAsignando(false);
            lista.refetch();
          }}
        />
      )}
    </div>
  );
}
