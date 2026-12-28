import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import type { HataliTeslimCevabi, HataliTeslimGovdesi, KaliteIstasyonuSecimi, KarantinaAlanlariCevabi, KarantinaSecimi, TeslimAlGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bildirimGonder } from '../../bildirim/disari.ts';
import { istasyonlar } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { hataliKaydiKilitle, hataliTeslimeKilitle, type HataliTeslimBilgisi } from '../../uretim-emirleri/disari.ts';
import { hataliTeslimininKaydi, hataliTeslimKimligi, hataliYeriSec, type PayKalemi } from '../hatali-pay-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam, TeslimHam } from '../sorgular.ts';
import { duranPay, hataliPayiYok, payAyir } from './hatali-pay.ts';
import { belgeNo, siraliKilitle, teslimYaz } from './ortak.ts';
import { istasyonKonumuBul, kapsamOku, teslimleriAdlandir, yerCoz } from './teslim.ts';
import { teslimYoldaBildir, yoldaGoreviniKapat } from './teslim-komutlari.ts';
import { karantinaKaynagi, lotaDevret, lotKilitle, sayilanPayiGetir } from './uretim-lotu.ts';

// 5349: hatalı parça kaliteye bugünkü teslimle gider; yolda yalnız -H'nin payı taşınır. Payın her girdisi ayrı teslim satırıdır, biri alınınca,
// reddedilince ya da geri çekilince hepsi birlikte kapanır: parça tektir. Kapanan teslimde pay olduğu yerde "karar bekliyor" kalır.
// Kilit sırası: teslim -> emir ve kayıt -> kök lot -> lot -> bakiye.
const HATALI_TESLIM = 'Hatalı parça kaliteye';
const HATALI_KARANTINA = 'Hatalı parça karantinaya';
export const KARANTINA_ALANI_YOK = 'Karantina alanı tanımlı değil; parça kalite istasyonunda kaldı.';
const LOTSUZ_HATALI = 'Bu hatalı kaydının üretim lotu yok; kaliteye teslimi stokta yazılamaz. Kararı Kalite Merkezi verir.';
const KALITE_ISTASYONU_YOK = 'Kalite istasyonu tanımlı değil; İstasyonlar ekranından ekleyin.';
const KALITEDE = 'Parça zaten kalitede.';
export const HATALI_YOLDA = 'Parça kaliteye yolda; önce teslimi geri çekin.';
export const HATALI_ALINDI = 'Kalite parçayı aldı; kayıt geri alınamaz, kararı kalite verir.';
const PARCA_BUTUN = 'Bu parçanın birden çok girdisi var; tamamı birlikte alınır.';
const FAZLA_ALINMAZ = 'Hatalı parça gönderilenden fazla alınmaz.';

const kaydi = (t: TeslimHam): number => hataliTeslimininKaydi(t.kaynakKimligi)!;
export const hataliTeslimiMi = (t: { kaynakKimligi: string }): boolean => hataliTeslimininKaydi(t.kaynakKimligi) !== null;

export async function karantinaAlanlari(db: Db, k: Kullanici): Promise<KarantinaAlanlariCevabi> {
  const alanlar = await sorgular.karantinaAlanlari(db);
  return { alanlar, onerilenId: await sorgular.sonKarantinaAlani(db, k.id, alanlar.map((a) => a.id), HATALI_KARANTINA) ?? alanlar[0]?.id ?? null };
}
// Tek alan kendiliğinden seçilir; birden çoksa kişi seçer; hiç yoksa parça kalite istasyonunda kalır (null).
async function karantinaSec(db: Db, k: Kullanici, istenen: number | undefined): Promise<number | null> {
  const { alanlar, onerilenId } = await karantinaAlanlari(db, k);
  if (istenen !== undefined) {
    if (!alanlar.some((a) => a.id === istenen) || !(await sorgular.konumAcikKilitle(db, istenen))) throw dogrulama('Seçilen karantina alanı yok ya da pasif; başka alan seçin.', 'karantinaKonumId');
    return istenen;
  }
  if (alanlar.length > 1) throw cakisma('Parçanın konduğu karantina alanını seçin.', { neden: 'karantina-secilmeli', alanlar, onerilenId } satisfies KarantinaSecimi);
  return alanlar[0]?.id ?? null;
}

