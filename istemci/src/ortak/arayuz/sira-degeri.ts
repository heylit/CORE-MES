import type { SiralamaYonu } from '../veri/liste-durumu.ts';

// 4814: ortak tabloda sütun sıralaması. Ekran çoğu zaman biçimlenmiş metin verir ("1.250,5", "15.12.2026", "12 gün"); sütunun bütün
// değerlerine bakılıp sayı ve tarih olarak okunur, okunamayan metin Türkçe harf sırasıyla dizilir.
export type SiraDegeri = string | number | null | undefined;

const BOSLUK = /[\s\u00a0\u202f]+/g;
const YERTUTUCU = /^[-–—·]$/;
export const bosMu = (d: SiraDegeri): boolean => d === null || d === undefined || (typeof d === 'number' ? Number.isNaN(d) : d.trim() === '' || YERTUTUCU.test(d.trim()));

const TR_SAYI = /^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/;
const NOKTALI_SAYI = /^[+-]?\d+(?:\.\d+)?$/;
// Sayının önünde para ya da yüzde simgesi, arkasında tek sözcüklük birim olabilir: "%12", "-₺1.250", "12 adet", "3,5 kg", "1,2 Mn ₺".
const BIRIMLI = /^([+-]?)([%₺$€£]?)([+-]?[\d.,]+)(?:(bin|b|mn|mr)(?=[₺$€£]$))?([%₺$€£]|[a-zçğıöşüµ][a-zçğıöşüµ²³/]*\.?)?$/iu;
const KISALTMA: Readonly<Record<string, number>> = { b: 1e3, bin: 1e3, mn: 1e6, mr: 1e9 };
// "3A", "16B" ölçü değil koddur; harfi birim sayılırsa 16A, 3B'nin önüne geçer.
const HARFLI_KOD = /^\d+[A-ZÇĞİÖŞÜ]$/u;
const PARA: Readonly<Record<string, string>> = { '₺': 'tl', try: 'tl', tl: 'tl', $: 'usd', usd: 'usd', '€': 'eur', eur: 'eur', '£': 'gbp', gbp: 'gbp' };
// Süre birimi dakikaya çevrilir; aynı sütunda "44 dk", "3 sa" ve "2 gün" birlikte durabilir.
const SURE: Readonly<Record<string, number>> = {
  sn: 1 / 60, saniye: 1 / 60, dk: 1, dakika: 1, sa: 60, saat: 60, 'gün': 1440, hafta: 10_080, ay: 43_200, 'yıl': 525_600,
};
// On beş haneden uzun rakam dizisi (barkod, sicil) sayıya çevrilince yuvarlanır; metin kalır.
const EN_COK_HANE = 15;

interface Parca { sayi: string; kat: number; birim: string }
const ayir = (metin: string): Parca | null => {
  const m = HARFLI_KOD.test(metin) ? null : BIRIMLI.exec(metin.replace(BOSLUK, '').replace('\u2212', '-'));
  if (!m?.[3] || m[3].replace(/\D/g, '').length > EN_COK_HANE) return null;
  const birim = (m[5] ?? m[2] ?? '').toLocaleLowerCase('tr-TR').replace(/\.$/, '');
  return { sayi: m[3], kat: (m[1] === '-' ? -1 : 1) * (KISALTMA[(m[4] ?? '').toLocaleLowerCase('tr-TR')] ?? 1), birim: PARA[birim] ?? birim };
};

