import type { ComponentType } from 'react';
import { islemMi, type Islem } from '#paylasilan/islemler.ts';
import { acikModulDosyalari, maddeGorunurMu } from '#paylasilan/sayfalar.ts';
import type { Masaustu } from './ana-sayfa.ts';
import { SIMGELER, type SimgeAdi } from '../tasarim/simgeler.ts';

// Mini pano (istemci/src/moduller/<ad>/mini-pano.tsx): modülün işlerini altı sayıda toplayan widget. Modül yalnız içeriği verir; panel ve
// masaüstü penceresi kabuğundur. Veri yetkisi modülün ucundadır.
export interface MiniPano {
  // Tekil; küçük harf, rakam, tire.
  anahtar: string;
  // Küçük önce gelir; eşitte anahtar sırası.
  sira: number;
  baslik: string;
  simge: SimgeAdi;
  islem: Islem;
  // Menü maddesindeki gibi: işlem ya da listedekilerden biri panoyu gösterir.
  veya?: readonly Islem[];
  // Verilirse bunlardan biri de aranır: okuduğu uç yalnız bu işlemlerle cevap veriyorsa.
  gerekBiri?: readonly Islem[];
  // Hesabı ağır uç: seyrek yenilenir.
  seyrek?: true;
  // Ana sayfa kaynağındaki gibi; verilmezse hayir.
  masaustu?: Masaustu;
  ekran: ComponentType;
  // Şeritte ve küçük masaüstü penceresinde duran tek sayısı; verilmezse pano oraya çıkmaz.
  serit?: ComponentType;
}

// Masaüstü widget'ının canlı akışı (aynı dosyada `akislar`): makine, iş ya da sipariş başına bir satır ve zaman çubukları. Pencere herkesin
// göreceği yerdedir: satırda kişi, firma ve parça adı ile elle yazılmış neden bulunmaz.
export type AkisTonu = 'dikkat' | 'uyari' | 'olagan' | 'iyi' | 'sonuk';
export interface AkisCubugu {
  tur: 'suren' | 'sirada' | 'gec' | 'duran';
  // An, milisaniye.
  bas: number;
  son: number;
  yazi: string;
  // Yazı bir kayıt numarasıdır: çubuğa sığmazsa yalnız ayırt eden son parçası yazılır.
  no?: true;
  // Yüzde; bilinmiyorsa null, dolu gösterilmez.
  oran: number | null;
}
export interface AkisSatiri {
  // İşi de taşır: seçili satırın işi bitince seçim düşer.
  anahtar: string;
  ad: string;
  alt: string;
  ton: AkisTonu;
  simge: SimgeAdi;
  cubuklar: readonly AkisCubugu[];
  // Satır üst karta geçince.
  baslik: string;
  not: string | null;
  sayi: { sayi: string; birim: string } | null;
  oran: number | null;
  yol: string;
  // Kartın düğmesi: yolun ne açtığını söyler.
  dugme: string;
}
export interface AkisVerisi {
  satirlar: readonly AkisSatiri[];
  bas: number;
  son: number;
  simdi: number;
  // Yazı anın üstüne ortalanır; gün adı bu yüzden günün ortasına konur.
  isaretler: readonly { an: number; yazi: string }[];
  // Satır yokken yazılan.
  bos: string;
}
export interface Akis {
  anahtar: string;
  sira: number;
  baslik: string;
  simge: SimgeAdi;
  islem: Islem;
  veya?: readonly Islem[];
  gerekBiri?: readonly Islem[];
  seyrek?: true;
  // Diziliminde bu widget'lardan biri olan kişide pencere bu bölümle açılır; ötekinde sayılarla.
  widgetlar: readonly string[];
  // Çizmez, veriyi bildirir: undefined okunuyor, null alınamadı. saat: bildirenin saati, dakikada bir ilerler.
  ekran: ComponentType<AkisOzellikleri>;
}
export interface AkisOzellikleri { saat: number; bildir: (veri: AkisVerisi | null | undefined) => void }

const ANAHTAR_BICIMI = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// dosyalar: glob çıktısı (dosya yolu -> modül). Hata açılışta, dosyayı söyleyerek: yanlış bildirilen pano sessizce düşmesin.
function topla<T extends Pick<MiniPano, 'anahtar' | 'sira' | 'baslik' | 'simge' | 'islem' | 'veya' | 'gerekBiri'> & { ekran: unknown }>(dosyalar: Record<string, unknown>, dizi: (modul: unknown, dosya: string) => readonly T[]): T[] {
  const sahip = new Map<string, string>();
  const toplam: T[] = [];
  for (const dosya of Object.keys(dosyalar).sort()) {
    for (const p of dizi(dosyalar[dosya], dosya)) {
      if (!ANAHTAR_BICIMI.test(p.anahtar)) throw new Error(`Mini pano anahtarı biçime uymuyor: "${p.anahtar}" (${dosya})`);
      if (!Number.isFinite(p.sira)) throw new Error(`Mini pano sırası sayı değil: ${p.anahtar} (${dosya})`);
      if (p.baslik.trim() === '' || !(p.simge in SIMGELER)) throw new Error(`Mini panonun başlığı ya da simgesi eksik: ${p.anahtar} (${dosya})`);
      for (const i of [p.islem, ...(p.veya ?? []), ...(p.gerekBiri ?? [])]) {
        if (!islemMi(i)) throw new Error(`Mini panonun işlemi kayıtlı değil: ${String(i)} (${p.anahtar}, ${dosya})`);
      }
      if (typeof p.ekran !== 'function' && (typeof p.ekran !== 'object' || p.ekran === null)) {
        throw new Error(`Mini panonun bileşeni yok: ${p.anahtar} (${dosya})`);
      }
      const onceki = sahip.get(p.anahtar);
      if (onceki !== undefined) throw new Error(`Aynı anahtarla iki mini pano verildi: ${p.anahtar} (${onceki}, ${dosya})`);
      sahip.set(p.anahtar, dosya);
      toplam.push(p);
    }
  }
  return toplam;
}

export const miniPanolariTopla = (dosyalar: Record<string, unknown>): MiniPano[] => topla(dosyalar, (modul, dosya) => {
  const { miniPanolar: l } = modul as { miniPanolar?: unknown };
  if (!Array.isArray(l)) throw new Error(`Modül mini pano dizisi vermiyor (export const miniPanolar): ${dosya}`);
  return l as MiniPano[];
});
export const akislariTopla = (dosyalar: Record<string, unknown>): Akis[] => topla(dosyalar, (modul) => (modul as { akislar?: readonly Akis[] }).akislar ?? []);

export function gorunenMiniPanolar<T extends Pick<MiniPano, 'anahtar' | 'sira' | 'islem' | 'veya' | 'gerekBiri'>>(panolar: readonly T[], islemler: readonly string[]): T[] {
  return panolar
    .filter((p) => maddeGorunurMu({ islem: p.islem, veya: p.veya }, islemler) && (p.gerekBiri?.some((i) => islemler.includes(i)) ?? true))
    .sort((a, b) => a.sira - b.sira || a.anahtar.localeCompare(b.anahtar));
}

const dosyalar = acikModulDosyalari(import.meta.glob(['../../moduller/*/mini-pano.tsx', '!../../moduller/portal/**', '!../../moduller/mesaj/**'], { eager: true }));
export const miniPanolar: readonly MiniPano[] = miniPanolariTopla(dosyalar);
export const akislar: readonly Akis[] = akislariTopla(dosyalar);
