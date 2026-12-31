import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { rotaKontrollu } from '#paylasilan/fason-kontrol.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type EmirAilesi, emirAilesi, paylaraBol } from './kol-emri.ts';
import { emirlerinIsEmriIdleri, emirlerinKatildigi, fasonHareketiOzeti, isEmriOzeti, isEmriOzetleri, kabulEdilenKaliteAdimlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { bekleyenCevirmeler, binde, bindenMetin, type CevirmeKaynagi, type DonenPayi, enKotuKalite, istasyonaGelenleriSay, RAFA_HEDEF_TURLERI, sayilmamisDonen } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { bakiyeDegistir, hareket, kilitliOlan, siraliKilitle } from './ortak.ts';
import { depoIstasyonlari } from './rafa.ts';
import { ilkParcaKaydi, type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';
import { type AdimBilgisi, adimBilgileri, oncekiSayilan, statuCevir } from './uretim.ts';

// 3871 a, 5231: girdisiz rotada fasondan dönen parça zaten stoktadır; son adımın sayımı onu yeni ürün olarak yazmaz, yoksa stok iki kez sayılır.
// Kaç adedin yeni olmadığını yer değil toplam söyler: elle girilen ve dönen eksi sayılan (sayilmamis). Parça yolda ya da bulunamıyorsa da yeni
// giriş yazılmaz. Bulunan son istasyona alınır: önce istasyonda duran, sonra işin, sonra üst işin adıyla kabulde, depoda
// ve öteki istasyonlarda duran.
// onceki: son adımın bu sayımdan önceki sağlam (kabul edilen hatalı dahil), karar bekleyen ve red toplamı. emirler: iş ve ona katılmış kolları (4335).
// bekletenKarar: sayım isEmriId adımının kendi ilk parça ya da ölçüm kararını bekliyor (önceki adımın kararını bekleyen sayılmaz).
export interface DonenSayimi {
  malzemeId: number; konumId: number; uretimEmriId: number; statuId: number | null; kalite: KaliteDurumu; aciklama: string; emirler: readonly number[]; onceki: bigint;
  isEmriId: number | null; bekletenKarar: TutanKaydi | null;
}
export const enAz = (...x: bigint[]): bigint => x.reduce((a, b) => (b < a ? b : a));
export const art = (x: bigint): bigint => (x > 0n ? x : 0n);
const anahtari = (x: { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }): string =>
  `${String(x.konumId)}|${String(x.partiId)}|${String(x.statuId)}|${x.kaliteDurumu}`;

// Kolların payı birbirinin sayımına bağlıdır: ailenin son adım sayımları sıraya girer. Üst iş satırını kollar paylaşımlı tuttuğundan o satır
// yükseltilmez (iki kol birbirini kilitler); bakiyeler okunmadan önce alınır.
export async function donenAilesiniKilitle(db: Db, emirler: readonly number[]): Promise<void> {
  await islemKilidiAl(db, 'stok.donen-parca', Math.min(...emirler, ...(await emirAilesi(db, emirler)).uyeler));
}
// 5235: hurda sayımının gözüyle okuma. isEmriId: hurdanın yazıldığı adım, fark: kaydı yazılmış bu hurda. gecilen: parçanın hurdaya ayrıldığı adım
// (kararda hatalı adım); o adımdan geçmiş parça hurdanın değildir. Hatalı ayrılan parça o adımda sayılmamıştır, kararı verilince ayrıca eklenmez.
// duzeltme: ailenin düşmemiş hurdaları boşa çıkan parçayı sırayla alır; biri ötekini harcanmış saydırmaz.
export interface HurdaGozu { isEmriId: number; fark: bigint; gecilen: number; duzeltme: boolean }
// Son operasyonda hepsi hatalı ayrılan parçanın tekrarı da son adımdır: işin mamulü ikisinde birden sayılmış olabilir (5509).
const sonAdimlari = (bilgiler: ReadonlyMap<number, AdimBilgisi>, emirId: number): number[] =>
  [...bilgiler].filter(([, b]) => b.uretimEmriId === emirId && b.sonAdim && !b.zincirDisi).map(([id]) => id);
export async function otekiSonAdimlarinSaglami(db: Db, emirId: number, isEmriId: number): Promise<bigint> {
  let toplam = 0n;
  for (const id of sonAdimlari(await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? []), emirId)) {
    if (id !== isEmriId) toplam += await oncekiSayilan(db, emirId, id, 'saglam', 0n);
  }
  return toplam;
}
// İşin istasyona gelen ve oradan giden parçası, karşı konum başına (istasyonaGelenleriSay).
export async function istasyonaGelenler(db: Db, malzemeId: number, konumId: number, emirler: readonly number[]): Promise<{ konumId: number; gelen: bigint; giden: bigint }[]> {
  const yol = await sorgular.istasyonVeFasonYolu(db, malzemeId, konumId, emirler);
  const donusVar = yol.some((h) => h.yon === 'donus'), oplar = new Map<number, number | null>();
  // Gidişin operasyonu fason kaydındadır; tur yalnız dönüşten sonraki gidişle kapanır.
  let dondu = false;
  for (const h of donusVar ? yol : []) {
    dondu ||= h.yon === 'donus';
    if (!dondu || h.gidisId === null || oplar.has(h.gidisId)) continue;
    const g = await fasonHareketiOzeti(db, h.gidisId);
    oplar.set(h.gidisId, g === null ? null : (await isEmriOzeti(db, g.isEmriId))?.opNo ?? null);
  }
  return istasyonaGelenleriSay(konumId, yol.map((h) => ({ ...h, miktar: binde(h.miktar), op: h.yon === 'gidis' ? oplar.get(h.gidisId ?? 0) ?? null : h.op })));
}
// Ailenin üyeleri ile son adımları (birden çoksa sonIsEmriId en sonuncusudur). dondu: kendi adıyla fasondan parça döndürmüş; ötekiler üst işin parçasını kullanır. saglam: son adımın sağlam, karar bekleyen ve red toplamı.
export interface DonenUyesi { id: number; sonIsEmriId: number | null; saglam: bigint; dondu: boolean }
export interface DonenHavuzu { sayilmamis: bigint; aile: EmirAilesi; uyeler: DonenUyesi[]; fireler: sorgular.UrunFiresi[] }
// Ailenin sayılmamış dönen parçasından işe düşen; iş fasondan dönmüş ürünle yürümüyorsa null (eski kural).
// Hurda çıkışı yazılan parça elden de sayılandan da düşer. Elle fire çıkışı yalnız henüz sayılmamış parçayı azaltır ve düşmemiş hurdanın yerine geçer.
export async function donenHavuzu(db: Db, d: Pick<DonenSayimi, 'malzemeId' | 'uretimEmriId' | 'emirler'> & { onceki?: bigint }, hurda?: HurdaGozu): Promise<DonenHavuzu | null> {
  const aile = await emirAilesi(db, d.emirler);
  const uyeler = [...new Set([...d.emirler, ...aile.uyeler])];
  const akis = await sorgular.donenAkislari(db, d.malzemeId, uyeler);
  if (!akis.some((x) => x.dondu) || !akis.some((x) => binde(x.girilen) > 0n)) return null;
  const adimlar = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, uyeler)).values()].flat());
  const katildigi = await emirlerinKatildigi(db, uyeler);
  const fireler = await sorgular.urunFireleri(db, d.malzemeId, uyeler);
  // 5268: hatalı ayrılıp kabul edilen parça son adımdan kararla geçer; sayımı kalite adımındadır, son adımın sağlamına girmez.
  const kabuller = (await kabulEdilenKaliteAdimlari(db, uyeler)).filter((k) => adimlar.get(k.kaliteIsEmriId)?.sonAdim === true);
  const gecilenOp = hurda === undefined ? undefined : adimlar.get(hurda.gecilen)?.opNo;
  const paylar: DonenPayi[] = [];
  const okunan: DonenUyesi[] = [];
  for (const id of uyeler) {
    const kendi = [...adimlar].filter(([, b]) => b.uretimEmriId === id);
    const sonlar = sonAdimlari(adimlar, id);
    const gecilen = gecilenOp === undefined ? undefined : kendi.find(([, b]) => b.opNo === gecilenOp)?.[0];
    const x = akis.find((y) => y.uretimEmriId === id);
    const girisler = binde(await sorgular.sayimGirisleri(db, d.malzemeId, [id]));
    const fire = fireler.filter((f) => f.uretimEmriId === id);
    const topla = (uyar: (f: sorgular.UrunFiresi) => boolean): bigint => fire.reduce((t, f) => (uyar(f) ? t + binde(f.miktar) : t), 0n);
    const saglami = async (adim: number): Promise<bigint> => oncekiSayilan(db, id, adim, 'saglam', 0n);
    const kabul = kabuller.filter((k) => adimlar.get(k.kaliteIsEmriId)?.uretimEmriId === id);
    const okunanSaglam = async (): Promise<bigint> => {
      let toplami = 0n;
      for (const son of sonlar) toplami += await saglami(son);
      for (const k of kabul) toplami += await saglami(k.kaliteIsEmriId);
      return toplami;
    };
    const saglam = id === d.uretimEmriId && d.onceki !== undefined ? d.onceki : await okunanSaglam();
    const eldeki = binde(x?.eldeki ?? '0') - topla((f) => f.tur === 'sayim');
    const digerFire = enAz(topla((f) => f.tur !== 'sayim'), art(eldeki - art(saglam - girisler)));
    const elle = enAz(digerFire, topla((f) => f.tur === 'elle'));
    const hurdasi = async (idler: readonly number[]): Promise<bigint> => {
      if (hurda?.duzeltme === true) return 0n;
      let sayilan = 0n;
      for (const adim of idler) sayilan += await oncekiSayilan(db, id, adim, 'hurda', adim === hurda?.isEmriId ? hurda.fark : 0n);
      return art(sayilan - topla((f) => f.tur === 'sayim' && f.isEmriId !== null && idler.includes(f.isEmriId)) - elle);
    };
    const sonda = saglam + await hurdasi(sonlar);
    const gecen = gecilen === undefined || sonlar.includes(gecilen) ? 0n : await saglami(gecilen) + await hurdasi([gecilen]);
    paylar.push({
      id, ustleri: aile.ustleri(id), katildigi: katildigi.get(id)?.emirId ?? null, eldeki: eldeki - digerFire, usttenAlinan: binde(x?.usttenAlinan ?? '0'),
      sayilan: art((sonda > gecen ? sonda : gecen) - girisler),
    });
    okunan.push({ id, sonIsEmriId: sonlar.at(-1) ?? kabul[0]?.hataliIsEmriId ?? null, saglam, dondu: x?.dondu ?? false });
  }
  return { sayilmamis: sayilmamisDonen(d.uretimEmriId, paylar), aile, uyeler: okunan, fireler };
}
const sayilmamis = async (db: Db, d: DonenSayimi): Promise<bigint | null> => (await donenHavuzu(db, d))?.sayilmamis ?? null;
// Hareketi yazılmadan, istasyonda durduğu yerde sayılmış parça: sayılan toplamdan yeni girişler ve başka yerden alınanlar çıkınca kalan.
async function yerindeSayilan(db: Db, d: DonenSayimi): Promise<bigint> {
  const alinan = (await sorgular.alinmisDonenler(db, d.malzemeId, d.emirler)).reduce((t, x) => t + binde(x.miktar), 0n);
  return art(d.onceki - alinan - binde(await sorgular.sayimGirisleri(db, d.malzemeId, d.emirler)));
}
// Ailenin, işin kendisi ve ona katılmış kollar dışında, son operasyonu bu istasyonda olan üyeleri.
async function buradaSayanlar(db: Db, d: DonenSayimi, havuz: DonenHavuzu): Promise<DonenUyesi[]> {
  const otekiler = havuz.uyeler.filter((u) => !d.emirler.includes(u.id));
  const istasyonlar = await isEmriOzetleri(db, otekiler.flatMap((u) => (u.sonIsEmriId === null ? [] : [u.sonIsEmriId])));
  const sonuc: DonenUyesi[] = [];
  for (const u of otekiler) {
    const istasyonId = u.sonIsEmriId === null ? null : istasyonlar.get(u.sonIsEmriId)?.istasyonId ?? null;
    if (istasyonId !== null && await sorgular.istasyonKonumu(db, istasyonId) === d.konumId) sonuc.push(u);
  }
  return sonuc;
}
// 5534: işin bu istasyona getirdiği parçadan artık sayılamayacak olan: yerinde sayılan ile oradan hurdaya ya da fireye çıkan. İşten ayrılan ama ona
// katılmamış kolun kendi getirdiğinden fazla harcadığı da işin parçasıdır.
async function istasyondaHarcanan(db: Db, d: DonenSayimi, havuz: DonenHavuzu, buradakiler: readonly DonenUyesi[]): Promise<bigint> {
  const cikan = await sorgular.urunFireleri(db, d.malzemeId, havuz.uyeler.map((u) => u.id), d.konumId);
  const cikani = (emirler: readonly number[]): bigint => cikan.filter((f) => emirler.includes(f.uretimEmriId)).reduce((t, f) => t + binde(f.miktar), 0n);
  const kollari = havuz.uyeler.filter((u) => !d.emirler.includes(u.id));
  const kollarin = async (ustler: readonly number[]): Promise<bigint> => {
    let toplam = 0n;
    for (const u of kollari.filter((k) => ustler.includes(havuz.aile.ustleri(k.id)[0] ?? 0))) {
      const sayilan = buradakiler.includes(u) ? await yerindeSayilan(db, { ...d, emirler: [u.id], onceki: u.saglam }) : 0n;
      const gelen = (await istasyonaGelenler(db, d.malzemeId, d.konumId, [u.id])).reduce((t, g) => t + g.gelen, 0n);
      toplam += art(sayilan + cikani([u.id]) + await kollarin([u.id]) - gelen);
    }
    return toplam;
  };
  return await yerindeSayilan(db, d) + cikani(d.emirler) + await kollarin(d.emirler);
}
// Parçanın lotu işin ya da (bölünen işte) üst işlerinindir.
export const lotlari = (soy: readonly number[]) => (b: { partiEmriId: number | null }): boolean => b.partiEmriId !== null && soy.includes(b.partiEmriId);

