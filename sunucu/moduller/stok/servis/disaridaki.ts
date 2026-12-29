import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { musterininKartlari } from '../../malzemeler/disari.ts';
import { emirDurumlari, emirlerinKatildigi, emirMalzemeleri } from '../../uretim-emirleri/disari.ts';
import { SATIN_ALINAN_KABULLER, binde, bindenMetin, disaridakiMalzeme, revizyonUyusmuyor } from '../kurallar.ts';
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
  db: Db, malzemeIdler: readonly number[], secenek: { kabuldeBekleyenHaric?: boolean; yururlukte?: YururlukteOkuru } = {},
): Promise<Map<number, string>> {
  if (malzemeIdler.length === 0) return new Map();
  const satirlar = await sorgular.disaridakiNetler(db, [...new Set(malzemeIdler)], SATIN_ALINAN_KABULLER);
  if (satirlar.length === 0) return new Map();
  const isler = await acikIsler(db, satirlar.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])));
  const miktarlar = disaridakiMalzeme(satirlar, (id) => isler.get(id) ?? null, secenek.kabuldeBekleyenHaric === true);
  return yururluktekiler(miktarlar, secenek.yururlukte);
}
type YururlukteOkuru = (malzemeIdler: readonly number[]) => Promise<ReadonlyMap<number, string>>;
async function yururluktekiler(miktarlar: ReadonlyMap<number, readonly { revizyon: string | null; miktar: bigint }[]>, oku: YururlukteOkuru | undefined): Promise<Map<number, string>> {
  const yururlukte = oku === undefined || miktarlar.size === 0 ? null : await oku([...miktarlar.keys()]);
  return new Map([...miktarlar].flatMap(([malzemeId, l]) => {
    const rev = yururlukte?.get(malzemeId) ?? null;
    const m = l.reduce((t, x) => (rev !== null && revizyonUyusmuyor(x.revizyon, rev) === true ? t : t + x.miktar), 0n);
    return m > 0n ? [[malzemeId, bindenMetin(m)] as const] : [];
  }));
}

// 4890: satın alınıp gelmiş, girişte kalite kararı bekleyen miktar (kart -> numeric metin); bekleyeni olmayan kart haritada yoktur. İade
// gelişi satın alınan mal değildir, sayılmaz. yururlukte: yukarıdaki gibi; kabul edilse de serbestte sayılmayacak eski revizyon sayılmaz.
export async function girisKontroluBekleyenleri(db: Db, malzemeIdler: readonly number[], yururlukte?: YururlukteOkuru): Promise<Map<number, string>> {
  if (malzemeIdler.length === 0) return new Map();
  const miktarlar = new Map<number, { revizyon: string | null; miktar: bigint }[]>();
  for (const s of await sorgular.girisKontroluBekleyenToplamlari(db, [...new Set(malzemeIdler)], SATIN_ALINAN_KABULLER)) {
    miktarlar.set(s.malzemeId, [...miktarlar.get(s.malzemeId) ?? [], { revizyon: s.revizyon, miktar: binde(s.bekleyen) }]);
  }
  return yururluktekiler(miktarlar, yururlukte);
}

// 5459: yukarıdaki sayıların içinden müşterilerin lotlarında olan, kart ve müşteri başına. İhtiyaç hesabı bunu yalnız o müşterinin işine verir.
// Bütün miktarı müşterinin olan kart girmez: orada stoğu kart söyler. disarida, kabuldeBekleyenHaric okumasının karşılığıdır.
export interface MusteriArzi { malzemeId: number; firmaId: number; serbest: string; disarida: string; bekleyen: string }
export async function musteriArzlari(db: Db, malzemeIdler: readonly number[], secenek: { kabuldeBekleyenHaric?: boolean; yururlukte?: YururlukteOkuru } = {}): Promise<MusteriArzi[]> {
  const hepsi = await sorgular.kartlarinMusteriLotlari(db, malzemeIdler);
  if (hepsi.length === 0) return [];
  const kartinin = await musterininKartlari(db, [...new Set(hepsi.map((x) => x.malzemeId))]);
  const lotlar = hepsi.filter((x) => !kartinin.has(x.malzemeId));
  if (lotlar.length === 0) return [];
  const nolar = [...new Set(lotlar.map((x) => x.malzemeId))];
  const dis = await sorgular.disaridakiNetler(db, nolar, SATIN_ALINAN_KABULLER);
  const bek = await sorgular.girisKontroluBekleyenToplamlari(db, nolar, SATIN_ALINAN_KABULLER);
  const isler = await acikIsler(db, dis.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])));
  const grupla = (l: readonly { malzemeId: number; revizyon: string | null; miktar: string }[]): Map<number, { revizyon: string | null; miktar: bigint }[]> => {
    const m = new Map<number, { revizyon: string | null; miktar: bigint }[]>();
    for (const x of l) m.set(x.malzemeId, [...m.get(x.malzemeId) ?? [], { revizyon: x.revizyon, miktar: binde(x.miktar) }]);
    return m;
  };
  const sonuc: MusteriArzi[] = [];
  for (const firmaId of [...new Set(lotlar.map((x) => x.sahip))].sort((a, b) => a - b)) {
    const onun = lotlar.filter((x) => x.sahip === firmaId), partiler = new Set(onun.map((x) => x.partiId));
    const oku = (m: ReadonlyMap<number, readonly { revizyon: string | null; miktar: bigint }[]>) => yururluktekiler(m, secenek.yururlukte);
    const [serbest, disarida, bekleyen] = [
      await oku(grupla(onun.map((x) => ({ ...x, miktar: x.serbest })))),
      await oku(disaridakiMalzeme(dis.filter((x) => x.partiId !== null && partiler.has(x.partiId)), (id) => isler.get(id) ?? null, secenek.kabuldeBekleyenHaric === true)),
      await oku(grupla(bek.filter((x) => x.partiId !== null && partiler.has(x.partiId)).map((x) => ({ ...x, miktar: x.bekleyen })))),
    ];
    for (const malzemeId of nolar) {
      const x = { malzemeId, firmaId, serbest: serbest.get(malzemeId) ?? '0', disarida: disarida.get(malzemeId) ?? '0', bekleyen: bekleyen.get(malzemeId) ?? '0' };
      if ([x.serbest, x.disarida, x.bekleyen].some((m) => Number(m) > 0)) sonuc.push(x);
    }
  }
  return sonuc;
}
