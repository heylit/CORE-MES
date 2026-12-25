import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari, emirlerinKatildigi, emirMalzemeleri } from '../../uretim-emirleri/disari.ts';
import { SATIN_ALINAN_KABULLER, bindenMetin, disaridakiMalzeme, revizyonUyusmuyor } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// Emirlerin bugünkü açık işi: üste katılmış kol katıldığı emirdir (kol katılıp o da katılmış olabilir). Kapalı ve iptal emir haritada yoktur.
async function acikIsler(db: Db, emirIdleri: readonly number[]): Promise<Map<number, { id: number; urun: number | null }>> {
  const katildigi = new Map<number, number>();
  for (let sorulacak = [...new Set(emirIdleri)]; sorulacak.length > 0;) {
    const ustler = [...await emirlerinKatildigi(db, sorulacak)];
    for (const [id, k] of ustler) katildigi.set(id, k.emirId);
    sorulacak = [...new Set(ustler.map(([, k]) => k.emirId))].filter((id) => !katildigi.has(id));
  }
  const isi = (id: number): number => { let k = id; while (katildigi.has(k)) k = katildigi.get(k)!; return k; };
  const isler = [...new Set(emirIdleri.map(isi))];
  const durumlar = await emirDurumlari(db, isler);
  const urunler = await emirMalzemeleri(db, isler);
  return new Map(emirIdleri.flatMap((id) => {
    const is = isi(id);
    return (ACIK_EMIR_DURUMLARI as readonly (string | undefined)[]).includes(durumlar.get(is)) ? [[id, { id: is, urun: urunler.get(is)?.malzemeNo ?? null }] as const] : [];
  }));
}

// kabuldeBekleyenHaric: satın alınıp girişte karar bekleyen lotu çağıran ayrıca sayıyor (girisKontroluBekleyenleri); aynı bakiye iki kez girmez.
// yururlukte: dışarıda malzemesi olan kartların yürürlükteki revizyonunu verir (revizyonu ayrılmayan kart haritada yoktur); farklı revizyondaki miktar sayılmaz (serbestRevizyonlari gibi). Miktarı olmayan
// kart haritada yoktur. Yetki denetlemez.
export async function islerinDisaridakiMalzemesi(
  db: Db, malzemeIdler: readonly number[], secenek: { kabuldeBekleyenHaric?: boolean; yururlukte?: (malzemeIdler: readonly number[]) => Promise<ReadonlyMap<number, string>> } = {},
): Promise<Map<number, string>> {
  if (malzemeIdler.length === 0) return new Map();
  const satirlar = await sorgular.disaridakiNetler(db, [...new Set(malzemeIdler)], SATIN_ALINAN_KABULLER);
  if (satirlar.length === 0) return new Map();
  const isler = await acikIsler(db, satirlar.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])));
  const miktarlar = disaridakiMalzeme(satirlar, (id) => isler.get(id) ?? null, secenek.kabuldeBekleyenHaric === true);
  const yururlukte = secenek.yururlukte === undefined || miktarlar.size === 0 ? null : await secenek.yururlukte([...miktarlar.keys()]);
  return new Map([...miktarlar].flatMap(([malzemeId, l]) => {
    const rev = yururlukte?.get(malzemeId) ?? null;
    const m = l.reduce((t, x) => (rev !== null && revizyonUyusmuyor(x.revizyon, rev) === true ? t : t + x.miktar), 0n);
    return m > 0n ? [[malzemeId, bindenMetin(m)] as const] : [];
  }));
}