const serbestOnce = <T extends { kaliteDurumu: KaliteDurumu }>(l: readonly T[]): T[] => [...l].sort((a, b) => FASON_KALITELERI.indexOf(a.kaliteDurumu) - FASON_KALITELERI.indexOf(b.kaliteDurumu));
type DuranParca = { konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; pay: bigint };
// 3888 a: yalnız GKK'nın kabule bıraktığı fason dönüşü alınır (anahtar başına, alınmış olan düşülür); kabuldeki başka parça kalır.
// 4298 (D4 h, Risk k2): 'rota' emirde dönüş GKK'sız da kabule girer; alınabilir, emrin kabule net girişidir (giren eksi çıkan, son adımın
// aldığı ve geri taşıdığı dahil). Kol kendi adıyla getirdiğini, yetmezse üst işin adıyla duranı alır; kardeş partininkine dokunmaz.
export async function kabuldekiDonenler(db: Db, d: { malzemeId: number; uretimEmriId: number }, adiyla: readonly number[], soy: readonly number[]): Promise<DuranParca[]> {
  const rota = rotaKontrollu((await uretimEmriOzeti(db, d.uretimEmriId))?.kontrolModeli);
  const alinabilir = new Map((await (rota ? sorgular.emrinKabuldekiNeti : sorgular.alinabilirDonenler)(db, d.malzemeId, adiyla)).map((x) => [anahtari(x), binde(x.miktar)]));
  return serbestOnce((await sorgular.kabuldekiEmirBakiyeleri(db, d.malzemeId, soy)).map((b) => ({ ...b, pay: alinabilir.get(anahtari(b)) ?? 0n })));
}
// Emrin rafa kaldırılmış ya da istasyona alınmış, statüsü değişmemiş parçası.
export async function depodakiDonenler(db: Db, malzemeId: number, emirId: number): Promise<DuranParca[]> {
  const yerler = { turler: [...RAFA_HEDEF_TURLERI, 'istasyon' as const], istasyonlar: await depoIstasyonlari(db), konumlar: [] };
  const sonuc: DuranParca[] = [];
  for (const kalite of FASON_KALITELERI) {
    for (const b of await sorgular.emrinDepodakiPaylari(db, malzemeId, null, emirId, yerler, kalite)) if (b.partiId !== null) sonuc.push({ ...b, partiId: b.partiId, statuId: null, pay: binde(b.pay) });
  }
  return sonuc;
}

