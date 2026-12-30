import { elementAnahtari } from '#paylasilan/gkk-sonucu.ts';
import type { KmGirisAyrintisi, KmGkkDogrulama } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { MaddeSonucu } from './Ikili.tsx';
import { olcumSinirHatasi, olcumSinirSonucu } from './ortak.ts';

// 5677: sahte parça kontrolü (kimyasal bileşim, sertlik, iletkenlik). Sayı olmayan değer ("<0,01", "kalan") sınırla karşılaştırılamaz; sonucu
// kişi seçer, seçilene kadar bakılmadı kalır.
export interface ElementGirdisi { ad: string; alt: string; ust: string; sertifika: string; olculen: string }
export interface TekGirdi { birim: string; alt: string; ust: string; olculen: string; sekil: string; elle: MaddeSonucu }
export interface DogrulamaGirdisi {
  kimya: { standart: string; elementler: ElementGirdisi[]; sekil: string; elle: MaddeSonucu };
  sertlik: TekGirdi; iletkenlik: TekGirdi;
}
export type TekAdi = 'sertlik' | 'iletkenlik';
export const ELEMENT_SINIRI = 12;
const BOS_ELEMENT_SAYISI = 6;
const SPEKTROMETRE = 'Spektrometre analizi';
export const SEKILLER = {
  kimya: ['Sertifika ile standardın karşılaştırılması', SPEKTROMETRE], sertlik: ['Sertlik cihazı', 'Sertifika değeri'], iletkenlik: ['İletkenlik cihazı', 'Sertifika değeri'],
} as const;
export const SERTLIK_BIRIMLERI = ['HB', 'HRC', 'HRB', 'HV'];
const ILETKENLIK_BIRIMI = '% IACS';
export const bosElement = (): ElementGirdisi => ({ ad: '', alt: '', ust: '', sertifika: '', olculen: '' });

export function ilkDogrulama(a: KmGirisAyrintisi): DogrulamaGirdisi {
  const son = a.sonSinirlar;
  const tek = (ad: TekAdi, birim: string): TekGirdi => ({ birim: son?.[ad]?.birim ?? birim, alt: son?.[ad]?.alt ?? '', ust: son?.[ad]?.ust ?? '', olculen: '', sekil: SEKILLER[ad][0], elle: 'bakilmadi' });
  return {
    kimya: {
      standart: a.standartlar.join(', '), sekil: SEKILLER.kimya[0], elle: 'bakilmadi',
      elementler: son && son.kimya.length > 0 ? son.kimya.map((e) => ({ ...bosElement(), ad: e.ad, alt: e.alt ?? '', ust: e.ust ?? '' })) : Array.from({ length: BOS_ELEMENT_SAYISI }, bosElement),
    },
    sertlik: tek('sertlik', SERTLIK_BIRIMLERI[0]!), iletkenlik: tek('iletkenlik', ILETKENLIK_BIRIMI),
  };
}

export const olcumluMu = (k: DogrulamaGirdisi['kimya']): boolean => k.sekil === SPEKTROMETRE;
const dolu = (m: string): boolean => m.trim() !== '';
const sinirli = (x: { alt: string; ust: string }): boolean => dolu(x.alt) || dolu(x.ust);
// Karşılaştırmada sertifikanın değeri, spektrometrede ölçülen değer sınırla karşılaştırılır.
const elementDegeri = (e: ElementGirdisi, olcumlu: boolean): string => (olcumlu ? e.olculen : e.sertifika);
export const elementSonucu = (e: ElementGirdisi, olcumlu: boolean) => olcumSinirSonucu({ alt: e.alt, ust: e.ust, olculen: elementDegeri(e, olcumlu) });
// Ölçülen satırı yalnız spektrometrede görünür; şekil sonradan değişirse yazılmış ölçüm sayılmaz ve kayda gitmez.
const elementDolu = (e: ElementGirdisi, olcumlu: boolean): boolean => [e.alt, e.ust, e.sertifika, ...(olcumlu ? [e.olculen] : [])].some(dolu);

