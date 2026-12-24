import { useCallback, useEffect, useRef } from 'react';
import type { GirenSiniriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { sayi } from '../cekirdek/bicim.ts';

// 4695 D5: adıma giren sınırı (ilk adımda teslim alınan hammadde, sonrakilerde önceki adımın sağlamı) CORE'dan okunur ve tutulur; aşmayan
// sayım beklemez, okunamayan sınır soru çıkarmaz. CORE'un sayısına okumadan sonra burada girilen eklenir (kuyruktaki sayım CORE'da yoktur).
export interface GirenOkumasi extends GirenSiniriCevabi { iyi: number; hatali: number | null; an: number }
export interface GirenAsimi { giren: number; sayilan: number; kesin: boolean }

export function girenAsimiBul(k: GirenOkumasi | null, iyi: number, hatali: number | null, ek: { iyi: number; hatali: number }): GirenAsimi | null {
  if (k === null || k.giren === null || ek.iyi + ek.hatali <= 0) return null;
  const sayilan = k.sayilan + (iyi - k.iyi) + (hatali === null || k.hatali === null ? 0 : hatali - k.hatali) + ek.iyi + ek.hatali;
  return sayilan > k.giren ? { giren: k.giren, sayilan, kesin: k.kesin } : null;
}
export const girenAsimiMetni = (a: { giren: number; sayilan: number }): string => `Adıma giren ${sayi(a.giren)}, sayılan ${sayi(a.sayilan)} olur.`;

// Ekranın son sayımı CORE'a ulaşana kadar geçen süre: yazım 1,5 sn bekletilir (saveResult).
const DURULMA_MS = 3000;
const TAZELEME_MS = 30_000;
const ESKI_MS = 5000;
const OKUMA_SURESI_MS = 2000;

interface Girdi { emirId: number | null; isEmriId: number | null; anahtar: string; etkin: boolean; iyi: number; hatali: number | null; bekleyen: () => number }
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
    if (once && durgun() && s.iyi === b.iyi && s.hatali === b.hatali) { okuma.current = { ...c, iyi: b.iyi, hatali: b.hatali, an: Date.now() }; return; }
    if (okuma.current !== null) okuma.current = { ...okuma.current, giren: c.giren, kesin: c.kesin, an: Date.now() };
    yeniden();
  }, [yol]);
  const tazeleRef = useRef(tazele);
  tazeleRef.current = tazele;

  useEffect(() => {
    okuma.current = null;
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
    asim: (ek) => (yol === null ? null : girenAsimiBul(okuma.current, son.current.iyi, son.current.hatali, ek)),
    eski: () => okuma.current !== null && Date.now() - okuma.current.an > ESKI_MS,
    hammadde: () => okuma.current?.ilkAdim === true,
    tazele,
  };
}