// redDahil: reddedilen parça da kaliteye gider; ortak listelerde yeri kararın sonraki yerinden okunur.
export async function hataliYerleri(db: Db, kayitIdler: readonly number[], redDahil = false): Promise<Map<number, HataliYeri>> {
  const satirlar = (await sorgular.hataliPayYerleri(db, kayitIdler)).filter((r) => r.karar === null || (redDahil && r.karar === 'red'));
  const sonuc = new Map<number, HataliYeri>();
  if (satirlar.length === 0) return sonuc;
  const ist = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const ad = (istasyonId: number | null, konumAd: string | null): string | null => (istasyonId === null ? null : ist.get(istasyonId)?.ad) ?? konumAd;
  for (const kayitId of new Set(satirlar.map((r) => r.kayitId))) {
    sonuc.set(kayitId, hataliYeriSec(satirlar.filter((r) => r.kayitId === kayitId).map((r) => ({
      konum: r.konumId === null ? null : { karantina: r.konumTuru === 'karantina', kalite: r.istasyonId !== null && ist.get(r.istasyonId)?.tip === 'kalite', ad: ad(r.istasyonId, r.konumAd) },
      yolda: r.teslimNo === null ? null : { id: r.teslimId!, surum: r.teslimSurum!, no: r.teslimNo, hedef: ad(r.hedefIstasyonId, r.hedefAd), zaman: r.gonderim! }, alinma: r.alinma,
    }))));
  }
  return sonuc;
}
// Yer değişiminin iki ucu; parti, hâl ve kalite aynı kalır.
const tasi = (db: Db, kisiId: number, p: PayKalemi, uretimEmriId: number, hedefKonumId: number, aciklama: string): Promise<number> => lotaDevret(db, kisiId, {
  malzemeId: p.malzemeId, konumId: p.konumId, hedefKonumId, kaynakParti: p.partiId, hedefParti: p.partiId, miktar: bindenMetin(p.miktar), uretimEmriId, aciklama, statuId: p.statuId, kalite: p.kalite,
});
const anahtarlar = (p: PayKalemi, konumlar: readonly (number | null)[]) => [p.konumId, ...konumlar].flatMap((konumId) => (
  konumId === null ? [] : [{ malzemeId: p.malzemeId, konumId, partiId: p.partiId, statuId: p.statuId, kaliteDurumu: p.kalite }]));

type HataliLot = RefakatPartisiHam & { uretimLotNo: string };
// Kaydın lotu ve payı, kilitli. Payı ayrılmamışsa (eski kayıt, stoksuz doğmuş lot) o anda ayrılır; lotta pay yoksa nedeni söylenir.
async function hataliLotPayi(db: Db, k: Kullanici, kayitId: number, b: HataliTeslimBilgisi): Promise<{ lot: HataliLot; pay: PayKalemi[]; ayrildi: boolean; uyari: string | null }> {
  const lotId = await sorgular.karantinaLotuBul(db, kayitId);
  const lot = lotId === null ? null : await lotKilitle(db, lotId);
  if (lot === null || lot.uretimLotNo === null || lot.durum !== 'acik') throw cakisma(LOTSUZ_HATALI);
  const hatali = { ...lot, uretimLotNo: lot.uretimLotNo };
  const duzeltme = (await duranPay(db, lot.id)).length === 0 ? await sayilanPayiGetir(db, k.id, hatali) : null;
  const pay = await duranPay(db, lot.id);
  if (pay.length > 0) return { lot: hatali, pay, ayrildi: false, uyari: duzeltme };
  const kaynak = await karantinaKaynagi(db, lot.id);
  if (kaynak === null || b.istasyonId === null) throw cakisma(LOTSUZ_HATALI);
  await sorgular.refakatPartisiBul(db, kaynak.id, true);
  const uyari = await payAyir(db, { kisiId: k.id, uretimEmriId: b.uretimEmriId, isEmriId: b.isEmriId, istasyonId: b.istasyonId, adet: b.adet, hataliKaydiId: kayitId, hedefEmirId: b.hedefEmirId, karar: b.karar }, kaynak, { id: lot.id, lotNo: lot.uretimLotNo, uretimEmriId: lot.uretimEmriId });
  const ayrilan = await duranPay(db, lot.id);
  if (ayrilan.length === 0) throw cakisma(uyari === null ? LOTSUZ_HATALI : hataliPayiYok(lot.uretimLotNo, kaynak.lotNo));
  return { lot: hatali, pay: ayrilan, ayrildi: true, uyari: duzeltme };
}
async function kaynakIstasyonunuDenetle(db: Db, k: Kullanici, b: HataliTeslimBilgisi): Promise<void> {
  if (b.istasyonId !== null) await yerCoz(db, k, { istasyonId: b.istasyonId }, 'kayitId', true, await kapsamOku(db, k.id));
}
const yeri = async (db: Db, kayitId: number): Promise<HataliYeri> => {
  const yer = (await hataliYerleri(db, [kayitId], true)).get(kayitId);
  if (yer === undefined) throw bulunamadi('Hatalı parçanın lotu bulunamadı.');
  return yer;
};

