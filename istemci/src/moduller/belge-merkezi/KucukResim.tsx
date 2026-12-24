import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BagModulu, KucukResim, KucukResimlerCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './belge-merkezi.css';

// Liste ve kartlardaki küçük resim (kart #688). Kare ortak uçtan okunur: oturum açmış herkes, yalnız bağlı ve yayına girmiş
// revizyonun karesini görür; 3B modelde taslağın karesi de görünür ve işaretlenir (1990 a). Resim yoksa ya da okunamazsa yer tutucu ikon çizilir; revizyon karta uymuyorsa uyarı işareti çıkar.

export type KucukResimBoyu = 'kucuk' | 'orta' | 'buyuk';

export const kucukResimAdresi = (r: Pick<KucukResim, 'revizyonId'>, kare = 0): string => `/api/cizimler/kucuk-resim/${r.revizyonId}/${kare}`;

// Sunucunun tek istekte aldığı en çok kayıt (`paylasilan/sozlesme/belge-merkezi.ts` KUCUK_RESIM_AZAMI_KAYIT).
const AZAMI_KAYIT = 200;

// Listenin kayıtları için tek istek; kayıt başına istek atılmaz. Resmi olmayan kayıt haritada yoktur.
export function useKucukResimler(hedefModul: BagModulu, idler: readonly number[]): Map<number, KucukResim> {
  const sirali = [...new Set(idler.filter((i) => Number.isSafeInteger(i) && i > 0))].sort((a, b) => a - b).slice(0, AZAMI_KAYIT);
  const sorgu = useQuery({
    queryKey: anahtarlar.kucukResimler(hedefModul, sirali),
    queryFn: () => api.get<KucukResimlerCevabi>(`/cizimler/kucuk-resimler?hedefModul=${hedefModul}&idler=${sirali.join(',')}`),
    enabled: sirali.length > 0,
    staleTime: 60_000,
  });
  return new Map((sorgu.data?.resimler ?? []).map((r) => [r.hedefId, r]));
}

// `yenileme` kare yeniden üretilince artar (4365): adres aynı kaldığında tarayıcı aynı sayfada eski kareyi yeniden göstermesin.
export function KucukResimKutusu({ resim, ad, boy = 'kucuk', yenileme = 0 }: { resim: (Pick<KucukResim, 'revizyonId'> & Partial<KucukResim>) | null | undefined; ad: string; boy?: KucukResimBoyu; yenileme?: number }) {
  const [bozuk, bozukYaz] = useState<number | null>(null);
  const goster = resim != null && bozuk !== resim.revizyonId;
  const uyumsuz = resim?.revUyumu === false;
  const taslak = goster && resim.taslak === true;
  const baslik = uyumsuz ? `${ad}: resim kartla uyuşmuyor (resmin revizyon kodu ${resim.antetRev ?? 'yok'})` : taslak ? `${ad}: taslak 3B model, yayınlanmadı` : ad;
  return (
    <span className={`tc-cz-kr tc-cz-kr-${boy}`} title={baslik}>
      {goster
        ? <img src={yenileme > 0 ? `${kucukResimAdresi(resim)}?yenileme=${String(yenileme)}` : kucukResimAdresi(resim)} alt={ad} loading="lazy" decoding="async" onError={() => { bozukYaz(resim.revizyonId); }} />
        : <Simge ad="camera" />}
      {taslak && <span className="tc-cz-kr-taslak" role="img" aria-label="Taslak"><Simge ad="edit" /></span>}
      {uyumsuz && <span className="tc-cz-kr-uyari" role="img" aria-label="Revizyon uyuşmuyor"><Simge ad="alert" /></span>}
    </span>
  );
}
