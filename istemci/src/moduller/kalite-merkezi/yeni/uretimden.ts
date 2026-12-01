// 4060: form iş emri ya da sipariş seçilince üretimden gelen bilgiyle dolar. Yalnız boş alan ya da önceki emirden dolan alan
// değişir; kullanıcının yazdığı değer ezilmez.
import type { FormVerisi, KmAlan } from './AdimliForm.tsx';
import type { Emir } from './tipler.ts';

export type EmirAlani = 'no' | 'parcaNo' | 'parcaAdi' | 'miktar' | 'musteri' | 'tedarikci' | 'proje';

// Alan adı kalıbı aynı olan formlarda eşleme kendiliğinden; başka anlamı olan alan (NCR'de etkilenen miktar) eşlenmez.
const VARSAYILAN: Readonly<Record<string, EmirAlani>> = { emir: 'no', parcaNo: 'parcaNo', parcaAdi: 'parcaAdi', proje: 'proje', tedarikci: 'tedarikci', musteri: 'musteri' };

export const emirAlaniOf = (a: KmAlan): EmirAlani | undefined => a.emirden ?? VARSAYILAN[a.k];

// Form şablonlarında (Formlar) alan adı serbesttir: parça ve müşteri alanı etiketinden tanınır.
const ETIKET_ESLEME: ReadonlyArray<readonly [RegExp, EmirAlani]> = [
  // "Parça adedi" parça adı değildir. Müşteri yalnız kendi başına ya da adı/unvanıyla eşleşir: "Müşteri talebi", "Müşteri notu",
  // "Müşteri temsilcisi", "Müşteri şikayet no" gibi alanlar müşteri adıyla dolmaz.
  [/parça no|parça numarası/u, 'parcaNo'], [/parça (?:ad[ıi]|[iı]sm[iı])(?!\p{L})/u, 'parcaAdi'],
  [/(?<!\p{L})müşteri(?:\s+(?:ad[ıi]|unvan[ıi]))?\s*(?:$|[:*(/-])/u, 'musteri'], [/proje/u, 'proje'],
];
// Etiket Türkçe kurallarıyla küçültülür: "MÜŞTERİ" ve "Parça İsmi" de tanınır (JS'in /i bayrağı İ ile i'yi eşlemez).
export const emirAlaniEtiketten = (etiket: string): EmirAlani | undefined => {
  const kucuk = etiket.toLocaleLowerCase('tr').trim();
  return ETIKET_ESLEME.find(([r]) => r.test(kucuk))?.[1];
};

export const emirSecimAlani = (alanlar: readonly KmAlan[]): KmAlan | undefined => alanlar.find((a) => emirAlaniOf(a) === 'no');

export function emirDegeri(e: Emir, k: EmirAlani): unknown {
  if (k === 'musteri') return e.musteri || (e.tip === 'Müşteri siparişi' ? e.firmaAd ?? '' : '');
  if (k === 'miktar') return e.miktar ?? null;
  return e[k] ?? '';
}

const bos = (v: unknown): boolean => (Array.isArray(v) ? v.length === 0 : String(v ?? '').trim() === '');

export function emirBul(emirler: readonly Emir[], no: unknown): Emir | undefined {
  const n = String(no ?? '').trim();
  return n ? emirler.find((e) => e.no === n) : undefined;
}

// Dönen `degisen` forma yazılır; `dolan` "emirden" işaretli alanlardır. Önceki emirden dolan alan yeni emirle güncellenir; yeni emirde
// karşılığı yoksa boşaltılır (başka parçanın adı kayıtta kalmasın).
export function emirdenDoldur(alanlar: readonly KmAlan[], d: FormVerisi, e: Emir | undefined, oncekiDolan: ReadonlySet<string>): { degisen: FormVerisi; dolan: Set<string> } {
  const degisen: FormVerisi = {};
  const dolan = new Set<string>();
  for (const a of alanlar) {
    const k = emirAlaniOf(a);
    if (!k || k === 'no') continue;
    const onceki = oncekiDolan.has(a.k);
    if (!bos(d[a.k]) && !onceki) continue;
    const v = e ? emirDegeri(e, k) : '';
    const gecerli = !bos(v) && !(a.tur === 'secim' && a.secenekler && !a.secenekler.some((s) => String(Array.isArray(s) ? s[0] : s) === String(v)));
    if (gecerli) { degisen[a.k] = v; dolan.add(a.k); } else if (onceki) degisen[a.k] = '';
  }
  return { degisen, dolan };
}

export function emirOzeti(e: Emir): string {
  return [e.tip, e.parcaNo && `${e.parcaNo}${e.parcaAdi ? ` ${e.parcaAdi}` : ''}`, e.miktar != null && `${e.miktar} adet`, e.musteri || e.firmaAd]
    .filter((x): x is string => typeof x === 'string' && x !== '').join(' · ');
}
