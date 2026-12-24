// 4090 Envanter: takım ve aparat tek listede; satırdan teslim et (raftan) ve teslim al (kişiden ya da tezgâhtan).
import type { AcikTeslim, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import type { KutuphaneSatiri } from './kutuphane.ts';

export const APARAT_RAFI = 'Aparat';

// Aparat da Stok'taki aynı defterdedir; listede kendi rafında durur. Kütüphane kalemi yoktur, açılış ve sayım Aparat ekranındadır.
export const aparatSatiri = (t: TakimSatiri): KutuphaneSatiri => ({
  anahtar: `a:${String(t.kartKimlik)}`, raf: APARAT_RAFI, rafAnahtari: null, kimlik: null, ad: t.ad, kod: t.kod, takim: t, ornek: false,
});
export const aparatMi = (s: Pick<KutuphaneSatiri, 'raf'>): boolean => s.raf === APARAT_RAFI;

// Teslim et yalnız rafta adet varken ve kart aktifken; teslim al yalnız kişide ya da tezgâhta açık teslim varken.
export const teslimEdilir = (t: TakimSatiri | null): boolean => t !== null && t.kartDurumu === 'aktif' && (t.konumlar.raf ?? 0) > 0;

export const teslimAlinir = (t: TakimSatiri | null): boolean => t !== null && (t.konumlar.kisi ?? 0) + (t.konumlar.tezgah ?? 0) > 0;

// Bileme bekleyen ve bilemedeki adet birlikte; ikisi de yoksa null (sıfır uydurulmaz).
export const bilemede = (t: Pick<TakimSatiri, 'konumlar'>): number | null =>
  t.konumlar.bekler === null && t.konumlar.bileme === null ? null : (t.konumlar.bekler ?? 0) + (t.konumlar.bileme ?? 0);

// Kartın açık teslimleri; en eski önce (en uzun süredir dışarıda olan önce geri istenir).
export function kartTeslimleri(teslimler: readonly AcikTeslim[], kartKimlik: number): AcikTeslim[] {
  return teslimler.filter((t) => t.kartKimlik === kartKimlik)
    .sort((a, b) => (a.verildi ?? '9999').localeCompare(b.verildi ?? '9999'));
}

// "Ne zamandır": saat altı dakika, gün altı saat, sonrası gün. Zaman bilinmiyorsa null (uydurulmaz).
export function sureMetni(zaman: string | null, simdi: Date): string | null {
  if (zaman === null) return null;
  const dk = Math.max(0, Math.floor((simdi.getTime() - new Date(zaman).getTime()) / 60_000));
  if (dk < 60) return dk < 1 ? 'az önce' : `${String(dk)} dakikadır`;
  const sa = Math.floor(dk / 60);
  if (sa < 24) return `${String(sa)} saattir`;
  return `${String(Math.floor(sa / 24))} gündür`;
}

// Bir teslimin bu kadar gündür dışarıda olması dikkat ister (tezgâhta ya da kişide unutulmuş takım).
export const UZUN_TESLIM_GUN = 3;
export const uzunTeslim = (zaman: string | null, simdi: Date): boolean =>
  zaman !== null && simdi.getTime() - new Date(zaman).getTime() >= UZUN_TESLIM_GUN * 86_400_000;
