// Emirsiz fason (4731 a): üretim emri olmayan parçanın fasona gidişi ve beklenen dönüşü. Kayıt burada, stok hareketi stok modülündedir;
// kalem her zaman gidiş, dönüş sırasıyla ve stoktan önce kilitlenir.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import { firmaVarMi } from '../musteri-tedarikci/disari.ts';
import { alimSatirKalanlari, siparisSatirlari } from '../satin-alma/disari.ts';
import { adetTopla, alimdanKalan, alimSatirlari, donusKalani, kabulGeriAlimi, kabulTamamMi, type AlimKalemi } from './kurallar.ts';
import * as sorgu from './sorgular.ts';
import type { EmirsizDonusSuzgeci, KalemSatiri } from './sorgular.ts';

export interface EmirsizGonderim {
  firmaId: number; malzemeNo: number; partiId: number | null; cikisKonumId: number; adet: string; islem: string; donusTarihi: string | null;
  tasima: Tasima; siparisSatiriId: number | null;
}
// Gidiş ve dönüş yalnız burada ve her zaman birlikte açılır: dönüşü olmayan gönderim firmada unutulur.
export async function emirsizFasonAc(db: Db, kisiId: number, g: EmirsizGonderim): Promise<{ gidisId: number; donusId: number }> {
  if (!(await firmaVarMi(db, g.firmaId)).var) throw dogrulama('Firma bulunamadı.', 'firmaId');
  const bugun = await sorgu.bugun(db);
  if (g.donusTarihi !== null && g.donusTarihi < bugun) throw dogrulama('Dönüş günü bugünden önce olamaz.', 'donusTarihi');
  const ortak = {
    kaynak: 'elle', elleTuru: 'fason', uretimEmriId: null, fasonHareketId: null, talepId: null, isId: null, firmaId: g.firmaId, malzemeNo: g.malzemeNo, adet: g.adet,
    aciklama: g.islem, partiId: g.partiId, siparisSatiriId: g.siparisSatiriId, serbest: { tasima: g.tasima, yer: 'tum-isler', kisiId, erken: null },
  } as const;
  const gidis = (await sorgu.bekleyenEkle(db, { ...ortak, yon: 'gidis', istenenTarih: bugun, cikisKonumId: g.cikisKonumId }))!;
  const donus = (await sorgu.bekleyenEkle(db, { ...ortak, yon: 'gelis', istenenTarih: g.donusTarihi, gidisBekleyenId: gidis.id }))!;
  return { gidisId: gidis.id, donusId: donus.id };
}

// kalan: firmada beklenen giden miktar. acikIs: parçayı almaya gidecek, henüz bitmemiş sevkiyat işi.
export interface EmirsizDonus {
  kalemId: number; firmaId: number; malzemeNo: number; partiId: number | null; siparisSatiriId: number | null; kalan: string; islem: string; gonderildi: string; acikIs: boolean;
}
const donusCevir = (k: KalemSatiri, gidis: KalemSatiri): EmirsizDonus => ({
  kalemId: k.id, firmaId: k.firmaId!, malzemeNo: k.malzemeNo!, partiId: k.partiId, siparisSatiriId: k.siparisSatiriId, kalan: donusKalani(k.adet, k.kabulAdet),
  islem: k.aciklama!, gonderildi: gidis.depoZamani!, acikIs: k.isId !== null && k.isDurumu !== 'tamamlandi',
});
// Depo listesinin dönüşleri, kilitsiz: firmadakiler ve gidişi daha depodan çıkmamış olanlar (gonderildi null).
export interface BekleyenEmirsizDonus extends sorgu.AcikEmirsizDonus { kalan: string }
export const bekleyenEmirsizDonusler = async (db: Db): Promise<BekleyenEmirsizDonus[]> =>
  (await sorgu.acikEmirsizDonusler(db)).map((d) => ({ ...d, adet: donusKalani(d.adet, null), kalan: donusKalani(d.adet, d.kabulAdet) }));
