'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconDownload } from '@/components/ui/Icons';
import { generarExportesTrabajos, getExporteTrabajosArchivo, listExportesTrabajos } from '@/lib/api';
import { useAuth } from '@/auth/AuthContext';
import { useApiData } from '@/lib/useApiData';
import type { ExporteTrabajosItem } from '@/lib/types';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const etiquetaMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

// Los 12 meses anteriores al actual, para poder generar un mes que todavía no tiene exportes.
function mesesRecientes(): string[] {
  const hoy = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// Excel de trabajos por técnico y mes (trabajos hechos, visitas fallidas / reprogramaciones y retiros), con el formato de los que se mandan.
// Se generan solos el día 1 de cada mes (cron) y se pueden regenerar a mano; los archivos quedan guardados para bajarlos cuando se quiera.
export default function ExportesTrabajosPage() {
  const { getIdToken } = useAuth();
  const [mes, setMes] = useState<string>('');
  const { data, loading, error, refetch } = useApiData((idToken) => listExportesTrabajos(idToken, mes || undefined), [mes]);
  const [generando, setGenerando] = useState(false);
  const [bajando, setBajando] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ error: boolean; texto: string } | null>(null);

  const mesActual = data?.mes ?? mes;
  const opcionesMes = [...new Set([...(data?.meses ?? []), ...mesesRecientes()])].sort().reverse();

  async function generar() {
    if (!mesActual) return;
    setGenerando(true);
    setMensaje(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Sesión vencida. Volvé a iniciar sesión.');
      const r = await generarExportesTrabajos(idToken, mesActual);
      setMensaje({ error: false, texto: `Generados ${r.generados.length} Excel de ${etiquetaMes(r.mes)}${r.sinActividad ? ` (${r.sinActividad} técnicos sin actividad)` : ''}.` });
      setMes(r.mes);
      refetch();
    } catch (err) {
      setMensaje({ error: true, texto: err instanceof Error ? err.message : 'No se pudieron generar los Excel.' });
    } finally {
      setGenerando(false);
    }
  }

  async function bajar(item: ExporteTrabajosItem) {
    setBajando(item.id);
    setMensaje(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Sesión vencida. Volvé a iniciar sesión.');
      const blob = await getExporteTrabajosArchivo(idToken, item.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.nombreArchivo;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMensaje({ error: true, texto: err instanceof Error ? err.message : 'No se pudo descargar el Excel.' });
    } finally {
      setBajando(null);
    }
  }

  const items = data?.items ?? [];
  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="text-2xl font-extrabold">Exportes de trabajos</div>
        <div className="mt-0.5 text-sm font-semibold text-muted">
          Un Excel por técnico y mes: trabajos hechos, visitas fallidas / reprogramaciones y retiros. Se generan solos el día 1 de cada mes.{' '}
          <Link href="/reportes/tecnicos" className="font-bold text-primary-600">
            Para un período libre, usá Reportes de técnicos
          </Link>
          .
        </div>
      </div>

      <Card small className="flex flex-wrap items-end gap-4 p-4">
        <label className="flex flex-col gap-1 text-[13px] font-extrabold">
          Mes
          <select
            value={mesActual ?? ''}
            onChange={(e) => setMes(e.target.value)}
            className="rounded-md border border-border bg-surface px-3 py-2.5 text-sm font-semibold"
          >
            {opcionesMes.map((m) => (
              <option key={m} value={m}>
                {etiquetaMes(m)}
              </option>
            ))}
          </select>
        </label>
        <Button onClick={generar} disabled={generando || !mesActual}>
          {generando ? 'Generando...' : items.length ? 'Regenerar este mes' : 'Generar este mes'}
        </Button>
        {mensaje && <div className={`text-sm font-semibold ${mensaje.error ? 'text-bad' : 'text-ok'}`}>{mensaje.texto}</div>}
      </Card>

      {error && <Card className="p-4 text-sm font-semibold text-bad">{error}</Card>}

      <Card className="p-2.5 pb-4">
        {loading && !data ? (
          <div className="p-4 text-sm font-semibold text-muted">Cargando...</div>
        ) : items.length === 0 ? (
          <div className="p-4 text-sm font-semibold text-muted">Todavía no hay Excel de {mesActual ? etiquetaMes(mesActual) : 'ese mes'}. Tocá «Generar este mes».</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[12px] font-extrabold uppercase text-muted">
                  <th className="p-2.5">Técnico</th>
                  <th className="p-2.5 text-right">Trabajos</th>
                  <th className="p-2.5 text-right">Visitas fallidas</th>
                  <th className="p-2.5 text-right">Retiros</th>
                  <th className="p-2.5">Generado</th>
                  <th className="p-2.5" />
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="border-t border-border">
                    <td className="p-2.5 font-bold">{it.tecnicoNombre}</td>
                    <td className="p-2.5 text-right">{it.resumen.trabajos}</td>
                    <td className="p-2.5 text-right">{it.resumen.fallidas}</td>
                    <td className="p-2.5 text-right">{it.resumen.retiros}</td>
                    <td className="p-2.5 text-muted">
                      {fechaHora(it.generadoEn)} <Badge tone={it.origen === 'cron' ? 'primary' : 'neutral'}>{it.origen === 'cron' ? 'Automático' : 'Manual'}</Badge>
                    </td>
                    <td className="p-2.5 text-right">
                      <Button onClick={() => bajar(it)} disabled={bajando === it.id}>
                        <IconDownload className="h-4 w-4" />
                        {bajando === it.id ? 'Bajando...' : 'Excel'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