// Payı ayrılmamış kaydın payı kendi lotuna geçer; teslim açılmaz. Ayrılmışsa bir şey yapmaz.
export async function hataliPayiniAyir(db: Db, k: Kullanici, kayitId: number): Promise<HataliTeslimCevabi> {
  const b = await hataliTeslimeKilitle(db, kayitId);
  await kaynakIstasyonunuDenetle(db, k, b);
  const { uyari } = await hataliLotPayi(db, k, kayitId, b);
  return { teslimler: [], yer: await yeri(db, kayitId), uyari };
}

// Payın verilen satırları tek seferde yola çıkar. Sıra, kaydın önceki teslimleri kapandıkça artar: iki basış aynı teslimi görür, geri dönen
// parça yeniden gönderilebilir.
async function yolaCikar(db: Db, g: { kayitId: number; lot: { lotNo: string; uretimEmriId: number }; pay: readonly PayKalemi[]; hedefKonumId: number; kisiId: number }): Promise<number[]> {
  let sira = 1;
  while (await sorgular.teslimKaynaktan(db, hataliTeslimKimligi(g.kayitId, sira, 1)) !== null) sira += 1;
  await siraliKilitle(db, ...g.pay.flatMap((p) => anahtarlar(p, [])));
  const idler: number[] = [];
  for (const [i, p] of g.pay.entries()) {
    const id = await teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi: hataliTeslimKimligi(g.kayitId, sira, i + 1), malzemeId: p.malzemeId, miktar: bindenMetin(p.miktar), partiId: p.partiId,
      statuId: p.statuId, kaliteDurumu: p.kalite, kaynakKonumId: p.konumId, hedefKonumId: g.hedefKonumId, uretimEmriId: g.lot.uretimEmriId, isEmriId: null, istekId: null,
      aciklama: `${HATALI_TESLIM} · ${g.lot.lotNo}`, gonderenKisiId: g.kisiId,
    });
    if (id === null) throw cakisma('Parça bu arada kaliteye gönderildi; yenileyin.');
    idler.push(id);
  }
  // Parça tektir: girdi sayısı kadar değil, bir kez bildirilir.
  await teslimYoldaBildir(db, g.kisiId, idler[0]!);
  return idler;
}

export async function kaliteyeTeslimEt(db: Db, k: Kullanici, kayitId: number, g: HataliTeslimGovdesi): Promise<HataliTeslimCevabi> {
  const b = await hataliTeslimeKilitle(db, kayitId);
  await kaynakIstasyonunuDenetle(db, k, b);
  const yoldaki = await sorgular.hataliYoldakiTeslimler(db, kayitId);
  if (yoldaki.length > 0) return { teslimler: await teslimleriAdlandir(db, yoldaki), yer: await yeri(db, kayitId), uyari: null };
  const { lot, pay, uyari } = await hataliLotPayi(db, k, kayitId, b);
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(pay.map((p) => p.konumId))])).map((u) => [u.konumId, u]));
  const karantinada = (p: PayKalemi): boolean => uclar.get(p.konumId)?.tur === 'karantina';
  const kalitede = (p: PayKalemi): boolean => b.kaliteIstasyonlari.some((i) => i.id === uclar.get(p.konumId)?.istasyonId);
  const gidecek = pay.filter((p) => !karantinada(p) && !kalitede(p));
  if (gidecek.length === 0) {
    // Hatalı istasyonu kalite istasyonunun kendisi ya da karantina alanı parça alındıktan sonra tanımlandı: yola çıkacak yer yoktur.
    const bekleyen = pay.filter((p) => !karantinada(p));
    if (bekleyen.length === 0) throw cakisma(KALITEDE);
    const alan = await karantinaSec(db, k, g.karantinaKonumId);
    if (alan === null) return { teslimler: [], yer: await yeri(db, kayitId), uyari: [uyari, KARANTINA_ALANI_YOK].filter((u) => u !== null).join(' ') };
    await siraliKilitle(db, ...bekleyen.flatMap((p) => anahtarlar(p, [alan])));
    for (const p of bekleyen) await tasi(db, k.id, p, lot.uretimEmriId, alan, `${HATALI_KARANTINA} · ${lot.uretimLotNo}`);
    return { teslimler: [], yer: await yeri(db, kayitId), uyari };
  }
  if (b.kaliteIstasyonlari.length === 0) throw cakisma(KALITE_ISTASYONU_YOK);
  const hedef = g.hedefIstasyonId ?? b.hedefIstasyonId;
  if (hedef === null) throw cakisma('Parçanın gideceği kalite istasyonunu seçin.', { neden: 'kalite-istasyonu-secilmeli', istasyonlar: b.kaliteIstasyonlari } satisfies KaliteIstasyonuSecimi);
  if (!b.kaliteIstasyonlari.some((i) => i.id === hedef)) throw dogrulama('Seçilen istasyon kalite istasyonu değil ya da pasif.', 'hedefIstasyonId');
  const idler = await yolaCikar(db, { kayitId, lot: { lotNo: lot.uretimLotNo, uretimEmriId: lot.uretimEmriId }, pay: gidecek, hedefKonumId: await istasyonKonumuBul(db, hedef, 'hedefIstasyonId'), kisiId: k.id });
  const teslimler: TeslimHam[] = [];
  for (const id of idler) teslimler.push((await sorgular.teslimBul(db, id))!);
  return { teslimler: await teslimleriAdlandir(db, teslimler), yer: await yeri(db, kayitId), uyari };
}

