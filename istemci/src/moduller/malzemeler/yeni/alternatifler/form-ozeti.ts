import type { KapsamTuru, SinirDegeri, SinirNiteligi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { belirsizSayi, sayiCoz, type FormOzetSatiri, type Secenek } from '../../../../ortak/arayuz/index.ts';
import type { AlanHatalari } from '../../../../ortak/veri/form.ts';

// Kural, muadil ve grup sınırı formlarının eksikleri ve özeti (5502). Asıl denetim sunucudadır.
export const EN_COK_PAY = 1000;
export const EN_COK_OLCU_MM = 100_000;

// Kayıtlı sayı virgülle açılır: 1.125 noktayla gelse "belirsiz" sayılırdı.
export const sayiMetni = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export function sayiHatasi(metin: string, enCok: number): string | null {
  if (metin.trim() === '') return null;
  if (belirsizSayi(metin)) return 'Nokta binlik mi ondalık mı belli değil. Bin iki yüz elli için 1250, bir virgül yirmi beş için 1,25 yazın.';
  const n = sayiCoz(metin);
  return n !== null && n >= 0 && n <= enCok ? null : `0 ile ${enCok.toLocaleString('tr-TR')} arasında bir sayı yazın.`;
}
const sayi = (metin: string): string => (sayiCoz(metin) ?? 0).toLocaleString('tr-TR', { maximumFractionDigits: 3 });

export interface KuralFormu {
  kapsamTuru: string; kapsam: string; kaliteAcik: string; durumAcik: string; sartliAcik: string; boyUzunKesilir: string;
  yuzeySerbest: string; payTuru: string; payDeger: string; payEnAzMm: string; kapali: string; gerekce: string;
}

const uc = (evet: string, hayir: string): readonly Secenek[] => [
  { deger: '', baslik: 'Üst kapsamdan' }, { deger: 'evet', baslik: evet }, { deger: 'hayir', baslik: hayir },
];
// Üç durumlu alanlar: boş, üst kapsamdan gelir.
export const UC_DURUMLU = [
  { alan: 'kaliteAcik', ad: 'Kalite', secenekler: uc('Muadil kalite kabul', 'Yalnız aynı kalite') },
  { alan: 'durumAcik', ad: 'Durum', secenekler: uc('Muadil durum kabul', 'Yalnız aynı durum') },
  { alan: 'sartliAcik', ad: 'Şartlı muadil', secenekler: uc('Kabul (onayla)', 'Kabul edilmez') },
  { alan: 'boyUzunKesilir', ad: 'Boy', secenekler: uc('Uzun boy kesilir', 'Yalnız aynı boy') },
  { alan: 'yuzeySerbest', ad: 'Yüzey', secenekler: uc('Serbest', 'Aynı yüzey') },
  { alan: 'kapali', ad: 'Alternatif', secenekler: uc('Alternatif kapalı', 'Alternatif açık') },
] as const;
const KAPSAM_ADI: Record<KapsamTuru, string> = { aile: 'Aile', sinif: 'Sınıf', kalite: 'Kalite', kart: 'Kart' };

export const payDegerli = (tur: string): boolean => tur === 'mm' || tur === 'yuzde';

/** `kapsamHatasi`: kapsamın denetimi kart listesine bakar, onu pencere yapar. */
export function kuralHatalari(d: KuralFormu, kapsamHatasi: string | null): AlanHatalari {
  const pay = !payDegerli(d.payTuru) ? null : d.payDeger.trim() === '' ? 'Pay değeri girin.' : sayiHatasi(d.payDeger, EN_COK_PAY);
  const enAz = d.payTuru === 'yuzde' ? sayiHatasi(d.payEnAzMm, EN_COK_PAY) : null;
  return {
    ...(kapsamHatasi === null ? {} : { kapsam: kapsamHatasi }),
    ...(pay === null ? {} : { payDeger: pay }),
    ...(enAz === null ? {} : { payEnAzMm: enAz }),
    ...(d.kapali === 'evet' && d.gerekce.trim() === '' ? { gerekce: 'Alternatifi kapatırken gerekçe yazın.' } : {}),
  };
}

function payOzeti(d: KuralFormu, h: AlanHatalari): string | null {
  if (d.payTuru === 'tam') return 'Yalnız aynı ölçü';
  if (h.payDeger !== undefined) return null;
  return d.payTuru === 'mm' ? `+${sayi(d.payDeger)} mm` : `+%${sayi(d.payDeger)}${d.payEnAzMm.trim() === '' || h.payEnAzMm !== undefined ? '' : `, en az ${sayi(d.payEnAzMm)} mm`}`;
}

/** Yalnız üst kapsamdan ayrılan alanlar yazılır. `yer`: kart kapsamında stok kodu. */
export function kuralOzeti(d: KuralFormu, h: AlanHatalari, yer: string): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const ayrilan: FormOzetSatiri[] = [
    ...(d.payTuru === '' ? [] : [{ ad: 'Ölçü payı', deger: payOzeti(d, h), zorunlu: true, git: 'payDeger' }]),
    ...(h.payEnAzMm === undefined ? [] : [{ ad: 'En az', deger: null, zorunlu: true, git: 'payEnAzMm' }]),
    ...UC_DURUMLU.flatMap((x) => (d[x.alan] === '' ? [] : [{ ad: x.ad, deger: x.secenekler.find((s) => s.deger === d[x.alan])?.baslik ?? null, git: x.alan }])),
  ];
  const sinir = ayrilan.filter((x) => x.ad !== 'En az').length;
  return {
    sonuc: sinir === 0 ? 'Hepsi üst kapsamdan' : d.kapali === 'evet' ? 'Alternatif kapalı' : `${String(sinir)} sınır bu kuraldan`,
    satirlar: [
      { ad: 'Uygulandığı yer', deger: h.kapsam === undefined ? `${KAPSAM_ADI[d.kapsamTuru as KapsamTuru]} ${yer}` : null, zorunlu: true, git: 'kapsam' },
      ...ayrilan,
      ...(d.kapali === 'evet' ? [{ ad: 'Gerekçe', deger: d.gerekce.trim() === '' ? null : 'yazıldı', zorunlu: true, git: 'gerekce' }] : []),
      ...(sinir === 0 ? [{ ad: 'Sınırlar', deger: 'hepsi üst kapsamdan', varsayilan: true }] : []),
    ],
  };
}

