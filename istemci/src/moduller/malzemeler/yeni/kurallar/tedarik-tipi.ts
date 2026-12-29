// Kartın tedarik tipi (`g.tedarik`): malzemenin hangi yollarla geldiği, birden çoğu birlikte seçilebilir (5459). Seçeneklerin tek yeri burasıdır.
// Önceden tek metin saklanıyordu; eski kart yeniden kaydedilmeden metin olarak kalır ve tek seçim gibi okunur.
import { MUSTERI_MALZEMESI, musteriMalzemesiMi, tedarikSecimi, yalnizMusteriMalzemesiMi } from '#paylasilan/tedarik-tipi.ts';

export { MUSTERI_MALZEMESI, musteriMalzemesiMi, tedarikSecimi, yalnizMusteriMalzemesiMi };
const DISARIDAN = ['Satın alma', MUSTERI_MALZEMESI] as const;
const URETILEN = ['Üretim', 'Fason üretim', ...DISARIDAN] as const;

// Tedarik tipi olmayan türde boş liste döner.
export function tedarikTipleri(tur: string | null | undefined): readonly string[] {
  if (tur === 'yarimamul' || tur === 'mamul') return URETILEN;
  return tur === 'hammadde' || tur === 'sarf' ? DISARIDAN : [];
}

// Listede olmayan kayıtlı değer de seçenek olarak görünür; görünmezse kişi kaldıramaz.
export function tedarikSecenekleri(tur: string | null | undefined, deger: unknown): string[] {
  const l = tedarikTipleri(tur);
  return [...l, ...tedarikSecimi(deger).filter((x) => !l.includes(x))];
}

// Yazılacak değer. Seçim kayıtlıyla aynıysa kayıtlı değer olduğu gibi döner (eski tek metin, seçim sırası), boşsa alan yazılmaz; yoksa
// seçip vazgeçen kişi onaylı karta içi boş değişiklik talebi gönderir.
export function tedarikYaz(secim: readonly string[], kayitli: unknown): unknown {
  const once = tedarikSecimi(kayitli);
  if (once.length === secim.length && secim.every((x) => once.includes(x))) return kayitli;
  return secim.length > 0 ? [...secim] : undefined;
}

const sade = (x: string): string => x.trim().toLocaleLowerCase('tr-TR');
// Excel hücresi: yazılışı farklı büyük küçük harf listedeki değere çekilir. Değişmeyen dosyayla
// kart "güncellenecek" görünmez (`tedarikYaz`).
export function tedarikOku(yazilan: readonly string[], tur: string, eski: unknown): { deger: unknown; listedeYok: string[] } {
  const liste = tedarikTipleri(tur);
  const yeni = [...new Set(yazilan.map((x) => liste.find((t) => sade(t) === sade(x)) ?? x))];
  return { deger: tedarikYaz(yeni, eski), listedeYok: yeni.filter((x) => !liste.includes(x)) };
}
