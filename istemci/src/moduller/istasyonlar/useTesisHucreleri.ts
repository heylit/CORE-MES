import { useMemo } from 'react';
import { hucreKapali, hucreOku, hucreYaz, KAPAT, tesisDuzenSutunlari, type TesisYetkisi } from './tesisHucreleri.ts';
import type { useKapatmaOnayi } from './KapatmaOnayi.tsx';
import type { HucredeYazma, TabloIletisi } from './ModulTablosu.tsx';
import type { TesisSatiri } from './tesisSatirlari.ts';
import { ESKI_SURUM_UYARISI, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';
import { useYazmaKuyrugu } from './yazmaKuyrugu.ts';

const kodu = (r: TesisSatiri) => (r.tur === 'istasyon' ? r.istasyon.kod : r.tur === 'bos' ? '' : r.makine.kod);

// Hücreden yazma: bir hücre, bir komut; okunan sürümle. Ret iletisi hücresinde, düzenleme kapandıysa tablonun üstünde kodla yazar.
export function useTesisHucreleri({ v, y, satirlar, yetki, makinede, kapatma }: {
  v: TesisVerisi; y: TesisYaz; satirlar: readonly TesisSatiri[]; yetki: TesisYetkisi; makinede: boolean; kapatma: Pick<ReturnType<typeof useKapatmaOnayi>, 'iste'>;
}): { duzenle: HucredeYazma<TesisSatiri>; iletiler: TabloIletisi[] } {
  const tum = useMemo(() => new Map(satirlar.flatMap((r) => [r, ...r.altlar]).map((r) => [r.k, r])), [satirlar]);
  const yaz = useYazmaKuyrugu<{ k: string; sutun: string; deger: string }>(({ k, sutun, deger }, bekledi) => {
    const r = tum.get(k);
    if (r === undefined) return null;
    const yer = `${k}:${sutun === KAPAT ? 'durum' : sutun}`;
    // Sırada beklerken satır başkasının değişikliğiyle yenilendi: kişi yenisini görmeden üstüne yazılmaz.
    if (bekledi && Object.entries(y.hatalar).some(([a, ileti]) => a.startsWith(`${k}:`) && ileti === ESKI_SURUM_UYARISI)) {
      y.satirHatasi(yer, ESKI_SURUM_UYARISI);
      return null;
    }
    if (!bekledi) y.kaydinHatalariniSil(k);
    const s = hucreYaz(r, sutun, deger, v);
    if (s === null) return null;
    if (s.tur === 'hata') { y.satirHatasi(yer, s.ileti); return null; }
    if (s.tur === 'kapat') {
      if (r.tur === 'istasyon') kapatma.iste([r.istasyon], () => { yaz({ k, sutun: KAPAT, deger: '' }); });
      return null;
    }
    return y.gonderBekle({ yol: s.yol, govde: s.govde, satir: yer });
  });
  return {
    duzenle: {
      sutunlar: useMemo(() => tesisDuzenSutunlari(v, makinede), [v, makinede]),
      oku: hucreOku, etiket: kodu, yaz: (r, sutun, deger) => { yaz({ k: r.k, sutun, deger }); },
      kapali: (r, sutun) => hucreKapali(r, sutun, v, yetki), hata: (r, sutun) => y.hatalar[`${r.k}:${sutun}`],
    },
    iletiler: Object.entries(y.hatalar).flatMap(([yer, ileti]) => {
      const k = yer.slice(0, yer.lastIndexOf(':'));
      const r = tum.get(k);
      return r === undefined ? [] : [{ anahtar: yer, metin: `${kodu(r)}: ${ileti}`, kapat: () => { y.satirHatasi(yer, null); } }];
    }),
  };
}
