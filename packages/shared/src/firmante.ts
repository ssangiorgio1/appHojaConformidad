// Validación de quien firma por el cliente (PRE, POST y link de firma): el DNI tiene que tener 8 dígitos y el nombre tiene que ser nombre
// y apellido. Los técnicos ponían "0000", "555" o solo "Pedro", y la firma no identificaba a nadie. Copia idéntica en la PWA, el panel y la API
// (packages/shared/src/firmante.ts y src/shared/firmante.ts de la PWA): mantener igual.

export const DNI_DIGITOS = 8;

// 8 dígitos exactos, y no todos iguales (00000000, 11111111…): eso es un dato inventado, no un DNI.
export function dniValido(dni: string | null | undefined): boolean {
  const d = (dni ?? '').trim();
  return /^\d{8}$/.test(d) && !/^(\d)\1{7}$/.test(d);
}

export function errorDni(dni: string | null | undefined): string | null {
  const d = (dni ?? '').trim();
  if (!/^\d+$/.test(d)) return 'El DNI debe contener solo números, sin puntos ni comas.';
  // Un DNI de 7 números (personas mayores) se completa con un 0 adelante: así siempre tiene 8.
  if (d.length === DNI_DIGITOS - 1) return `El DNI debe tener ${DNI_DIGITOS} dígitos: si tiene 7 números, agregá un 0 al principio.`;
  if (d.length !== DNI_DIGITOS) return `El DNI debe tener ${DNI_DIGITOS} dígitos (tiene ${d.length}).`;
  if (!dniValido(d)) return 'Ese DNI no es válido: revisá los números.';
  return null;
}

const cuentaLetras = (s: string): number => (s.match(/\p{L}/gu) ?? []).length;

// Nombre y apellido: al menos dos palabras de 2 letras o más, sin números ni símbolos raros. Se aceptan acentos, ñ, apóstrofes, guiones y
// puntos de abreviatura (Ana M. Pérez, De la Cruz, D'Angelo).
export function nombreYApellidoValido(nombre: string | null | undefined): boolean {
  const n = (nombre ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!n || /\d/.test(n) || !/^[\p{L}\s.'’-]+$/u.test(n)) return false;
  const palabras = n.split(' ');
  if (palabras.some((p) => cuentaLetras(p) === 0)) return false;
  return palabras.filter((p) => cuentaLetras(p) >= 2).length >= 2;
}

export function errorNombreYApellido(nombre: string | null | undefined): string | null {
  const n = (nombre ?? '').trim();
  if (!n) return 'Completá el nombre y apellido de la persona que firma.';
  if (/\d/.test(n)) return 'El nombre no puede tener números.';
  if (!nombreYApellidoValido(n)) return 'Escribí nombre y apellido completos (por ejemplo: Juan Pérez), no solo el nombre o un apodo.';
  return null;
}
