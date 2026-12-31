// Sayım yazımının ortak tipleri, sayımın kartı ve küçük yardımcıları.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import {
  type ParcaninAdimi,
  emrinBirlesmisKollari,
  uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import type { DonenHaller, GirdiKusuru, SartliDonus, UrunGirisi } from '../gecen-karar-kurallar.ts';
import { binde, iptalKartIletisi, refakatSayimEngeli } from '../kurallar.ts';
import { calisilanLotEngeli } from '../uretim-lotu-kurallar.ts';
import { emirAilesi } from './kol-emri.ts';
import { bugunkuLot } from './uretim-lotu.ts';
import * as sorgular from '../sorgular.ts';
import { kilitliEksik } from './ortak.ts';
import { kartAdedi, receteDenetimi, receteDisiIzi, refakatPartileriCevir } from './refakat.ts';
import type { TutanKaydi } from './tutan.ts';

// ---- Üretim sayımının stoğa yansıması (kart #1289) --------------------------------------------------------------------------------
// Sağlam sayım girilince parça istasyonun konumuna girer (STK-U1); teslim edilen sayı kilitlidir (STK-U2). Adımın statüsünü Reçete ve
// Rota çözer: stok onu ithal edemez (o stoğu ithal eder), başlangıçta çözücüsünü kaydeder. Kayıt yokken parça statüsüz girer.
// kaliteDurumu: ilk parça kararı beklenirken sayılan parça stoğa karar bekliyor girer (131 b); hatalı parçanın şartlı kabulü şartlı (1211); yoksa serbest.
// Kalite kararının hareketi kalite adımındadır; parçayı işleyen adım açıklamada okunur.
export const kararOpu = (parca: ParcaninAdimi | undefined, opNo: number | undefined): string =>
  (parca === undefined || opNo === undefined ? '' : `${sorgular.KARAR_OPU}${String(opNo)}`);
// Sayımın refakat kartı (#126): kart emre ait ve açık olmalı, yoksa sayım reddedilir (ret sayımı geri alır). Kartın lotu ve kartla
// sayılmış partiler önce kullanılır; kartsız sayımda liste boştur ve seçim bugünkü gibidir. Birleşmiş kolun kartı birleştiği karta
// yönlenir; kart kendi emrine yazılmışsa (birleşmeden önceki sayımın geri alınması) yönlenmez. 4694 b: üretim lotunun stoğu numarayla birlikte
// yeni partiye geçtiğinden numaralı lotta aynı emirdeki bugünkü lota yönlenir (geri almada da).
// artis (4752): yeni adet hatalı ya da hurda lotuna yazılmaz; düzeltme ve geri alma yazılmış karta gider.
// ustLotu (4620 D7c): kolda üst emrin numaralı lot kartı; yalnız kalite kararının iç yolu açar (Risk D7c kod koşul 1-2). Düşüm adayları
// kolun kendi partilerine ek olarak yalnız bu kartın partileridir; üst emrin başka lotu aday olmaz.
// baslatma (4706): işin başlatıldığı lotların partileri; kartın kendi partilerinden sonra, ötekilerden önce düşer. İki malzemeli işte
// yan malzemenin seçilen lotu böyle korunur.
// once (4753): numaralı lotta yalnız lotun kendi partileri öne alınır. Lotun ayrıldığı mal kabul lotunun istasyondaki kalanı lotun değildir; öne
// alınırsa emrin kendi parçası dururken o harcanır. Düşerse yine kartın sayılır (partiler), yeni kart açılmaz.
// yalniz: geri alınan parça yalnız kartın partilerinden düşer (toplamı azaltma: kişi hangi lotun azalacağını görerek onaylar).
// sistemden: kartı kişi okutmadı, istasyonda sistem buldu; sonradan reddedilirse sağlamın önüne geçmez (5511). baslatmadaOkutulan: baslatma'dan kişinin
// okuttukları. Kimin seçtiği bilinmeyen kart okutulmuş sayılır: kırmızısı kırmızı girer, serbest girmez.
export interface SayimKarti {
  id: number | null; partiler: readonly number[]; once?: readonly number[]; sistemden?: true; baslatma?: readonly number[]; baslatmadaOkutulan?: readonly number[]; ustLotu?: true; yalniz?: true;
}
export const soylenenPartiler = (kart: SayimKarti | undefined): { okutulan: readonly number[]; baslatilan: readonly number[] } =>
  ({ okutulan: kart === undefined || kart.sistemden === true ? [] : kart.once ?? kart.partiler, baslatilan: kart?.baslatmadaOkutulan ?? [] });
