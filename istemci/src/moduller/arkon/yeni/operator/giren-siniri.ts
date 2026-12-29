import { useCallback, useEffect, useRef } from 'react';
import type { GirenSiniriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { sayi } from '../cekirdek/bicim.ts';

// 4695 D5: adıma giren sınırı (ilk adımda teslim alınan hammadde, sonrakilerde önceki adımın sağlamı) CORE'dan okunur ve tutulur; aşmayan
// sayım beklemez, okunamayan sınır soru çıkarmaz. CORE'un sayısına okumadan sonra burada girilen eklenir (kuyruktaki sayım CORE'da yoktur).
// burada: okunduğu anda bu ekranda girilmiş toplam; ondan sonra girilen parça yoldakinin yerine sayılmaz.
// yolda: CORE'un toplamında olup ekranın daha göstermediği adet (öteki terminalin sayımı); ekrana gelince ikinci kez eklenmez.
export interface GirenOkumasi extends GirenSiniriCevabi { iyi: number; hatali: number | null; an: number; yolda: number; burada?: number }
export interface GirenAsimi { giren: number; sayilan: number; kesin: boolean }

export function girenAsimiBul(k: GirenOkumasi | null, iyi: number, hatali: number | null, ek: { iyi: number; hatali: number }, burada = 0): GirenAsimi | null {
  if (k === null || k.giren === null || ek.iyi + ek.hatali <= 0) return null;
  const artis = (iyi - k.iyi) + (hatali === null || k.hatali === null ? 0 : hatali - k.hatali);
  const kendi = burada - (k.burada ?? 0);
  const gelen = artis - kendi;
  const sayilan = k.sayilan + kendi + (gelen > 0 ? Math.max(0, gelen - k.yolda) : gelen) + ek.iyi + ek.hatali;
  return sayilan > k.giren ? { giren: k.giren, sayilan, kesin: k.kesin } : null;
}
export const girenAsimiMetni = (a: { giren: number; sayilan: number }): string => `Adıma giren ${sayi(a.giren)}, sayılan ${sayi(a.sayilan)} olur.`;

// CORE'un toplamı ile ekranınki arasındaki fark. kalici: ekranın hiç göstermeyeceği bölümü (bölünmüş işte öteki payların sayımı, ekranda
// ayrı duran hurda); null iken bilinmiyordur, ilk fark kalıcı sayılır. fark ve ilk: son farkın kendisi ve ilk görüldüğü an.
export interface FarkIzi { kalici: number | null; fark: number; ilk: number }
// Fark bu süre değişmeden durursa ileti bekleniyor sayılmaz: öteki terminalin yazımı 1,5 sn, bu ekranın yoklaması 2 sn sürer.
export const KALICI_FARK_MS = 10_000;
export function farkiIzle(iz: FarkIzi, fark: number, an: number): { iz: FarkIzi; yolda: number } {
  const ilk = fark === iz.fark ? iz.ilk : an;
  const kalici = iz.kalici === null || fark < iz.kalici || an - ilk >= KALICI_FARK_MS ? fark : iz.kalici;
  return { iz: { kalici, fark, ilk }, yolda: fark - kalici };
}

// Ekranın son sayımı CORE'a ulaşana kadar geçen süre: yazım 1,5 sn bekletilir (saveResult).
const DURULMA_MS = 3000;
const TAZELEME_MS = 30_000;
const ESKI_MS = 5000;
const OKUMA_SURESI_MS = 2000;

interface Girdi { emirId: number | null; isEmriId: number | null; anahtar: string; etkin: boolean; iyi: number; hatali: number | null; bekleyen: () => number;
  // Ekranın sayısı adımın tamamıdır; bölünmüş işin payında ya da sayısı bilinmeyende değildir.
  tumAdim: boolean;
  // Bu ekranda girilen sağlamın toplamı (geri alınan eksi); öteki terminalden gelen girmez.
  burada?: () => number;
}
export interface GirenSiniriOkuyucu {
  asim: (ek: { iyi: number; hatali: number }) => GirenAsimi | null;
  eski: () => boolean;
  // Giren teslim alınan hammaddedir; sonraki operasyonlarda hatalının nedenini sunucu sorar (4988).
  hammadde: () => boolean;
  tazele: () => Promise<void>;
}

export function useGirenSiniri(girdi: Girdi): GirenSiniriOkuyucu {
  const son = useRef(girdi);
  son.current = girdi;
  const okuma = useRef<GirenOkumasi | null>(null);
  const iz = useRef<FarkIzi>({ kalici: null, fark: 0, ilk: 0 });
  const degisim = useRef(0);
  const durulma = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const yol = !girdi.etkin || girdi.emirId === null || girdi.isEmriId === null ? null : `/adimli-emirler/${String(girdi.emirId)}/is-emirleri/${String(girdi.isEmriId)}/giren-siniri`;

  const tazele = useCallback(async (): Promise<void> => {
    if (yol === null) return;
    const b = son.current;
    const durgun = () => b.bekleyen() === 0 && Date.now() - degisim.current >= DURULMA_MS;
    // Yolda sayım varken CORE'un toplamı eksiktir: o zaman yalnız sınır yenilenir, sayılanın tabanı eski okumada kalır; durulunca yeniden okunur.
    const yeniden = () => { clearTimeout(durulma.current); durulma.current = setTimeout(() => { void tazeleRef.current(); }, DURULMA_MS); };
    const once = durgun();
    if (!once && okuma.current === null) { yeniden(); return; }
    const c = await api.get<GirenSiniriCevabi>(yol, { zamanAsimiMs: OKUMA_SURESI_MS }).catch(() => null);
    const s = son.current;
    if (s.anahtar !== b.anahtar) return;
    if (c === null) {
      // Sınır hiç okunmadıysa tazeleme aralığı beklenmez: o arada aşan sayım sorulmadan geçerdi.
      if (okuma.current === null) yeniden();
      return;
    }
    if (once && durgun() && s.iyi === b.iyi && s.hatali === b.hatali) {
      const an = Date.now();
      const f = farkiIzle(iz.current, Math.max(0, c.sayilan - b.iyi - (b.hatali ?? 0)), an);
      iz.current = f.iz;
      okuma.current = { ...c, iyi: b.iyi, hatali: b.hatali, an, yolda: f.yolda, burada: b.burada?.() ?? 0 };
      if (f.yolda > 0) yeniden();
      return;
    }
    if (okuma.current !== null) okuma.current = { ...okuma.current, giren: c.giren, kesin: c.kesin, an: Date.now() };
    yeniden();
  }, [yol]);
  const tazeleRef = useRef(tazele);
  tazeleRef.current = tazele;

  useEffect(() => {
    okuma.current = null;
    iz.current = { kalici: son.current.tumAdim ? 0 : null, fark: 0, ilk: 0 };
    degisim.current = 0;
    if (yol === null) return undefined;
    void tazele();
    const t = setInterval(() => { void tazele(); }, TAZELEME_MS);
    return () => { clearInterval(t); clearTimeout(durulma.current); };
  }, [yol, girdi.anahtar]);
  const onceki = useRef({ anahtar: girdi.anahtar, iyi: girdi.iyi, hatali: girdi.hatali });
  useEffect(() => {
    const o = onceki.current;
    onceki.current = { anahtar: girdi.anahtar, iyi: girdi.iyi, hatali: girdi.hatali };
    if (yol === null || o.anahtar !== girdi.anahtar || (o.iyi === girdi.iyi && o.hatali === girdi.hatali)) return;
    degisim.current = Date.now();
    clearTimeout(durulma.current);
    durulma.current = setTimeout(() => { void tazele(); }, DURULMA_MS);
  }, [yol, girdi.anahtar, girdi.iyi, girdi.hatali]);

  return {
    asim: (ek) => (yol === null ? null : girenAsimiBul(okuma.current, son.current.iyi, son.current.hatali, ek, son.current.burada?.())),
    eski: () => okuma.current !== null && Date.now() - okuma.current.an > ESKI_MS,
    hammadde: () => okuma.current?.ilkAdim === true,
    tazele,
  };
}
