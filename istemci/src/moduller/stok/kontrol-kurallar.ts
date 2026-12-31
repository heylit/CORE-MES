import type { TeslimAlGovdesi, TeslimYeri } from '#paylasilan/sozlesme/stok.ts';

// Kontrol kutusunun saf kuralları (4843). `imza`, kişinin gördüğü sayı ve yer dışında komutu değiştiren bilgidir (gelen teslimin miktarı gibi).
// `uyari`: not uyarı renginde yazar. `engel`: satır bu hâliyle yazılamaz; nedeni satırda yazar, onay kapanır.
// `hatali`: alınan hatalı parçadır; kutu, konduğu karantina alanını da sorar (5349).
// `bolunmez`: adın başındaki lot no; dar kutuda ortasından bölünmez.
// `hedefYer`: `nereye`nin kendisi; yer etiketi okutulunca satırı bu onaylar. Yer seçilmediyse null.
export interface KontrolSatiri { anahtar: string; ad: string; is: string | null; miktar: string; nereden: string; nereye: string; not?: string | null; imza?: string; engel?: string | null; uyari?: boolean; hedefYer?: TeslimYeri | null; hatali?: boolean; bolunmez?: string | undefined }
// `yaz` satırın kendi komutudur; kimlik kutu açılırken satıra verilir ve yeniden denemede değişmez, cevabı yitirilen yazı ikinci kez işlenmez.
// ek: kutunun kendisinde seçilen, yalnız `hatali` satıra verilir.
export type AlmaEki = Pick<TeslimAlGovdesi, 'karantinaKonumId'>;
export interface KontrolIsi extends KontrolSatiri { ekBilgi?: string | null; yaz: (kimlik: string, ek: AlmaEki) => Promise<unknown> }
export type KontrolFarki = { tur: 'yok' | 'degisti'; metin: string };

export function kontrolFarki(gosterilen: KontrolSatiri, guncel: readonly KontrolSatiri[]): KontrolFarki | null {
  const y = guncel.find((x) => x.anahtar === gosterilen.anahtar);
  if (y === undefined) return { tur: 'yok', metin: 'Artık bu listede değil: alınmış, geri çekilmiş ya da tamamlanmış. Kaydedilmedi.' };
  if (y.miktar !== gosterilen.miktar) return { tur: 'degisti', metin: `Sayı değişti: şimdi ${y.miktar}. Kaydedilmedi.` };
  if (y.nereden !== gosterilen.nereden || y.nereye !== gosterilen.nereye) return { tur: 'degisti', metin: `Yer değişti: ${y.nereden} → ${y.nereye}. Kaydedilmedi.` };
  return y.imza === gosterilen.imza ? null : { tur: 'degisti', metin: 'Bu kayıt değişti. Kaydedilmedi.' };
}
// Kontrol satırındaki iş: parça adı ve emir no; parça adı yoksa yalnız emir no, iş yoksa null.
export const isMetni = (x: { urunAd?: string | null | undefined; emirNo?: string | null | undefined }): string | null =>
  [x.urunAd, x.emirNo].filter(Boolean).join(' · ') || null;