// Emirlerin adıyla depoda ya da başka istasyonda duran parça. gideni: payın, verilen istasyondan (giden) oraya ya da oradan başka yere götürülmüş kadarı.
export interface DepoPayi extends DuranParca { emirId: number; gideni: bigint }
export async function depoPaylari(
  db: Db, d: { malzemeId: number; konumId: number }, emirler: readonly number[], giden: readonly { konumId: number; giden: bigint }[],
): Promise<DepoPayi[]> {
  const sonuc: DepoPayi[] = [];
  const sira = giden.map((g) => ({ konumId: g.konumId, miktar: g.giden })).filter((g) => g.miktar > 0n), bakilan = new Set<number>();
  for (const emirId of emirler) for (const b of await depodakiDonenler(db, d.malzemeId, emirId)) {
    if (b.konumId === d.konumId) continue;
    // Kolun oradan aldığı kendi adıyladır; bu adın payından düşülmezse bitmiş parça sayılmamış görünür.
    const pay = sira.length === 0 ? b.pay : enAz(b.pay, (await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, { ...b, malzemeId: d.malzemeId }))).get(emirId) ?? 0n);
    sonuc.push({ ...b, emirId, pay, gideni: 0n });
  }
  for (let g = sira.shift(); g !== undefined; g = sira.shift()) {
    let { miktar } = g;
    const { konumId } = g;
    for (const b of sonuc.filter((x) => x.konumId === konumId)) {
      const x = enAz(miktar, b.pay - b.gideni);
      b.gideni += x;
      miktar -= x;
    }
    // Orada bulunmayan, başka yere taşınmış ya da çıkmıştır.
    if (miktar <= 0n || bakilan.has(konumId)) continue;
    bakilan.add(konumId);
    for (const y of await istasyonaGelenler(db, d.malzemeId, konumId, emirler)) {
      const x = y.konumId === d.konumId ? 0n : enAz(miktar, y.giden);
      if (x > 0n) sira.push({ konumId: y.konumId, miktar: x });
      miktar -= x;
    }
  }
  return sonuc;
}

