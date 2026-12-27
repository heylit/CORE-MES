import { useCallback, useEffect, useRef, useState } from 'react';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { bosluEkle, type TopluSatir } from './kurallar.ts';
import { eskileriTemizle, NABIZ_MS, sekmeAl, sekmeAnahtari, sekmeBendeMi, sekmeBirak, tabloOku, tabloSakla } from './saklama.ts';

const ADIM_SINIRI = 100;
// Sayfa yenilenince değişir; aynı sekmede ekrandan çıkıp dönünce aynı kalır.
const SEKME = yeniIstekKimligi();

export type SaklamaHali = 'saklanir' | 'baska-sekme' | 'saklanamiyor';

// Tablonun satırları, geri alması ve tarayıcıda saklanması. `satirlarim` her an son hâli verir: süren kayıt eski kopyaya yazmasın.
export function useYarimTablo(kisiId: number) {
  const [ilk] = useState(() => {
    eskileriTemizle();
    const bende = sekmeAl(kisiId, SEKME);
    return { bende, satirlar: bosluEkle(bende ? tabloOku(kisiId) : []) };
  });
  const [satirlar, satirlarYaz] = useState<readonly TopluSatir[]>(ilk.satirlar);
  const [hal, halYaz] = useState<SaklamaHali>(ilk.bende ? 'saklanir' : 'baska-sekme');
  const [gecmis, gecmisYaz] = useState<{ geri: (readonly TopluSatir[])[]; ileri: (readonly TopluSatir[])[] }>({ geri: [], ileri: [] });
  const son = useRef<readonly TopluSatir[]>(ilk.satirlar);
  const bende = useRef(ilk.bende);
  const acik = useRef(true);

  // Kapı: çizim beklenmeden saklanır; kartın kimliği istekten önce diskte olmalı.
  const koy = useCallback((l: readonly TopluSatir[]) => {
    son.current = l;
    satirlarYaz(l);
    // Ekran kapandıktan sonra gelen cevap, bu arada açılan ekranın sakladığının üstüne yazmaz.
    if (bende.current && acik.current) halYaz(tabloSakla(kisiId, l) ? 'saklanir' : 'saklanamiyor');
  }, [kisiId]);

  useEffect(() => {
    acik.current = true;
    if (bende.current) sekmeAl(kisiId, SEKME);
    const birak = () => { if (bende.current) sekmeBirak(kisiId, SEKME); };
    const kaybet = () => { bende.current = false; halYaz('baska-sekme'); };
    const nabiz = window.setInterval(() => { if (!bende.current) return; if (sekmeBendeMi(kisiId, SEKME)) sekmeAl(kisiId, SEKME); else kaybet(); }, NABIZ_MS);
    const depo = (o: StorageEvent) => { if (o.key === sekmeAnahtari(kisiId) && bende.current && !sekmeBendeMi(kisiId, SEKME)) kaybet(); };
    // Geri tuşuyla bellekten dönen sayfa tabloyu yeniden ister; bu arada başka sekme aldıysa almaz.
    const donus = (o: PageTransitionEvent) => { if (o.persisted && bende.current && !sekmeAl(kisiId, SEKME)) kaybet(); };
    window.addEventListener('pagehide', birak);
    window.addEventListener('pageshow', donus);
    window.addEventListener('storage', depo);
    return () => {
      window.clearInterval(nabiz);
      window.removeEventListener('pagehide', birak);
      window.removeEventListener('pageshow', donus);
      window.removeEventListener('storage', depo);
      birak();
      acik.current = false;
    };
  }, [kisiId]);

  return {
    satirlar, hal,
    satirlarim: useCallback(() => son.current, []),
    // Kişinin bir hareketi: tek geri alma adımı.
    yaz: (l: readonly TopluSatir[]) => { gecmisYaz((g) => ({ geri: [...g.geri.slice(1 - ADIM_SINIRI), satirlar], ileri: [] })); koy(l); },
    // Kayıt sonucu: geri alınmaz ve önceki adımları kapatır (kaydedilen satır geri dönmesin).
    kayitYaz: useCallback((l: readonly TopluSatir[]) => { gecmisYaz({ geri: [], ileri: [] }); koy(l); }, [koy]),
    geri: gecmis.geri.length === 0 ? null : () => { gecmisYaz({ geri: gecmis.geri.slice(0, -1), ileri: [...gecmis.ileri, satirlar] }); koy(gecmis.geri.at(-1)!); },
    ileri: gecmis.ileri.length === 0 ? null : () => { gecmisYaz({ geri: [...gecmis.geri, satirlar], ileri: gecmis.ileri.slice(0, -1) }); koy(gecmis.ileri.at(-1)!); },
    // Öteki sekmenin tablosu burada açılır; o sekme saklamayı bırakır.
    devral: () => { sekmeAl(kisiId, SEKME, true); bende.current = true; gecmisYaz({ geri: [], ileri: [] }); koy(bosluEkle([...tabloOku(kisiId), ...satirlar.filter((s) => Object.keys(s.h).length > 0)])); },
  };
}
