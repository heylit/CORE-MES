// İşin, parçasının bir hâlinde (malzeme ve statü) stokta duran kendi payı (5401).
import type { Db } from '#cekirdek/db.ts';
import { KALITE_DURUMLARI, type KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { adimGecisi, bolunmeAilesi } from '../../uretim-emirleri/disari.ts';
import { type TeslimsizEksi, teslimsizPay, yansiyanKusurlu } from '../gecen-karar-kurallar.ts';
import { binde, kararPayi, lotsuzSatirAcigi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { TeslimHam } from '../sorgular.ts';
import type { KaliteliNet } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { ilerleyinceEksiyiKapat } from './eksi-kapat.ts';
import { kaliteDegistir } from './hareket.ts';
import { enAzi } from './miras.ts';
import { siraliKilitle } from './ortak.ts';

export interface ParcaHali { malzemeId: number; statuId: number | null }
interface DuranPay { konumId: number; partiId: number | null; alinan: bigint }
export const HEPSI = 10n ** 15n;
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// İşin bu hâlde, verilen kalitede duran payı; satırları kararPayi sırasıyla.
export async function duranPay(db: Db, { malzemeId, statuId }: ParcaHali, kalite: KaliteDurumu, uretimEmriId: number, enCok = HEPSI): Promise<DuranPay[]> {
  const [satirlar, netler, tasimalar] = [
    await sorgular.kaliteBakiyeleri(db, malzemeId, statuId, [kalite], uretimEmriId), await sorgular.kaliteNetleri(db, malzemeId, statuId, kalite), await sorgular.kaliteTasimalari(db, malzemeId, statuId, kalite),
  ];
  return kararPayi(satirlar, netler, tasimalar, uretimEmriId, enCok);
}
// İşin bu hâlde serbest duranından verilen kadarı bulunduğu yerde bekler ya da kırmızı olur.
export async function serbestteniCevir(db: Db, { malzemeId, statuId }: ParcaHali, hedef: 'karar_bekliyor' | 'red', g: { kisiId: number; uretimEmriId: number; miktar: bigint; aciklama: string }): Promise<void> {
  let kalan = g.miktar;
  for (const kaynak of ['serbest', 'sartli'] as const) {
    if (kalan <= 0n) return;
    for (const a of await duranPay(db, { malzemeId, statuId }, kaynak, g.uretimEmriId, kalan)) {
      await kaliteDegistir(db, g.kisiId, { malzemeId, statuId, konumId: a.konumId, partiId: a.partiId, kaynak, hedef, miktar: a.alinan, uretimEmriId: g.uretimEmriId, aciklama: g.aciklama });
      kalan -= a.alinan;
    }
  }
}
export async function butunNetler(db: Db, { malzemeId, statuId }: ParcaHali): Promise<KaliteliNet[]> {
  const sonuc: KaliteliNet[] = [];
  for (const kalite of KALITE_DURUMLARI) for (const n of await sorgular.kaliteNetleri(db, malzemeId, statuId, kalite)) sonuc.push({ ...n, kalite });
  return sonuc;
}
// Teslim alınmadan sayıldığı için lotsuz satırda eksiye yazılmış, işin olan miktar.
export async function isinEksisi(db: Db, { malzemeId, statuId }: ParcaHali, uretimEmriId: number): Promise<bigint> {
  const eksiler = (await sorgular.kaliteNetleri(db, malzemeId, statuId, 'serbest')).filter((n) => n.uretimEmriId === uretimEmriId && n.partiId === null && binde(n.net) < 0n);
  if (eksiler.length === 0) return 0n;
  const aile = (await bolunmeAilesi(db, uretimEmriId)).map((x) => x.emirId);
  let toplam = 0n;
  for (const e of eksiler) {
    const n = await sorgular.lotsuzSatirNetleri(db, { malzemeId, konumId: e.konumId, statuId, kaliteDurumu: 'serbest', aile });
    toplam += enAzi(-binde(e.net), lotsuzSatirAcigi({ bakiye: binde(n.bakiye), kendi: binde(n.kendi), oteki: binde(n.oteki) }));
  }
  return toplam;
}
// Serbest duran ve yoldaki payından eksisi düşülmüş; eksi çıkarsa o kadarı, teslim alınmadan sayılmış bekleyen ya da kırmızı parçadır.
async function netSerbest(db: Db, hal: ParcaHali, uretimEmriId: number): Promise<bigint> {
  const alinan = (l: readonly { alinan: bigint }[]): bigint => topla(l, (x) => x.alinan);
  return alinan(await duranPay(db, hal, 'serbest', uretimEmriId)) + alinan(await duranPay(db, hal, 'sartli', uretimEmriId))
    + topla(await sorgular.serbestYoldaki(db, hal.malzemeId, hal.statuId, uretimEmriId), (t) => binde(t.miktar)) - await isinEksisi(db, hal, uretimEmriId);
}

// Önceki adımın parçası istasyona teslim alınmadan sayılmışsa: işin serbesti kadarı eksiye düşer, kalanı kararını bekleyen ya da reddedilmiş
// parçadır ve durduğu yerden alınır. Karar bekleyeni ve reddi olmayan işte null: hepsi eksiye düşer.
export interface KusurluDuran { konumId: number; partiId: number | null; kaliteDurumu: 'karar_bekliyor' | 'red'; miktar: bigint }
export interface TeslimsizGirdi { duran: KusurluDuran[]; eksi: TeslimsizEksi[] }
// kalem: sayılan adet (binde) ve ona giren miktar. dusulen: bu sayımda bekler ya da kırmızı düşülmüş olan. tekGirdi: ürüne giren tek parça budur.
export async function teslimsizGirdi(
  db: Db, g: { uretimEmriId: number; isEmriId: number | null; hal: ParcaHali; eksik: bigint; kalem: { adet: bigint; miktar: bigint }; dusulen: { bekleyen: bigint; red: bigint }; tekGirdi: boolean },
): Promise<TeslimsizGirdi | null> {
  const { uretimEmriId, isEmriId, hal, eksik, kalem, dusulen } = g, gecis = await adimGecisi(db, uretimEmriId);
  if (gecis === null) return null;
  const karantina = await sorgular.karantinaKonumlari(db);
  const duranlar = async (): Promise<KusurluDuran[]> => {
    const l: KusurluDuran[] = [];
    for (const kaliteDurumu of ['karar_bekliyor', 'red'] as const) {
      for (const { konumId, partiId, alinan } of await duranPay(db, hal, kaliteDurumu, uretimEmriId)) if (alinan > 0n && !karantina.has(konumId)) l.push({ konumId, partiId, kaliteDurumu, miktar: alinan });
    }
    return l;
  };
  let duran = await duranlar();
  if (duran.length > 0) {
    await siraliKilitle(db, ...duran.map(({ konumId, partiId, kaliteDurumu }) => ({ ...hal, konumId, partiId, kaliteDurumu })));
    duran = await duranlar();
  }
  const sayilan = !g.tekGirdi || isEmriId === null ? { bekleyen: 0, red: 0 } : yansiyanKusurlu(gecis.sonSayim(isEmriId), Number(kalem.adet) / 1000);
  const miktari = (adet: number): bigint => (BigInt(adet) * 1000n * kalem.miktar + kalem.adet - 1n) / kalem.adet;
  return teslimsizPay(eksik, { serbest: await netSerbest(db, hal, uretimEmriId), duran, beklenen: { bekleyen: miktari(sayilan.bekleyen) - dusulen.bekleyen, red: miktari(sayilan.red) - dusulen.red } });
}
// Kararını bekleyen parça yoldayken sayılmışsa teslim alınınca o kadarı bekleyen değildir: sonraki adımdadır, eksisini kapatır. Karantinadan gelen
// giriş kontrolünü bekler, ona dokunulmaz.
export async function yoldaykenSayilanBekleyeniKapat(db: Db, kisiId: number, t: TeslimHam, alinan: bigint): Promise<void> {
  const { malzemeId, statuId, partiId, uretimEmriId, kaliteDurumu: kaynak } = t;
  if (kaynak !== 'karar_bekliyor' || statuId === null || partiId === null || uretimEmriId === null) return;
  const eksik = -await netSerbest(db, { malzemeId, statuId }, uretimEmriId);
  if (eksik <= 0n || (await sorgular.karantinaKonumlari(db)).has(t.kaynakKonumId) || await adimGecisi(db, uretimEmriId) === null) return;
  await kaliteDegistir(db, kisiId, {
    malzemeId, statuId, konumId: t.hedefKonumId, partiId, kaynak, hedef: 'serbest', miktar: enAzi(alinan, eksik), uretimEmriId, aciklama: `Teslim ${t.no} · alınmadan sayılmış parça`,
  });
  await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
}
