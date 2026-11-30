// Ölçüm ve puan hesabı: sunucu kayıtta, ekran yazarken aynı sonucu verir (zod yok, istemci değer olarak ithal eder).

export type OlcumSonucu = 'KABUL' | 'RED';

// Ondalık virgül kabul edilir; sayı değilse null (sıfır uydurulmaz).
export function sayiOku(ham: string | null | undefined): number | null {
  if (ham === null || ham === undefined) return null;
  const temiz = ham.trim().replace(',', '.');
  if (temiz === '' || !/^[-+]?\d+(\.\d+)?$/.test(temiz)) return null;
  return Number(temiz);
}

// Tolerans dışı değer RED'dir. Alt ve üst tolerans nominale eklenen işaretli farktır (ör. -0,1 / +0,1); biri boşsa o yön sınırsızdır.
// Nominal ya da ölçülen yoksa sonuç yoktur.
export function olcumSonucu(nominal: string | null, alt: string | null, ust: string | null, olculen: string | null): OlcumSonucu | null {
  const n = sayiOku(nominal);
  const o = sayiOku(olculen);
  if (n === null || o === null) return null;
  const a = sayiOku(alt);
  const u = sayiOku(ust);
  if (a === null && u === null) return null;
  // Kayan nokta artığı sınırdaki değeri RED yapmasın.
  const pay = 1e-9;
  if (a !== null && o < n + a - pay) return 'RED';
  if (u !== null && o > n + u + pay) return 'RED';
  return 'KABUL';
}

// Tablonun satır başına sonucu; sütun türleri şablondan gelir, ölçüm tablosu değilse hepsi null.
export function satirSonuclari(
  sutunTurleri: readonly string[], satirlar: readonly (readonly string[])[],
): (OlcumSonucu | null)[] {
  const yer = (tur: string) => sutunTurleri.indexOf(tur);
  const [n, a, u, o] = [yer('nominal'), yer('alt-tolerans'), yer('ust-tolerans'), yer('olculen')];
  if (n < 0 || o < 0) return satirlar.map(() => null);
  const hucre = (s: readonly string[], i: number) => (i < 0 ? null : (s[i] ?? null));
  return satirlar.map((s) => olcumSonucu(hucre(s, n), hucre(s, a), hucre(s, u), hucre(s, o)));
}

// Ağırlıklı ortalama, ölçeğin içinde. Boş puan varsa null.
export function puanOrtalamasi(agirliklar: readonly number[], puanlar: readonly (number | null)[]): number | null {
  if (agirliklar.length === 0 || puanlar.length !== agirliklar.length || puanlar.some((p) => p === null)) return null;
  const toplamAgirlik = agirliklar.reduce((t, a) => t + a, 0);
  const toplam = agirliklar.reduce((t, a, i) => t + a * (puanlar[i] as number), 0);
  return Math.round((toplam / toplamAgirlik) * 100) / 100;
}

// Çoklu seçim tek metinde satır satır saklanır.
export const cokluAyir = (deger: string | null): string[] => (deger === null || deger === '' ? [] : deger.split('\n'));
export const cokluBirlestir = (secilen: readonly string[]): string | null => (secilen.length === 0 ? null : secilen.join('\n'));
