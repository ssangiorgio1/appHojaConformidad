import { describe, expect, it } from 'vitest';
import { odooUserIdsDeResponsables, RESPONSABLES_TICKET } from './responsablesTicket.js';

describe('odooUserIdsDeResponsables', () => {
  it('sin nada elegido no filtra', () => {
    expect(odooUserIdsDeResponsables(undefined)).toEqual([]);
    expect(odooUserIdsDeResponsables('')).toEqual([]);
  });

  it('convierte las claves en ids de res.users', () => {
    expect(odooUserIdsDeResponsables('analia')).toEqual([RESPONSABLES_TICKET.analia.odooUserId]);
    expect(odooUserIdsDeResponsables('analia, cinthya,mesa_ayuda')).toEqual([291, 21, 14]);
  });

  it('ignora claves desconocidas y repetidas', () => {
    expect(odooUserIdsDeResponsables('cinthya,cinthya,otra')).toEqual([21]);
    expect(odooUserIdsDeResponsables('otra')).toEqual([]);
  });
});
