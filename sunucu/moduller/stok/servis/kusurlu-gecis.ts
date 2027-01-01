// 5612: sonraki operasyon öncekinden önce sayılınca ara hâlden eksiye serbest düşülür. Hâlin eksiği tamamlandığında serbest hâlâ eksideyse gidenlerin o
// kadarı orada duran kırmızı ya da bekleyendir: geçiş onlardan yeniden yazılır, parça vardığı yerde de serbest kalmaz.
import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { adimGecisi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { gecenKusurlu, type GirdiKusuru, oncekiKararIletileri, reddiBulunamayanIletisi, serbesttenRedIletileri } from '../gecen-karar-kurallar.ts';
import { binde, bindenMetin, enKotuKalite } from '../kurallar.ts';
import { ILK_PARCA_RETI, KALITE_KARARI, KUSURLU_GECIS, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { tekIsinPayi } from './aile-payi.ts';
import { alinanKusurlular, eksidenAlinanlar } from './alt-parca-bugun.ts';
import { disaridanGirenler, type Hal, halleriKilitle, isinHalleri, kusurluGirenler } from './isin-halleri.ts';
import { duranPay, netSerbest, type ParcaHali, serbestteniCevir } from './isin-payi.ts';
import { bekleyeninSartlisi } from './bekleyen-sarti.ts';
import { kaliteDegistir } from './hareket.ts';
import { emirAilesi } from './kol-emri.ts';
import { enAzi, sifirdan } from './miras.ts';
import { bakiyeDegistir, hareket } from './ortak.ts';
import type { DonusenCikis, DonusumGirisi } from '../tutan-kurallar.ts';
import { statuTasi } from './rezerve.ts';
import { sayimDonusumleriniYaz, tutmaDonusumunuYaz } from './tutan.ts';
import { ISIN_BASLIKLARI, type Ondeki, urununKusurAcigi } from './urun-hesabi.ts';

interface Isi { uretimEmriId: number; kisiId: number }
type Kusur = 'red' | 'karar_bekliyor' | 'sartli';
type Gecenler = Required<GirdiKusuru>;
// Vardığı yerden de ileri geçmiş parça: orada yazıldığı kalite ve bugünkü hâli.
interface Ilerleyen { asil: KaliteDurumu; kalite: Kusur; miktar: bigint }
type StatuluHal = Hal & { statuId: number };
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);

// Bölünmüş işin ve dallı rotanın eksisi yalnız bu işin parçasıyla açıklanmaz, dokunulmaz. Döner: kişinin göreceği iletiler.
export async function kusurluGecisiYaz(db: Db, g: Isi): Promise<string[]> {
  if ((await sorgular.emirlerinEksiMalzemeleri(db, [g.uretimEmriId])).length === 0) return [];
  const gecis = await adimGecisi(db, g.uretimEmriId, { kararsiz: true });
  if (gecis === null || !gecis.duzRota() || !gecis.siraDisi() || (await emirAilesi(db, [g.uretimEmriId])).uyeler.length > 1) return [];
  const haller = await isinHalleri(db, gecis, null, gecis.butunAdimlar()), iletiler: string[] = [];
  // Aradaki fasonun parçası kendi hâlindedir; gidişi ve dönüşü belgeyle yazılmıştır.
  const aralar = haller.slice(0, -1).filter((h): h is StatuluHal => h.statuId !== null && h.sonrasi.length === 0);
  const gecenler = async (h: Hal): Promise<Gecenler> => gecenMiktar(db, g.uretimEmriId, h), varMi = (k: Gecenler): boolean => k.red + k.bekleyen + k.sartli > 0n;
  const ondekiler = async (): Promise<Ondeki[]> => {
    const sonuc: Ondeki[] = [];
    // Fasondan dönenin kırmızısı fasonun hâlindedir; sonraki operasyonun sayımı onu oradan alır.
    for (const h of haller.slice(0, -1).flatMap((x) => [x, ...x.sonrasi])) sonuc.push({ ...h, red: await duranToplami(db, h, 'red', g.uretimEmriId), bekleyen: await duranToplami(db, h, 'karar_bekliyor', g.uretimEmriId) });
    return sonuc;
  };
  let kilitli = false, ilerleyen: Ilerleyen[] = [];
  for (const h of aralar) {
    if (ilerleyen.length === 0 && !varMi(await gecenler(h))) continue;
    // Satırlar kararın tuttuğu sırayla, hepsi birden kilitlenir; elle kalite çevirmesi iş kilidini almaz.
    if (!kilitli) await halleriKilitle(db, haller);
    kilitli = true;
    const varis = haller[haller.indexOf(h) + 1]!, sonraki: Ilerleyen[] = [], gecen: Gecenler = { red: 0n, bekleyen: 0n, sartli: 0n }, tutulanlar: DonusenCikis[] = [];
    const yaz = async (x: Ilerleyen): Promise<void> => {
      sonraki.push(...await gecisiYaz(db, g, h, varis, haller[haller.indexOf(varis) + 1], x, tutulanlar));
      gecen[x.kalite === 'karar_bekliyor' ? 'bekleyen' : x.kalite] += x.miktar;
    };
    const sartliDusulen = async (): Promise<bigint> => (await bekleyeninSartlisi(db, h, [g.uretimEmriId])).dusulen, once = await sartliDusulen();
    for (const x of ilerleyen) await yaz(x);
    const { red, bekleyen, sartli } = await gecenler(h);
    await yaz({ asil: 'serbest', kalite: 'red', miktar: red });
    await yaz({ asil: 'serbest', kalite: 'karar_bekliyor', miktar: bekleyen });
    await yaz({ asil: 'serbest', kalite: 'sartli', miktar: sartli });
    ilerleyen = sonraki;
    if (!varMi(gecen)) continue;
    // Aynı malzemenin sonraki hâline kendi kalitesiyle çevrildi; ürüne ya da çıktı kartına giren ise serbest girmişti.
    if (varis.malzemeId !== h.malzemeId) iletiler.push(...await varistaAl(db, g, h, varis, gecen, tutulanlar, varis === haller.at(-1) ? await urununKusurAcigi(db, g.uretimEmriId, gecis, await ondekiler()) : null, (await disaridanGirenler(db, { sahip: tekIsinPayi(g.uretimEmriId), isEmriId: null, haller, gecis })).bekleyen[haller.indexOf(varis)]!));
    if (varis.malzemeId !== h.malzemeId) await bekleyeniSartliYaz(db, g, h, varis, await sartliDusulen() - once);
  }
  return iletiler;
}
// Sırasız sayılan iş, kusurlu malzemesinin kalitesini sayımın sonunda bütün hâllerine yazar (sirasizinKalitesiniYaz). Satırlar o zaman kilitlense, aynı lottan
// sayan iki iş birbirinin sayımda tuttuğunu beklerdi: sayımın dokunacağı her satırla (işlenmemiş malzeme, istasyonun boş satırı) birlikte önceden kilitlenir.
export async function sirasizinSatirlariniKilitle(db: Db, { uretimEmriId, konumId, hamlar }: { uretimEmriId: number; konumId: number; hamlar: readonly number[] }): Promise<void> {
  const alinanlar = await alinanKusurlular(db, [uretimEmriId]);
  let kusurlu = (await eksidenAlinanlar(db, uretimEmriId)).length > 0;
  for (const m of kusurlu ? [] : hamlar) kusurlu ||= (await sorgular.kaliteBakiyeleri(db, m, null, ['karar_bekliyor', 'sartli'], null)).some((x) => x.konumId === konumId);
  if (!kusurlu && alinanlar.length === 0) return;
  const gecis = await adimGecisi(db, uretimEmriId, { kararsiz: true });
  if (gecis === null || !gecis.duzRota() || !gecis.siraDisi()) return;
  const haller = await isinHalleri(db, gecis, null, gecis.butunAdimlar());
  if (kusurlu || bekleyenGirenler(alinanlar, haller, gecis).length > 0) await halleriKilitle(db, [...haller, ...hamlar.map((malzemeId) => ({ malzemeId, statuId: null }))], konumId);
}
const bekleyenGirenler = (...x: Parameters<typeof kusurluGirenler>): ReturnType<typeof kusurluGirenler> => kusurluGirenler(...x).filter((g) => g.bekleyen > 0 || g.sartli);
// 5831: sırasız sayımda ürün, parçası gelmeden serbest ya da bekler girer; kalitesi sonradan gelen parçanındır. İşte duran, alınan malzemeden çıkabilecekten iyi
// olamaz: fazlası üründe kırmızıya (taşınmadan sayılmış alt parça, 5830), beklere ya da şartlıya alınır. Kalitenin elle iyileştirdiği düşülür.
export async function sirasizinKalitesiniYaz(db: Db, g: Isi): Promise<void> {
  const alinanlar = await alinanKusurlular(db, [g.uretimEmriId]), eksiden = await eksidenAlinanlar(db, g.uretimEmriId);
  if (alinanlar.length + eksiden.length === 0) return;
  const gecis = await adimGecisi(db, g.uretimEmriId, { kararsiz: true });
  if (gecis === null || !gecis.duzRota() || !gecis.siraDisi() || (await emirAilesi(db, [g.uretimEmriId])).uyeler.length > 1) return;
  const haller = await isinHalleri(db, gecis, null, gecis.butunAdimlar()), sahip = tekIsinPayi(g.uretimEmriId), urun = haller.at(-1);
  // İşin kendi bekleyeni buranın işi değildir: girende kusur yoksa satırları kilitlenmez, aynı lottan sayan başka işle kilitlenme olmaz.
  const girenler = bekleyenGirenler(alinanlar, haller, gecis);
  if (girenler.length + eksiden.length === 0) return;
  // Son operasyon henüz sayılmadıysa hesabın sonu ara parçadır: ona dokunulmaz, ürünü yoktur.
  if (urun === undefined || urun.malzemeId !== (await uretimEmriOzeti(db, g.uretimEmriId))?.malzemeNo) return;
  await halleriKilitle(db, haller);
  const iyilesenler = await sorgular.elleIyilesenler(db, { uretimEmriId: g.uretimEmriId, basliklar: [...ISIN_BASLIKLARI, KUSURLU_GECIS] });
  const duranlar = async (h: Hal | Hal['sonrasi'][number]) => {
    const adedi = (m: bigint): number => (m < 0n ? -h.olcek.adede(-m) : h.olcek.adede(m)), oku = (k: Kusur): Promise<bigint> => duranToplami(db, h, k, g.uretimEmriId);
    const iyilesen = (nereden: readonly KaliteDurumu[], nereye: readonly KaliteDurumu[]): bigint =>
      sifirdan(topla(iyilesenler.filter((x) => x.malzemeId === h.malzemeId && x.statuId === h.statuId && nereden.includes(x.nereden) && nereye.includes(x.nereye)), (x) => binde(x.miktar)));
    // Kalite işi yazmadan lota karar verince parça işin hesabında öteki kalitede görünür; işin kendi lotunda duran sayılır.
    const elleGiren = async (k: KaliteDurumu): Promise<bigint> => {
      const satirlar = (await sorgular.kaliteBakiyeleri(db, h.malzemeId, h.statuId, [k], g.uretimEmriId)).filter((x) => x.partiEmriId === g.uretimEmriId), kendi = new Set(satirlar.map((x) => x.partiId));
      return sifirdan(topla(satirlar, (x) => binde(x.serbest)) - topla((await duranPay(db, h, k, sahip)).filter((x) => kendi.has(x.partiId)), (x) => x.alinan));
    };
    const elleSartli = await elleGiren('sartli'), sartli = await oku('sartli') + elleSartli, bekleyen = await oku('karar_bekliyor') + await elleGiren('karar_bekliyor');
    const kullanilabilir = await netSerbest(db, h, sahip) + elleSartli + await elleGiren('serbest');
    const sartiYazili = (await bekleyeninSartlisi(db, h, [g.uretimEmriId])).bekleyen;
    return {
      kirmiziOlmayan: adedi(kullanilabilir + bekleyen - iyilesen(['red'], ['karar_bekliyor', 'sartli', 'serbest'])),
      // Bekleyen parça dururken eksi varsa sonraki operasyon onu saymıştır: açık, sağlam parçanın eksiği değildir.
      kullanilabilir: adedi((kullanilabilir < 0n ? enAzi(0n, kullanilabilir + bekleyen) : kullanilabilir) - iyilesen(['red', 'karar_bekliyor'], ['sartli', 'serbest'])),
      sartsiz: adedi(kullanilabilir - sartli + sifirdan(bekleyen - sartiYazili) - iyilesen(['red', 'karar_bekliyor', 'sartli'], ['serbest'])),
    };
  };
  // Hâlden sonrasında duran; aradaki sayılmamış operasyonun eksisi, ondan önceki hâlindir.
  const sonrasi = async (yeri: number, ne: 'kirmiziOlmayan' | 'kullanilabilir' | 'sartsiz'): Promise<number> => {
    let n = 0;
    for (const h of haller.slice(yeri)) for (const x of [h, ...h.sonrasi]) n += (await duranlar(x))[ne];
    return n;
  };
  // Son operasyona gelmemiş sağlam görünen parça: bekleyen malzemeden yapılan o olabilir, ürüne ancak ilerleyince bakılır.
  const aradaDuran = async (yeri: number): Promise<number> => { let n = 0; for (const h of haller.slice(yeri, -1)) for (const x of [h, ...h.sonrasi]) n += Math.max(0, (await duranlar(x)).kullanilabilir); return n; };
  const urunuAl = async (hedef: Kusur, adet: number): Promise<bigint> => {
    const istenen = urun.miktari(BigInt(Math.max(0, adet)) * 1000n), alinabilir: readonly KaliteDurumu[] = hedef === 'sartli' ? ['serbest'] : ['serbest', 'sartli'];
    let duran = 0n;
    for (const k of istenen > 0n ? alinabilir : []) duran += topla(await duranPay(db, urun, k, sahip), (x) => x.alinan);
    const miktar = enAzi(istenen, duran);
    if (miktar > 0n) await serbestteniCevir(db, urun, hedef, { kisiId: g.kisiId, sahip, miktar, tutan: null, aciklama: KUSURLU_GECIS });
    return istenen - miktar;
  };
  let fazla = 0;
  for (const x of eksiden) {
    const yeri = haller.findIndex((h) => h.statuId === x.statuId);
    if (yeri < 0) continue;
    const sayilan = gecis.sayilani(haller[yeri]!.adimlar.flatMap((a) => gecis.esleri(a))), adedi = (m: string): number => Math.ceil(sayilan * Number(m) / Number(x.hepsi) - 1e-9);
    const red = adedi(x.red), bekleyen = adedi(x.bekleyen);
    if (red > 0) await urunuAl('red', await sonrasi(yeri, 'kirmiziOlmayan') - (sayilan - red));
    if (bekleyen > 0) await urunuAl('karar_bekliyor', await sonrasi(yeri, 'kullanilabilir') - (sayilan - red - bekleyen));
    if (Number(x.sartli) > 0) fazla = Math.max(fazla, await sonrasi(yeri, 'sartsiz') - (sayilan - red - bekleyen - adedi(x.sartli)));
  }
  for (const x of girenler) {
    if (x.bekleyen > 0) await urunuAl('karar_bekliyor', await sonrasi(x.yeri, 'kullanilabilir') - (x.sayilan - x.bekleyen) - await aradaDuran(x.yeri));
    if (x.sartli) fazla = Math.max(fazla, await sonrasi(x.yeri, 'sartsiz') - x.saglam);
  }
  await bekleyeniSartliYaz(db, g, urun, urun, await urunuAl('sartli', fazla));
}
const duranToplami = async (db: Db, h: ParcaHali, kalite: Kusur, uretimEmriId: number): Promise<bigint> => topla(await duranPay(db, h, kalite, tekIsinPayi(uretimEmriId)), (x) => x.alinan);
// 5802: serbestin eksisini şartlı parça da kapatıyorsa giden odur; kırmızı ve bekleyen, ikisinin de yetmediği kadardır.
async function gecenMiktar(db: Db, uretimEmriId: number, h: Hal): Promise<Gecenler> {
  const net = binde((await sorgular.isinHalNetleri(db, [uretimEmriId], [h.malzemeId])).find((n) => n.statuId === h.statuId)?.net ?? '0'), duran = (k: Kusur): Promise<bigint> => duranToplami(db, h, k, uretimEmriId);
  const serbest = await netSerbest(db, h, tekIsinPayi(uretimEmriId)), sartli = await duran('sartli');
  return { ...gecenKusurlu({ net, serbest, bekleyen: await duran('karar_bekliyor'), red: await duran('red') }), sartli: net < 0n ? 0n : enAzi(sartli, sifirdan(sartli - serbest)) };
}
// Vardığı yerde serbest kalmış olan, adetle. Sayımın ve kararların orada zaten kırmızı ya da bekler yazdığı düşülür; onaylanan iki yanda da sayılmaz.
// malzemesiBekleyen: malzemesinin kararını bekleyen; ilk parça onayı onu serbest yapmaz (5787).
async function varistaSerbest(db: Db, uretimEmriId: number, h: Hal, varis: Hal, malzemesiBekleyen: number): Promise<number> {
  const cikan = await sorgular.haldenKusurluCikan(db, uretimEmriId, h), { giren, onaylanan } = await sorgular.haleKusurluGiren(db, uretimEmriId, varis, {
    giren: [sorgular.URETIM_SAYIMI, ILK_PARCA_RETI, OLCUM_KARARI, KUSURLU_GECIS], onaylanan: [KALITE_KARARI, OLCUM_KARARI],
  });
  const adet = (x: Hal, m: string): number => x.olcek.adede(binde(m)), onay = adet(varis, onaylanan);
  return adet(h, cikan.red) + Math.max(0, adet(h, cikan.bekleyen) - onay, Math.min(adet(h, cikan.bekleyen), malzemesiBekleyen)) - (adet(varis, giren) - onay);
}
async function varistaAl(db: Db, g: Isi, h: Hal, varis: Hal, gecen: Gecenler, tutulanlar: readonly DonusenCikis[], acik: { red: number; hepsi: number } | null, malzemesiBekleyen: number): Promise<string[]> {
  const adedi = (m: bigint, x: Hal): number => (m <= 0n ? 0 : x.olcek.adede(m)), eksik = acik?.hepsi ?? await varistaSerbest(db, g.uretimEmriId, h, varis, malzemesiBekleyen);
  const red = Math.min(Math.max(0, acik?.red ?? eksik), adedi(gecen.red, h)), bekleyen = Math.min(Math.max(0, eksik - red), adedi(gecen.bekleyen, h));
  const cevrilenler: DonusumGirisi[] = [];
  const cevir = async (adet: number, hedef: Exclude<Kusur, 'sartli'>): Promise<bigint> => {
    if (adet <= 0) return 0n;
    const istenen = varis.miktari(BigInt(adet) * 1000n), duran = topla([...await duranPay(db, varis, 'serbest', tekIsinPayi(g.uretimEmriId)), ...await duranPay(db, varis, 'sartli', tekIsinPayi(g.uretimEmriId))], (x) => x.alinan);
    cevrilenler.push(...await serbestteniCevir(db, varis, hedef, { kisiId: g.kisiId, sahip: tekIsinPayi(g.uretimEmriId), miktar: enAzi(istenen, duran), tutan: null, aciklama: KUSURLU_GECIS }));
    return istenen - enAzi(istenen, duran);
  };
  const bulunmayan = await cevir(red, 'red'), beklemeyen = await cevir(bekleyen, 'karar_bekliyor');
  if (gecen.sartli > 0n) cevrilenler.push(...await serbestteniCevir(db, varis, 'sartli', { kisiId: g.kisiId, sahip: tekIsinPayi(g.uretimEmriId), miktar: varis.miktari(BigInt(adedi(gecen.sartli, h)) * 1000n), tutan: null, aciklama: KUSURLU_GECIS }));
  // 5563: burada kırmızıya ya da beklere alınan, yukarıda tutulan parçadan yeniden yazılan geçişin kendisidir.
  await sayimDonusumleriniYaz(db, tutulanlar, cevrilenler);
  const yoldakiler = bulunmayan <= 0n ? [] : await sorgular.serbestYoldaki(db, varis.malzemeId, varis.statuId, [g.uretimEmriId]), yolda = enAzi(bulunmayan, topla(yoldakiler, (t) => binde(t.miktar)));
  return [
    ...serbesttenRedIletileri({ serbestten: red - adedi(bulunmayan, varis), yolda: adedi(yolda, varis), uygunsuzlukta: 0, urun: true, teslimler: yoldakiler.map((t) => t.no) }),
    ...reddiBulunamayanIletisi(adedi(bulunmayan - yolda, varis)),
    ...oncekiKararIletileri(BigInt(bekleyen) * 1000n, { bekleyen: BigInt(bekleyen - adedi(beklemeyen, varis)) * 1000n, red: 0n }),
  ];
}

// Kararını bekleyen parça önceki operasyonda şartlı kabul edilmişse, onu lotu bilinmeden almış ürünün şartı da yazılır: onay onu serbest bırakmaz (5538).
async function bekleyeniSartliYaz(db: Db, g: Isi, h: Hal, varis: Hal, sartli: bigint): Promise<void> {
  if (sartli <= 0n) return;
  const sahip = tekIsinPayi(g.uretimEmriId), duranlar = await duranPay(db, varis, 'karar_bekliyor', sahip), yazili = (await bekleyeninSartlisi(db, varis, [g.uretimEmriId])).bekleyen;
  const yazilacak = enAzi(varis.miktari(BigInt(h.olcek.adede(sartli)) * 1000n), sifirdan(topla(duranlar, (x) => x.alinan) - yazili));
  // Şartlıya çıkan, önce şartı yazılı olandır (bekleyendekiSartli): o da birlikte çevrilmezse yazılan artmaz.
  let kalan = yazilacak > 0n ? yazilacak + yazili : 0n;
  for (const { konumId, partiId, alinan } of duranlar) {
    const miktar = enAzi(alinan, kalan), yer = { malzemeId: varis.malzemeId, statuId: varis.statuId, konumId, partiId, miktar, uretimEmriId: g.uretimEmriId, aciklama: KUSURLU_GECIS };
    if (miktar <= 0n) return;
    await kaliteDegistir(db, g.kisiId, { ...yer, kaynak: 'karar_bekliyor', hedef: 'sartli' });
    await kaliteDegistir(db, g.kisiId, { ...yer, kaynak: 'sartli', hedef: 'karar_bekliyor' });
    kalan -= miktar;
  }
}

// Lotsuz ve asil kaliteyle yazılmış geçişi, burada duran parçadan yeniden yazar. Döner: vardığı yerde artık durmayan.
async function gecisiYaz(db: Db, g: Isi, { malzemeId, statuId, olcek }: StatuluHal, varis: Hal, sonraki: Hal | undefined, { asil, kalite, miktar }: Ilerleyen, tutulanlar: DonusenCikis[]): Promise<Ilerleyen[]> {
  if (miktar <= 0n) return [];
  const duranlar = (await duranPay(db, { malzemeId, statuId }, kalite, tekIsinPayi(g.uretimEmriId))).map((x) => ({ ...x }));
  const duranlardan = (m: bigint): { konumId: number; partiId: number | null; miktar: bigint }[] => {
    let kalan = m;
    return duranlar.flatMap((d) => {
      const al = enAzi(d.alinan, kalan);
      d.alinan -= al;
      kalan -= al;
      return al <= 0n ? [] : [{ konumId: d.konumId, partiId: d.partiId, miktar: al }];
    });
  };
  const ortak = { malzemeId, uretimEmriId: g.uretimEmriId, aciklama: KUSURLU_GECIS };
  const ilerleyen: Ilerleyen[] = [];
  // Yerine konacak parçası bulunmayan geçiş geri alınmaz: alınsaydı burada olmayan parça görünürdü.
  let kalan = enAzi(miktar, topla(duranlar, (d) => d.alinan));
  const lotsuzlar = (nereden: { malzemeId: number; statuId: number }, nereye: Hal | undefined, k: KaliteDurumu): Promise<sorgular.LotsuzGecis[]> =>
    sorgular.lotsuzGecisler(db, g.uretimEmriId, { ...nereden, sonrakiStatuId: nereye?.malzemeId === nereden.malzemeId ? nereye.statuId : null, kalite: k }, [KALITE_KARARI, OLCUM_KARARI]);
  const gecisler = await lotsuzlar({ malzemeId, statuId }, varis, asil);
  for (const c of gecisler) {
    if (kalan <= 0n) break;
    const gecen = binde(c.miktar), m = enAzi(gecen, kalan), kaynaklar = duranlardan(m);
    kalan -= m;
    if (c.hareketId === null || c.neden === null) {
      const bugunku = c.vardigi ?? 'serbest', yazilan = c.yazilan ?? 'serbest';
      const lotsuzDuran = async (k: KaliteDurumu): Promise<bigint> => topla((await duranPay(db, varis, k, tekIsinPayi(g.uretimEmriId))).filter((x) => x.partiId === null && x.konumId === c.konumId), (x) => x.alinan);
      const lotsuz = await lotsuzDuran(bugunku), oradakiler: [KaliteDurumu, bigint][] = [];
      // Serbest geçip orada kusurlu olan: orada duran, kusurlu geçenlerden çok olan kadarı.
      let serbestOlmayan = yazilan === 'serbest' ? sifirdan(m - lotsuz) : 0n;
      for (const k of ['red', 'karar_bekliyor', 'sartli'] as const) {
        const x = serbestOlmayan <= 0n ? 0n : enAzi(serbestOlmayan, sifirdan(await lotsuzDuran(k) - topla(gecisler.filter((y) => y !== c && y.konumId === c.konumId && y.vardigi === k), (y) => binde(y.miktar))));
        serbestOlmayan -= x;
        oradakiler.push([k, x]);
      }
      const cevrilen = topla(oradakiler, ([, x]) => x), orada = yazilan === 'serbest' ? m - cevrilen : enAzi(m, lotsuz);
      oradakiler.push([bugunku, orada]);
      // Kararından önce giden yazıldığı kaliteyle, sonra giden kararınkiyle düşülmüştür.
      const giden = m - cevrilen - orada;
      const sonraGiden = giden === 0n || yazilan === bugunku || varis.statuId === null ? 0n : enAzi(giden, topla(await lotsuzlar({ malzemeId: varis.malzemeId, statuId: varis.statuId }, sonraki, bugunku), (x) => binde(x.miktar)));
      const gidenler = [[bugunku, sonraGiden], [yazilan, giden - sonraGiden]] as const;
      // 5563: orada tutulan parçanın kaydı, yerine konanla döner.
      const donenler = new Map<KaliteDurumu, number>();
      for (const [kaynakKalite, x] of [...oradakiler, ...gidenler]) {
        if (x <= 0n) continue;
        const id = await statuTasi(db, g.kisiId, { ...ortak, partiId: null, kaynakKonumId: c.konumId, hedefKonumId: c.konumId, kaynakStatuId: varis.statuId, hedefStatuId: statuId, kaynakKalite, hedefKalite: asil, miktar: x, eksiden: false });
        if (kaynakKalite !== 'serbest' && !donenler.has(kaynakKalite)) donenler.set(kaynakKalite, id);
      }
      // Vardığı yerde daha kötü hâlde duran öyle kalır, ilerlemiş olan da oradan öyle geçer.
      const varinca = enKotuKalite(kalite, bugunku) as Kusur;
      // Yerine konan da lotsuzsa vardığı yerin satırı kapanır, ilerlemiş olanın lotu değişmez.
      for (const [k, x] of gidenler) {
        const acik = x - (k === varinca ? topla(kaynaklar.filter((y) => y.partiId === null), (y) => y.miktar) : 0n);
        if (acik > 0n) ilerleyen.push({ asil: k, kalite: varinca, miktar: acik });
      }
      const yerine = [...oradakiler, [bugunku, giden] as [KaliteDurumu, bigint]];
      for (const k of kaynaklar) {
        for (const y of yerine) {
          const x = enAzi(k.miktar, y[1]);
          if (x <= 0n) continue;
          k.miktar -= x;
          y[1] -= x;
          const id = await statuTasi(db, g.kisiId, { ...ortak, partiId: k.partiId, kaynakKonumId: k.konumId, hedefKonumId: c.konumId, kaynakStatuId: statuId, hedefStatuId: varis.statuId, kaynakKalite: kalite, hedefKalite: enKotuKalite(kalite, y[0]), miktar: x, eksiden: false }), donen = donenler.get(y[0]);
          if (donen !== undefined) await tutmaDonusumunuYaz(db, { cikisHareketId: donen, girisHareketId: id, miktar: bindenMetin(x), urunMiktari: bindenMetin(x) });
        }
      }
      continue;
    }
    const geriAlma = await sorgular.hareketYaz(db, hareket({ ...ortak, tur: 'geri_alma', miktar: c.miktar, kisiId: g.kisiId, hedefKonumId: c.konumId, hedefStatuId: statuId, hedefKaliteDurumu: asil, geriAlinanId: c.hareketId }));
    await bakiyeDegistir(db, { malzemeId, konumId: c.konumId, partiId: null, statuId, kaliteDurumu: asil, fark: gecen });
    for (const k of [...kaynaklar.map((x) => ({ ...x, kaliteDurumu: kalite })), { konumId: c.konumId, partiId: null, miktar: sifirdan(gecen - m), kaliteDurumu: asil }]) {
      if (k.miktar <= 0n) continue;
      const cikis = await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId, miktar: bindenMetin(k.miktar), kisiId: g.kisiId, partiId: k.partiId, partiSecimi: k.partiId === null ? null : 'kisi', kaynakKonumId: k.konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: k.kaliteDurumu,
        onayliEksi: k.kaliteDurumu === 'serbest' && c.eksi, cikisNedeni: c.neden, uretimEmriId: g.uretimEmriId, isEmriId: c.isEmriId,
        // Kırmızıya alınan ürünle aynı açıklama: uygunsuzluk kapanırken üründeki parça kaynağını bununla bulur.
        aciklama: k.kaliteDurumu === 'serbest' ? c.aciklama : KUSURLU_GECIS,
      }));
      await bakiyeDegistir(db, { malzemeId, konumId: k.konumId, partiId: k.partiId, statuId, kaliteDurumu: k.kaliteDurumu, fark: -k.miktar });
      if (k.kaliteDurumu !== 'serbest') tutulanlar.push({ hareketId: cikis, miktar: k.miktar, kalite: k.kaliteDurumu, urun: varis.miktari(BigInt(olcek.adede(k.miktar)) * 1000n) });
      if (asil !== 'serbest') await tutmaDonusumunuYaz(db, { cikisHareketId: geriAlma, girisHareketId: cikis, miktar: bindenMetin(k.miktar), urunMiktari: bindenMetin(k.miktar) });
    }
  }
  return ilerleyen;
}
