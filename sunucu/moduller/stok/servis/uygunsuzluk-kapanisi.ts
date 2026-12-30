import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bekleyenKararlar, emirleriStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { hesaplariyla, netleriTopla } from '../aile-payi-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { ayniLot, type LotPayi, type RedPayi, type RedYeri } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { fasondanKirmizi, islereBol, retSonrasiCikan, stoktaBulunamayan } from '../uygunsuzluk-kapanisi-kurallar.ts';
import { kokBulucu, type PaySahibi } from './aile-payi.ts';
import { karantinadakiFasonPaylari } from './fason-gkk.ts';
import { kaliteDegistir, karantinadanBirak } from './hareket.ts';
import { haldekiKararlar } from './isin-halleri.ts';
import { type BekleyenHal, type LotunRedi, type Parca, uygunsuzluksuzOku } from './uygunsuzluk-karari.ts';
import { girisKontrolundenBirak, verilemeyenKararlaBirak } from './tutan.ts';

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
  // Karar bekleyende beklenen karar ve kararı verilecek iş; kararı verilemeyende de işi.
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
  await sorgular.uygunsuzlukLotuKilidi(db, partiIdler);
  await sorgular.partiSatirlariniKilitle(db, partiIdler);
}

const ayniYer = (a: RedYeri, b: RedYeri): boolean => a.konumId === b.konumId && a.statuId === b.statuId;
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
  const cikanlar = await hurdayaCikanlar(db, [...yapilan, ...yerine], redler, lotunIsi), koku = kokBulucu(db);
  uretimde.push(...await kaynagiKararsizlar(db, koku, yapilan, [...uretimde, ...yapilan], lotunIsi, girisKontrolu, cikanlar, sonuc));
  // Sayım azaltılınca bekleyen parçanın girişi geri alınmış, lotta uygunsuzluğun serbestken aldığı kalmış olabilir: bekleyen adet eksik kalırsa ondan tamamlanır.
  uretimde.push(...yerine.sort((a, b) => Number(a.yerine === 'kendi') - Number(b.yerine === 'kendi')).map((p): BirakmaPayi => ({ ...p, hal: 'karar_bekliyor' })));
  const ayniParca = (a: BirakmaPayi, b: BirakmaPayi): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
  for (const [i, p] of uretimde.entries()) {
    if (uretimde.findIndex((x) => ayniParca(x, p)) === i) sonuc.push(...await uretimdeBekleyenler(db, koku, p, uretimde.filter((x) => ayniParca(x, p)), lotunIsi, cikanlar));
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
  db: Db, koku: PaySahibi['koku'], yapilan: readonly BirakmaPayi[], duranlar: readonly BirakmaPayi[], lotunIsi: ReadonlyMap<number, number | null>, girisKontrolu: ReadonlyMap<number, 'bekliyor' | 'verildi'>, cikanlar: readonly CikanParca[], kalanlar: BirakmaPayi[],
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
      for (const x of await uretimdeBekleyenler(db, koku, kaynakta, paylar, new Map([...lotunIsi, [k.partiId, kaynak.uretimEmriId]]), cikanlar) as (BirakmaPayi & { sira: number })[]) {
        if (x.hal === 'serbest' && !x.kararVerilemez) verilen.set(x.sira, (verilen.get(x.sira) ?? 0n) + x.miktar);
      }
    }
    for (const { sira } of buradan) { const v = verilen.get(sira) ?? 0n; if (v < kararli[sira]!) kararli[sira] = v; }
  }
  for (const [i, p] of yapilan.entries()) if (kararli[i]! < p.miktar) kalanlar.push({ ...p, miktar: p.miktar - kararli[i]!, hal: 'reddedilmis', kaynaktan: true });
  return yapilan.flatMap((p, i) => (kararli[i]! > 0n ? [{ ...p, miktar: kararli[i]! }] : []));
}

