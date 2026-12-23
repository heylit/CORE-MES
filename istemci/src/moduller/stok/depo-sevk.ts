// Depo sevk (944, 957 a, 966 b): sevkiyatın tetiklediği gidişler son çıkış, gelişler kabul bekler. Kabul mal kabulden yapılır
// (`/stok/mal-kabul?sevkKalemi=<kalem>`); çıkış bu listeden. Sevkiyatın Tüm işler ekranı aynı ucu kendi çağırır: stok sevkiyatı ithal ettiği için ters ithal döngü olurdu.
import { useQuery } from '@tanstack/react-query';
import type { DepoSevkCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

export const useDepoSevk = (etkin = true) =>
  useQuery({ queryKey: anahtarlar.liste('depo-sevk', {}), enabled: etkin, queryFn: () => api.get<DepoSevkCevabi>('/stok/depo-sevk'), select: (c) => c.satirlar });

export const kabulYolu = (kalemId: number): string => `/stok/mal-kabul?sevkKalemi=${kalemId}`;
