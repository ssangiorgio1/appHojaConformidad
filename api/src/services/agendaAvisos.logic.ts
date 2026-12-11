// Lógica pura (sin Mongo ni Odoo) de los avisos de agenda por Telegram: qué cambió entre dos "fotos" de la agenda de un técnico,
// cómo se juntan varios cambios en un solo mensaje y cómo se redacta. Ver agendaAvisos.service.ts para el que la usa.

const AR_OFFSET_MS = 3 * 3_600_000;

export interface ItemAgenda {
  // id de la tarea en Odoo (una tarea puede aparecer más de una vez si sus unidades quedaron en fechas distintas).
  id: number;
  fecha: string; // YYYY-MM-DD, hora de Argentina
  hora: string; // HH:MM, hora de Argentina
  titulo: string;
  cliente: string;
  unidades: number;
  cancelada: boolean;
}

export type TipoAviso = 'nueva' | 'movida' | 'hora' | 'unidades' | 'retirada' | 'cancelada';

export interface Aviso {
  tipo: TipoAviso;
  id: number;
  // La tarea como está ahora (o como se la vio por última vez, en 'retirada').
  item: ItemAgenda;
  // Dato de "antes": fecha anterior (movida), hora anterior (hora) o cantidad anterior de unidades.
  antes?: string;
  // Solo 'retirada'/'movida' hacia afuera: a qué fecha pasó, si todavía se la ve en el rango consultado.
  haciaFecha?: string;
}

export interface TareaOdooMinima {
  id: number;
  title: string;
  start: string; // "YYYY-MM-DD HH:MM:SS" en UTC, como lo devuelve Odoo
  partnerName: string | null;
  subtaskCount: number;
  stage: string | null;
}

function aArgentina(startUtc: string): Date {
  return new Date(new Date(`${startUtc.replace(' ', 'T')}Z`).getTime() - AR_OFFSET_MS);
}

export function fechaYHoraAr(startUtc: string): { fecha: string; hora: string } | null {
  const d = aArgentina(startUtc);
  if (Number.isNaN(d.getTime())) return null;
  const iso = d.toISOString(); // ya desplazada: sus campos UTC son la hora de Argentina
  return { fecha: iso.slice(0, 10), hora: iso.slice(11, 16) };
}

export function itemsDeTareas(tareas: TareaOdooMinima[]): ItemAgenda[] {
  const items: ItemAgenda[] = [];
  for (const t of tareas) {
    const f = fechaYHoraAr(t.start);
    if (!f) continue;
    items.push({
      id: t.id,
      fecha: f.fecha,
      hora: f.hora,
      titulo: t.title.trim().slice(0, 70),
      cliente: (t.partnerName ?? '').trim().slice(0, 50),
      unidades: Math.max(1, t.subtaskCount || 1),
      cancelada: /cancel/i.test(t.stage ?? ''),
    });
  }
  return items;
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(new Date(`${fecha}T00:00:00Z`).getTime() + dias * 86_400_000).toISOString().slice(0, 10);
}

export function hoyAr(ahora: Date): string {
  return new Date(ahora.getTime() - AR_OFFSET_MS).toISOString().slice(0, 10);
}

export function horaArDe(ahora: Date): number {
  return new Date(ahora.getTime() - AR_OFFSET_MS).getUTCHours();
}

// De 22:00 a 07:00 el mensaje llega igual pero en silencio (Telegram `disable_notification`).
export function esHoraSilenciosa(ahora: Date): boolean {
  const h = horaArDe(ahora);
  return h >= 22 || h < 7;
}

function porId(items: ItemAgenda[]): Map<number, ItemAgenda[]> {
  const m = new Map<number, ItemAgenda[]>();
  for (const it of items) m.set(it.id, [...(m.get(it.id) ?? []), it]);
  return m;
}

// Compara la foto anterior con la actual. `ventana` son las fechas que importan (hoy y mañana): un cambio que no toca la ventana ni de
// antes ni de ahora no se avisa. Las dos fotos cubren un rango más largo para poder distinguir "se movió a otro día" de "desapareció".
export function diferencias(previa: ItemAgenda[], actual: ItemAgenda[], ventana: string[]): Aviso[] {
  const enVentana = (it: ItemAgenda) => ventana.includes(it.fecha);
  const prev = porId(previa);
  const ahora = porId(actual);
  const ids = [...new Set([...prev.keys(), ...ahora.keys()])].sort((a, b) => a - b);
  const avisos: Aviso[] = [];

  for (const id of ids) {
    const pAny = prev.get(id) ?? [];
    const nAny = ahora.get(id) ?? [];
    const pIn = pAny.filter(enVentana);
    const nIn = nAny.filter(enVentana);

    // Cancelada en Odoo: se avisa solo si la tarea estaba en la ventana.
    const cancelada = nAny.find((i) => i.cancelada);
    if (cancelada) {
      if (pIn.length && !pAny.every((i) => i.cancelada)) avisos.push({ tipo: 'cancelada', id, item: cancelada });
      continue;
    }

    if (nIn.length) {
      if (!pAny.length) {
        for (const it of nIn) avisos.push({ tipo: 'nueva', id, item: it });
      } else if (!pIn.length) {
        // Estaba en la agenda pero fuera de hoy/mañana: ahora se acercó.
        avisos.push({ tipo: 'movida', id, item: nIn[0], antes: pAny[0].fecha });
      } else {
        const fechasPrev = pIn.map((i) => i.fecha).sort().join(',');
        const fechasNow = nIn.map((i) => i.fecha).sort().join(',');
        if (fechasPrev !== fechasNow) {
          avisos.push({ tipo: 'movida', id, item: nIn[0], antes: pIn[0].fecha });
        } else {
          const a = pIn[0];
          const b = nIn[0];
          if (a.hora !== b.hora) avisos.push({ tipo: 'hora', id, item: b, antes: a.hora });
          else if (b.unidades > a.unidades) avisos.push({ tipo: 'unidades', id, item: b, antes: String(a.unidades) });
        }
      }
    } else if (pIn.length) {
      // Estaba en hoy/mañana y ya no: se movió más lejos, se canceló, se reasignó o se archivó (Odoo no distingue acá).
      avisos.push({ tipo: 'retirada', id, item: pIn[0], haciaFecha: nAny[0]?.fecha });
    }
  }
  return avisos;
}

