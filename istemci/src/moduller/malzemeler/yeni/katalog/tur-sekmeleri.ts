import type { Sekme } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { turAdi, turOf } from './kategori.ts';
import { fasetDegerleri, type FiltreSecimi } from './liste.ts';

// 4715: katalogun tür sekmeleri. Sekme ayrı bir süzgeç değildir; `sec.tur` seçimini gösterir ve yazar. Sayısı, basılınca
// listede kalacak kart sayısıdır.
export const TUMU = 'tumu';
export const KARMA = 'karma';
// Aile, sınıf ve parça tipi türün altındadır; tür değişince kalmaz. Kalite ve form gibi alanlar yalnız hammaddede doludur,
// başka türde kalırsa liste sessizce boşalır.
const TUR_ALTI = ['tur', 'aile', 'sinif', 'tip'];
const HAMMADDE_ALANI = ['kalite', 'form', 'durum', 'yuzey', 'olcu'];
export const TUR_SIRASI = ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas', 'ticari_mal', 'hizmet'] as const;

// Sekmenin kendi sütunları; Kod her zaman ilk sütundur. Tümü'nde kişinin genel sütun tercihi geçerlidir.
const TUR_SUTUNLARI: Readonly<Record<string, readonly string[]>> = {
  hammadde: ['kalite', 'form', 'olcu', 'stok', 'bosta', 'kayitIzi', 'onay', 'onaylayan'],
  yarimamul: ['ad', 'resim', 'rev', 'musteri', 'stok', 'bosta', 'kayitIzi', 'onay', 'onaylayan'],
  mamul: ['ad', 'resim', 'rev', 'musteri', 'stok', 'bosta', 'kayitIzi', 'onay', 'onaylayan'],
  sarf: ['ad', 'aile', 'stok', 'bosta', 'tedarikci', 'kayitIzi', 'onay', 'onaylayan'],
  demirbas: ['ad', 'aile', 'stok', 'bosta', 'tedarikci', 'kayitIzi', 'onay', 'onaylayan'],
  ticari_mal: ['ad', 'stok', 'bosta', 'tedarikci', 'erp', 'kayitIzi', 'onay', 'onaylayan'],
  hizmet: ['ad', 'aile', 'tedarikci', 'kayitIzi', 'onay', 'onaylayan'],
};

// Tek türün seçili olduğu sekme; tür seçilmemişse ya da birden çoksa null.
export function seciliTur(sec: FiltreSecimi): string | null {
  const l = fasetDegerleri(sec, 'tur');
  return l.length === 1 ? l[0]! : null;
}

export function seciliSekme(sec: FiltreSecimi): string {
  return seciliTur(sec) ?? (fasetDegerleri(sec, 'tur').length > 1 ? KARMA : TUMU);
}

export function turSekmeleri(kayitlar: readonly KartKaydi[], sec: FiltreSecimi, b: KuralBaglami): Sekme<string>[] {
  const secili = fasetDegerleri(sec, 'tur');
  const varOlan = new Set([...kayitlar.map((x) => turOf(x)), ...secili]);
  const adet = (sekme: string) => K.filtreUygula(kayitlar, sekmeSec(sec, sekme), undefined, b).length;
  const turler = [...TUR_SIRASI, ...[...varOlan].filter((t) => !(TUR_SIRASI as readonly string[]).includes(t))]
    .filter((t) => varOlan.has(t)).map((t) => ({ t, n: adet(t) })).filter(({ t, n }) => n > 0 || secili.includes(t));
  return [
    { anahtar: TUMU, baslik: `Tümü ${String(adet(TUMU))}` },
    ...turler.map(({ t, n }) => ({ anahtar: t, baslik: `${turAdi(t, b)} ${String(n)}` })),
    ...(secili.length > 1 ? [{ anahtar: KARMA, baslik: `Seçili ${String(secili.length)} tür` }] : []),
  ];
}

export function sekmeSec(sec: FiltreSecimi, sekme: string): FiltreSecimi {
  if (sekme === KARMA) return sec;
  const dusen = sekme === TUMU || sekme === 'hammadde' ? TUR_ALTI : [...TUR_ALTI, ...HAMMADDE_ALANI];
  const kalan: FiltreSecimi = Object.fromEntries(Object.entries(sec).filter(([k]) => !dusen.includes(k)));
  return sekme === TUMU ? kalan : { ...kalan, tur: [sekme] };
}

export function turGizlileri(tur: string, hepsi: readonly string[]): string[] {
  const gorunen = TUR_SUTUNLARI[tur];
  return gorunen ? hepsi.filter((a) => !gorunen.includes(a)) : [];
}

// Sekmenin sütunları kendi sırasıyla gelir, kişinin sonradan açtıkları arkada kalır; Kod hep başta.
export function turSirasi<S extends { anahtar: string }>(sutunlar: readonly S[], tur: string | null): S[] {
  const sira = tur === null ? undefined : TUR_SUTUNLARI[tur];
  if (!sira) return [...sutunlar];
  const yeri = (s: S) => (s.anahtar === 'malzeme' ? -1 : sira.includes(s.anahtar) ? sira.indexOf(s.anahtar) : sira.length);
  return [...sutunlar].sort((a, z) => yeri(a) - yeri(z));
}
