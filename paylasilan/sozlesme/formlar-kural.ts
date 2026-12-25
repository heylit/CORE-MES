// Formdaki koşul ve hesap: ekran yazarken, sunucu kaydederken aynı sonucu verir (zod yok, istemci değer olarak ithal eder).
import type { Oge, OgeCevabi } from './formlar.ts';
import { cokluAyir, satirSonuclari, sayiOku } from './formlar-olcum.ts';
import type { HESAP_ISLEMLERI } from './formlar-sabitleri.ts';

export type Kosul = NonNullable<Oge['kosul']>;
export type Hesap = NonNullable<Extract<Oge, { tur: 'alan' }>['hesap']>;
export type HesapKaynagi = Hesap['kaynaklar'][number];
type Cevaplar = Readonly<Record<string, OgeCevabi>>;

// Koşulda aranabilecek değerler; boşsa öğeye koşul bağlanamaz.
export function kosulDegerleri(o: Oge): { deger: string; ad: string }[] {
  if (o.tur === 'kontrol-maddeleri') return [{ deger: 'uygun-degil', ad: 'Uygun değil olan varsa' }];
  if (o.tur === 'tablo') return o.sutunlar.some((s) => s.tur === 'olculen') ? [{ deger: 'RED', ad: 'RED olan varsa' }] : [];
  if (o.tur !== 'alan') return [];
  if (o.tip === 'evet-hayir') return [{ deger: 'evet', ad: 'Evet' }, { deger: 'hayir', ad: 'Hayır' }];
  return o.tip === 'secim' || o.tip === 'coklu' ? o.secenekler.map((s) => ({ deger: s, ad: s })) : [];
}

const SAYI_SUTUNU = new Set(['sayi', 'nominal', 'olculen']);
// Hesaba girebilecek sayılar: sayı alanının kendisi ya da tablonun sayı sütunları.
export function hesapKaynaklari(o: Oge): (HesapKaynagi & { ad: string })[] {
  if (o.tur === 'alan') return o.tip === 'sayi' ? [{ oge: o.anahtar, sutun: null, ad: o.baslik }] : [];
  if (o.tur !== 'tablo') return [];
  return o.sutunlar.filter((s) => SAYI_SUTUNU.has(s.tur)).map((s) => ({ oge: o.anahtar, sutun: s.ad, ad: `${o.baslik}: ${s.ad}` }));
}

// Sırası önemli olan işlemler tam iki sayı ister.
export const ikiliMi = (islem: (typeof HESAP_ISLEMLERI)[number]): boolean => islem === 'cikar' || islem === 'bol' || islem === 'yuzde';

function kosulTutar(k: Kosul, kaynak: Oge | undefined, c: OgeCevabi | undefined): boolean {
  if (kaynak === undefined || c === undefined) return false;
  const var_ = (d: string) => k.degerler.includes(d);
  if (kaynak.tur === 'kontrol-maddeleri') return 'maddeler' in c && c.maddeler.some((m) => m.cevap !== null && var_(m.cevap));
  if (kaynak.tur === 'tablo') return 'satirlar' in c && satirSonuclari(kaynak.sutunlar.map((s) => s.tur), c.satirlar).some((s) => s !== null && var_(s));
  return 'deger' in c && cokluAyir(c.deger).some(var_);
}

// Kaynağın dolu değerleri; okunamayan sayı varsa null.
function sayilar(k: HesapKaynagi, kaynak: Oge | undefined, c: OgeCevabi | undefined): number[] | null {
  let ham: (string | null | undefined)[] = [];
  if (kaynak?.tur === 'tablo' && c !== undefined && 'satirlar' in c) {
    const sutun = kaynak.sutunlar.findIndex((s) => s.ad === k.sutun);
    ham = c.satirlar.map((s) => s[sutun]);
  } else if (c !== undefined && 'deger' in c) ham = [c.deger];
  const dolu = ham.filter((h) => h !== null && h !== undefined && h.trim() !== '').map(sayiOku);
  return dolu.some((s) => s === null) ? null : dolu as number[];
}

const topla = (l: readonly number[]): number => l.reduce((t, s) => t + s, 0);
function islemSonucu(islem: Hesap['islem'], kaynaklar: readonly number[][]): number | null {
  const hepsi = kaynaklar.flat();
  if (hepsi.length === 0) return null;
  if (islem === 'topla') return topla(hepsi);
  if (islem === 'ortalama') return topla(hepsi) / hepsi.length;
  // Eksik sayıyla fark ya da oran yanıltır; tablonun sütunu burada toplamıyla girer.
  if (kaynaklar.some((k) => k.length === 0)) return null;
  const [a = 0, b = 0] = kaynaklar.map(topla);
  switch (islem) {
    case 'carp': return kaynaklar.map(topla).reduce((t, s) => t * s, 1);
    case 'cikar': return a - b;
    case 'bol': return b === 0 ? null : a / b;
    case 'yuzde': return b === 0 ? null : (a / b) * 100;
  }
}

const EN_BUYUK = 1e15;
// Dört ondalık: mikron altı ayrıntı ve kayan nokta artığı yazılmaz. Yüzdede iki ondalık yeter.
function sayiYaz(s: number | null, islem: Hesap['islem']): string | null {
  if (s === null || !Number.isFinite(s) || Math.abs(s) >= EN_BUYUK) return null;
  const kat = islem === 'yuzde' ? 1e2 : 1e4;
  const y = Math.round(s * kat) / kat;
  return String(y === 0 ? 0 : y).replace('.', ',');
}

