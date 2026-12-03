// Reglas puras de qué estado de una incidencia de subtarea permite cada acción de coordinación.
// Se usan tanto para el filtro atómico del findOneAndUpdate como para los mensajes de error.

export type EstadoIncidencia = 'pendiente_reprogramar' | 'propuesta_pendiente' | 'rechazada' | 'reprogramada' | 'cancelada';

// Cancelar: la visita fallida / reprogramación todavía no se resolvió (o se rechazó la propuesta y sigue sin fecha).
export const estadosDesdeLosQuePuedeCancelarse: readonly EstadoIncidencia[] = ['pendiente_reprogramar', 'propuesta_pendiente', 'rechazada'];

// Rechazar: solo hay algo que rechazar si el técnico/cliente dejó una propuesta pendiente.
export const estadosDesdeLosQuePuedeRechazarse: readonly EstadoIncidencia[] = ['propuesta_pendiente'];

export function puedeCancelarse(estado: string): boolean {
  return (estadosDesdeLosQuePuedeCancelarse as readonly string[]).includes(estado);
}

export function puedeRechazarse(estado: string): boolean {
  return (estadosDesdeLosQuePuedeRechazarse as readonly string[]).includes(estado);
}

// Reprogramar / aceptar una propuesta NO puede partir de 'cancelada': la cancelación es una decisión final de coordinación
// (guarda la causa y cierra el caso), y reprogramar después pisaría resueltaPor/resueltaAt y movería la tarea en Odoo.
// Partir de 'reprogramada' sí se permite a propósito (comportamiento previo: sirve para volver a mover una fecha).
export function puedeReprogramarse(estado: string): boolean {
  return estado !== 'cancelada';
}

export function mensajeNoSePuedeCancelar(estado: string): string {
  if (estado === 'cancelada') return 'La incidencia ya está cancelada.';
  if (estado === 'reprogramada') return 'La incidencia ya se reprogramó.';
  return 'La incidencia cambió de estado y ya no se puede cancelar. Actualizá la lista.';
}

export function mensajeNoSePuedeRechazar(): string {
  return 'La incidencia no tiene una propuesta pendiente.';
}

export const MENSAJE_CANCELADA_NO_SE_REPROGRAMA = 'La incidencia está cancelada: no se puede reprogramar ni aceptar una propuesta.';
