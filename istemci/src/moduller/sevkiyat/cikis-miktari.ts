// 4935: depo çıkışında yazılan miktar. Kalemdekinden az olabilir; adetle sayılan tam sayıdır, öteki birim stoğun duyarlığı kadar (üç
// ondalık). Kural sunucudakiyle aynıdır (stok: siparisDepoCikisi, urunDepoCikisi); burada yalnız yazarken söylenir.
// Liste görünümü bir ondalığa yuvarlar; yazılan ve kalan miktar olduğu gibi söylenir.
const UC_ONDALIK = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
export const tamMiktar = (miktar: number, birim: string | null): string => `${UC_ONDALIK.format(miktar)} ${birim?.trim() || 'adet'}`;
export const adetleSayilir = (birim: string | null): boolean => (birim?.trim() || 'adet').toLocaleLowerCase('tr') === 'adet';
// Miktar alanının adı; birim yalnız adet değilse yazılır.
export const miktarEtiketi = (ad: string, birim: string | null): string => (adetleSayilir(birim) ? ad : `${ad} (${birim!.trim()})`);
// Alanın ilk değeri: binlik ayracı yazılmaz, ondalık virgüldür.
export const miktarGirdisi = (miktar: number): string => String(miktar).replace('.', ',');

export function cikisMiktariOku(metin: string, enCok: number, birim: string | null): { deger: number | null; hata: string | null } {
  const t = metin.trim();
  // Kalemin tamamı her zaman çıkar: birimi boş kartın kesirli kalemi de.
  if (t === miktarGirdisi(enCok)) return { deger: enCok, hata: null };
  if (adetleSayilir(birim)) {
    const n = /^\d+$/.test(t) ? Number(t) : 0;
    return n >= 1 && n <= enCok ? { deger: n, hata: null } : { deger: null, hata: `1 ile ${String(enCok)} arasında tam sayı yazın.` };
  }
  // "1.500" bin beş yüz mü bir buçuk mu belli değildir; noktadan sonra üç hane kabul edilmez, virgül istenir.
  if (/^\d+\.\d{3}$/.test(t)) return { deger: null, hata: 'Binlik ayracı yazmayın; ondalık için virgül kullanın.' };
  const n = /^\d+(?:[.,]\d{1,3})?$/.test(t) ? Number(t.replace(',', '.')) : 0;
  return n > 0 && n <= enCok ? { deger: n, hata: null } : { deger: null, hata: `En çok ${tamMiktar(enCok, birim)}, en çok üç ondalıkla yazın.` };
}
// Pencerede görünen miktar gönderilir: kalem bu arada küçüldüyse sunucu reddeder. Stoğun duyarlığından ince miktar yalnız bütünüyle çıkar.
export const gonderilenMiktar = (deger: number): { adet: number } | Record<string, never> => (Math.round(deger * 1000) / 1000 === deger ? { adet: deger } : {});
// Yazılandan sonra kalemde kalan; yazılan okunamadıysa ya da kalan yoksa null.
export const cikistanKalan = (deger: number | null, enCok: number): number | null => {
  const kalan = deger === null ? 0 : Math.round((enCok - deger) * 1000) / 1000;
  return kalan > 0 ? kalan : null;
};