// Hesapların (isler: kökleri) bu hâldeki parçasının kararları: beklenen ama bekler bulunmayan miktar (kapanmis: işi kapandığından karar verilemez) ve
// reddedilip kırmızıya alınmamış miktar (verilenRetler: parçanın buraya kadar geçtiği adımlarda verilmiş retlerin hepsi). beklenen: karar ve verileceği iş.
interface IslerinKararlari {
  acik: Map<number, bigint>; kapanmis: Map<number, bigint>; retler: Map<number, bigint>; verilenRetler: Map<number, { an: bigint; miktar: bigint }[]>;
  beklenen: Map<number, { karar: BeklenenKarar; is: number }>; kirinti: bigint;
}
async function islerinKararlari(db: Db, parca: Parca, { satirlar, netler, tasimalar }: BekleyenHal, isler: readonly number[], lottakiler: ReadonlySet<number>): Promise<IslerinKararlari> {
  const acik = new Map<number, bigint>(), kapanmis = new Map<number, bigint>(), retler = new Map<number, bigint>(), verilenRetler: IslerinKararlari['verilenRetler'] = new Map(), beklenen: IslerinKararlari['beklenen'] = new Map();
  let kirinti = 0n;
  const adimlar = await bekleyenKararlar(db, isler);
  for (const is of isler) {
    const isin = adimlar.filter((a) => a.kok === is);
    if (!isin.some((a) => a.bekleyen > 0 || (a.ret > 0 && lottakiler.has(is)))) continue;
    const k = await haldekiKararlar(db, is, parca, isin.reduce((t, a) => t + a.ret, 0));
    if (k === null) continue;
    kirinti = kirinti === 0n || k.birim / 2n < kirinti ? k.birim / 2n : kirinti;
    if (k.bekleyen > 0n) (isin.every((a) => a.verilebilir) ? acik : kapanmis).set(is, k.bekleyen);
    if (k.reddedilen > 0n && lottakiler.has(is)) {
      retler.set(is, k.reddedilen);
      verilenRetler.set(is, isin.filter((a) => a.isEmriId !== null && k.adimlar.includes(a.isEmriId)).flatMap((a) => a.retler.map((r) => ({ an: BigInt(r.an), miktar: k.birim * BigInt(r.adet) }))));
    }
    const beklenenler = isin.filter((a) => a.isEmriId !== null && k.beklenen.includes(a.isEmriId)), kararlar = new Set(beklenenler.map((a): BeklenenKarar => (a.ayrilan <= 0 ? 'ilk_parca' : a.ayrilan >= a.bekleyen ? 'olcum' : 'kalite')));
    beklenen.set(is, { karar: kararlar.size === 1 ? [...kararlar][0]! : 'kalite', is: beklenenler[0]?.uretimEmriId ?? is });
  }
  const bulunmayan = (m: ReadonlyMap<number, bigint>): Map<number, bigint> => new Map([...stoktaBulunamayan(satirlar, netler, tasimalar, m)].filter(([, miktar]) => miktar > kirinti));
  return { acik: bulunmayan(acik), kapanmis: bulunmayan(kapanmis), retler, verilenRetler, beklenen, kirinti };
}

// Aynı parçanın kararını beklerken alınmış payları. Kararı bekler bulunmayan kadarı yeniden bekler; ondan artanın kararı uygunsuzluk sürerken
// verilmiştir: kırmızıya alınmamış ret kadarı kırmızı kalır, gerisi onaylanmıştır. Parça kararını beklerken sonraki adıma ya da ürüne geçmişse
// beklediği karar önceki adımındır; hangisi olduğunu ve kaçının burada durduğunu işin sayım hesabı bilir (5401).
async function uretimdeBekleyenler(
  db: Db, kokler: PaySahibi['koku'], parca: Parca, paylar: readonly BirakmaPayi[], lotunIsiHam: ReadonlyMap<number, number | null>, cikanlar: readonly CikanParca[],
): Promise<BirakmaPayi[]> {
  const sonuc: BirakmaPayi[] = [];
  const { satirlar, ...ham } = await uygunsuzluksuzOku(db, parca, [], null);
  // İşler hesaplarının köküyle okunur; yazılacak hareketin işi (payınki) olduğu gibi kalır.
  const kokuBul = await kokler([...[...ham.netler, ...ham.tasimalar, ...paylar].map((x) => x.uretimEmriId), ...satirlar.map((s) => s.partiEmriId), ...lotunIsiHam.values(), ...cikanlar.map((c) => c.is)]);
  const koku = (is: number | null): number | null => (is === null ? null : kokuBul(is)), lotunIsi = new Map([...lotunIsiHam].map(([parti, is]) => [parti, koku(is)]));
  const kendi = hesaplariyla({ satirlar: satirlar.map((s) => ({ ...s, partiEmriId: koku(s.partiEmriId) })), ...ham }, kokuBul);
  const lottakiler = [...new Set([
    ...kendi.netler.filter((n) => paylar.some((p) => p.partiId === n.partiId)).map((n) => n.uretimEmriId),
    ...paylar.flatMap((p) => [koku(p.uretimEmriId), lotunIsi.get(p.partiId) ?? null]),
  ])].filter((is) => is !== null);
  const kararlar = await islerinKararlari(db, parca, kendi, [...new Set([...kendi.netler.map((n) => n.uretimEmriId), ...lottakiler])], new Set(lottakiler));
  // Reddedildikten sonra hurdaya çıkmış parçanın yerine lotta duran tutulmaz. Yalnız adedi hazır gelmeyen, yapılmış parçada.
  for (const [is, retler] of cikanlar.length > 0 && paylar.every((p) => p.turetilen !== undefined || p.yerine !== undefined) ? kararlar.verilenRetler : []) {
    const aranan = kararlar.retler.get(is) ?? 0n, islenmis = retler.reduce((t, r) => t + r.miktar, 0n) - aranan;
    kararlar.retler.set(is, aranan - retSonrasiCikan(retler, islenmis, cikanlar.filter((c) => c.statuId === parca.statuId && koku(c.is) === is && paylar.some((p) => p.partiId === c.partiId))));
  }
  let kalan = [...paylar];
  const ver = (haklar: ReadonlyMap<number, bigint>, yeni: (is: number) => Partial<BirakmaPayi>): void => {
    const bolunen = islereBol(kalan, haklar, kendi.netler, lotunIsi, kararlar.kirinti, kokuBul);
    sonuc.push(...bolunen.verilen.map((p) => ({ ...p, ...yeni(p.is) })));
    kalan = bolunen.kalan;
  };
  ver(kararlar.acik, (is) => kararlar.beklenen.get(is)!);
  ver(kararlar.retler, () => ({ hal: 'reddedilmis' }));
  ver(kararlar.kapanmis, () => ({ hal: 'serbest', kararVerilemez: true }));
  return [...sonuc, ...kalan.map((p) => ({ ...p, hal: 'serbest' as const }))];
}

