import { OPS, Util, type PDFPageProxy } from 'pdfjs-dist';
import type { ActaPdfCard } from './parseFederationActa';

interface PdfImage {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: ImageBitmap;
}

function cardColor(image: PdfImage): ActaPdfCard['color'] | undefined {
  let pixels = image.data;
  let channels = image.kind === 2 ? 3 : image.kind === 3 ? 4 : 0;
  if (!pixels && image.bitmap) {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudieron leer los colores de las tarjetas del PDF.');
    context.drawImage(image.bitmap, 0, 0);
    pixels = context.getImageData(0, 0, image.width, image.height).data;
    channels = 4;
  }
  if (!pixels || !channels) return undefined;

  let red = 0;
  let yellow = 0;
  for (let i = 0; i + 2 < pixels.length; i += channels) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    if (r > 170 && g < 100 && b < 100) red++;
    if (r > 170 && g > 140 && b < 100) yellow++;
  }
  if (red > yellow && red >= 4) return 'red';
  if (yellow >= 4) return 'yellow';
  return undefined;
}

export async function extractActaPdfCards(page: PDFPageProxy): Promise<ActaPdfCard[]> {
  const operators = await page.getOperatorList();
  let matrix = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const images: { id: string; x: number; y: number }[] = [];

  operators.fnArray.forEach((op, index) => {
    const args = operators.argsArray[index];
    if (op === OPS.save) stack.push([...matrix]);
    else if (op === OPS.restore) matrix = stack.pop() ?? matrix;
    else if (op === OPS.transform && args) matrix = Util.transform(matrix, args);
    else if (op === OPS.paintImageXObject && args && typeof args[0] === 'string') {
      const width = Math.hypot(matrix[0], matrix[1]);
      const height = Math.hypot(matrix[2], matrix[3]);
      if (width >= 3 && width <= 12 && height >= 4 && height <= 15) {
        images.push({
          id: args[0],
          x: matrix[4] + (matrix[0] + matrix[2]) / 2,
          y: matrix[5] + (matrix[1] + matrix[3]) / 2,
        });
      }
    }
  });

  const cards = await Promise.all(images.map(async ({ id, x, y }) => {
    const image = await new Promise<PdfImage>((resolve) => page.objs.get(id, resolve));
    const color = cardColor(image);
    return color ? { x, y, color } : undefined;
  }));
  return cards.filter((card): card is ActaPdfCard => card !== undefined);
}
