import type { MaliyetSatiri, MalzemeMaliyetSatiri } from '#paylasilan/sozlesme/finans.ts';

// aktif yalnız aktif listede olmayan kartta anlamlıdır: sınırı aşan aktif kart pasif görünmesin (Risk 2 N1).
export interface MalzemeKarti { anahtar: number; kod: string; ad: string | null; tur: string; birim: string | null; aktif?: boolean }

// Finans maliyeti girilmemiş kartın hesaplarda kullanılan fiyatı (Satın Alma kg fiyatı ya da son alış; 4675, 4897).
export type KullanilanFiyatlar = ReadonlyMap<number, NonNullable<MalzemeMaliyetSatiri['kullanilanFiyat']>>;

// 4106 (a): her aktif kart listededir, yürürlükte Standart rotası olan hariç (maliyeti rotadan hesaplanır, burada girilmez).
// Aktif listede olmayan maliyet kaybolmaz: kartı bulunursa pasif olarak, bulunamazsa kodsuz "Kayıt bulunamadı" ile gelir.
// Sıra: aktifler önce, sonra koda göre.
export function malzemeMaliyetListesi(
  aktifler: readonly MalzemeKarti[], rotali: ReadonlySet<number>, maliyetler: readonly MaliyetSatiri[], digerleri: ReadonlyMap<number, MalzemeKarti>,
  fiyatlar: KullanilanFiyatlar,
): MalzemeMaliyetSatiri[] {
  const harita = new Map(maliyetler.map((m) => [m.anahtar, m]));
  const gorulen = new Set<number>();
  const satirlar: MalzemeMaliyetSatiri[] = [];
  for (const k of aktifler) {
    gorulen.add(k.anahtar);
    if (rotali.has(k.anahtar)) continue;
    const maliyet = harita.get(k.anahtar) ?? null;
    satirlar.push({ ...k, aktif: true, maliyet, kullanilanFiyat: maliyet === null ? fiyatlar.get(k.anahtar) ?? null : null });
  }
  for (const m of maliyetler) {
    if (gorulen.has(m.anahtar)) continue;
    const k = digerleri.get(m.anahtar);
    satirlar.push(k ? { ...k, aktif: k.aktif ?? false, maliyet: m, kullanilanFiyat: null } : { anahtar: m.anahtar, kod: null, ad: 'Kayıt bulunamadı', tur: null, birim: null, aktif: false, maliyet: m, kullanilanFiyat: null });
  }
  return satirlar.sort((a, b) => Number(b.aktif) - Number(a.aktif) || (a.kod ?? '').localeCompare(b.kod ?? '', 'tr') || a.anahtar - b.anahtar);
}