export interface SinirFormu {
  kapsamTuru: string; kapsam: string; nitelik: SinirNiteligi; degerler: readonly SinirDegeri[];
  // "İzinli değer ekle" kutusunda duran, listeye girmemiş yazı.
  yeni: string;
  alt: string; ust: string;
}

export const listede = (d: SinirFormu): boolean => d.degerler.some((x) => x.deger === d.yeni.trim());

/** Boş değer listesi hata değildir: o nitelikte hiç alternatif kabul edilmez demektir. */
export function sinirHatalari(d: SinirFormu, liste: boolean): AlanHatalari {
  const h: AlanHatalari = d.kapsam.trim() === '' ? { kapsam: 'Uygulandığı yeri seçin.' } : {};
  if (liste) {
    if (d.yeni.trim() !== '') h.yeni = listede(d) ? 'Bu değer listede var.' : 'Bu değer listeye eklenmedi: Ekle düğmesine basın ya da kutuyu boşaltın.';
    return h;
  }
  const alt = sayiHatasi(d.alt, EN_COK_OLCU_MM), ust = sayiHatasi(d.ust, EN_COK_OLCU_MM);
  if (alt !== null) h.alt = alt;
  if (ust !== null) h.ust = ust;
  if (alt !== null || ust !== null) return h;
  const a = sayiCoz(d.alt), u = sayiCoz(d.ust);
  if (a === null && u === null) h.alt = 'En az ya da en çok ölçüden birini yazın.';
  else if (a !== null && u !== null && a > u) h.alt = 'En az, en çoktan büyük olamaz.';
  return h;
}

export function sinirOzeti(d: SinirFormu, h: AlanHatalari, liste: boolean): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const n = d.degerler.length, olculu = h.alt === undefined && h.ust === undefined;
  const aralik = olculu ? `${d.alt.trim() === '' ? '…' : sayi(d.alt)} – ${d.ust.trim() === '' ? '…' : sayi(d.ust)} mm` : null;
  return {
    sonuc: h.kapsam !== undefined ? 'Yer seçilmedi' : !liste ? aralik ?? 'Sınır yazılmadı' : n === 0 ? 'İzinli değer yok, alternatif çıkmaz' : `${String(n)} izinli değer`,
    satirlar: [
      { ad: 'Uygulandığı yer', deger: h.kapsam === undefined ? d.kapsam : null, zorunlu: true, git: 'kapsam' },
      ...(liste ? (h.yeni === undefined ? [] : [{ ad: 'Eklenmemiş değer', deger: null, zorunlu: true, git: 'yeni' }]) : [{ ad: 'Sınır', deger: aralik, zorunlu: true, git: 'alt' }]),
    ],
  };
}
