// Eski yapı (legacy): atölyedeki tarayıcılar en yeni sürümde olmayabilir (çizimler modülündeki gerekçe).
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PdfIsci from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline';
import { StudyoHatasi } from './kurallar.ts';
import { calismaOlcegi } from './teknik-resim.ts';

// Teknik resmin PDF sayfası bu cihazda çizilir (pdf.js, ayrı iş parçacığı); dışarıya istek yoktur. Stüdyo bu dosyayı yalnız Teknik
// resim sekmesinde PDF açılınca yükler: pdf.js stüdyonun ilk yüküne girmez.

let isci: Worker | null = null;
function isciHazirla(): void {
  if (isci) return;
  isci = new PdfIsci();
  GlobalWorkerOptions.workerPort = isci;
}

export type PdfBelgesi = PDFDocumentProxy;

export function pdfAc(veri: Uint8Array): Promise<PDFDocumentProxy> {
  isciHazirla();
  return getDocument({ data: veri.slice() }).promise.catch(() => { throw new StudyoHatasi('Teknik resim PDF olarak açılamadı.'); });
}

// Sayfa, uzun kenarı çalışma kenarı kadar olacak biçimde zeminli tuvale çizilir; bölge bu tuvalden kesilir.
export async function pdfSayfasi(belge: PDFDocumentProxy, sayfa: number, zemin: string): Promise<HTMLCanvasElement> {
  const s = await belge.getPage(Math.min(Math.max(1, sayfa), belge.numPages));
  const g1 = s.getViewport({ scale: 1 });
  const g = s.getViewport({ scale: calismaOlcegi(g1.width, g1.height) });
  const t = document.createElement('canvas');
  t.width = Math.ceil(g.width);
  t.height = Math.ceil(g.height);
  const c = t.getContext('2d');
  if (!c) throw new StudyoHatasi('Teknik resim çizilemedi.');
  c.fillStyle = zemin;
  c.fillRect(0, 0, t.width, t.height);
  await s.render({ canvas: t, canvasContext: c, viewport: g }).promise;
  return t;
}
