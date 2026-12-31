import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { HataliSonrakiYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import type { HataliGonderCevabi } from '#paylasilan/sozlesme/stok.ts';
import { istasyonlar } from '../../istasyonlar/disari.ts';
import { araAdimKokleri, type EmirAdimIstasyonu, emirAdimlari, emirlerinAdimIstasyonlari, emrinBirlesmisKollari, type HataliKaydiKarari, isEmriOzeti, type KararIlerletici, reworkGonderimineKilitle } from '../../uretim-emirleri/disari.ts';
import { kararTeslimKimligi, kalemAnahtari, type PayKalemi, sayimdanCikan } from '../hatali-pay-kurallar.ts';
import { adimdanSonraki, bindenMetin, eklenenAdiminKoku, eklenenAdimlarsiz } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ayrilaniReddet } from './ayrilan-reddi.ts';
import { duranPay, kaynakSatirlari, payiLotaTasi, payiYereTasi } from './hatali-pay.ts';
import { belgeNo, siraliKilitle, teslimYaz } from './ortak.ts';
import { istasyonKonumuBul, kapsamOku, teslimleriAdlandir, yerCoz } from './teslim.ts';
import { teslimYoldaBildir } from './teslim-komutlari.ts';
import { karantinaKarari, type KarantinaKarariIstegi, lotKilitle, lotuBol, lottaDuran, type KararParcasi } from './uretim-lotu.ts';

// 5349: karardan sonra parça bulunduğu yerden ilerler. Kararın sayımı parçayı hatalı adımın istasyonunda yazar; parça kalitedeyse stok satırı
// oraya döner, kabulde rotadaki sonraki istasyona teslim oradan açılır. Kilit sırası karardakidir: emir -> kök -> lot -> kök sayacı -> bakiye.
const KARARDAN_SONRA = 'Kalite kararından sonra';
const REWORK_DEGIL = 'Bu kaydın kararı rework değil; parça buradan gönderilmez.';
const REWORK_ISTASYONU_YOK = 'Rework adımının istasyonu seçilmedi; planlama seçince gönderilir.';
const REWORK_BITTI = 'Rework adımı kapandı; parça buradan gönderilmez.';
const REWORK_STOKSUZ = 'Rework lotunun stokta parçası yok; gönderilecek parça bulunamadı.';
const REWORK_YERINDE = 'Parça zaten rework istasyonunda.';
const parcaBulunamadi = (lotNo: string): string => `Kabul edilen parça ${lotNo} lotunda ayırt edilemedi; sonraki istasyona elle gönderin.`;

interface Duran { konumId: number; kalemler: PayKalemi[] }
type KararSonrasiIstegi = Pick<KarantinaKarariIstegi, 'hataliKaydiId' | 'kisiId' | 'adet' | 'karar'> & { parca: KararParcasi };

// Sayımdan çıkan parça, lotun istasyondaki satırlarından: önce kararın verdiği kalite.
async function cikanSatirlar(db: Db, lotId: number, g: KararSonrasiIstegi): Promise<PayKalemi[]> {
  const konumId = g.parca.istasyonKonumId;
  const cikan = sayimdanCikan(g.parca.donen, g.parca.once, await lottaDuran(db, lotId, konumId));
  const oncelik = g.karar === 'sartli_kabul' ? ['sartli', 'serbest'] : ['serbest', 'sartli'];
  const satirlar = (await kaynakSatirlari(db, lotId, konumId)).filter((b) => oncelik.includes(b.kaliteDurumu))
    .sort((a, b) => oncelik.indexOf(a.kaliteDurumu) - oncelik.indexOf(b.kaliteDurumu));
  const kalemler: PayKalemi[] = [];
  for (const k of cikan) {
    let kalan = k.miktar;
    for (const b of satirlar) {
      if (kalemAnahtari(b) !== kalemAnahtari(k) || kalan <= 0n || b.miktar <= 0n) continue;
      const miktar = b.miktar < kalan ? b.miktar : kalan;
      kalemler.push({ malzemeId: b.malzemeId, partiId: b.partiId, konumId, statuId: b.statuId, kalite: b.kaliteDurumu, miktar });
      kalan -= miktar;
    }
    if (kalan > 0n) return [];
  }
  return kalemler;
}

