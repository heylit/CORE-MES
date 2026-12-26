import { useRef } from 'react';
import { hataIletisi } from '../veri/api.ts';
import { butunSayfalar, CSV_AZAMI_SATIR, type ListeSayfasi } from '../veri/butun-sayfalar.ts';
import { csvIndir } from '../veri/csv.ts';
import { useBildirim } from './Bildirim.tsx';
import { tabloCsvSatirlari, type Sutun, type TabloAraci } from './Tablo.tsx';

// Sunucuda sayfalanan listenin CSV'si: süzgece uyan bütün satırlar aynı uçtan sayfa sayfa okunur, ekrandaki sütunlarla yazılır.
// Tablonun `arac.csv` alanına verilir. Bir sayfa okunamazsa dosya inmez: eksik dosya tam sanılırdı.
export function useSayfaliCsv(): <S>(tanim: { ad: string; sutunlar: readonly Sutun<S>[]; oku: (sayfa: number) => Promise<ListeSayfasi<S>> }) => NonNullable<TabloAraci<S>['csv']> {
  const { bildir } = useBildirim();
  const suruyor = useRef(false);
  return ({ ad, sutunlar, oku }) => ({
    ad,
    indir: () => {
      if (suruyor.current) return;
      suruyor.current = true;
      void (async () => {
        try {
          const { satirlar, kesik } = await butunSayfalar(async (sayfa) => {
            const c = await oku(sayfa);
            if (sayfa === 1 && c.toplam !== null && c.toplam > c.satirlar.length) bildir('bilgi', `CSV hazırlanıyor: ${c.toplam.toLocaleString('tr-TR')} kayıt.`);
            return c;
          });
          const { basliklar, satirlar: veri } = tabloCsvSatirlari(sutunlar, satirlar);
          csvIndir(ad, basliklar, veri);
          if (kesik) bildir('uyari', `CSV ilk ${CSV_AZAMI_SATIR.toLocaleString('tr-TR')} kayıtla sınırlandı; süzgeci daraltın.`);
        } catch (h) {
          bildir('hata', hataIletisi(h, 'CSV alınamadı.'));
        } finally {
          suruyor.current = false;
        }
      })();
    },
  });
}
