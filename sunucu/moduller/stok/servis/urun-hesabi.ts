// 5494, 5493: sırası bozuk sayılan ya da ham maddesi elle verilen izlenen işte, sayımın düştüğü satır parçanın kendisi değildir (satır hiç olmayabilir).
// Ürünün kırmızısını ve bekleyenini orada stok değil, işin sayım geçmişi söyler.
import type { Db } from '#cekirdek/db.ts';
import { KALITE_DURUMLARI } from '#paylasilan/sozlesme/stok.ts';
import { type AdimGecisi, adimGecisi, emirlerinIsEmriIdleri, kararAnlari, stogaYansiyanlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { type GirdiKusuru, reddiBulunamayanIletisi, serbesttenRedIletileri } from '../gecen-karar-kurallar.ts';
import { binde, kaynaklardanAl } from '../kurallar.ts';
import { ILK_PARCA_RETI, KALITE_KARARI, KUSURLU_GECIS, OLCUM_KARARI } from '../red-paylari-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleCevrilen, elleninYeri, girisinKusuru, urunHedefi, type UrunHedefi, yetisilecekRed } from '../urun-hesabi-kurallar.ts';
import type { AdimBilgisi } from './adim-plani.ts';
import { kaliteDegistir } from './hareket.ts';
import { urunHalleri } from './izlenmeyen-urun.ts';
import { emirAilesi } from './kol-emri.ts';
import { ilkParcaKaydi, olcumKaydi, type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';

type Sayim = Parameters<typeof urunHalleri>[1];
interface IsinUrunu { uretimEmriId: number; urunNo: number; sonAdim: number }
export interface UrunHesabi { isin: IsinUrunu; gecis: AdimGecisi; kusur: GirdiKusuru | null; yansiyan: bigint | null }

const topla = <T>(l: readonly T[], f: (x: T) => string): bigint => l.reduce((t, x) => t + binde(f(x)), 0n);
// İşin kendi sayımının ve kararlarının yazdığı hareketler.
export const ISIN_BASLIKLARI = [sorgular.URETIM_SAYIMI, KALITE_KARARI, OLCUM_KARARI];
// İki noktasıyla: "Kalite kararı için uygunsuzluktan alındı" karar değil, elle açılan uygunsuzluğun dönüşüdür.
const KARAR = `${KALITE_KARARI}:`;
const adedi = (miktar: bigint): number => Number(miktar) / 1000;

// Bölünmüş işin, dallı rotanın ve sayım geçmişinin bilmediği kusuru olan işin ürününü stok satırı söylemeyi sürdürür.
async function duzIsinUrunu(db: Db, uretimEmriId: number, gecis: AdimGecisi): Promise<IsinUrunu | null> {
  if (!gecis.duzRota()) return null;
  if (!gecis.siraDisi() && !(await sorgular.emirlerinElleAkisi(db, [uretimEmriId])).some((x) => x.elle)) return null;
  // Hatalı çıkanın kolu işi bölmez: sayım satırı parçayı işten çıkarmıştır.
  const aile = await emirAilesi(db, [uretimEmriId]), hatalidanMi = (e: number | null): boolean => e !== null && (e === uretimEmriId || hatalidanMi(aile.hatalisi(e)));
  if (!aile.uyeler.every(hatalidanMi)) return null;
  const urunNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null, sonAdim = (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId)?.at(-1);
  if (urunNo === null || sonAdim === undefined) return null;
  return { uretimEmriId, urunNo, sonAdim };
}
async function kapsamdakiUrun(db: Db, uretimEmriId: number, gecis: AdimGecisi): Promise<IsinUrunu | null> {
  const isin = await duzIsinUrunu(db, uretimEmriId, gecis);
  return isin === null || (await sorgular.baskaKusurVar(db, { uretimEmriId, urunNo: isin.urunNo, basliklar: ISIN_BASLIKLARI })) ? null : isin;
}

// İşin kendi ürün lotlarında duran, nereye taşınmış olursa olsun. Yola çıkan, gönderenin satırındadır: hepsi'nin içinde, serbestin dışındadır.
type UrunSatiri = Awaited<ReturnType<typeof sorgular.kaliteBakiyeleri>>[number];
interface Duran { serbestler: UrunSatiri[]; serbest: bigint; bekleyen: bigint; red: bigint; hepsi: bigint }
async function urununDurani(db: Db, { uretimEmriId, urunNo }: IsinUrunu): Promise<Duran> {
  const satirlar = (await sorgular.kaliteBakiyeleri(db, urunNo, null, KALITE_DURUMLARI, uretimEmriId)).filter((s) => s.partiEmriId === uretimEmriId);
  const serbestler = (['serbest', 'sartli'] as const).flatMap((q) => satirlar.filter((s) => s.kaliteDurumu === q && binde(s.serbest) > 0n));
  return { serbestler, serbest: topla(serbestler, (s) => s.serbest), bekleyen: topla(satirlar.filter((s) => s.kaliteDurumu === 'karar_bekliyor'), (s) => s.miktar),
    red: topla(satirlar.filter((s) => s.kaliteDurumu === 'red'), (s) => s.miktar), hepsi: topla(satirlar, (s) => s.miktar) };
}
// red: ürüne yazılmış sayılan. bekleyen: üründe kararını bekler sayılan. Kalitenin elle sonuca bağladığı ikisinden birinin içindedir; karardan sonra hiçbirinin
// yerine geçmeyen kırmızısı fazla'dır. yersiz: aynısı, reddedilmişken kabul ettiği düşülerek; eksi olabilir.
async function elleSayilan(db: Db, { uretimEmriId, urunNo }: Pick<IsinUrunu, 'uretimEmriId' | 'urunNo'>): Promise<GirdiKusuru & { fazla: bigint; yersiz: bigint }> {
  const cevrilenler = await sorgular.urundeElleCevrilenler(db, { uretimEmriId, urunNo, basliklar: [sorgular.URETIM_SAYIMI, KARAR, OLCUM_KARARI, KUSURLU_GECIS], onay: `${KARAR} onay` });
  const cevrilen = cevrilenler.map((c) => ({ zaman: BigInt(c.zaman), cikan: binde(c.cikan), kirmizi: binde(c.kirmizi), onay: c.onay }));
  const sayilan = elleCevrilen(cevrilen,
    cevrilenler.every((c) => c.onay) ? [] : (await kararAnlari(db, uretimEmriId)).map((k) => ({ ...k, zaman: BigInt(k.zaman), ret: BigInt(k.ret) * 1000n })),
  ), fazla = elleCevrilen(cevrilen, []).red - sayilan.red;
  return { ...sayilan, fazla: fazla > 0n ? fazla : 0n, yersiz: topla(cevrilenler, (c) => c.kirmizi) - sayilan.red };
}
// Düzgün sıralı iş hesabın dışındadır ama elle kırmızının yeri orada da aynıdır. Eksi: reddedilmişken kabul edilen; reddi yazılmış sayılır ki yerine sonraki
// partinin elle kırmızısı geçmesin (5684).
export const yersizKirmizi = async (db: Db, uretimEmriId: number, urunNo: number): Promise<number> => adedi((await elleSayilan(db, { uretimEmriId, urunNo })).yersiz);
async function urundekiKusur(db: Db, isin: IsinUrunu, hedef: UrunHedefi, duran: Duran): Promise<GirdiKusuru & { fazla: bigint }> {
  const { fazla, yersiz: _, ...sayilan } = await elleSayilan(db, isin), elle = elleninYeri(sayilan, hedef, duran.bekleyen), { uretimEmriId, urunNo } = isin;
  return { fazla, red: binde(await sorgular.urununYazilmisReddi(db, { uretimEmriId, urunNo, kararlar: [ILK_PARCA_RETI, OLCUM_KARARI] })) + elle.red, bekleyen: duran.bekleyen + elle.bekleyen };
}
const hedefi = (isin: IsinUrunu, gecis: AdimGecisi, yansiyan: bigint | null): UrunHedefi => urunHedefi(gecis.sayilanlar(isin.sonAdim), yansiyan);

// 5563: sayım geçmişinin kırmızı dediği parçanın tutma kaydı; düşülen stok satırı serbest ya da eksidir, kaydı taşımaz. İşi birden çok karar reddettiyse çok olanınki: ret bırakmaz, hangisinin
// yazıldığı parçanın hâlini değiştirmez.
export function reddedenKaydi(gecis: AdimGecisi | null, g: { uretimEmriId: number; isEmriId: number }): TutanKaydi | null {
  const r = gecis?.reddeden(g.isEmriId) ?? null;
  return r === null ? null : r.ayirmaId === null ? ilkParcaKaydi(g.uretimEmriId, r.isEmriId) : olcumKaydi(r.ayirmaId);
}
export const sayilaniReddeden = async (db: Db, g: { uretimEmriId: number; isEmriId: number }): Promise<TutanKaydi | null> => reddedenKaydi(await adimGecisi(db, g.uretimEmriId, { sayimda: true }), g);
// Sayımın hareketleri yazılmadan sorulur. null: iş kapsamda değil. kusur null: son operasyon değil, ürün girmiyor.
export async function urunHesabi(db: Db, bilgi: AdimBilgisi, g: Sayim): Promise<UrunHesabi | null> {
  const okunan = await adimGecisi(db, g.uretimEmriId), isin = okunan === null ? null : await kapsamdakiUrun(db, g.uretimEmriId, okunan);
  if (okunan === null || isin === null) return null;
  const gecis = okunan.stoktakiUrune();
  if (!bilgi.sonAdim || g.isEmriId !== isin.sonAdim) {
    const yansiyan = (await stogaYansiyanlari(db, [isin.sonAdim])).get(isin.sonAdim);
    return { isin, gecis, kusur: null, yansiyan: yansiyan === undefined ? null : BigInt(yansiyan) * 1000n };
  }
  const yansiyan = g.sinir === null ? null : g.sinir.once + g.fark, hedef = hedefi(isin, gecis, yansiyan), duran = await urununDurani(db, isin);
  // Ürünün bir bölümü stoktan çıkmışsa çıkanın hangisi olduğu bilinmez: sayım yalnız kendi getirdiği reddi yazar.
  if (duran.hepsi + g.fark < hedef.hepsi) return { isin, gecis, kusur: (await urunHalleri(db, g)).kusur, yansiyan };
  const urunde = await urundekiKusur(db, isin, hedef, duran);
  return { isin, gecis, yansiyan, kusur: girisinKusuru(g.fark, hedef, { yazilmisRed: urunde.red, bekleyenDuran: urunde.bekleyen }) };
}

// Red, ürün serbest girdikten sonra ortaya çıktıysa (geç karar, sonradan sayılan ara operasyon) o kadarı üründe kırmızıya alınır. cikmis: ürün stoktan
// çıktığı için aranmadı.
async function redineYetistir(db: Db, { isin, gecis, yansiyan }: Omit<UrunHesabi, 'kusur'>, kisiId: number, tutan: TutanKaydi | null): Promise<{ cevrilen: bigint; yolda: bigint; cikmis: boolean }> {
  const hedef = hedefi(isin, gecis, yansiyan), yok = { cevrilen: 0n, yolda: 0n, cikmis: false };
  if (hedef.red <= 0n) return yok;
  const duran = await urununDurani(db, isin), yazilmis = (await urundekiKusur(db, isin, hedef, duran)).red;
  if (hedef.red <= yazilmis) return yok;
  if (duran.hepsi < hedef.hepsi) return { ...yok, cikmis: true };
  const yoldakiler = await sorgular.serbestYoldaki(db, isin.urunNo, null, [isin.uretimEmriId]);
  const { cevrilecek, yolda } = yetisilecekRed(hedef, { yazilmisRed: yazilmis, serbest: duran.serbest, yolda: topla(yoldakiler, (x) => x.miktar) });
  for (const s of kaynaklardanAl(duran.serbestler, cevrilecek)) {
    const hareketId = await kaliteDegistir(db, kisiId, {
      malzemeId: isin.urunNo, statuId: null, konumId: s.konumId, partiId: s.partiId, kaynak: s.kaliteDurumu, hedef: 'red', miktar: s.miktar, uretimEmriId: isin.uretimEmriId, aciklama: `${ILK_PARCA_RETI} · önceki operasyonun parçası`,
    });
    if (tutan !== null) await tutmaHareketiniYaz(db, { ...tutan, olay: 'tut', hareketId, kisiId });
  }
  return { cevrilen: cevrilecek, yolda, cikmis: false };
}
const yoldakiNolar = async (db: Db, { urunNo, uretimEmriId }: IsinUrunu): Promise<string[]> => (await sorgular.serbestYoldaki(db, urunNo, null, [uretimEmriId])).map((t) => t.no);

// Sayımın hareketleri yazıldıktan sonra. Döner: sayanın göreceği iletiler.
export async function sayimdaRedineYetistir(db: Db, h: UrunHesabi, kisiId: number): Promise<string[]> {
  const { cevrilen, yolda, cikmis } = await redineYetistir(db, h, kisiId, reddedenKaydi(h.gecis, { uretimEmriId: h.isin.uretimEmriId, isEmriId: h.isin.sonAdim }));
  if (cikmis) {
    // Son operasyon kendi reddini kendi girişine yazdı; ara operasyonun yükselttiği red bulunamaz.
    if (h.kusur !== null) return [];
    const once = hedefi(h.isin, h.gecis.sonSatirsiz(), h.yansiyan).red, sonra = hedefi(h.isin, h.gecis, h.yansiyan).red;
    return reddiBulunamayanIletisi(adedi(sonra - once));
  }
  return serbesttenRedIletileri({ serbestten: adedi(cevrilen), yolda: adedi(yolda), uygunsuzlukta: 0, urun: true, teslimler: yolda > 0n ? await yoldakiNolar(db, h.isin) : [] });
}
// Ret işlendikten sonra. gecis: ürünün reddi işlenmiş hesabı (stoktakiUrune). Döner: kararın kendi çevirdiğinden artan, ürünün adediyle.
export async function rettedeRedineYetistir(db: Db, gecis: AdimGecisi, g: { uretimEmriId: number; isEmriId: number; kisiId: number }): Promise<number> {
  const isin = await kapsamdakiUrun(db, g.uretimEmriId, gecis);
  if (isin === null) return 0;
  const yansiyan = (await stogaYansiyanlari(db, [isin.sonAdim])).get(isin.sonAdim);
  return adedi((await redineYetistir(db, { isin, gecis, yansiyan: yansiyan === undefined ? null : BigInt(yansiyan) * 1000n }, g.kisiId, ilkParcaKaydi(g.uretimEmriId, g.isEmriId))).cevrilen);
}
// Üründe kusurlu olması gerekip henüz öyle yazılmamış olan; red: kırmızısı. İşin bütün kusurlusu (sayım geçmişinin bildiği ile kararların dışında alınan), ara
// operasyonlarda duran düşülünce üründedir: sayım, düştüğü satır serbestken de hesaptan bilip kırmızı girmiş olabilir. ondeki: ara operasyonların ve aradaki fasonun stoğu.
// null: kusurun kaç parçada olduğu ya da stoktan çıkan ürünün hangisi olduğu bilinmiyor.
export interface Ondeki { malzemeId: number; statuId: number | null; olcek: { adede: (m: bigint) => number }; red: bigint; bekleyen: bigint }
export async function urununKusurAcigi(db: Db, uretimEmriId: number, sayilan: AdimGecisi, ondeki: readonly Ondeki[]): Promise<{ red: number; hepsi: number } | null> {
  const isin = await duzIsinUrunu(db, uretimEmriId, sayilan);
  const baska = isin === null ? null : await sorgular.baskaKusurlar(db, { uretimEmriId, urunNo: isin.urunNo, basliklar: [...ISIN_BASLIKLARI, KUSURLU_GECIS] });
  if (isin === null || baska === null) return null;
  const gecis = sayilan.stoktakiUrune(), yansiyan = (await stogaYansiyanlari(db, [isin.sonAdim])).get(isin.sonAdim);
  const hedef = hedefi(isin, gecis, yansiyan === undefined ? null : BigInt(yansiyan) * 1000n), duran = await urununDurani(db, isin);
  if (duran.hepsi < hedef.hepsi) return null;
  const urunde = await urundekiKusur(db, isin, hedef, duran);
  const baskasi = baska.reduce((t, b) => t + (ondeki.find((h) => h.malzemeId === b.malzemeId && h.statuId === b.statuId)?.olcek.adede(binde(b.miktar)) ?? (b.malzemeId === isin.urunNo ? Number(b.miktar) : 0)), 0);
  // Hesabın önde sandığından az duruyorsa kalanı ürüne geçmiştir, çok duruyorsa üründe değildir.
  const gecmis = (hal: 'red' | 'bekleyen'): number => gecis.yerler().filter((y) => y.adim !== isin.sonAdim && y.hal === hal).reduce((t, y) => t + y.adet, 0) - ondeki.reduce((t, h) => t + h.olcek.adede(h[hal]), 0);
  // Üründe hesaptan çok bekleyen kırmızının yerine geçmez.
  const bekleyen = Math.max(0, adedi(hedef.bekleyen - duran.bekleyen) + gecmis('bekleyen')), hepsi = Math.max(0, adedi(hedef.red + urunde.fazla - duran.red) + baskasi + gecmis('red') + bekleyen);
  return { red: hepsi - Math.min(hepsi, Math.max(0, bekleyen - adedi(urunde.bekleyen - duran.bekleyen))), hepsi };
}