// Birkaç bilgi taşıyan hücre baştakine göre dizilir: "1.200 kg · 2 palet", "12.500 TL (3 kalem)", "3 / 10".
const AYRAC = /\s+[·•|/(]\s*/u;
const basi = (metin: string): string => metin.split(AYRAC)[0]?.trim() ?? metin;
const olcu = (metin: string): Parca | null => ayir(metin) ?? ayir(basi(metin));

// Hücrede yazan para birimi: dışa aktarım değeri yalnız sayıysa 90 TL ile 50 USD ayrılamaz.
export function paraBirimi(metin: string): string | null {
  const birimler = new Set([...metin.matchAll(/[₺$€£]|\b(?:TL|TRY|USD|EUR|GBP)\b/gu)].map((m) => PARA[m[0].toLowerCase()] ?? ''));
  return birimler.size === 1 ? [...birimler][0] ?? null : null;
}

// "1 sa 20 dk", "2 gün 4 sa": yalnız birden çok parça için; her parçanın birimi süre olmalıdır.
const BILESIK_SURE = /^(?:\d+(?:,\d+)?\s*[a-zçğıöşü]+\.?\s*){2,}$/iu;
function bilesikSure(metin: string): number | null {
  if (!BILESIK_SURE.test(metin)) return null;
  let toplam = 0;
  for (const m of metin.matchAll(/(\d+(?:,\d+)?)\s*([a-zçğıöşü]+)/giu)) {
    const kat = SURE[(m[2] ?? '').toLocaleLowerCase('tr-TR')];
    if (kat === undefined) return null;
    toplam += Number((m[1] ?? '').replace(',', '.')) * kat;
  }
  return toplam;
}

const TR_TARIH = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
// Liste zamanı yılsız yazılır ("23.12 14:05"; tarayıcının Türkçe biçimi "23/12 14:05"): bugüne en yakın yıl alınır, yoksa yılbaşında 02.01, 28.12'nin önüne geçerdi.
const YILSIZ = /^(\d{1,2})[./](\d{1,2})\s+(\d{1,2}):(\d{2})(?::\d{2})?$/;
// "23/12" saatsiz de yazılır; "3/10" ise ilerlemedir. Yalnız bütün sütun iki haneli gün ve aysa tarih sayılır.
const GUN_AY = /^(?:0[1-9]|[12]\d|3[01])\/(?:0[1-9]|1[0-2])$/;
const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}.*)?$/;
// "23 Ara 14:30", "23 Aralık 2026": ay adı ilk üç harfinden okunur.
const AYLAR = ['oca', 'şub', 'mar', 'nis', 'may', 'haz', 'tem', 'ağu', 'eyl', 'eki', 'kas', 'ara'];
const AYLI = /^(\d{1,2})\s+(\p{L}{3,7})(?:\s+(\d{4}))?(?:[\s,]+(\d{1,2}):(\d{2}))?$/u;
// Dönem sütunu: "Aralık 2026", "Ara 2026", "12.2026".
const DONEM = /^(?:(\p{L}{3,7})\s+|(\d{1,2})\.)(\d{4})$/u;
const YARIM_YIL_MS = 183 * 86_400_000;

function tarihOku(metin: string, simdi: number): number | null {
  if (ISO.test(metin)) { const t = Date.parse(metin); return Number.isNaN(t) ? null : t; }
  const m = TR_TARIH.exec(metin);
  if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  const a = AYLI.exec(metin);
  const ay = a ? AYLAR.indexOf((a[2] ?? '').toLocaleLowerCase('tr-TR').slice(0, 3)) : -1;
  if (a && ay >= 0 && a[3]) return Date.UTC(Number(a[3]), ay, Number(a[1]), Number(a[4] ?? 0), Number(a[5] ?? 0));
  const d = DONEM.exec(metin);
  const donemAyi = d ? (d[1] ? AYLAR.indexOf(d[1].toLocaleLowerCase('tr-TR').slice(0, 3)) : Number(d[2]) - 1) : -1;
  if (d && donemAyi >= 0 && donemAyi < 12 && /^(?:19|20)/.test(d[3] ?? '')) return Date.UTC(Number(d[3]), donemAyi, 1);
  const y = YILSIZ.exec(metin);
  if (!y && !(a && ay >= 0)) return null;
  const yilda = (yil: number) => (y ? Date.UTC(yil, Number(y[2]) - 1, Number(y[1]), Number(y[3]), Number(y[4]))
    : Date.UTC(yil, ay, Number(a?.[1]), Number(a?.[4] ?? 0), Number(a?.[5] ?? 0)));
  const bu = new Date(simdi).getUTCFullYear();
  return [bu - 1, bu, bu + 1].map(yilda).find((t) => Math.abs(t - simdi) <= YARIM_YIL_MS) ?? yilda(bu);
}

