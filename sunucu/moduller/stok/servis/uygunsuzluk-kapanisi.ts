import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type BekleyenKararSatiri, bekleyenKararlar, emirleriStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, type KararNeti } from '../kurallar.ts';
import { ayniLot, ILK_PARCA_RETI, type LotPayi, OLCUM_KARARI, type RedPayi, type RedYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasondanKirmizi, islereBol, stoktaBulunamayan } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { adimParcasi } from './dis-akis.ts';
import { karantinadakiFasonPaylari } from './fason-gkk.ts';
import { kaliteDegistir, karantinadanBirak } from './hareket.ts';
import { type BekleyenHal, bekleyenPaylar, type LotunRedi, type Parca, uygunsuzluksuzOku } from './uygunsuzluk-karari.ts';

// 5383: kapanan uygunsuzluğun bırakabileceği kırmızı parça hangi hâle döner, oraya nasıl yazılır. Hangi uygunsuzluğun bıraktığını, kaç adet
// bırakılacağını ve yetkiyi Kalite Merkezi bilir.

// serbest, sartli: uygunsuzluktan önceki hâli. karar_bekliyor: ilk parça ya da ölçüm kararını yeniden bekler. giris_kontrolu: karantinada giriş
// kontrolünü yeniden bekler. kontrolsuz: lotun giriş kontrolü bu parça uygunsuzluktayken verilmiş, ikincisi yazılamaz; bırakılırsa serbesttir.
// reddedilmis: kararı ret olarak sayılmış ama parçaya işlenmemiş; bırakılmaz.
export type BirakmaHali = 'serbest' | 'sartli' | 'karar_bekliyor' | 'giris_kontrolu' | 'kontrolsuz' | 'reddedilmis';
export type BeklenenKarar = 'ilk_parca' | 'olcum' | 'kalite';
export interface BirakmaPayi extends LotPayi {
  malzemeId: number; karantinada: boolean; hal: BirakmaHali;
  // Fason dönüşünün parçası: adımın hesabına çıkar.
  fason: boolean;
  // Karar bekleyende beklenen karar ve kararı verilecek iş.
  karar: BeklenenKarar | null; is: number | null;
  // Kararı verilmemişti, işi kapandığından artık verilemez.
  kararVerilemez: boolean;
}

// Uygunsuzluğun açılışı ve kapanışı lotları karardan ve sayımdan önce ya da sonra okur, arada okumaz. İkisi de önce emri, sonra satırları kilitler;
// yazılacak hareketlerin emirleri bunun için satırlardan önce alınır. Yoksa hareket kararın tuttuğu emri, karar da bu satırları beklerdi.
export async function uygunsuzlukLotlariniKilitle(db: Db, partiIdler: readonly number[], uretimEmriId: number | null = null): Promise<void> {
  const emirler = await sorgular.partilerinKararEmirleri(db, partiIdler);
  await emirleriStoktanOnceKilitle(db, uretimEmriId === null ? emirler : [...emirler, uretimEmriId]);
  await sorgular.partiSatirlariniKilitle(db, partiIdler);
}

const ayniYer = (a: RedYeri, b: RedYeri): boolean => a.konumId === b.konumId && a.statuId === b.statuId;
const ekle = (m: Map<number, bigint>, is: number, miktar: bigint): void => { m.set(is, (m.get(is) ?? 0n) + miktar); };
// Karantinada duran bekleyen fason dönüşünündür; firmadan kırmızı dönen serbest gitmişti.
const FASON_SIRASI: readonly (KaliteDurumu | null)[] = ['karar_bekliyor', 'serbest', 'sartli'];