// Karar sayımından hemen sonra, kol katılmadan ve emir kapanmadan önce.
async function kabulParcasiniYerineKoy(db: Db, g: KararSonrasiIstegi): Promise<{ lotNo: string; duran: Duran[] }> {
  const lot = await sorgular.etkinRefakatPartisiBul(db, g.parca.kaynakId);
  if (lot === null || lot.uretimLotNo === null) return { lotNo: '', duran: [] };
  const kalemler = await cikanSatirlar(db, lot.id, g);
  return { lotNo: lot.uretimLotNo, duran: kalemler.length === 0 ? [] : await payiYereTasi(db, g.kisiId, { lotNo: lot.uretimLotNo, uretimEmriId: lot.uretimEmriId }, kalemler, g.parca.yerler, g.adet) };
}

type KabulYolu = Parameters<KararIlerletici['yolla']>[1];
// Kabul edilen parça hatalı adımı geçmiştir. Kolda birleşme ileri kaydıysa ondan sonraki adımlar kolun işidir; yoksa rota, hatalı adımın emrinde sürer.
async function sonrakiAdim(db: Db, y: KabulYolu): Promise<EmirAdimIstasyonu | null> {
  const idler = [...new Set([y.uretimEmriId, y.hedefEmirId])];
  const emirler = await emirlerinAdimIstasyonlari(db, idler);
  const kokler = new Map((await araAdimKokleri(db, idler)).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  if (y.hedefEmirId !== y.uretimEmriId) {
    const acik = new Set((await emirAdimlari(db, [y.hedefEmirId])).filter((a) => a.durum !== 'tamam' && a.durum !== 'iptal' && !kokler.has(a.isEmriId)).map((a) => a.isEmriId));
    const adim = [...emirler.get(y.hedefEmirId)?.adimlar ?? []].sort((a, b) => a.sira - b.sira).find((a) => acik.has(a.id));
    if (adim !== undefined) return adim;
  }
  const e = emirler.get(y.uretimEmriId);
  if (e === undefined) return null;
  // Hatalı adımı üst emirde kalan eklenmiş adım, kolun kendi rotasıdır.
  const burada = new Set(e.adimlar.map((a) => a.id));
  const eklenenler = new Map([...kokler].filter(([, kok]) => burada.has(kok)));
  const hatali = e.adimlar.find((a) => a.id === eklenenAdiminKoku(y.isEmriId, eklenenler));
  if (hatali === undefined) return null;
  const adimlar = eklenenAdimlarsiz(e.adimlar.map((a) => ({ id: a.id, sira: a.sira, opNo: a.opNo, istasyonId: a.istasyon?.id ?? null, statuId: null, ugramaz: a.ugramaz, onculler: a.onculler })), eklenenler);
  const sonraki = adimdanSonraki(adimlar, hatali.opNo);
  return sonraki === null ? e.birlesme : e.adimlar.find((a) => a.opNo === sonraki.opNo) ?? null;
}

async function yolaCikar(db: Db, g: { hataliKaydiId: number; kisiId: number; uretimEmriId: number; isEmriId: number | null; hedefKonumId: number; kalemler: readonly PayKalemi[]; lotNo: string }): Promise<number[]> {
  let sira = 1;
  while (await sorgular.teslimKaynaktan(db, kararTeslimKimligi(g.hataliKaydiId, sira, 1)) !== null) sira += 1;
  const idler: number[] = [];
  for (const [i, p] of g.kalemler.entries()) {
    const id = await teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi: kararTeslimKimligi(g.hataliKaydiId, sira, i + 1), malzemeId: p.malzemeId, miktar: bindenMetin(p.miktar), partiId: p.partiId,
      statuId: p.statuId, kaliteDurumu: p.kalite, kaynakKonumId: p.konumId, hedefKonumId: g.hedefKonumId, uretimEmriId: g.uretimEmriId, ...(g.isEmriId === null ? {} : { isEmriId: g.isEmriId }), istekId: null,
      aciklama: `${KARARDAN_SONRA} · ${g.lotNo}`.slice(0, 200), gonderenKisiId: g.kisiId,
    });
    if (id === null) throw cakisma('Parça bu arada gönderildi; yenileyin.');
    idler.push(id);
  }
  if (idler[0] !== undefined) await teslimYoldaBildir(db, g.kisiId, idler[0]);
  return idler;
}

