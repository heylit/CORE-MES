import { useRef } from 'react';
import type { HucreKomutSonucu } from './hucreKurallari.ts';
import type { TabloIletisi } from './ModulTablosu.tsx';
import { ESKI_SURUM_UYARISI, type TesisYaz } from './tesisVerisi.ts';
import { useYazmaKuyrugu } from './yazmaKuyrugu.ts';

// Hücreden yazma: bir hücre, bir komut; okunan sürümle. Ret iletisi hücresinde, düzenleme kapandıysa tablonun üstünde kaydın adıyla yazar.
// `komut` istek göndermeyecekse null döner (değer aynı ya da önce soru soruluyor). `ayni`: değer kayıttakiyle aynı mı; `komut` soru
// soruyorsa ayrıca verilir.
export function useHucreYazma<S>({ y, kayitlar, adi, komut, ayni = (s, sutun, deger) => komut(s, sutun, deger) === null, hucresi = (sutun) => sutun }: {
  y: TesisYaz; kayitlar: ReadonlyMap<string, S>; adi: (s: S) => string;
  komut: (s: S, sutun: string, deger: string) => HucreKomutSonucu | null; ayni?: (s: S, sutun: string, deger: string) => boolean; hucresi?: (sutun: string) => string;
}) {
  // Kişinin hücreye son yazdığı: cevabı gelmeden hücreye dönen kişi, kendi yazdığı için "başkası değiştirdi" uyarısı almaz.
  const kendi = useRef(new Map<string, string>());
  const yaz = useYazmaKuyrugu<{ k: string; sutun: string; deger: string; gorulen?: string | undefined }>(({ k, sutun, deger, gorulen }, bekledi) => {
    const s = kayitlar.get(k);
    if (s === undefined) return null;
    const yer = `${k}:${hucresi(sutun)}`;
    // Sırada beklerken satır başkasının değişikliğiyle yenilendi: kişi yenisini görmeden üstüne yazılmaz.
    if (bekledi && Object.entries(y.hatalar).some(([a, ileti]) => a.startsWith(`${k}:`) && ileti === ESKI_SURUM_UYARISI)) {
      y.satirHatasi(yer, ESKI_SURUM_UYARISI);
      return null;
    }
    if (!bekledi) y.kaydinHatalariniSil(k);
    // İstek güncel sürümü taşır, sunucu bunu ayıramaz: hücredeki değer kişinin gördüğünden farklıysa ve onu kendisi yazmadıysa gitmez.
    const sonYazdigi = kendi.current.get(yer);
    if (gorulen !== undefined && !ayni(s, sutun, deger) && !ayni(s, sutun, gorulen) && (sonYazdigi === undefined || !ayni(s, sutun, sonYazdigi))) {
      y.satirHatasi(yer, ESKI_SURUM_UYARISI);
      return null;
    }
    const sonuc = komut(s, sutun, deger);
    if (sonuc === null) return null;
    if (sonuc.tur === 'hata') { y.satirHatasi(yer, sonuc.ileti); return null; }
    kendi.current.set(yer, deger);
    return y.gonderBekle({ yol: sonuc.yol, govde: sonuc.govde, satir: yer, islendi: sonuc.islendi });
  });
  const iletiler = Object.entries(y.hatalar).flatMap(([yer, ileti]): TabloIletisi[] => {
    const s = kayitlar.get(yer.slice(0, yer.lastIndexOf(':')));
    return s === undefined ? [] : [{ anahtar: yer, metin: `${adi(s)}: ${ileti}`, kapat: () => { y.satirHatasi(yer, null); } }];
  });
  return { yaz, iletiler };
}
