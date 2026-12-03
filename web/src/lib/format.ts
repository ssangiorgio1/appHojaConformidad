const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// fecha/hora are the técnico's local wall-clock strings (YYYY-MM-DD / HH:mm,
// no timezone) — reformatted in place, never parsed through Date, since that
// would re-interpret them in the browser's timezone and shift them again.
export function formatFechaHora(fecha?: string, hora?: string): string {
  if (!fecha) return '—';
  const [y, m, d] = fecha.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return hora ? `${fecha} ${hora}` : fecha;
  const datePart = `${d} ${MONTHS_ES[m - 1]} ${y}`;
  return hora ? `${datePart}, ${hora}` : datePart;
}

// For real UTC instants (firmedAt, createdAt...) — always rendered in
// Argentina's timezone regardless of the viewer's own, since this is an
// internal tool for a team that's always there.
export function formatIsoDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  return formatFechaHora(`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`);
}

// Nombre (o email) de un usuario que el API manda populado ({ nombre, email }) o, en datos viejos, como string (un id).
// Un string se considera un id, no un nombre: devuelve null para no mostrar un ObjectId.
export function nombreDeUsuarioPopulado(x: { nombre?: string; email?: string } | string | null | undefined): string | null {
  if (!x || typeof x === 'string') return null;
  return x.nombre?.trim() || x.email?.trim() || null;
}

// Fecha del intento de visita con la hora en que se reportó (createdAt), solo si el reporte fue ese mismo día
// (en Argentina): un reporte offline sincronizado otro día no daría una hora válida de ese intento.
export function formatFechaConHoraReporte(fecha: string, createdAtIso?: string): string {
  if (!createdAtIso) return formatFechaHora(fecha);
  const completo = formatIsoDateTime(createdAtIso);
  const hora = completo.split(', ')[1];
  const [y, m, d] = fecha.split('-').map(Number);
  const mismoDia = !!y && completo.startsWith(`${d} ${MONTHS_ES[m - 1]} ${y}`);
  return mismoDia && hora ? formatFechaHora(fecha, hora) : formatFechaHora(fecha);
}

// Duración de traslado/trabajo del reporte de técnicos — null significa que
// todavía no se cruzó la transición siguiente (ej. sigue en camino), no un dato faltante.
export function formatMinutos(min?: number | null): string {
  if (min === null || min === undefined) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m} min` : `${h} h ${m} min`;
}
