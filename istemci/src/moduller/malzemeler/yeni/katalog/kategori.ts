// Katalog tablosunun gruplama, sıra ve sütun metinleri (3275): saf hesaplar, ekran yalnız çizer.
import type { Siralama } from '../../../../ortak/veri/liste-durumu.ts';
import { perM2Fmt, perMFmt, tlc } from '../bicim.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';

export type Gruplama = 'tur-kategori' | 'tur' | 'yok';
export const GRUPLAMALAR: readonly { deger: Gruplama; ad: string }[] = [
  { deger: 'tur-kategori', ad: 'Tür ve kategori' },
  { deger: 'tur', ad: 'Yalnız tür' },
  { deger: 'yok', ad: 'Gruplama yok' },
];
export const gruplamaMi = (v: unknown): v is Gruplama => GRUPLAMALAR.some((g) => g.deger === v);

export const KATEGORISIZ = 'Kategorisiz';

export const turOf = (x: KartKaydi): string => x.tur ?? 'hammadde';

// Hammaddede aile, sarf, demirbaş ve hizmette kategori, yarı mamulde parça tipi; ötekinde yok.
export function kategoriAdi(x: KartKaydi, b: KuralBaglami): string | null {
  const g = (x.g ?? {}) as Record<string, unknown>;
  switch (turOf(x)) {
    case 'hammadde': return x.fam ? b.t.FAMS[x.fam]?.ad ?? x.fam : null;
    case 'sarf': return K.sarfKat(x, b)?.ad ?? null;
    case 'demirbas': return K.dbKat(x, b)?.ad ?? null;
    case 'hizmet': return K.hzKat(x, b)?.ad ?? null;
    case 'yarimamul': return typeof g.tip === 'string' && g.tip ? g.tip : null;
    default: return null;
  }
}

export function grupYolu(x: KartKaydi, b: KuralBaglami, g: Gruplama): string[] {
  if (g === 'yok') return [];
  if (g === 'tur') return [turOf(x)];
  return [turOf(x), kategoriAdi(x, b) ?? KATEGORISIZ];
}

export function turAdi(tur: string, b: KuralBaglami): string {
  return b.t.TURLER[tur]?.ad ?? tur;
}

// Kod önekindeki tür kısaltması (HM, YM, MM ...); ayarda yoksa boş, künye tam adı yazar.
export function turKisa(tur: string, b: KuralBaglami): string {
  return b.t.KOD_TUR[tur] ?? '';
}

const yolAnahtari = (yol: readonly string[]) => yol.join('\u001f');

// Grup başlığındaki sayı süzülmüş listenin tamamıdır, yalnız görünen sayfanın değil.
export function grupSayilari(liste: readonly KatalogKarti[], b: KuralBaglami, g: Gruplama): (yol: readonly string[]) => number {
  const say = new Map<string, number>();
  for (const k of liste) {
    const yol = grupYolu(k.kayit, b, g);
    for (let n = 1; n <= yol.length; n++) {
      const a = yolAnahtari(yol.slice(0, n));
      say.set(a, (say.get(a) ?? 0) + 1);
    }
  }
  return (yol) => say.get(yolAnahtari(yol)) ?? 0;
}

export function kaliteMetni(x: KartKaydi, b: KuralBaglami): { kalite: string; sinif: string } | null {
  if (turOf(x) !== 'hammadde' || !x.grade) return null;
  const ozel = x.custom as { kod?: string; ad?: string } | undefined;
  const kalite = x.grade === '__ozel' ? `${ozel?.kod || ozel?.ad || ''} (özel)` : K.grade(x, b)?.ad ?? x.grade;
  return { kalite, sinif: K.clsObj(x, b)?.ad ?? '' };
}

export function formMetni(x: KartKaydi, b: KuralBaglami): { form: string; olcu: string } | null {
  const olcu = K.dimsStr(x, b.birim === 'met', b);
  const form = turOf(x) === 'hammadde' && x.form ? b.t.FORMS[x.form]?.ad ?? x.form : '';
  return form || olcu ? { form, olcu } : null;
}

