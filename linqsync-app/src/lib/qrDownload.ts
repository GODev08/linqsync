const QR_FILENAME_BASE = 'linqsync-card-qr';

export const QR_PNG_EXPORT_SIZE = 600;

export function getQrSvgElement(container: HTMLElement | null): SVGSVGElement | null {
  return container?.querySelector('svg') ?? null;
}

export function downloadQrSvg(svg: SVGSVGElement, filename = `${QR_FILENAME_BASE}.svg`): void {
  const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(URL.createObjectURL(blob), filename);
}

/** Export a canvas QR directly — reliable for print and email signatures */
export function downloadCanvasPng(
  canvas: HTMLCanvasElement,
  filename = `${QR_FILENAME_BASE}.png`,
): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((pngBlob) => {
      if (!pngBlob) {
        reject(new Error('PNG export failed'));
        return;
      }
      triggerDownload(URL.createObjectURL(pngBlob), filename);
      resolve();
    }, 'image/png');
  });
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
