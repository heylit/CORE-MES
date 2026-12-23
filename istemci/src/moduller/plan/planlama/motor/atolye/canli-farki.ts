import { useCallback, useEffect, useRef, useState } from 'react';
import type { CanliFarkiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { api, hataIletisi } from '../../../../../ortak/veri/api.ts';
import { BEKLEME_MS } from '../../kayit.ts';
import type { PlanlamaCalismasi } from '../../tipler.ts';

// Kişinin planı ile canlı planın farkı sunucudan okunur (506 a, 4838): ortak çalışma ve üstüne kişinin taslağı. Kapıdaki sayı, şeritteki liste ve
// gönderme aynı cevaptandır; cevap okunduğu üç sürümü taşır ve gönderirken geri yollanır. Çalışma değişince kaydın yazılmasını bekleyip (kayıt
// beklemesi artı bir saniye) okunur; canlı ya da taslak sürümü değiştiyse yazılacak kayıt yoktur, hemen okunur.
export const FARK_BEKLEME_MS = BEKLEME_MS + 1000;

export interface OkunanFark {
  // undefined: henüz okunmadı ya da okunamadı; null: çalışmada plan yok.
  cevap: CanliFarkiCevabi | undefined;
  // Cevap ekrandaki plana ait; değilse (değişiklik sürüyor, okunuyor) gönderme kapalıdır.
  guncel: boolean;
  hata: string | null;
  yenile: () => void;
}
interface Girdi { calisma: PlanlamaCalismasi | null; canliSurum: number | null; taslakSurumu: number | null; sayac: number }
const ayniMi = (a: Girdi | null, b: Girdi): boolean => a !== null && a.calisma === b.calisma && a.canliSurum === b.canliSurum && a.taslakSurumu === b.taslakSurumu && a.sayac === b.sayac;

// bekle: taslak henüz okunmadı, yazılıyor ya da diziliyor; bitince okunur.
export function useCanliFarki(a: { calisma: PlanlamaCalismasi | null; canliSurum: number | null; taslakSurumu: number | null; bekle: boolean }): OkunanFark {
  const { calisma, canliSurum, taslakSurumu, bekle } = a;
  const [sayac, setSayac] = useState(0);
  const [okunan, setOkunan] = useState<{ girdi: Girdi; cevap: CanliFarkiCevabi | undefined; hata: string | null } | null>(null);
  const sonCalisma = useRef<PlanlamaCalismasi | null>(null);
  useEffect(() => {
    if (bekle || calisma === null) return undefined;
    let gecerli = true;
    const girdi: Girdi = { calisma, canliSurum, taslakSurumu, sayac };
    const oku = (): void => {
      sonCalisma.current = calisma;
      api.get<CanliFarkiCevabi>('/plan/planlama-calismasi/canli-farki?taslak=1').then(
        (cevap) => { if (gecerli) setOkunan({ girdi, cevap, hata: null }); },
        (h: unknown) => { if (gecerli) setOkunan((o) => ({ girdi, cevap: o?.cevap, hata: hataIletisi(h, 'sunucuya ulaşılamadı') })); },
      );
    };
    const t = setTimeout(oku, sonCalisma.current === null || sonCalisma.current === calisma ? 0 : FARK_BEKLEME_MS);
    return () => { gecerli = false; clearTimeout(t); };
  }, [calisma, canliSurum, taslakSurumu, bekle, sayac]);
  const yenile = useCallback(() => { setSayac((n) => n + 1); }, []);
  const guncel = !bekle && okunan !== null && okunan.hata === null && ayniMi(okunan.girdi, { calisma, canliSurum, taslakSurumu, sayac });
  return { cevap: okunan?.cevap, guncel, hata: okunan?.hata ?? null, yenile };
}