export interface KontrolHali { sonuc: MaddeSonucu; elleSecilir: boolean; istenmez: boolean }
export function kimyaHali(k: DogrulamaGirdisi['kimya']): KontrolHali {
  const olcumlu = olcumluMu(k);
  const sinanan = k.elementler.filter(sinirli);
  const sonuclar = sinanan.map((e) => elementSonucu(e, olcumlu));
  if (sonuclar.includes('uygun_degil')) return { sonuc: 'uygun_degil', elleSecilir: false, istenmez: false };
  if (sinanan.length > 0 && sonuclar.every((x) => x === 'uygun')) return { sonuc: 'uygun', elleSecilir: false, istenmez: false };
  const elleSecilir = sinanan.every((e) => dolu(elementDegeri(e, olcumlu))) && k.elementler.some((e) => dolu(elementDegeri(e, olcumlu)));
  return { sonuc: elleSecilir ? k.elle : 'bakilmadi', elleSecilir, istenmez: !k.elementler.some((e) => elementDolu(e, olcumlu)) };
}
export function tekHali(t: TekGirdi): KontrolHali {
  const hesap = olcumSinirSonucu(t);
  if (hesap !== null) return { sonuc: hesap, elleSecilir: false, istenmez: false };
  return { sonuc: dolu(t.olculen) ? t.elle : 'bakilmadi', elleSecilir: dolu(t.olculen), istenmez: !sinirli(t) && !dolu(t.olculen) };
}
export const dogrulamaHalleri = (d: DogrulamaGirdisi): { kimya: KontrolHali; sertlik: KontrolHali; iletkenlik: KontrolHali } =>
  ({ kimya: kimyaHali(d.kimya), sertlik: tekHali(d.sertlik), iletkenlik: tekHali(d.iletkenlik) });

export function dogrulamaHatasi(d: DogrulamaGirdisi): string | null {
  const elementler = d.kimya.elementler.filter((e) => elementDolu(e, olcumluMu(d.kimya)));
  if (elementler.some((e) => !dolu(e.ad))) return 'Kimyasal bileşimde adı boş element var.';
  if (new Set(elementler.map((e) => elementAnahtari(e.ad))).size !== elementler.length) return 'Aynı element iki kez yazılamaz.';
  return [...elementler, d.sertlik, d.iletkenlik].some((x) => olcumSinirHatasi(x) !== null) ? 'Sahte parça kontrolünde sınırı hatalı alan var.' : null;
}

const ya = (m: string): string | null => m.trim() || null;
export function dogrulamaGovdesi(d: DogrulamaGirdisi): KmGkkDogrulama | null {
  const h = dogrulamaHalleri(d), olcumlu = olcumluMu(d.kimya);
  const tek = (ad: TekAdi) => (h[ad].istenmez ? null : { birim: ya(d[ad].birim), alt: ya(d[ad].alt), ust: ya(d[ad].ust), olculen: ya(d[ad].olculen), sekil: ya(d[ad].sekil), sonuc: h[ad].sonuc });
  const kimya = h.kimya.istenmez ? null : {
    standart: ya(d.kimya.standart)?.slice(0, 120) ?? null, sekil: ya(d.kimya.sekil), sonuc: h.kimya.sonuc,
    elementler: d.kimya.elementler.filter((e) => elementDolu(e, olcumlu)).map((e) => ({ ad: e.ad.trim(), alt: ya(e.alt), ust: ya(e.ust), sertifika: ya(e.sertifika), olculen: olcumlu ? ya(e.olculen) : null })),
  };
  const govde = { kimya, sertlik: tek('sertlik'), iletkenlik: tek('iletkenlik') };
  return Object.values(govde).every((x) => x === null) ? null : govde;
}

// Kapanan kayıt aynı tabloda okunur; sonuç kayıttakidir, yeniden hesaplanmaz.
export function kayittanDogrulama(k: KmGkkDogrulama): { d: DogrulamaGirdisi; h: ReturnType<typeof dogrulamaHalleri> } {
  const tek = (t: KmGkkDogrulama['sertlik']): TekGirdi => ({ birim: t?.birim ?? '', alt: t?.alt ?? '', ust: t?.ust ?? '', olculen: t?.olculen ?? '', sekil: t?.sekil ?? '', elle: t?.sonuc ?? 'bakilmadi' });
  const hal = (x: { sonuc: MaddeSonucu } | null): KontrolHali => ({ sonuc: x?.sonuc ?? 'bakilmadi', elleSecilir: false, istenmez: x === null });
  return {
    d: {
      kimya: {
        standart: k.kimya?.standart ?? '', sekil: k.kimya?.sekil ?? '', elle: 'bakilmadi',
        elementler: (k.kimya?.elementler ?? []).map((e) => ({ ad: e.ad, alt: e.alt ?? '', ust: e.ust ?? '', sertifika: e.sertifika ?? '', olculen: e.olculen ?? '' })),
      },
      sertlik: tek(k.sertlik), iletkenlik: tek(k.iletkenlik),
    },
    h: { kimya: hal(k.kimya), sertlik: hal(k.sertlik), iletkenlik: hal(k.iletkenlik) },
  };
}