// Birimi olan değer önce birimine, sonra büyüklüğüne göre dizilir: 90 TL ile 50 USD, 12 adet ile 3 kg karşılaştırılamaz.
interface Okunan { birim: string; deger: number | string }
const birimsiz = (deger: number | string): Okunan => ({ birim: '', deger });

// Sütunun metinleri aynı biçimde yazılır: "5.000" tek başına beş bin de olabilir beş de; karar bütün sütuna bakılarak verilir.
export function sutunOkuyucu(degerler: readonly SiraDegeri[], simdi: number = Date.now()): (d: SiraDegeri) => Okunan | null {
  const metinler = degerler.filter((d): d is string => typeof d === 'string' && !bosMu(d)).map((d) => d.trim());
  const parcalar = metinler.map(olcu).filter((p) => p !== null);
  const gunAy = metinler.every((m) => GUN_AY.test(m));
  const turkce = parcalar.every((p) => TR_SAYI.test(p.sayi));
  const noktali = !turkce && parcalar.every((p) => NOKTALI_SAYI.test(p.sayi));
  return (d) => {
    if (bosMu(d) || d === null || d === undefined) return null;
    if (typeof d === 'number') return birimsiz(d);
    const metin = gunAy ? `${d.trim()} 00:00` : d.trim();
    const tarih = tarihOku(metin.replaceAll(' · ', ' '), simdi) ?? tarihOku(basi(metin), simdi);
    if (tarih !== null) return birimsiz(tarih);
    const bilesik = bilesikSure(metin) ?? bilesikSure(basi(metin));
    if (bilesik !== null) return birimsiz(bilesik);
    const p = olcu(metin);
    if (!p) return birimsiz(metin);
    const sayi = noktali ? p.sayi : TR_SAYI.test(p.sayi) ? p.sayi.replaceAll('.', '').replace(',', '.') : null;
    if (sayi === null || !NOKTALI_SAYI.test(sayi)) return birimsiz(metin);
    const sure = SURE[p.birim];
    return { birim: sure === undefined ? p.birim : '', deger: Number(sayi) * p.kat * (sure ?? 1) };
  };
}

const metinSirasi = new Intl.Collator('tr', { numeric: true });

// Boş değer yöne bakılmaksızın sonda kalır; sayı ve tarih büyüklüğüne, metin Türkçe sırayla dizilir (aynı sütunda sayılar metinden
// öncedir). Eşitlikte ilk sıra korunur.
export function sutunaGoreSirala<S>(satirlar: readonly S[], deger: (satir: S) => SiraDegeri, yon: SiralamaYonu): S[] {
  const c = yon === 'artan' ? 1 : -1;
  const ham = satirlar.map(deger);
  const oku = sutunOkuyucu(ham);
  return satirlar
    .map((satir, i) => ({ satir, i, d: oku(ham[i]) }))
    .sort((x, y) => {
      if (x.d === null || y.d === null) return x.d === y.d ? x.i - y.i : x.d === null ? 1 : -1;
      const a = x.d.deger;
      const b = y.d.deger;
      const sayilar = typeof a === 'number' && typeof b === 'number';
      const f = sayilar ? metinSirasi.compare(x.d.birim, y.d.birim) || a - b
        : typeof a !== typeof b ? (typeof a === 'number' ? -1 : 1) : metinSirasi.compare(String(a), String(b));
      return f === 0 ? x.i - y.i : f * c;
    })
    .map((o) => o.satir);
}
