import { useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Bildirim, BildirimListeCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import type { BekleyenIs, BekleyenIslerCevabi, BekleyenSayacCevabi, BilgiListeCevabi } from '#paylasilan/sozlesme/bildirim-is.ts';
import { useBildirim } from '../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { SAYAC_YOKLAMA_MS } from '../gorunum.ts';

// Hepsi `kok` altındadır: okundu, onay ve arşivden sonra tek tazeleme bütün listeleri ve sayıları yeniler.
export const merkezAnahtarlari = {
  bekleyen: [...anahtarlar.kok, 'bekleyen'] as const,
  sayac: [...anahtarlar.kok, 'bekleyen', 'sayac'] as const,
  bilgi: (goster: string, sayfa: number) => [...anahtarlar.kok, 'bilgi', goster, sayfa] as const,
};
// Aynı gün aynı türden bilgiler tek satırda toplanır; sayfa küçük olursa grup sayfa sınırında bölünür.
const BILGI_SAYFA_BOYU = 100;

export const useBekleyenler = (acik = true) => useQuery({
  queryKey: merkezAnahtarlari.bekleyen, queryFn: () => api.get<BekleyenIslerCevabi>('/bildirimler/bekleyen'), enabled: acik,
});
export const useBekleyenSayac = (arkaPlanda = false) => useQuery({
  queryKey: merkezAnahtarlari.sayac, queryFn: () => api.get<BekleyenSayacCevabi>('/bildirimler/bekleyen/sayac'),
  refetchInterval: SAYAC_YOKLAMA_MS, refetchIntervalInBackground: arkaPlanda, refetchOnWindowFocus: true, retry: false,
});
export const useBilgiler = (goster: string, sayfa: number, acik = true) => useQuery({
  queryKey: merkezAnahtarlari.bilgi(goster, sayfa), enabled: acik,
  queryFn: () => api.get<BilgiListeCevabi>(`/bildirimler/bilgi?sayfa=${String(sayfa)}&sayfaBoyu=${String(BILGI_SAYFA_BOYU)}${goster === '' ? '' : `&goster=${goster}`}`),
});
export const useGecmis = (durum: 'yapildi' | 'arsiv', sayfa: number, acik = true) => useQuery({
  queryKey: anahtarlar.liste(durum, sayfa), enabled: acik,
  queryFn: () => api.get<BildirimListeCevabi>(`/bildirimler?durum=${durum}&sayfa=${String(sayfa)}`),
});

export type BildirimIslemi = 'okundu' | 'arsivle' | 'onayla';
// Toplu uç yoktur; satırlar sırayla gider ve biri düşerse ötekiler gönderilmez.
export function useIslem() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: async ({ idler, islem }: { idler: readonly number[]; islem: BildirimIslemi }) => {
      for (const id of idler) await api.post(`/bildirimler/${String(id)}/${islem}`);
    },
    onError: (h, { idler }) => { bildir('hata', hataIletisi(h, idler.length > 1 ? 'İşlem yarıda kaldı.' : 'İşlem yapılamadı.')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.kok }),
  });
}
export function useBilgileriOku() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: () => api.post('/bildirimler/bilgi/tumunu-okundu'),
    onError: (h) => { bildir('hata', hataIletisi(h, 'İşlem yapılamadı.')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: anahtarlar.kok }),
  });
}

export const okunmamislar = (l: readonly Bildirim[]): number[] => l.filter((b) => b.okundu === null).map((b) => b.id);
export type GecikmeKaydi = NonNullable<BekleyenIs['gecikme']>;

// Toplu seçim bildirim kimliğiyle tutulur: iş satırı bütün bildirimlerini, tek satır kendini seçer.
export interface SecimKipi { acik: boolean; secili: ReadonlySet<number>; degistir: (idler: readonly number[], sec: boolean) => void }
export const SECIM_KAPALI: SecimKipi = { acik: false, secili: new Set(), degistir: () => undefined };
export const secimDurumu = (k: SecimKipi, idler: readonly number[]): 'hepsi' | 'kismen' | 'yok' => {
  const n = idler.filter((i) => k.secili.has(i)).length;
  return n === 0 ? 'yok' : n === idler.length ? 'hepsi' : 'kismen';
};
export function useSecim() {
  const [acik, acikYaz] = useState(false);
  const [secili, seciliYaz] = useState<ReadonlySet<number>>(new Set());
  const degistir = (idler: readonly number[], sec: boolean) => {
    const yeni = new Set(secili);
    for (const i of idler) { if (sec) yeni.add(i); else yeni.delete(i); }
    seciliYaz(yeni);
  };
  return { kip: { acik, secili, degistir } satisfies SecimKipi, ac: () => { acikYaz(true); }, kapat: () => { acikYaz(false); seciliYaz(new Set()); } };
}

// Üç sekme telefonda kaydırmadan yan yana sığsın diye adlar kısalır.
const DAR = '(max-width: 480px)';
const darSorgusu = () => (typeof window.matchMedia === 'function' ? window.matchMedia(DAR) : null);
const darDinle = (degisti: () => void) => {
  const s = darSorgusu();
  s?.addEventListener('change', degisti);
  return () => { s?.removeEventListener('change', degisti); };
};
export function useSekmeAdlari(yeniBilgi: number): { bekleyen: string; bilgi: string } {
  const dar = useSyncExternalStore(darDinle, () => darSorgusu()?.matches ?? false);
  // Kırmızı rozet yalnız işindir; bilginin sayısı adın içinde düz yazılır.
  return { bekleyen: dar ? 'Bekleyen' : 'Senden bekleyen', bilgi: `${dar ? 'Bilgi' : 'Bilgin olsun'}${yeniBilgi > 0 ? ` · ${String(yeniBilgi)}` : ''}` };
}
