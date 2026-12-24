import type { LogoHazirlikCevabi, LogoYardimciBaglantiHatasi } from './sozlesme/logo.ts';
import { tesisSaati } from './tesis-zamani.ts';

// Logo yardımcısının son "oturum açılamadı" hatası ekranda tek biçimde yazılır (Logo hazırlık ve bağlantı izleme). Saat tesis saatidir ve
// ekranların öteki saatleri gibi "GG.AA.YYYY SS:DD" yazılır. Cümle sonu noktaları kırpılır: ayraçla eklenen parça çift nokta üretmez.
const sonNoktasiz = (metin: string): string => metin.trim().replace(/[.\s]+$/, '');
const ekranSaati = (an: Date): string => {
  const [tarih, saat] = tesisSaati(an).split(' ') as [string, string];
  const [yil, ay, gun] = tarih.split('-') as [string, string, string];
  return `${gun}.${ay}.${yil} ${saat}`;
};

// 4092: Logo kullanıcı lisansı dolu. Okuma yardımcıda SQL'ledir, yazma Logo Objects oturumuyla (araclar/logo-yardimcisi SqlOkuma.cs, ComLogo.cs):
// lisans dolu iken okuma sürer, yalnız yazma bekler. Kaynağı olan tek kod -93'tür (ComLogo.cs, Testler.cs örneği); eski yardımcı kod göndermez,
// Logo'nun metni tanınır. Başka lisans kodu çıkarsa listeye eklenir.
export const LISANS_DOLU_BASLIGI = 'Logo lisansı dolu';
export const LISANS_DOLU_ILETISI = "Logo'da boş kullanıcı lisansı yok; okuma sürüyor, yazmalar bekliyor. Bir Logo oturumu kapanınca kendiliğinden gönderilir.";
const LISANS_DOLU_KODLARI: ReadonlySet<number> = new Set([-93]);
const LISANS_DOLU_METNI = /\[code=-93\]|kullan[ıi]c[ıi] say[ıi]s[ıi] limiti/iu;
export const lisansDoluMetniMi = (metin: string | null | undefined): boolean => typeof metin === 'string' && LISANS_DOLU_METNI.test(metin);
export const lisansDoluMu = (h: { kod: number | null; ileti?: string | null }): boolean =>
  (h.kod !== null && LISANS_DOLU_KODLARI.has(h.kod)) || lisansDoluMetniMi(h.ileti);

export interface BaglantiHatasiMetni {
  // "25.11.2026 12:14 · UserLogin · kod -93"
  baslik: string;
  // Anlaşılır açıklama; yoksa Logo'nun metni; ikisi de yoksa boş.
  ayrinti: string;
  // "hh:mm"; yardımcı bekleme bildirmediyse null.
  yenidenDeneme: string | null;
  // Yeniden deneme saati geçtiyse true: hata eski olabilir, yeni deneme sonucu henüz görülmedi.
  gecti: boolean;
}

export function baglantiHatasiMetni(h: LogoYardimciBaglantiHatasi, simdi: Date = new Date()): BaglantiHatasiMetni {
  const parcalar = [ekranSaati(new Date(h.zaman)), h.adim ?? 'adım bilinmiyor', h.kod === null ? 'kod okunamadı' : `kod ${h.kod}`];
  const deneme = h.yenidenDeneme === null ? null : new Date(h.yenidenDeneme);
  return {
    baslik: parcalar.join(' · '),
    ayrinti: sonNoktasiz(h.aciklama ?? h.ileti ?? ''),
    yenidenDeneme: deneme === null ? null : tesisSaati(deneme).slice(11),
    gecti: deneme !== null && deneme.getTime() <= simdi.getTime(),
  };
}

// Üç satır: ne oluyor, neden, teknik ayrıntı (yönetici ekranı: adım, kod ve Logo'nun kendi metni kalır).
export interface HataSatirlari {
  ozet: string;
  neden: string | null;
  teknik: string;
}

export function baglantiHatasiSatirlari(h: LogoYardimciBaglantiHatasi, ozet: string, simdi: Date = new Date()): HataSatirlari {
  const m = baglantiHatasiMetni(h, simdi);
  const logoMetni = h.aciklama !== null && h.ileti !== null ? ` · Logo: ${sonNoktasiz(h.ileti)}` : '';
  const deneme = m.yenidenDeneme === null ? '' : ` · Yeniden deneme: ${m.yenidenDeneme}${m.gecti ? ' (zamanı geçti; yeni deneme sonucu bekleniyor)' : ''}`;
  return { ozet, neden: m.ayrinti === '' ? null : m.ayrinti, teknik: `${m.baslik}${logoMetni}${deneme}` };
}