export async function sayimKarti(db: Db, uretimEmriId: number, refakatPartisiId: number | null | undefined, kaliteKarariLotu = false, artis = false): Promise<SayimKarti> {
  if (refakatPartisiId === null || refakatPartisiId === undefined) return { id: null, partiler: [] };
  const kendi = await sorgular.refakatPartisiBul(db, refakatPartisiId);
  const r = kendi !== null && kendi.uretimEmriId === uretimEmriId
    ? (kendi.uretimLotNo === null ? kendi : await sorgular.refakatPartisiBul(db, await bugunkuLot(db, uretimEmriId, kendi.id)))
    : await sorgular.etkinRefakatPartisiBul(db, refakatPartisiId);
  const ustEmirId = r === null ? null : (await uretimEmriOzeti(db, uretimEmriId))?.ustEmirId ?? null;
  // Kolda yeniden hatalı bulunan parça ayrı bir kola geçer; ayrıldığı lot kardeş kolundur.
  // Payı henüz ayrılmamış partide lot, partinin üst işlerinden birindedir.
  const ustLotu = kaliteKarariLotu && r !== null && r.uretimEmriId !== uretimEmriId && r.uretimLotNo !== null && ustEmirId !== null
    && ((await uretimEmriOzeti(db, r.uretimEmriId))?.ustEmirId === ustEmirId || (await emirAilesi(db, [uretimEmriId])).ustleri(uretimEmriId).includes(r.uretimEmriId));
  // 4620 D7c2: emre katılmış kolun numaralı lotu (kolda doğan -W) emrin kendi lotu gibi okutulur.
  const kolLotu = r !== null && r.uretimEmriId !== uretimEmriId && r.uretimLotNo !== null && (await emrinBirlesmisKollari(db, uretimEmriId)).includes(r.uretimEmriId);
  const engel = ustLotu || kolLotu ? (r.durum === 'iptal' ? iptalKartIletisi(r) : null) : refakatSayimEngeli(r, uretimEmriId, ustEmirId);
  if (engel !== null || r === null) throw dogrulama(engel ?? 'Malzeme kartı bulunamadı.', 'refakatPartisiId');
  const lotEngeli = artis && !kaliteKarariLotu ? calisilanLotEngeli(r.uretimLotNo, r.kaliteKarari) : null;
  if (lotEngeli !== null) throw dogrulama(lotEngeli, 'refakatPartisiId');
  const soy = await sorgular.refakatSoyu(db, r.id);
  const partiler = await sorgular.refakatStokPartileri(db, soy);
  const once = r.uretimLotNo === null ? {} : { once: await sorgular.lotlarinKendiPartileri(db, soy) };
  return { id: r.id, partiler, ...once, ...(ustLotu ? { ustLotu: true as const } : {}) };
}
// Soru 126 b: kartla sayımda malzeme kartın dışından düştüyse (kartın lotu istasyonda bitti) çıktı, malzemenin çoğunu veren partinin
// kartına girer: mal kabul lotuysa emrin o lotla açık kartı, yoksa yeni kart açılır; başka kartın çıktısıysa o kart. Not hareketin
// açıklamasına yazılır (depo yeni kartı basar). Kartsız ya da eşlenemeyen (kartsız emir partisi) malzeme kararı değiştirmez.
// Soru 129: kartsız sayımda kart aynı yolla bulunur (not yazılmaz).
export type SarfPayi = Map<number | null, bigint>;
export async function girisKarti(db: Db, y: UretimYazimi, paylar: ReadonlyMap<number | null, bigint>): Promise<{ id: number | null; not: string | null }> {
  const kendi = y.kart !== undefined && y.kart.id !== null ? { id: y.kart.id, partiler: y.kart.partiler } : null;
  const kartlar = new Map<string, bigint>();
  for (const [partiId, miktar] of paylar) {
    let k: string | null;
    if (kendi !== null && (partiId === null || kendi.partiler.includes(partiId))) k = `k:${kendi.id}`;
    else k = partiId === null ? null : await partininKarti(db, y.uretimEmriId, partiId);
    k ??= kendi === null ? null : `k:${kendi.id}`;
    if (k !== null) kartlar.set(k, (kartlar.get(k) ?? 0n) + miktar);
  }
  const [secilen] = [...kartlar].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  if (secilen === undefined) return { id: kendi?.id ?? null, not: null };
  if (kendi !== null && secilen[0] === `k:${kendi.id}`) return { id: kendi.id, not: null };
  const [tur, deger] = secilen[0].split(':') as ['k' | 'l', string];
  let id = Number(deger);
  if (tur === 'l') {
    const lot = (await sorgular.partiBul(db, id))!;
    const acik = (await sorgular.acikRefakatPartisi(db, y.uretimEmriId, lot.id))?.id ?? null;
    id = acik
      ?? await sorgular.refakatPartisiAc(db, { uretimEmriId: y.uretimEmriId, malzemeId: lot.malzemeId, partiId: lot.id, kisiId: y.kisiId, adet: await kartAdedi(db, y.uretimEmriId, lot.malzemeId, null) })
      ?? (await sorgular.acikRefakatPartisi(db, y.uretimEmriId, lot.id))!.id;
    // 4348 A1: sayımda açılan kart reçete dışıysa yalnız iz yazılır; Durdurur'da bile sayım durmaz (malzeme zaten istasyonda harcandı, üretim kaydı kaybolmasın).
    const recete = acik === null ? await receteDenetimi(db, y.uretimEmriId, lot.malzemeId) : null;
    if (recete !== null) await receteDisiIzi(db, y.kisiId, { yol: 'sayim', uretimEmriId: y.uretimEmriId, malzemeId: lot.malzemeId, partiId: lot.id, refakatPartisiId: id, metin: recete.metin });
  }
  if (kendi === null) return { id, not: null };
  const [eski, yeni] = await refakatPartileriCevir(db, [(await sorgular.refakatPartisiBul(db, kendi.id))!, (await sorgular.refakatPartisiBul(db, id))!]);
  return { id, not: `yeni kart ${yeni!.etiket}, ${yeni!.lotNo ?? 'lot bekliyor'} (${eski!.etiket} lotu bitti; kartı basın)` };
}
// Kartın dışındaki partinin kartı: mal kabul lotu `l:<parti>` (kart açılabilir), emrin kartlı üretim partisi `k:<kart>`; kartsız parti null.
async function partininKarti(db: Db, uretimEmriId: number, partiId: number): Promise<string | null> {
  const p = await sorgular.partiKaynagi(db, partiId);
  if (p === null) return null;
  if (p.uretimEmriId === null) return `l:${partiId}`;
  if (p.refakatPartisiId === null || p.uretimEmriId !== uretimEmriId) return null;
  const r = await sorgular.refakatPartisiBul(db, p.refakatPartisiId);
  return r !== null && r.durum === 'acik' ? `k:${r.id}` : null;
}
// Sıralı listede kartın partileri öne alınır; kalanların sırası korunur.
// istasyon verilirse kart yalnız istasyonun içinde öne alınır: istasyondaki başka lot depodaki kart lotundan önce gelir, çünkü operatör
// istasyondakini işler (kartın lotu istasyonda bitince Soru 126 b: parça o lotun kartına girer).
// geride: kartın lotunda olsa da öne alınmayan satır.
export const kartOnce = <T extends { partiId: number | null; konumId?: number }>(l: readonly T[], kart: SayimKarti | undefined, istasyon?: number, geride?: (x: T) => boolean): T[] => {
  const baslatma = kart?.baslatma ?? [];
  if (kart === undefined || (kart.partiler.length === 0 && baslatma.length === 0)) return [...l];
  const kartin = kart.once ?? kart.partiler;
  const sira = (x: T) => (istasyon !== undefined && x.konumId !== istasyon ? 3 : 0) + (geride?.(x) === true ? 2 : kartin.includes(x.partiId ?? 0) ? 0 : baslatma.includes(x.partiId ?? 0) ? 1 : 2);
  return [...l].sort((a, b) => sira(a) - sira(b));
};
// Geri almada düşülecek satırlar: yalnız kartın lotu istenmişse öteki lotlar aday olmaz; partisiz satır (onaylı eksi) kalır.
export const geriAlmaAdaylari = <T extends { partiId: number | null }>(l: readonly T[], kart: SayimKarti | undefined): T[] =>
  kartOnce(kart?.yalniz === true ? l.filter((x) => x.partiId === null || kart.partiler.includes(x.partiId)) : l, kart);
