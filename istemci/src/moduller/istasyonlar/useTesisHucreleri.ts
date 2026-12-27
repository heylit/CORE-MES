import { useMemo } from 'react';
import { hucreKapali, hucreOku, hucreYaz, KAPAT, tesisDuzenSutunlari, type TesisYetkisi } from './tesisHucreleri.ts';
import type { useKapatmaOnayi } from './KapatmaOnayi.tsx';
import type { HucredeYazma, TabloIletisi } from './ModulTablosu.tsx';
import type { TesisSatiri } from './tesisSatirlari.ts';
import type { TesisVerisi, TesisYaz } from './tesisVerisi.ts';
import { useHucreYazma } from './useHucreYazma.ts';

const kodu = (r: TesisSatiri) => (r.tur === 'istasyon' ? r.istasyon.kod : r.tur === 'bos' ? '' : r.makine.kod);

export function useTesisHucreleri({ v, y, satirlar, yetki, makinede, kapatma }: {
  v: TesisVerisi; y: TesisYaz; satirlar: readonly TesisSatiri[]; yetki: TesisYetkisi; makinede: boolean; kapatma: Pick<ReturnType<typeof useKapatmaOnayi>, 'iste'>;
}): { duzenle: HucredeYazma<TesisSatiri>; iletiler: TabloIletisi[] } {
  const kayitlar = useMemo(() => new Map(satirlar.flatMap((r) => [r, ...r.altlar]).map((r) => [r.k, r])), [satirlar]);
  const { yaz, iletiler } = useHucreYazma({
    y, kayitlar, adi: kodu, hucresi: (sutun) => (sutun === KAPAT ? 'durum' : sutun), ayni: (r, sutun, deger) => hucreYaz(r, sutun, deger, v) === null,
    komut: (r, sutun, deger) => {
      const s = hucreYaz(r, sutun, deger, v);
      if (s?.tur !== 'kapat') return s;
      if (r.tur === 'istasyon') kapatma.iste([r.istasyon], () => { yaz({ k: r.k, sutun: KAPAT, deger: '' }); });
      return null;
    },
  });
  return {
    duzenle: {
      sutunlar: useMemo(() => tesisDuzenSutunlari(v, makinede), [v, makinede]),
      oku: hucreOku, etiket: kodu, yaz: (r, sutun, deger, gorulen) => { yaz({ k: r.k, sutun, deger, gorulen }); },
      kapali: (r, sutun) => hucreKapali(r, sutun, v, yetki), hata: (r, sutun) => y.hatalar[`${r.k}:${sutun}`],
    },
    iletiler,
  };
}
