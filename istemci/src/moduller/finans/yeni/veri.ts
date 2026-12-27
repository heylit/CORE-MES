import { createContext, useContext, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DuzenliFaturaAdayi, KayitUyarisi, OnayTalebi, SatisSevkleriCevabi, SatisSiparisleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import type { BekleyenAlisFaturalariCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { KurumCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { api, ApiHatasi } from '../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { yolKur } from '../../../ortak/veri/uc-cagrisi.ts';
import { useYetki, type Yetki } from '../../../ortak/veri/yetki.ts';
import type { Komut, OdenenDuzenli } from './akislar.ts';
import { durumKur, verileriHazirla, type FinansHamVerisi, type HazirVeri } from './donustur.ts';
import { finansMotoru, type FinansMotoru } from './motor.ts';

// Yeni finans ekranının veri katmanı. Okuma bugünkü `finans-yukle` sırasıyla aynıdır (18 liste, ayar, amortisman, kur
// özeti, beklenen ödemeler, şirket adı): analiz bütün geçmişi ister. Her yazma kendi ucuna tek komuttur.

export const FINANS_ANAHTARI = ['finans', 'yeni', 'veri'] as const;
export const anahtarlar = {
  veri: FINANS_ANAHTARI,
  satisSiparisleri: (firmaId: number) => ['finans', 'yeni', 'satis-siparisleri', firmaId] as const,
  satisSevkleri: (siparisId: number) => ['finans', 'yeni', 'satis-sevkleri', siparisId] as const,
};

// Liste uçları sayfalıdır (sayfa boyu 200, en çok 500 sayfa).
export const LISTELER = {
  belgeler: '/finans/belgeler', odemeler: '/finans/odemeler', dagitimlar: '/finans/dagitimlar', mahsuplar: '/finans/mahsuplar',
  cekler: '/finans/cekler', hesaplar: '/finans/hesaplar', virmanlar: '/finans/virmanlar', kurlar: '/finans/kurlar',
  kdvOranlari: '/finans/kdv-oranlari', faizler: '/finans/faizler', duzenliOdemeler: '/finans/duzenli-odemeler',
  esitlemeler: '/finans/bakiye-esitlemeleri', oneriler: '/finans/oneri-durumlari', kapanis: '/finans/kapanis', skorlar: '/finans/skorlar',
  // Firma kartının sahibi musteri-tedarikci'dir (#1164); finansta firma listesi ucu yoktur.
  sabitKiymetler: '/finans/sabit-kiymetler', firmalar: '/musteri-tedarikci/firmalar',
} as const;
type ListeAdi = keyof typeof LISTELER;

export async function tumu(yol: string, ek: Record<string, string> = {}): Promise<unknown[]> {
  const satirlar: unknown[] = [];
  for (let sayfa = 1; sayfa <= 500; sayfa += 1) {
    const c = await api.get<{ satirlar: unknown[]; toplam: number | null; sayfaBoyu: number }>(yolKur(yol, {}, { sayfa, sayfaBoyu: 200, ...ek }));
    satirlar.push(...c.satirlar);
    if (c.satirlar.length < c.sayfaBoyu || (c.toplam !== null && satirlar.length >= c.toplam)) break;
  }
  return satirlar;
}

export async function finansVerisiOku(): Promise<FinansHamVerisi> {
  const listeler = {} as Record<ListeAdi, unknown[]>;
  await Promise.all((Object.entries(LISTELER) as [ListeAdi, string][]).map(async ([ad, yol]) => { listeler[ad] = await tumu(yol); }));
  const butce = await api.get<FinansHamVerisi['butce']>('/finans/gecerli-butce');
  const ayar = (await api.get<{ ayar: FinansHamVerisi['ayar'] }>('/finans/ayar')).ayar;
  const amortisman = (await api.get<{ aylar: FinansHamVerisi['amortisman'] }>('/finans/amortisman')).aylar;
  const kurOzeti = await api.get<FinansHamVerisi['kurOzeti']>('/finans/kur-ozeti');
  // Satın almanın siparişte girdiği ödeme planı (#1124); faturası bağlanınca listeden düşer, borç faturadadır.
  const beklenenOdemeler = (await api.get<{ odemeler: FinansHamVerisi['beklenenOdemeler'] }>('/finans/beklenen-odemeler')).odemeler;
  // Şirket adının esası Sistem Ayarları > Firma adı'dır (1942 a); boşsa null, Finans kendi ayarındaki adı gösterir.
  const sirketAdi = (await api.get<KurumCevabi>('/kurum')).ad.trim() || null;
  return { ...(listeler as unknown as Pick<FinansHamVerisi, ListeAdi>), butce, ayar, amortisman, kurOzeti, beklenenOdemeler, sirketAdi };
}

// Logo'dan okunan, finansa girilmemiş alış faturaları (yetki finans.oku). Yapılacaklar'daki sayı ile Logo uyumu'ndaki liste aynı cevaptır; anahtarı
// 'finans' ile başladığı için kayıttan sonra yeniden okunur.
export const useBekleyenAlislar = (acik: boolean) => useQuery({
  queryKey: ['finans', 'logo-uyum', 'bekleyen-alis'], enabled: acik,
  queryFn: () => api.get<BekleyenAlisFaturalariCevabi>('/logo/bekleyen-alis-faturalari'),
});

// İptal edilen belge ve ödemeler ortak finans verisine girmez: analiz, bakiye ve toplamlar onları hiç görmez, yalnız Kayıtlar'ın süzgeci okur.
export type IptalKayitlari = Pick<FinansHamVerisi, 'belgeler' | 'odemeler'>;
export const useIptalKayitlari = (acik: boolean) => useQuery({
  queryKey: ['finans', 'iptal-edilenler'], enabled: acik,
  queryFn: async (): Promise<IptalKayitlari> => {
    const [belgeler, odemeler] = await Promise.all([tumu(LISTELER.belgeler, { yalnizIptal: 'true' }), tumu(LISTELER.odemeler, { yalnizIptal: 'true' })]);
    return { belgeler, odemeler } as IptalKayitlari;
  },
});

export interface FinansVerisi {
  ham: FinansHamVerisi;
  V: HazirVeri;
  motor: FinansMotoru;
}

// Ham veri sunucudan, hazır veri ve motor ondan türer; motor her yeni veride yeniden kurulur (analiz önbelleği motordadır).
export function finansiKur(ham: FinansHamVerisi, bugun?: string): FinansVerisi {
  const motor = finansMotoru(bugun);
  const V = verileriHazirla(ham, motor.bugun);
  durumKur(V, motor);
  return { ham, V, motor };
}

export function useFinansVerisi(etkin = true) {
  const sorgu = useQuery({ queryKey: FINANS_ANAHTARI, queryFn: finansVerisiOku, enabled: etkin });
  const kurulu = useMemo(() => (sorgu.data ? finansiKur(sorgu.data) : null), [sorgu.data]);
  return { ...sorgu, finans: kurulu };
}

// Komut tek uca gider; tekrar korumalı uçta istek kimliği formun açılışında üretilir (aynı formdan yeniden gönderim tek kayıt açar).
export async function komutGonder(k: Komut, istekKimligi?: string): Promise<unknown> {
  const [yontem, yol] = k.uc.split(' ') as ['POST', string];
  if (yontem !== 'POST') throw new Error(`Yazma komutu POST olmalı: ${k.uc}`);
  const adres = yolKur(yol, k.parametre ?? {});
  if (!k.tekrar) return api.post(adres, k.govde);
  return tekrarKorumaliGonder(
    (deneme) => api.post(adres, k.govde, { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) }),
    { istekKimligi: istekKimligi ?? yeniIstekKimligi() },
  );
}

// 3971: ikinci kişi eşiğine takılan komut. Sunucu hatanın ayrıntısında talebin türünü ve hedefini verir; gövde gönderilen
// komutun gövdesidir. Ekran bununla "Onay iste" penceresini açar (talep sunucuda aynı komutla açılır).
export type OnayTuru = OnayTalebi['tur'];
const ONAY_TURLERI: readonly OnayTuru[] = ['odeme', 'iptal', 'esitleme'];
export interface AyniGunOdemesi { onceTl: string; toplamTl: string }
export interface OnayIstegi { tur: OnayTuru; hedef: string; govde: Record<string, unknown>; ayniGun: AyniGunOdemesi | null }
export function onayIstegiCikar(hata: unknown, k: Komut): OnayIstegi | null {
  if (!(hata instanceof ApiHatasi)) return null;
  const ayrinti = hata.govde.ayrinti;
  const onay = ayrinti && typeof ayrinti === 'object' && 'onay' in ayrinti ? (ayrinti as { onay: unknown }).onay : null;
  if (!onay || typeof onay !== 'object') return null;
  const { tur, hedef, ayniGun } = onay as { tur?: unknown; hedef?: unknown; ayniGun?: AyniGunOdemesi | null };
  if (typeof hedef !== 'string' || !ONAY_TURLERI.some((t) => t === tur)) return null;
  const govde = k.govde && typeof k.govde === 'object' ? (k.govde as Record<string, unknown>) : {};
  return { tur: tur as OnayTuru, hedef, govde, ayniGun: ayniGun ?? null };
}
// Sağlayıcı yoksa (testler, finans dışı ekran) eşik hatası yalnız formun iletisi olarak kalır.
export const OnayIstegiBaglami = createContext<((istek: OnayIstegi) => void) | null>(null);

// Sunucunun kaydetmeden önce sorduğu uyarılar (aynı fatura, kur sapması). Kişi "Yine de kaydet" derse aynı komut onaylanan uyarılarla yeniden
// gider; arada yeni uyarı çıkarsa o da sorulur. Vazgeçilirse ya da soracak sağlayıcı yoksa hata formda kalır.
export type UyariSor = (uyarilar: readonly KayitUyarisi[]) => Promise<boolean>;
export const UyariBaglami = createContext<UyariSor | null>(null);
function uyarilariCikar(hata: unknown): KayitUyarisi[] {
  const ayrinti = hata instanceof ApiHatasi ? hata.govde.ayrinti : null;
  const uyarilar = ayrinti && typeof ayrinti === 'object' && 'uyarilar' in ayrinti ? ayrinti.uyarilar : null;
  return Array.isArray(uyarilar) ? uyarilar as KayitUyarisi[] : [];
}
// 5001: "Ödendi" denirken firmanın kayıtlı faturası varsa kişi onu seçer (bağlanır, kalanı ödenir) ya da ayrı gider der. null: vazgeçti.
export type FaturaSec = (adaylar: readonly DuzenliFaturaAdayi[], odenen: OdenenDuzenli | null) => Promise<DuzenliFaturaAdayi | 'ayri' | null>;
export const FaturaSecBaglami = createContext<FaturaSec | null>(null);
const DUZENLI_ODENDI_UCU = 'POST /finans/duzenli-odemeler/:id/odendi';
function faturaAdaylari(hata: unknown, k: Komut): DuzenliFaturaAdayi[] {
  const ayrinti = k.uc === DUZENLI_ODENDI_UCU && hata instanceof ApiHatasi ? hata.govde.ayrinti : null;
  const adaylar = ayrinti && typeof ayrinti === 'object' && 'duzenliFaturalar' in ayrinti ? ayrinti.duzenliFaturalar : null;
  return Array.isArray(adaylar) ? adaylar as DuzenliFaturaAdayi[] : [];
}
export async function uyariliGonder(k: Komut, sor: UyariSor | null, istekKimligi?: string, faturaSec: FaturaSec | null = null): Promise<{ sonuc: unknown } | { hata: unknown; komut: Komut }> {
  const onaylanan: string[] = [];
  let komut = k;
  for (;;) {
    try {
      return { sonuc: await komutGonder(komut, istekKimligi) };
    } catch (hata) {
      const yeni = uyarilariCikar(hata).filter((u) => !onaylanan.includes(u.anahtar));
      const adaylar = faturaAdaylari(hata, k);
      if (yeni.length > 0 && adaylar.length > 0 && faturaSec !== null) {
        const secim = await faturaSec(adaylar, k.odenen ?? null);
        if (secim === null) return { hata, komut };
        if (secim !== 'ayri') {
          k = { ...k, govde: { ...(k.govde as Record<string, unknown>), fatura: { id: secim.id, kalan: Number(secim.kalan) } } };
          komut = k;
          continue;
        }
      } else if (yeni.length === 0 || sor === null || !await sor(yeni)) return { hata, komut };
      onaylanan.push(...yeni.map((u) => u.anahtar));
      komut = { ...k, govde: { ...(k.govde as Record<string, unknown>), onaylananUyarilar: [...onaylanan] } };
    }
  }
}

// Komutlar sırayla gider (kredi taksiti anapara ve faiz iki belgedir); sonunda finans verisi yeniden okunur.
export function useFinansKomutu() {
  const istemci = useQueryClient();
  const onayIste = useContext(OnayIstegiBaglami);
  const uyariSor = useContext(UyariBaglami);
  const faturaSec = useContext(FaturaSecBaglami);
  return useMutation({
    mutationFn: async ({ komutlar, istekKimligi }: { komutlar: readonly Komut[]; istekKimligi?: string }) => {
      const sonuclar: unknown[] = [];
      for (const [i, k] of komutlar.entries()) {
        const c = await uyariliGonder(k, uyariSor, i === 0 ? istekKimligi : undefined, faturaSec);
        if ('hata' in c) {
          const istek = onayIstegiCikar(c.hata, c.komut);
          if (istek && onayIste) onayIste(istek);
          throw c.hata;
        }
        sonuclar.push(c.sonuc);
      }
      return sonuclar;
    },
    onSettled: () => istemci.invalidateQueries({ queryKey: ['finans'] }),
  });
}

export const satisSiparisleriOku = (firmaId: number): Promise<SatisSiparisleriCevabi> =>
  api.get<SatisSiparisleriCevabi>(yolKur('/finans/satis-siparisleri', {}, { firmaId }));
export const satisSevkleriOku = (siparisId: number): Promise<SatisSevkleriCevabi> =>
  api.get<SatisSevkleriCevabi>(yolKur('/finans/satis-sevkleri', {}, { siparisId }));

// Ekran yalnız gizler; asıl denetim uçtadır. Firma kapsamı (yalnız musteri-tedarikci.oku) rakam görmez.
export interface FinansYetkisi {
  oku: boolean;
  yaz: boolean;
  // Finans yönetimi sekiz eyleme bölündü (3165 a); her düğme kendi eylemine bakar, asıl denetim uçtadır.
  iptal: boolean;
  cekYonet: boolean;
  hesapYonet: boolean;
  oranYaz: boolean;
  sabitKiymet: boolean;
  maliyetYaz: boolean;
  duzenliOdeme: boolean;
  ayar: boolean;
  kurYaz: boolean;
  firmaOku: boolean;
  firmaYaz: boolean;
  beyanYaz: boolean;
  butceYaz: boolean;
  butceOnayla: boolean;
  donemAc: boolean;
}
export function yetkiHesapla(y: Pick<Yetki, 'var'>): FinansYetkisi {
  return {
    oku: y.var('finans.oku'), yaz: y.var('finans.yaz'), iptal: y.var('finans.iptal'), cekYonet: y.var('finans.cek-yonet'), hesapYonet: y.var('finans.hesap-yonet'),
    oranYaz: y.var('finans.oran-yaz'), sabitKiymet: y.var('finans.sabit-kiymet'), maliyetYaz: y.var('finans.maliyet-yaz'),
    duzenliOdeme: y.var('finans.duzenli-odeme'), ayar: y.var('finans.ayar'), kurYaz: y.var('finans.kur-yaz'),
    firmaOku: y.var('musteri-tedarikci.oku'), firmaYaz: y.var('musteri-tedarikci.yaz'), beyanYaz: y.var('finans.beyan-yaz'),
    butceYaz: y.var('finans.butce-yaz'), butceOnayla: y.var('finans.butce-onayla'), donemAc: y.var('finans.donem-ac'),
  };
}
export function useFinansYetkisi(): FinansYetkisi {
  return yetkiHesapla(useYetki());
}
