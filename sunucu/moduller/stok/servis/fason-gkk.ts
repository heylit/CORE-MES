import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { bildirimKapat } from '../../bildirim/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirAdimlari, fasonDonusuBeklenir, fasonGkkKarariniIsle, fasonKarariAcikMi, fasonSaglaminiYaz, fasonYoluOku, isEmriOzeti, karantinaGkkAdimiMi } from '../../uretim-emirleri/disari.ts';
import { FASON_GKK_GOREVI, FASON_OLCEK, binde, bindenMetin, fasonAdedi, fasonKusurati, gkkKararMiktari, fasonGkkBekleyeni, fasonGkkKarariEngeli, fasonGkkKaynagi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { cozumKapsaminda } from './adim-okumasi.ts';
import { fasonDonenKartlari, fasonDonusMiktari, fasonYariMiktari } from './dis-akis.ts';
import { aktifKonum, bakiyeDegistir, hareket, kabulKonumu, siraliKilitle } from './ortak.ts';
import { fasonDonusuKaydi, tutmaHareketiniYaz } from './tutan.ts';

// 3809: fason dönüşünün GKK'sı Kalite Merkezi'ndedir. Satır fason adımı (emir ve OP) başınadır: aynı adımın birden çok dönüşü tek satırda
// birikir. Miktar dönen kartın stok birimindedir; karar adetle verilir ve adet başına miktarla (yarı parçanın birimi, dönüş planı) stoğa çevrilir.
export interface FasonGkkSatiri {
  fasonIsEmriId: number; uretimEmriId: number; opNo: number; malzemeId: number; malzemeKod: string | null; malzemeAd: string | null; birim: string | null;
  gelen: string; kararlanan: string; bekleyen: string; gelenAdet: number | null; bekleyenAdet: number | null; redDonenAdet: number | null; sonZaman: string; malKabulNo: string | null; irsaliyeNo: string | null;
}
export type FasonGkkSonucu = 'serbest' | 'sartli' | 'red';

const kararAciklamasi = (emirNo: string, opNo: number, not: string | null): string =>
  `${sorgular.FASON_GKK_ACIKLAMASI} · emir ${emirNo} · OP ${String(opNo)}${not === null ? '' : ` · ${not}`}`;

// Emir ve OP verilirse yalnız o adımın satırı; bekleyeni olmayan satır yalnız `hepsi` ile döner.
export async function fasonGkkSatirlari(db: Db, a: { uretimEmriId?: number; opNo?: number; hepsi?: boolean } = {}): Promise<FasonGkkSatiri[]> {
  const anahtarlar = await sorgular.fasonGkkAnahtarlari(db, a.uretimEmriId ?? null, a.opNo ?? null);
  const gruplar = new Map<string, Omit<FasonGkkSatiri, 'fasonIsEmriId' | 'gelen' | 'kararlanan' | 'bekleyen' | 'gelenAdet' | 'bekleyenAdet' | 'redDonenAdet'> & { b: bigint; g: bigint; k: bigint }>();
  for (const x of anahtarlar) {
    const k = `${x.uretimEmriId}:${x.opNo}:${x.malzemeId}`;
    const bekleyen = fasonGkkBekleyeni(x.giren, x.kararlanan, x.bakiye);
    const o = gruplar.get(k);
    if (o === undefined) {
      gruplar.set(k, {
        uretimEmriId: x.uretimEmriId, opNo: x.opNo, malzemeId: x.malzemeId, malzemeKod: null, malzemeAd: null, birim: null,
        sonZaman: x.sonZaman, malKabulNo: x.malKabulNo, irsaliyeNo: x.irsaliyeNo, b: bekleyen, g: binde(x.giren), k: binde(x.kararlanan),
      });
      continue;
    }
    o.b += bekleyen; o.g += binde(x.giren); o.k += binde(x.kararlanan);
    if (x.sonZaman > o.sonZaman) { o.sonZaman = x.sonZaman; if (x.malKabulNo !== null) { o.malKabulNo = x.malKabulNo; o.irsaliyeNo = x.irsaliyeNo; } }
  }
  const secilen = [...gruplar.values()].filter((g) => a.hepsi === true || g.b > 0n);
  const adimlar = await emirAdimlari(db, [...new Set(secilen.map((g) => g.uretimEmriId))]);
  const kartlar = await malzemeOzetleri(db, [...new Set(secilen.map((g) => g.malzemeId))]);
  const sonuc: FasonGkkSatiri[] = [];
  for (const { b, g, k, ...s } of secilen) {
    const fason = adimlar.find((x) => x.uretimEmriId === s.uretimEmriId && x.opNo === s.opNo && x.fason);
    if (fason === undefined) continue;
    const adetBasina = await fasonDonusMiktari(db, fason.isEmriId, FASON_OLCEK);
    // 5027: red kararından kalan yuvarlama küsuratı sonraki dönüşe eklenir, tek başına karar beklemez.
    if (a.hepsi !== true && fasonKusurati(b, adetBasina)) continue;
    const m = kartlar.get(s.malzemeId);
    sonuc.push({
      ...s, fasonIsEmriId: fason.isEmriId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null,
      gelen: bindenMetin(g), kararlanan: bindenMetin(k), bekleyen: bindenMetin(b), gelenAdet: fasonAdedi(g, adetBasina), bekleyenAdet: fasonAdedi(b, adetBasina),
      redDonenAdet: await redDonenAdedi(db, s.uretimEmriId, s.opNo, fason.isEmriId),
    });
  }
  return sonuc;
}

const redDonenAdedi = async (db: Db, uretimEmriId: number, opNo: number, isEmriId: number): Promise<number | null> =>
  fasonAdedi(binde(await sorgular.fasonRedDonen(db, uretimEmriId, opNo)), await fasonYariMiktari(db, isEmriId));

// Fason adımının GKK durumu (adetle): karar bekleyen ve sağlamı (serbest + şartlı kararlanan, uygunsuzluğu kullan diye kapanan). Adet başına
// miktar bulunamazsa bekleyen null.
// 5170: durum ve özet dönüş planını birkaç kez kurar; rota ve emir çağrı süresince bir kez okunur. İkisi de yazmaz.
interface FasonGkkDurumu { bekleyenAdet: number | null; kabulAdet: number; redAdet: number }
export const fasonGkkDurumu = (db: Db, isEmriId: number): Promise<FasonGkkDurumu> => cozumKapsaminda(db, () => gkkDurumu(db, isEmriId));
// Dönenin hepsine karar verildi mi. Tablo her satırda sorar: bir parçadan çok bekleyen varsa dönüş planı okunmaz, azı küsurat olabilir.
export async function fasonKarariBittiMi(db: Db, a: { isEmriId: number; uretimEmriId: number; opNo: number; donen: number }): Promise<boolean> {
  const anahtarlar = await sorgular.fasonGkkAnahtarlari(db, a.uretimEmriId, a.opNo);
  const bekleyen = anahtarlar.reduce((t, x) => t + fasonGkkBekleyeni(x.giren, x.kararlanan, x.bakiye), 0n);
  if (bekleyen === 0n) return true;
  if (bekleyen * BigInt(a.donen) >= anahtarlar.reduce((t, x) => t + binde(x.giren), 0n)) return false;
  return (await fasonGkkDurumu(db, a.isEmriId)).bekleyenAdet === 0;
}
async function gkkDurumu(db: Db, isEmriId: number): Promise<FasonGkkDurumu> {
  const is = await isEmriOzeti(db, isEmriId);
  if (is === null || !is.fason) return { bekleyenAdet: null, kabulAdet: 0, redAdet: 0 };
  const anahtarlar = await sorgular.fasonGkkAnahtarlari(db, is.uretimEmriId, is.opNo);
  const bekleyen = anahtarlar.reduce((t, x) => t + fasonGkkBekleyeni(x.giren, x.kararlanan, x.bakiye), 0n);
  const kabul = await saglamToplami(db, is.uretimEmriId, is.opNo, anahtarlar);
  const kararlanan = anahtarlar.reduce((t, x) => t + binde(x.kararlanan), 0n);
  const adetBasina = await fasonDonusMiktari(db, isEmriId, FASON_OLCEK);
  return { bekleyenAdet: bekleyen === 0n ? 0 : fasonAdedi(bekleyen, adetBasina), kabulAdet: fasonAdedi(kabul, adetBasina) ?? 0,
    redAdet: kararlanan > kabul ? fasonAdedi(kararlanan - kabul, adetBasina) ?? 0 : 0 };
}

// Adımın stoktaki sağlamı: GKK'nın kabulü ve dönüşten sonra uygunsuzluk kapanışıyla serbest kalan (4825).
const saglamToplami = async (db: Db, uretimEmriId: number, opNo: number, anahtarlar: readonly { kabullenen: string }[]): Promise<bigint> =>
  anahtarlar.reduce((t, x) => t + binde(x.kabullenen), binde(await sorgular.fasonNcrSerbesti(db, uretimEmriId, opNo)));

// 4825: red dönüş ya da uygunsuzluk kararı adımın hesabını değiştirdi: karar bekleyen kalmadıysa adım son GKK kararındaki gibi kapanır, adımın
// sağlamı yeniden yazılır. GKK'sız dönüşte sağlam, dönenden red bölüm düşülerek yazılır. Kapanmış adım değişmez. Döner: son karara karşın
// adımın açık kalma nedeni.
export async function fasonDonusunuIsle(db: Db, kisiId: number, isEmriId: number): Promise<string | null> {
  const is = await isEmriOzeti(db, isEmriId);
  if (is === null || !is.fason || !(await fasonKarariAcikMi(db, isEmriId))) return null;
  if ((await fasonYoluOku(db, is.uretimEmriId, isEmriId)).malKabul === 'adet-hasar') {
    const red = await redDonenAdedi(db, is.uretimEmriId, is.opNo, isEmriId) ?? 0;
    if (red === 0) return null;
    const serbest = fasonAdedi(binde(await sorgular.fasonNcrSerbesti(db, is.uretimEmriId, is.opNo)), await fasonDonusMiktari(db, isEmriId, FASON_OLCEK)) ?? 0;
    await fasonSaglaminiYaz(db, isEmriId, red - serbest);
    return null;
  }
  const d = await fasonGkkDurumu(db, isEmriId);
  if (d.bekleyenAdet === null) return null;
  // Arkasında ayrı GKK adımı olan fasonda karar bekleyen kalmasa da GKK adımını fasonun tamamlanması kapatır.
  if (is.durum !== 'tamam' && !(await karantinaGkkAdimiMi(db, isEmriId))) return null;
  const { acikKaldi } = await fasonGkkKarariniIsle(db, kisiId, isEmriId, { saglamToplam: d.kabulAdet, bekleyen: d.bekleyenAdet });
  if (d.bekleyenAdet === 0) await bildirimKapat(db, { tur: FASON_GKK_GOREVI, kaynakKimlik: fasonGkkKaynagi(is.uretimEmriId, is.opNo), karar: { sonuc: 'kapandi', kisiId } });
  return acikKaldi;
}
export const fasonAcikKaldi = (neden: string): string => `Fason adımı açık kaldı: ${neden}`;
// Gidiş kalite kararından sonra düzeltilip dışarıda parça kalmadıysa adım, sıra tersken karar anında olduğu gibi kendiliğinden biter.
// Bitişin reddi düzeltmeyi düşürmez: adım açık kalır, nedeni uyarıdır.
export async function fasonGidisiDuzeltilinceBitir(db: Db, olay: { isEmriId: number; kisiId: number; kararVar: boolean; uyarilar: string[] }): Promise<void> {
  if (!olay.kararVar || !(await karantinaGkkAdimiMi(db, olay.isEmriId))) return;
  const r = await kayitNoktasi(db, () => fasonDonusunuIsle(db, olay.kisiId, olay.isEmriId));
  const neden = r.tamam ? r.deger : r.hata.message;
  if (neden !== null) olay.uyarilar.push(fasonAcikKaldi(neden));
}
// 4825: partilerin karantinaya döndüğü, hesabı açık fason adımları.
export async function partilerinFasonAdimlari(db: Db, partiIdler: readonly number[]): Promise<number[]> {
  const donusler = partiIdler.length === 0 ? [] : await sorgular.partilerinFasonDonusleri(db, partiIdler);
  const adimlar = await emirAdimlari(db, [...new Set(donusler.map((d) => d.uretimEmriId))]);
  const idler = donusler.flatMap((d) => adimlar.filter((a) => a.uretimEmriId === d.uretimEmriId && a.opNo === d.opNo && a.fason).map((a) => a.isEmriId));
  const acik: number[] = [];
  for (const id of [...new Set(idler)].sort((x, y) => x - y)) if (await fasonKarariAcikMi(db, id)) acik.push(id);
  return acik;
}
// Karantinadaki satırın hesabı açık fason dönüşlerine düşen bölümü. Dönen kart olmayan (ürüne çevrilmemiş red girdi) sayılmaz: serbest kalsa da
// adımın çıktısı değildir.
export async function karantinadakiFasonPaylari(
  db: Db, a: { malzemeId: number; konumId: number; partiId: number; statuId: number | null },
): Promise<{ uretimEmriId: number; opNo: number; isEmriId: number; miktar: bigint; gkkRed: bigint; redDuran: bigint }[]> {
  const donusler = await sorgular.karantinadakiFasonDonusleri(db, a);
  const adimlar = await emirAdimlari(db, [...new Set(donusler.map((d) => d.uretimEmriId))]);
  const l: { uretimEmriId: number; opNo: number; isEmriId: number; miktar: bigint; gkkRed: bigint; redDuran: bigint }[] = [];
  for (const d of donusler) {
    const adim = adimlar.find((x) => x.uretimEmriId === d.uretimEmriId && x.opNo === d.opNo && x.fason);
    if (adim === undefined || !(await fasonKarariAcikMi(db, adim.isEmriId))) continue;
    if ((await fasonDonenKartlari(db, [adim.isEmriId])).get(adim.isEmriId) !== a.malzemeId) continue;
    l.push({ uretimEmriId: d.uretimEmriId, opNo: d.opNo, isEmriId: adim.isEmriId, miktar: binde(d.miktar), gkkRed: binde(d.gkkRed), redDuran: binde(d.redDuran) });
  }
  return l;
}

// 4477: fason adımının GKK özeti (adetle): karar bekleyen, sonuç başına kararlanan ve son karar. Adet başına miktar bulunamazsa adetler null.
// 4825: red dönen ve uygunsuzluk kapanışıyla serbest kalan GKK kararı değildir, ayrı okunur.
interface FasonGkkOzeti {
  bekleyenAdet: number | null; serbest: number | null; sartli: number | null; red: number | null; redDonen: number | null; ncrSerbest: number | null; son: { kisiId: number; zaman: string } | null;
}
export const fasonGkkOzeti = (db: Db, isEmriId: number): Promise<FasonGkkOzeti> => cozumKapsaminda(db, () => gkkOzeti(db, isEmriId));
async function gkkOzeti(db: Db, isEmriId: number): Promise<FasonGkkOzeti> {
  const is = await isEmriOzeti(db, isEmriId);
  if (is === null || !is.fason) return { bekleyenAdet: null, serbest: null, sartli: null, red: null, redDonen: null, ncrSerbest: null, son: null };
  const { bekleyenAdet } = await gkkDurumu(db, isEmriId);
  const kararlar = await sorgular.fasonGkkAdimKararlari(db, is.uretimEmriId, is.opNo);
  const adetBasina = await fasonDonusMiktari(db, isEmriId, FASON_OLCEK);
  const toplam = (h: FasonGkkSonucu): number | null => fasonAdedi(kararlar.filter((k) => k.hedef === h).reduce((t, k) => t + binde(k.miktar), 0n), adetBasina);
  const son = kararlar.at(-1);
  const redDonen = await redDonenAdedi(db, is.uretimEmriId, is.opNo, isEmriId);
  const ncrSerbest = fasonAdedi(binde(await sorgular.fasonNcrSerbesti(db, is.uretimEmriId, is.opNo)), adetBasina);
  return { bekleyenAdet, serbest: toplam('serbest'), sartli: toplam('sartli'), red: toplam('red'), redDonen, ncrSerbest, son: son === undefined ? null : { kisiId: son.kisiId, zaman: son.zaman } };
}

// Emrin karantinadaki bekleyeni yalnız red kararından kalan yuvarlama küsuratı mı: karar listesinde görünmez, emrin kapanışını da durdurmaz.
export async function yalnizGkkKusurati(db: Db, uretimEmriId: number, malzemeId: number, bekleyen: bigint): Promise<boolean> {
  const idler = (await emirAdimlari(db, [uretimEmriId])).filter((a) => a.fason).map((a) => a.isEmriId);
  const donen = await fasonDonenKartlari(db, idler);
  for (const id of idler) if (donen.get(id) === malzemeId && fasonKusurati(bekleyen, await fasonDonusMiktari(db, id, FASON_OLCEK))) return true;
  return false;
}

// Kararın yazılmış hareketleri (Yapılan sekmesi): en yeni önce.
export const fasonGkkKararHareketleri = (db: Db, a: { baslangic: string; bitis: string; sinir: number }) => sorgular.fasonGkkKararlari(db, a);

// Karar: serbest ve şartlı karantinadan mal kabul alanına, red karantinada red kalır (sonrası NCR ve iade akışında). Bakiyeler en eski
// girişten başlayarak tüketilir. Hareketler fason adımının iş emrini taşır. Adımın bekleyeni sıfırlanınca görev kapanır.
// Yetkiyi çağıran (Kalite Merkezi) korur. Dönen: kararın ardından adımın kalan bekleyeni.
export async function fasonGkkKarari(db: Db, kisiId: number, g: { isEmriId: number; adet: number; sonuc: FasonGkkSonucu; not: string | null }):
  Promise<{ uretimEmriId: number; opNo: number; bekleyenAdet: number; kabulAdet: number; hareketIdler: number[] }> {
  const is = await isEmriOzeti(db, g.isEmriId);
  if (is === null || !is.fason) throw dogrulama('Fason işi bulunamadı.', 'isEmriId');
  const hedefKonumId = g.sonuc === 'red' ? null : await kabulKonumu(db);
  if (hedefKonumId !== null) await aktifKonum(db, hedefKonumId, 'hedefKonumId');
  const ilk = await sorgular.fasonGkkAnahtarlari(db, is.uretimEmriId, is.opNo);
  await siraliKilitle(db, ...ilk.flatMap((x) => {
    const a = { malzemeId: x.malzemeId, partiId: x.partiId, statuId: x.statuId };
    return [{ ...a, konumId: x.konumId, kaliteDurumu: 'karar_bekliyor' as const }, { ...a, konumId: hedefKonumId ?? x.konumId, kaliteDurumu: g.sonuc }];
  }));
  // Kilitten sonra yeniden okunur: eşzamanlı ikinci karar ilkinin yazdığını görür.
  const anahtarlar = await sorgular.fasonGkkAnahtarlari(db, is.uretimEmriId, is.opNo);
  const bekleyenler = [];
  for (const x of anahtarlar) {
    const yolda = binde(await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, x.partiId, x.statuId, 'karar_bekliyor'));
    const b = fasonGkkBekleyeni(x.giren, x.kararlanan, bindenMetin(binde(x.bakiye) - yolda));
    if (b > 0n) bekleyenler.push({ x, b });
  }
  const toplam = bekleyenler.reduce((t, y) => t + y.b, 0n);
  const adetBasina = await fasonDonusMiktari(db, g.isEmriId, FASON_OLCEK);
  const bekleyenAdet = fasonAdedi(toplam, adetBasina);
  if (bekleyenAdet === null) throw cakisma('Fason dönüşünün adet başına miktarı bulunamadı (rota ya da emir değişmiş olabilir).');
  const engel = fasonGkkKarariEngeli(bekleyenAdet, g.adet);
  if (engel !== null) throw bekleyenAdet <= 0 ? cakisma(engel) : dogrulama(engel, 'adet');
  const istenen = gkkKararMiktari({
    red: g.sonuc === 'red', adet: g.adet, bekleyenAdet, bekleyen: toplam, kabul: await saglamToplami(db, is.uretimEmriId, is.opNo, anahtarlar), olcekli: adetBasina!,
    oncekiRed: (await sorgular.fasonGkkAdimKararlari(db, is.uretimEmriId, is.opNo)).filter((k) => k.hedef === 'red').reduce((t, k) => t + binde(k.miktar), 0n),
    // Firmaya henüz gitmemiş parça da dönebilir; küsurat ona kalır. Adımı kapatacak son karar küsuratı alır.
    gelecekVar: await fasonDonusuBeklenir(db, g.isEmriId),
  });
  if (istenen <= 0n || istenen > toplam) throw cakisma('Karar adedinin stok miktarı bekleyeni aşıyor.');
  const aciklama = kararAciklamasi(is.emirNo, is.opNo, g.not);
  let kalan = istenen;
  const hareketIdler: number[] = [];
  for (const { x, b } of bekleyenler) {
    if (kalan <= 0n) break;
    const miktar = kalan < b ? kalan : b;
    kalan -= miktar;
    const hedefKonum = hedefKonumId ?? x.konumId;
    const anahtar = { malzemeId: x.malzemeId, partiId: x.partiId, statuId: x.statuId };
    const onceki = await sorgular.bakiyeKilitle(db, x.malzemeId, x.konumId, x.partiId, x.statuId, 'karar_bekliyor');
    const hareketId = await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: x.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: x.partiId, partiSecimi: x.partiId === null ? null : 'kisi',
      kaynakKonumId: x.konumId, hedefKonumId: hedefKonum, kaynakStatuId: x.statuId, hedefStatuId: x.statuId,
      kaynakKaliteDurumu: 'karar_bekliyor', hedefKaliteDurumu: g.sonuc, uretimEmriId: is.uretimEmriId, isEmriId: g.isEmriId, aciklama,
    }));
    await tutmaHareketiniYaz(db, { ...fasonDonusuKaydi(is.uretimEmriId, is.opNo), olay: g.sonuc === 'serbest' ? 'birak' : 'tut', hareketId, kisiId });
    hareketIdler.push(hareketId);
    await bakiyeDegistir(db, { ...anahtar, konumId: x.konumId, kaliteDurumu: 'karar_bekliyor', fark: -miktar });
    await bakiyeDegistir(db, { ...anahtar, konumId: hedefKonum, kaliteDurumu: g.sonuc, fark: miktar, ilkGiris: onceki?.ilkGiris ?? null });
  }
  const kalanAdet = bekleyenAdet - g.adet;
  if (kalanAdet <= 0) await bildirimKapat(db, { tur: FASON_GKK_GOREVI, kaynakKimlik: fasonGkkKaynagi(is.uretimEmriId, is.opNo), karar: { sonuc: 'kapandi', kisiId } });
  // Adımın sağlamı: bu adımın bütün dönüşlerinde serbest ve şartlı kararlanan (stok defterinden, kararın kendisi dahil).
  const kabul = await saglamToplami(db, is.uretimEmriId, is.opNo, await sorgular.fasonGkkAnahtarlari(db, is.uretimEmriId, is.opNo));
  return { uretimEmriId: is.uretimEmriId, opNo: is.opNo, bekleyenAdet: kalanAdet, kabulAdet: fasonAdedi(kabul, adetBasina) ?? 0, hareketIdler };
}