// Son 15 dakikada yazmadan 503 gelmişse hazırlık kutusunda ve bağlantı izlemenin üstünde görünen uyarı. Okumaların çalışması bunu gizlemez.
export const yazilamiyorSatirlari = (h: LogoYardimciBaglantiHatasi, simdi: Date = new Date()): HataSatirlari =>
  baglantiHatasiSatirlari(
    h, lisansDoluMu(h) ? `${LISANS_DOLU_BASLIGI}: okuma sürüyor, giden belgeler bekliyor.` : "Logo'ya yazılamıyor: oturum açılamıyor, giden belgeler bekliyor.", simdi,
  );

// Tek satır özet (günlük ve kontrol adımı iletisi).
export const baglantiHatasiOzeti = (h: LogoYardimciBaglantiHatasi, simdi: Date = new Date()): string => {
  const s = baglantiHatasiSatirlari(h, '', simdi);
  return `${s.neden === null ? '' : `${s.neden}. `}${s.teknik}`;
};

// 4092: bağlantı ve hazırlık ekranlarında yazma oturumunun tek satırı. Okuma ayrı yoldan (SQL) gittiği için ayrıca yazılır.
// Sıra: kapalı (bağlantı kapalı ya da köprü ayarı eksikken önceki açık oturum gösterilmez), lisans dolu, eski yardımcı, açılamıyor (son 15 dakikada yazmadan 503), açık (son başarılı yazma ya da oturum denemesi), bilinmiyor.
export type YazmaOturumuDurumu = 'kapali' | 'lisans-dolu' | 'eski-yardimci' | 'acilamiyor' | 'acik' | 'bilinmiyor';
export const OKUMA_SURUYOR = "Okuma (Logo'nun veritabanından) ayrıca sürer; lisanstan etkilenmez.";
export function yazmaOturumu(
  d: { baglanti: LogoHazirlikCevabi['baglanti']; yazilamiyor?: LogoYardimciBaglantiHatasi | null; yardimciEski: boolean; yazmaAcik?: string | null },
): { durum: YazmaOturumuDurumu; metin: string } {
  if (d.baglanti === 'kapali') return { durum: 'kapali', metin: 'kapalı (Logo bağlantısı kapalı)' };
  if (d.baglanti === 'ortam-degiskeni-yok') return { durum: 'kapali', metin: 'kapalı (köprü adresi ya da anahtarı eksik)' };
  const saat = (z: string): string => tesisSaati(new Date(z)).slice(11);
  const h = d.yazilamiyor ?? null;
  if (h !== null && lisansDoluMu(h)) return { durum: 'lisans-dolu', metin: `lisans dolu (son deneme ${saat(h.zaman)})` };
  if (d.yardimciEski) return { durum: 'eski-yardimci', metin: 'eski yardımcı (oturum durumunu bildirmiyor)' };
  if (h !== null) return { durum: 'acilamiyor', metin: `açılamıyor (son deneme ${saat(h.zaman)})` };
  if (d.yazmaAcik) return { durum: 'acik', metin: `açık (son ${saat(d.yazmaAcik)})` };
  return { durum: 'bilinmiyor', metin: 'henüz denenmedi' };
}
// Bağlantı kapalıyken okuma da yapılmaz; "okuma sürer" yazılmaz.
export const yazmaOturumuCumlesi = (o: ReturnType<typeof yazmaOturumu>): string => `${o.metin}.${o.durum === 'kapali' ? '' : ` ${OKUMA_SURUYOR}`}`;

// 4112: süren gönderim kesintisinin tek cümlesi (Bağlantı izleme ve sistem sağlığı uyarısı aynı metni kullanır).
export function gonderilemiyorMetni(d: { gun: number; sonUlasma: string | null; bekleyen: number }): string {
  const sure = d.gun >= 1 ? `${String(d.gun)} gündür` : 'bir günden uzun süredir';
  const son = d.sonUlasma === null ? 'giden kutularında hiç ulaşma yok' : `son ulaşma ${ekranSaati(new Date(d.sonUlasma))}`;
  return `Logo'ya ${sure} belge gönderilemiyor (${son}; bekleyen ${String(d.bekleyen)} belge).`;
}
