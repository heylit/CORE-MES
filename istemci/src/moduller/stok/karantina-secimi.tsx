import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KarantinaAlanlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { GrupluSecim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';

export const KARANTINA_SORUSU = 'Hangi karantina alanına koydun?';

// 5349: hatalı parçayı alan kalite, onu koyduğu karantina alanını aynı kutuda seçer. Tek alan varsa sorulmaz, sunucu oraya yazar; liste
// okunamadıysa da soru çıkmaz, gerekirse sunucu ister. Son seçilen alan hazır gelir.
export function useKarantinaSecimi(sorulur: boolean, kilitli: boolean): { konumId: number | null; eksik: boolean; secim: ReactNode } {
  const [secilen, setSecilen] = useState<number | null>(null);
  const { data } = useQuery({
    queryKey: [...TESLIM_KUTUSU, 'karantina-alanlari'], queryFn: () => api.get<KarantinaAlanlariCevabi>('/stok/hatali-parcalar/karantina-alanlari'), enabled: sorulur, retry: false,
  });
  const alanlar = data?.alanlar ?? [];
  if (!sorulur || alanlar.length < 2) return { konumId: null, eksik: false, secim: null };
  const konumId = [secilen, data?.onerilenId ?? null].find((id) => alanlar.some((a) => a.id === id)) ?? null;
  return {
    konumId, eksik: konumId === null,
    secim: (
      <GrupluSecim etiket="Karantina alanı" secili={konumId} sec={(id) => { if (!kilitli) setSecilen(id); }} gruplar={[{
        anahtar: 'karantina', baslik: KARANTINA_SORUSU, secenekler: alanlar.map((a) => ({ deger: a.id, baslik: a.ad, simge: 'pin' as const, ...(a.id === data?.onerilenId ? { alt: 'Son seçilen' } : {}) })),
      }]} />
    ),
  };
}
