// İşin, parçasının bir hâlinde (malzeme ve statü) stokta duran payı (5401); hesabı birlikte yürüyen kolların payı da içindedir (5386).
import type { Db } from '#cekirdek/db.ts';
import { KALITE_DURUMLARI, type KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { adimGecisi, bolunmeAilesi } from '../../uretim-emirleri/disari.ts';
import { type TeslimsizEksi, teslimsizPay, yansiyanKusurlu } from '../gecen-karar-kurallar.ts';
import { binde, kararPayi, lotsuzSatirAcigi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { TeslimHam } from '../sorgular.ts';
import type { KaliteliNet } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { hesaplariylaOku, isleriyle, kendisiOnce, type PaySahibi, sayaninPayi } from './aile-payi.ts';
import { ilerleyinceEksiyiKapat } from './eksi-kapat.ts';
import { kaliteDegistir } from './hareket.ts';
import { enAzi } from './miras.ts';
import { siraliKilitle } from './ortak.ts';
import type { DonusumGirisi } from '../tutan-kurallar.ts';
import { type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';

export interface ParcaHali { malzemeId: number; statuId: number | null }
interface DuranPay { konumId: number; partiId: number | null; alinan: bigint }
export const HEPSI = 10n ** 15n;
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// İşin bu hâlde, verilen kalitede duran payı; satırları kararPayi sırasıyla.
export async function duranPay(db: Db, { malzemeId, statuId }: ParcaHali, kalite: KaliteDurumu, sahip: PaySahibi, enCok = HEPSI): Promise<DuranPay[]> {
  const { satirlar, netler, tasimalar } = await hesaplariylaOku(sahip, {
    satirlar: await sorgular.kaliteBakiyeleri(db, malzemeId, statuId, [kalite], sahip.is), netler: await sorgular.kaliteNetleri(db, malzemeId, statuId, kalite), tasimalar: await sorgular.kaliteTasimalari(db, malzemeId, statuId, kalite),
  });
  return kararPayi(satirlar, netler, tasimalar, sahip.kok, enCok);
}
// İşin bu hâlde serbest duranından verilen kadarı bulunduğu yerde bekler, kırmızı ya da şartlı olur. Döner: yazılan hareketler.
export async function serbestteniCevir(db: Db, { malzemeId, statuId }: ParcaHali, hedef: 'karar_bekliyor' | 'red' | 'sartli', g: { kisiId: number; sahip: PaySahibi; miktar: bigint; aciklama: string; tutan: TutanKaydi | null }): Promise<DonusumGirisi[]> {
  const cevrilenler: DonusumGirisi[] = [];
  let kalan = g.miktar;
  for (const kimin of kendisiOnce(g.sahip)) for (const kaynak of hedef === 'sartli' ? ['serbest'] as const : ['serbest', 'sartli'] as const) {
    if (kalan <= 0n) return cevrilenler;
    for (const { konumId, partiId, alinan } of await duranPay(db, { malzemeId, statuId }, kaynak, kimin, kalan)) {
      const yer = { malzemeId, statuId, konumId, partiId };
      for (const x of await isleriyle(db, g.sahip, { ...yer, kalite: kaynak }, alinan)) {
        const hareketId = await kaliteDegistir(db, g.kisiId, { ...yer, kaynak, hedef, ...x, aciklama: g.aciklama });
        if (g.tutan !== null) await tutmaHareketiniYaz(db, { ...g.tutan, olay: 'tut', hareketId, kisiId: g.kisiId });
        cevrilenler.push({ hareketId, miktar: x.miktar, kalite: hedef });
      }
      kalan -= alinan;
    }
  }
  return cevrilenler;
}
export async function butunNetler(db: Db, { malzemeId, statuId }: ParcaHali): Promise<KaliteliNet[]> {
  const sonuc: KaliteliNet[] = [];
  for (const kalite of KALITE_DURUMLARI) for (const n of await sorgular.kaliteNetleri(db, malzemeId, statuId, kalite)) sonuc.push({ ...n, kalite });
  return sonuc;
}
// Teslim alınmadan sayıldığı için lotsuz satırda eksiye yazılmış, işin olan miktar.
export async function isinEksisi(db: Db, { malzemeId, statuId }: ParcaHali, sahip: PaySahibi): Promise<bigint> {
  const { netler } = await hesaplariylaOku(sahip, { satirlar: [], netler: await sorgular.kaliteNetleri(db, malzemeId, statuId, 'serbest'), tasimalar: [] });
  const eksiler = netler.filter((n) => n.uretimEmriId === sahip.kok && n.partiId === null && binde(n.net) < 0n);
  if (eksiler.length === 0) return 0n;
  const aile = (await bolunmeAilesi(db, sahip.is)).map((x) => x.emirId);
  let toplam = 0n;
  for (const e of eksiler) {
    const n = await sorgular.lotsuzSatirNetleri(db, { malzemeId, konumId: e.konumId, statuId, kaliteDurumu: 'serbest', aile });
    toplam += enAzi(-binde(e.net), lotsuzSatirAcigi({ bakiye: binde(n.bakiye), kendi: binde(n.kendi), oteki: binde(n.oteki) }));
  }
  return toplam;
}
// Serbest duran ve yoldaki payından eksisi düşülmüş; eksi çıkarsa o kadarı, teslim alınmadan sayılmış bekleyen ya da kırmızı parçadır.
export async function netSerbest(db: Db, hal: ParcaHali, sahip: PaySahibi): Promise<bigint> {
  const alinan = (l: readonly { alinan: bigint }[]): bigint => topla(l, (x) => x.alinan);
  return alinan(await duranPay(db, hal, 'serbest', sahip)) + alinan(await duranPay(db, hal, 'sartli', sahip))
    + topla(await sorgular.serbestYoldaki(db, hal.malzemeId, hal.statuId, sahip.uyeler), (t) => binde(t.miktar)) - await isinEksisi(db, hal, sahip);
}

// Sayan iş ve ona katılmış kollar: kolun parçasının önceki operasyondaki şartı kolun hareketlerindedir.
export async function sayaninIsleri(db: Db, uretimEmriId: number): Promise<number[]> {
  const gecis = await adimGecisi(db, uretimEmriId, { sayimda: true });
  return gecis === null ? [uretimEmriId] : [...sayaninPayi(gecis, uretimEmriId).uyeler];
}

// Sayım hesabı kalitenin sonradan kabul ettiği parçayı bilmez. Beklenen kırmızının, ailede (yolda da) kırmızısı kalmamış ve kabul edilmiş olan kadarı.
async function kabulEdilmisRed(db: Db, { malzemeId, statuId }: ParcaHali, uretimEmriId: number, red: bigint): Promise<bigint> {
  if (red <= 0n) return 0n;
  const aile = (await bolunmeAilesi(db, uretimEmriId)).map((x) => x.emirId), kabul = binde(await sorgular.kabulEdilenKirmizi(db, { malzemeId, statuId, aile }));
  if (kabul <= 0n) return 0n;
  const kalan = topla((await sorgular.kaliteNetleri(db, malzemeId, statuId, 'red')).filter((n) => aile.includes(n.uretimEmriId)), (n) => binde(n.net) + binde(n.yolda));
  const kirmizisiz = red - (kalan > 0n ? kalan : 0n);
  return kirmizisiz <= 0n ? 0n : enAzi(kabul, kirmizisiz);
}

// Önceki adımın parçası istasyona teslim alınmadan sayılmışsa: işin serbesti kadarı eksiye düşer, kalanı kararını bekleyen ya da reddedilmiş
// parçadır ve durduğu yerden alınır. Karar bekleyeni ve reddi olmayan işte null: hepsi eksiye düşer.
export interface KusurluDuran { konumId: number; partiId: number | null; kaliteDurumu: 'sartli' | 'karar_bekliyor' | 'red'; miktar: bigint }
export interface TeslimsizGirdi { duran: KusurluDuran[]; eksi: TeslimsizEksi[] }
// kalem: sayılan adet (binde) ve ona giren miktar. dusulen: bu sayımda bekler ya da kırmızı düşülmüş olan. tekGirdi: ürüne giren tek parça budur.
export async function teslimsizGirdi(
  db: Db, g: { uretimEmriId: number; isEmriId: number | null; hal: ParcaHali; eksik: bigint; kalem: { adet: bigint; miktar: bigint }; dusulen: { bekleyen: bigint; red: bigint }; tekGirdi: boolean },
): Promise<TeslimsizGirdi | null> {
  const { uretimEmriId, isEmriId, hal, eksik, kalem, dusulen } = g, gecis = await adimGecisi(db, uretimEmriId, { sayimda: true });
  if (gecis === null) return null;
  const sahip = sayaninPayi(gecis, uretimEmriId);
  const karantina = await sorgular.karantinaKonumlari(db);
  const duranlar = async (): Promise<(KusurluDuran & { kaliteDurumu: 'karar_bekliyor' | 'red' })[]> => {
    const l: (KusurluDuran & { kaliteDurumu: 'karar_bekliyor' | 'red' })[] = [];
    for (const kaliteDurumu of ['karar_bekliyor', 'red'] as const) {
      for (const { konumId, partiId, alinan } of await duranPay(db, hal, kaliteDurumu, sahip)) if (alinan > 0n && !karantina.has(konumId)) l.push({ konumId, partiId, kaliteDurumu, miktar: alinan });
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
  const red = miktari(sayilan.red) - dusulen.red;
  const serbest = await netSerbest(db, hal, sahip);
  const pay = teslimsizPay(eksik, { serbest, duran, beklenen: { bekleyen: miktari(sayilan.bekleyen) - dusulen.bekleyen, red: red - await kabulEdilmisRed(db, hal, uretimEmriId, red) } });
  return kardesinSartlisiyla(db, hal, sahip, pay, serbest);
}
// 5729: partinin kendi serbestinin (yoldaki dahil) yetmediği parça, bölündüğü işin öteki partisinin lotunda duran şartlı parçadır: oradan şartıyla
// alınır, serbest sayılıp eksiye yazılmaz. Partinin hesabına bağlanmış görünen ama öteki partinin lotunda duran şartlı da ötekinindir.
async function kardesinSartlisiyla(db: Db, hal: ParcaHali, sahip: PaySahibi, pay: TeslimsizGirdi, serbest: bigint): Promise<TeslimsizGirdi> {
  const eksi = topla(pay.eksi.filter((x) => x.kalite === 'serbest'), (x) => x.miktar);
  const kardesler = eksi <= 0n ? [] : (await bolunmeAilesi(db, sahip.is)).map((x) => x.emirId).filter((e) => !sahip.uyeler.includes(e));
  let satirlar = kardesler.length === 0 ? [] : await sorgular.islerinSartlisi(db, { ...hal, isler: kardesler });
  if (satirlar.length === 0) return pay;
  await siraliKilitle(db, ...satirlar.map(({ konumId, partiId }) => ({ ...hal, konumId, partiId, kaliteDurumu: 'sartli' as const })));
  satirlar = await sorgular.islerinSartlisi(db, { ...hal, isler: kardesler });
  const lotlari = new Set<number | null>(satirlar.map((x) => x.partiId));
  const kendi = serbest - topla((await duranPay(db, hal, 'sartli', sahip)).filter((x) => lotlari.has(x.partiId)), (x) => x.alinan);
  let kalan = eksi - enAzi(eksi, kendi > 0n ? kendi : 0n);
  const alinan: KusurluDuran[] = [];
  for (const { konumId, partiId, serbest: duran } of satirlar) {
    const miktar = enAzi(kalan, binde(duran));
    if (miktar <= 0n) continue;
    alinan.push({ konumId, partiId, kaliteDurumu: 'sartli', miktar });
    kalan -= miktar;
  }
  const alinanToplam = topla(alinan, (x) => x.miktar);
  return { duran: [...pay.duran, ...alinan], eksi: pay.eksi.map((x) => (x.kalite === 'serbest' ? { ...x, miktar: x.miktar - alinanToplam } : x)).filter((x) => x.miktar > 0n) };
}
// Kararını bekleyen parça yoldayken sayılmışsa teslim alınınca o kadarı bekleyen değildir: sonraki adımdadır, eksisini kapatır. Karantinadan gelen
// giriş kontrolünü bekler, ona dokunulmaz.
export async function yoldaykenSayilanBekleyeniKapat(db: Db, kisiId: number, t: TeslimHam, alinan: bigint): Promise<void> {
  const { malzemeId, statuId, partiId, uretimEmriId, kaliteDurumu: kaynak } = t;
  if (kaynak !== 'karar_bekliyor' || statuId === null || partiId === null || uretimEmriId === null) return;
  const gecis = (await sorgular.karantinaKonumlari(db)).has(t.kaynakKonumId) ? null : await adimGecisi(db, uretimEmriId);
  const eksik = gecis === null ? 0n : -await netSerbest(db, { malzemeId, statuId }, sayaninPayi(gecis, uretimEmriId));
  if (eksik <= 0n) return;
  await kaliteDegistir(db, kisiId, {
    malzemeId, statuId, konumId: t.hedefKonumId, partiId, kaynak, hedef: 'serbest', miktar: enAzi(alinan, eksik), uretimEmriId, aciklama: `Teslim ${t.no} · alınmadan sayılmış parça`,
  });
  await ilerleyinceEksiyiKapat(db, kisiId, uretimEmriId, malzemeId);
}
