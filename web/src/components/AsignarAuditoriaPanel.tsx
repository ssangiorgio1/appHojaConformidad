'use client';

import { useState, type FormEvent } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { IconSearch, IconX } from '@/components/ui/Icons';
import { ApiError, asignarAuditoria, listConformidades, listUsuarios } from '@/lib/api';
import { useApiData } from '@/lib/useApiData';
import { useAuth } from '@/auth/AuthContext';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import type { ConformidadDoc } from '@/lib/types';

// El nombre con el que el técnico firmó la hoja.
function nombreTecnico(c: ConformidadDoc): string {
  return c.instalador || '—';
}

// Coordinación elige un servicio ya completo y se lo deja asignado a un auditor.
export function AsignarAuditoriaPanel({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  useBodyScrollLock();
  const { getIdToken } = useAuth();
  const { data: usuarios } = useApiData(listUsuarios, []);
  const auditores = (usuarios ?? []).filter((u) => u.esAuditor && u.activo);

  const [q, setQ] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState<ConformidadDoc[] | null>(null);
  const [elegida, setElegida] = useState<ConformidadDoc | null>(null);
  const [auditorId, setAuditorId] = useState('');
  const [nota, setNota] = useState('');
  const [venceAt, setVenceAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBuscando(true);
    setError(null);
    try {
      const r = await listConformidades(await getIdToken(), { search: q.trim(), status: 'completo', pageSize: 10 });
      setResultados(r.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo buscar.');
    } finally {
      setBuscando(false);
    }
  }

  async function asignar() {
    if (!elegida || !auditorId) return;
    setSaving(true);
    setError(null);
    try {
      await asignarAuditoria(await getIdToken(), {
        conformidadId: elegida._id,
        auditorId,
        ...(nota.trim() ? { nota: nota.trim() } : {}),
        ...(venceAt ? { venceAt: new Date(`${venceAt}T23:59:00`).toISOString() } : {}),
      });
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo asignar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 animate-sheet-fade bg-black/45" onClick={onClose} />
      <Card className="absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col overflow-y-auto overscroll-contain rounded-b-none p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] animate-sheet-up lg:animate-none lg:inset-x-auto lg:bottom-6 lg:right-6 lg:top-6 lg:max-h-none lg:w-[480px] lg:rounded-b-lg lg:pb-5">
        <div className="flex items-center justify-between">
          <div className="text-lg font-extrabold">Asignar auditoría</div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:text-text">
            <IconX />
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-4">
          <div>
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">Servicio a auditar</div>
            {elegida ? (
              <div className="flex items-start justify-between gap-3 rounded-md bg-surface p-3.5 shadow-inset">
                <div className="min-w-0 text-[13px]">
                  <div className="font-extrabold">{elegida.matricula || elegida.codigoActa}</div>
                  <div className="text-muted">{elegida.cliente}</div>
                  <div className="text-muted">Hizo {nombreTecnico(elegida)} · {elegida.fecha}</div>
                </div>
                <button type="button" onClick={() => setElegida(null)} className="text-[12px] font-bold text-primary">
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={buscar} className="relative">
                  <IconSearch className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
                  <Input className="pl-10" placeholder="Patente, cliente o N° de hoja (Enter)" value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
                {buscando && <div className="mt-2 text-[12.5px] text-muted">Buscando...</div>}
                {resultados?.length === 0 && <div className="mt-2 text-[12.5px] text-muted">No hay servicios completos que coincidan.</div>}
                <div className="mt-2 flex flex-col gap-1.5">
                  {resultados?.map((c) => (
                    <button key={c._id} type="button" onClick={() => setElegida(c)} className="rounded-md bg-surface p-3 text-left text-[13px] shadow-soft-sm">
                      <div className="font-extrabold">{c.matricula || c.codigoActa}</div>
                      <div className="text-muted">{c.cliente} · {nombreTecnico(c)} · {c.fecha}</div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">Auditor</div>
            <Select value={auditorId} onChange={(e) => setAuditorId(e.target.value)}>
              <option value="">(elegí un auditor)</option>
              {auditores.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.nombre || u.email}
                </option>
              ))}
            </Select>
            {usuarios && auditores.length === 0 && (
              <div className="mt-1.5 text-[11.5px] font-semibold text-muted">Todavía no hay auditores: activá el permiso en Usuarios.</div>
            )}
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">Para el día (opcional)</div>
            <Input type="date" value={venceAt} onChange={(e) => setVenceAt(e.target.value)} />
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">Nota para el auditor (opcional)</div>
            <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. revisar el cableado, el cliente reclamó" maxLength={500} />
          </div>

          {error && <div className="text-[12.5px] font-semibold text-bad">{error}</div>}

          <Button onClick={asignar} disabled={saving || !elegida || !auditorId}>
            {saving ? 'Asignando...' : 'Asignar auditoría'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
