import type { ServiceMode } from './serviceMode.js';
import type { MotivoIntervencion, TipoUnidad } from './types.js';

export interface PhotoSlotDef {
  key: string;
  label: string;
  required: boolean;
  // Permite más de una foto en el mismo slot (todas comparten slotKey).
  multi?: boolean;
}

// Fixed, ordered capture guide for PRE — common to the 3 service modes.
const PRE_PHOTO_SLOTS_BASE: PhotoSlotDef[] = [
  { key: 'matricula', label: 'Matrícula', required: true },
  { key: 'lateral_izq', label: 'Lateral externo izquierdo (conductor)', required: false },
  { key: 'lateral_der', label: 'Lateral externo derecho', required: false },
  { key: 'frente', label: 'Frente de la unidad', required: true },
  { key: 'interior', label: 'Interior de la unidad', required: true },
  { key: 'torpedo', label: 'Torpedo (tablero encendido, luces de check y estado general)', required: true },
  { key: 'odometro', label: 'Odómetro / horómetro', required: true },
];

const PRE_EXTRA_SLOT: PhotoSlotDef = { key: 'extra', label: 'Extra', required: false };

// The equipment already physically exists at PRE time for reparación (unlike
// instalación, where there's nothing to photograph yet) — document it before
// touching it. 'retiro' and 'cambio_equipo' have NO slot here on purpose: at
// PRE time the equipment being removed is still installed (sometimes hard to
// access), so its photo is only asked for later, in POST — 'equipo_a_retirar'
// (see POST_PHOTO_SLOTS_RETIRO / POST_PHOTO_SLOTS_CAMBIO_EQUIPO below) — once
// it's actually been taken out and can be photographed properly.
const PRE_MODE_SLOT: Partial<Record<ServiceMode, PhotoSlotDef>> = {
  reparacion: { key: 'estado_equipo_prereparacion', label: 'Estado del equipo/unidad antes de intervenir', required: true },
};

// Otro equipo (surtidor, generador, etc.): no hay patente, laterales ni tablero. Se pide el lugar donde va el equipo
// (instalación) o el equipo a intervenir; en una intervención además queda el slot de "estado antes de intervenir"
// de PRE_MODE_SLOT. A confirmar con operaciones qué más hace falta fotografiar en estos casos.
function preSlotsOtroEquipo(mode: ServiceMode): PhotoSlotDef[] {
  const label =
    mode === 'instalacion' ? 'Lugar donde se va a instalar el equipo' : mode === 'reparacion' ? 'Equipo a intervenir (vista general)' : 'Equipo y lugar (vista general)';
  return [{ key: 'lugar_instalacion', label, required: true, multi: true }];
}

export function prePhotoSlotsFor(mode: ServiceMode, tipoUnidad?: TipoUnidad | null): PhotoSlotDef[] {
  const base = tipoUnidad === 'otro_equipo' ? preSlotsOtroEquipo(mode) : PRE_PHOTO_SLOTS_BASE;
  const modeSlot = PRE_MODE_SLOT[mode];
  return modeSlot ? [...base, modeSlot, PRE_EXTRA_SLOT] : [...base, PRE_EXTRA_SLOT];
}

// Fixed, ordered capture guide for POST when an equipment is installed/
// repaired ('instalacion' and 'reparacion' modes — reparación doesn't
// replace the unit, but still needs to prove it ended up properly placed and
// working again). The fixed "Accesorios" slot and the 3 optional "Sensores"
// slots were replaced by an unlimited gallery (see
// SENSORES_ACCESORIOS_GROUP_KEY) — sometimes there's 1 sensor/accesorio,
// sometimes 5, a fixed slot per unit didn't scale.
const POST_PHOTO_SLOTS_INSTALACION: PhotoSlotDef[] = [
  { key: 'equipo_serie', label: 'Equipo a colocar (N° de serie)', required: true, multi: true },
  { key: 'precintos', label: 'N° de precintos a usar', required: false, multi: true },
  { key: 'ubicacion_equipo', label: 'Ubicación y colocación del equipo (o sensor/módulo)', required: true, multi: true },
  { key: 'ramales', label: 'Ramales', required: false, multi: true },
  { key: 'torpedo', label: 'Torpedo (tablero encendido, luces de check y estado general)', required: true },
  { key: 'odometro', label: 'Odómetro / horómetro', required: true },
  // Optional for now — not every service has a panic button. Once the
  // product catalog exists this should depend on whether the install order
  // includes one (see post/[id]/page.tsx in the PWA: meanwhile, if the
  // technician checked "Botón de pánico" under Módulos but didn't upload
  // this photo, a non-blocking confirm warns them, not this flag).
  { key: 'boton_panico', label: 'Botón de pánico (que se note la ubicación)', required: false },
];

