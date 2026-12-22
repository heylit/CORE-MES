import { useQuery } from '@tanstack/react-query';
import type { LogoHizmetAramaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { api, ApiHatasi } from '../../../../ortak/veri/api.ts';
import { tlc } from '../bicim.ts';
import type { KatalogKarti } from '../tipler.ts';

export type LogoHizmeti = LogoHizmetAramaCevabi['kartlar'][number];

// Logo hizmet kartları malzemeden ayrı listededir ve sunucuda önbelleği yoktur: aynı metin sunucudaki malzeme önbelleği süresince
// yeniden sorulmaz.
const ONBELLEK_MS = 10 * 60_000;
const HIC: readonly LogoHizmeti[] = [];

// `metin` null ise sorulmaz. Logo kapalıysa ya da yetki yoksa hizmet kısmı hiç görünmez (not null).
export function useLogoHizmetleri(metin: string | null): { kartlar: readonly LogoHizmeti[]; not: 'araniyor' | 'hata' | null; tekrar: () => void } {
  const bul = useQuery({
    queryKey: ['malzemeler', 'logo-hizmet-ara', metin],
    enabled: metin !== null,
    retry: false,
    staleTime: ONBELLEK_MS,
    queryFn: () => api.get<LogoHizmetAramaCevabi>(`/logo/hizmet-ara?${new URLSearchParams({ q: metin ?? '' }).toString()}`),
  });
  const durum = bul.data?.durum;
  const gizli = metin === null || durum === 'kapali' || durum === 'ortam-degiskeni-yok' || (bul.error instanceof ApiHatasi && bul.error.durum === 403);
  return {
    kartlar: durum === 'tamam' ? bul.data!.kartlar : HIC,
    not: gizli ? null : bul.isFetching ? 'araniyor' : durum === 'tamam' ? null : 'hata',
    tekrar: () => { void bul.refetch(); },
  };
}

// Logo hizmetinin CORE kartı: kart kodunu CORE verdiği için Logo kodu kartın ERP kodunda da aranır.
export const logoHizmetininKarti = (kartlar: readonly KatalogKarti[], logoKodu: string): KatalogKarti | undefined =>
  kartlar.find((k) => k.kayit.tur === 'hizmet' && [k.kayit.com.kod, k.kayit.com.eskiKod].some((x) => tlc(String(x ?? '').trim()) === tlc(logoKodu.trim())));