// ---- Hurdanın girdisi (kart G1) ---------------------------------------------------------------------------------------------------
// Terminalde hurdaya ayrılan parçanın taşınan HM'si (reçetedeki adet miktarı, sağlam sayımdaki gibi yukarı yuvarlı) istasyondaki emrin
// stoğundan FİRE ÇIKIŞI olarak düşer; HM serbestte kalmaz. Seçim (ayrılan statüden fire çıkışı) yalnız hurdaHmDus ve hurdaHmGeriAl'dadır.
// 4369: önceki adımın parçası (tasinan) sağlam sayımdaki yerlerden düşer (istasyon, sonra tasinanEkKonumlari); ilk adım yalnız istasyon.
// Yetmeyen varsa hurda yazılmaz (kart 3340); eksi fark (hurda geri alma) bu hurdanın fire çıkışlarını geri alır.
// Parçanın HM'sinin arandığı statüler: önceki adımdan gelen statü, serbest, adım statüsü (ilk adımda önceki statü yoktur).
export interface HurdaSayimiYansimasi {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; hurdaNedeniId: number; fark: string; refakatPartisiId?: number | null;
  kartSistemden?: true;
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
  // Rework ve tekrar adımında orada olmayan parçanın hurdası (5334): kabul edilmiş parçadan düşer, düşülen miktar döner.
  fazlasi?: (db: Db, y: UretimYazimi, isEmriId: number, fark: bigint, miktar: bigint) => Promise<bigint>;
}
export const SAYIM_ACIKLAMASI = 'Üretim sayımı';
export type HurdaYansimasi = Omit<HurdaSayimiYansimasi, 'hurdaNedeniId'>;
// 5210, 5242: hatalı parçanın payını fazla sağlam sayım almışken verilen kararın sayımı onu bulamamış ya da hammaddeden, eksiden düşmüştür. Fazla
// geri alınınca parça o kararındır. azalan: bu düzeltmede geri alınan adet.
export interface KararBorcu { sayim: HurdaYansimasi; saglam: bigint; hurda: bigint }
// bekleyen: kararı verilmemiş, sayımı yansımamış adet.
export interface KararBorclari { adet: bigint; bekleyen: bigint; borclar: KararBorcu[] }
// kalite: sayımın kalite durumu; ürün bununla tüketilen girdinin en kötüsünü alır (138 a).
// adet: azaltılan, kalan: azaltmadan sonra adımda kalan sayı (binde); istenen: azaltılanın malzeme karşılığı.
export interface Azalis { adet: bigint; kalan: bigint; durdurmaz: boolean }
export type AzalisIstegi = Azalis & { istenen: bigint };
export interface DonenParca { malzemeId: number; statuId: number | null; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }
// Dönen parçaların, döndükleri hâldeki bugünkü kararı. null: bilinmiyor, parça yazıldığı gibi döner.
export type DonenHali = (hal: { malzemeId: number; statuId: number | null }) => DonenKarari | null;
export interface KusurluMiktar { bekleyen: bigint; red: bigint }
// gelmeyen: bekleyen ya da reddedilmiş dönmesi gerekirken, serbest yazılmış çıkıştan döndüğü için serbest olan; gelen: kendi hâlinde dönen.
export type DonenKarari = DonenHaller & {
  readonly tamamla: (y: Pick<UretimYazimi, 'kisiId' | 'aciklama'>, gelen: KusurluMiktar, gelmeyen: KusurluMiktar) => Promise<void>;
};
// Azaltmada dönen parçalar (5401). alindi: stoğun adımdan aldığı; hali ve fazla ondan sonra sorulur. fazla: alınanın hepsi kendi hâlinde dönse işin
// stokta fazladan bekler ve kırmızı görünecek parçası; null: bilinmiyor. yerineKonan: azaltmadan önce yerine konan hurdanınki.
export interface AzaltmaDonusu {
  alindi: (kalite: KaliteDurumu, miktar: bigint) => void;
  hali: DonenHali;
  fazla: () => KusurluMiktar | null;
  yerineKonan: (adet: bigint) => DonenHali;
}
export interface UretimYazimi {
  uretimEmriId: number; kisiId: number; konumId: number; malzemeId: number; aciklama: string; kalite?: KaliteDurumu; isEmriId?: number | null; kart?: SayimKarti;
  // Bekler yazılan parçayı tutan karar (5563): sayımda adımın ilk parçası, fason dönüşünde giriş kontrolü. Yoksa parça önceki kararın tutanını taşır.
  bekletenKarar?: TutanKaydi;
  // Kalite kararında hurdanın parçasını işleyen adım (4694): kolda parçayı üst emir bırakmıştır, yeri ve partisi oradan aranır.
  parcaninAdimi?: ParcaninAdimi;
  // Sayım cevabına giden uyarılar (126 b): uyarı sayımı durdurmaz, operatör ne olduğunu ekranda görür (Dal 11 sayım cevabında gösterir).
  uyarilar?: Set<string>;
  // Adımın düştüğü lotsuz ara parçaların kartları (4748): emrin açık eksisi bunlarla kapanabilir.
  lotsuzDusen?: Set<number>;
  // 5487: sayılanın, parçası stokta görünmeyen önceki adımlarda bekleyen ve reddedilmiş adedi (bas-operasyon.ts).
  ondenGelen?: GirdiKusuru | null;
  // 5494: son operasyonda sayılanın, stokta düşülen satırlara değil sayım geçmişine göre bekleyen ve reddedilmiş adedi (urun-hesabi.ts).
  hesaptan?: GirdiKusuru | null;
  // 5563: sayılan parçayı sayım geçmişine göre reddeden kararın tutma kaydı.
  reddeden?: () => Promise<TutanKaydi | null>;
  // Yazılan ürün girişinin hâlleri: üst işe yalnız serbest giren ayrılır.
  girisler?: UrunGirisi[];
  // 5345: azaltmanın adım hâlindeki parçadan kalite başına alabileceği. İlk geri çevirmede okunur; aynı azaltmanın sonraki geri çevirmeleri kalanını kullanır.
  azalma?: { azalis: AzalisIstegi; tavan?: (kalite: KaliteDurumu, istenen: bigint) => bigint };
  // Azaltmada geri dönen parçanın bugünkü kararı; karar beklerken ilerlemiş parça geri alınırken okunur. Verilmezse parça yazıldığı gibi döner.
  donenHali?: DonenHali;
  // Azalan, ölçümle ayrılmış parçadır: ayrılmadan önceki hâliyle serbest döner, kararını hatalı kaydıyla bekler (ayrilan-birak.ts).
  olcumleAyrilan?: true;
  azaltmaDonusu?: AzaltmaDonusu;
  // 5533: ürünü azaltılan sayımın geri alınan çıkışından şartlı dönecek kadarı; null: çıkış sırası geçerlidir.
  sartliDonen?: (malzemeId: number, cikislar: readonly sorgular.GeriAlinacakCikis[], miktar: bigint) => Promise<SartliDonus | null>;
  // Fason dönüşü: dönen parça firmada gerçek stoktur (5020), elle verilenden mahsup edilmez.
  tasinanStokta?: true;
  // Fason dönüşünün firmadan taşıdığı parçalar (5444): hâl çevirmesi ve sarf yalnız bunlardan yazılır; aynı yerde duran, firmaya gitmemiş parça seçilmez.
  donenler?: readonly DonenParca[];
  // Fason dönüşü: bu dönüşten önce dönen adet; fason adımının sayım satırı yoktur (5626).
  oncekiDonen?: number;
  // 5464: ilk operasyonu fason olan işin dönüşünde ham madde seçilmiş satırlardan düşer; elle verilen, satırlar seçilirken sayılmıştır.
  girdiSatirlari?: ReadonlyMap<number, readonly GirdiSatiri[]>;
}
export interface GirdiSatiri { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }
// İş 558, 562: girdi yalnız bu istasyondan düşülür (kartın partileri önce); depo, kabul (fason dönüşü dahil) ve başka istasyon
// aranmaz. Yetmeyen varsa sayım yazılmaz (kart 3340).
// 4248 STK-UA6 (4218 ek 2 a): önceki adımın parçası (tasinan) istasyondan sonra aynı emrin akıştan bırakıldığı ara alanlardan da düşülür;
// ham madde ve ilk adım kuralı değişmez, iz yoksa yalnız istasyon (bugünkü davranış).
// Kalite kararında parça, ayrıldığı işin hatalı adımından geçer; payı da oradan aranır (5198).
export const kolunAdimi = (y: UretimYazimi) => ({ uretimEmriId: y.uretimEmriId, isEmriId: y.parcaninAdimi?.isEmriId ?? y.isEmriId ?? null, kisiId: y.kisiId, ayrildigiEmirId: y.parcaninAdimi?.uretimEmriId ?? y.uretimEmriId });
export const STOK_AZALDI = 'Stok bu sırada başka kayıtla düştü; yeniden sayın.';
// Kart 3340: üretim eksiye yazmaz. Kilitten sonra satır istenenden az kaldıysa (başka kayıt aynı anda düştü) sayım yazılmaz.
export async function kilitliYeter(db: Db, anahtar: Parameters<typeof kilitliEksik>[1], miktar: bigint): Promise<void> {
  if (await kilitliEksik(db, anahtar, miktar) > 0n) throw cakisma(STOK_AZALDI);
}
export const cikisToplami = (l: readonly { miktar: string }[]): bigint => l.reduce((t, x) => t + binde(x.miktar), 0n);
