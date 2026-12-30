import type { AcikSiparisSatiri } from '#paylasilan/sozlesme/stok.ts';

// Mal kabulde tek kutu: depocu gelen malı sipariş no, malzeme, tedarikçi, emir ya da projeyle bulur. Her sözcük alanlardan birinde
// geçmelidir (sıra ve büyük-küçük harf önemsiz, Türkçe harfler doğru küçülür). Boş arama bütün satırları bırakır.
// Satırın kalem adı talepte yazılan addır, kartın stok kodunu taşımaz: kod ya da kart adıyla katalogda bulunan kartlar (kartlar) de eşleşir.
const kucuk = (x: string): string => x.toLocaleLowerCase('tr-TR');

export function aramaAlanlari(x: AcikSiparisSatiri): string[] {
  return [x.kalemAdi, x.hizmetAdi ?? '', x.tedarikciAdi, x.emirNo ?? '', x.projeAdi ?? '', x.siparisNo, x.talepNo, x.uygulananMalzeme?.kod ?? '', x.uygulananMalzeme?.ad ?? ''].filter((a) => a !== '');
}

export function acikSiparisAra(satirlar: readonly AcikSiparisSatiri[], metin: string, kartlar: ReadonlySet<number> = new Set()): AcikSiparisSatiri[] {
  const sozcukler = kucuk(metin).split(/\s+/).filter(Boolean);
  if (sozcukler.length === 0) return [...satirlar];
  return satirlar.filter((x) => {
    if (x.malzemeId !== null && kartlar.has(x.malzemeId)) return true;
    if (x.uygulananMalzeme && kartlar.has(x.uygulananMalzeme.no)) return true;
    const alanlar = aramaAlanlari(x).map(kucuk);
    return sozcukler.every((s) => alanlar.some((a) => a.includes(s)));
  });
}