// Alınan döner. cevrilen: bu sayımın istasyonda başka statüden çevirdiği kadarı.
// 5563: sayım kendi adımının kararını bekliyorsa çevrilen parçayı o karar tutar; sayım azaltılınca tutma hiç olmamış sayılır.
type Cevirme = Parameters<typeof statuCevir>[2];
export async function sayimaCevir(db: Db, kisiId: number, d: Pick<DonenSayimi, 'bekletenKarar'>, c: Cevirme): Promise<void> {
  const hareketId = await statuCevir(db, kisiId, c);
  if (d.bekletenKarar !== null && c.hedefKalite === 'karar_bekliyor') await tutmaHareketiniYaz(db, { ...d.bekletenKarar, olay: 'tut', hareketId, kisiId });
}
export async function sayimdanGeriCevir(db: Db, kisiId: number, d: Pick<DonenSayimi, 'bekletenKarar' | 'uretimEmriId' | 'isEmriId'>, c: Cevirme): Promise<void> {
  const hareketId = await statuCevir(db, kisiId, c);
  if ((c.kaynakKalite ?? 'serbest') !== 'serbest') await tutmaHareketiniYaz(db, { ...(d.bekletenKarar ?? ilkParcaKaydi(d.uretimEmriId, d.isEmriId)), olay: 'vazgec', hareketId, kisiId });
}