// Parça lotun tamamı değilse, her kısmi teslimde olduğu gibi kendi lot numarasıyla gider; lotun kalanı yerinde ve gönderilebilir kalır.
// uretimEmriId: parçanın sürdüğü iş; lotunkinden başkaysa tamamı da bölünür.
interface GidenLot { lotNo: string; uretimEmriId: number; kalemler: PayKalemi[]; bolundu: boolean }
async function gidenLot(db: Db, kisiId: number, lotId: number, d: Duran, uretimEmriId: number): Promise<GidenLot> {
  const lot = (await lotKilitle(db, lotId))!;
  const giden = d.kalemler.reduce((t, k) => t + k.miktar, 0n);
  const tumu = (await lottaDuran(db, lotId, null)).filter((b) => b.miktar > 0n).reduce((t, b) => t + b.miktar, 0n);
  if (uretimEmriId === lot.uretimEmriId && tumu === giden && await sorgular.uretimLotuYoldakiTeslimi(db, lotId) === null) return { lotNo: lot.uretimLotNo!, uretimEmriId: lot.uretimEmriId, kalemler: d.kalemler, bolundu: false };
  const [ilk, ...oteki] = d.kalemler;
  await siraliKilitle(db, ...d.kalemler.map((k) => ({ malzemeId: k.malzemeId, konumId: k.konumId, partiId: k.partiId, statuId: k.statuId, kaliteDurumu: k.kalite })));
  const yeni = await lotuBol(db, kisiId, lot, { malzemeId: ilk!.malzemeId, partiId: ilk!.partiId, konumId: ilk!.konumId, statuId: ilk!.statuId, kalite: ilk!.kalite, miktar: ilk!.miktar }, uretimEmriId);
  if (oteki.length > 0) await payiLotaTasi(db, kisiId, { id: yeni.id, lotNo: yeni.lotNo, uretimEmriId }, oteki);
  return { lotNo: yeni.lotNo, uretimEmriId, kalemler: await duranPay(db, yeni.id), bolundu: true };
}

