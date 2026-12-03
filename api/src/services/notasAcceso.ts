// De las subtareas pedidas, deja solo las que son hijas de la tarea consultada (en el orden pedido, sin repetidos).
// Las que no son hijas se ignoran sin error, para no romper la PWA ni devolver notas de tareas ajenas.
export function filtrarSubtareasHijas(pedidas: number[], hijas: number[]): number[] {
  const permitidas = new Set(hijas);
  return [...new Set(pedidas)].filter((id) => permitidas.has(id));
}
