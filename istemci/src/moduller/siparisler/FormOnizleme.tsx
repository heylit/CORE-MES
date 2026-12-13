import { useEffect, useState } from 'react';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import type { FormKagidi } from '../../ortak/pdf/index.ts';

// Ekranda A4'ün ~150 dpi genişliği; resim kabına sığdırılır, büyütünce netlik kalır.
const GENISLIK = 1240;
const BEKLE_MS = 250;

// 4457: teklif formunun ön izlemesi indirilecek PDF'in sayfalarıdır (referans düzen, aynı çizici). Metin yazılırken her tuşta değil,
// kısa bir duraksamadan sonra yeniden çizilir; çizilirken eski sayfalar görünür kalır. Çağıran kâğıdı içeriği değişince yeniden kurar (useMemo).
export function FormOnizleme({ kagit, etiket }: { kagit: FormKagidi; etiket: string }) {
  const [sayfalar, sayfalarYaz] = useState<string[] | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  useEffect(() => {
    let iptal = false;
    const zaman = setTimeout(() => {
      void (async () => {
        try {
          const [{ formPdf }, { pdfResimleri }] = await Promise.all([import('../../ortak/pdf/index.ts'), import('./form-onizleme.ts')]);
          const resimler = await pdfResimleri(await formPdf(kagit), GENISLIK);
          if (!iptal) { sayfalarYaz(resimler); hataYaz(null); }
        } catch (h) {
          if (!iptal) hataYaz(hataIletisi(h, 'Ön izleme çizilemedi'));
        }
      })();
    }, BEKLE_MS);
    return () => { iptal = true; clearTimeout(zaman); };
  }, [kagit]);
  if (hata !== null && sayfalar === null) return <DurumKutusu durum="hata" mesaj={hata} />;
  if (sayfalar === null) return <DurumKutusu durum="yukleniyor" />;
  return (
    <div className="tc-tf-sayfalar" role="document" aria-label={etiket}>
      {sayfalar.map((s, i) => <img key={i} className="tc-tf-sayfa" src={s} alt={`${etiket}, sayfa ${String(i + 1)} / ${String(sayfalar.length)}`} />)}
    </div>
  );
}