// birakilan: payı kapanışın bırakabildiği. girisKontrolu: GKK satırı olan lotlar; kontrolü bekleyen ya da bütün satırlarında verilmiş.
export async function birakilacakHaller(
  db: Db, redler: ReadonlyMap<number, LotunRedi>, birakilan: (p: RedPayi, partiId: number) => boolean, girisKontrolu: ReadonlyMap<number, 'bekliyor' | 'verildi'>,
): Promise<BirakmaPayi[]> {
  const sonuc: BirakmaPayi[] = [];
  const uretimde: BirakmaPayi[] = [];
  const lotunIsi = new Map<number, number | null>();
  for (const [partiId, { paylar, satirlar }] of redler) {
    const lotun = paylar.filter((p) => birakilan(p, partiId));
    const kaynak = lotun.length === 0 ? null : await sorgular.partiKaynagi(db, partiId);
    if (kaynak === null) continue;
    lotunIsi.set(partiId, kaynak.uretimEmriId);
    const { malzemeId } = kaynak;
    const karantina = satirlar.some((s) => s.karantina) ? await sorgular.partininKarantinaBakiyeleri(db, partiId) : [];
    for (const yer of satirlar) {
      const bekleyen = binde(karantina.find((b) => ayniYer(b, yer) && b.kaliteDurumu === 'karar_bekliyor')?.miktar ?? '0');
      let fason = yer.karantina ? fasondanKirmizi(await karantinadakiFasonPaylari(db, { malzemeId, konumId: yer.konumId, partiId, statuId: yer.statuId }), bekleyen) : 0n;
      for (const p of lotun.filter((x) => ayniYer(x, yer)).sort((a, b) => FASON_SIRASI.indexOf(a.onceki) - FASON_SIRASI.indexOf(b.onceki))) {
        const pay = { ...p, partiId, malzemeId, karantinada: yer.karantina, fason: false, karar: null, is: null, kararVerilemez: false };
        const onceki = p.onceki === 'sartli' ? 'sartli' : 'serbest';
        const fasondan = p.tur !== 'uygunsuzluk' ? 0n : p.miktar < fason ? p.miktar : fason;
        if (fasondan > 0n) sonuc.push({ ...pay, miktar: fasondan, hal: onceki, fason: true });
        fason -= fasondan;
        const kalan = { ...pay, miktar: p.miktar - fasondan };
        if (kalan.miktar <= 0n) continue;
        const kontrol = girisKontrolu.get(partiId);
        if (p.onceki !== 'karar_bekliyor') sonuc.push({ ...kalan, hal: onceki });
        else if (kontrol !== undefined && yer.karantina && yer.statuId === null) sonuc.push({ ...kalan, hal: kontrol === 'bekliyor' ? 'giris_kontrolu' : 'kontrolsuz' });
        else uretimde.push({ ...kalan, hal: 'karar_bekliyor' });
      }
    }
  }
  const ayniParca = (a: BirakmaPayi, b: BirakmaPayi): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
  for (const [i, p] of uretimde.entries()) {
    if (uretimde.findIndex((x) => ayniParca(x, p)) === i) sonuc.push(...await uretimdeBekleyenler(db, p, uretimde.filter((x) => ayniParca(x, p)), lotunIsi));
  }
  return sonuc;
}

