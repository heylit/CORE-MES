import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Dugme, DurumKutusu } from '../../../ortak/arayuz/index.ts';
import type { KatmanOgesi, KaynakBalonu } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { isaretleriCiz, ortuleriCiz } from '../../../ortak/cizim/isaret/katman.ts';
import { balonlariCiz, balonYerleri } from './balon.ts';
import { pdfAc, sayfaCiz } from './pdf.ts';

const YAKINLIKLAR = [0.5, 0.75, 1, 1.5, 2, 3] as const;

// 4184: `katmanOgeleri` görünen katmanların öğeleridir; kökün üstünde iki saydam tuvalde çizilir (alt: örtü, üst: işaret). Kök dosya değişmez.
// 4184-3: `balonlar` görünen kalite katmanlarının balonlarıdır; sayfa ölçüsüyle PDF noktasına çevrilip işaret tuvaline çizilir.
export function PdfGoruntu({ veri, katmanOgeleri = [], balonlar = [] }: { veri: Uint8Array; katmanOgeleri?: readonly KatmanOgesi[]; balonlar?: readonly KaynakBalonu[] }) {
  const kap = useRef<HTMLDivElement>(null);
  const tuval = useRef<HTMLCanvasElement>(null);
  const ortuTuvali = useRef<HTMLCanvasElement>(null);
  const isaretTuvali = useRef<HTMLCanvasElement>(null);
  const [cizildi, cizildiYaz] = useState(0);
  const [belge, belgeYaz] = useState<PDFDocumentProxy | null>(null);
  const [sayfa, sayfaYaz] = useState(1);
  const [yakinlik, yakinlikYaz] = useState(2);
  const [hata, hataYaz] = useState<string | null>(null);

  useEffect(() => {
    let iptal = false;
    let acilan: PDFDocumentProxy | null = null;
    belgeYaz(null);
    hataYaz(null);
    sayfaYaz(1);
    pdfAc(veri).then(
      (b) => { acilan = b; if (iptal) void b.loadingTask.destroy(); else belgeYaz(b); },
      () => { if (!iptal) hataYaz('PDF okunamadı.'); },
    );
    return () => { iptal = true; if (acilan) void acilan.loadingTask.destroy(); };
  }, [veri]);

  useEffect(() => {
    const t = tuval.current;
    const k = kap.current;
    if (!belge || !t || !k) return;
    sayfaCiz(belge, sayfa, t, Math.max(240, k.clientWidth), YAKINLIKLAR[yakinlik] ?? 1).then(
      (tamam) => { if (tamam) cizildiYaz((n) => n + 1); },
      () => { hataYaz('Sayfa çizilemedi.'); },
    );
  }, [belge, sayfa, yakinlik]);

  useEffect(() => {
    const t = tuval.current;
    const o = ortuTuvali.current?.getContext('2d');
    const i = isaretTuvali.current?.getContext('2d');
    if (!belge || !t || !o || !i || cizildi === 0) return;
    let iptal = false;
    void belge.getPage(sayfa).then((s) => {
      if (iptal) return;
      for (const c of [o, i]) { c.canvas.width = t.width; c.canvas.height = t.height; c.canvas.style.setProperty('--tuval-en', t.style.getPropertyValue('--tuval-en')); }
      // Öğe koordinatı sayfanın 1 ölçekli görünüm noktasıdır; tuvalin piksel ölçeği sayfa genişliğine bölünerek bulunur.
      const bir = s.getViewport({ scale: 1 });
      const olcek = t.width / bir.width;
      const buSayfa = katmanOgeleri.filter((x) => x.sayfa === sayfa).map((x) => x.oge);
      ortuleriCiz(o, olcek, buSayfa.flatMap((x) => (x.tur === 'ortu' ? [x] : [])));
      isaretleriCiz(i, olcek, buSayfa.flatMap((x) => (x.tur === 'ortu' ? [] : [x])), null);
      // Balonun ekrandaki alt ölçüsü CSS pikseliyledir: tuvalin ekran genişliği (--tuval-en, pdf.ts sayfaCiz) sayfa genişliğine bölünür.
      const ekranEni = Number.parseFloat(t.style.getPropertyValue('--tuval-en'));
      const ekranOlcegi = Number.isFinite(ekranEni) && ekranEni > 0 ? ekranEni / bir.width : olcek;
      balonlariCiz(i, olcek, balonYerleri(balonlar, sayfa, bir.width, bir.height, ekranOlcegi));
    });
    return () => { iptal = true; };
  }, [belge, sayfa, cizildi, katmanOgeleri, balonlar]);

  const sayfaSayisi = belge?.numPages ?? 0;
  return (
    <div className="tc-cz-pdf">
      {belge && (
        <div className="tc-cz-arac">
          <Dugme simge="chev-left" aria-label="Önceki sayfa" disabled={sayfa <= 1} onClick={() => { sayfaYaz((s) => s - 1); }} />
          <span className="mono">{sayfa} / {sayfaSayisi}</span>
          <Dugme simge="chev-right" aria-label="Sonraki sayfa" disabled={sayfa >= sayfaSayisi} onClick={() => { sayfaYaz((s) => s + 1); }} />
          <Dugme simge="zout" aria-label="Uzaklaştır" disabled={yakinlik === 0} onClick={() => { yakinlikYaz((y) => y - 1); }} />
          <span className="mono">%{Math.round((YAKINLIKLAR[yakinlik] ?? 1) * 100)}</span>
          <Dugme simge="zin" aria-label="Yakınlaştır" disabled={yakinlik === YAKINLIKLAR.length - 1} onClick={() => { yakinlikYaz((y) => y + 1); }} />
        </div>
      )}
      <div ref={kap} className="tc-cz-pdf-kap">
        <div className="tc-cz-pdf-yigin">
          <canvas ref={tuval} className="tc-cz-pdf-tuval" aria-label={`PDF sayfa ${sayfa}`} />
          <canvas ref={ortuTuvali} className="tc-cz-pdf-tuval tc-cz-pdf-katman" aria-hidden="true" />
          <canvas ref={isaretTuvali} className="tc-cz-pdf-tuval tc-cz-pdf-katman" aria-hidden="true" />
        </div>
      </div>
      {!belge && !hata && <DurumKutusu durum="yukleniyor" mesaj="PDF açılıyor" />}
      {hata && <DurumKutusu durum="hata" mesaj={hata} />}
    </div>
  );
}