// Dönen hareket payın işini taşır ki işin neti uygunsuzluktan önceki hâline gelsin. İşi yazılmadan alınmış bekleyenin neti eski yerinde durur: oraya
// dönen yine işsiz yazılır, başka yere dönen kararı verilecek işin adını taşır; yoksa sonraki karar parçayı bulamaz.
async function donenIs(db: Db, p: BirakmaPayi, konumId: number, miktar: bigint): Promise<number | null> {
  if (p.uretimEmriId !== null || p.hal !== 'karar_bekliyor') return p.uretimEmriId;
  const yer = { konumId, partiId: p.partiId };
  const ham = (await sorgular.kaliteNetleri(db, p.malzemeId, p.statuId, 'karar_bekliyor')).filter((n) => ayniLot(n, yer)), netler = netleriTopla(ham, await kokBulucu(db)(ham.map((n) => n.uretimEmriId)));
  const net = netler.reduce((t, n) => t + (binde(n.net) > 0n ? binde(n.net) : 0n), 0n);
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
    // Mal kabul ya da fason dönüşü kontrolünü beklerken uygunsuzluğa giren parça serbest bırakılıyorsa kontrole dönmez: o kayıt da tutmaz.
    const kontroldenBirak = async (hareketId: number, kalite: KaliteDurumu): Promise<void> => {
      if (kalite !== 'serbest') return;
      if (p.kararVerilemez) {
        const ayniIsler = async (isler: readonly number[]): Promise<number[]> => { const koku = await kokBulucu(db)([...isler, p.is]); return isler.filter((x) => p.is !== null && koku(x) === koku(p.is)); };
        await verilemeyenKararlaBirak(db, { hareketId, kisiId, ayniIsler });
      }
      if (!p.karantinada || p.onceki !== 'karar_bekliyor') return;
      for (const tur of ['mal_kabul', 'sartli_fason'] as const) await girisKontrolundenBirak(db, { tur, hareketId, kisiId });
    };
    const cevir = async (konumId: number, m: bigint, azOnceKondu: boolean): Promise<void> => {
      const uretimEmriId = await donenIs(db, p, konumId, m);
      const hareketId = await kaliteDegistir(db, kisiId, { malzemeId: p.malzemeId, konumId, partiId: p.partiId, statuId: p.statuId, kaynak: 'red', hedef, miktar: m, uretimEmriId, aciklama, azOnceKondu });
      await kontroldenBirak(hareketId, hedef);
      yazilan.push({ hareketId, sahip: p.sahip });
    };
    if (!p.karantinada || p.hal === 'giris_kontrolu') { await cevir(p.konumId, miktar, false); continue; }
    const cikan = await karantinadanBirak(db, kisiId, {
      partiId: p.partiId, hedefKonumId, aciklama, miktar: bindenMetin(miktar), kaliteDurumu: 'red', satir: p, ...(p.fason ? { fasonDonusu: hedef === 'sartli' ? 'sartli' : 'serbest' } : {}),
    });
    for (const c of cikan) {
      yazilan.push({ hareketId: c.hareketId, sahip: p.sahip });
      if (c.kaliteDurumu === 'red') await cevir(c.hedefKonumId, binde(c.miktar), true);
      else await kontroldenBirak(c.hareketId, c.kaliteDurumu);
    }
  }
  return yazilan;
}