// Parçayı veren adımların kararları, iş başına: beklenen ama hâlde bulunmayan miktar (kapanmis: işi kapandığından karar verilemez) ve reddedilip
// parçaya işlenmemiş miktar.
interface AdimKararlari { acik: Map<number, bigint>; kapanmis: Map<number, bigint>; retler: Map<number, bigint>; beklenen: Map<number, BeklenenKarar> }
async function adimKararlari(db: Db, parca: Parca, { satirlar, netler, tasimalar }: BekleyenHal, isler: readonly number[], retIsleri: readonly number[]): Promise<AdimKararlari> {
  const acik = new Map<number, bigint>(), kapanmis = new Map<number, bigint>(), retler = new Map<number, bigint>(), beklenen = new Map<number, BeklenenKarar>();
  // Adımın parçası bu değilse adedi başka stoğundur.
  const miktari = async (a: BekleyenKararSatiri, adet: number): Promise<bigint> => {
    const p = adet <= 0 ? null : await adimParcasi(db, a.uretimEmriId, a.isEmriId, binde(String(adet)));
    return p !== null && p.malzemeId === parca.malzemeId && p.statuId === parca.statuId ? p.miktar : 0n;
  };
  for (const a of await bekleyenKararlar(db, isler)) {
    if (retIsleri.includes(a.uretimEmriId)) ekle(retler, a.uretimEmriId, await miktari(a, a.ret));
    const miktar = await miktari(a, a.bekleyen);
    if (miktar <= 0n) continue;
    ekle(a.verilebilir ? acik : kapanmis, a.uretimEmriId, miktar);
    const karar = a.ayrilan <= 0 ? 'ilk_parca' : a.ayrilan >= a.bekleyen ? 'olcum' : 'kalite';
    beklenen.set(a.uretimEmriId, (beklenen.get(a.uretimEmriId) ?? karar) === karar ? karar : 'kalite');
  }
  if (retler.size > 0) {
    for (const r of await sorgular.islenmisRetler(db, parca.malzemeId, parca.statuId, [...retler.keys()], [ILK_PARCA_RETI, OLCUM_KARARI])) ekle(retler, r.uretimEmriId, -binde(r.miktar));
  }
  const bulunmayan = (m: ReadonlyMap<number, bigint>): Map<number, bigint> => stoktaBulunamayan(satirlar, netler, tasimalar, m);
  return { acik: bulunmayan(acik), kapanmis: bulunmayan(kapanmis), retler, beklenen };
}

// Aynı parçanın kararını beklerken alınmış payları. Kararı stokta karşılıksız duran kadarı yeniden bekler; ondan artanın kararı uygunsuzluk sürerken
// verilmiştir: parçaya işlenmemiş ret kadarı kırmızı kalır, gerisi onaylanmıştır.
// Kararını beklerken sonraki adıma geçmiş parçanın kararı önceki adımın sayımındadır ve yalnız orada duran parçaya işlenir; orada bulunmayanın kararı buradakinindir.
async function uretimdeBekleyenler(
  db: Db, { malzemeId, statuId }: Parca, paylar: readonly BirakmaPayi[], lotunIsi: ReadonlyMap<number, number | null>,
): Promise<BirakmaPayi[]> {
  const sonuc: BirakmaPayi[] = [], kapanmislar: ReadonlyMap<number, bigint>[] = [];
  const kendi = await uygunsuzluksuzOku(db, { malzemeId, statuId }, [], null);
  let kalan = [...paylar];
  const ver = (haklar: ReadonlyMap<number, bigint>, yeni: (is: number) => Partial<BirakmaPayi>): void => {
    const bolunen = islereBol(kalan, haklar, kendi.netler, lotunIsi);
    sonuc.push(...bolunen.verilen.map((p) => ({ ...p, ...yeni(p.is) })));
    kalan = bolunen.kalan;
  };
  const isleri = (l: readonly KararNeti[]): number[] =>
    [...new Set([...l.map((n) => n.uretimEmriId), ...paylar.flatMap((p) => [p.uretimEmriId, lotunIsi.get(p.partiId) ?? null])])].filter((is) => is !== null);
  const lotlardakiler = (l: readonly KararNeti[]): number[] => isleri(l.filter((n) => paylar.some((p) => p.partiId === n.partiId)));
  const isle = async (hal: number | null, duran: BekleyenHal, isler: readonly number[]): Promise<void> => {
    const kararlar = await adimKararlari(db, { malzemeId, statuId: hal }, duran, isler, lotlardakiler(duran.netler));
    ver(kararlar.acik, (is) => ({ karar: kararlar.beklenen.get(is) ?? null }));
    ver(kararlar.retler, () => ({ hal: 'reddedilmis' }));
    kapanmislar.push(kararlar.kapanmis);
  };
  await isle(statuId, kendi, isleri(kendi.netler));
  for (const hal of kalan.length === 0 ? [] : await sorgular.oncekiHaller(db, malzemeId, statuId, kalan.map((p) => p.partiId))) {
    // Önceki adımda duranın uygunsuzluktaki payı da oradadır.
    const duran = await uygunsuzluksuzOku(db, { malzemeId, statuId: hal }, await bekleyenPaylar(db, { malzemeId, statuId: hal }), null);
    await isle(hal, duran, lotlardakiler(duran.netler));
  }
  for (const haklar of kapanmislar) ver(haklar, () => ({ hal: 'serbest', kararVerilemez: true }));
  return [...sonuc, ...kalan.map((p) => ({ ...p, hal: 'serbest' as const }))];
}