export async function donenParcayiAl(db: Db, kisiId: number, d: DonenSayimi, giris: bigint, cevrilen: bigint): Promise<bigint> {
  const havuz = await donenHavuzu(db, d), duran = havuz?.sayilmamis ?? null;
  const miktar = duran === null ? giris : enAz(giris, art(duran - cevrilen));
  let kalan = miktar;
  const ustler = (await emirAilesi(db, d.emirler)).ustleri(d.uretimEmriId);
  const soy = duran === null ? d.emirler : [...d.emirler, ...ustler];
  const gelenler = await istasyonaGelenler(db, d.malzemeId, d.konumId, d.emirler);
  const buradakiler = havuz === null ? [] : await buradaSayanlar(db, d, havuz), otekilerin = buradakiler.reduce((t, u) => t + u.saglam, 0n);
  // 5564: buradan giden, sayılıp bitmiş parçadır; işin saydığından fazlası, aynı parçayı kullanan kolun (ya da üst işin) bitirdiğidir.
  const gideni = gelenler.reduce((t, g) => t + g.giden, 0n);
  let baskasininGideni = enAz(art(gideni - d.onceki), otekilerin);
  let istasyondaki = havuz === null ? 0n : art(gelenler.reduce((t, g) => t + g.gelen, 0n) - await istasyondaHarcanan(db, d, havuz, buradakiler) - cevrilen);
  if (istasyondaki > 0n) {
    const emrinki = new Map((await sorgular.emrinKonumdakiNeti(db, d.emirler, [], d.konumId, d.malzemeId, d.statuId)).map((n) => [`${String(n.partiId)}|${n.kaliteDurumu}`, binde(n.miktar)]));
    for (const b of (await sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, d.statuId, FASON_KALITELERI)).filter(lotlari(soy))) {
      const kendi = art(emrinki.get(`${String(b.partiId)}|${b.kaliteDurumu}`) ?? 0n);
      const al = enAz(kalan, istasyondaki, binde(b.miktar) - binde(b.ayrilan), kendi + baskasininGideni);
      if (al <= 0n) continue;
      baskasininGideni -= art(al - kendi);
      const hedefKalite = enKotuKalite(d.kalite, b.kaliteDurumu);
      if (hedefKalite !== b.kaliteDurumu) {
        await sayimaCevir(db, kisiId, d, { ...d, partiId: b.partiId!, kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKalite: b.kaliteDurumu, hedefKalite, miktar: al });
      }
      kalan -= al;
      istasyondaki -= al;
    }
  }
  const aciklama = `${d.aciklama}${sorgular.DONEN_ALINDI}`;
  const istasyonaAl = async (b: { konumId: number; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }, sinir: bigint): Promise<void> => {
    if (sinir <= 0n) return;
    const anahtar = { malzemeId: d.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: b.konumId }, { ...anahtar, konumId: d.konumId });
    const alinan = await kilitliOlan(db, { ...anahtar, konumId: b.konumId }, b.miktar, sinir);
    if (alinan <= 0n) return;
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(alinan), kisiId, partiId: b.partiId, partiSecimi: 'kisi', kaynakKonumId: b.konumId, hedefKonumId: d.konumId,
      kaynakStatuId: b.statuId, hedefStatuId: b.statuId, kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: b.konumId, fark: -alinan });
    await bakiyeDegistir(db, { ...anahtar, konumId: d.konumId, fark: alinan, ilkGiris: new Date().toISOString() });
    const hedefKalite = enKotuKalite(d.kalite, b.kaliteDurumu);
    if (b.statuId !== d.statuId || hedefKalite !== b.kaliteDurumu) {
      await sayimaCevir(db, kisiId, d, { ...d, aciklama, partiId: b.partiId, kaynakStatuId: b.statuId, hedefStatuId: d.statuId, kaynakKalite: b.kaliteDurumu, hedefKalite, miktar: alinan });
    }
    kalan -= alinan;
  };
  const kabuldenAl = async (adiyla: readonly number[]): Promise<void> => {
    for (const b of await kabuldekiDonenler(db, d, adiyla, soy)) await istasyonaAl(b, enAz(kalan, binde(b.miktar) - binde(b.ayrilan), b.pay));
  };
  if (duran === null) {
    await kabuldenAl(d.emirler);
    return miktar - kalan;
  }
  // Rafa kaldırılmış ya da başka istasyona alınmış dönüş. Bu istasyondan giden, sayılıp bitmiş parçadır; bir daha alınmaz. Sınır, ailenin burada
  // saydığıdır ve gidilen yerlerin hepsine bir kez yeter.
  let biten = d.onceki + otekilerin;
  const gidenler: DepoPayi[] = [];
  const depodanAl = async (b: DepoPayi, sinir: bigint): Promise<void> => {
    const once = kalan;
    await istasyonaAl(b, enAz(kalan, binde(b.miktar) - binde(b.ayrilan), sinir));
    b.miktar = bindenMetin(binde(b.miktar) - (once - kalan));
  };
  const bitmisi = (b: DepoPayi): bigint => { const x = enAz(b.gideni, biten); biten -= x; return x; };
  for (const adiyla of [d.emirler, ...ustler.map((u) => [u])]) {
    if (kalan === 0n) return miktar;
    await kabuldenAl(adiyla);
    const kendi = adiyla === d.emirler;
    for (const b of await depoPaylari(db, d, adiyla, kendi ? gelenler : await istasyonaGelenler(db, d.malzemeId, d.konumId, adiyla))) {
      if (kalan === 0n) return miktar;
      await depodanAl(b, b.pay - (kendi ? bitmisi(b) : b.gideni));
      if (!kendi && b.gideni > 0n) gidenler.push(b);
    }
  }
  // 5422: kalanı, işin bölünmeden önce üst işin adıyla bu istasyona teslim edilmiş parçasıdır; yerinde sayılır, sayımın hâli işin adıyla yazılır.
  // Kardeşlerin ondan harcadığı düşülür, kendi adlarıyla getirdikleri üst işin payına girmez.
  for (const statuId of ustler.length === 0 ? [] : new Set([d.statuId, null])) {
    for (const b of (await sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, statuId, FASON_KALITELERI)).filter(lotlari(soy))) {
      if (kalan === 0n) return miktar;
      const paylar = await paylaraBol(db, await sorgular.yerdekiEmirNetleri(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: b.partiId, statuId, kaliteDurumu: b.kaliteDurumu }));
      const al = enAz(kalan, binde(b.miktar) - binde(b.ayrilan), ustler.reduce((t, u) => t + (paylar.get(u) ?? 0n), 0n));
      if (al <= 0n) continue;
      const hedefKalite = enKotuKalite(d.kalite, b.kaliteDurumu);
      if (statuId !== d.statuId || hedefKalite !== b.kaliteDurumu) {
        await sayimaCevir(db, kisiId, d, { ...d, partiId: b.partiId!, kaynakStatuId: statuId, hedefStatuId: d.statuId, kaynakKalite: b.kaliteDurumu, hedefKalite, miktar: al });
      }
      kalan -= al;
    }
  }
  // Üst işin adıyla buradan giden, kolun azaltılan sayımından fazla olabilir: parça istasyondayken oradan alınmaz.
  for (const b of gidenler) await depodanAl(b, b.gideni - bitmisi(b));
  return miktar;
}

