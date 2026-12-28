import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type BekleyenKararSatiri, bekleyenKararlar, emirleriStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, type KararNeti } from '../kurallar.ts';
import { ayniLot, ILK_PARCA_RETI, type LotPayi, OLCUM_KARARI, type RedPayi, type RedYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasondanKirmizi, islereBol, retSonrasiCikan, stoktaBulunamayan } from '../uygunsuzluk-kapanisi-kurallar.ts';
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
  // 5398: reddedilmis, parçanın kendisi değil yapıldığı malzemedir: kararı verilmemiş ya da ret.
  kaynaktan?: true;
  // Serbestken alınmış ama lotunda kararını bekleyenin yerine durabilecek parça. baskasinin: bu kapanışın bırakmadığı, kararı yalnız sayılan parça.
  yerine?: 'kendi' | 'baskasinin';
}

// Uygunsuzluğun açılışı ve kapanışı lotları karardan ve sayımdan önce ya da sonra okur, arada okumaz. İkisi de önce emri, sonra satırları kilitler;
// yazılacak hareketlerin emirleri bunun için satırlardan önce alınır. Yoksa hareket kararın tuttuğu emri, karar da bu satırları beklerdi.
export async function uygunsuzlukLotlariniKilitle(db: Db, partiIdler: readonly number[], ekEmirler: readonly number[] = []): Promise<void> {
  await emirleriStoktanOnceKilitle(db, [...await sorgular.partilerinKararEmirleri(db, partiIdler), ...ekEmirler]);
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
  const uretimde: BirakmaPayi[] = [], yapilan: BirakmaPayi[] = [], yerine: BirakmaPayi[] = [];
  const kaynaklar = await sorgular.partilerinKaynagi(db, [...redler].flatMap(([partiId, { paylar }]) => (paylar.some((p) => birakilan(p, partiId)) ? [partiId] : [])));
  const lotunIsi = new Map([...kaynaklar].map(([partiId, k]) => [partiId, k.uretimEmriId]));
  for (const [partiId, { paylar, satirlar, yapilmisGirdi }] of redler) {
    const malzemeId = kaynaklar.get(partiId)?.malzemeId;
    if (malzemeId === undefined) continue;
    const lotun = paylar.filter((p) => birakilan(p, partiId));
    if (lotun.length > 0) {
      for (const p of paylar) if (p.turetilen !== undefined && p.tur !== 'baska' && !lotun.includes(p)) yerine.push({ ...p, partiId, malzemeId, karantinada: false, fason: false, karar: null, is: null, kararVerilemez: false, hal: 'karar_bekliyor', yerine: 'baskasinin' });
    }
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
        if (p.onceki === 'karar_bekliyor' && kontrol !== undefined && yer.karantina && yer.statuId === null) sonuc.push({ ...kalan, hal: kontrol === 'bekliyor' ? 'giris_kontrolu' : 'kontrolsuz' });
        else if (p.turetilen !== undefined) yapilan.push({ ...kalan, hal: 'karar_bekliyor' });
        else if (p.onceki !== 'karar_bekliyor') (yapilmisGirdi === true ? yerine : sonuc).push({ ...kalan, hal: onceki, ...(yapilmisGirdi === true ? { yerine: 'kendi' } : {}) });
        else uretimde.push({ ...kalan, hal: 'karar_bekliyor' });
      }
    }
  }
  const cikanlar = await hurdayaCikanlar(db, [...yapilan, ...yerine], redler, lotunIsi);
  uretimde.push(...await kaynagiKararsizlar(db, yapilan, [...uretimde, ...yapilan], lotunIsi, girisKontrolu, cikanlar, sonuc));
  // Sayım azaltılınca bekleyen parçanın girişi geri alınmış, lotta uygunsuzluğun serbestken aldığı kalmış olabilir: bekleyen adet eksik kalırsa ondan tamamlanır.
  uretimde.push(...yerine.sort((a, b) => Number(a.yerine === 'kendi') - Number(b.yerine === 'kendi')).map((p): BirakmaPayi => ({ ...p, hal: 'karar_bekliyor' })));
  const ayniParca = (a: BirakmaPayi, b: BirakmaPayi): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
  for (const [i, p] of uretimde.entries()) {
    if (uretimde.findIndex((x) => ayniParca(x, p)) === i) sonuc.push(...await uretimdeBekleyenler(db, p, uretimde.filter((x) => ayniParca(x, p)), lotunIsi, cikanlar));
  }
  // Uygunsuz malzemeden yapılmış parçanın kararını beklediği girişinde yazmayabilir: işin sayımlarına hepsi sorulur, beklemeyen şartlısı şartlı döner.
  return sonuc.filter((p) => p.yerine !== 'baskasinin').map((p) => (p.yerine === 'kendi' && p.kararVerilemez ? { ...p, kararVerilemez: false } : p))
    .map((p) => ((p.turetilen !== undefined || p.yerine === 'kendi') && p.hal === 'serbest' && p.onceki === 'sartli' ? { ...p, hal: 'sartli' } : p));
}