// Kol katıldıktan, kalkan adımlar silindikten sonra. Teslim açılamayan parça durduğu yerde kalır, nedeni döner.
async function kabulParcasiniYolla(db: Db, g: KararSonrasiIstegi, y: KabulYolu, d: { lotNo: string; duran: readonly Duran[] }): Promise<string | null> {
  if (d.duran.length === 0) return d.lotNo === '' || g.parca.kirmizi === true ? null : parcaBulunamadi(d.lotNo);
  const lot = (await sorgular.etkinRefakatPartisiBul(db, g.parca.kaynakId))!;
  const kalitede = d.duran.find((x) => x.konumId !== g.parca.istasyonKonumId);
  const yeri = kalitede === undefined ? null : (await sorgular.teslimUclari(db, [kalitede.konumId]))[0];
  const yerAdi = yeri == null ? 'istasyonda' : `${yeri.ad ?? yeri.kod} yerinde`;
  const s = await sonrakiAdim(db, y);
  if (s === null) return kalitede === undefined ? null : `Sırada adım yok; parça ${yerAdi}, depoya oradan teslim edin.`;
  const adimAdi = `OP ${String(s.opNo)} ${s.ad}`;
  const adimEmri = (await isEmriOzeti(db, s.id))!.uretimEmriId;
  // Kalan operasyonları kol yapacaksa parça onun lotuyla ilerler: üst işin lotu kolun sayımında geçmez, sayım parçayı kalitesiyle bulamaz.
  // Malzemesi bölünmeden verilen partide lot üst işte kalır; şartlı parçanın kalitesi orada da kaybolurdu.
  // İşe katılmış partinin lotu işte de sayılır; parça onda kalır. Süren partide bulunan parça ise partiyi beklemeden katıldığı işte sayılır, onun lotuna geçer.
  const katilmamis = async (is: number): Promise<boolean> => !(await emrinBirlesmisKollari(db, is)).includes(lot.uretimEmriId);
  const kolunLotu = adimEmri !== lot.uretimEmriId && (adimEmri === y.hedefEmirId || (adimEmri !== y.uretimEmriId && await katilmamis(adimEmri))
    || (g.karar === 'sartli_kabul' && y.uretimEmriId !== lot.uretimEmriId && await katilmamis(y.uretimEmriId)));
  const gidenler: { duran: Duran; giden: GidenLot | null }[] = [];
  for (const x of d.duran) gidenler.push({ duran: x, giden: kolunLotu ? await gidenLot(db, g.kisiId, lot.id, x, adimEmri) : null });
  const kartlar = gidenler.flatMap((x) => (x.giden === null ? [] : [x.giden.lotNo]));
  const ileti = (...neden: string[]): string | null => [...neden, ...(kartlar.length === 0 ? [] : [`lot ${kartlar.join(', ')} kartı basılsın`])].join(' · ') || null;
  if (s.istasyon === null) {
    const fason = (await emirAdimlari(db, [adimEmri])).find((a) => a.isEmriId === s.id)?.fason === true;
    return ileti(fason ? `Sıradaki adım ${adimAdi} fason; parça ${yerAdi} bekliyor.` : `Sıradaki adımın (${adimAdi}) istasyonu seçilmedi; parça ${yerAdi} bekliyor.`);
  }
  const ist = (await istasyonlar(db, { pasiflerDahil: true })).find((i) => i.id === s.istasyon!.id);
  if (ist?.aktif !== true) return ileti(`Sıradaki adımın (${adimAdi}) istasyonu pasif; parça ${yerAdi} bekliyor.`);
  const hedefKonumId = await istasyonKonumuBul(db, ist.id, 'istasyonId');
  for (const x of gidenler) {
    if (x.duran.konumId === hedefKonumId) continue;
    const giden = x.giden ?? await gidenLot(db, g.kisiId, lot.id, x.duran, lot.uretimEmriId);
    await yolaCikar(db, { hataliKaydiId: g.hataliKaydiId, kisiId: g.kisiId, uretimEmriId: giden.uretimEmriId, isEmriId: adimEmri === giden.uretimEmriId ? s.id : null, hedefKonumId, kalemler: giden.kalemler, lotNo: giden.lotNo });
    if (x.giden === null && giden.bolundu) kartlar.push(giden.lotNo);
  }
  return ileti();
}

async function hurdaAlaninaGotur(db: Db): Promise<string> {
  const alan = await sorgular.hurdaAlani(db);
  return alan === null ? 'Hurda alanı tanımlı değil; parçayı sağlamlardan ayırın.' : `Parçayı hurda alanına götürün (${alan}).`;
}