// 5420: istasyonda bir hâle çevrilip hâlâ bekleyen parçanın geldiği hâller; oncekiHaller verilen miktarı, yerinde çevrildiği hâllere böler (en son
// çevrilen önce). kalan: önceki hâli bilinmeyen.
type IstasyonHali = { partiId: number; statuId: number | null; kalite: KaliteDurumu };
type SayimYeri = Pick<DonenSayimi, 'malzemeId' | 'konumId' | 'emirler'>;
const istasyondaCevrilen = async (db: Db, d: SayimYeri, hal: IstasyonHali): Promise<(CevirmeKaynagi & { ileri: boolean })[]> =>
  (await sorgular.istasyondakiCevirmeler(db, { malzemeId: d.malzemeId, konumId: d.konumId, emirler: d.emirler, ...hal })).map((h) => ({ ...h, miktar: binde(h.miktar) }));
const istasyondaBekleyen = async (db: Db, d: SayimYeri, hal: IstasyonHali): Promise<CevirmeKaynagi[]> => bekleyenCevirmeler(await istasyondaCevrilen(db, d, hal), hal.statuId);
export async function oncekiHaller(
  db: Db, d: SayimYeri, hal: IstasyonHali, miktar: bigint, uyan: (statuId: number | null) => boolean,
): Promise<{ haller: Pick<CevirmeKaynagi, 'statuId' | 'kalite' | 'miktar'>[]; kalan: bigint }> {
  let kalan = miktar;
  const haller: Pick<CevirmeKaynagi, 'statuId' | 'kalite' | 'miktar'>[] = [];
  for (const x of (await istasyondaBekleyen(db, d, hal)).filter((y) => !y.alinan && uyan(y.statuId))) {
    const m = enAz(x.miktar, kalan);
    if (m > 0n) haller.push({ statuId: x.statuId, kalite: x.kalite, miktar: m });
    kalan -= m;
  }
  return { haller, kalan };
}