// Junta los avisos que ya estaban esperando con los de esta pasada, de a una tarea: se queda lo último que pasó, salvo que una tarea
// nueva que ya se retiró se anula sola (el técnico nunca llegó a enterarse de ninguna de las dos).
export function colapsar(pendientes: Aviso[], nuevos: Aviso[]): Aviso[] {
  const m = new Map<number, Aviso>(pendientes.map((a) => [a.id, a]));
  for (const n of nuevos) {
    const previo = m.get(n.id);
    if (!previo) {
      m.set(n.id, n);
    } else if (previo.tipo === 'nueva' && (n.tipo === 'retirada' || n.tipo === 'cancelada')) {
      m.delete(n.id);
    } else if (previo.tipo === 'nueva') {
      m.set(n.id, { ...previo, item: n.item });
    } else {
      m.set(n.id, { ...n, antes: previo.antes ?? n.antes });
    }
  }
  return [...m.values()].sort((a, b) => a.id - b.id);
}

export function etiquetaDia(fecha: string, hoy: string): string {
  if (fecha === hoy) return 'hoy';
  if (fecha === sumarDias(hoy, 1)) return 'mañana';
  const [, m, d] = fecha.split('-');
  return `${d}/${m}`;
}

function linea(a: Aviso, hoy: string): string {
  const dia = etiquetaDia(a.item.fecha, hoy);
  const quien = a.item.cliente ? `${a.item.cliente} — ${a.item.titulo}` : a.item.titulo;
  switch (a.tipo) {
    case 'nueva':
      return `🆕 ${quien} · ${dia} ${a.item.hora}`;
    case 'movida':
      return `🔄 ${quien}: ahora es ${dia} ${a.item.hora}${a.antes ? ` (antes ${etiquetaDia(a.antes, hoy)})` : ''}`;
    case 'hora':
      return `🕒 ${quien}: cambió la hora a las ${a.item.hora} (${dia})`;
    case 'unidades':
      return `➕ ${quien}: ahora tiene ${a.item.unidades} unidades (antes ${a.antes})`;
    case 'cancelada':
      return `❌ ${quien}: se canceló`;
    case 'retirada':
      return `➖ ${quien}: ya no figura en tu agenda de ${etiquetaDia(a.item.fecha, hoy)}${a.haciaFecha ? ` (pasó al ${etiquetaDia(a.haciaFecha, hoy)})` : ''}`;
  }
}

const MAX_LINEAS = 5;

export function redactarAvisos(avisos: Aviso[], hoy: string, urlPwa: string): string {
  const solas = avisos.length === 1 && avisos[0].tipo === 'nueva';
  const encabezado = solas ? 'Tenés una tarea nueva:' : 'Novedades en tu agenda:';
  const lineas = avisos.slice(0, MAX_LINEAS).map((a) => linea(a, hoy));
  const resto = avisos.length - lineas.length;
  return [encabezado, ...lineas, ...(resto > 0 ? [`… y ${resto} más`] : []), '', `Abrir la agenda: ${urlPwa}`].join('\n');
}

export function redactarResumen(items: ItemAgenda[], fecha: string, hoy: string, urlPwa: string): string {
  const activos = items.filter((i) => !i.cancelada).sort((a, b) => a.hora.localeCompare(b.hora) || a.id - b.id);
  const dia = etiquetaDia(fecha, hoy);
  const cabecera = `${dia === 'hoy' ? 'Hoy' : dia === 'mañana' ? 'Mañana' : dia} tenés ${activos.length} ${activos.length === 1 ? 'tarea' : 'tareas'}:`;
  const lineas = activos.slice(0, 10).map((i) => `• ${i.hora} ${i.cliente ? `${i.cliente} — ` : ''}${i.titulo}`);
  const resto = activos.length - lineas.length;
  return [cabecera, ...lineas, ...(resto > 0 ? [`… y ${resto} más`] : []), '', `Abrir la agenda: ${urlPwa}`].join('\n');
}
