import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

const PAGE_WIDTH = 595.28; // A4 en puntos
const PAGE_HEIGHT = 841.89;
const MARGIN = 42;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_SPACE = 28;

const INK = rgb(0.1, 0.13, 0.19);
const MUTED = rgb(0.42, 0.47, 0.55);
const BRAND = rgb(0.05, 0.36, 0.42);
const HEADER_BG = rgb(0.93, 0.95, 0.98);
const ALT_BG = rgb(0.975, 0.98, 0.99);
const LINE = rgb(0.84, 0.87, 0.91);

/** Las fuentes estándar (WinAnsi) no cubren algunos signos matemáticos. */
function sanitize(text: string): string {
  return text
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/×/g, 'x')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    // eslint-disable-next-line no-control-regex -- se eliminan caracteres de control no imprimibles
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      let chunk = '';
      for (const char of word) {
        if (chunk && font.widthOfTextAtSize(chunk + char, size) > maxWidth) {
          lines.push(chunk);
          chunk = '';
        }
        chunk += char;
      }
      current = chunk;
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

export type PdfTableColumn = { header: string; weight?: number; align?: 'left' | 'right' };

export type PdfBuilder = {
  addTitle(text: string): void;
  addSubtitle(text: string): void;
  addHeading(text: string): void;
  addParagraph(text: string, options?: { muted?: boolean; size?: number }): void;
  addKeyValue(label: string, value: string): void;
  addTable(columns: PdfTableColumn[], rows: string[][]): void;
  addSpacer(height?: number): void;
  toBytes(): Promise<Uint8Array>;
};

export async function createPdfBuilder(footer: string): Promise<PdfBuilder> {
  const doc = await PDFDocument.create();
  doc.setTitle(sanitize(footer));
  doc.setProducer('Buen Precio');
  doc.setCreator('Buen Precio');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };

  const ensure = (height: number) => {
    if (y - height < MARGIN + FOOTER_SPACE) newPage();
  };

  const writeLine = (text: string, options: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; x?: number }) => {
    const useFont = options.font ?? font;
    const size = options.size ?? 10;
    ensure(size + 4);
    page.drawText(text, {
      x: options.x ?? MARGIN,
      y: y - size,
      size,
      font: useFont,
      color: options.color ?? INK,
    });
    y -= size + 4;
  };

  const builder: PdfBuilder = {
    addTitle(text) {
      ensure(26);
      page.drawText(sanitize(text), { x: MARGIN, y: y - 18, size: 18, font: bold, color: INK });
      y -= 28;
    },

    addSubtitle(text) {
      const lines = wrapText(sanitize(text), bold, 12, CONTENT_WIDTH);
      for (const line of lines) {
        ensure(18);
        page.drawText(line, { x: MARGIN, y: y - 12, size: 12, font: bold, color: BRAND });
        y -= 17;
      }
      y -= 4;
    },

    addHeading(text) {
      ensure(24);
      y -= 4;
      page.drawText(sanitize(text), { x: MARGIN, y: y - 11, size: 11.5, font: bold, color: BRAND });
      page.drawLine({
        start: { x: MARGIN, y: y - 16 },
        end: { x: MARGIN + CONTENT_WIDTH, y: y - 16 },
        thickness: 0.7,
        color: LINE,
      });
      y -= 24;
    },

    addParagraph(text, options = {}) {
      const size = options.size ?? 9.5;
      const lines = wrapText(sanitize(text || '-'), font, size, CONTENT_WIDTH);
      for (const line of lines) {
        writeLine(line, { size, color: options.muted ? MUTED : INK });
      }
      y -= 4;
    },

    addKeyValue(label, value) {
      const size = 9.5;
      const labelWidth = 150;
      const valueLines = wrapText(sanitize(value || '-'), font, size, CONTENT_WIDTH - labelWidth);
      ensure(valueLines.length * (size + 4) + 2);
      page.drawText(sanitize(label), { x: MARGIN, y: y - size, size, font: bold, color: MUTED });
      valueLines.forEach((line, index) => {
        page.drawText(line, {
          x: MARGIN + labelWidth,
          y: y - size - index * (size + 3.5),
          size,
          font,
          color: INK,
        });
      });
      y -= valueLines.length * (size + 3.5) + 3;
    },

    addTable(columns, rows) {
      const colCount = columns.length;
      if (colCount === 0) return;
      const weights = columns.map((column) => column.weight ?? 1);
      const totalWeight = weights.reduce((sum, value) => sum + value, 0);
      const widths = weights.map((weight) => (weight / totalWeight) * CONTENT_WIDTH);
      const fontSize = colCount > 7 ? 7.2 : colCount > 5 ? 8 : 8.8;
      const lineHeight = fontSize * 1.28;
      const pad = 3.5;

      const drawRow = (cells: string[], isHeader: boolean, alt: boolean) => {
        const cellFont = isHeader ? bold : font;
        const wrapped = columns.map((_, index) =>
          wrapText(sanitize(cells[index] ?? ''), cellFont, fontSize, Math.max(24, widths[index] - pad * 2)),
        );
        const maxLines = Math.max(1, ...wrapped.map((cellLines) => cellLines.length));
        const rowHeight = maxLines * lineHeight + pad * 2;
        ensure(rowHeight + 1);
        if (isHeader || alt) {
          page.drawRectangle({
            x: MARGIN,
            y: y - rowHeight,
            width: CONTENT_WIDTH,
            height: rowHeight,
            color: isHeader ? HEADER_BG : ALT_BG,
          });
        }
        let offsetX = MARGIN;
        wrapped.forEach((cellLines, col) => {
          const align = columns[col].align ?? 'left';
          cellLines.forEach((line, lineIndex) => {
            const textWidth = cellFont.widthOfTextAtSize(line, fontSize);
            const x = align === 'right' ? offsetX + widths[col] - pad - textWidth : offsetX + pad;
            page.drawText(line, {
              x,
              y: y - pad - fontSize - lineIndex * lineHeight + 1.5,
              size: fontSize,
              font: cellFont,
              color: isHeader ? INK : INK,
            });
          });
          offsetX += widths[col];
        });
        page.drawLine({
          start: { x: MARGIN, y: y - rowHeight },
          end: { x: MARGIN + CONTENT_WIDTH, y: y - rowHeight },
          thickness: 0.4,
          color: LINE,
        });
        y -= rowHeight;
      };

      drawRow(
        columns.map((column) => column.header),
        true,
        false,
      );
      rows.forEach((row, index) => drawRow(row, false, index % 2 === 1));
      y -= 10;
    },

    addSpacer(height = 8) {
      y -= height;
    },

    async toBytes() {
      const pages = doc.getPages();
      const total = pages.length;
      pages.forEach((currentPage, index) => {
        currentPage.drawText(sanitize(`${footer}  ·  Página ${index + 1} de ${total}`), {
          x: MARGIN,
          y: 20,
          size: 7.5,
          font,
          color: MUTED,
        });
      });
      return doc.save();
    },
  };

  return builder;
}
