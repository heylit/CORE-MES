// Kartın tedarik tipi (`g.tedarik`): malzemenin hangi yollarla geldiği, birden çoğu birlikte seçilebilir (5459). Seçeneklerin tek yeri burasıdır.
// Önceden tek metin saklanıyordu; eski kart yeniden kaydedilmeden metin olarak kalır ve tek seçim gibi okunur.
export const MUSTERI_MALZEMESI = 'Müşteri malzemesi';
const DISARIDAN = ['Satın alma', MUSTERI_MALZEMESI] as const;
const URETILEN = ['Üretim', 'Fason üretim', ...DISARIDAN] as const;

// Tedarik tipi olmayan türde boş liste döner.
export function tedarikTipleri(tur: string | null | undefined): readonly string[] {
  if (tur === 'yarimamul' || tur === 'mamul') return URETILEN;
  return tur === 'hammadde' || tur === 'sarf' ? DISARIDAN : [];
}

export function tedarikSecimi(deger: unknown): string[] {
  const l: unknown[] = Array.isArray(deger) ? deger : [deger];
  return l.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
}

// Listede olmayan kayıtlı değer de seçenek olarak görünür; görünmezse kişi kaldıramaz.
export function tedarikSecenekleri(tur: string | null | undefined, deger: unknown): string[] {
  const l = tedarikTipleri(tur);
  return [...l, ...tedarikSecimi(deger).filter((x) => !l.includes(x))];
}

const sade = (x: string): string => x.trim().toLocaleLowerCase('tr-TR');
// Excel hücresi: yazılışı farklı büyük küçük harf listedeki değere çekilir. Seçim aynı kaldıysa kartın kendi değeri döner; eski tek metinli
// kart değişmeyen bir dosyayla "güncellenecek" görünmez.
export function tedarikOku(yazilan: readonly string[], tur: string, eski: unknown): { deger: unknown; listedeYok: string[] } {
  const liste = tedarikTipleri(tur);
  const yeni = [...new Set(yazilan.map((x) => liste.find((t) => sade(t) === sade(x)) ?? x))];
  const once = tedarikSecimi(eski);
  const ayni = once.length === yeni.length && yeni.every((x) => once.includes(x));
  return { deger: ayni && eski !== undefined ? eski : yeni, listedeYok: yeni.filter((x) => !liste.includes(x)) };
}
