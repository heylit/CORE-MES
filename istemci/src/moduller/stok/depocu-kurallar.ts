import type { GoturulecekIstek, OkutCozCevabi, SepetSatiri } from '#paylasilan/sozlesme/stok.ts';
import { fasonaGidecekIletisi } from './fason-isi-kurallar.ts';
import { tasinanSayi, type Sayilan } from './teslim-onayi-kurallar.ts';

// İstasyonu olmayan istek kişinin eline verilir.
const kisiyeMi = (i: GoturulecekIstek): boolean => i.istasyonId === null;
// Depocunun iki listesinden Götürülecek'in saf kuralları (4868): ne yazar ne okur.
export type Arabadaki = GoturulecekIstek['arabadakiler'][number];
export type Oneri = GoturulecekIstek['oneriler'][number];
// `al`: kalanı arabaya alınır. Ötekilerin düğmesi yoktur ya da bugünkü penceresini açar; satır nedenini söyler.
export type IstekHali = 'al' | 'arabada' | 'kisiye' | 'listede' | 'hazir' | 'stok-yok' | 'ayrilmis';
export function istekHali(i: GoturulecekIstek): IstekHali {
  if (i.toplamaId !== null) return 'listede';
  if (i.durum === 'hazirlandi') return 'hazir';
  if (kisiyeMi(i)) return 'kisiye';
  if (Number(i.kalan) <= 0) return 'arabada';
  return i.neden ?? 'al';
}

// Liste yenilenince satır yerinden oynamaz: bilinen istek sırasını korur, yeni gelen sona eklenir.
export const sirayiKoru = (onceki: readonly number[], gelen: readonly number[]): number[] => {
  const duran = new Set(gelen), bilinen = new Set(onceki);
  return [...onceki.filter((id) => duran.has(id)), ...gelen.filter((id) => !bilinen.has(id))];
};

export interface YerGrubu { anahtar: string; istasyonId: number | null; ad: string; istekler: GoturulecekIstek[]; arabam: { istek: GoturulecekIstek; a: Arabadaki }[] }
export const KISIYE = 'Kişiye teslim';
export function yerlereAyir(istekler: readonly GoturulecekIstek[], sira: readonly number[]): YerGrubu[] {
  const yer = new Map(sira.map((id, n) => [id, n]));
  const g = new Map<string, YerGrubu>();
  for (const i of [...istekler].sort((a, b) => (yer.get(a.id) ?? 0) - (yer.get(b.id) ?? 0))) {
    const kisiye = kisiyeMi(i);
    const anahtar = kisiye ? 'kisiye' : `i${String(i.istasyonId)}`;
    const y = g.get(anahtar) ?? { anahtar, istasyonId: kisiye ? null : i.istasyonId, ad: kisiye ? KISIYE : i.istasyonAd ?? `İstasyon #${String(i.istasyonId)}`, istekler: [], arabam: [] };
    y.istekler.push(i);
    y.arabam.push(...i.arabadakiler.filter((a) => a.benim).map((a) => ({ istek: i, a })));
    g.set(anahtar, y);
  }
  return [...g.values()];
}
// Arabamda duran ama listede olmayan isteğin satırı: istek kapanmış ya da tamamı başka yoldan gitmiştir; bırakılmaz, arabadan çıkar.
export const bosaKalanlar = (sepet: readonly SepetSatiri[], istekler: readonly GoturulecekIstek[]): SepetSatiri[] => {
  // İsteği listede duran satır kapanmış değildir: araba listeden önce yenilenmiş olabilir.
  const acik = new Set(istekler.map((i) => i.id));
  return sepet.filter((s) => s.istekId != null && !acik.has(s.istekId));
};
export const isteksizler = (sepet: readonly SepetSatiri[]): SepetSatiri[] => sepet.filter((s) => s.istekId == null);

const enAz = (a: string, b: string): string => (Number(a) <= Number(b) ? a : b);
export interface Alinacak { istek: GoturulecekIstek; konumId: number; konumKod: string; partiId: number | null; partiEtiketi: string | null; miktar: string; refakatPartisiId?: number }
export type OkutulanIstek =
  // Tek istek: arabaya istenen kadar girer, gözün tamamı değil.
  | { tur: 'al'; alinacak: Alinacak }
  // Aynı malzemeyi birden çok yer istiyor ya da lot birden çok gözde: kişi seçer, hiçbiri seçili gelmez.
  | { tur: 'sec'; baslik: string; secenekler: Alinacak[] }
  | { tur: 'yok'; ton: 'uyari' | 'hata'; ileti: string };

