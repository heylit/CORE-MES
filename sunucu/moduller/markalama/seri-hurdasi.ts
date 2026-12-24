import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { ELLE_NEDEN_EN_COK } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { BirimHurdaCevabi, BirimHurdaGovdesi, HurdaKontrolCevabi, HurdaKontrolGirdisi, HurdaSecenekleriCevabi, HurdaYazilmamaNedeni, HurdaYazmaYolu, MarkalamaBirimi } from '#paylasilan/sozlesme/markalama.ts';
import type { UretimGirisiKaydetCevabi, UretimGirisiKaydetGirdisi, UretimGirisiKontrolCevabi, UretimGirisiKontrolGirdisi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { hurdaNedeniGetir } from '../durus-nedenleri/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { emriUstuyleKilitle, seriHurdaEmri, type SeriHurdaAdimi } from '../uretim-emirleri/disari.ts';
import { durumGecisi, hurdaOnSecimi, tanimAdimi, yalnizSeriKarari, type YalnizSeriKarari } from './kurallar.ts';
import { bagliHurdalar, BIRIM_YOK, emrinSevkAdedi, gecersizGecis, type BagliHurda } from './servis.ts';
import * as s from './sorgular.ts';

// 4961: sonradan hurdaya ayrılan markalı parça. Birim, olay, emrin sayımı ve stok tek işlemde yazılır; sayımı ve stoğu üretim girişi
// tablosunun yazması yazar (ikinci bir düşme hesabı yoktur), bağı kablolama/markalama.ts kurar.
export type UretimGirisiKontrolu = (db: Db, kullanici: Kullanici, g: UretimGirisiKontrolGirdisi) => Promise<UretimGirisiKontrolCevabi>;
export type UretimGirisiKaydi = (db: Db, kullanici: Kullanici, g: UretimGirisiKaydetGirdisi) => Promise<UretimGirisiKaydetCevabi>;
let girisKontrolu: UretimGirisiKontrolu | null = null;
let girisKaydi: UretimGirisiKaydi | null = null;
export function uretimGirisiKontroluKaydet(k: UretimGirisiKontrolu | null): void { girisKontrolu = k; }
export function uretimGirisiKaydiKaydet(k: UretimGirisiKaydi | null): void { girisKaydi = k; }
function bagli<T>(islev: T | null): T {
  if (islev === null) throw new Error('Markalama: üretim girişi yazması bağlanmadı (sunucu/kablolama.ts).');
  return islev;
}

const YETKI = 'Hurda emrin sayımına yazılır; bunun için üretim girişi yetkisi gerekir.';
const OPERASYON_YOK = 'Operasyon bu emirde yok.';
const DEGISTI = 'Operasyonun sayıları değişti; yenilerine bakıp yeniden kaydedin.';
const LOT_DEGISTI = 'Azalacak lot değişti; yenisine bakıp yeniden kaydedin.';
const BAGSIZ_YOK = 'Bu operasyonda seriye bağlanmamış hurda yok.';
const OTEKI_UYMAZ = 'Seçilen numara bu parçanın öteki numarası olamaz.';
const YAZILABILIR = 'Hurda emre yazılabilir; yalnız seri kaydı hurda yapılmaz.';
const ACIKLAMA_GEREKLI = 'Emre yazılmayan hurda için açıklama yazın.';

interface Adim extends SeriHurdaAdimi { bagsizHurda: number }
interface Baglam { birim: MarkalamaBirimi; adimlar: Adim[]; hepsi: Adim[]; markalama: Adim | null; bagli: BagliHurda[]; yalniz: YalnizSeriKarari }

function yetkiDenetle(kullanici: Kullanici): void {
  if (!islemVarMi(kullanici, 'uretim-emirleri.uretim-ekle')) throw yetkiYok(YETKI);
}

// Emir birimden önce kilitlenir (markalama ve sayım komutlarının sırası); sürüm ancak kilitten sonra kesindir.
async function kilitliBirim(db: Db, id: number, surum: number | null): Promise<MarkalamaBirimi> {
  const once = await s.birimOku(db, id);
  if (once === null) throw bulunamadi(BIRIM_YOK);
  await emriUstuyleKilitle(db, once.uretimEmriId);
  const birim = await s.birimOku(db, id, true);
  if (birim === null) throw bulunamadi(BIRIM_YOK);
  if (surum !== null && birim.surum !== surum) throw eskiSurum();
  if (durumGecisi(birim.durum, 'hurda') === null) throw gecersizGecis(birim.durum);
  return birim;
}

async function baglam(db: Db, birim: MarkalamaBirimi): Promise<Baglam> {
  const emir = await seriHurdaEmri(db, birim.uretimEmriId);
  const bagli = await bagliHurdalar(db, birim.uretimEmriId);
  const hepsi = (emir?.adimlar ?? []).map((a): Adim => ({
    ...a, bagsizHurda: Math.max(0, (a.hurda ?? 0) - bagli.filter((b) => b.isEmriId === a.isEmriId && b.ayniBirimId === null).length),
  }));
  const tanim = (await s.tanimlariOku(db, birim.malzemeId)).find((t) => t.id === birim.tanimId);
  const markalama = tanim === undefined ? null : tanimAdimi(hepsi, tanim);
  // Parça markalamadan sonra ayrılmıştır; markalama operasyonu emirde bulunamıyorsa bütün operasyonlar sorulur.
  const adimlar = markalama === null ? hepsi : hepsi.filter((a) => a.sira >= markalama.sira);
  return { birim, adimlar, hepsi, markalama, bagli, yalniz: yalnizSeriKarari({ kapali: emir === null ? 'emir-kapali' : emir.kapali?.neden ?? null, adimlar }) };
}

// Aynı parçanın başka markalama operasyonundaki hurda numaraları; bir hurdaya aynı operasyondan ikinci numara bağlanmaz.
async function otekiNumaralar(db: Db, b: Baglam): Promise<BagliHurda[]> {
  const tanimlar = await s.tanimlariOku(db, b.birim.malzemeId);
  const operasyonu = (tanimId: number): number | null => {
    const t = tanimlar.find((x) => x.id === tanimId);
    return t === undefined ? null : tanimAdimi(b.hepsi, t)?.isEmriId ?? null;
  };
  const benim = operasyonu(b.birim.tanimId);
  if (benim === null) return [];
  return b.bagli.filter((x) => x.ayniBirimId === null && ![x, ...b.bagli.filter((y) => y.ayniBirimId === x.birimId)].some((y) => [benim, null].includes(operasyonu(y.tanimId))));
}

const secilen = (b: Baglam, isEmriId: number): Adim => {
  const a = b.adimlar.find((x) => x.isEmriId === isEmriId);
  if (a === undefined) throw dogrulama(OPERASYON_YOK, 'isEmriId');
  return a;
};
const girdi = (a: Adim, yol: HurdaYazmaYolu, operatorId: number, hurdaNedeniId: number, neden: string): UretimGirisiKontrolGirdisi => ({
  operasyonlar: [{
    isEmriId: a.isEmriId, hurda: { eski: a.hurda, yeni: (a.hurda ?? 0) + 1 },
    ...(yol === 'saglam' ? { saglam: { eski: a.saglam, yeni: (a.saglam ?? 0) - 1 } } : {}),
  }],
  operatorId, tarih: null, neden, hurdaNedeniId,
});
const kayitNedeni = (seriNo: string, aciklama: string | null): string => [`Seri ${seriNo} hurda`, aciklama].filter(Boolean).join(': ').slice(0, ELLE_NEDEN_EN_COK);

async function yaz(db: Db, kullanici: Kullanici, b: Baglam, a: Adim, g: { yol: HurdaYazmaYolu; operatorId: number; hurdaNedeniId: number }): Promise<UretimGirisiKontrolCevabi> {
  if (a.kilit !== null) throw cakisma(`OP ${String(a.opNo)}: ${a.kilit}`);
  if (g.yol === 'saglam' && (a.saglam ?? 0) === 0) throw cakisma(`OP ${String(a.opNo)}: sağlam sayılmış parça yok.`);
  return bagli(girisKontrolu)(db, kullanici, girdi(a, g.yol, g.operatorId, g.hurdaNedeniId, kayitNedeni(b.birim.seriNo, null)));
}

// Hiçbir operasyona yazılamıyorsa nedeni. Yazma gerçekten denenir ve geri alınır; yetki ve girdi redleri "yazılamıyor" sayılmaz.
async function yalnizSeriNedeni(db: Db, kullanici: Kullanici, b: Baglam, g: { operatorId: number; hurdaNedeniId: number }): Promise<HurdaYazilmamaNedeni | null> {
  if (b.yalniz.karar === 'kapali') return null;
  if (b.yalniz.karar === 'acik') return b.yalniz.neden;
  for (const a of b.adimlar.filter((x) => x.kilit === null)) {
    for (const yol of [...((a.saglam ?? 0) > 0 ? ['saglam' as const] : []), ...(a.kalan === null || a.kalan > 0 ? ['sayilmadi' as const] : [])]) {
      try {
        await yaz(db, kullanici, b, a, { ...g, yol });
        return null;
      } catch (hata) {
        if (!(hata instanceof UygulamaHatasi) || hata.kod !== 'CAKISMA') return null;
      }
    }
  }
  return 'yazilamiyor';
}

export async function hurdaSecenekleri(db: Db, kullanici: Kullanici, id: number): Promise<HurdaSecenekleriCevabi> {
  yetkiDenetle(kullanici);
  const birim = await s.birimOku(db, id);
  if (birim === null) throw bulunamadi(BIRIM_YOK);
  if (durumGecisi(birim.durum, 'hurda') === null) throw gecersizGecis(birim.durum);
  const b = await baglam(db, birim);
  const kisiler = await kisiSecenekleri(db);
  const markalayan = await s.birimiMarkalayan(db, id);
  const etkin = (kisi: number | null): number | null => (kisiler.some((k) => k.id === kisi) ? kisi : null);
  const opNo = new Map(b.hepsi.map((a) => [a.isEmriId, a.opNo]));
  const kapali = b.yalniz.karar === 'acik' && ['emir-kapali', 'dagitilmis', 'kol'].includes(b.yalniz.neden);
  const secilebilir = (a: Adim): boolean => a.bagsizHurda > 0 || (a.kilit === null && !kapali);
  return {
    operasyonlar: b.adimlar.map((a) => ({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, saglam: a.saglam, hurda: a.hurda, kilit: a.kilit, bagsizHurda: a.bagsizHurda,
      onSecim: a.kilit === null ? hurdaOnSecimi(a) : null, operatorId: etkin(a.isEmriId === b.markalama?.isEmriId ? markalayan : a.sonSayan),
    })),
    secili: b.markalama !== null && secilebilir({ ...b.markalama, bagsizHurda: b.adimlar.find((a) => a.isEmriId === b.markalama!.isEmriId)!.bagsizHurda }) ? b.markalama.isEmriId : null,
    otekiler: (await otekiNumaralar(db, b)).map((x) => ({ birimId: x.birimId, seriNo: x.seriNo, opNo: opNo.get(x.isEmriId) ?? 0 })),
    yalnizSeri: b.yalniz.karar === 'acik' ? b.yalniz.neden : null,
    sevkEdilen: await emrinSevkAdedi(db, birim.uretimEmriId),
    kisiler: kisiler.map((k) => ({ id: k.id, ad: k.ad })),
  };
}

// Yazmanın etkisini gösterir, hiçbir satır bırakmaz.
export async function hurdaKontrol(db: Db, kullanici: Kullanici, id: number, g: HurdaKontrolGirdisi): Promise<HurdaKontrolCevabi> {
  yetkiDenetle(kullanici);
  const b = await baglam(db, await kilitliBirim(db, id, null));
  const a = secilen(b, g.isEmriId);
  const bos = { ret: null, yalnizSeri: null, gorulen: { saglam: a.saglam, hurda: a.hurda }, lotlar: [], engeller: [], uyarilar: [], yenidenAcilir: false, stok: [] };
  try {
    const k = await yaz(db, kullanici, b, a, g);
    return {
      ...bos, lotlar: dusenLotlar(k), engeller: k.engeller, uyarilar: k.uyarilar, yenidenAcilir: k.yenidenAcilan.length > 0,
      stok: k.stok.map((x) => ({ malzeme: x.malzeme, birim: x.birim, fark: x.fark })),
    };
  } catch (hata) {
    if (!(hata instanceof UygulamaHatasi) || hata.kod !== 'CAKISMA') throw hata;
    return { ...bos, ret: hata.message, yalnizSeri: await yalnizSeriNedeni(db, kullanici, b, g) };
  }
}
const dusenLotlar = (k: UretimGirisiKontrolCevabi): string[] => [...new Set(k.dusulen.flatMap((d) => (d.lot === null ? [] : [d.lot])))];

export async function birimHurda(db: Db, kullanici: Kullanici, id: number, g: BirimHurdaGovdesi): Promise<BirimHurdaCevabi> {
  yetkiDenetle(kullanici);
  const neden = await hurdaNedeniGetir(db, g.hurdaNedeniId);
  if (neden === null || !neden.aktif) throw dogrulama('Hurda nedeni bulunamadı ya da pasif.', 'hurdaNedeniId');
  const b = await baglam(db, await kilitliBirim(db, id, g.surum));
  const h = g.hurda;
  let uyarilar: string[] = [];
  let bag: Parameters<typeof s.birimiHurdayaAyir>[2];
  if (h.yol === 'yazildi') {
    const a = secilen(b, h.isEmriId);
    if (a.bagsizHurda === 0) throw cakisma(BAGSIZ_YOK);
    bag = { isEmriId: a.isEmriId, ayniBirimId: null, yazilmamaNedeni: null };
  } else if (h.yol === 'oteki') {
    const oteki = (await otekiNumaralar(db, b)).find((x) => x.birimId === h.birimId);
    if (oteki === undefined) throw cakisma(OTEKI_UYMAZ);
    bag = { isEmriId: oteki.isEmriId, ayniBirimId: oteki.birimId, yazilmamaNedeni: null };
  } else if (h.yol === 'yalniz-seri') {
    if (g.aciklama === null) throw dogrulama(ACIKLAMA_GEREKLI, 'aciklama');
    const yazilmama = await yalnizSeriNedeni(db, kullanici, b, { operatorId: kullanici.id, hurdaNedeniId: g.hurdaNedeniId });
    if (yazilmama === null) throw cakisma(YAZILABILIR);
    bag = { isEmriId: null, ayniBirimId: null, yazilmamaNedeni: yazilmama };
  } else {
    const a = secilen(b, h.isEmriId);
    if (a.saglam !== h.gorulen.saglam || a.hurda !== h.gorulen.hurda) throw cakisma(DEGISTI);
    const k = await yaz(db, kullanici, b, a, { ...h, hurdaNedeniId: g.hurdaNedeniId });
    if ([...dusenLotlar(k)].sort().join('\n') !== [...h.lotlar].sort().join('\n')) throw cakisma(LOT_DEGISTI);
    uyarilar = (await bagli(girisKaydi)(db, kullanici, {
      ...girdi(a, h.yol, h.operatorId, g.hurdaNedeniId, kayitNedeni(b.birim.seriNo, g.aciklama)), onaylanan: h.onaylanan,
    })).uyarilar;
    bag = { isEmriId: a.isEmriId, ayniBirimId: null, yazilmamaNedeni: null };
  }
  const yeni = await s.birimiHurdayaAyir(db, id, bag);
  if (yeni === null) throw bulunamadi(BIRIM_YOK);
  await s.olayYaz(db, id, 'hurda', kullanici.id, { hurdaNedeniId: g.hurdaNedeniId, aciklama: g.aciklama });
  return { ...yeni, uyarilar };
}