// Dönen hareket payın işini taşır ki işin neti uygunsuzluktan önceki hâline gelsin. İşi yazılmadan alınmış bekleyenin neti eski yerinde durur: oraya
// dönen yine işsiz yazılır, başka yere dönen kararı verilecek işin adını taşır; yoksa sonraki karar parçayı bulamaz.
async function donenIs(db: Db, p: BirakmaPayi, konumId: number, miktar: bigint): Promise<number | null> {
  if (p.uretimEmriId !== null || p.hal !== 'karar_bekliyor') return p.uretimEmriId;
  const yer = { konumId, partiId: p.partiId };
  const netler = await sorgular.kaliteNetleri(db, p.malzemeId, p.statuId, 'karar_bekliyor');
  const net = netler.filter((n) => ayniLot(n, yer)).reduce((t, n) => t + (binde(n.net) > 0n ? binde(n.net) : 0n), 0n);
  const duran = (await sorgular.kaliteBakiyeleri(db, p.malzemeId, p.statuId, ['karar_bekliyor'], null)).find((s) => ayniLot(s, yer));
  return net - binde(duran?.serbest ?? '0') >= miktar ? null : p.is;
}

const HEDEFLER: Readonly<Record<Exclude<BirakmaHali, 'reddedilmis'>, KaliteDurumu>> = {
  serbest: 'serbest', kontrolsuz: 'serbest', sartli: 'sartli', karar_bekliyor: 'karar_bekliyor', giris_kontrolu: 'karar_bekliyor',
};
export interface BirakilacakPay { pay: BirakmaPayi; miktar: bigint; aciklama: string }
// Payları verilen sırayla önceki hâline çevirir. Karantina konumundaki önce oradan çıkar (hedef verilmezse geldiği yere, fason dönüşü mal kabul alanına);
// giriş kontrolünü bekleyen yerinde kalır. Dönen: yazılan hareketler, sırasıyla; hangi uygunsuzluğun olduğunu Kalite Merkezi defterine yazar.
export async function uygunsuzluktanBirak(
  db: Db, kisiId: number, hedefKonumId: number | null, birakilacaklar: readonly BirakilacakPay[],
): Promise<{ hareketId: number; sahip: string | null }[]> {
  const yazilan: { hareketId: number; sahip: string | null }[] = [];
  for (const { pay: p, miktar, aciklama } of birakilacaklar) {
    if (p.hal === 'reddedilmis') throw new Error('Reddedilmiş parça uygunsuzluk kapanışıyla bırakılmaz.');
    const hedef = HEDEFLER[p.hal];
    const cevir = async (konumId: number, m: bigint, azOnceKondu: boolean): Promise<void> => {
      const uretimEmriId = await donenIs(db, p, konumId, m);
      const hareketId = await kaliteDegistir(db, kisiId, { malzemeId: p.malzemeId, konumId, partiId: p.partiId, statuId: p.statuId, kaynak: 'red', hedef, miktar: m, uretimEmriId, aciklama, azOnceKondu });
      yazilan.push({ hareketId, sahip: p.sahip });
    };
    if (!p.karantinada || p.hal === 'giris_kontrolu') { await cevir(p.konumId, miktar, false); continue; }
    const cikan = await karantinadanBirak(db, kisiId, {
      partiId: p.partiId, hedefKonumId, aciklama, miktar: bindenMetin(miktar), kaliteDurumu: 'red', satir: p, ...(p.fason ? { fasonDonusu: hedef === 'sartli' ? 'sartli' : 'serbest' } : {}),
    });
    for (const c of cikan) {
      yazilan.push({ hareketId: c.hareketId, sahip: p.sahip });
      if (c.kaliteDurumu === 'red') await cevir(c.hedefKonumId, binde(c.miktar), true);
    }
  }
  return yazilan;
}