export interface KuralSonucu { gizli: ReadonlySet<string>; cevaplar: Record<string, OgeCevabi> }
// Kurallar yalnız üstteki öğelere bakar, bu yüzden tek geçiş yeter. Gizlenen öğenin cevabı düşer: ona bağlı koşul da tutmaz,
// sayısı hesaba girmez. Hesaplanan alanda gelen cevap yok sayılır.
export function kurallariUygula(ogeler: readonly Oge[], cevaplar: Cevaplar): KuralSonucu {
  const sonuc: Record<string, OgeCevabi> = { ...cevaplar };
  const gizli = new Set<string>();
  const gorulen = new Map<string, Oge>();
  let bolumGizli = false;
  for (const o of ogeler) {
    const tutmaz = o.kosul != null && !kosulTutar(o.kosul, gorulen.get(o.kosul.oge), sonuc[o.kosul.oge]);
    if (o.tur === 'bolum-basligi') bolumGizli = tutmaz;
    if (tutmaz || bolumGizli) {
      gizli.add(o.anahtar);
      delete sonuc[o.anahtar];
    } else if (o.tur === 'alan' && o.hesap != null) {
      const kaynaklar = o.hesap.kaynaklar.map((k) => sayilar(k, gorulen.get(k.oge), sonuc[k.oge]));
      const deger = kaynaklar.includes(null) ? null : sayiYaz(islemSonucu(o.hesap.islem, kaynaklar as number[][]), o.hesap.islem);
      if (deger === null) delete sonuc[o.anahtar];
      else sonuc[o.anahtar] = { deger };
    }
    gorulen.set(o.anahtar, o);
  }
  return { gizli, cevaplar: sonuc };
}

// Kuralı çalıştırmayan neden; yoksa null. Kaynak silinmiş, aşağı taşınmış, türü ya da seçeneği değişmiş olabilir.
export function kuralSorunu(ogeler: readonly Oge[], sira: number): string | null {
  const o = ogeler[sira];
  if (o === undefined) return null;
  const kaynagi = (anahtar: string): Oge | string => {
    const yer = ogeler.findIndex((x) => x.anahtar === anahtar);
    const k = ogeler[yer];
    if (k === undefined) return 'artık formda olmayan bir alana bakıyor; yeniden seçin.';
    return yer < sira ? k : `"${k.baslik}" alanına bakıyor; o alan bunun üstünde olmalı.`;
  };
  if (o.kosul != null) {
    const k = kaynagi(o.kosul.oge);
    if (typeof k === 'string') return `Koşul ${k}`;
    const var_ = new Set(kosulDegerleri(k).map((d) => d.deger));
    if (o.kosul.degerler.length === 0) return 'Koşulda hangi cevapta görüneceğini seçin.';
    const olmayan = o.kosul.degerler.find((d) => !var_.has(d));
    if (olmayan !== undefined) return `Koşuldaki "${olmayan}" cevabı "${k.baslik}" alanında yok; yeniden seçin.`;
  }
  if (o.tur !== 'alan' || o.hesap == null) return null;
  if (o.tip !== 'sayi') return 'Yalnız sayı alanı hesaplanır.';
  if (o.hesap.kaynaklar.length === 0) return 'Hesaba girecek sayıları seçin.';
  if (ikiliMi(o.hesap.islem) && o.hesap.kaynaklar.length !== 2) return 'Bu hesap için iki sayı seçin.';
  for (const h of o.hesap.kaynaklar) {
    const k = kaynagi(h.oge);
    if (typeof k === 'string') return `Hesap ${k}`;
    const uyan = hesapKaynaklari(k).filter((x) => x.sutun === h.sutun);
    if (uyan.length === 0) return `Hesaptaki "${h.sutun ?? k.baslik}" artık sayı değil ya da yok; yeniden seçin.`;
    if (uyan.length > 1) return `"${k.baslik}" tablosunda "${h.sutun ?? ''}" adlı birden çok sütun var; adlarını ayırın.`;
  }
  return null;
}

// Seçeneğin ya da sütunun adı yerinde değişirse ona bağlı kurallar da yeni adı izler.
export function adlariIzle(ogeler: readonly Oge[], eski: Oge, yeni: Oge): Oge[] {
  const adlar = (o: Oge) => (o.tur === 'alan' ? o.secenekler : o.tur === 'tablo' ? o.sutunlar.map((s) => s.ad) : []);
  const [e, y] = [adlar(eski), adlar(yeni)];
  const degisen = e.length !== y.length ? [] : e.flatMap((ad, i) => (ad === y[i] ? [] : [i]));
  const i = degisen[0];
  // Birden çok ad birden değiştiyse sıra da değişmiş olabilir: tahmin edilmez.
  if (degisen.length !== 1 || i === undefined || e.indexOf(e[i] ?? '') !== e.lastIndexOf(e[i] ?? '')) return [...ogeler];
  const [once, sonra] = [e[i] ?? '', y[i] ?? ''];
  // Harf harf yazılırken başka bir adla aynı olan ad izlenirse kural sessizce ötekine geçer; kırık kalır, nedeni yazar.
  if (e.includes(sonra)) return [...ogeler];
  return ogeler.map((o) => {
    let s = o;
    if (yeni.tur === 'alan' && s.kosul?.oge === yeni.anahtar && s.kosul.degerler.includes(once)) {
      s = { ...s, kosul: { ...s.kosul, degerler: s.kosul.degerler.map((d) => (d === once ? sonra : d)) } };
    }
    if (yeni.tur === 'tablo' && s.tur === 'alan' && s.hesap?.kaynaklar.some((k) => k.oge === yeni.anahtar && k.sutun === once)) {
      s = { ...s, hesap: { ...s.hesap, kaynaklar: s.hesap.kaynaklar.map((k) => (k.oge === yeni.anahtar && k.sutun === once ? { ...k, sutun: sonra } : k)) } };
    }
    return s;
  });
}
