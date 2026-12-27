import { useQuery } from '@tanstack/react-query';
import type { KategoriAgaciTuru } from '#paylasilan/sozlesme/kategori-agaci-sabitleri.ts';
import type { SiniflandirmaCevabi, SiniflandirmaSecenekleriCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4466: firmanın sattığı ya da yaptığı kategoriler (Malzemeler kategori ağacı, Kalite'nin anahtarıyla aynı) ve sektörleri.
export const TUR_BASLIGI: Record<KategoriAgaciTuru, string> = { hizmet: 'Hizmet (yaptığı iş)', hammadde: 'Hammadde', sarf: 'Sarf', demirbas: 'Demirbaş' };
export const TUR_KISA: Record<KategoriAgaciTuru, string> = { hizmet: 'Hizmet', hammadde: 'Hammadde', sarf: 'Sarf', demirbas: 'Demirbaş' };
export const TUR_SIRASI: readonly KategoriAgaciTuru[] = ['hizmet', 'hammadde', 'sarf', 'demirbas'];
export const anahtar = (tur: string, kod: string): string => `${tur}|${kod}`;
// 4513 D7: faaliyet türü adları (sözleşmedeki sabit listeyle aynı anahtarlar; tür denetimi eksik ad bırakmaz).
export type FaaliyetTuru = SiniflandirmaCevabi['faaliyetTurleri'][number];
export const FAALIYET_ADLARI: Record<FaaliyetTuru, string> = { uretim: 'Üretim', tasarim: 'Tasarım', hizmet: 'Hizmet', hammadde: 'Ham madde' };
export const FAALIYET_SIRASI = Object.keys(FAALIYET_ADLARI) as FaaliyetTuru[];
// Ağaçtan kalkmış kayıtlı kod adsız gelir; kodla ve "listede yok" diye gösterilir.
export const kategoriAdi = (k: { kod: string; ad: string | null }): string => k.ad ?? k.kod;

export const useSiniflandirmaSecenekleri = (etkin = true) => useQuery({
  queryKey: anahtarlar.siniflandirmaSecenekleri(),
  queryFn: () => api.get<SiniflandirmaSecenekleriCevabi>('/musteri-tedarikci/siniflandirma-secenekleri'),
  enabled: etkin,
  staleTime: 5 * 60_000,
});

export const useFirmaSiniflandirmasi = (id: number) => useQuery({
  queryKey: anahtarlar.siniflandirma(id),
  queryFn: () => api.get<SiniflandirmaCevabi>(`/musteri-tedarikci/firmalar/${id}/siniflandirma`),
});

export function turGruplari<T extends { tur: KategoriAgaciTuru }>(liste: readonly T[]): { tur: KategoriAgaciTuru; ogeler: T[] }[] {
  return TUR_SIRASI.map((tur) => ({ tur, ogeler: liste.filter((o) => o.tur === tur) })).filter((g) => g.ogeler.length > 0);
}
