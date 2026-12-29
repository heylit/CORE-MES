import { Suspense, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BakilacakIslerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../veri/api.ts';
import { DurumKutusu } from './DurumKutusu.tsx';

// 5515: bakılacak işler listesi stoktan gelir; Kalite Merkezi stoku ithal edemez (kat kuralı).
let kurulu: ComponentType | null = null;
export function bakilacakIslerListesiniKur(liste: ComponentType): void { kurulu = liste; }

export const useBakilacakIsler = (acik = true) => useQuery({
  queryKey: ['stok', 'bakilacak-isler'], queryFn: () => api.get<BakilacakIslerCevabi>('/stok/bakilacak-isler'), enabled: acik,
});

// Sekme yalnız son gecenin hesabı tamamsa ve satır yoksa gizlenir: hesaplanamayan liste "temiz" sayılmaz.
export function useBakilacakIsVar(acik: boolean): { isVar: boolean; alinamadi: boolean } {
  const c = useBakilacakIsler(acik);
  return { isVar: c.isError || (c.data !== undefined && !(c.data.guncel && c.data.satirSayisi === 0)), alinamadi: c.isError };
}

export function BakilacakIslerYuvasi() {
  const Kurulu = kurulu;
  return Kurulu === null ? null : <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><Kurulu /></Suspense>;
}
