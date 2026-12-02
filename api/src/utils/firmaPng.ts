import sharp from 'sharp';

// ¿La firma (PNG en data URL) tiene algún trazo? El celular ya no deja firmar en blanco, pero la API es pública y se la puede llamar
// directo: un PNG de 1 píxel o una imagen vacía no es una firma. Se decodifica y se cuentan los píxeles con tinta (opacos y no blancos).
const MIN_PIXELES_CON_TINTA = 20;
// Tope de píxeles al decodificar (evita imágenes diseñadas para ocupar toda la memoria): una firma del celular ronda 1 millón.
const MAX_PIXELES = 4_000_000;

export async function firmaTieneTrazo(dataUrl: string): Promise<boolean> {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  try {
    const { data, info } = await sharp(Buffer.from(base64, 'base64'), { limitInputPixels: MAX_PIXELES }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 4) return false;
    let conTinta = 0;
    for (let i = 0; i < data.length; i += 4) {
      const opaco = data[i + 3] > 40;
      const blanco = data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245;
      if (opaco && !blanco && ++conTinta >= MIN_PIXELES_CON_TINTA) return true;
    }
    return false;
  } catch {
    // No es una imagen válida (o es demasiado grande): se rechaza.
    return false;
  }
}