function sec(adaylar: Alinacak[], ad: string): OkutulanIstek {
  if (adaylar.length === 1) return { tur: 'al', alinacak: adaylar[0]! };
  const yerler = new Set(adaylar.map((a) => a.istek.id));
  return { tur: 'sec', baslik: yerler.size > 1 ? `${ad}: hangi istek için?` : `${ad}: hangi gözden?`, secenekler: adaylar };
}
export function okutulanIstek(c: Extract<OkutCozCevabi, { tur: 'malzeme' | 'yer' }>, istekler: readonly GoturulecekIstek[]): OkutulanIstek {
  // Göz etiketi: lotu okunamayan malzemede gözün önerilen satırı alınır.
  if (c.tur === 'yer') {
    const adaylar = istekler.filter((i) => istekHali(i) === 'al').flatMap((istek) => istek.oneriler.filter((o) => o.konumId === c.yer.konumId).map((o) => ({ istek, ...o })));
    return adaylar.length === 0 ? { tur: 'yok', ton: 'uyari', ileti: `${c.yer.kod}: buradan götürülecek malzeme yok.` } : sec(adaylar, c.yer.kod);
  }
  const { malzeme, parti } = c;
  const ad = malzeme.ad ?? malzeme.kod ?? `Malzeme #${String(malzeme.id)}`;
  const isteyen = istekler.filter((i) => i.malzemeId === malzeme.id);
  const fason = fasonaGidecekIletisi(ad, c);
  if (isteyen.length === 0) return { tur: 'yok', ton: 'uyari', ileti: fason ?? `${ad}: bu malzemeyi isteyen yok. İsteksiz götürmek için Diğer'de okut.` };
  const alinir = isteyen.filter((i) => Number(i.kalan) > 0 && !['listede', 'hazir', 'kisiye'].includes(istekHali(i)));
  if (alinir.length === 0) {
    const bende = isteyen.some((i) => i.arabadakiler.some((a) => a.benim));
    return { tur: 'yok', ton: 'uyari', ileti: bende ? `${ad} zaten arabanda; sayısı değişmedi.` : `${ad}: ${istekNedeni(isteyen[0]!)}` };
  }
  const gozler = c.yerler.filter((y) => y.istasyonId === null && y.statuId === null && (y.kaliteDurumu ?? 'serbest') === 'serbest' && Number(y.miktar) > 0 && (parti === null || y.partiId === parti.id));
  if (gozler.length === 0 && fason !== null) return { tur: 'yok', ton: 'uyari', ileti: fason };
  if (gozler.length === 0) return { tur: 'yok', ton: 'hata', ileti: `${ad}${parti === null ? '' : `, ${parti.etiket}`}: depoda alınabilecek serbest miktar yok.` };
  return sec(alinir.flatMap((istek) => gozler.map((y) => ({
    istek, konumId: y.konumId, konumKod: y.kod, partiId: y.partiId, partiEtiketi: y.partiEtiketi, miktar: enAz(istek.kalan, y.miktar), ...(c.refakat ? { refakatPartisiId: c.refakat.id } : {}),
  }))), ad);
}

export function istekNedeni(i: GoturulecekIstek): string {
  switch (istekHali(i)) {
    case 'listede': return `${i.toplamaNo ?? 'Toplama'} listesinde; listeden toplanır.`;
    case 'hazir': return "Lotu hazır. Götürmek için Diğer'de lotu okut.";
    case 'kisiye': return 'Kişiye verilir, arabaya alınmaz.';
    case 'stok-yok': return 'Stokta yok.';
    case 'ayrilmis': return 'Stoktakinin tamamı yolda, arabada ya da başka emre ayrılı.';
    case 'arabada': return `${[...new Set(i.arabadakiler.map((a) => (a.benim ? 'Senin' : a.kisiAd ?? 'Başka depocu')))].join(', ')} arabasında.`;
    case 'al': return '';
  }
}

// Arabadaki sayı artırılabilir (gözde varsa); fazlasını sunucu denetler. Bırakırken arabadakinden fazlası yazılamaz.
export function arabaSayisi(girdi: string, x: Sayilan): { miktar: string; engel: string | null } {
  const s = tasinanSayi(girdi, x, 'Arabada');
  return s.engel !== null && Number(s.miktar) > Number(x.miktar) ? { ...s, engel: null } : s;
}

export const istekUyar = (i: GoturulecekIstek, ara: string): boolean => {
  // Kayıt numarası (MI-000012) Latin i ile aranır; I, ı ve i burada bir sayılır.
  const duz = (m: string): string => m.toLocaleLowerCase('tr').replaceAll('ı', 'i');
  const a = duz(ara.trim());
  return a === '' || duz([i.no, i.malzemeAd, i.istasyonAd, i.kisiAd, i.urunAd, i.emirNo, ...i.oneriler.flatMap((o) => [o.konumKod, o.partiEtiketi])].filter(Boolean).join(' ')).includes(a);
};