export const emirsizDonusVarMi = async (db: Db, s: EmirsizDonusSuzgeci): Promise<boolean> => (await sorgu.bekleyenEmirsizDonusler(db, s)).length > 0;
export const emirsizFasonKalani = async (db: Db, s: Required<EmirsizDonusSuzgeci>): Promise<string> => donusKalani(await sorgu.emirsizFasonKalani(db, s), null);
// Firmada bekleyen dönüşler, gidişleriyle kilitli. Kilit beklenirken kapanan ya da çıkışı geri alınan elenir.
export async function emirsizDonusAdaylari(db: Db, s: Required<EmirsizDonusSuzgeci>): Promise<EmirsizDonus[]> {
  const ciftler = await sorgu.bekleyenEmirsizDonusler(db, s);
  const kalemler = new Map((await sorgu.kalemleriKilitle(db, ciftler.flatMap((c) => [c.gidisId, c.id]))).map((k) => [k.id, k]));
  return ciftler.flatMap((c) => {
    const donus = kalemler.get(c.id), gidis = kalemler.get(c.gidisId);
    return donus === undefined || gidis === undefined || donus.kaldirildi !== null || donus.depoZamani !== null || gidis.depoZamani === null ? [] : [donusCevir(donus, gidis)];
  });
}
// Seçilen dönüş, gidişiyle kilitli. Kalem emirsiz fason dönüşü değilse null.
export async function emirsizDonusuAl(db: Db, kalemId: number): Promise<EmirsizDonus | null> {
  const gidisId = await sorgu.emirsizDonusunGidisi(db, kalemId);
  if (gidisId === null) return null;
  const kalemler = await sorgu.kalemleriKilitle(db, [gidisId, kalemId]);
  const donus = kalemler.find((k) => k.id === kalemId)!, gidis = kalemler.find((k) => k.id === gidisId)!;
  if (donus.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
  if (gidis.depoZamani === null) throw cakisma('Bu gönderim depodan henüz çıkmadı; önce çıkışını yapın.');
  if (donus.depoZamani !== null) throw cakisma('Bu gönderimin dönüşü kapanmış; listeyi yenileyin.');
  return donusCevir(donus, gidis);
}
// Dönüşün kalanından düşer, kalan biterse satır kapanır. Çağıran dönüşü kilitlemiş, miktarı kalana indirmiştir. Stoktan önce yazılır: fason
// konumunun denetimi (stok) kalan kayıtlı miktarı bu yazıdan sonra okur.
export async function emirsizDonusuDus(db: Db, kisiId: number, donus: Pick<EmirsizDonus, 'kalemId' | 'kalan'>, miktar: string): Promise<{ kalan: string }> {
  await sorgu.depoYaz(db, donus.kalemId, kisiId, miktar, kabulTamamMi(donus.kalan, null, miktar));
  return { kalan: donusKalani(donus.kalan, miktar) };
}
export const emirsizKabulKaydiYaz = (db: Db, kisiId: number, k: { kalemId: number; malKabulSatiriId: number; miktar: string }): Promise<unknown> =>
  sorgu.kabulKaydiYaz(db, k.kalemId, k.malKabulSatiriId, k.miktar, kisiId);
export const emirsizKabulKalemleri = (db: Db, malKabulSatiriIdler: readonly number[]): Promise<sorgu.EmirsizKabulKalemi[]> => sorgu.emirsizKabulKalemleri(db, malKabulSatiriIdler);
export const emirsizHurdaKaydiYaz = (db: Db, kisiId: number, h: { kalemId: number; hareketId: number; miktar: string; neden: string }): Promise<unknown> =>
  sorgu.hurdaKaydiYaz(db, { bekleyenId: h.kalemId, hareketId: h.hareketId, adet: h.miktar, neden: h.neden, kisiId });
// Hurda kaydının geri alınması: kalan geri açılır, kapanan satır yeniden bekler.
export async function emirsizHurdayiGeriAl(db: Db, kisiId: number, hareketId: number): Promise<{ kalemId: number; kalan: string }> {
  const on = await sorgu.hurdaKaydi(db, hareketId);
  if (on === null) throw bulunamadi('Hurda kaydı bulunamadı.');
  const [k] = await sorgu.kalemleriKilitle(db, [on.bekleyenId]);
  const x = (await sorgu.hurdaKaydi(db, hareketId, true))!;
  if (x.geriAlindi) throw cakisma('Bu hurda kaydı zaten geri alındı.');
  const g = kabulGeriAlimi(k!.adet, k!.kabulAdet, x.adet);
  await sorgu.depoKabulunuDus(db, k!.id, g.kabulAdet, g.acik);
  await sorgu.kabulKaydiGeriAl(db, x.id, kisiId);
  return { kalemId: k!.id, kalan: donusKalani(k!.adet, g.kabulAdet) };
}

// Giden miktarın sipariş birimindeki karşılığı kartın dönüşümüyle bulunur; dönüşüm stoktadır (kablolama.ts). Karşılığı bilinmeyen null.
export type SiparisKarsiligiCozucusu = (db: Db, satirlar: readonly { malzemeNo: number; miktar: string; siparisBirimi: string }[]) => Promise<(string | null)[]>;
let siparisKarsiligi: SiparisKarsiligiCozucusu | null = null;
export function siparisKarsiligiCozucusuKaydet(c: SiparisKarsiligiCozucusu | null): void { siparisKarsiligi = c; }
// Sipariş satırının beklenen teslimini kapsayan gönderimler, sipariş biriminde. Gönderimi olmayan satır haritada yoktur.
export async function gonderimleKapsanan(db: Db, siparisSatiriIdler: readonly number[] | null = null): Promise<Map<number, string | null>> {
  const gonderimler = await sorgu.siparisliGonderimler(db, siparisSatiriIdler);
  if (gonderimler.length === 0) return new Map();
  const birimler = new Map((await siparisSatirlari(db, gonderimler.map((g) => g.satirId))).map((s) => [s.id, s.birim]));
  const bilinen = gonderimler.flatMap((g) => { const birim = birimler.get(g.satirId); return birim === undefined ? [] : [{ ...g, siparisBirimi: birim }]; });
  const karsiliklar = siparisKarsiligi === null ? bilinen.map(() => null) : await siparisKarsiligi(db, bilinen);
  const sonuc = new Map<number, string | null>();
  for (const [i, g] of bilinen.entries()) {
    const m = karsiliklar[i] ?? null, onceki = sonuc.get(g.satirId);
    sonuc.set(g.satirId, m === null || onceki === null ? null : onceki === undefined ? m : adetTopla(onceki, m));
  }
  return sonuc;
}
// Satın almanın açtığı alım kalemi, bekleyen satırlarının hepsi gönderimle kapsanıyorsa listelerde yer almaz: aynı dönüş iki satırda beklenmez.
export async function gonderimleKapsananAlimlar(db: Db, kalemler: readonly (AlimKalemi & Pick<KalemSatiri, 'kaynak' | 'isEmriId' | 'isId' | 'depoZamani'>)[]): Promise<Set<number>> {
  const alimlar = kalemler.filter((k) => k.kaynak === 'alim' && k.isEmriId === null && k.isId === null && k.depoZamani === null && k.talepId !== null);
  if (alimlar.length === 0) return new Set();
  const kapsanan = await gonderimleKapsanan(db);
  if (kapsanan.size === 0) return new Set();
  const kalanlar = await alimSatirKalanlari(db, alimlar.map((k) => k.talepId!));
  return new Set(alimlar.filter((k) => {
    const bekleyen = alimSatirlari(k, kalanlar).filter((s) => Number(s.kalan) > 0);
    return bekleyen.length > 0 && bekleyen.every((s) => alimdanKalan(s.kalan, kapsanan.get(s.id)) === null);
  }).map((k) => k.id));
}