// Capture guide for POST in 'retiro' mode — nothing gets installed, so
// instead of placement photos it asks to verify the equipment actually left
// and nothing was left loose/exposed. 'equipo_a_retirar' is asked here (not
// in PRE, see PRE_MODE_SLOT above) — only once the equipment is actually
// removed can it be photographed properly (legible serial number), unlike at
// PRE time when it's still installed. "Lugar donde estaba" and "cableado
// retirado" are optional (not every retiro leaves something worth
// photographing there) — placed last, after the required ones, same
// criterion as the PRE's "Extra" slot.
const POST_PHOTO_SLOTS_RETIRO: PhotoSlotDef[] = [
  { key: 'equipo_a_retirar', label: 'Equipo/elemento retirado', required: true, multi: true },
  { key: 'torpedo', label: 'Torpedo (tablero encendido, luces de check y estado general)', required: true },
  { key: 'odometro', label: 'Odómetro / horómetro', required: true },
  { key: 'lugar_vacio', label: 'Lugar donde estaba el equipo', required: true, multi: true },
  { key: 'cableado_retirado', label: 'Cableado retirado / puntas aisladas', required: false, multi: true },
];

// POST de un cambio_equipo (esquema nuevo, hoja única): en el mismo paso hay
// que probar tanto que el equipo viejo salió como que el nuevo quedó bien
// instalado — es la unión de los dos sets de arriba, sin repetir torpedo ni
// odómetro (ya sirven para las dos cosas, no tiene sentido pedir la foto 2
// veces). A diferencia de una versión anterior de este flujo, la foto del N°
// de serie del equipo retirado ('equipo_a_retirar') ya no se pide en el PRE
// (ver PRE_MODE_SLOT) — se pide acá, recién cuando se desmonta y se lo puede
// fotografiar bien, mismo criterio que POST_PHOTO_SLOTS_RETIRO. "Lugar donde
// estaba" y "cableado retirado" son opcionales acá también, mismo criterio —
// van al final.
const POST_PHOTO_SLOTS_CAMBIO_EQUIPO: PhotoSlotDef[] = [
  { key: 'equipo_a_retirar', label: 'Equipo a retirar (N° de serie)', required: true, multi: true },
  { key: 'equipo_serie', label: 'Equipo a colocar (N° de serie)', required: true, multi: true },
  { key: 'precintos', label: 'N° de precintos a usar', required: false, multi: true },
  { key: 'ubicacion_equipo', label: 'Ubicación y colocación del equipo (o sensor/módulo)', required: true, multi: true },
  { key: 'ramales', label: 'Ramales', required: false, multi: true },
  { key: 'torpedo', label: 'Torpedo (tablero encendido, luces de check y estado general)', required: true },
  { key: 'odometro', label: 'Odómetro / horómetro', required: true },
  // Optional for now — see comment in POST_PHOTO_SLOTS_INSTALACION.
  { key: 'boton_panico', label: 'Botón de pánico (que se note la ubicación)', required: false },
  // Cambio de unidad completo: el equipo nuevo va en OTRA unidad. Opcionales, para que quede constancia de en qué unidad se instaló.
  { key: 'unidad_destino_matricula', label: 'Unidad nueva (donde quedó el equipo): matrícula', required: false, multi: true },
  { key: 'unidad_destino', label: 'Unidad nueva (donde quedó el equipo): fotos de la unidad', required: false, multi: true },
  { key: 'lugar_vacio', label: 'Lugar donde estaba el equipo', required: false, multi: true },
  { key: 'cableado_retirado', label: 'Cableado retirado / puntas aisladas', required: false, multi: true },
];

// POST de una intervención (modo 'reparacion') que NO terminó en cambio de equipo (reinicio manual, batería, mala tensión,
// etc.): no hay equipo nuevo que documentar con serie/precintos/ubicación como en una instalación desde cero, alcanza con
// confirmar que la unidad quedó funcionando. Lo que se hizo queda en la galería libre del paso "Intervención realizada".
const POST_PHOTO_SLOTS_REPARACION: PhotoSlotDef[] = [
  { key: 'torpedo', label: 'Torpedo (tablero encendido, luces de check y estado general)', required: true },
  { key: 'odometro', label: 'Odómetro / horómetro', required: true },
];

// Acción "Otro" de una intervención: la foto del equipo que se interviene queda como constancia para auditar que el técnico revisó que el
// equipo coincida con la patente de la unidad (nada más lo controla).
const POST_PHOTO_SLOTS_REPARACION_OTRO: PhotoSlotDef[] = [
  { key: 'equipo_intervenido', label: 'Equipo que se interviene (que se vea el N° de equipo)', required: true, multi: true },
  ...POST_PHOTO_SLOTS_REPARACION,
];

