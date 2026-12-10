// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { komutlardanAltYollar } from './glif.ts';

GlobalWorkerOptions.workerSrc = new URL('../../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).href;

function pdf(akis: string): Uint8Array {
  const a = new TextEncoder().encode(akis);
  const nes = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Resources<</XObject<</X1 5 0 R>>>>/Contents 4 0 R>>',
    `<</Length ${String(a.length)}>>stream\n${akis}\nendstream`,
    `<</Type/XObject/Subtype/Form/BBox[0 0 50 50]/Matrix[1 0 0 1 100 0]/Length 13>>stream\n0 0 m 3 4 l S\nendstream`];
  let s = '%PDF-1.4\n'; const yer: number[] = [];
  nes.forEach((n, i) => { yer.push(s.length); s += `${String(i + 1)} 0 obj${n}endobj\n`; });
  const x = `xref\n0 ${String(nes.length + 1)}\n0000000000 65535 f \n${yer.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  s += `${x}trailer<</Size ${String(nes.length + 1)}/Root 1 0 R>>\nstartxref\n${String(s.length)}\n%%EOF\n`;
  return new TextEncoder().encode(s);
}

describe('gerçek pdf.js komut listesi (sürüm değişince biçim burada kırılır)', () => {
  it('save/cm/restore, eğri ucu, dikdörtgen, form matrisi sayfa pikseline taşınır; uzun çizgi alınmaz', async () => {
    const yukle = getDocument({ data: pdf('q 1 0 0 1 10 20 cm 0 0 m 2 0 l S Q 1 1 m 2 2 3 3 4 4 c S 30 30 2 3 re f /X1 Do 0 0 m 190 0 l S') });
    const d = await yukle.promise, sayfa = await d.getPage(1), vp = sayfa.getViewport({ scale: 2 });
    const ol = await sayfa.getOperatorList();
    const l = komutlardanAltYollar(ol.fnArray, ol.argsArray as unknown[], OPS, vp.transform, 100);
    expect(l.map((y) => [...y.p])).toEqual([[20, 160, 24, 160], [2, 198, 8, 192], [60, 140, 64, 140, 64, 134, 60, 134], [200, 200, 206, 192]]);
    await yukle.destroy();
  });
});
