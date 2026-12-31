import { useQuery } from '@tanstack/react-query';
import type { KmTedarikciHataliParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { Tedarikci } from '../tipler.ts';

export type FirmaHatalisi = KmTedarikciHataliParcaCevabi['firmalar'][number];
export interface HataliParcaOzeti { milyonda: number | null; gelen: number; hatali: number; firmaSayisi: number }

// Gelen miktarı olmayan tedarikçi toplama girmez; hiç gelen yoksa oran null'dır.
export function hataliParcaToplami(firmalar: readonly FirmaHatalisi[]): HataliParcaOzeti {
  const gelen = firmalar.reduce((t, f) => t + f.gelen, 0), hatali = firmalar.reduce((t, f) => t + f.hatali, 0);
  return { milyonda: gelen > 0 ? Math.round((hatali / gelen) * 1_000_000) : null, gelen, hatali, firmaSayisi: firmalar.length };
}
export const firmaninHatalisi = (firmalar: readonly FirmaHatalisi[], s: Pick<Tedarikci, 'firmaId'>): number | null =>
  firmalar.find((f) => f.firmaId === s.firmaId)?.milyonda ?? null;

export const useHataliParca = () => useQuery({
  queryKey: ['kalite-merkezi', 'tedarikci-hatali-parca'], queryFn: () => api.get<KmTedarikciHataliParcaCevabi>('/kalite-merkezi/tedarikci-hatali-parca'), staleTime: 60_000,
});
