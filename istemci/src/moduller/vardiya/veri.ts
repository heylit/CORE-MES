import { useQuery } from '@tanstack/react-query';
import type { IleriListesi, TakvimCevabi, VardiyaPersoneliCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';

export const useTakvim = () => useQuery({ queryKey: anahtarlar.takvim, queryFn: () => api.get<TakvimCevabi>('/vardiya-takvimi') });
export const usePersonel = () => useQuery({ queryKey: anahtarlar.personel, queryFn: () => api.get<VardiyaPersoneliCevabi>('/vardiya-personeli') });
// Listeyi okuyamayan kişide istek atılmaz.
export function useIleriListesi() {
  const okur = useOturum().data?.islemler.some((i) => i === 'sayfa.vardiya' || i === 'vardiya.yaz' || i === 'vardiya.tanim-yaz') ?? false;
  return useQuery({ queryKey: anahtarlar.ileriDegisiklikler, queryFn: () => api.get<IleriListesi>('/vardiya-ileri-degisiklikleri'), enabled: okur });
}
export const useYazabilir = () => useOturum().data?.islemler.includes('vardiya.yaz') ?? false;
// 2452-1 a: vardiya tanımı, kapalı gün ve ofis mesaisi `vardiya.tanim-yaz` ile de yazılır; matris yalnız `vardiya.yaz`.
// İK sayfasını açamayan kişiye düzenleme için İK bağlantısı verilmez; yetkisi varsa düzeni bulunduğu ekranda yazar (4925).
export const useIkAcabilir = () => useOturum().data?.islemler.includes('sayfa.ik') ?? false;

export const useTanimYazabilir = () => useOturum().data?.islemler.some((i) => i === 'vardiya.yaz' || i === 'vardiya.tanim-yaz') ?? false;