// Lotlardan üretime girmeden çıkmış yapılmış parça.
interface CikanParca { partiId: number; statuId: number | null; is: number | null; an: bigint; miktar: bigint }
async function hurdayaCikanlar(db: Db, yapilan: readonly BirakmaPayi[], redler: ReadonlyMap<number, LotunRedi>, lotunIsi: ReadonlyMap<number, number | null>): Promise<CikanParca[]> {
  const cikan = [...new Set(yapilan.map((p) => p.partiId))].flatMap((partiId) => redler.get(partiId)!.yapilmisCikan.map((c) => ({ ...c, partiId, is: c.uretimEmriId ?? lotunIsi.get(partiId) ?? null })));
  const anlar = cikan.length === 0 ? new Map<number, bigint>() : await sorgular.uretimeGirmeyenCikislar(db, cikan.map((c) => c.hareketId));
  return cikan.flatMap((c) => { const an = anlar.get(c.hareketId); return an === undefined ? [] : [{ ...c, an }]; });
}

// 5398: malzemesinin geçtiği yerlerden birinde kararı verilmemiş ya da ret olan parça bırakılmaz (kalanlar'a yazılır). Dönen: ötekiler. Yerin kararı önce
// orada duran parçanındır (duranlar), artanı ondan yapılmış olanın.
async function kaynagiKararsizlar(
  db: Db, yapilan: readonly BirakmaPayi[], duranlar: readonly BirakmaPayi[], lotunIsi: ReadonlyMap<number, number | null>, girisKontrolu: ReadonlyMap<number, 'bekliyor' | 'verildi'>, cikanlar: readonly CikanParca[], kalanlar: BirakmaPayi[],
): Promise<BirakmaPayi[]> {
  const kararli = yapilan.map((p) => p.miktar);
  const yerler = new Map(yapilan.flatMap((p) => (p.bekleyenKaynaklar ?? []).map((k) => [JSON.stringify([k.partiId, k.konumId, k.statuId, k.uretimEmriId]), k] as const)));
  const kaynaklar = await sorgular.partilerinKaynagi(db, [...new Set([...yerler.values()].map((k) => k.partiId))]);
  for (const [anahtar, k] of yerler) {
    const kaynak = kaynaklar.get(k.partiId);
    if (kaynak === undefined) continue;
    const buradan = yapilan.flatMap((p, sira) => (p.bekleyenKaynaklar?.some((x) => JSON.stringify([x.partiId, x.konumId, x.statuId, x.uretimEmriId]) === anahtar) === true ? [{ p, sira }] : []));
    const kontrol = k.statuId === null ? girisKontrolu.get(k.partiId) : undefined;
    if (kontrol === 'verildi') continue;
    const verilen = new Map<number, bigint>();
    if (kontrol === undefined) {
      const kaynakta = { malzemeId: kaynak.malzemeId, statuId: k.statuId };
      const paylar = [
        ...duranlar.filter((p) => p.malzemeId === kaynakta.malzemeId && p.statuId === kaynakta.statuId).map((p) => ({ ...p, sira: -1 })),
        ...buradan.map(({ p, sira }): BirakmaPayi & { sira: number } => ({ ...p, ...kaynakta, partiId: k.partiId, konumId: k.konumId, uretimEmriId: k.uretimEmriId, onceki: 'karar_bekliyor', hal: 'karar_bekliyor', sira })),
      ];
      // Bölünen pay verilen nesnenin kopyasıdır, sırası üstündedir.
      for (const x of await uretimdeBekleyenler(db, kaynakta, paylar, new Map([...lotunIsi, [k.partiId, kaynak.uretimEmriId]]), cikanlar) as (BirakmaPayi & { sira: number })[]) {
        if (x.hal === 'serbest' && !x.kararVerilemez) verilen.set(x.sira, (verilen.get(x.sira) ?? 0n) + x.miktar);
      }
    }
    for (const { sira } of buradan) { const v = verilen.get(sira) ?? 0n; if (v < kararli[sira]!) kararli[sira] = v; }
  }
  for (const [i, p] of yapilan.entries()) if (kararli[i]! < p.miktar) kalanlar.push({ ...p, miktar: p.miktar - kararli[i]!, hal: 'reddedilmis', kaynaktan: true });
  return yapilan.flatMap((p, i) => (kararli[i]! > 0n ? [{ ...p, miktar: kararli[i]! }] : []));
}

