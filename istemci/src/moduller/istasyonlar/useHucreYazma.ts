import type { HucreKomutSonucu } from './hucreKurallari.ts';
import type { TabloIletisi } from './ModulTablosu.tsx';
import { ESKI_SURUM_UYARISI, type TesisYaz } from './tesisVerisi.ts';
import { useYazmaKuyrugu } from './yazmaKuyrugu.ts';

// Hücreden yazma: bir hücre, bir komut; okunan sürümle. Ret iletisi hücresinde, düzenleme kapandıysa tablonun üstünde kaydın adıyla yazar.
// `komut` istek göndermeyecekse null döner (değer aynı ya da önce soru soruluyor).
export function useHucreYazma<S>({ y, kayitlar, adi, komut, hucresi = (sutun) => sutun }: {
  y: TesisYaz; kayitlar: ReadonlyMap<string, S>; adi: (s: S) => string;
  komut: (s: S, sutun: string, deger: string) => HucreKomutSonucu | null; hucresi?: (sutun: string) => string;
}) {
  const yaz = useYazmaKuyrugu<{ k: string; sutun: string; deger: string }>(({ k, sutun, deger }, bekledi) => {
    const s = kayitlar.get(k);
    if (s === undefined) return null;
    const yer = `${k}:${hucresi(sutun)}`;
    // Sırada beklerken satır başkasının değişikliğiyle yenilendi: kişi yenisini görmeden üstüne yazılmaz.
    if (bekledi && Object.entries(y.hatalar).some(([a, ileti]) => a.startsWith(`${k}:`) && ileti === ESKI_SURUM_UYARISI)) {
      y.satirHatasi(yer, ESKI_SURUM_UYARISI);
      return null;
    }
    if (!bekledi) y.kaydinHatalariniSil(k);
    const sonuc = komut(s, sutun, deger);
    if (sonuc === null) return null;
    if (sonuc.tur === 'hata') { y.satirHatasi(yer, sonuc.ileti); return null; }
    return y.gonderBekle({ yol: sonuc.yol, govde: sonuc.govde, satir: yer, islendi: sonuc.islendi });
  });
  const iletiler = Object.entries(y.hatalar).flatMap(([yer, ileti]): TabloIletisi[] => {
    const s = kayitlar.get(yer.slice(0, yer.lastIndexOf(':')));
    return s === undefined ? [] : [{ anahtar: yer, metin: `${adi(s)}: ${ileti}`, kapat: () => { y.satirHatasi(yer, null); } }];
  });
  return { yaz, iletiler };
}
