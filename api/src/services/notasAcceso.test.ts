import { describe, expect, it } from 'vitest';
import { filtrarSubtareasHijas } from './notasAcceso.js';

describe('filtrarSubtareasHijas', () => {
  it('deja solo las hijas de la tarea, sin repetidos y en el orden pedido', () => {
    expect(filtrarSubtareasHijas([12, 99, 13, 12], [11, 12, 13])).toEqual([12, 13]);
  });

  it('sin hijas o sin pedidas no queda nada', () => {
    expect(filtrarSubtareasHijas([1, 2], [])).toEqual([]);
    expect(filtrarSubtareasHijas([], [1, 2])).toEqual([]);
  });
});