// Parçayı veren adımların kararları, iş başına: beklenen ama hâlde bulunmayan miktar (kapanmis: işi kapandığından karar verilemez) ve reddedilip
// parçaya işlenmemiş miktar.
interface AdimKararlari { acik: Map<number, bigint>; kapanmis: Map<number, bigint>; retler: Map<number, bigint>; verilenRetler: Map<number, { an: bigint; miktar: bigint }[]>; beklenen: Map<number, BeklenenKarar> }
async function adimKararlari(db: Db, parca: Parca, { satirlar, netler, tasimalar }: BekleyenHal, isler: readonly number[], retIsleri: readonly number[]): Promise<AdimKararlari> {
  const acik = new Map<number, bigint>(), kapanmis = new Map<number, bigint>(), retler = new Map<number, bigint>(), verilenRetler: AdimKararlari['verilenRetler'] = new Map(), beklenen = new Map<number, BeklenenKarar>();
  // Adımın parçası bu değilse adedi başka stoğundur.
  const miktari = async (a: BekleyenKararSatiri, adet: number): Promise<bigint> => {
    const p = adet <= 0 ? null : await adimParcasi(db, a.uretimEmriId, a.isEmriId, binde(String(adet)));
    return p !== null && p.malzemeId === parca.malzemeId && p.statuId === parca.statuId ? p.miktar : 0n;
  };
  for (const a of await bekleyenKararlar(db, isler)) {
    const reddedilen = retIsleri.includes(a.uretimEmriId) ? await miktari(a, a.ret) : 0n;
    if (reddedilen > 0n) {
      ekle(retler, a.uretimEmriId, reddedilen);
      verilenRetler.set(a.uretimEmriId, [...verilenRetler.get(a.uretimEmriId) ?? [], ...a.retler.map((r) => ({ an: BigInt(r.an), miktar: reddedilen * BigInt(r.adet) / BigInt(a.ret) }))]);
    }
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
  return { acik: bulunmayan(acik), kapanmis: bulunmayan(kapanmis), retler, verilenRetler, beklenen };
}

// Aynı parçanın kararını beklerken alınmış payları. Kararı stokta karşılıksız duran kadarı yeniden bekler; ondan artanın kararı uygunsuzluk sürerken
// verilmiştir: parçaya işlenmemiş ret kadarı kırmızı kalır, gerisi onaylanmıştır.
// Kararını beklerken sonraki adıma geçmiş parçanın kararı önceki adımın sayımındadır ve yalnız orada duran parçaya işlenir; orada bulunmayanın kararı buradakinindir.
async function uretimdeBekleyenler(
  db: Db, { malzemeId, statuId }: Parca, paylar: readonly BirakmaPayi[], lotunIsi: ReadonlyMap<number, number | null>, cikanlar: readonly CikanParca[],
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
    // Reddedildikten sonra hurdaya çıkmış parçanın yerine lotta duran tutulmaz. Yalnız adedi hazır gelmeyen, yapılmış parçada.
    for (const [is, retler] of cikanlar.length > 0 && paylar.every((p) => p.turetilen !== undefined || p.yerine !== undefined) ? kararlar.verilenRetler : []) {
      const islenmis = retler.reduce((t, r) => t + r.miktar, 0n) - (kararlar.retler.get(is) ?? 0n);
      ekle(kararlar.retler, is, -retSonrasiCikan(retler, islenmis, cikanlar.filter((c) => c.statuId === hal && c.is === is && paylar.some((p) => p.partiId === c.partiId))));
    }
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
