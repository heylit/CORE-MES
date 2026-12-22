import { useQuery } from '@tanstack/react-query';
import type { HaritaCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { api } from '../veri/api.ts';

// Harita paketi büyüktür ve oturum boyunca değişmez; bütün ekranlar aynı kopyayı okur. sevkiyat.oku ister: yetkisi olmayan ekran kapalı çağırır.
export const HARITA_ANAHTARI = ['sevkiyat', 'harita'] as const;
export const useHarita = (acik = true) =>
  useQuery({ queryKey: HARITA_ANAHTARI, queryFn: async () => (await api.get<HaritaCevabi>('/sevkiyat/harita')).harita, staleTime: Infinity, gcTime: Infinity, enabled: acik });
