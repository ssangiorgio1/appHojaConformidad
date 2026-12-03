import { formatIsoDateTime } from '@/lib/format';
import type { IncidenciaResumenDoc } from '@/lib/types';

// Último reporte de una unidad ("no estaba", reprogramación, etc.) en una línea, para ver el estado de la unidad nueva de un cambio de unidad.
const TIPO: Record<string, string> = {
  no_encontrada: 'No estaba en el lugar',
  pre_cancelado: 'Reprogramación propuesta por el técnico',
  reprogramado_cliente: 'Reprogramada a pedido del cliente',
  llegada_tarde: 'Llegada tarde',
  requiere_otro_tecnico: 'Requiere otra intervención de otro técnico',
};
const ESTADO: Record<string, string> = {
  pendiente_reprogramar: 'Pendiente de reprogramar',
  propuesta_pendiente: 'Propuesta enviada, espera a coordinación',
  rechazada: 'Propuesta rechazada por coordinación',
  reprogramada: 'Reprogramada por coordinación',
  cancelada: 'Cancelada sin fecha nueva',
};

export function ReporteUnidad({ i }: { i: IncidenciaResumenDoc }) {
  return (
    <div className="rounded-md border border-warning-200 bg-warning-50 px-3 py-2 text-[12.5px] text-warning-700">
      <div className="font-bold">
        {TIPO[i.tipo] ?? i.tipo} · {ESTADO[i.estado] ?? i.estado}
      </div>
      {i.motivo && <div>Motivo: {i.motivo}</div>}
      {i.propuestaInicio && <div>Propuesta: {formatIsoDateTime(i.propuestaInicio)}</div>}
      {i.motivoRechazo && <div>Coordinación: {i.motivoRechazo}</div>}
      {i.motivoCancelacion && <div>Causa de la cancelación: {i.motivoCancelacion}</div>}
      {i.estado === 'cancelada' && i.canceladaPor && (
        <div>
          Cancelada por {i.canceladaPor}
          {i.canceladaAt ? ` · el ${formatIsoDateTime(i.canceladaAt)}` : ''}
        </div>
      )}
    </div>
  );
}