// 4350: tek satırlı katalogun ayrı sütunları. Teknik resim, revizyon ve müşteri kodu yarı mamul ve mamul kartının alanlarıdır.
const gMetni = (x: KartKaydi, k: string): string | null => { const v = (x.g ?? {})[k]; const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''; return s === '' ? null : s; };
export const resimNo = (x: KartKaydi): string | null => gMetni(x, 'resim');
export const resimRevizyonu = (x: KartKaydi): string | null => gMetni(x, 'rev');
export const musteriKodu = (x: KartKaydi): string | null => gMetni(x, 'musteri');
// Sıfır da bir değerdir ("%0"); yazılmamış yerlilik boş kalır.
export function yerlilikOrani(x: KartKaydi): number | null {
  const m = gMetni(x, 'yerlilik');
  const n = m === null ? Number.NaN : Number(m.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
export const yerlilikMetni = (x: KartKaydi): string | null => {
  const n = yerlilikOrani(x);
  return n === null ? null : `%${n.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;
};
export const erpKodu = (x: KartKaydi): string | null => x.com.eskiKod?.trim() || null;
// Çubuk ve profilde metre, levhada m² ağırlığı; ağırlığı olmayan türde boş.
export function dogrusalAgirlik(x: KartKaydi, b: KuralBaglami): string {
  const w = K.weight(x, b);
  if (typeof w?.perM === 'number') return perMFmt(w.perM, b.birim);
  if (typeof w?.perM2 === 'number') return perM2Fmt(w.perM2, b.birim);
  return '';
}

type Karsilastir = (a: KatalogKarti, z: KatalogKarti) => number;
const metin = (s: string | null | undefined) => tlc(s ?? '');
const metinSira = (f: (k: KatalogKarti) => string | null | undefined): Karsilastir => (a, z) => metin(f(a)).localeCompare(metin(f(z)), 'tr');
// 4350: yeni sütunlarda değeri olmayan kart artan sırada sona düşer (Aile gibi); azalanda başa.
const doluSira = (f: (k: KatalogKarti) => string | null | undefined): Karsilastir => (a, z) => {
  const va = metin(f(a));
  const vz = metin(f(z));
  if (va === '' || vz === '') return (va === '' ? 1 : 0) - (vz === '' ? 1 : 0);
  return va.localeCompare(vz, 'tr');
};

export type SiralamaAlani = 'malzeme' | 'ad' | 'resim' | 'rev' | 'musteri' | 'yerlilik' | 'erp' | 'tur' | 'aile' | 'kalite' | 'sinif' | 'form' | 'olcu' | 'agirlik'
  | 'dogrusal' | 'birim' | 'tedarikci' | 'onay' | 'guncelleme' | 'degisiklik';

const sonDokunus = (k: KatalogKarti): number => Date.parse(k.iz?.duzenleyen?.zaman ?? k.iz?.acan.zaman ?? '') || 0;

function alanSirasi(alan: string, b: KuralBaglami): Karsilastir | null {
  switch (alan) {
    case 'malzeme': return metinSira((k) => k.kayit.com.kod);
    case 'ad': return metinSira((k) => k.kayit.com.ad);
    case 'resim': return doluSira((k) => resimNo(k.kayit));
    case 'rev': return doluSira((k) => resimRevizyonu(k.kayit));
    case 'musteri': return doluSira((k) => musteriKodu(k.kayit));
    case 'yerlilik': return (a, z) => {
      const [ya, yz] = [yerlilikOrani(a.kayit), yerlilikOrani(z.kayit)];
      return ya === null || yz === null ? (ya === null ? 1 : 0) - (yz === null ? 1 : 0) : ya - yz;
    };
    case 'erp': return doluSira((k) => erpKodu(k.kayit));
    // Tür tanım sırasıyla (hammadde, yarı mamul ...), alfabeyle değil; ailesiz kart sonda.
    case 'tur': { const s = Object.keys(b.t.TURLER); return (a, z) => s.indexOf(turOf(a.kayit)) - s.indexOf(turOf(z.kayit)); }
    case 'aile': return (a, z) => {
      const ka = kategoriAdi(a.kayit, b);
      const kz = kategoriAdi(z.kayit, b);
      if (ka === null || kz === null) return (ka === null ? 1 : 0) - (kz === null ? 1 : 0);
      return metin(ka).localeCompare(metin(kz), 'tr');
    };
    case 'kalite': return metinSira((k) => kaliteMetni(k.kayit, b)?.kalite);
    case 'sinif': return doluSira((k) => kaliteMetni(k.kayit, b)?.sinif);
    case 'form': return metinSira((k) => formMetni(k.kayit, b)?.form);
    case 'olcu': return doluSira((k) => formMetni(k.kayit, b)?.olcu);
    case 'agirlik': return (a, z) => {
      const wa = K.weight(a.kayit, b)?.kg;
      const wz = K.weight(z.kayit, b)?.kg;
      if (typeof wa !== 'number' || typeof wz !== 'number') return (typeof wa === 'number' ? 0 : 1) - (typeof wz === 'number' ? 0 : 1);
      return wa - wz;
    };
    case 'dogrusal': return (a, z) => {
      const ka = K.weight(a.kayit, b);
      const kz = K.weight(z.kayit, b);
      const va = ka?.perM ?? ka?.perM2;
      const vz = kz?.perM ?? kz?.perM2;
      if (typeof va !== 'number' || typeof vz !== 'number') return (typeof va === 'number' ? 0 : 1) - (typeof vz === 'number' ? 0 : 1);
      return va - vz;
    };
    case 'birim': return metinSira((k) => K.finalBirim(k.kayit, b));
    case 'tedarikci': return doluSira((k) => k.kayit.com.ted);
    case 'onay': return metinSira((k) => K.onayDurum(k.kayit, b));
    case 'guncelleme': return (a, z) => (a.kayit.updatedAt ?? 0) - (z.kayit.updatedAt ?? 0);
    case 'kayitIzi': return (a, z) => sonDokunus(a) - sonDokunus(z);
    case 'onaylayan': return metinSira((k) => k.onaylar?.[0]?.ad);
    case 'degisiklik': return (a, z) => (a.kayit.rev?.length ?? 0) - (z.kayit.rev?.length ?? 0);
    default: return null;
  }
}

// Gruplar bir arada kalır (tür sırası türlerin tanım sırası, kategori adına göre, kategorisiz sonda); grup içinde seçilen
// sütun, seçilmemişse gelen sıra (son güncellenen üstte) korunur. Sayfalama bu sıradan sonra yapılır.
export function tabloSirasi(liste: readonly KatalogKarti[], b: KuralBaglami, g: Gruplama, siralama: Siralama | null): KatalogKarti[] {
  const turSirasi = Object.keys(b.t.TURLER);
  const grupKars: Karsilastir = (a, z) => {
    const ya = grupYolu(a.kayit, b, g);
    const yz = grupYolu(z.kayit, b, g);
    if (ya.length === 0) return 0;
    const t = turSirasi.indexOf(ya[0]!) - turSirasi.indexOf(yz[0]!);
    if (t || ya.length < 2) return t;
    const ka = ya[1] === KATEGORISIZ ? 1 : 0;
    const kz = yz[1] === KATEGORISIZ ? 1 : 0;
    return ka - kz || metin(ya[1]).localeCompare(metin(yz[1]), 'tr');
  };
  const alan = siralama ? alanSirasi(siralama.alan, b) : null;
  const yon = siralama?.yon === 'azalan' ? -1 : 1;
  // Onaysız kart iki yönde de sondadır (öteki listelerin Onaylayan sütunu gibi).
  const onaysiz = (k: KatalogKarti): number => (siralama?.alan === 'onaylayan' && !k.onaylar?.length ? 1 : 0);
  return liste
    .map((k, i) => ({ k, i }))
    .sort((a, z) => grupKars(a.k, z.k) || onaysiz(a.k) - onaysiz(z.k) || (alan ? yon * alan(a.k, z.k) : 0) || a.i - z.i)
    .map((s) => s.k);
}
