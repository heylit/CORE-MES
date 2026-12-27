import type { SutunSecimi } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import type { GrupSayilariCevabi, SuzgecDegerleriCevabi } from '#paylasilan/sozlesme/belge-listesi.ts';
import { BAGSIZ, BELGE_GRUPLARI, DIGER_BELGE_TURLERI, MODEL_BAGLARI } from '#paylasilan/sozlesme/belge-listesi-sabitleri.ts';
import { DEGER_AZAMI } from '#paylasilan/sozlesme/belge-listesi.ts';
import type { BagModulu, BelgeTuru } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { BagKosulu, BelgeKisileri } from './sorgular.ts';

const sifirla = <K extends string>(anahtarlar: readonly K[]): Record<K, number> => Object.fromEntries(anahtarlar.map((a) => [a, 0])) as Record<K, number>;

// CZ-42: Arşiv dışındaki gruplar yalnız etkin belgeyi, Arşiv yalnız arşivdekini sayar.
export function grupSayilari(satirlar: readonly { tur: BelgeTuru; aktif: boolean; makine: boolean; n: number }[]): GrupSayilariCevabi {
  const s = { gruplar: sifirla(BELGE_GRUPLARI), digerler: sifirla(DIGER_BELGE_TURLERI), modeller: sifirla(MODEL_BAGLARI) };
  for (const { tur, aktif, makine, n } of satirlar) {
    if (!aktif) { s.gruplar.arsiv += n; continue; }
    s.gruplar.tumu += n;
    if (tur === 'teknik-resim' || tur === '3b-model' || tur === 'fotograf') s.gruplar[tur] += n;
    else { s.gruplar.diger += n; s.digerler[tur] += n; }
    if (tur === '3b-model') s.modeller[makine ? 'makine' : 'malzeme'] += n;
  }
  return s;
}

export const bagDegeri = (modul: BagModulu | null, id: number | null): string => (modul === null ? BAGSIZ : id === null ? modul : `${modul}:${String(id)}`);

export function secimdenBagKosulu(s: SutunSecimi): BagKosulu {
  const k = { haric: s.haric, malzemeler: [] as number[], istasyonlar: [] as number[], moduller: [] as BagModulu[], bagsiz: false };
  for (const d of s.degerler) {
    const [modul, id] = d.split(':', 2);
    if (d === BAGSIZ) k.bagsiz = true;
    else if (id === undefined) k.moduller.push(modul as BagModulu);
    else (modul === 'malzemeler' ? k.malzemeler : k.istasyonlar).push(Number(id));
  }
  return k;
}

// CZ-45: listede adı yazan herkes: açan, son düzenleyen, son revizyonu yükleyen. Belge kişi başına bir kez sayılır. Defterde satırı olan
// belgede yalnız defter geçer.
export function kisiSayilari(belgeler: readonly BelgeKisileri[], defter: ReadonlyMap<number, number | null>): Map<number, number> {
  const sayilar = new Map<number, number>();
  for (const b of belgeler) {
    const duzenleyen = defter.has(b.id) ? defter.get(b.id) : b.zamandanDuzenleyenId;
    for (const k of new Set([b.acanId, duzenleyen, b.yukleyenId])) if (typeof k === 'number') sayilar.set(k, (sayilar.get(k) ?? 0) + 1);
  }
  return sayilar;
}

// CZ-46: sıralı değerlerin ilk 100'ü; seçili değer sınırın dışında kalsa da (sayısı sıfır olsa da) gelir, yoksa seçim ekranda adsız kalır.
export function degerleriKes(
  sirali: readonly { deger: string; sayi: number }[], secili: readonly string[], metneUyar: (deger: string) => boolean,
): Pick<SuzgecDegerleriCevabi, 'fazla'> & { gosterilen: { deger: string; sayi: number }[] } {
  const uyan = sirali.filter((d) => metneUyar(d.deger));
  const ilk = uyan.slice(0, DEGER_AZAMI);
  const var_ = new Set(ilk.map((d) => d.deger));
  const sayi = new Map(sirali.map((d) => [d.deger, d.sayi]));
  const ek = secili.filter((d) => !var_.has(d)).map((d) => ({ deger: d, sayi: sayi.get(d) ?? 0 }));
  const uyanEk = ek.filter((d) => sayi.has(d.deger) && metneUyar(d.deger)).length;
  return { gosterilen: [...ilk, ...ek], fazla: uyan.length - ilk.length - uyanEk };
}