// Alınan parça aynı işlemde kalite istasyonuna, oradan karantina alanına geçer. Çağıran teslimin satırını kilitlemiş, alma hakkını denetlemiştir.
export async function hataliTeslimAl(db: Db, k: Kullanici, t: TeslimHam, g: TeslimAlGovdesi): Promise<TeslimCevabi> {
  const kayitId = kaydi(t);
  await hataliKaydiKilitle(db, kayitId);
  const grup = await sorgular.hataliYoldakiTeslimler(db, kayitId);
  if (t.surum !== Number(g.surum) || !grup.some((x) => x.id === t.id)) throw cakisma('Teslim bu arada değişti; yenileyin.');
  const alinan = binde(g.alinan);
  if (alinan > binde(t.miktar)) throw dogrulama(FAZLA_ALINMAZ, 'alinan');
  if (grup.length > 1 && alinan !== binde(t.miktar)) throw dogrulama(PARCA_BUTUN, 'alinan');
  const lotId = await sorgular.karantinaLotuBul(db, kayitId);
  const lot = lotId === null ? null : await lotKilitle(db, lotId);
  const alan = await karantinaSec(db, k, g.karantinaKonumId === undefined ? undefined : Number(g.karantinaKonumId));
  const kalem = (x: TeslimHam, miktar: bigint): PayKalemi => ({ malzemeId: x.malzemeId, partiId: x.partiId!, konumId: x.kaynakKonumId, statuId: x.statuId, kalite: x.kaliteDurumu, miktar });
  const alinacak = grup.map((x) => ({ x, pay: kalem(x, x.id === t.id ? alinan : binde(x.miktar)) }));
  await siraliKilitle(db, ...alinacak.flatMap(({ x, pay }) => anahtarlar(pay, [x.hedefKonumId, alan])));
  for (const { x, pay } of alinacak) {
    const hareketId = await tasi(db, k.id, pay, x.uretimEmriId!, x.hedefKonumId, `Teslim ${x.no}`);
    const kapandi = await sorgular.teslimKapat(db, x.id, x.surum, { durum: 'teslim', alinan: bindenMetin(pay.miktar), redNedeni: null, hareketId, kisiId: k.id });
    if (kapandi === null) throw cakisma('Teslim bu arada değişti; yenileyin.');
    if (alan !== null) await tasi(db, k.id, { ...pay, konumId: x.hedefKonumId }, x.uretimEmriId!, alan, `${HATALI_KARANTINA} · ${x.no}`);
    await yoldaGoreviniKapat(db, x);
  }
  const alanAdi = (await sorgular.karantinaAlanlari(db)).find((a) => a.id === alan)?.ad ?? null;
  const kisi = (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
  await bildirimGonder(db, {
    tur: 'stok.teslim-alindi', kayitNo: t.no, baslik: `${t.no}: ${lot?.uretimLotNo ?? 'hatalı parça'} teslim alındı`.slice(0, 200),
    metin: `Hatalı parça ${alanAdi === null ? 'kalite istasyonunda' : `${alanAdi} alanında`}${alinan === binde(t.miktar) ? '' : ' (bir kısmı alındı)'}${kisi === null ? '' : `, alan ${kisi}`}.`,
    kisiler: [t.gonderenKisiId], haric: k.id, kaynakKimlik: t.no,
  });
  const kapananlar: TeslimHam[] = [];
  for (const x of [t, ...grup.filter((y) => y.id !== t.id)]) kapananlar.push((await sorgular.teslimBul(db, x.id))!);
  const [ilk, ...oteki] = await teslimleriAdlandir(db, kapananlar);
  return { teslim: ilk!, ...(oteki.length === 0 ? {} : { ekTeslimler: oteki }), ...(alan === null ? { uyari: KARANTINA_ALANI_YOK } : {}) };
}

// Aynı parçanın öteki girdilerinin yoldaki teslimleri; biri reddedilince ya da geri çekilince onunla aynı biçimde kapanır.
export async function hataliKardesleriKapat(db: Db, t: TeslimHam, k: { durum: 'red' | 'iptal'; redNedeni: string | null; kisiId: number }): Promise<void> {
  if (!hataliTeslimiMi(t)) return;
  for (const x of await sorgular.hataliYoldakiTeslimler(db, kaydi(t), true)) {
    if (x.id === t.id) continue;
    if (await sorgular.teslimKapat(db, x.id, x.surum, { ...k, alinan: null, hareketId: null }) !== null) await yoldaGoreviniKapat(db, x);
  }
}

// ---- Kalite kararı ve geri alma -----------------------------------------------------------------------------------------------------------
// Kayda bağlı bütün teslimler kimlik sırasıyla kilitlenir: aynı parçanın iki girdisini iki kişi birlikte alırsa biri ötekini bekler.
export const hataliTeslimleriniKilitle = async (db: Db, kayitId: number): Promise<void> => { await sorgular.hataliYoldakiTeslimler(db, kayitId, true); };
// Kalite parçayı almadan karar verdi: açık teslim kapanır, parça bulunduğu yerden ilerler. Kapananlar döner.
export async function acikHataliTeslimleriKapat(db: Db, kisiId: number, kayitId: number, not: string): Promise<TeslimHam[]> {
  const acik = await sorgular.hataliYoldakiTeslimler(db, kayitId, true);
  for (const t of acik) {
    if (await sorgular.teslimKapat(db, t.id, t.surum, { durum: 'iptal', alinan: null, redNedeni: null, hareketId: null, kisiId }) === null) throw cakisma('Parçanın teslimi bu arada değişti; yeniden deneyin.');
    await sorgular.teslimeNotYaz(db, t.id, not);
    await yoldaGoreviniKapat(db, t);
  }
  return acik;
}
// Kısmi kararda yoldaki parçalar iki lota bölündü: her lotun payı aynı yere, aynı gönderenle yeniden yola çıkar.
export async function hataliyiYenidenYolla(db: Db, kapanan: readonly TeslimHam[], kayitId: number, lot: { id: number; lotNo: string; uretimEmriId: number }): Promise<void> {
  const ilk = kapanan[0];
  if (ilk === undefined) return;
  const pay = (await duranPay(db, lot.id)).filter((p) => kapanan.some((t) => t.kaynakKonumId === p.konumId && t.malzemeId === p.malzemeId));
  if (pay.length > 0) await yolaCikar(db, { kayitId, lot, pay, hedefKonumId: ilk.hedefKonumId, kisiId: ilk.gonderenKisiId });
}
export async function hataliIptalEngeli(db: Db, kayitId: number): Promise<string | null> {
  if ((await sorgular.hataliYoldakiTeslimler(db, kayitId)).length > 0) return HATALI_YOLDA;
  const lotId = await sorgular.karantinaLotuBul(db, kayitId);
  if (lotId === null) return null;
  const kokenler = await sorgular.hataliPayiKokeni(db, lotId);
  const yerinde = (p: PayKalemi): boolean => kokenler.some((x) => x.malzemeId === p.malzemeId && x.statuId === p.statuId && x.konumId === p.konumId);
  return (await duranPay(db, lotId)).every(yerinde) ? null : HATALI_ALINDI;
}