// 5401: önceki adımın kararını beklerken sayılan parça şartlı geldiyse o adımın onayıyla yine şartlıdır. miktar: karara bağlanan; karar en eskiyi çözer.
export async function sartliSayilan(db: Db, d: SayimYeri, { partiId, statuId }: Omit<IstasyonHali, 'kalite'>, miktar: bigint): Promise<bigint> {
  let kalan = miktar, sartli = 0n;
  for (const x of (await istasyondaBekleyen(db, d, { partiId, statuId, kalite: 'karar_bekliyor' })).reverse()) {
    const m = enAz(x.miktar, kalan);
    kalan -= m;
    if (x.statuId === statuId && x.kalite === 'sartli') sartli += m;
  }
  return sartli;
}
// 5401: kararını beklerken sayılıp sonra reddedilmiş dönen parça yerinde yine bekler olur; sayımdan önceki hâlini bekleyenin kaydı bilir. Çevrilen döner.
export async function reddiSayildigiHaleCevir(db: Db, kisiId: number, d: DonenSayimi, miktar: bigint): Promise<bigint> {
  let kalan = miktar;
  for (const b of await sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, d.statuId, ['red'])) {
    const hal = { partiId: b.partiId!, statuId: d.statuId, kalite: 'karar_bekliyor' as const }, cevrilen = await istasyondaCevrilen(db, d, hal);
    const bekleyen = (l: typeof cevrilen): bigint => bekleyenCevirmeler(l, d.statuId).reduce((t, x) => t + x.miktar, 0n);
    const istenen = enAz(kalan, binde(b.miktar) - binde(b.ayrilan));
    const donebilen = istenen <= 0n ? 0n : bekleyen([...cevrilen, { ileri: true, alinan: false, statuId: d.statuId, kalite: 'red', miktar: istenen }]) - bekleyen(cevrilen);
    if (donebilen <= 0n) continue;
    await statuCevir(db, kisiId, { ...d, partiId: hal.partiId, kaynakStatuId: d.statuId, hedefStatuId: d.statuId, kaynakKalite: 'red', hedefKalite: 'karar_bekliyor', miktar: donebilen });
    kalan -= donebilen;
  }
  return miktar - kalan;
}

