import { useQuery } from '@tanstack/react-query';
import type { GidecekCevabi, Malzeme360Cevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import type { UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { SiparisListesiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import type { MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AdimliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { api } from '../../../../ortak/veri/api.ts';

// Malzeme sayfasının okumaları: üstteki sayılar, Genel ve sekmeler aynı anahtarı paylaşır, aynı bilgi iki kez istenmez. Anahtar kart
// numarası taşır: oklarla geçilen kartın geç gelen cevabı yeni karta yazılmaz. acik false iken (yetki ya da tür) istek atılmaz.
const anahtar = (ne: string, no: number, ...ek: unknown[]) => ['malzemeler', 'sayfa', ne, no, ...ek] as const;

// Genel'de gösterilen açık sipariş; sayı bütün kayıttandır.
export const GENEL_SIPARIS = 3;

export const useStokOkumasi = (no: number, acik = true) =>
  useQuery({ queryKey: anahtar('stok', no), enabled: acik, queryFn: () => api.get<MalzemeAyrintiCevabi>(`/stok/malzemeler/${String(no)}`) });

export const useIzOkumasi = (no: number, acik = true) =>
  useQuery({ queryKey: anahtar('iz', no), enabled: acik, queryFn: () => api.get<Malzeme360Cevabi>(`/malzeme-izi/malzemeler/${String(no)}`) });

// Ayrı uç: hesap bütün açık işleri açar, yalnız Stok ve ihtiyaç sekmesi ister.
export const useGidecekOkumasi = (no: number) =>
  useQuery({ queryKey: anahtar('gidecek', no), queryFn: () => api.get<GidecekCevabi>(`/malzeme-izi/malzemeler/${String(no)}/gidecek`) });

export const useRotaOkumasi = (no: number, acik = true) =>
  useQuery({ queryKey: anahtar('rota', no), enabled: acik, queryFn: () => api.get<UrunRevizyonlariCevabi>(`/rota/urunler/${String(no)}`) });

export const useEmirOkumasi = (no: number, { hepsi = false, acik = true }: { hepsi?: boolean; acik?: boolean } = {}) =>
  useQuery({
    queryKey: anahtar('emirler', no, hepsi), enabled: acik,
    queryFn: () => api.get<AdimliListeCevabi>(`/adimli-emirler?malzemeNo=${String(no)}${hepsi ? '&kapsam=hepsi' : ''}`),
  });

export const useAcikSiparisOkumasi = (no: number, acik = true) =>
  useQuery({
    queryKey: anahtar('acik-siparisler', no), enabled: acik,
    queryFn: () => api.get<SiparisListesiCevabi>(`/siparisler?malzemeNo=${String(no)}&durum=onayli&arsiv=hayir&sirala=termin&yon=artan&sayfaBoyu=${String(GENEL_SIPARIS)}`),
  });
