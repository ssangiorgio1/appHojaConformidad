'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { IconX } from '@/components/ui/Icons';
import { useToast } from '@/components/ui/Toast';
import { cancelarIncidencia, ApiError } from '@/lib/api';
import { useAuth } from '@/auth/AuthContext';
import type { SubtareaIncidencia } from '@/lib/types';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';

// Causas frecuentes: se toca una y se puede completar o cambiar el texto.
const CAUSAS = [
  'El cliente no tiene fecha estimada de reparación de la unidad.',
  'La unidad todavía no se entrega.',
  'Esta en reparación la unidad a intervenir.',
  'El cliente no requiere el servicio'
];

// Coordinación da por terminada una visita fallida / reprogramación SIN fecha nueva. No toca Odoo ni genera PDF: queda el registro con la
// causa, quién y cuándo, y la unidad sale de Pendientes. La causa es obligatoria.
export function CancelarIncidenciaPanel({
  incidencia,
  onClose,
  onUpdated,
}: {
  incidencia: SubtareaIncidencia;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}) {
  useBodyScrollLock();
  const { getIdToken } = useAuth();
  const toast = useToast();
  const [causa, setCausa] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCancelar() {
    if (!causa.trim()) {
      setError('Escribí la causa de la cancelación.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await cancelarIncidencia(await getIdToken(), incidencia._id, causa.trim());
      await onUpdated();
      toast('Reprogramación cancelada.');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cancelar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 animate-sheet-fade bg-black/45" onClick={() => { if (!saving) onClose(); }} />
      <Card className="absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col overflow-y-auto overscroll-contain rounded-b-none p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] animate-sheet-up lg:overflow-visible lg:rounded-b-lg lg:animate-none lg:inset-x-auto lg:bottom-6 lg:right-6 lg:top-6 lg:max-h-none lg:w-[440px] lg:pb-5">
        <div className="flex items-center justify-between">
          <div className="text-lg font-extrabold">Cancelar reprogramación</div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:text-text">
            <IconX />
          </button>
        </div>

        <div className="mt-2 text-[12.5px] font-semibold text-muted">
          {incidencia.subtareaNombre || `Subtarea #${incidencia.subtareaOdooId}`} — se da por terminada sin fecha nueva. No se modifica nada en Odoo: queda el registro con la causa y la
          unidad sale de Pendientes.
        </div>

        <div className="mt-5 flex flex-1 flex-col gap-4">
          <div>
            <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted">Causa</div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {CAUSAS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCausa(c)}
                  className={`rounded-full border px-2.5 py-1 text-left text-[11.5px] font-bold ${causa === c ? 'border-primary-600 text-primary-700' : 'border-neutral-300 text-muted'}`}
                >
                  {c.length > 60 ? `${c.slice(0, 57)}…` : c}
                </button>
              ))}
            </div>
            <textarea
              value={causa}
              onChange={(e) => setCausa(e.target.value)}
              maxLength={500}
              placeholder="Contá por qué no se reprograma"
              className="min-h-[110px] w-full resize-none rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm font-medium outline-none"
            />
          </div>
          {error && <div className="text-[12.5px] font-bold text-bad">{error}</div>}
          <div className="mt-auto flex gap-2">
            <Button variant="ghost" className="flex-1 justify-center border border-neutral-300" onClick={onClose} disabled={saving}>
              Volver
            </Button>
            <Button className="flex-1 justify-center" onClick={handleCancelar} disabled={saving || !causa.trim()}>
              {saving ? 'Cancelando...' : 'Cancelar reprogramación'}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