// Acción "Instalación de soporte para pantalla" (modo 'reparacion'): no hay equipo todavía, solo se monta el soporte. Antes de hacerlo se
// fotografía dónde va (todo el torpedo) y una vista general del torpedo (paso "Datos del equipamiento"); al cerrar, cómo quedó el soporte
// instalado y una foto extra (paso "Fotos").
const POST_PHOTO_SLOTS_SOPORTE_PANTALLA: PhotoSlotDef[] = [
  { key: 'soporte_lugar', label: 'Lugar donde se va a instalar el soporte (todo el torpedo)', required: true, multi: true },
  { key: 'soporte_torpedo', label: 'Vista general del torpedo', required: true },
  { key: 'soporte_instalado', label: 'Cómo quedó instalado el soporte', required: true, multi: true },
  { key: 'soporte_extra', label: 'Foto extra del soporte instalado', required: false },
];

function postSlotsBase(mode: ServiceMode, motivoIntervencion?: MotivoIntervencion | null): PhotoSlotDef[] {
  if (mode === 'retiro') return POST_PHOTO_SLOTS_RETIRO;
  if (mode === 'cambio_equipo') return POST_PHOTO_SLOTS_CAMBIO_EQUIPO;
  if (mode === 'reparacion') {
    // Una intervención que terminó en cambio de equipo documenta lo mismo que un cambio de equipo (retiro + instalación).
    if (motivoIntervencion === 'cambio_equipo') return POST_PHOTO_SLOTS_CAMBIO_EQUIPO;
    if (motivoIntervencion === 'instalacion_soporte_pantalla') return POST_PHOTO_SLOTS_SOPORTE_PANTALLA;
    return motivoIntervencion === 'otro' ? POST_PHOTO_SLOTS_REPARACION_OTRO : POST_PHOTO_SLOTS_REPARACION;
  }
  return POST_PHOTO_SLOTS_INSTALACION;
}

// Un equipo que no es un vehículo no tiene tablero ni odómetro: se sacan torpedo y odómetro/horómetro.
export function postPhotoSlotsFor(mode: ServiceMode, motivoIntervencion?: MotivoIntervencion | null, tipoUnidad?: TipoUnidad | null): PhotoSlotDef[] {
  const slots = postSlotsBase(mode, motivoIntervencion);
  return tipoUnidad === 'otro_equipo' ? slots.filter((s) => s.key !== 'torpedo' && s.key !== 'odometro') : slots;
}

// Each checkable item under "Módulos y sensores" (antena/sensor/módulo/
// elemento adicional) has its own free gallery in "Ubicación y sujeción" (see
// GalleryPhotoCapture in the PWA), using the Equipo field's own key as
// slotKey directly — already unique across the whole schema, so the photo's
// caption in the PDF is the name of what was checked (see
// EQUIP_ITEM_PHOTO_LABEL in equipo.ts) instead of a generic category. Not a
// PhotoSlotDef because it isn't 1 photo = 1 slot, it's N photos per key.

// Free gallery for the 'reparacion' mode's "Intervención realizada" step —
// same mechanism as above, with its own label in the PDF (see GALLERY_LABELS
// in printHtml.ts) so these photos aren't confused with the others.
export const INTERVENCION_GROUP_KEY = 'intervencion';

// Free gallery for extra/misc photos in POST (any service mode) that don't
// fit a fixed slot above — same mechanism as INTERVENCION_GROUP_KEY, own
// label in the PDF ("Otras fotos", see GALLERY_LABELS in printHtml.ts).
export const EXTRA_POST_PHOTOS_KEY = 'extra_post';

// Video opcional del servicio (todos los modos): un clip corto que el técnico puede grabar al cerrar, por ejemplo para
// dejar constancia de cómo quedó funcionando. Viaja como una Foto más (mimeType 'video/webm'); el PDF solo marca que hay
// un video adjunto y se ve en el panel.
export const VIDEO_SERVICIO_KEY = 'video_servicio';

// Galería libre y opcional en los pasos de desinstalación donde se tilda lo
// retirado (sensores/módulos): fotos adicionales a las de cada ítem.
export const EXTRA_RETIRO_PHOTOS_KEY = 'extra_retiro';

// Galerías libres y opcionales, una por paso, debajo de las fotos fijas de cada uno: algo que no encaja en ningún slot pero
// vale la pena documentar. Clave propia por paso para que en el PDF y el panel se vea de dónde viene cada foto.
export const EXTRA_PRE_PHOTOS_KEY = 'extra_pre';
export const EXTRA_EQUIPO_PHOTOS_KEY = 'extra_equipo';
export const EXTRA_UBICACION_PHOTOS_KEY = 'extra_ubicacion';
export const EXTRA_EQUIPO_RETIRAR_PHOTOS_KEY = 'extra_equipo_retirar';
export const EXTRA_RETIRO_VIEJO_PHOTOS_KEY = 'extra_retiro_viejo';
export const EXTRA_RETIRO_FINAL_PHOTOS_KEY = 'extra_retiro_final';