// 3888 a: son adım sayımı geri alınınca (eksi fark) başka yerden alınan fason dönüşü önce alındığı yere geri taşınır: istasyonda adımın statüsü ve
// sayımın kalitesiyle duran parça alındığı statü ve kaliteye döner, sonra taşınır. Yalnız istasyonda kalan (teslim edilmemiş) taşınır. Yerinde
// sayılmış parça yerinde kalır (5231). Yeni girişe düşen kısım önce, sayımın eski geri alma yoluyla düşer; burada geri alınan döner.
export async function donenParcayiGeriTasi(db: Db, kisiId: number, d: DonenSayimi, azalan: bigint): Promise<{ geri: bigint; havuzda: boolean }> {
  const havuzda = await sayilmamis(db, d) !== null;
  const miktar = havuzda ? art(azalan - binde(await sorgular.sayimGirisleri(db, d.malzemeId, d.emirler))) : azalan;
  let kalan = miktar;
  const yerinde = await yerindeSayilan(db, d);
  const aciklama = `${d.aciklama}${sorgular.DONEN_GERI}`;
  // Bekleyen parçadan yalnız işin kendi saydığı ve istasyonda duran geri döner. Kendi parçası gönderilmişken azaltma kardeşin saydığından düşseydi
  // gönderilen parça sayımı ve kararı olmadan beklerdi.
  const bekleyen = d.kalite === 'karar_bekliyor';
  const duranlar = async (kaliteler: readonly KaliteDurumu[]): Promise<{ partiId: number | null; partiEmriId: number | null; kaliteDurumu: KaliteDurumu; duran: bigint; ayrilan: bigint }[]> => {
    const kendi = bekleyen ? await sorgular.emrinKonumdakiNeti(db, d.emirler, [], d.konumId, d.malzemeId, d.statuId) : null;
    return (await sorgular.konumdakiParcaBakiyeleri(db, d.konumId, d.malzemeId, d.statuId, kaliteler)).map((b) => {
      const bos = binde(b.miktar) - binde(b.ayrilan);
      const net = kendi?.find((n) => n.partiId === b.partiId && n.kaliteDurumu === b.kaliteDurumu)?.miktar ?? '0';
      return { partiId: b.partiId, partiEmriId: b.partiEmriId, kaliteDurumu: b.kaliteDurumu, duran: kendi === null ? bos : enAz(bos, binde(net)), ayrilan: binde(b.ayrilan) };
    });
  };
  for (const a of await sorgular.alinmisDonenler(db, d.malzemeId, d.emirler)) {
    if (kalan === 0n) break;
    const istasyonKalitesi = enKotuKalite(d.kalite, a.kaliteDurumu);
    const yerde = (await duranlar([istasyonKalitesi])).filter((b) => b.partiId === a.partiId).reduce((t, b) => t + b.duran, 0n);
    // 5420: karar bekleyen ile beklemeyen sayım ayrı ayrı alır; azaltma yalnız kendi kalitesindekinin aldığını geri taşır.
    const cevrildi = d.statuId !== a.statuId || istasyonKalitesi !== a.kaliteDurumu;
    const cevrilen = (await istasyondaBekleyen(db, d, { partiId: a.partiId, statuId: d.statuId, kalite: cevrildi ? istasyonKalitesi : 'karar_bekliyor' }))
      .filter((x) => x.alinan && x.statuId === a.statuId && x.kalite === a.kaliteDurumu).reduce((t, x) => t + x.miktar, 0n);
    const tasinacak = enAz(cevrildi ? cevrilen : art(binde(a.miktar) - cevrilen), kalan, yerde);
    if (tasinacak <= 0n) continue;
    if (cevrildi) {
      await sayimdanGeriCevir(db, kisiId, d, { ...d, aciklama, partiId: a.partiId, kaynakStatuId: d.statuId, hedefStatuId: a.statuId, kaynakKalite: istasyonKalitesi, hedefKalite: a.kaliteDurumu, miktar: tasinacak });
    }
    const anahtar = { malzemeId: d.malzemeId, partiId: a.partiId, statuId: a.statuId, kaliteDurumu: a.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: d.konumId }, { ...anahtar, konumId: a.konumId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(tasinacak), kisiId, partiId: a.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId, hedefKonumId: a.konumId,
      kaynakStatuId: a.statuId, hedefStatuId: a.statuId, kaynakKaliteDurumu: a.kaliteDurumu, hedefKaliteDurumu: a.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: d.konumId, fark: -tasinacak });
    await bakiyeDegistir(db, { ...anahtar, konumId: a.konumId, fark: tasinacak, ilkGiris: new Date().toISOString() });
    kalan -= tasinacak;
  }
  const tasinan = { geri: miktar - kalan, havuzda };
  if (!havuzda) return tasinan;
  // Statüsü istasyonda çevrilen eski yoldan döner; yerinde sayılan yalnız ondan sonra kalandır.
  const cevrilen = (await sorgular.netStatuDonusumleri(db, d.konumId, d.malzemeId, d.emirler, d.statuId)).reduce((t, x) => t + binde(x.miktar), 0n);
  const yerindeki = art(kalan - cevrilen);
  if (yerindeki === 0n || yerindeki > yerinde) return tasinan;
  const { ustleri } = await emirAilesi(db, d.emirler);
  // Karar beklemeyen sayım kaliteyi değil, yalnız son adımın kendi statüsü varsa statüyü çevirmiştir: şartlı dönen parça da sayılmıştır (5435).
  const yalnizStatu = d.kalite === 'serbest';
  const satirlar = (await duranlar(yalnizStatu ? FASON_KALITELERI : [d.kalite])).filter(lotlari([...d.emirler, ...ustleri(d.uretimEmriId)]));
  // 5420: parça sayımdan önceki hâline döner; şartlı dönen serbest kalmaz. İşin yeni girişi olan bekleyenin önceki hâli yoktur, burada dönmez.
  const donecek: (IstasyonHali & { onceki: Pick<CevirmeKaynagi, 'statuId' | 'kalite'>; miktar: bigint })[] = [];
  if (!yalnizStatu || d.statuId !== null) for (const b of satirlar) {
    const hal = { partiId: b.partiId!, statuId: d.statuId, kalite: b.kaliteDurumu };
    for (const k of (await oncekiHaller(db, d, hal, b.duran, (statuId) => !yalnizStatu || statuId !== d.statuId)).haller) donecek.push({ ...hal, onceki: k, miktar: k.miktar });
  }
  const duran = (bekleyen ? donecek.map((x) => x.miktar) : satirlar.map((b) => b.duran)).reduce((t, x) => t + x, 0n);
  // İstasyondan çıkmış bitmiş parça geri alınamaz; istasyona henüz gelmemiş (yoldaki) parçanın sayımı geri alınır.
  const giden = (await istasyonaGelenler(db, d.malzemeId, d.konumId, d.emirler)).reduce((t, x) => t + x.giden, 0n);
  // 5423: istasyondan yola çıkmış, kararını bekleyen parça da çıkmıştır; sayımı silinirse kararı verilemezdi.
  const yolaCikan = yalnizStatu ? 0n : satirlar.reduce((t, b) => t + b.ayrilan, 0n);
  if (duran < yerindeki && giden + yolaCikan > 0n) return tasinan;
  let cevrilecek = yerindeki;
  for (const x of donecek) {
    const m = enAz(cevrilecek, x.miktar);
    if (m <= 0n) continue;
    await sayimdanGeriCevir(db, kisiId, d, { ...d, aciklama, partiId: x.partiId, kaynakStatuId: x.statuId, hedefStatuId: x.onceki.statuId, kaynakKalite: x.kalite, hedefKalite: x.onceki.kalite, miktar: m });
    cevrilecek -= m;
  }
  return { geri: miktar - kalan + yerindeki, havuzda };
}