// Kalite kararı ve ardından parçayı ilerletecek adımlar; adımları, sayımı yazan karar sırasıyla çağırır.
export async function karantinaKarariVeIlerleme(db: Db, g: KarantinaKarariIstegi): Promise<Omit<Awaited<ReturnType<typeof karantinaKarari>>, 'parca'> & { ilerlet: KararIlerletici | null }> {
  const { parca, ...karar } = await karantinaKarari(db, g);
  const istasyonId = g.parcaninAdimi?.istasyonId ?? null;
  const bulunamayan = g.karar !== 'red' || g.parcaninAdimi === undefined || istasyonId === null ? null : await ayrilaniReddet(db, {
    kisiId: g.kisiId, hataliKaydiId: g.hataliKaydiId, uretimEmriId: g.uretimEmriId, hedefEmirId: g.hedefEmirId ?? g.uretimEmriId, isEmriId: g.parcaninAdimi.isEmriId, istasyonId, adet: g.adet, kaynakLotId: karar.kaynak?.id ?? null, ...(g.ilkKayitId === undefined ? {} : { ilkKayitId: g.ilkKayitId }),
  });
  const sonuc = { ...karar, uyari: [karar.uyari, bulunamayan].filter((u) => u !== null).join(' ') || null };
  if (parca === null) return { ...sonuc, ilerlet: null };
  const istek: KararSonrasiIstegi = { hataliKaydiId: g.hataliKaydiId, kisiId: g.kisiId, adet: g.adet, karar: g.karar, parca };
  let duran: Awaited<ReturnType<typeof kabulParcasiniYerineKoy>> = { lotNo: '', duran: [] };
  return {
    ...sonuc,
    ilerlet: {
      yerineKoy: async (d) => { duran = await kabulParcasiniYerineKoy(d, istek); },
      yolla: (d, y) => kabulParcasiniYolla(d, istek, y, duran),
      hurdaya: hurdaAlaninaGotur,
    },
  };
}

// Rework adımı istasyonsuz doğar: parçayı, planlama istasyonu seçince kalite ya da operatör gönderir. İkinci basış aynı teslimi görür.
export async function reworkeGonder(db: Db, k: Kullanici, kayitId: number): Promise<HataliGonderCevabi> {
  const b = await reworkGonderimineKilitle(db, kayitId);
  if (b.karar !== 'rework' || b.rework === null) throw cakisma(REWORK_DEGIL);
  const lotId = await sorgular.reworkLotuBul(db, kayitId);
  const lot = lotId === null ? null : await lotKilitle(db, lotId);
  if (lot === null || lot.uretimLotNo === null || lot.durum !== 'acik') throw cakisma(REWORK_STOKSUZ);
  const cevap = async (teslimler: sorgular.TeslimHam[]): Promise<HataliGonderCevabi> => ({ teslimler: await teslimleriAdlandir(db, teslimler), sonraki: (await hataliSonrakiYerleri(db, [b])).get(kayitId) ?? null });
  const yoldaki = await sorgular.kararYoldakiTeslimler(db, kayitId, lot.id);
  if (yoldaki.length > 0) return cevap(yoldaki);
  if (b.rework.durum === 'tamam' || b.rework.durum === 'iptal') throw cakisma(REWORK_BITTI);
  if (b.rework.istasyonId === null) throw cakisma(REWORK_ISTASYONU_YOK);
  const hedefKonumId = await istasyonKonumuBul(db, b.rework.istasyonId, 'istasyonId');
  const pay = await duranPay(db, lot.id);
  if (pay.length === 0) throw cakisma(REWORK_STOKSUZ);
  const giden = pay.filter((p) => p.konumId !== hedefKonumId);
  if (giden.length === 0) throw cakisma(REWORK_YERINDE);
  // Kararı verebilen parçayı da gönderir; ötekiler yalnız kendi kapsamındaki istasyondan.
  if (!islemVarMi(k, 'kalite-merkezi.onayla')) {
    for (const u of await sorgular.teslimUclari(db, [...new Set(giden.map((p) => p.konumId))])) {
      if (u.istasyonId !== null) await yerCoz(db, k, { istasyonId: u.istasyonId }, 'kayitId', true, await kapsamOku(db, k.id));
    }
  }
  await siraliKilitle(db, ...giden.map((p) => ({ malzemeId: p.malzemeId, konumId: p.konumId, partiId: p.partiId, statuId: p.statuId, kaliteDurumu: p.kalite })));
  if (await sorgular.uretimLotuYoldakiTeslimi(db, lot.id) !== null) throw cakisma(`${lot.uretimLotNo} yolda; önce alınsın ya da geri çekilsin.`);
  const idler = await yolaCikar(db, { hataliKaydiId: kayitId, kisiId: k.id, uretimEmriId: lot.uretimEmriId, isEmriId: b.rework.uretimEmriId === lot.uretimEmriId ? b.rework.isEmriId : null, hedefKonumId, kalemler: giden, lotNo: lot.uretimLotNo });
  const teslimler: sorgular.TeslimHam[] = [];
  for (const id of idler) teslimler.push((await sorgular.teslimBul(db, id))!);
  return cevap(teslimler);
}

