import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import type { BakiyeSatiri } from '#paylasilan/sozlesme/stok.ts';

// Gözdeki stokta arama (4690): depocu elindeki malı adıyla, lotuyla ya da etiketini okutarak bulur. Her sözcük ad ya da partide
// geçmelidir; büyük-küçük harf ve Türkçe harf ayrılmaz ("celik" Çelik'i bulur). Boş arama bütün satırları bırakır.
const sade = (x: string): string => x.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

type Aranan = Pick<BakiyeSatiri, 'malzemeId' | 'malzemeAd' | 'partiEtiketi'>;
export function gozdekiStokAra<S extends Aranan>(satirlar: readonly S[], metin: string): S[] {
  const kod = kodTuru(metin);
  if (kod.tur === 'malzeme') return satirlar.filter((b) => b.malzemeId === Number(kod.deger));
  const sozcukler = sade(kod.tur === 'lot' ? kod.deger : metin).split(/\s+/).filter(Boolean);
  return satirlar.filter((b) => {
    const alan = sade(`${b.malzemeAd ?? `Kart ${b.malzemeId}`} ${b.partiEtiketi ?? 'Parti bilinmiyor'}`);
    return sozcukler.every((s) => alan.includes(s));
  });
}
