// 5682: kalite operasyonunun parçasını kontrol lotlarına bölme. Ekran lotları önerir ve toplamı yazarken söyler, sunucu aynı kuralla denetler.
export const AZAMI_KONTROL_LOTU = 50;
export const LOT_LISTESI_ILETILERI = {
  boy: 'Bir lottaki parça sayısı 2 ya da daha büyük tam sayı olmalı.',
  tekLot: 'Bu adetle tek lot oluşur; bölmek için lottaki parça sayısını küçültün.',
  cokLot: `Bir operasyon en çok ${String(AZAMI_KONTROL_LOTU)} kontrol lotuna bölünür; lottaki parça sayısını büyütün.`,
} as const;
export const lotToplamiIletisi = (toplam: number, adet: number): string =>
  `Lotların toplamı ${String(toplam)}, operasyonun adedi ${String(adet)}; ikisi eşit olmalı.`;
// Karar formu nedeni baştan yazar, sunucu aynı cümleyle geri çevirir.
export const lotParcasiGelmediIletisi = (eksik: number): string => `Bu lotun ${String(eksik)} parçası daha gelmedi; hepsi istasyona gelince karar verilir.`;

// Son lot kalanı alır. Tek parçalık lotun numunesi kendisidir ve ayrı lot olmasının anlamı yoktur: bir önceki lota eklenir.
export function lotlaraBol(adet: number, boy: number): { adetler: number[]; tekParcaEklendi: boolean } | { ihlal: string } {
  if (!Number.isInteger(boy) || boy < 2) return { ihlal: LOT_LISTESI_ILETILERI.boy };
  const tam = Math.floor(adet / boy), kalan = adet - tam * boy;
  const lotSayisi = tam + (kalan > 1 ? 1 : 0);
  if (lotSayisi < 2) return { ihlal: LOT_LISTESI_ILETILERI.tekLot };
  if (lotSayisi > AZAMI_KONTROL_LOTU) return { ihlal: LOT_LISTESI_ILETILERI.cokLot };
  const adetler = Array.from({ length: tam }, () => boy);
  if (kalan === 1) adetler[tam - 1] = boy + 1;
  else if (kalan > 1) adetler.push(kalan);
  return { adetler, tekParcaEklendi: kalan === 1 };
}

export function lotListesiIhlali(adetler: readonly number[], adet: number): string | null {
  if (adetler.some((a) => !Number.isInteger(a) || a < 2)) return LOT_LISTESI_ILETILERI.boy;
  if (adetler.length < 2) return LOT_LISTESI_ILETILERI.tekLot;
  if (adetler.length > AZAMI_KONTROL_LOTU) return LOT_LISTESI_ILETILERI.cokLot;
  const toplam = adetler.reduce((t, a) => t + a, 0);
  return toplam === adet ? null : lotToplamiIletisi(toplam, adet);
}
