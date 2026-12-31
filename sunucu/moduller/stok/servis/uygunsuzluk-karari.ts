import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { cekmeSirasi } from '../aile-payi-kurallar.ts';
import { binde, type KararNeti, type KararTasimasi } from '../kurallar.ts';
import { ayniLot, KARAR_ICIN_ALINDI, type KararYeri, kirmizidanEksileniDus, type LotPayi, type LotYeri, type RedHareketi, type RedSonucu, type RedUcu, type RedYeri, UYGUNSUZLUK_SURUYOR, uygunsuzluksuzHal } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { girisiAyri, hesaplariylaOku, isleriyle, type PaySahibi } from './aile-payi.ts';
import { kaliteDegistir } from './hareket.ts';
import { type OkunanRedler, soyluPaylar } from './kirmizi-soyu.ts';
import { type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';

// 5383: uygunsuzluğa alınmış parçanın kaynağı ve uygunsuzluk sürerken verilen kararın o parçaya işlenmesi.

// Karantina defteri (hangi hareketi hangi uygunsuzluk yazdı) Kalite Merkezi'nindir; stok onu ithal edemez, bağı sunucu/kablolama kurar. Bağ yokken
// hiçbir kırmızı parça uygunsuzluğun sayılmaz.
// birakmaz: uygunsuzluk bırakmayan bir kararla (Hurda gibi) kapanmış ya da silinmiş.
export type KarantinaSahibiCozucusu = (db: Db, hareketIdler: readonly number[]) => Promise<ReadonlyMap<number, { kimlik: string; birakmaz: boolean; acik?: boolean }>>;
export type KarantinaDefteriYazicisi = (db: Db, ncrKimlik: string, hareketId: number, kisiId: number, olay: 'cek' | 'tut') => Promise<void>;
let sahibiCozucu: KarantinaSahibiCozucusu | null = null;
let defterYazici: KarantinaDefteriYazicisi | null = null;
export function karantinaSahibiCozucusuKaydet(c: KarantinaSahibiCozucusu | null): void { sahibiCozucu = c; }
export function karantinaDefteriYazicisiKaydet(y: KarantinaDefteriYazicisi | null): void { defterYazici = y; }

// kullanilabilir: yoldaki teslime ayrılan düşülmüş.
export interface RedSatiri extends RedYeri { karantina: boolean; kullanilabilir: bigint; ayrilan: bigint }
// birakmayan: bırakmayan kararla (Hurda gibi) kapanmış uygunsuzluklar; birakan: ötekiler, açık olanlar ikisinde de yoktur.
export interface LotunRedi extends RedSonucu { satirlar: RedSatiri[]; birakmayan?: ReadonlySet<string>; birakan?: ReadonlySet<string> }
async function redHareketleriniOku(db: Db, partiIdler: readonly number[]): Promise<OkunanRedler> {
  const ham = await sorgular.partilerinRedHareketleri(db, partiIdler);
  const tasimalar = ham.filter((h) => h.tur === 'transfer').map((h) => h.id);
  const sahipler = sahibiCozucu === null || tasimalar.length === 0 ? new Map() as Awaited<ReturnType<KarantinaSahibiCozucusu>> : await sahibiCozucu(db, tasimalar);
  const uc = (partiId: number | null, konumId: number | null, statuId: number | null, kalite: KaliteDurumu): RedUcu | null => (konumId === null ? null : { partiId, konumId, statuId, kalite });
  return {
    birakmayan: new Set([...sahipler.values()].filter((u) => u.birakmaz).map((u) => u.kimlik)),
    birakan: [...sahipler.values()].filter((u) => !u.birakmaz && u.acik !== true).map((u) => u.kimlik),
    hareketler: ham.map((h): RedHareketi => ({
      id: h.id, islem: h.islem, tur: h.tur, miktar: binde(h.miktar), uretimEmriId: h.uretimEmriId, aciklama: h.aciklama, uretimGirisi: h.uretimGirisi, geriCevirme: h.geriCevirme,
      geriAlinanId: h.geriAlinanId, donenCikisId: h.donenCikisId, sahip: sahipler.get(h.id)?.kimlik ?? null, sartliDonen: h.sartliDonen, zaman: BigInt(h.zaman),
      kaynak: uc(h.kaynakPartiId, h.kaynakKonumId, h.kaynakStatuId, h.kaynakKalite), hedef: uc(h.hedefPartiId, h.hedefKonumId, h.hedefStatuId, h.hedefKalite),
    })),
  };
}
export async function lotlarinRedPaylari(db: Db, partiIdler: readonly number[]): Promise<Map<number, LotunRedi>> {
  const idler = [...new Set(partiIdler)];
  if (idler.length === 0) return new Map();
  const bakiyeler = await sorgular.partilerinRedBakiyeleri(db, idler);
  const satirlar = new Map(idler.map((partiId) => [partiId, bakiyeler.filter((b) => b.partiId === partiId)
    .map((b): RedSatiri => ({ konumId: b.konumId, statuId: b.statuId, karantina: b.karantina, kullanilabilir: binde(b.kullanilabilir), ayrilan: binde(b.ayrilan) }))]));
  const birakmayan = new Set<string>(), birakan = new Set<string>();
  const paylar = await soyluPaylar(db, new Map([...satirlar].map(([p, l]) => [p, l.map((x) => ({ ...x, miktar: x.kullanilabilir + x.ayrilan }))])), async (l) => {
    const okunan = await redHareketleriniOku(db, l);
    for (const kimlik of okunan.birakmayan) birakmayan.add(kimlik);
    for (const kimlik of okunan.birakan) birakan.add(kimlik);
    return okunan;
  });
  return new Map(idler.map((partiId) => [partiId, { ...paylar.get(partiId)!, satirlar: satirlar.get(partiId)!, birakmayan, birakan }]));
}

export type Parca = { malzemeId: number; statuId: number | null };

// Parçanın, kararı beklerken uygunsuzluğa alınmış payları: açık ya da kapanmış uygunsuzlukların hepsi, bütün lotlarda.
export async function bekleyenPaylar(db: Db, { malzemeId, statuId }: Parca): Promise<LotPayi[]> {
  const lotlar = await lotlarinRedPaylari(db, await sorgular.bekleyeniKirmiziPartiler(db, malzemeId, statuId));
  return [...lotlar].flatMap(([partiId, { paylar }]) =>
    paylar.filter((p) => p.tur === 'uygunsuzluk' && p.onceki === 'karar_bekliyor' && p.statuId === statuId).map((p) => ({ ...p, partiId })));
}
export interface BekleyenHal { satirlar: KararYeri[]; netler: KararNeti[]; tasimalar: KararTasimasi[] }
// Parçanın bekleyen bölümü, uygunsuzluk hiç açılmamış gibi. İşin kendi lotu önce gelir; null: netler olduğu gibi, işlerin kendi adıyla.
export async function uygunsuzluksuzOku(db: Db, { malzemeId, statuId }: Parca, paylar: readonly LotPayi[], sahip: PaySahibi | null): Promise<BekleyenHal> {
  const satirlar = await sorgular.kaliteBakiyeleri(db, malzemeId, statuId, paylar.length > 0 ? ['karar_bekliyor', 'red'] : ['karar_bekliyor'], sahip?.is ?? null);
  const tasimalar: KararTasimasi[] = await sorgular.kaliteTasimalari(db, malzemeId, statuId, 'karar_bekliyor');
  // Açılışı işsiz yazılmış payın neti eski yerinde kalır; kırmızıyken taşındıysa parça işin adı yazılmadan taşınmış gibi izlenir.
  if (paylar.some((p) => p.uretimEmriId === null)) {
    tasimalar.push(...(await sorgular.kaliteTasimalari(db, malzemeId, statuId, 'red')).map((t) => ({ ...t, uretimEmriId: null })));
  }
  const netler = await sorgular.kaliteNetleri(db, malzemeId, statuId, 'karar_bekliyor');
  const hal = uygunsuzluksuzHal(satirlar, netler, paylar);
  const kirmizi = paylar.some((p) => p.uretimEmriId === null) ? await sorgular.kaliteNetleri(db, malzemeId, statuId, 'red') : [];
  const okunan = { ...hal, netler: kirmizidanEksileniDus(hal, kirmizi), tasimalar };
  return sahip === null ? okunan : hesaplariylaOku(sahip, okunan);
}

// Hareketin sahibi uygunsuzluk olarak kalır; defterde yoksa parça kapanışta bırakılamaz.
async function payiYaz(db: Db, kisiId: number, malzemeId: number, p: LotPayi, olay: 'cek' | 'tut', kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: bigint, aciklama: string): Promise<void> {
  const id = await kaliteDegistir(db, kisiId, {
    malzemeId, statuId: p.statuId, konumId: p.konumId, partiId: p.partiId, kaynak, hedef, miktar, uretimEmriId: p.uretimEmriId, aciklama, azOnceKondu: kaynak !== 'red', izlenmeyen: miktar,
  });
  await defterYazici!(db, p.sahip!, id, kisiId, olay);
}
export const uygunsuzluktanCek = (db: Db, kisiId: number, malzemeId: number, p: LotPayi, miktar: bigint, hedef: KaliteDurumu, ek: string): Promise<void> =>
  payiYaz(db, kisiId, malzemeId, p, 'cek', 'red', hedef, miktar, `${KARAR_ICIN_ALINDI}${ek}`);
export const uygunsuzlugaGeriVer = (db: Db, kisiId: number, malzemeId: number, p: LotPayi, miktar: bigint, kaynak: KaliteDurumu, aciklama: string): Promise<void> =>
  payiYaz(db, kisiId, malzemeId, p, 'tut', kaynak, 'red', miktar, aciklama);
// Verilen hareketlerin uygunsuzluğu ve hâli. acik: sürüyor; birakmaz: bırakmayan kararla kapanmış.
export async function sahipleriyle<H extends { id: number }>(db: Db, hareketler: readonly H[]): Promise<(H & { sahip: string; acik: boolean; birakmaz: boolean })[]> {
  const sahipler = sahibiCozucu === null || hareketler.length === 0 ? null : await sahibiCozucu(db, hareketler.map((h) => h.id));
  return hareketler.flatMap((h) => { const s = sahipler?.get(h.id); return s === undefined ? [] : [{ ...h, sahip: s.kimlik, acik: s.acik === true, birakmaz: s.birakmaz && s.acik !== true }]; });
}

// Karar işlenirken stokta bekler görünmesi gereken parça uygunsuzluktaysa önce oradan çekilir, karar bugünkü yoluyla yazılır, serbest kalan aynı
// uygunsuzluğa geri verilir. Üçü aynı işlemdedir: parça hiçbir an kullanıma açılmaz, sonuç kararın uygunsuzluktan önce verilmesiyle aynıdır.
export interface KararIsleyici {
  oku(kimin: PaySahibi): Promise<BekleyenHal>;
  // Yerin gerçekten bekleyenini aşan kadarı uygunsuzluktan çekilir. bekleyen verilmezse (yoldaki teslim) çekilmez. hedef verilmezse kararınkidir.
  cevir(yer: LotYeri & { bekleyen?: bigint; hedef?: KaliteDurumu }, miktar: bigint): Promise<void>;
  // Parçanın uygunsuzlukta duran bekleyeni var mıydı; karara bağlanan miktar.
  uygunsuzlukVar: boolean;
  uygunsuzluktan: () => bigint;
  // Verilen yerlerdeki bekleyeni tutan uygunsuzluklar.
  sahipleri(yerler: readonly LotYeri[]): string[];
}
export async function kararIsleyicisi(db: Db, g: Parca & {
  kisiId: number; sahip: PaySahibi; emirNo: string; hedef: KaliteDurumu;
  // Kararı bekleyen parçanın tutma kaydı (5563); onay bırakır, ret tutar. null: kararın kendi kaydı yoktur.
  tutan: TutanKaydi | null;
  // Emir numarası sona eklenir.
  aciklama: string;
  // Karantinada giriş kontrolünü bekleyen fason dönüşleri; karar onlara işlemez.
  donusler?: readonly (LotYeri & { uretimEmriId: number })[];
}): Promise<KararIsleyici> {
  const { malzemeId, statuId, donusler = [] } = g, sahip = girisiAyri(g.sahip, donusler);
  const paylar = await bekleyenPaylar(db, g);
  const emirEki = ` · emir ${g.emirNo}`;
  let uygunsuzluktan = 0n;

  const cek = async (yer: LotYeri, miktar: bigint): Promise<{ pay: LotPayi; miktar: bigint }[]> => {
    const cekilen: { pay: LotPayi; miktar: bigint }[] = [];
    let kalan = miktar;
    for (const pay of cekmeSirasi(sahip.uyeler, paylar.filter((p) => ayniLot(p, yer)))) {
      const m = kalan < pay.miktar ? kalan : pay.miktar;
      if (m <= 0n) continue;
      await uygunsuzluktanCek(db, g.kisiId, malzemeId, pay, m, 'karar_bekliyor', emirEki);
      pay.miktar -= m;
      kalan -= m;
      cekilen.push({ pay, miktar: m });
    }
    return cekilen;
  };
  return {
    oku: (kimin) => uygunsuzluksuzOku(db, g, paylar, girisiAyri(kimin, donusler)), uygunsuzlukVar: paylar.length > 0, uygunsuzluktan: () => uygunsuzluktan,
    sahipleri: (yerler) => [...new Set(paylar.filter((p) => yerler.some((y) => ayniLot(p, y))).map((p) => p.sahip!))],
    cevir: async ({ konumId, partiId, bekleyen, hedef = g.hedef }, miktar) => {
      const cekilen = bekleyen === undefined ? [] : await cek({ konumId, partiId }, miktar - bekleyen);
      const yer = { malzemeId, statuId, konumId, partiId }, kaynak = 'karar_bekliyor';
      let geriDonecek = cekilen.reduce((t, c) => t + c.miktar, 0n);
      for (const x of await isleriyle(db, sahip, { ...yer, kalite: kaynak }, miktar)) {
        // Onaylananı üst işe kararın kendisi ayırır.
        const izlenmeyen = hedef !== 'red' || x.miktar < geriDonecek ? x.miktar : geriDonecek;
        geriDonecek -= izlenmeyen;
        const hareketId = await kaliteDegistir(db, g.kisiId, { ...yer, kaynak, hedef, ...x, aciklama: `${g.aciklama}${emirEki}`, azOnceKondu: cekilen.length > 0, izlenmeyen });
        if (g.tutan !== null) await tutmaHareketiniYaz(db, { ...g.tutan, olay: hedef === 'red' ? 'tut' : 'birak', hareketId, kisiId: g.kisiId });
      }
      for (const c of cekilen) {
        uygunsuzluktan += c.miktar;
        if (hedef !== 'red') await payiYaz(db, g.kisiId, malzemeId, c.pay, 'tut', hedef, 'red', c.miktar, `${g.aciklama}${UYGUNSUZLUK_SURUYOR}${emirEki}`);
      }
    },
  };
}
