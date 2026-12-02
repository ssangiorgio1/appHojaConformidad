import sharp, { type Sharp } from 'sharp';
import { describe, expect, it } from 'vitest';
import { firmaTieneTrazo } from './firmaPng.js';

const aDataUrl = async (img: Sharp) => `data:image/png;base64,${(await img.png().toBuffer()).toString('base64')}`;
const lienzo = (w: number, h: number, fondo = { r: 0, g: 0, b: 0, alpha: 0 }) => sharp({ create: { width: w, height: h, channels: 4, background: fondo } });

describe('firmaTieneTrazo', () => {
  it('rechaza un lienzo transparente (firma en blanco)', async () => {
    expect(await firmaTieneTrazo(await aDataUrl(lienzo(600, 200)))).toBe(false);
  });

  it('rechaza un PNG de 1 píxel', async () => {
    expect(await firmaTieneTrazo(await aDataUrl(lienzo(1, 1, { r: 34, g: 41, b: 63, alpha: 1 })))).toBe(false);
  });

  it('rechaza un lienzo blanco', async () => {
    expect(await firmaTieneTrazo(await aDataUrl(lienzo(600, 200, { r: 255, g: 255, b: 255, alpha: 1 })))).toBe(false);
  });

  it('acepta una imagen con un trazo oscuro', async () => {
    const trazo = await sharp({ create: { width: 200, height: 6, channels: 4, background: { r: 34, g: 41, b: 63, alpha: 1 } } }).png().toBuffer();
    const img = lienzo(600, 200).composite([{ input: trazo, left: 40, top: 90 }]);
    expect(await firmaTieneTrazo(await aDataUrl(img))).toBe(true);
  });

  it('rechaza algo que no es una imagen', async () => {
    expect(await firmaTieneTrazo('data:image/png;base64,iVBORw0KGgoAAAA')).toBe(false);
  });
});
