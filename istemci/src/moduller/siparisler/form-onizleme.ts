// Eski yapı (legacy): atölyedeki tarayıcılar en yeni sürümde olmayabilir (belge merkezi okuyucusundaki gerekçe).
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PdfIsci from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline';

// 4457: formun ön izlemesi basılacak PDF'in kendisidir (ekran ile kâğıt ayrışmasın). PDF bu cihazda çizilir (pdf.js, ayrı iş parçacığı);
// dışarıya istek yoktur. Her sayfa beyaz zeminli PNG resim olur.
let isci: Worker | null = null;
function isciHazirla(): void {
  if (isci) return;
  isci = new PdfIsci();
  GlobalWorkerOptions.workerPort = isci;
}

export async function pdfResimleri(veri: Uint8Array, genislik: number): Promise<string[]> {
  isciHazirla();
  const belge = await getDocument({ data: veri.slice() }).promise;
  try {
    const resimler: string[] = [];
    for (let i = 1; i <= belge.numPages; i++) {
      const s = await belge.getPage(i);
      const g = s.getViewport({ scale: genislik / s.getViewport({ scale: 1 }).width });
      const c = document.createElement('canvas');
      c.width = Math.round(g.width);
      c.height = Math.round(g.height);
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Tuval açılamadı.');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, c.width, c.height);
      await s.render({ canvas: c, canvasContext: ctx, viewport: g }).promise;
      resimler.push(c.toDataURL('image/png'));
    }
    return resimler;
  } finally {
    void belge.loadingTask.destroy();
  }
}
