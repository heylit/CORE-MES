// Talimat videosu kesme ve işaretleme (3846 dilim 3). Asıl video değişmez: seçilen aralık, işaretleriyle birlikte tarayıcıda yeniden
// oynatılıp kaydedilir ve kopya adıma eklenir. Bu dosya saf hesaptır; koordinatlar videonun pikseli, zaman saniyedir.
import type { Isaret } from './resim.ts';

export type VideoIsaretTuru = 'ok' | 'daire' | 'yazi';
// İşaret bir zaman aralığında görünür (an'dan sure saniye); yeri videonun pikselidir.
export interface VideoIsareti { isaret: Isaret; an: number; sure: number }
export interface KesDurumu { bas: number; son: number; isaretler: VideoIsareti[] }

export const EN_KISA_KESIM_SN = 1;
export const VARSAYILAN_ISARET_SN = 3;
export const AZAMI_VIDEO_ISARETI = 20;
// Kopyanın uzun kenarı: kayıt tarayıcıda gerçek zamanlı yapılır; büyük tuval yavaş makinede kare kaçırır.
export const AZAMI_VIDEO_KENARI = 1280;

const yuvarla = (x: number) => Math.round(x * 10) / 10;

export const bosKesim = (sure: number): KesDurumu => ({ bas: 0, son: yuvarla(sure), isaretler: [] });

export function anYazi(sn: number): string {
  const t = Math.max(0, Math.floor(sn));
  return `${String(Math.floor(t / 60))}:${String(t % 60).padStart(2, '0')}`;
}

// Başlangıç ve bitiş videonun içinde kalır; aralık en az EN_KISA_KESIM_SN olur. Hata yoksa yeni durum döner.
export function basYaz(d: KesDurumu, an: number): KesDurumu | { hata: string } {
  const bas = yuvarla(Math.max(0, an));
  if (d.son - bas < EN_KISA_KESIM_SN) return { hata: `Başlangıç bitişten en az ${String(EN_KISA_KESIM_SN)} sn önce olmalı.` };
  return { ...d, bas };
}
export function sonYaz(d: KesDurumu, an: number, sure: number): KesDurumu | { hata: string } {
  const son = yuvarla(Math.min(sure, an));
  if (son - d.bas < EN_KISA_KESIM_SN) return { hata: `Bitiş başlangıçtan en az ${String(EN_KISA_KESIM_SN)} sn sonra olmalı.` };
  return { ...d, son };
}

export const kesimSuresi = (d: KesDurumu): number => yuvarla(d.son - d.bas);

// Kopya talimat videosu sınırına uymalı (en çok azamiSn); uymuyorsa neden.
export function kesimHatasi(d: KesDurumu, azamiSn: number): string | null {
  const s = kesimSuresi(d);
  if (s < EN_KISA_KESIM_SN) return `Kesilen bölüm en az ${String(EN_KISA_KESIM_SN)} sn olur.`;
  if (s > azamiSn) return `Kesilen bölüm ${anYazi(s)}; talimat videosu en çok ${anYazi(azamiSn)} olur. Başlangıç ya da bitişi yaklaştırın.`;
  return null;
}

export function videoIsaretiEkle(d: KesDurumu, isaret: Isaret, an: number): KesDurumu | { hata: string } {
  if (d.isaretler.length >= AZAMI_VIDEO_ISARETI) return { hata: `Bir videoda en çok ${String(AZAMI_VIDEO_ISARETI)} işaret olur.` };
  if (isaret.tur === 'yazi' && isaret.metin.trim() === '') return { hata: 'Yazı boş olamaz; önce kutuya yazın.' };
  if (an < d.bas || an >= d.son) return { hata: 'İşaret kesilen bölümün içinde olmalı; oynatıcıyı bölümün içine getirin.' };
  const sure = yuvarla(Math.min(VARSAYILAN_ISARET_SN, d.son - an));
  const temiz = isaret.tur === 'yazi' ? { ...isaret, metin: isaret.metin.trim().slice(0, 80) } : isaret;
  return { ...d, isaretler: [...d.isaretler, { isaret: temiz, an: yuvarla(an), sure }] };
}

export const videoIsaretiSil = (d: KesDurumu, sira: number): KesDurumu => ({ ...d, isaretler: d.isaretler.filter((_, i) => i !== sira) });

// O anda görünen işaretler (önizleme ve kayıt aynı kuralı kullanır).
export const gorunenIsaretler = (isaretler: readonly VideoIsareti[], an: number): Isaret[] =>
  isaretler.filter((i) => an >= i.an && an < i.an + i.sure).map((i) => i.isaret);

// Kesimden sonra bölüm dışında kalan işaretler düşer; kalanların süresi bölüme sığdırılır.
export function kesimeSigdir(d: KesDurumu): KesDurumu {
  return {
    ...d,
    isaretler: d.isaretler.filter((i) => i.an >= d.bas && i.an < d.son).map((i) => ({ ...i, sure: yuvarla(Math.min(i.sure, d.son - i.an)) })),
  };
}

export function kayitBoyutu(en: number, boy: number): { en: number; boy: number } {
  const o = Math.min(1, AZAMI_VIDEO_KENARI / Math.max(en, boy, 1));
  // MP4 kodlayıcıları çift boyut ister.
  const cift = (x: number) => Math.max(2, Math.round((x * o) / 2) * 2);
  return { en: cift(en), boy: cift(boy) };
}

export const degistiMi = (d: KesDurumu, sure: number): boolean => d.bas > 0 || d.son < yuvarla(sure) || d.isaretler.length > 0;