// Kararlı kayıtta parçanın sonraki yeri. Kabulde yalnız kararın açtığı teslim okunur: ondan sonra parça sağlamların yolundadır.
export async function hataliSonrakiYerleri(db: Db, kayitlar: readonly HataliKaydiKarari[]): Promise<Map<number, HataliSonrakiYeri>> {
  const sonuc = new Map<number, HataliSonrakiYeri>();
  const kararli = kayitlar.filter((x) => x.karar !== null && x.karar !== 'hurda');
  if (kararli.length === 0) return sonuc;
  const satirlar = await sorgular.kararSonrasiYerler(db, kararli.map((x) => x.kayitId));
  if (satirlar.length === 0) return sonuc;
  const ist = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.ad]));
  const ad = (istasyonId: number | null, konumAd: string | null): string | null => (istasyonId === null ? null : ist.get(istasyonId)) ?? konumAd;
  for (const x of kararli) {
    const r = satirlar.find((s) => s.kayitId === x.kayitId);
    if (r === undefined) continue;
    const yer = ad(r.istasyonId, r.konumAd);
    const hedef = ad(r.hedefIstasyonId, r.hedefAd);
    const islenecek = x.karar === 'rework' && x.rework !== null && x.rework.istasyonId !== null && x.rework.istasyonId === r.istasyonId && x.rework.durum !== 'tamam' && x.rework.durum !== 'iptal' ? { islenecekIstasyonId: r.istasyonId } : {};
    const bozuldu = x.karar === 'red' && r.reddiBozuldu ? { reddiBozuldu: true } : {};
    if (r.teslimDurumu === 'yolda') sonuc.set(x.kayitId, { durum: 'yolda', yer: ad(r.kaynakIstasyonId, r.kaynakAd), hedef, teslimNo: r.teslimNo, ...(r.teslimId === null ? {} : { teslimId: r.teslimId }), ...bozuldu });
    else if (x.karar === 'red') { if (yer !== null) sonuc.set(x.kayitId, { durum: 'red', yer, hedef: null, teslimNo: null, ...bozuldu }); }
    else if (r.teslimDurumu === 'teslim') sonuc.set(x.kayitId, { durum: 'ulasti', yer: null, hedef, teslimNo: r.teslimNo, ...islenecek });
    else if (x.karar === 'rework' && x.rework !== null && yer !== null && x.rework.durum !== 'tamam' && x.rework.durum !== 'iptal') {
      const { istasyonId, fason } = x.rework;
      if (istasyonId === null) sonuc.set(x.kayitId, { durum: fason ? 'fason' : 'istasyon-bekliyor', yer, hedef: null, teslimNo: null });
      else sonuc.set(x.kayitId, { durum: istasyonId === r.istasyonId ? 'ulasti' : 'gonderilebilir', yer: istasyonId === r.istasyonId ? null : yer, hedef: ist.get(istasyonId) ?? null, teslimNo: null, ...islenecek });
    }
  }
  return sonuc;
}
