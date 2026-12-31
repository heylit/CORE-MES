import { type Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { cakisma, dogrulama, gecersiz } from '#cekirdek/hata.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { rotaKontrollu } from '#paylasilan/fason-kontrol.ts';
import type {
  FasonAktarimGovdesi,
  FasonIsleriCevabi,
  KaliteDurumu,
  MalKabulKomutu,
} from '#paylasilan/sozlesme/stok.ts';
import { KALITE_DURUMLARI } from '#paylasilan/sozlesme/stok.ts';
import {
  type DepoCikisCevabi,
  type DepoCikisGovdesi,
  type DepoSevkCevabi,
  type DepoSevkSatiri,
} from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikSevkFaturaNolari } from '../../finans/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { sevkEdilecekKalemler } from '../../siparisler/disari.ts';
import {
  acikUrunSevkliEmirler,
  alimKabulDenetimi,
  depoBekleyenleri,
  depoCikisiYaz,
  depoCikisiniGeriAl,
  depoKabuluYaz,
  depoKalemiAl,
  geriAlinanGidisAdedi,
  hareketsizFasonAdimi,
  kalemlerinSatirlariniKilitle,
  ortakIrsaliyeUyarisi,
  siparisKalemininMalzemesi,
  urunKalemininEmri,
} from '../../sevkiyat/disari.ts';
import type {
  DepoKalemi,
  FasonSevkiOlayi,
  UrunSevkSatiri,
  UrunSevkiOlayi,
} from '../../sevkiyat/disari.ts';
import {
  bolunmeAilesi,
  dogrudanSevkHedefi,
  emirAdimlari,
  emirDurumlari,
  emirNolari,
  emriStoktanOnceKilitle,
  fasonAktarimiKaydet,
  fasonDonusAcigi,
  fasonDonusuKaydet,
  fasonEmirleriniKilitle,
  fasonEmriniKilitle,
  fasonFirmadaki,
  fasonGidisiDogrudan,
  fasonHareketiOzeti,
  fasonIsEmirleri,
  fasonYoluOku,
  firmadakiMuayeneler,
  firmadaYetmez,
  isEmriOzeti,
  isEmriOzetleri,
  sevkIcinEmriKilitle,
  uretimEmriOzeti,
  donmemisParcaHali, fasonParcaHalleri,
} from '../../uretim-emirleri/disari.ts';
import type {
  FasonFirmasiSecildiOlayi,
  FasonGidisiDuzeltildiOlayi,
  FasonHareketiOlayi,
} from '../../uretim-emirleri/disari.ts';
import { bildirimGonder } from '../../bildirim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { fasonDonusEpostasi } from '../mal-kabul-epostasi-kurallar.ts';
import { numuneyiUygunsuzluktanReddet } from './uygunsuzluktan-red.ts';
import {
  BIRLESTIRME_AKTARILMAZ,
  BIRLESTIRME_DOGRUDAN_SEVK,
  DOGRUDAN_SEVK_EKSIK,
  DOGRUDAN_SEVK_GKK,
  DOGRUDAN_SEVK_HEDEF_YOK,
  FASON_ALANI,
  FASON_DONUS_HEPSI_DONDU,
  FASON_GKK_GOREVI,
  FASON_OLCEK,
  type FasonDonusPayi,
  RAFA_HEDEF_TURLERI,
  adetMiktari,
  adetleSayilirMi,
  binde,
  bindenMetin,
  birimTopla,
  hamDonusYerleri,
  malzemesiDondu,
  birlestirmeEksikDal,
  kotuParcaGitmez,
  dalYolu,
  dalliMalzemesizDonus,
  fasonDonusParcaGitmedi,
  gidisiGeriAlinmis,
  fasonDonusPayi,
  fasonGkkKaynagi,
  fasonRedDondu,
  fasondaRedVar,
  faturaliSevkEngeli,
  firmadanCikan,
  gelenBirimi,
  gidisGeriMiktari,
  gidisLotKalanlari,
  kaliteSirasi,
  karantinaYokIletisi,
  kayipMiktari,
  parcaOncekileri,
  parcasiYok,
  planPayi,
  sevkAciklamasi,
  sevkAdediBinde,
  sevkKaynaklariSec,
  stoklanirMi,
  tamAdetSayisi,
  tasinanAdet,
  uretimGirisiKesirEngeli,
  urunSevkAdimlari,
  yuvarlamaPayi,
  RET_FIRMADA_YOK, firmadaRetYetmez, yalnizHasarYazildi, fasonAdedi,
  DONUSTE_DUSULEN, FIRMA_SECILDI, FIRMASIZ_DONUS_TABLODAN, FIRMASIZ_FASON_YERI,
  SIPARIS_BASKA_LOT,
} from '../kurallar.ts';
import type { FasonKaynakYerleri, ReceteGirdisi, SevkBakiyesi, UretimAdimPlani } from '../kurallar.ts';
import { NUMUNE_REDDI } from '../red-paylari-kurallar.ts';
import { ustLotlariniKilitle, ustLotundaMi, ustLotundanAl } from './bolunen-lot.ts';
import * as sorgular from '../sorgular.ts';
import { uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { baskasininMalindanUyarisi, firmayaCikacaklar, firmayaVerDenetle, girdiMaliUyarisi } from './musteri-mali.ts';
import { ilerleyinceEksiyiKapat, ustunArtani } from './eksi-kapat.ts';
import { baskasininArtani } from './artan-kapisi.ts';
import { siparisAyirmasiniTeslimEt, siparisAyirmaTesliminiGeriAl } from './kontrol.ts';
import { anaDepo, karantinaEksigiNedeni } from './depo.ts';
import { dusumDenetle, kaliteDegistir, tersCevir } from './hareket.ts';
import { geriDonenLotuKilitle, geriDoneniAyir } from './geri-donen.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import * as adimOkumasi from './adim-okumasi.ts';
import {
  aktifKonum,
  bakiyeDegistir,
  belgeNo,
  hareket,
  kilitliEksik,
  kilitliOlan,
  korumali,
  siraliKilitle,
  teslimYaz,
  uretimPartisi,
  akistan,
} from './ortak.ts';
import { ailedenOrtulen, emrinOrtuluPayi } from './rezerv-emri.ts';
import {
  FASON_KALITELERI,
  type FasonAdimi,
  fasonPartiEmirleri,
  fasonUrunSatirlari,
  fasonYariSatirlari,
  fazlaninUstleri,
  firmadakiPay,
  firmadakiYariSatirlari,
  kendiEmirleri,
} from './fason-payi.ts';
import {
  type ElleStogu,
  elleHavuzunuOnceKilitle,
  ustEmirleri,
  elleyiStogaGecir,
  gidisEksisiniElledenTamamla,
  fasonaElleVerilen,
} from './elle-payi.ts';
import { elleTamamlama } from '../elle-payi-kurallar.ts';
import {
  emirsizDonusSevkSatirlari,
  emirsizFasonCikisi,
  emirsizFasonCikisiniGeriAl,
} from './emirsiz-fason.ts';
import { depoIstasyonlari } from './rafa.ts';
import { sartliPaylari } from './sartli-pay.ts';
import { fasonPayiyla } from './fason-korumasi.ts';
import { gidisinAyirdiginiBirak, hammaddeyiGonder, ilkAdimMalzemeleri } from './fason-hammadde.ts';
import { gidebilecekUrun, malzemesizIs, malzemesizParcayiAc } from './malzemesiz-fason.ts';
import { basindanAl, dusulmemisGiris, firmayaTasi, malzemeSorusu, malzemeyiSec, malzemeyiSor, type MalzemeSorusu } from './fason-malzemesi.ts';
import { elleMahsubu } from './elle-sayimi.ts';
import type { GirdiSatiri } from './yazim-tipleri.ts';
import { fasonDonusuKaydi, numuneKaydi, type TutanKaydi, tutmaHareketiniYaz } from './tutan.ts';
import { adimRotaYerleri, birakilanYerler } from './rota-yeri.ts';
import { istasyonKonumuBul } from './teslim.ts';
import {
  acikRezerveler,
  adimBilgileri,
  adimBilgisi,
  adimCiktisi,
  adimHedefleri,
  adimPlaniKur,
  adimStatusu,
  adimTasinani,
  adimlariHazirla,
  dalliTasima,
  rezerveDegistir,
  statuTasi,
  teslimiKapat,
  uretimAdiminiYaz,
  ustPayiniGecir,
  yoldaGoreviniKapat,
} from './uretim.ts';

// ---- Numune teslimi (karar 115 a, 125 a) -----------------------------------------------------------------------------------------
// Operatörün kaliteye gönderdiği numune, adımın bir adetlik parçasıdır: ara adımda taşınan malzeme adım statüsüyle, son adımda ya da
// çıktılı adımda çıktının kendisi. Parça istasyondan "Kalite numune" adlı kutuya teslim edilir; ara alan kutusunda bırakınca kapanır.
// Teslim numuneyi durdurmaz: kutu ya da parça yoksa stok yazılmaz, neden döner (stok sonradan düzeltilir, karar 110 b ile aynı yön).
// isEmriId null: rotasız emir; numune emrin ürünüdür (adımsız emrin sağlam sayımı gibi statüsüz).
// 564 1 b: numune kalite istasyonuna gönderiliyorsa (`hedefIstasyonId`) teslim yolda kalır, kalite "Teslim al" ile alır (Teslim et ile aynı yol);
// hedef yoksa eski davranış: "Kalite numune" kutusu.
export interface NumuneTeslimi { uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; adet: number; kaynakKimligi: string; hedefIstasyonId?: number | null }
export type NumuneTeslimSonucu = { teslim: { id: number; no: string } } | { atlandi: string };
const NUMUNE_KUTUSU = 'Kalite numune';
// miktari: adedin stoktaki karşılığı.
export interface AdimParcasi { malzemeId: number; statuId: number | null; miktari: (adet: bigint) => bigint }
// Baştaki malzemesiz operasyonun parçası stokta yoktur, null döner.
export async function adimParcasiBirimi(db: Db, uretimEmriId: number, isEmriId: number | null): Promise<AdimParcasi | null> {
  const adediKadar = (adet: bigint): bigint => adet;
  const emir = await adimOkumasi.emirOzeti(db, uretimEmriId);
  if (!emir || emir.malzemeNo === null) return null;
  const malzemeNo = emir.malzemeNo;
  const urunTuru = await adimOkumasi.kartTuru(db, malzemeNo);
  if (urunTuru !== 'mamul' && urunTuru !== 'yarimamul') return null;
  if (isEmriId === null) return { malzemeId: malzemeNo, statuId: null, miktari: adediKadar };
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
  const { tasinan: siradan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  // Dallı rotada taşınan, emrin ilk girdisi değil adımın kendi dalınınkidir.
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  const tasinan = dalli === null ? siradan : dalli.tasinan;
  // Taşınansız rotada son adımın ürünü adım statüsüyle girer (uretimSayimiYansit'in eski yolu); taşınanlıda statüsüz.
  if (bilgi.sonAdim) return { malzemeId: malzemeNo, statuId: tasinan === null ? statuId : null, miktari: adediKadar };
  const ara = await cikti(bilgi.opNo);
  if (ara !== null) return { malzemeId: ara, statuId: null, miktari: adediKadar };
  if (tasinan === null || parcasiYok(bilgi) || !stoklanirMi(await adimOkumasi.kartTuru(db, tasinan.malzemeNo))) return null;
  return { malzemeId: tasinan.malzemeNo, statuId, miktari: (adet) => adetMiktari(adet, tasinan.miktar, tasinan.bolen) };
}
export async function adimParcasi(db: Db, uretimEmriId: number, isEmriId: number | null, adet: bigint): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint } | null> {
  const b = await adimParcasiBirimi(db, uretimEmriId, isEmriId);
  return b === null ? null : { malzemeId: b.malzemeId, statuId: b.statuId, miktar: b.miktari(adet) };
}
async function numuneKutusu(db: Db): Promise<{ id: number; tur: string } | { atlandi: string }> {
  const ad = (x: string) => x.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
  const kutular = (await sorgular.adiGecenKonumlar(db, 'numune')).filter((k) => ad(k.ad) === ad(NUMUNE_KUTUSU));
  if (kutular.length === 0) return { atlandi: `Fabrika Haritası'nda "${NUMUNE_KUTUSU}" kutusu yok; numunenin teslimi stoğa yazılmadı.` };
  if (kutular.length > 1) return { atlandi: `"${NUMUNE_KUTUSU}" adlı birden çok kutu var (${kutular.map((k) => k.kod).join(', ')}); numunenin teslimi stoğa yazılmadı.` };
  return kutular[0]!;
}
export async function numuneTeslimi(db: Db, g: NumuneTeslimi): Promise<NumuneTeslimSonucu> {
  const kaynakKimligi = `numune:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (onceki) return { teslim: { id: onceki.id, no: onceki.no } };
  if (g.hedefIstasyonId === g.istasyonId) return { atlandi: 'Numune kendi istasyonuna gönderilemez; numunenin teslimi stoğa yazılmadı.' };
  const kutu = g.hedefIstasyonId != null ? { id: await istasyonKonumuBul(db, g.hedefIstasyonId, 'hedefIstasyonId'), tur: 'istasyon' } : await numuneKutusu(db);
  if ('atlandi' in kutu) return kutu;
  const kaynak = await sorgular.istasyonKonumu(db, g.istasyonId);
  const parca = await adimParcasi(db, g.uretimEmriId, g.isEmriId, binde(String(g.adet)));
  if (kaynak === null || parca === null) return { atlandi: 'Bu adımın parçası stokta izlenmiyor; numunenin teslimi stoğa yazılmadı.' };
  const id = await korumali(async () => {
    // Başka bitmiş işin artanı onaysız numune olmaz (4985); ayrılan kilidi altında okunur, aynı anda verilen onayla çakışmaz.
    await sorgular.rezerveKilidi(db, parca.malzemeId);
    const artan = await baskasininArtani(db, parca.malzemeId, parca.statuId, g.uretimEmriId);
    const yer = (await uretimGirdiKaynaklari(db, parca.malzemeId, parca.statuId, kaynak, g.uretimEmriId))
      .find((x) => x.konumId === kaynak && binde(x.serbest) - artan({ ...x, kaliteDurumu: 'serbest' }) >= parca.miktar);
    if (!yer) return null;
    const emir = await uretimEmriOzeti(db, g.uretimEmriId);
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId: parca.malzemeId, miktar: bindenMetin(parca.miktar), partiId: yer.partiId,
      statuId: parca.statuId, kaliteDurumu: 'serbest', kaynakKonumId: kaynak, hedefKonumId: kutu.id, uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, istekId: null,
      aciklama: `Numune · emir ${emir?.emirNo ?? String(g.uretimEmriId)}`, gonderenKisiId: g.kisiId,
    });
  });
  const t = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (t === null) return { atlandi: 'İstasyonda numunelik parça yok; numunenin teslimi stoğa yazılmadı.' };
  if (id !== null && kutu.tur === 'ara_alan') await teslimiKapat(db, g.kisiId, (await sorgular.teslimBul(db, t.id, true))!, t.miktar, t.surum, 'miktar');
  return { teslim: { id: t.id, no: t.no } };
}

// ---- Numune kararı (2131-3 a) ---------------------------------------------------------------------------------------------------
// Kaliteye giden numunenin kararı parçaya yansır: onay ve sapmada parça hatta döner (geldiği istasyona yolda teslim; hat "Teslim al" ile
// alır), retde bulunduğu yerde red kalitesine geçer (parça yerinde kalır, 135). Teslimi hâlâ yoldaysa: onayda teslim iptal olur, parça
// istasyondan hiç çıkmamış sayılır; retde kalite almış sayılır (karar ölçülmüş parçaya verilir). Karar numuneyi durdurmaz: teslimi olmayan,
// reddedilmiş ya da iptal edilmiş numunede ya da parça yerinde değilse stok yazılmaz, neden döner. Aynı numunenin ikinci yansıması
// ikinci dönüş ya da ikinci ret yazmaz: dönüş teslimi kaynak kimliğiyle tektir, ret teslimin notuyla işaretlenir.
export interface NumuneKarariYansimasi { kaynakKimligi: string; karar: 'onay' | 'ret' | 'sapma'; kisiId: number }
export type NumuneKarariSonucu = { donus: { id: number; no: string } } | { iptal: { id: number; no: string } } | { red: string } | { atlandi: string };
const NUMUNE_RED_NOTU = 'Numune reddedildi';
export async function numuneKarariYansit(db: Db, g: NumuneKarariYansimasi): Promise<NumuneKarariSonucu> {
  const kaynakKimligi = `numune:${g.kaynakKimligi}`.slice(0, 120);
  let t = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (t === null) return { atlandi: 'Numunenin stok teslimi yok; karar stoğa yazılmadı.' };
  if (t.durum === 'red' || t.durum === 'iptal') return { atlandi: 'Numunenin teslimi kapanmış (reddedildi ya da iptal); karar stoğa yazılmadı.' };
  if (t.durum === 'yolda' && g.karar !== 'ret') {
    const kapanan = await sorgular.teslimKapat(db, t.id, t.surum, { durum: 'iptal', alinan: null, redNedeni: null, hareketId: null, kisiId: g.kisiId });
    if (kapanan === null) throw cakisma('Numunenin teslimi bu arada değişti; yeniden deneyin.');
    await yoldaGoreviniKapat(db, t);
    await sorgular.teslimeNotYaz(db, t.id, 'Numune onaylandı; parça istasyonda kaldı');
    if (t.partiId !== null && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, g.kisiId, t.uretimEmriId, t.malzemeId);
    return { iptal: { id: t.id, no: t.no } };
  }
  if (t.durum === 'yolda') {
    await teslimiKapat(db, g.kisiId, t, t.miktar, t.surum, 'miktar');
    t = (await sorgular.teslimBul(db, t.id))!;
  }
  const miktar = binde(t.alinan ?? t.miktar);
  const emir = t.uretimEmriId === null ? null : await uretimEmriOzeti(db, t.uretimEmriId);
  const emirNo = emir?.emirNo ?? (t.uretimEmriId === null ? '' : String(t.uretimEmriId));
  if (g.karar === 'ret') {
    if ((t.aciklama ?? '').startsWith(NUMUNE_RED_NOTU)) return { red: bindenMetin(0n) };
    const gecen = await korumali(async () => {
      await siraliKilitle(db, ...(['serbest', 'red'] as const).map((kaliteDurumu) => ({ malzemeId: t.malzemeId, konumId: t.hedefKonumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu })));
      const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, 'serbest');
      const yolda = binde(await sorgular.yoldaAyrilan(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, 'serbest'));
      const bos = binde(b?.miktar ?? '0') - yolda;
      const m = bos <= 0n ? 0n : bos < miktar ? bos : miktar;
      const ret = { malzemeId: t.malzemeId, uretimEmriId: t.uretimEmriId, aciklama: `${NUMUNE_REDDI} · teslim ${t.no}${emirNo === '' ? '' : ` · emir ${emirNo}`}`, tutan: numuneKaydi(t.no) };
      if (m > 0n) {
        const hareketId = await kaliteDegistir(db, g.kisiId, { malzemeId: ret.malzemeId, uretimEmriId: ret.uretimEmriId, aciklama: ret.aciklama, konumId: t.hedefKonumId, partiId: t.partiId, statuId: t.statuId, kaynak: 'serbest', hedef: 'red', miktar: m });
        await tutmaHareketiniYaz(db, { ...ret.tutan, olay: 'tut', hareketId, kisiId: g.kisiId });
      }
      return m + await numuneyiUygunsuzluktanReddet(db, g.kisiId, t, miktar - m, ret);
    });
    if (gecen === 0n) return { atlandi: 'Numunenin parçası teslim edildiği yerde serbest değil; ret stoğa yazılmadı.' };
    await sorgular.teslimeNotYaz(db, t.id, NUMUNE_RED_NOTU);
    return { red: bindenMetin(gecen) };
  }
  const donusKimligi = `numune-donus:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, donusKimligi);
  if (onceki !== null) return { donus: { id: onceki.id, no: onceki.no } };
  const id = await korumali(async () => {
    const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, 'serbest');
    const yolda = binde(await sorgular.yoldaAyrilan(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, 'serbest'));
    if (binde(b?.miktar ?? '0') - yolda < miktar) return null;
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi: donusKimligi, malzemeId: t.malzemeId, miktar: bindenMetin(miktar), partiId: t.partiId,
      statuId: t.statuId, kaliteDurumu: 'serbest', kaynakKonumId: t.hedefKonumId, hedefKonumId: t.kaynakKonumId, uretimEmriId: t.uretimEmriId, istekId: null,
      aciklama: `Numune dönüşü · ${g.karar === 'sapma' ? 'sapma' : 'onay'}${emirNo === '' ? '' : ` · emir ${emirNo}`}`, gonderenKisiId: g.kisiId,
    });
  });
  const donus = await sorgular.teslimKaynaktan(db, donusKimligi);
  if (id === null && donus === null) return { atlandi: 'Numunenin parçası teslim edildiği yerde serbest değil; dönüş stoğa yazılmadı.' };
  return { donus: { id: donus!.id, no: donus!.no } };
}

// ---- Fasona gönderim (kart #1310, iki adım) ------------------------------------------------------------------------------------
// Gönderimde parça önceki adımın istasyonundan firmanın "Yolda" konumuna geçer; sevkiyat işi tamamlanınca firmanın fason konumuna.
// Sağlam dönüşü mal kabul alır (giden fason konumundan düşer); Dış operasyonlardaki dönüş yalnız hurdayı firmadan düşer. Kalan
// parça firmada görünür; fason işi kapanmış emrin firmada kalanı iş kutusunda "eksik" uyarısıdır.
// Firması seçilmemiş fasonun yolu yoktur: giden parça tek firmasız konumda durur, firma seçilince firmanın fason konumuna geçer.
export async function firmaKonumuBul(db: Db, firmaId: number | null, tur: 'yolda' | 'fason'): Promise<number> {
  if (firmaId === null) return firmasizFasonKonumuBul(db);
  const varOlan = await sorgular.firmaKonumu(db, firmaId, tur);
  if (varOlan !== null) return varOlan;
  const firma = (await firmaAdlari(db, [firmaId])).get(firmaId) ?? `Firma ${String(firmaId)}`;
  const ad = (tur === 'yolda' ? `Yolda · ${firma}` : firma).slice(0, 60);
  const depoId = await anaDepo(db);
  const onek = `${tur === 'yolda' ? 'YLD' : 'FSN'}-${String(firmaId)}`;
  // Kod elle açılmış bir konumla çakışırsa sonraki ek denenir; eşzamanlı açılışta öteki işlemin konumu kullanılır.
  for (let ek = 0; ; ek += 1) {
    const id = await sorgular.firmaKonumuAc(db, { depoId, kod: ek === 0 ? onek : `${onek}-${String(ek)}`, ad, firmaId, tur });
    if (id !== null) return id;
    const acilan = await sorgular.firmaKonumu(db, firmaId, tur);
    if (acilan !== null) return acilan;
  }
}

async function firmasizFasonKonumuBul(db: Db): Promise<number> {
  const varOlan = await sorgular.firmasizFasonKonumu(db);
  if (varOlan !== null) return varOlan;
  const depoId = await anaDepo(db);
  for (let ek = 0; ; ek += 1) {
    const id = await sorgular.firmasizFasonKonumuAc(db, { depoId, kod: ek === 0 ? 'FSN-SECILMEDI' : `FSN-SECILMEDI-${String(ek)}`, ad: FIRMASIZ_FASON_YERI })
      ?? await sorgular.firmasizFasonKonumu(db);
    if (id !== null) return id;
  }
}

// Emrin partisinden (statüsü korunarak) en eskiden başlayıp en çok `miktar` taşır; yolda teslime ayrılan dokunulmaz. Taşınan döner:
// konumda yeterli parça yoksa olan taşınır, gönderim reddedilmez (sayım eksik girilmiş olabilir).
async function emirParcasiniTasi(db: Db, kisiId: number, d: FasonAdimi & { malzemeId: number; kaynak: number; hedef: number; miktar: bigint; aciklama: string; kalite?: KaliteDurumu }): Promise<bigint> {
  let kalan = d.miktar;
  for (const b of await fasonUrunSatirlari(db, d.kaynak, d.malzemeId, d)) {
    if (kalan === 0n) break;
    if (d.kalite !== undefined && b.kaliteDurumu !== d.kalite) continue;
    const serbest = binde(b.pay);
    const anahtar = { malzemeId: d.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    if (serbest <= 0n) continue;
    await siraliKilitle(db, { ...anahtar, konumId: d.kaynak }, { ...anahtar, konumId: d.hedef });
    const tasinan = await kilitliOlan(db, { ...anahtar, konumId: d.kaynak }, b.miktar, serbest < kalan ? serbest : kalan);
    if (tasinan <= 0n) continue;
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(tasinan), kisiId, partiId: b.partiId, partiSecimi: 'kisi', kaynakKonumId: d.kaynak, hedefKonumId: d.hedef,
      kaynakStatuId: b.statuId, hedefStatuId: b.statuId, kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: d.kaynak, fark: -tasinan });
    await bakiyeDegistir(db, { ...anahtar, konumId: d.hedef, fark: tasinan, ilkGiris: new Date().toISOString() });
    kalan -= tasinan;
  }
  return d.miktar - kalan;
}

// Girdili emirde fasona giden yarı parça (kart #1289): önceki adımın çıktısı varsa o (emrin partisi), yoksa taşınan malzemenin önceki adım
// statüsündeki hâli (tedarikçi partisi). Taşınan yoksa (girdisiz rota) ya da fason ilk adımsa null: emrin ürünü gider.
// birim: bir adetin stok miktarı (taşınan girdinin reçete miktarı; çıktı için 1), dal çarpanıyla kesirli olabilir (gelenBirimi).
// dalOp: birleştirmeye gelen parçada dalının son adımı; elle verilen malzeme o dalın yolundan bulunur (5057).
// hammadde: ilk operasyonun ham maddesi (5464). aileLotu: firmada bölünen işin öteki emirlerinin lotunda sahipsiz duran da işindir (5480).
export interface YariParca { malzemeId: number; statuId: number | null; emirPartisi: boolean; birim: string; dalOp?: number; hammadde?: true; aileLotu?: true }
export async function fasonYariParcasi(db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<YariParca | null> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (!bilgi) return null;
  // Dallı emirde (1348 a) yarı parça tek öncülden devralınan parçadır; dal başında emrin ürünü gider, birleştirmede null döner (parçalar: birlesenDallar).
  const dalli = await dalliTasima(db, urunNo, bilgi, uretimEmriId);
  if (dalli !== null) {
    const p = dalli.kaynak.tur === 'oncul' ? dalli.gelenler[0] : undefined;
    if (p === undefined) return null;
    const ciktili = adimCiktisi !== null && (await adimCiktisi(db, { malzemeNo: urunNo, opNo: p.opNo, uretimEmriId })) !== null;
    // Birleştirmeden çıkan ürün statüdedir ama emrin partisiyle girer.
    const emirPartisi = ciktili || p.malzemeId === urunNo;
    return { malzemeId: p.malzemeId, statuId: p.statuId, emirPartisi, birim: gelenBirimi(p.miktar, p.bolen, p.oran) };
  }
  const onceki = parcaOncekileri(bilgi).at(-1);
  if (onceki === undefined) return null;
  const cikti = async (opNo: number) => (adimCiktisi === null ? null : adimCiktisi(db, { malzemeNo: urunNo, opNo, uretimEmriId }));
  const oncekiCikti = await cikti(onceki);
  if (oncekiCikti !== null) return { malzemeId: oncekiCikti, statuId: null, emirPartisi: true, birim: '1' };
  let tasinan = bilgi.tasinan;
  for (const op of [...parcaOncekileri(bilgi)].reverse()) {
    const c = await cikti(op);
    if (c !== null) { tasinan = { malzemeNo: c, miktar: '1' }; break; }
  }
  if (tasinan === null) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: urunNo, opNo: onceki, uretimEmriId });
  return { malzemeId: tasinan.malzemeNo, statuId, emirPartisi: false, birim: tasinan.miktar };
}
// 5464: fason, işin (ya da dalın) malzemesinin girdiği ilk operasyon ya da onun önündeki malzemesiz operasyonsa (5470) firmaya giden taşınan ham
// maddenin kendisidir; işte malzeme yazılı değilse null.
async function ilkAdimHammaddesi(db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<YariParca | null> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null) return null;
  const dalli = await dalliTasima(db, urunNo, bilgi, uretimEmriId);
  const tasinan: ReceteGirdisi | null = dalli === null ? bilgi.tasinan : dalli.kaynak.tur === 'ilk' ? dalli.tasinan : null;
  if (tasinan === null || (dalli === null && (bilgi.onculOpNolari !== null || parcaOncekileri(bilgi).length > 0))) return null;
  return { malzemeId: tasinan.malzemeNo, statuId: null, emirPartisi: false, birim: gelenBirimi(tasinan.miktar, tasinan.bolen, undefined), hammadde: true };
}
export const isinParcasi = async (db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<YariParca | null> =>
  await fasonYariParcasi(db, uretimEmriId, urunNo, isEmriId) ?? ilkAdimHammaddesi(db, uretimEmriId, urunNo, isEmriId);
// 5057: birleştirme fasonuna her dalın parçası kendi istasyonundan, kendi miktarıyla gider. Birleştirme olmayan adımda (ve dalların parçası
// stokta izlenmiyorsa) null: tek yarı parça ya da emrin ürünü gider. birim: birleşen bir adede bu daldan giren stok miktarı.
export interface DalParcasi extends YariParca { dalOp: number; istasyonId: number | null; istasyonKonumId: number | null }
export async function birlesenDallar(db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<DalParcasi[] | null> {
  const bilgi = await adimBilgisi(db, isEmriId);
  const dalli = bilgi === null ? null : await dalliTasima(db, urunNo, bilgi, uretimEmriId);
  if (dalli === null || dalli.kaynak.tur !== 'birlesme' || dalli.gelenler.length === 0) return null;
  const onculler = (await adimRotaYerleri(db, [{ isEmriId, uretimEmriId }])).get(isEmriId)?.oncekiAdimlar ?? [];
  const ozetler = await isEmriOzetleri(db, onculler.map((o) => o.isEmriId));
  const dallar: DalParcasi[] = [];
  for (const g of dalli.gelenler) {
    const adaylar = onculler.flatMap((o) => ozetler.get(o.isEmriId) ?? []).filter((o) => o.opNo === g.opNo);
    const oncul = adaylar.find((o) => o.uretimEmriId === uretimEmriId) ?? adaylar[0];
    const ciktili = adimCiktisi !== null && (await adimCiktisi(db, { malzemeNo: urunNo, opNo: g.opNo, uretimEmriId })) !== null;
    dallar.push({
      dalOp: g.opNo, malzemeId: g.malzemeId, statuId: g.statuId, emirPartisi: ciktili || g.malzemeId === urunNo, birim: gelenBirimi(g.miktar, g.bolen, g.oran),
      istasyonId: oncul?.istasyonId ?? null, istasyonKonumId: oncul?.istasyonId == null ? null : await sorgular.istasyonKonumu(db, oncul.istasyonId),
    });
  }
  return dallar;
}
// Aynı kart ve hâldeki iki dalın parçası firmada ayırt edilemez, tek parça gibi birlikte izlenir.
const ayniParca = (a: Pick<YariParca, 'malzemeId' | 'statuId'>, b: Pick<YariParca, 'malzemeId' | 'statuId'>): boolean => a.malzemeId === b.malzemeId && a.statuId === b.statuId;
function firmadakiParcalar(dallar: readonly DalParcasi[]): YariParca[] {
  const l: YariParca[] = [];
  for (const { malzemeId, statuId, emirPartisi, birim, dalOp } of dallar) {
    const ayni = l.find((x) => ayniParca(x, { malzemeId, statuId }));
    if (ayni === undefined) l.push({ malzemeId, statuId, emirPartisi, birim, dalOp });
    else ayni.birim = birimTopla(ayni.birim, birim);
  }
  return l;
}
// Bir adet için fasona giden parçalar (okumalar): birleştirmede dal başına bir tane, öbüründe yarı parça ya da emrin ürünü. dallar: parçayı
// veren dalların son adımları, birleştirme dışında boş.
export async function fasonaGidenParcalar(db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<(YariParca & { dallar: number[] })[]> {
  const yari = await fasonYariParcasi(db, uretimEmriId, urunNo, isEmriId);
  if (yari !== null) return [{ ...yari, dallar: [] }];
  const dallar = await birlesenDallar(db, uretimEmriId, urunNo, isEmriId);
  if (dallar === null) return [{ malzemeId: urunNo, statuId: null, emirPartisi: true, birim: '1', dallar: [] }];
  return firmadakiParcalar(dallar).map((p) => ({ ...p, dallar: dallar.filter((d) => ayniParca(d, p)).map((d) => d.dalOp) }));
}
// Gidişin stoktan aldığı kartlar: ilk operasyonda malzemenin kendisi (5464).
export async function gidistekiParcalar(db: Db, uretimEmriId: number, urunNo: number, isEmriId: number): Promise<YariParca[]> {
  const ham = await isinParcasi(db, uretimEmriId, urunNo, isEmriId);
  return ham?.hammadde === true ? ilkAdimMalzemeleri(db, isEmriId, ham) : fasonaGidenParcalar(db, uretimEmriId, urunNo, isEmriId);
}
// 4298 (D4 e): dış kontrolün ardına giden yarı parçanın statüsü kontrolün fasonununkidir; fasonun çıktısı varsa parça çıktı kartıdır, statüsüz.
export async function kontrolOncesiStatu(db: Db, urunNo: number, opNo: number, uretimEmriId: number): Promise<number | null> {
  if (adimCiktisi !== null && (await adimCiktisi(db, { malzemeNo: urunNo, opNo, uretimEmriId })) !== null) return null;
  return adimStatusu === null ? null : adimStatusu(db, { malzemeNo: urunNo, opNo, uretimEmriId });
}
// 4298 (D4 e, Risk k1): emrin kabule net girişinden (konum, parti, statü ve kalite başına; karar bekleyen ve red hariç) en çok `miktar`
// taşır; başka emrin aynı kart ve statüdeki parçası alınmaz. Olan kadar taşınır, taşınan döner.
async function kabuldenTasi(db: Db, kisiId: number, d: {
  malzemeId: number; statuId: number | null | undefined; uretimEmriId: number; emirler: readonly number[]; hedef: number; miktar: bigint; aciklama: string; konumId?: number; dogrudanSevk?: boolean;
}): Promise<bigint> {
  let kalan = d.miktar;
  const secim = { ...(d.statuId === undefined ? {} : { statuId: d.statuId }), ...(d.konumId === undefined ? {} : { konumId: d.konumId }) };
  const satirlar = await sorgular.emrinKabuldekiNeti(db, d.malzemeId, d.emirler, secim);
  const sartliMi = (x: { kaliteDurumu: KaliteDurumu }): number => (x.kaliteDurumu === 'sartli' ? 1 : 0);
  // Şartlı parça serbestten sonra gider; aynı kalitede yer ve lot sırası korunur.
  for (const n of satirlar.toSorted((a, b) => sartliMi(a) - sartliMi(b))) {
    if (kalan === 0n) break;
    const anahtar = { malzemeId: d.malzemeId, partiId: n.partiId, statuId: n.statuId, kaliteDurumu: n.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: n.konumId }, { ...anahtar, konumId: d.hedef });
    const b = await sorgular.bakiyeKilitle(db, d.malzemeId, n.konumId, n.partiId, n.statuId, n.kaliteDurumu);
    const sinirlar = [b === null ? 0n : binde(b.miktar), binde(n.miktar), kalan];
    const tasinan = sinirlar.reduce((a, x) => (x < a ? x : a));
    if (tasinan <= 0n) continue;
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(tasinan), kisiId, partiId: n.partiId, partiSecimi: n.partiId === null ? null : 'kisi',
      kaynakKonumId: n.konumId, hedefKonumId: d.hedef, kaynakStatuId: n.statuId, hedefStatuId: n.statuId, kaynakKaliteDurumu: n.kaliteDurumu,
      hedefKaliteDurumu: n.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama: d.aciklama, dogrudanSevk: d.dogrudanSevk === true,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: n.konumId, fark: -tasinan });
    await bakiyeDegistir(db, { ...anahtar, konumId: d.hedef, fark: tasinan, ilkGiris: new Date().toISOString() });
    kalan -= tasinan;
  }
  return d.miktar - kalan;
}
// Yarı parçayı konumlardan sırayla, en eskiden en çok `miktar` taşır (statüsü ve kalitesi korunur); olan kadar taşınır, taşınan ve onun
// şartlı kısmı döner. Hedef kalite verilirse parça hedefte o kaliteyle durur (fason dönüşü karar bekliyor). `pay` verilen satırdan o
// kadarı alınır; konumla verilen kaynakta istenen kalitelerin satırları okunur.
export interface ParcaSatiri { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ayrilan: string; pay?: string }
interface YariTasima { tasinan: bigint; sartli: bigint; sonHareketId: number | null; lotlar: { partiId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }[]; lotsuz: boolean }
async function yariParcayiTasi(
  db: Db, kisiId: number, p: YariParca,
  d: FasonAdimi & { kaynaklar: (number | ParcaSatiri)[]; hedef: number; miktar: bigint; aciklama: string; kaliteler?: readonly KaliteDurumu[]; hedefKalite?: KaliteDurumu; bekletenKarar?: TutanKaydi; dogrudanSevk?: boolean },
): Promise<YariTasima> {
  let kalan = d.miktar;
  let sartli = 0n;
  let sonHareketId: number | null = null;
  let lotsuz = false;
  const lotlar: YariTasima['lotlar'] = [];
  for (const k of d.kaynaklar) {
    const kaynak = typeof k === 'number' ? k : k.konumId;
    const satirlar: Omit<ParcaSatiri, 'konumId'>[] = typeof k === 'number'
      ? await fasonYariSatirlari(db, k, p, d, d.kaliteler, kalan) : [k];
    for (const b of satirlar) {
      if (kalan === 0n) return { tasinan: d.miktar, sartli, sonHareketId, lotlar, lotsuz };
      const bos = binde(b.miktar) - binde(b.ayrilan);
      const serbest = b.pay !== undefined && binde(b.pay) < bos ? binde(b.pay) : bos;
      if (serbest <= 0n) continue;
      const hedefKalite = d.hedefKalite ?? b.kaliteDurumu;
      const anahtar = { malzemeId: p.malzemeId, partiId: b.partiId, statuId: p.statuId, kaliteDurumu: b.kaliteDurumu };
      await siraliKilitle(db, { ...anahtar, konumId: kaynak }, { ...anahtar, konumId: d.hedef, kaliteDurumu: hedefKalite });
      const tasinan = await kilitliOlan(db, { ...anahtar, konumId: kaynak }, b.miktar, serbest < kalan ? serbest : kalan);
      if (tasinan <= 0n) continue;
      sonHareketId = await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: p.malzemeId, miktar: bindenMetin(tasinan), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi', kaynakKonumId: kaynak,
        hedefKonumId: d.hedef, kaynakStatuId: p.statuId, hedefStatuId: p.statuId, kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: hedefKalite, uretimEmriId: d.uretimEmriId,
        aciklama: d.aciklama, dogrudanSevk: d.dogrudanSevk === true,
      }));
      // Kırmızı gidip kırmızı dönen parçayı kendi kaydı tutar; dönüşün redde çevirdiği parçayı dönüş.
      if (d.bekletenKarar !== undefined && !(b.kaliteDurumu === 'red' && hedefKalite === 'red')) await tutmaHareketiniYaz(db, { ...d.bekletenKarar, olay: 'tut', hareketId: sonHareketId, kisiId });
      await bakiyeDegistir(db, { ...anahtar, konumId: kaynak, fark: -tasinan });
      await bakiyeDegistir(db, { ...anahtar, konumId: d.hedef, kaliteDurumu: hedefKalite, fark: tasinan, ilkGiris: new Date().toISOString() });
      if (b.kaliteDurumu === 'sartli') sartli += tasinan;
      if (b.partiId === null && p.statuId !== null) lotsuz = true;
      lotlar.push({ partiId: b.partiId, kaliteDurumu: hedefKalite, miktar: tasinan });
      kalan -= tasinan;
    }
  }
  return { tasinan: d.miktar - kalan, sartli, sonHareketId, lotlar, lotsuz };
}
// 4560: gidişin istasyonda bulunmayan kısmı onaylı eksiyle taşınır (kaynak eksiye düşer, hedef artar). Kalite serbesttir: sayım girişi ve
// dönüşün aradığı bakiye serbesttir.
async function onayliEksiGidis(
  db: Db, kisiId: number, p: YariParca, d: { uretimEmriId: number; kaynak: number; hedef: number; miktar: bigint; aciklama: string },
): Promise<void> {
  const partiId = p.emirPartisi ? await uretimPartisi(db, { malzemeId: p.malzemeId, uretimEmriId: d.uretimEmriId, refakatPartisiId: null, kisiId }) : null;
  const anahtar = { malzemeId: p.malzemeId, partiId, statuId: p.statuId, kaliteDurumu: 'serbest' as const };
  await siraliKilitle(db, { ...anahtar, konumId: d.kaynak }, { ...anahtar, konumId: d.hedef });
  await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: p.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: d.kaynak,
    hedefKonumId: d.hedef, kaynakStatuId: p.statuId, hedefStatuId: p.statuId, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest', uretimEmriId: d.uretimEmriId,
    aciklama: d.aciklama, onayliEksi: true,
  }));
  await bakiyeDegistir(db, { ...anahtar, konumId: d.kaynak, fark: -d.miktar });
  await bakiyeDegistir(db, { ...anahtar, konumId: d.hedef, fark: d.miktar, ilkGiris: new Date().toISOString() });
}
// 5048: işin istasyonda duran ama başka işin eksisinin örttüğü lotsuz parçası da gider; satır o eksi kadar aşağı iner, bu işe eksi yazılmaz.
// hakki: istenen, işin sayılmış hakkıdır; ailesindeki kolun sayılmadan onayla gönderdiği fazla da onun parçasını örter.
async function ortuludenTasi(db: Db, kisiId: number, p: YariParca, d: { uretimEmriId: number; kaynak: number; hedef: number; miktar: bigint; aciklama: string; hakki: boolean }): Promise<bigint> {
  if (p.emirPartisi || p.statuId === null) return 0n;
  const anahtar = { malzemeId: p.malzemeId, partiId: null, statuId: p.statuId, kaliteDurumu: 'serbest' as const };
  await siraliKilitle(db, { ...anahtar, konumId: d.kaynak }, { ...anahtar, konumId: d.hedef });
  let pay = await emrinOrtuluPayi(db, { ...anahtar, konumId: d.kaynak }, d.uretimEmriId);
  if (pay < d.miktar && d.hakki) {
    const fazla = await ailedenOrtulen(db, { malzemeId: p.malzemeId, statuId: p.statuId, konumId: d.kaynak }, d.uretimEmriId);
    if (fazla > pay) pay = fazla;
  }
  const tasinan = pay < d.miktar ? pay : d.miktar;
  if (tasinan <= 0n) return 0n;
  await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: p.malzemeId, miktar: bindenMetin(tasinan), kisiId, kaynakKonumId: d.kaynak, hedefKonumId: d.hedef, kaynakStatuId: p.statuId, hedefStatuId: p.statuId,
    kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest', uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { ...anahtar, konumId: d.kaynak, fark: -tasinan });
  await bakiyeDegistir(db, { ...anahtar, konumId: d.hedef, fark: tasinan, ilkGiris: new Date().toISOString() });
  return tasinan;
}
// Yarı parçanın hurdası firmadan fire çıkışıyla, en iyi kaliteden başlayarak düşer; olmayan düşülmez. birak: red olmayan parçadan dokunulmayan.
async function yariParcayiDus(db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { konumlar: number[]; miktar: bigint; aciklama: string; birak?: bigint }): Promise<void> {
  let kalan = d.miktar;
  let birak = d.birak ?? 0n;
  for (const b of await firmadakiYariSatirlari(db, d.konumlar, p, d)) {
    if (kalan === 0n) return;
    const duran = b.kaliteDurumu === 'red' || birak === 0n ? 0n : binde(b.pay) < birak ? binde(b.pay) : birak;
    birak -= duran;
    const serbest = binde(b.pay) - duran;
    if (serbest <= 0n) continue;
    const anahtar = { malzemeId: p.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: p.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, anahtar);
    const dusulen = await kilitliOlan(db, anahtar, b.miktar, serbest < kalan ? serbest : kalan);
    if (dusulen <= 0n) continue;
    await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: p.malzemeId, miktar: bindenMetin(dusulen), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi', kaynakKonumId: b.konumId,
      kaynakStatuId: p.statuId, kaynakKaliteDurumu: b.kaliteDurumu, cikisNedeni: 'fire', uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, fark: -dusulen });
    await rezerveDegistir(db, { malzemeId: p.malzemeId, statuId: p.statuId, uretimEmriId: d.uretimEmriId, fark: -dusulen });
    kalan -= dusulen;
  }
}

// Hurda firmadan (en iyi kalite önce; aynı kalitede fason konumu, sonra yolda) fire çıkışıyla düşer; olmayan düşülmez, bakiye eksiye inmez.
async function emirParcasiniDus(db: Db, kisiId: number, d: FasonAdimi & { malzemeId: number; konumlar: number[]; miktar: bigint; aciklama: string }): Promise<void> {
  let kalan = d.miktar;
  const satirlar: (Awaited<ReturnType<typeof fasonUrunSatirlari>>[number] & { konumId: number })[] = [];
  for (const konumId of d.konumlar) satirlar.push(...(await fasonUrunSatirlari(db, konumId, d.malzemeId, d)).map((b) => ({ ...b, konumId })));
  for (const b of satirlar.sort((x, y) => kaliteSirasi(x.kaliteDurumu, y.kaliteDurumu))) {
    if (kalan === 0n) return;
    const serbest = binde(b.pay);
    if (serbest <= 0n) continue;
    const anahtar = { malzemeId: d.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, anahtar);
    const dusulen = await kilitliOlan(db, anahtar, b.miktar, serbest < kalan ? serbest : kalan);
    if (dusulen <= 0n) continue;
    await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: d.malzemeId, miktar: bindenMetin(dusulen), kisiId, partiId: b.partiId, partiSecimi: 'kisi', kaynakKonumId: b.konumId,
      kaynakStatuId: b.statuId, kaynakKaliteDurumu: b.kaliteDurumu, cikisNedeni: 'fire', uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { ...anahtar, fark: -dusulen });
    await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: b.statuId, uretimEmriId: d.uretimEmriId, fark: -dusulen });
    kalan -= dusulen;
  }
}
// 5219: parçasını artık istemeyen üstün yerlerdeki artanı. Üstün o yerdeki neti, kollarının ve partilerinin payını da taşır: artan kadar alınır.
async function ustunArtanYerleri(db: Db, p: YariParca, ust: number, yerler: FasonKaynakYerleri): Promise<ParcaSatiri[]> {
  const l: ParcaSatiri[] = [];
  for (const b of await sorgular.emrinDepodakiPaylari(db, p.malzemeId, p.statuId, ust, yerler, 'serbest')) {
    const artan = b.partiId === null ? 0n : await ustunArtani(db, { malzemeId: p.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: p.statuId }, ust);
    if (artan > 0n) l.push({ ...b, pay: bindenMetin(artan) });
  }
  return l;
}

// 5228: bölünen işin parçası üst işin lotunda kalır. Kolun sonraki adımları o lottan yalnız kolun kendi adıyla duranı alır; öteki partinin ve
// üst işin parçası yerinde kalır.
async function kendiAdiylaTasi(
  db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { hedef: number; aciklama: string; miktar: bigint; kaliteDurumu: KaliteDurumu; yerler: FasonKaynakYerleri },
): Promise<bigint> {
  if (d.miktar <= 0n) return 0n;
  let kalan = d.miktar;
  for (const emirId of await kendiEmirleri(db, d)) {
    if (kalan <= 0n) break;
    const kaynaklar = await sorgular.emrinDepodakiPaylari(db, p.malzemeId, p.statuId, emirId, d.yerler, d.kaliteDurumu);
    if (kaynaklar.length > 0) kalan -= (await korumali(() => yariParcayiTasi(db, kisiId, p, { ...d, kaynaklar, miktar: kalan, kaliteler: [d.kaliteDurumu] }))).tasinan;
  }
  return d.miktar - kalan;
}
// 4657 D4 (Risk k4): istasyonda yetmeyen parça aynı emrin depodaki parçasından alınır: önceki adımın çıkış statüsü, istenen kalite, yoldaki
// teslime ayrılmamış. Emrin partisi bütünüyle emrindir; satın alma lotundaki yarı parçadan yalnız emrin o yerdeki neti kadar alınır (4685,
// Risk K2). Emri belli olmayan parça alınmaz; bulunamayan bugünkü gibi eksik kalır. Taşınan döner.
async function depodanTasi(
  db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { hedef: number; aciklama: string; miktar: bigint; kaliteDurumu: KaliteDurumu; yerler: FasonKaynakYerleri },
): Promise<bigint> {
  if (d.miktar <= 0n) return 0n;
  let kalan = d.miktar;
  for (const emirId of await fasonPartiEmirleri(db, d)) {
    if (kalan <= 0n) break;
    const kaynaklar = p.emirPartisi
      ? await sorgular.emrinDepodakiKonumlari(db, p.malzemeId, p.statuId, emirId, d.yerler, d.kaliteDurumu)
      : await emrinPayi(db, p, emirId, d.yerler, d.kaliteDurumu);
    if (kaynaklar.length === 0) continue;
    kalan -= (await korumali(() => yariParcayiTasi(db, kisiId, p, { ...d, kaynaklar, miktar: kalan, kaliteler: [d.kaliteDurumu] }))).tasinan;
  }
  if (kalan > 0n && !p.emirPartisi && d.kaliteDurumu === 'serbest') for (const ust of await fazlaninUstleri(db, d)) {
    kalan -= (await korumali(async () => yariParcayiTasi(db, kisiId, p, { ...d, kaynaklar: await ustunArtanYerleri(db, p, ust, d.yerler), miktar: kalan, kaliteler: ['serbest'] }))).tasinan;
  }
  if (p.emirPartisi) kalan -= await kendiAdiylaTasi(db, kisiId, p, { ...d, miktar: kalan });
  return d.miktar - kalan;
}
export const emrinPayi = async (db: Db, p: YariParca, emirId: number, yerler: FasonKaynakYerleri, kalite: KaliteDurumu): Promise<ParcaSatiri[]> =>
  sartliPayla(db, p, emirId, kalite, await sorgular.emrinDepodakiPaylari(db, p.malzemeId, p.statuId, emirId, yerler, kalite));
// Gidişin bu yerlerde bulacağı miktar: depodanTasi'nın okumaları, taşımadan. Aynı lot birkaç emrin payında görünürse satırın boşunu aşmaz.
export async function fasonunDepodaki(db: Db, p: YariParca, adim: FasonAdimi, yerler: FasonKaynakYerleri, kalite: KaliteDurumu): Promise<bigint> {
  const satirlar: ParcaSatiri[] = [];
  const emirler = await fasonPartiEmirleri(db, adim);
  if (p.emirPartisi) {
    const konumlar = new Set<number>();
    for (const e of emirler) for (const k of await sorgular.emrinDepodakiKonumlari(db, p.malzemeId, p.statuId, e, yerler, kalite)) konumlar.add(k);
    for (const konumId of konumlar) satirlar.push(...(await fasonYariSatirlari(db, konumId, p, adim, [kalite])).map((b) => ({ ...b, konumId })));
    for (const e of await kendiEmirleri(db, adim)) satirlar.push(...await sorgular.emrinDepodakiPaylari(db, p.malzemeId, p.statuId, e, yerler, kalite));
  } else for (const e of emirler) satirlar.push(...await emrinPayi(db, p, e, yerler, kalite));
  const lotlar = new Map<string, bigint>();
  for (const b of satirlar) {
    const lot = [b.konumId, b.partiId].join(':'), bos = binde(b.miktar) - binde(b.ayrilan);
    const toplam = (lotlar.get(lot) ?? 0n) + (b.pay === undefined ? bos : binde(b.pay));
    lotlar.set(lot, toplam < bos ? toplam : bos);
  }
  return [...lotlar.values()].reduce((t, m) => (m > 0n ? t + m : t), 0n);
}
// Depo yerleri ve rotada seçilen bırakma yeri (çıkış yeri ya da akıştan bırakılan ara alan); önceki adımın istasyonu ayrıca okunur.
export async function fasonDepoYerleri(db: Db, adim: FasonAdimi, istasyonKonumu: number | null): Promise<FasonKaynakYerleri> {
  const konumlar = (await birakilanYerler(db, adim)).filter((k) => k !== istasyonKonumu);
  return { turler: RAFA_HEDEF_TURLERI, istasyonlar: await depoIstasyonlari(db), konumlar };
}
// 5415: deponun elindeki yerler. Bırakma yeri bir üretim istasyonuysa oradaki parçayı depo henüz almamıştır.
export async function deponunYerleri(db: Db, adim: FasonAdimi): Promise<FasonKaynakYerleri> {
  const y = await fasonDepoYerleri(db, adim, null);
  return { ...y, konumlar: (await sorgular.teslimUclari(db, [...y.konumlar])).filter((k) => k.istasyonId === null).map((k) => k.konumId) };
}
// Şartlı parçanın payı, emri yazılmamış çıkışı da gören hesabı aşmaz (4835).
async function sartliPayla<T extends { konumId: number; partiId: number | null; pay: string }>(db: Db, p: YariParca, emirId: number, kalite: KaliteDurumu, kaynaklar: readonly T[]): Promise<T[]> {
  if (kalite !== 'sartli' || p.statuId === null || kaynaklar.length === 0) return [...kaynaklar];
  const { satirda } = await sartliPaylari(db, [p.malzemeId]);
  return kaynaklar.map((k) => {
    const paylar = satirda({ ...k, malzemeId: p.malzemeId, statuId: p.statuId });
    return paylar === null ? k : { ...k, pay: bindenMetin(paylar.find((x) => x.uretimEmriId === emirId)?.duran ?? 0n) };
  });
}

// Fason hareketinin emri stoğa ürün kartıyla girmişse (mamul, yarı mamul) kartı ve emir numarası; değilse null (stok izlemez).
async function fasonBaglami(db: Db, hareketId: number) {
  const h = await fasonHareketiOzeti(db, hareketId);
  if (!h) return null;
  const emir = await uretimEmriOzeti(db, h.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return null;
  const o = await malzemeOzeti(db, emir.malzemeNo);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return null;
  const yari = await isinParcasi(db, h.uretimEmriId, emir.malzemeNo, h.isEmriId);
  const hamlar = yari?.hammadde === true ? await ilkAdimMalzemeleri(db, h.isEmriId, yari) : null;
  return { h, malzemeId: emir.malzemeNo, emirNo: emir.emirNo, yari, hamlar, dallar: yari === null ? await birlesenDallar(db, h.uretimEmriId, emir.malzemeNo, h.isEmriId) : null };
}
const firmaKonumlari = async (db: Db, firmaId: number | null): Promise<number[]> => {
  if (firmaId === null) {
    const k = await sorgular.firmasizFasonKonumu(db);
    return k === null ? [] : [k];
  }
  const konumlar: number[] = [];
  for (const tur of ['fason', 'yolda'] as const) {
    const k = await sorgular.firmaKonumu(db, firmaId, tur);
    if (k !== null) konumlar.push(k);
  }
  return konumlar;
};

// Bölünmüş işin bu adıma henüz gitmemiş adedine, işlere ayrılı stoktan sonra gereken miktar. gidecek: işin kaydı henüz yazılmamış gidişi.
export async function gitmeyeneGereken(db: Db, p: YariParca, d: FasonAdimi, gidecek = 0): Promise<bigint> {
  const adim = yuvarlamaPayi(p.birim, 1) === 0n ? null : await adimBilgisi(db, d.isEmriId);
  const aile = adim === null ? [] : (await bolunmeAilesi(db, d.uretimEmriId)).map((a) => a.emirId);
  if (adim === null || aile.length < 2) return 0n;
  const ayrili = await acikRezerveler(db, p.malzemeId, p.statuId);
  let toplam = 0n;
  for (const h of await adimHedefleri(db, aile, adim.opNo)) {
    const giden = BigInt((await fasonFirmadaki(db, h.isEmriId)).giden + (h.isEmriId === d.isEmriId ? gidecek : 0)) * 1000n;
    if (h.adet <= giden) continue;
    const stokta = (ayrili.get(h.uretimEmriId) ?? 0n) - adetMiktari(giden, p.birim);
    const eksik = adetMiktari(h.adet - giden, p.birim, 1, giden) - (stokta > 0n ? stokta : 0n);
    if (eksik > 0n) toplam += eksik;
  }
  return toplam;
}
export const ortakElle = (e: ElleStogu): bigint => e.ustte.reduce((t, u) => t + u.olan, 0n);
// Firmada olması gereken adet stokta yetmiyorsa eksiği, işin elle verileninden (kullanılmamış kadar) hedefe girer; giren döner.
async function elledenTamamla(db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { adet: bigint; onceki: bigint; mevcut: bigint; hedef: number; aciklama: string }): Promise<bigint> {
  const e = await fasonaElleVerilen(db, { ...d, malzemeId: p.malzemeId, statuId: p.statuId, ...(p.hammadde === undefined ? {} : { hammadde: p.hammadde }), ...(p.dalOp === undefined ? {} : { dalOp: p.dalOp }) });
  if (e === null) return 0n;
  const miktar = elleTamamlama({ adet: d.adet, onceki: d.onceki, birim: p.birim, mevcut: d.mevcut, olan: e.olan, ortak: ortakElle(e), digerleri: await gitmeyeneGereken(db, p, d) });
  return miktar <= 0n ? 0n : elleyiStogaGecir(db, e, { kisiId, miktar, hedefKonumId: d.hedef, aciklama: d.aciklama });
}
// Firmadan dönen ya da sonraki firmaya geçen adet oradaki stoktan çoksa: gidişinde taşınamamış parça elle verilenden firmaya girer (gidişten
// sonra elle verilen de, bu düzeltmeden önce yazılmış gidiş de böyle tamamlanır). Her gidiş kendi eksiği kadar, eskiden yeniye: gidiş
// düzeltmesi parçayı ondan bulur.
async function firmadakiniElledenTamamla(
  db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { firmaId: number | null; emirNo: string; adet: bigint; firmada: readonly { pay: string }[] },
): Promise<boolean> {
  await elleHavuzunuOnceKilitle(db, d.uretimEmriId, p.malzemeId);
  const firmada = d.firmada.reduce((t, b) => t + binde(b.pay), 0n);
  const { adet: acik, saglam, hareket, gidisler } = await fasonFirmadaki(db, d.isEmriId);
  const istenen = d.adet < BigInt(acik) * 1000n ? d.adet : BigInt(acik) * 1000n;
  const onceki = BigInt(saglam) * 1000n;
  if (adetMiktari(istenen, p.birim, 1, onceki) <= firmada + yuvarlamaPayi(p.birim, hareket + 1)) return false;
  const yolda = await firmaKonumuBul(db, d.firmaId, 'yolda');
  const gidisKonumlari = await gidisinKonumlari(db, yolda);
  let mevcut = firmada;
  let yazilan = 0n;
  for (const g of gidisler) {
    const lotlar = (await sorgular.fasonGidisLotlari(db, { uretimEmriId: d.uretimEmriId, gidisKonumlari, gidisId: g.id, islem: g.islem, zaman: g.zaman }))
      .filter((l) => p.dalOp === undefined || ayniParca(l, p));
    const net = BigInt(g.net) * 1000n;
    const eksik = adetMiktari(net, p.birim, 1, yazilan) - lotlar.reduce((t, l) => t + binde(l.giden) - binde(l.donen), 0n);
    yazilan += net;
    if (eksik <= 0n) continue;
    const e = await fasonaElleVerilen(db, { ...d, malzemeId: p.malzemeId, statuId: p.statuId, ...(p.hammadde === undefined ? {} : { hammadde: p.hammadde }), ...(p.dalOp === undefined ? {} : { dalOp: p.dalOp }) });
    if (e === null) break;
    const gereken = elleTamamlama({ adet: istenen, onceki, birim: p.birim, mevcut, olan: e.olan, ortak: ortakElle(e), digerleri: await gitmeyeneGereken(db, p, d) });
    const miktar = gereken < eksik ? gereken : eksik;
    if (miktar <= 0n) break;
    mevcut += await elleyiStogaGecir(db, e, { kisiId, miktar, hedefKonumId: yolda, aciklama: `${sorgular.FASON_GONDERIMI} · emir ${d.emirNo} · gidis ${String(g.id)}` });
  }
  return mevcut > firmada;
}
// 5464: gönderimle taşınmamış ham maddenin, dönen adede yetmeyen kısmı. Seçilen satırlar gidişin kendi taşıması gibi firmaya geçer (dönüş, karantina
// ve red bundan sonra öteki fason dönüşleriyle aynıdır); stokta karşılığı olmayan kısım ayrı açıklamayla girer.
async function firmadakiniStoktanTamamla(
  db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { firmaId: number | null; emirNo: string; opNo: number; adet: bigint; firmada: readonly { pay: string }[]; soru: MalzemeSorusu },
): Promise<void> {
  const { adet: acik, saglam, hareket, gidisler } = await fasonFirmadaki(db, d.isEmriId);
  const istenen = d.adet < BigInt(acik) * 1000n ? d.adet : BigInt(acik) * 1000n;
  const gereken = adetMiktari(istenen, p.birim, 1, BigInt(saglam) * 1000n) - d.firmada.reduce((t, b) => t + binde(b.pay), 0n);
  if (gereken <= yuvarlamaPayi(p.birim, hareket + 1)) return;
  const y = { uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, malzemeId: p.malzemeId, kisiId };
  const yolda = await firmaKonumuBul(db, d.firmaId, 'yolda');
  // Tam adet etmeyen elle verilen de burada kullanılır: gerisi aynı işlemde tamamlandığı için stokta küsurat bırakmaz.
  const elle = await fasonaElleVerilen(db, { ...d, malzemeId: p.malzemeId, statuId: null, hammadde: true, yalnizKendi: true, ...(p.dalOp === undefined ? {} : { dalOp: p.dalOp }) });
  const elleden = elle === null || elle.olan <= 0n ? 0n
    : await elleyiStogaGecir(db, elle, { kisiId, miktar: elle.olan < gereken ? elle.olan : gereken, hedefKonumId: yolda, aciklama: `${sorgular.FASON_GONDERIMI} · emir ${d.emirNo} · gidis ${String(gidisler.at(-1)?.id)}` });
  const { satirlar, eksik } = await malzemeyiSec(db, { ...y, miktar: gereken - elleden }, d.soru);
  const gidisKonumlari = await gidisinKonumlari(db, yolda);
  let yazilan = 0n;
  for (const [i, g] of gidisler.entries()) {
    const net = BigInt(g.net) * 1000n;
    const giden = (await sorgular.fasonGidisLotlari(db, { uretimEmriId: d.uretimEmriId, gidisKonumlari, gidisId: g.id, islem: g.islem, zaman: g.zaman })).reduce((t, l) => t + binde(l.giden) - binde(l.donen), 0n);
    const payi = adetMiktari(net, p.birim, 1, yazilan) - giden;
    yazilan += net;
    const alinan = basindanAl(satirlar, i === gidisler.length - 1 ? null : payi);
    await akistan(db, 'fason', () => firmayaTasi(db, y, alinan, yolda, `${sorgular.FASON_GONDERIMI} · ${DONUSTE_DUSULEN} · emir ${d.emirNo} · gidis ${String(g.id)}`));
  }
  await akistan(db, 'fason', () => dusulmemisGiris(db, { ...y, emirNo: d.emirNo, opNo: d.opNo }, yolda, eksik, d.soru));
}
// 5470'ten önce yazılmış gidiş, elle verilen ham maddeyi firmaya öndeki malzemesiz operasyonun hâliyle geçirmiştir; parça o hâlde hiç
// bulunmadığı için dönüşte ham maddeye çevrilir.
async function ondekiHaliniKaldir(db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { konumlar: number[]; urunNo: number; emirNo: string }): Promise<void> {
  const bilgi = await adimBilgisi(db, d.isEmriId);
  if (bilgi === null || bilgi.onculOpNolari !== null || adimStatusu === null) return;
  for (const opNo of bilgi.oncekiOpNolari) {
    const statuId = await adimStatusu(db, { malzemeNo: d.urunNo, opNo, uretimEmriId: d.uretimEmriId });
    if (statuId === null) continue;
    for (const b of await firmadakiYariSatirlari(db, d.konumlar, { ...p, statuId }, d)) {
      const anahtar = { malzemeId: p.malzemeId, konumId: b.konumId, partiId: b.partiId, kaliteDurumu: b.kaliteDurumu };
      await siraliKilitle(db, { ...anahtar, statuId }, { ...anahtar, statuId: null });
      const miktar = await kilitliOlan(db, { ...anahtar, statuId }, b.miktar, binde(b.pay));
      if (miktar <= 0n) continue;
      await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: p.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi', kaynakKonumId: b.konumId, hedefKonumId: b.konumId,
        kaynakStatuId: statuId, kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: b.kaliteDurumu, uretimEmriId: d.uretimEmriId, aciklama: `Fason parçası ham maddeye çevrildi · emir ${d.emirNo}`,
      }));
      await bakiyeDegistir(db, { ...anahtar, statuId, fark: -miktar });
      await bakiyeDegistir(db, { ...anahtar, statuId: null, fark: miktar, ilkGiris: new Date().toISOString() });
    }
  }
}
// Gidişin parçayı yazmış olabileceği konumlar: firmanın Yolda'sı ve gidiş firma seçilmeden yazıldıysa firmasız konum.
async function gidisinKonumlari(db: Db, yolda: number): Promise<number[]> {
  const firmasiz = await sorgular.firmasizFasonKonumu(db);
  return firmasiz === null || firmasiz === yolda ? [yolda] : [yolda, firmasiz];
}
type FasonHareketi = NonNullable<Awaited<ReturnType<typeof fasonBaglami>>>['h'];
interface Gonderim { h: FasonHareketi; malzemeId: number; yari: YariParca | null; kaynak: number | null; hedef: number; aciklama: string }
// Kilit sırası: elle verilen havuzu, üst işin payı, sonra stok satırları.
async function gidisOncesi(db: Db, olay: FasonHareketiOlayi, h: FasonHareketi, parcalar: readonly YariParca[]): Promise<void> {
  // Firmadaki parça da işe ayrılıdır: istenen pay bu gidişinki değil, dönmemiş parçanın hepsinindir. Yalnız bu gidişinki sorulsa ikinci gidiş
  // öncekinin ayrılanını kendine yeter sayardı (5198).
  const { giden, adet: acik } = await fasonFirmadaki(db, h.isEmriId);
  const donen = BigInt(giden - acik) * 1000n;
  for (const no of [...new Set(parcalar.map((p) => p.malzemeId))].sort((x, y) => x - y)) await elleHavuzunuOnceKilitle(db, h.uretimEmriId, no);
  await ustPayiniGecir(db, { uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, kisiId: olay.kisiId },
    parcalar.map((p) => ({ malzemeId: p.malzemeId, statuId: p.statuId, miktar: adetMiktari(BigInt(acik) * 1000n, p.birim, 1, donen) })));
}
// 5057: birleştirmeye bütün dalların parçası aynı adetle gider. Bir dalın parçası yetmiyorsa gidiş hiç yazılmaz: eksik kalan adet firmadan
// dönemez, dallı işte gideni azaltacak ekran da yoktur (tek öncüllü fasonda 4000 aynen sürer).
async function dallariGonder(db: Db, olay: FasonHareketiOlayi, d: { h: FasonHareketi; malzemeId: number; dallar: readonly DalParcasi[]; aciklama: string }): Promise<void> {
  const { h, malzemeId, aciklama } = d;
  const hedef = await firmaKonumuBul(db, h.firmaId, 'yolda');
  const parcalar = firmadakiParcalar(d.dallar);
  await gidisOncesi(db, olay, h, parcalar);
  await sorgular.parcaSatirlariniKilitle(db, parcalar, null);
  const eksikler: { opNo: number; giden: number }[] = [];
  for (const yari of d.dallar) {
    const eksik = await parcayiGonder(db, olay, { h, malzemeId, yari, kaynak: yari.istasyonKonumId, hedef, aciklama });
    if (eksik > 0) eksikler.push({ opNo: yari.dalOp, giden: h.adet - eksik });
  }
  if (eksikler.length > 0) throw cakisma(birlestirmeEksikDal(h.adet, eksikler), { hazirAdet: Math.min(...eksikler.map((e) => e.giden)) });
  olay.tasinamayan = 0;
}
// 5432: işin parçasından fasona gidemeyen (kırmızı, kararını bekleyen) tam adet.
export async function fasonaGidemeyenAdet(
  db: Db, adim: FasonAdimi, p: Pick<YariParca, 'malzemeId' | 'birim'> & { statuId: number | null | undefined }, hareket: number,
): Promise<{ is: Awaited<ReturnType<typeof isEmriOzeti>>; red: number; bekleyen: number; miktar: bigint }> {
  const is = await isEmriOzeti(db, adim.isEmriId);
  const kotu = await sorgular.fasonaGidemeyenler(db, {
    malzemeId: p.malzemeId, statuId: p.statuId, emirler: await fasonPartiEmirleri(db, adim), donus: fasonDonusuAciklamasi(is?.emirNo ?? '', is?.opNo ?? 0),
  });
  const parca = (m: string): number => Number(tamAdetSayisi(binde(m), p.birim, hareket));
  return { is, red: parca(kotu.red), bekleyen: parca(kotu.bekleyen), miktar: binde(kotu.red) + binde(kotu.bekleyen) };
}
// Önceki gidişin sayılmamış eksisini karşılayan, işin kendi lotundaki parça bu gidişle ayrılırsa eksi elle verilenden tamamlanır (5619). Bu
// gidişin kendi fazlası ve lotsuz tutulan iş buraya girmez: onların eksisi sayımla kapanır.
async function kalanEksiyiTamamla(db: Db, olay: FasonHareketiOlayi, g: { h: { uretimEmriId: number }; malzemeId: number; emirNo: string; yari: YariParca; kaynak: number | null }, gonder: () => Promise<number>): Promise<number> {
  const { h: { uretimEmriId }, yari: { malzemeId, statuId }, kaynak: konumId } = g;
  const kendiLotunda = async (): Promise<bigint> => (await sorgular.malzemeBakiyeleri(db, malzemeId))
    .reduce((t, b) => (b.konumId === konumId && b.statuId === statuId && b.partiId !== null && b.kaliteDurumu === 'serbest' && b.uretimEmriId === uretimEmriId ? t + binde(b.miktar) : t), 0n);
  if (konumId === null || statuId === null || !(await sorgular.gidisEksisiVarMi(db, { uretimEmriId, malzemeId, statuId, konumId }))) return gonder();
  const lotta = await kendiLotunda(), tasinamayan = await gonder();
  if (await kendiLotunda() < lotta) {
    await korumali(() => gidisEksisiniElledenTamamla(db, { uretimEmriId, malzemeId, statuId, konumId, urunNo: g.malzemeId, kisiId: olay.kisiId, aciklama: `Önceki gidişin eksiği · emir ${g.emirNo}` }));
  }
  return tasinamayan;
}
const fasonDonusuAciklamasi = (emirNo: string, opNo: number): string => `Fason dönüşü · emir ${emirNo} · OP ${String(opNo)}`;
// Bir parçayı firmanın Yolda konumuna taşır; taşınamayan adet döner.
async function parcayiGonder(db: Db, olay: FasonHareketiOlayi, { h, malzemeId, yari, kaynak, hedef, aciklama }: Gonderim): Promise<number> {
  const adim: FasonAdimi = { uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId };
  // Taşınan stok miktarıyla izlenir: kaynaklardan biri tam adet tutmasa da firmaya gidişin miktarından fazlası geçmez.
  const p: YariParca = yari ?? { malzemeId, statuId: null, emirPartisi: true, birim: '1' };
  // Miktar toplamların farkıdır: 9 parça parça parça da gitse tek seferdeki kadar gider.
  const f = await fasonFirmadaki(db, h.isEmriId);
  const oncekiAdet = BigInt(f.giden - h.adet) * 1000n;
  const miktar = adetMiktari(BigInt(h.adet) * 1000n, p.birim, 1, oncekiAdet);
  let kalan = miktar;
  // 5051: onaylı fazla (asimEksi) önceki adımda sayılmamış parçadır. Önce işin hakkı kadarı alınır, fazlası yalnız işin kendi payından;
  // bulunamayan aşağıda eksiye düşer.
  const asim = olay.asimEksi === undefined ? 0 : Math.min(olay.asimEksi, h.adet);
  const hakAdedi = h.adet - asim;
  const turlar: { adim: FasonAdimi; adet: number; birak: bigint }[] = asim === 0 ? [{ adim, adet: h.adet, birak: 0n }]
    : [...(hakAdedi === 0 ? [] : [{ adim, adet: hakAdedi, birak: miktar - adetMiktari(BigInt(hakAdedi) * 1000n, p.birim, 1, oncekiAdet) }]),
      { adim: { ...adim, yalnizKendi: true }, adet: h.adet, birak: 0n }];
  // Malzemesi yazılı olmayan işte bu operasyondan dönmüş ürün yeniden gitmez.
  const urun = yari === null ? await gidebilecekUrun(db, { ...adim, malzemeId, istasyonlu: kaynak !== null }, { istenen: miktar, hak: BigInt(hakAdedi) * 1000n }) : null;
  for (const t of turlar) if (urun !== null && miktar - urun.miktar > t.birak) t.birak = miktar - urun.miktar;
  // 5031: fasona gidecek parça sevkiyat alanında bekler; aynı kalitede önce oradan, sonra istasyondan (başka işin eksiğinin gizlediğiyle, 5048), en son depodan alınır.
  const depoYerleri = olay.dogrudanSevk === undefined ? await fasonDepoYerleri(db, adim, kaynak) : null;
  const yerden = async (yerler: FasonKaynakYerleri, t: (typeof turlar)[number], parca: YariParca, kaliteDurumu: KaliteDurumu): Promise<void> => {
    kalan -= await depodanTasi(db, olay.kisiId, parca, { ...t.adim, hedef, aciklama, miktar: kalan - t.birak, kaliteDurumu, yerler });
  };
  // 5020: stokta bulunamayan kısım emre elle verilmiş hammaddeden üretilmiştir; firmaya gerçek stok olarak girer.
  const elleVerilenden = async (t: (typeof turlar)[number], parca: YariParca): Promise<void> => {
    if (kalan > t.birak) kalan -= await korumali(() => elledenTamamla(db, olay.kisiId, parca, { ...t.adim, adet: BigInt(t.adet) * 1000n, onceki: oncekiAdet, mevcut: miktar - kalan, hedef, aciklama }));
  };
  // 4000: taşınan stok miktarı adede çevrilir; eksik adet gidişi yazan uca döner.
  const eksikAdet = (): number => h.adet - tasinanAdet(miktar - kalan, h.adet, p.birim, oncekiAdet, f.hareket);
  // 5432: sağlam parça yetmezken işin kırmızısı ya da bekleyeni varsa gidiş yazılmaz (sonEksik: onaylı eksiden sonra kalan); yoksa 4000 sürer.
  // Birleşen dalın eksiğini dallariGonder reddeder.
  const kotuyleTamamlanmaz = async (eksik: number, sonEksik: number, statuId: number | null | undefined): Promise<void> => {
    if (sonEksik <= 0 || yari?.dalOp !== undefined) return;
    const { is, red, bekleyen } = await fasonaGidemeyenAdet(db, adim, { ...p, statuId }, f.hareket);
    const hazirAdet = h.adet - eksik;
    const ret = kotuParcaGitmez({ adet: h.adet, hazir: hazirAdet, red, bekleyen });
    // Depodan çıkan işin birkaç kalemi birlikte gider; ret hangisinin olduğunu söyler.
    if (ret !== null) throw cakisma(olay.sevkKalemiId === null || is === null ? ret : `${is.emirNo} OP ${String(is.opNo)}: ${ret}`, { hazirAdet });
  };
  // 4298 (D4 e, f): 'rota' emirde önceki adım fason ya da dış kontrol olduğunda parça önceki dönüşün TMI girişindedir; doğrudan sevk aynı
  // işlemdeki girişin konumundan alır.
  if (olay.dogrudanSevk !== undefined || (kaynak === null && rotaKontrollu((await uretimEmriOzeti(db, h.uretimEmriId))?.kontrolModeli))) {
    const statuId = yari === null || olay.statuOpNo === undefined ? yari?.statuId : await kontrolOncesiStatu(db, malzemeId, olay.statuOpNo, h.uretimEmriId);
    const cikan = { ...p, statuId: statuId ?? null };
    for (const t of turlar) {
      const emirler = await fasonPartiEmirleri(db, t.adim);
      if (depoYerleri !== null) await yerden(FASON_ALANI, t, cikan, 'serbest');
      kalan -= await korumali(() => kabuldenTasi(db, olay.kisiId, {
        malzemeId: p.malzemeId, statuId, uretimEmriId: h.uretimEmriId, emirler, hedef, aciklama, miktar: kalan - t.birak,
        ...(olay.dogrudanSevk === undefined ? {} : { konumId: olay.dogrudanSevk.kaynakKonumId, dogrudanSevk: true }),
      }));
      // 4685: GKK'dan sonra rafa kaldırılmış dönüş de sıradaki fasonun kaynağıdır; doğrudan sevk yalnız kendi girişinden çıkar.
      if (depoYerleri !== null) {
        await yerden(FASON_ALANI, t, cikan, 'sartli');
        for (const k of FASON_KALITELERI) await yerden(depoYerleri, t, cikan, k);
      }
      if (olay.dogrudanSevk === undefined && yari !== null) await elleVerilenden(t, { ...yari, statuId: statuId ?? null });
    }
    const eksik = eksikAdet();
    if (olay.dogrudanSevk === undefined) await kotuyleTamamlanmaz(eksik, eksik, statuId);
    return eksik;
  }
  // 4000: önceki adımın stok konumu yoksa (hiç açılmamış ya da istasyonsuz) istasyondan parça taşınmaz; 4657 D4 depoya bakar, kalan eksik sayılır.
  // Şartlı kabul edilen parça serbest parça istasyonda ve depoda bitince gider. Karar bekleyen ve red parça gitmez (5432).
  // 5415: depo adına teslim alamayan kişi yalnız deponun elindekini gönderir; istasyona ancak o yetmeyince gelinir ve gidiş orada reddedilir.
  const depodakiler = olay.depoTeslimAlir === false ? [FASON_ALANI, await deponunYerleri(db, adim)] : [];
  for (const t of turlar) {
    for (const k of FASON_KALITELERI) for (const yer of depodakiler) await yerden(yer, t, p, k);
    await yerden(FASON_ALANI, t, p, 'serbest');
    for (const k of FASON_KALITELERI) {
      if (k !== 'serbest') await yerden(FASON_ALANI, t, p, k);
      if (yari === null && kaynak !== null) kalan -= await korumali(() => emirParcasiniTasi(db, olay.kisiId, { malzemeId, ...t.adim, kaynak, hedef, miktar: kalan - t.birak, aciklama, kalite: k }));
      if (yari !== null && kaynak !== null) kalan -= (await korumali(() => yariParcayiTasi(db, olay.kisiId, yari, { ...t.adim, kaynaklar: [kaynak], hedef, miktar: kalan - t.birak, aciklama, kaliteler: [k] }))).tasinan;
      if (p.emirPartisi && kaynak !== null) kalan -= await kendiAdiylaTasi(db, olay.kisiId, p, { ...t.adim, hedef, aciklama, miktar: kalan - t.birak, kaliteDurumu: k, yerler: { turler: [], istasyonlar: [], konumlar: [kaynak] } });
      if (k === 'serbest' && yari !== null && kaynak !== null && kalan > t.birak) kalan -= await korumali(() => ortuludenTasi(db, olay.kisiId, yari, { uretimEmriId: h.uretimEmriId, kaynak, hedef, miktar: kalan - t.birak, aciklama, hakki: t.adim.yalnizKendi !== true }));
      await yerden(depoYerleri!, t, p, k);
    }
    if (yari !== null) await elleVerilenden(t, yari);
  }
  const tasinamayan = eksikAdet();
  const eksi = kaynak === null || urun?.girilen === false ? 0 : Math.min(tasinamayan, olay.asimEksi ?? 0);
  await kotuyleTamamlanmaz(tasinamayan, tasinamayan - eksi, p.statuId);
  // 4560 (karar 17.12 madde 3, Risk tur 1): onaylı aşımda önceki adımda sayılmamış parça istasyonda onaylı eksiye düşer, firmaya tam adet
  // gider. Anahtar dönüşün ve önceki adımın kartsız sayımının okuduğu anahtardır (emrin partisi; tedarikçi partili yarı parçada partisiz):
  // önceki adım sonradan sayılınca giriş eksiyi kapatır, dönüş firmada parçayı bulur. Malzemesi yazılı olmayan işte önceki adımın sayımı stoğa
  // yazılmaz; işe üretim girişi de yazılmıyorsa eksiyi kapatan olmazdı, firmada olmayanı dönüş açar (malzemesizParcayiAc).
  if (kaynak === null || eksi <= 0) return tasinamayan;
  const eksiMiktar = adetMiktari(BigInt(eksi) * 1000n, p.birim);
  await korumali(() => onayliEksiGidis(db, olay.kisiId, p, { uretimEmriId: h.uretimEmriId, kaynak, hedef, miktar: eksiMiktar < kalan ? eksiMiktar : kalan, aciklama }));
  return tasinamayan - eksi;
}
export async function fasonHareketiYansit(db: Db, olay: FasonHareketiOlayi): Promise<void> {
  const b = await fasonBaglami(db, olay.hareketId);
  if (!b) return;
  const { h, malzemeId } = b;
  const adim: FasonAdimi = { uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId };
  // 4410 (Risk k3): gidişin taşıması kimliğiyle etiketlenir; düzeltme geri taşırken yalnız bu taşımanın lotunu alır.
  const aciklama = h.yon === 'gidis' ? `${sorgular.FASON_GONDERIMI} · emir ${b.emirNo} · gidis ${String(h.id)}` : `Fason dönüşü · emir ${b.emirNo}`;
  if (h.yon === 'gidis') {
    if (h.adet <= 0) return;
    if (b.dallar !== null) { await dallariGonder(db, olay, { h, malzemeId, dallar: b.dallar, aciklama }); return; }
    if (b.hamlar !== null) {
      const g = { ...adim, emirNo: b.emirNo, opNo: (await isEmriOzeti(db, h.isEmriId))?.opNo ?? 0, adet: h.adet, hedef: await firmaKonumuBul(db, h.firmaId, 'yolda'), aciklama };
      await hammaddeyiGonder(db, olay, g, b.hamlar);
      return;
    }
    if (olay.oncekiIsEmriId === null) return;
    const onceki = await isEmriOzeti(db, olay.oncekiIsEmriId);
    const kaynak = onceki?.istasyonId == null ? null : await sorgular.istasyonKonumu(db, onceki.istasyonId);
    const hedef = await firmaKonumuBul(db, h.firmaId, 'yolda');
    if (b.yari !== null) await gidisOncesi(db, olay, h, [b.yari]);
    // Müşteri sevki aynı satırları kimlik sırasıyla kilitler (fasonPayiyla); parça birkaç yerden alınırken ters sırada beklenmesin.
    await sorgular.parcaSatirlariniKilitle(db, [b.yari ?? { malzemeId, statuId: null }], null);
    const gonder = () => parcayiGonder(db, olay, { h, malzemeId, yari: b.yari, kaynak, hedef, aciklama });
    olay.tasinamayan = b.yari === null ? await gonder() : await kalanEksiyiTamamla(db, olay, { h, malzemeId, emirNo: b.emirNo, yari: b.yari, kaynak }, gonder);
    return;
  }
  const konumlar = await firmaKonumlari(db, h.firmaId);
  if (h.hurdaAdet && h.hurdaAdet > 0) {
    const parcalar = b.dallar !== null ? firmadakiParcalar(b.dallar) : b.hamlar ?? (b.yari !== null ? [b.yari] : []);
    const adet = BigInt(h.hurdaAdet) * 1000n;
    const d = { ...adim, konumlar, aciklama: `${aciklama} · hurda` };
    await korumali(async () => {
      const birak = BigInt(olay.donecekSaglam ?? 0) * 1000n;
      for (const p of parcalar) await yariParcayiDus(db, olay.kisiId, p, { ...d, birak: birak === 0n ? 0n : adetMiktari(birak, p.birim), miktar: await kayipCikisi(db, p, d, h.hurdaAdet!, h.adet) });
      if (parcalar.length === 0) await emirParcasiniDus(db, olay.kisiId, { malzemeId, ...d, miktar: adet });
    });
  }
}
// Kaydı yazılmış hurdanın firmadan düşecek miktarı. ayniKayit: aynı kayıtta dönen, stoğu sonra taşınacak sağlam adet.
async function kayipCikisi(db: Db, p: YariParca, d: FasonAdimi & { konumlar: number[] }, hurda: number, ayniKayit: number): Promise<bigint> {
  const f = await fasonFirmadaki(db, d.isEmriId);
  const firmada = (await firmadakiYariSatirlari(db, d.konumlar, p, d)).reduce((t, b) => t + binde(b.pay), 0n);
  return firmadanCikan({
    gereken: kayipMiktari(BigInt(hurda) * 1000n, p.birim, BigInt(f.hurda - hurda) * 1000n), firmada, sonu: f.adet === 0 && ayniKayit === 0, birim: p.birim, hareket: f.hareket,
  });
}
// Fasondan dönüş yalnız mal kabulle girer (kullanıcı kararları, kart #1289 ve 15.10 B): satır fason işine bağlanır, dönüş kaydı üretim
// emrine buradan yazılır. 1205, 1207 c: mal kabul sağlam ve hurda ayırmaz; dönen adedin hepsi karantinaya karar bekliyor girer, kabul ve
// hatalı kararını GKK adımı verir (gelmeyen parça da orada hatalı sayılır). Parça firmadan (fason, sonra yolda) gelir ve fason adımının
// sayımı gibi yansır; rotadaki seçim belirler: adımın çıkanı varsa (YM, MM; son adımda ürün) o girer ve yarı parça emre sarf edilir, yoksa
// yarı parça adımın statüsüne çevrilir. Girdisiz rotada emrin ürünü olduğu gibi döner. Satırın kartı dönen karttır.
// 4825: firmada kalan, parçanın bugünkü kalitesine bakılmadan sayılır. En iyi kalite önce gelir; red parça karantinaya red girer (önceki
// kalite kararı ve uygunsuzluk bağı silinmez), yeni karar beklemez ve ürüne çevrilmez. saglam: red olmayan adet.
// 4827: firmada görünenden çok girilen adet sessizce kesilmez: işlenen adet yazılır, artanı `pay` ile çağırana döner ve orada sorulur
// (fason-fazlasi.ts). Belgede aynı işin önceki satırı firmadakini bitirdiyse bu satır stok yazmaz, hepsi artandır (hareketId null). Önceki satırların
// stokta görünmeyen adedi sayaca yazılmadığı için açıkta durur; bu satır onu yeniden açık saymaz, yoksa iki satırda fazla tek satırdakinden az çıkar.
export async function fasonIsindenDonus(
  db: Db, kisiId: number, d: { isEmriId: number; malzemeId: number; adet: bigint; konumId: number; alan: string; hasarAdet?: number; retAdet?: number; dogrudanSevk?: boolean; onceki?: { tasinmamis: number }; tam?: { an: string }; soru?: MalzemeSorusu },
): Promise<{ miktar: bigint; hareketId: number | null; adet: bigint; saglam: bigint; uyarilar: string[]; lotsuzKart: number | null; firmada: number; pay: FasonDonusPayi; retAyri: boolean }> {
  // 4394 madde 12: aynı işe iki dönüş (Mal kabul ve Üretim akışı, iki kişi) aynı anda gelirse ikincisi birincinin bitmesini bekler ve
  // firmada kalanı onun ardından okur: dönen sayaç ve üretim girişi iki kez sayılmaz. Kilit işlem boyudur, iş emri başına.
  await islemKilidiAl(db, 'stok_fason_donus', d.isEmriId);
  // Firma kilitten sonra okunur: araya giren firma seçimi parçayı firmasız konumdan taşımıştır.
  const is = await isEmriOzeti(db, d.isEmriId);
  if (!is?.fason) throw dogrulama('Fason işi bulunamadı.', `${d.alan}.fasonIsi`);
  const firmaId = is.kaynak?.tur === 'fason' ? is.kaynak.id : null;
  if (firmaId === null && d.tam === undefined) throw dogrulama(FIRMASIZ_DONUS_TABLODAN, `${d.alan}.fasonIsi`);
  const yalnizHasar = d.adet === 0n && (d.hasarAdet ?? 0) > 0;
  if ((d.adet <= 0n && !yalnizHasar) || d.adet % 1000n !== 0n) throw dogrulama('Fason işinden dönen sağlam adet sıfırdan büyük tam sayıdır.', `${d.alan}.miktar`);
  const once = await fasonFirmadaki(db, d.isEmriId);
  const oncekiAdet = BigInt(once.saglam) * 1000n;
  const plan = await fasonDonusPlani(db, is.uretimEmriId, d.isEmriId, yalnizHasar ? 1000n : d.adet, oncekiAdet);
  if (!plan) throw dogrulama('Fason işinin emri bulunamadı.', `${d.alan}.fasonIsi`);
  if (plan.donenKart !== d.malzemeId) {
    const kart = await malzemeOzeti(db, plan.donenKart);
    throw dogrulama(`Bu fason işinden ${kart?.kod ?? `kart ${String(plan.donenKart)}`} döner (rotadaki seçim).`, `${d.alan}.malzemeId`);
  }
  const aciklama = fasonDonusuAciklamasi(is.emirNo, is.opNo);
  // Parça taşımadan yazılmış eski birleştirme gidişi firmanın konumunu açmamıştır; elle verilenden tamamlanan parça oraya girer (5057).
  if (plan.dalli) await firmaKonumuBul(db, firmaId, 'yolda');
  let konumlar = await firmaKonumlari(db, firmaId);
  const adim: FasonAdimi = { uretimEmriId: is.uretimEmriId, isEmriId: d.isEmriId };
  const soru = d.soru ?? malzemeSorusu(undefined);
  const hareketSayisi = once.hareket + 1;
  const toplamPay = (l: readonly { pay: string }[]): bigint => l.reduce((t, b) => t + binde(b.pay), 0n);
  const tamAdet = (l: readonly { pay: string }[], p: YariParca): bigint => tamAdetSayisi(toplamPay(l), p.birim, hareketSayisi) * 1000n;
  // Birleştirmede dönen adet, bütün dalların parçasının yettiği adettir (5057).
  const enAz = (l: readonly bigint[]): bigint => l.reduce((x, y) => (y < x ? y : x));
  const istenen = d.adet + BigInt(d.hasarAdet ?? 0) * 1000n;
  if (plan.malzemesiz !== true) await eskiGidisiLotunaAl(db, kisiId, plan.parcalar, adim, konumlar, istenen);
  if (plan.dalli) {
    for (const no of [...new Set(plan.parcalar.map((p) => p.malzemeId))].sort((x, y) => x - y)) await elleHavuzunuOnceKilitle(db, is.uretimEmriId, no);
    await sorgular.parcaSatirlariniKilitle(db, plan.parcalar, konumlar);
  }
  const firmadakiler: bigint[] = [];
  if (plan.malzemesiz === true) {
    await malzemesizParcayiAc(db, kisiId, { ...adim, malzemeId: plan.urun, konumlar, yolda: () => firmaKonumuBul(db, firmaId, 'yolda'), ilkSatir: d.onceki === undefined, emirNo: is.emirNo, opNo: is.opNo, istenen, alan: `${d.alan}.fasonIsi` });
    konumlar = await firmaKonumlari(db, firmaId);
  }
  for (const p of plan.parcalar) {
    if (p.hammadde === true) await ondekiHaliniKaldir(db, kisiId, p, { ...adim, konumlar, urunNo: plan.urun, emirNo: is.emirNo });
    let bulunan = await firmadakiYariSatirlari(db, konumlar, p, adim);
    if (tamAdet(bulunan, p) < istenen
      && await firmadakiniElledenTamamla(db, kisiId, p, { ...adim, firmaId, emirNo: is.emirNo, adet: istenen, firmada: bulunan })) {
      konumlar = await firmaKonumlari(db, firmaId);
      bulunan = await firmadakiYariSatirlari(db, konumlar, p, adim);
    }
    if (p.hammadde === true && tamAdet(bulunan, p) < istenen) {
      await firmadakiniStoktanTamamla(db, kisiId, p, { ...adim, firmaId, emirNo: is.emirNo, opNo: is.opNo, adet: istenen, firmada: bulunan, soru });
      konumlar = await firmaKonumlari(db, firmaId);
      bulunan = await firmadakiYariSatirlari(db, konumlar, p, adim);
    }
    firmadakiler.push(tamAdet(bulunan, p));
  }
  const olan = Number(enAz(firmadakiler) / 1000n);
  const depoda = await geriAlinanGidisAdedi(db, is.uretimEmriId, d.isEmriId);
  if (depoda > 0 && Number(istenen / 1000n) > olan - depoda) throw dogrulama(gidisiGeriAlinmis(depoda, Math.max(0, olan - depoda)), `${d.alan}.fasonIsi`);
  const parcaGitmedi = async (): Promise<string> => plan.malzemesiz === 'dalli'
    ? dalliMalzemesizDonus({ eksik: istenen, hedef: (await sorgular.konumKodlari(db, [await firmaKonumuBul(db, firmaId, 'yolda')]))[0]?.kod ?? '' })
    : fasonDonusParcaGitmedi(plan.yari.statuId !== null && (await adimBilgileri(db, [d.isEmriId])).get(d.isEmriId)?.onculOpNolari == null);
  if (olan <= 0 && d.onceki === undefined) {
    const o = (await fasonIsEmirleri(db)).find((x) => x.isEmriId === d.isEmriId);
    const acik = (o?.gonderilen ?? 0) - (o?.donen ?? 0) - (o?.hurda ?? 0);
    throw dogrulama(acik > 0 ? await parcaGitmedi() : FASON_DONUS_HEPSI_DONDU, `${d.alan}.fasonIsi`);
  }
  const girilen = Number(d.adet / 1000n);
  const sayacAcigi = await fasonDonusAcigi(db, is.uretimEmriId, d.isEmriId);
  const acik = sayacAcigi === null ? null : sayacAcigi - (d.onceki?.tasinmamis ?? 0);
  // Adım dönüşe kapalıysa ya da açık yalnız hasarlıya yetiyorsa soru yoktur: reddi aşağıda `fasonDonusuKaydet` verir.
  const kapali = acik === null || (acik <= (d.hasarAdet ?? 0) && (d.onceki === undefined || (d.hasarAdet ?? 0) > 0));
  const pay = kapali || yalnizHasar ? { islenen: Math.min(girilen, olan), fazla: 0, tasinmamis: 0 } : fasonDonusPayi({ girilen, hasar: d.hasarAdet ?? 0, acik, stok: olan });
  const firmada = Math.max(0, acik ?? 0);
  if (pay.islenen === 0 && !yalnizHasar) {
    if (d.onceki !== undefined && (d.hasarAdet ?? 0) === 0 && !kapali) return { miktar: 0n, hareketId: null, adet: 0n, saglam: 0n, uyarilar: [], lotsuzKart: null, firmada, pay, retAyri: false };
    throw dogrulama(d.onceki !== undefined && sayacAcigi !== null && sayacAcigi <= 0 ? FASON_DONUS_HEPSI_DONDU : await parcaGitmedi(), `${d.alan}.fasonIsi`);
  }
  // 4770: üretim girişi tablosu soru sormaz; fazlası mal kabulden girilir.
  if (d.tam !== undefined && pay.islenen < girilen) throw cakisma(firmadaYetmez(pay.islenen));
  const adet = BigInt(pay.islenen) * 1000n;
  // 3708: kaynağında muayeneli fasonda dönüş yalnız adet ve hasar kontrolüyle girer: parça kendi kalitesiyle girer (GKK yok); yalnız red
  // parça karantinaya ayrılır.
  const yol = await fasonYoluOku(db, is.uretimEmriId, d.isEmriId);
  const hasar = d.hasarAdet ?? 0;
  if (yol.malKabul !== 'adet-hasar' && hasar > 0) throw dogrulama('Hasar adedi yalnız kaynağında muayeneli fason dönüşünde girilir.', `${d.alan}.fasonIsi.hasarAdet`);
  const gkkli = yol.malKabul !== 'adet-hasar', bekletenKarar = fasonDonusuKaydi(is.uretimEmriId, is.opNo);
  const { ret } = await fasonDonusuKaydet(db, kisiId, is.uretimEmriId, d.isEmriId, Number(adet / 1000n), hasar, d.tam?.an, d.retAdet);
  const retAyri = ret !== null;
  // Yalnız hasar: parça firmadan düştü, stoğa giren yok.
  if (yalnizHasar) return { miktar: 0n, hareketId: null, adet: 0n, saglam: 0n, uyarilar: [yalnizHasarYazildi(hasar)], lotsuzKart: null, firmada, pay, retAyri };
  // Hasar firmadan düştükten sonra kalan okunur. Karar adetle verilir: bir bölümü red olan adet reddir (138 a, en kötü kalite geçer).
  // Birleşen adet dallar arasında ortaktır: bir dalı red olan adedin öteki dal parçası da ürüne çevrilmez, karantinaya redde girer (5057).
  const parcalar: { p: YariParca; satirlar: Awaited<ReturnType<typeof firmadakiYariSatirlari>>; redOlmayan: Awaited<ReturnType<typeof firmadakiYariSatirlari>>; kendiRedi: bigint }[] = [];
  for (const p of plan.parcalar) {
    const satirlar = await firmadakiYariSatirlari(db, konumlar, p, adim);
    const redOlmayan = satirlar.filter((b) => b.kaliteDurumu !== 'red');
    parcalar.push({ p, satirlar, redOlmayan, kendiRedi: tamAdet(satirlar, p) - tamAdet(redOlmayan, p) });
  }
  const saglamOlan = enAz(parcalar.map((x) => tamAdet(x.redOlmayan, x.p)));
  const redOlan = enAz(parcalar.map((x) => tamAdet(x.satirlar, x.p))) - saglamOlan;
  // Muayenede ret edilen, dönüşte ayrı yazılmıştır: kabul edilen parça yetse de o kadarı red girer.
  const artan = adet > saglamOlan ? adet - saglamOlan : 0n;
  const kalan = artan > BigInt(ret ?? 0) * 1000n ? artan : BigInt(ret ?? 0) * 1000n;
  if (ret !== null && kalan > redOlan) throw dogrulama(RET_FIRMADA_YOK, `${d.alan}.fasonIsi`);
  const red = kalan < redOlan ? kalan : redOlan;
  const saglam = adet - red;
  const redKonumId = red === 0n || gkkli ? d.konumId : await sorgular.ilkKarantinaKonumu(db);
  if (redKonumId === null) throw dogrulama(karantinaYokIletisi(await karantinaEksigiNedeni(db), 'fason'), `${d.alan}.konumId`);
  // Dönenin miktarı sağlam dönüşlerin toplamından gelir; red bölümü aşağı yuvarlanır, küsurat sağlamda kalır.
  const sonuncu = Number(adet / 1000n) + hasar >= once.adet;
  const tasinanlar: { p: YariParca; t: YariTasima; r: YariTasima | null }[] = [];
  for (const { p, satirlar, redOlmayan, kendiRedi } of parcalar) {
    const donen = firmadanCikan({
      gereken: adetMiktari(adet, p.birim, 1, oncekiAdet), firmada: toplamPay(satirlar), sonu: sonuncu, birim: p.birim, hareket: hareketSayisi,
    });
    const redPayi = red === 0n ? 0n : saglam === 0n ? donen : kayipMiktari(red, p.birim);
    const saglamMiktar = red === 0n ? donen : red === kendiRedi && donen === toplamPay(satirlar) ? toplamPay(redOlmayan) : donen - redPayi;
    const t = await yariParcayiTasi(db, kisiId, p, {
      ...adim, kaynaklar: redOlmayan, hedef: d.konumId, miktar: saglamMiktar, aciklama, ...(gkkli ? { hedefKalite: 'karar_bekliyor' as const, bekletenKarar } : {}), dogrudanSevk: d.dogrudanSevk === true,
    });
    const r = red === 0n ? null : await redDonusu(db, kisiId, p, { ...adim, konumlar, hedef: redKonumId, miktar: donen - t.tasinan, adet: red, aciklama, bekletenKarar });
    tasinanlar.push({ p, t, r });
  }
  const digerleri = plan.yari.hammadde === true ? (await ilkAdimMalzemeleri(db, d.isEmriId, plan.yari)).filter((p) => p.malzemeId !== plan.yari.malzemeId) : [];
  // Red dönen adede takılmış öteki malzemeler ürüne girmez, firmada da kalmaz.
  if (red > 0n) await digerleriniDus(db, kisiId, digerleri, { ...adim, konumlar, adet: red, sonu: sonuncu && saglam === 0n, hareket: hareketSayisi, aciklama: `${aciklama} · red` });
  const uyarilar: string[] = [];
  if (red > 0n) uyarilar.push(fasonRedDondu(Number(red / 1000n), d.dogrudanSevk === true));
  // Kontrolsüz dönüşte sağlam sayılan parça hemen kullanılır; firmada red parça da varken hangisinin geldiğini yalnız kişi ayırabilir.
  const redKalan = gkkli ? 0n : (redOlan - red) / 1000n;
  if (redKalan > 0n) uyarilar.push(fasondaRedVar(Number(redKalan)));
  const lotsuzKart = tasinanlar.find((x) => x.t.lotsuz || x.r?.lotsuz === true)?.p.malzemeId ?? null;
  // 3809: karantinaya karar bekliyor giren dönüş Kalite Merkezi'ne görevdir; aynı adımın sonraki dönüşü aynı görevi tazeler.
  // Karantinada parçanın eski kalitesi görünmez: şartlı kabulle giden adet görevde yazılır, karar veren bilmeden serbest bırakmaz.
  if (gkkli && saglam > 0n) {
    // Bir bölümü şartlı olan adet şartlıdır; yuvarlama payı ayrı adet saymaz.
    const adetTavani = (m: bigint, p: YariParca): number => {
      const tam = tamAdetSayisi(m, p.birim, hareketSayisi);
      return Number(m > adetMiktari(tam * 1000n, p.birim) + yuvarlamaPayi(p.birim, hareketSayisi) ? tam + 1n : tam);
    };
    let [buDonus, toplam] = [0, 0];
    for (const { p, t } of tasinanlar) {
      buDonus = Math.max(buDonus, adetTavani(t.sartli, p));
      toplam = Math.max(toplam, adetTavani(binde(await sorgular.sartliDonenToplami(db, is.uretimEmriId, p.malzemeId, aciklama, plan.dalli ? p.statuId : undefined)), p));
    }
    const sartliNotu = toplam === 0 ? '' : ` ${toplam === buDonus ? '' : 'Önceki dönüşlerle birlikte '}${String(toplam)} adedi şartlı kabulle gitmişti.`;
    await bildirimGonder(db, {
      tur: FASON_GKK_GOREVI, kayitNo: is.emirNo, baslik: `Fason dönüşü GKK bekliyor: ${is.emirNo} · OP ${String(is.opNo)}`.slice(0, 200),
      metin: `${String(saglam / 1000n)} adet karantinada, kalite kararı bekliyor.${sartliNotu}`, haric: kisiId, kaynakKimlik: fasonGkkKaynagi(is.uretimEmriId, is.opNo),
      eposta: { ayrinti: await fasonDonusAyrintisi(db, kisiId, is, d.malzemeId, Number(adet / 1000n)) },
    });
  }
  const sonTasima = tasinanlar.at(-1)!;
  const tasimaId = sonTasima.t.sonHareketId ?? sonTasima.r?.sonHareketId ?? null;
  const tasima = (): { miktar: bigint; hareketId: number; adet: bigint; saglam: bigint; uyarilar: string[]; lotsuzKart: number | null; firmada: number; pay: FasonDonusPayi; retAyri: boolean } => {
    if (tasimaId === null) throw dogrulama('Firmada bu işin parçası yok.', `${d.alan}.fasonIsi`);
    return { miktar: sonTasima.t.tasinan + (sonTasima.r?.tasinan ?? 0n), hareketId: tasimaId, adet, saglam, uyarilar, lotsuzKart, firmada, pay, retAyri };
  };
  if (plan.uretim === null) return tasima();
  // Çıktısı olan adımda dönen kart çıktıdır, miktarı adetten gelir; öbüründe taşınanın kendisidir.
  const toplam = red === 0n ? null : plan.uretim.giris === null ? tasima().miktar : await fasonDonusMiktari(db, d.isEmriId, adet);
  if (saglam === 0n) return { ...tasima(), miktar: toplam ?? sonTasima.r!.tasinan };
  let p = saglam === d.adet ? plan.uretim : (await fasonDonusPlani(db, is.uretimEmriId, d.isEmriId, saglam, oncekiAdet))!.uretim!;
  for (const x of tasinanlar) p = tasinanlaYaz(p, x.p, x.t.tasinan, hareketSayisi);
  // 3919: emre eklenen fason adımı parçayı çevirmez (statüsü önceki adımınki); dönüş yalnız taşımadır, parça statüsüyle girer.
  if (p.giris === null && p.cevirme === null && p.sarflar.length === 0 && sonTasima.t.sonHareketId !== null) return tasima();
  // 5517: sonraki operasyonun kendi malzemesi dönüş yerinde aranmaz, ilk operasyondaki gibi seçilen satırlardan düşer.
  const hazir = plan.yari.hammadde !== true && !p.sarflar.some(kendiMalzemesi) ? null : await hammaddeGirdileri(db, p, sonTasima, { uretimEmriId: is.uretimEmriId, isEmriId: d.isEmriId, kisiId, emirNo: is.emirNo, opNo: is.opNo, konumId: d.konumId, urunNo: plan.urun, soru, konumlar, sonu: sonuncu, hareket: hareketSayisi });
  if (hazir !== null) p = hazir.plan;
  const girdiler = hazir === null ? {} : { girdiSatirlari: hazir.satirlar };
  const hareketId = await uretimAdiminiYaz(db, {
    uretimEmriId: is.uretimEmriId, kisiId, konumId: d.konumId, malzemeId: plan.urun, aciklama, kalite: gkkli ? 'karar_bekliyor' : 'serbest', ...(gkkli ? { bekletenKarar } : {}), tasinanStokta: true,
    donenler: tasinanlar.flatMap((x) => x.t.lotlar.map((l) => ({ ...l, malzemeId: x.p.malzemeId, statuId: x.p.statuId }))), oncekiDonen: once.saglam + once.hurda, ...girdiler,
  }, p);
  if (hareketId === null) throw dogrulama('Bu fason işinin adımı stoğa parça çıkarmıyor.', `${d.alan}.fasonIsi`);
  return { miktar: toplam ?? (p.giris !== null ? p.giris.miktar : (p.cevirme?.miktar ?? adetMiktari(adet, plan.yari.birim))), hareketId, adet, saglam, uyarilar, lotsuzKart, firmada, pay, retAyri };
}
async function digerleriniDus(
  db: Db, kisiId: number, parcalar: readonly YariParca[], d: FasonAdimi & { konumlar: number[]; adet: bigint; sonu: boolean; hareket: number; aciklama: string },
): Promise<void> {
  for (const p of parcalar) {
    const firmada = (await firmadakiYariSatirlari(db, d.konumlar, p, d)).reduce((t, b) => t + binde(b.pay), 0n);
    await yariParcayiDus(db, kisiId, p, { ...d, miktar: firmadanCikan({ gereken: kayipMiktari(d.adet, p.birim), firmada, sonu: d.sonu, birim: p.birim, hareket: d.hareket }) });
  }
}
// Fason operasyonunda yazılı malzeme; önceki operasyonun parçası değil.
const kendiMalzemesi = (x: UretimAdimPlani['sarflar'][number]): boolean => x.tasinan !== true && x.statuId === null;
// 5464: ilk operasyonun girdileri. Taşınan ham madde firmadan dönen lotlardan düşer. Öteki malzemeler önce firmada duran lotlarından, gönderimle
// taşınmamış kısmı elle verilenden, kalanı seçilen satırlardan.
async function hammaddeGirdileri(
  db: Db, plan: UretimAdimPlani, donen: { p: YariParca; t: YariTasima }, d: { uretimEmriId: number; isEmriId: number; kisiId: number; emirNo: string; opNo: number; konumId: number; urunNo: number; soru: MalzemeSorusu; konumlar: number[]; sonu: boolean; hareket: number },
): Promise<{ plan: UretimAdimPlani; satirlar: Map<number, GirdiSatiri[]> }> {
  // Sonraki operasyonda dönen parça ham madde değildir, satırını yazım bulur.
  const ilk = donen.p.hammadde === true;
  const satirlar = new Map<number, GirdiSatiri[]>(ilk ? [[donen.p.malzemeId, donen.t.lotlar.map((l) => ({ ...l, konumId: d.konumId }))]] : []);
  const s = plan.sayim;
  const elleden = elleMahsubu(db, d.uretimEmriId, d.urunNo, s === undefined ? null : { uretimEmriId: s.uretimEmriId, opNo: s.opNo, saglam: s.onceki + s.adet }, 'ileri');
  let tasinanYazildi = !ilk || plan.cevirme !== null;
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const x of plan.sarflar) {
    if (!ilk && !kendiMalzemesi(x)) {
      sarflar.push(x);
      continue;
    }
    if (!tasinanYazildi && x.malzemeId === donen.p.malzemeId) {
      tasinanYazildi = true;
      sarflar.push({ ...x, miktar: donen.t.tasinan });
      continue;
    }
    const y = { uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, malzemeId: x.malzemeId, kisiId: d.kisiId, emirNo: d.emirNo, opNo: d.opNo };
    const birim = x.birim ?? '1';
    // Aynı kartın firmada duranı, orada henüz işlenmemiş ilk operasyonun ham maddesidir; sonraki operasyon onu alırsa ilkinin dönüşü eksik kalır.
    const duran = (!ilk && x.malzemeId === donen.p.malzemeId ? [] : await firmadakiYariSatirlari(db, d.konumlar, { malzemeId: x.malzemeId, statuId: null, emirPartisi: false }, d))
      .filter((b) => b.kaliteDurumu === 'serbest' || b.kaliteDurumu === 'sartli').map((b) => ({ konumId: b.konumId, konum: '', partiId: b.partiId, parti: null, kaliteDurumu: b.kaliteDurumu, miktar: binde(b.pay) }));
    const firmadan = basindanAl(duran, firmadanCikan({ gereken: x.miktar, firmada: duran.reduce((t, b) => t + b.miktar, 0n), sonu: d.sonu, birim, hareket: d.hareket }));
    const giden = firmadan.reduce((t, b) => t + b.miktar, 0n);
    const kalan = x.miktar > giden ? x.miktar - giden : 0n, elle = kalan === 0n ? 0n : await elleden(x.malzemeId, x.statuId, x.miktar);
    const secim = await malzemeyiSec(db, { ...y, miktar: kalan > elle ? kalan - elle : 0n }, d.soru);
    const miktar = giden + (kalan > elle ? kalan - elle : 0n);
    await dusulmemisGiris(db, y, d.konumId, secim.eksik, d.soru);
    const yazilan: GirdiSatiri[] = [...firmadan, ...secim.satirlar, ...(secim.eksik > 0n ? [{ konumId: d.konumId, partiId: null, kaliteDurumu: 'serbest' as const, miktar: secim.eksik }] : [])];
    satirlar.set(x.malzemeId, [...(satirlar.get(x.malzemeId) ?? []), ...yazilan]);
    if (miktar > 0n) sarflar.push({ ...x, miktar });
  }
  return { plan: { ...plan, sarflar, cevirme: !ilk || plan.cevirme === null ? plan.cevirme : { ...plan.cevirme, miktar: donen.t.tasinan } }, satirlar };
}
// Dönen parça taşındığı miktarla çevrilir ya da sarf edilir: planın adetten hesapladığı miktar taşınandan yuvarlama payı kadar ayrılabilir.
function tasinanlaYaz(plan: UretimAdimPlani, yari: YariParca, tasinan: bigint, hareket: number): UretimAdimPlani {
  const pay = planPayi(yari.birim, hareket);
  const miktari = (m: bigint): bigint => (m - tasinan <= pay && tasinan - m <= pay ? tasinan : m);
  return {
    ...plan,
    cevirme: plan.cevirme !== null && plan.cevirme.malzemeId === yari.malzemeId && plan.cevirme.kaynakStatuId === yari.statuId ? { ...plan.cevirme, miktar: miktari(plan.cevirme.miktar) } : plan.cevirme,
    sarflar: plan.sarflar.map((x) => (x.tasinan === true && x.malzemeId === yari.malzemeId && x.statuId === yari.statuId ? { ...x, miktar: miktari(x.miktar) } : x)),
  };
}
// Dönüşün red bölümü firmada kalandan karantinaya red girer. Adım parçayı statüye çeviriyorsa red parça da işlenmiştir, o statüye geçer; adımın
// çıktı kartı varsa ürüne çevrilmez, girdi kartı olarak kalır (yeni lot önceki uygunsuzluğun defterinde olmazdı).
async function redDonusu(
  db: Db, kisiId: number, p: YariParca, d: FasonAdimi & { konumlar: number[]; hedef: number; miktar: bigint; adet: bigint; aciklama: string; bekletenKarar: TutanKaydi },
): Promise<YariTasima> {
  const { uretimEmriId, isEmriId, aciklama } = d;
  // Muayenede ret edilen, kabul edilen firmada dururken de döner (5526): önce kırmızı satır boşalır, yetmezse öteki dalın kırmızı olmayanı.
  const satirlar = await firmadakiYariSatirlari(db, d.konumlar, p, d);
  const kaynaklar = [...satirlar.filter((b) => b.kaliteDurumu === 'red'), ...satirlar.filter((b) => b.kaliteDurumu !== 'red')];
  const t = await yariParcayiTasi(db, kisiId, p, { uretimEmriId, isEmriId, kaynaklar, hedef: d.hedef, miktar: d.miktar, aciklama, hedefKalite: 'red', bekletenKarar: d.bekletenKarar });
  const uretim = (await fasonDonusPlani(db, uretimEmriId, isEmriId, d.adet))?.uretim ?? null;
  const c = uretim?.giris === null ? uretim.cevirme : null;
  if (c === null || c === undefined || c.malzemeId !== p.malzemeId || c.kaynakStatuId !== p.statuId) return t;
  let sonHareketId = t.sonHareketId;
  for (const l of t.lotlar) {
    sonHareketId = await statuTasi(db, kisiId, {
      malzemeId: p.malzemeId, partiId: l.partiId, kaynakKonumId: d.hedef, hedefKonumId: d.hedef, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId,
      kaynakKalite: 'red', hedefKalite: 'red', miktar: l.miktar, aciklama, uretimEmriId,
    });
  }
  return { ...t, sonHareketId };
}

async function fasonDonusAyrintisi(db: Db, kisiId: number, is: NonNullable<Awaited<ReturnType<typeof isEmriOzeti>>>, donenKart: number, adet: number) {
  const f = (await fasonIsEmirleri(db)).find((x) => x.isEmriId === is.id);
  const firmaId = is.kaynak?.tur === 'fason' ? is.kaynak.id : null;
  const parca = await malzemeOzeti(db, donenKart);
  return fasonDonusEpostasi({
    opNo: is.opNo, adimAdi: is.ad, firma: firmaId === null ? null : (await firmaAdlari(db, [firmaId])).get(firmaId) ?? null, yapan: (await kisiAdlari(db, [kisiId])).get(kisiId) ?? null,
    parca: { kod: parca?.kod ?? null, ad: parca?.ad ?? null }, adet, giden: f?.gonderilen ?? 0, donen: f?.donen ?? 0,
  });
}

// 4298 (D4 f, madde 9): firmadan firmaya doğrudan giden parça kayıtta TMI'ye girer ve aynı işlemde sonraki firmaya çıkar. Giriş önceden
// denetlenir: arkasında GKK olan dönüş karar bekler (iki komut), hedef 'rota' emirde girişi alan, firması seçili sonraki fasondur.
export async function dogrudanSevkHedefiniDenetle(db: Db, isEmriId: number, alan: string): Promise<{ uretimEmriId: number; isEmriId: number }> {
  const is = await isEmriOzeti(db, isEmriId);
  if (!is?.fason) throw dogrulama('Fason işi bulunamadı.', `${alan}.fasonIsi`);
  if (is.kaynak === null) throw dogrulama(FIRMASIZ_DONUS_TABLODAN, `${alan}.fasonIsi`);
  const emir = await uretimEmriOzeti(db, is.uretimEmriId);
  if (!rotaKontrollu(emir?.kontrolModeli)) throw cakisma(DOGRUDAN_SEVK_HEDEF_YOK);
  if ((await fasonYoluOku(db, is.uretimEmriId, isEmriId)).malKabul === 'gkk') throw cakisma(DOGRUDAN_SEVK_GKK);
  const hedef = await dogrudanSevkHedefi(db, is.uretimEmriId, isEmriId);
  if (hedef === null) {
    // Birleştirme fasonu doğrudan sevkin hedefi olmaz; adım öyle bir fasona giden dal sonuysa neden de çare de başkadır (5057).
    const dalSonu = emir?.malzemeNo != null && await birlesenDallar(db, is.uretimEmriId, emir.malzemeNo, isEmriId) === null && await birlestirmeyeDeger(db, is.uretimEmriId, isEmriId);
    throw cakisma(dalSonu ? BIRLESTIRME_DOGRUDAN_SEVK : DOGRUDAN_SEVK_HEDEF_YOK);
  }
  return { uretimEmriId: is.uretimEmriId, isEmriId: hedef.isEmriId };
}
// Girişin bütün sağlamı girişin konumundan sonraki firmaya çıkar; eksik çıkış (konumda girişten az parça) bütün komutu geri çevirir.
export async function dogrudanSevkCikisi(db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number; adet: bigint; konumId: number }): Promise<void> {
  const r = await fasonGidisiDogrudan(db, kisiId, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, adet: Number(g.adet / 1000n), kaynakKonumId: g.konumId });
  if ((r.tasinamayan ?? 0) > 0) throw cakisma(DOGRUDAN_SEVK_EKSIK);
}
// 3809: fason dönüşünün verilen adedinin stok miktarı (dönen kartın biriminde, binde); GKK kararı adetle verilir, stok bu miktarla yazar.
// onceki: daha önce dönen adet; miktar toplamların farkıdır.
export async function fasonDonusMiktari(db: Db, isEmriId: number, adet: bigint, onceki = 0n): Promise<bigint | null> {
  const is = await isEmriOzeti(db, isEmriId);
  if (!is) return null;
  const plan = await fasonDonusPlani(db, is.uretimEmriId, isEmriId, adet, onceki);
  if (!plan) return null;
  const p = plan.uretim;
  const yari = (): bigint => adetMiktari(adet, plan.yari.birim, 1, onceki);
  if (p === null) return yari();
  return p.giris !== null ? p.giris.miktar : (p.cevirme?.miktar ?? yari());
}
export const siradakiDonusMiktari = async (db: Db, isEmriId: number, adet: bigint): Promise<bigint | null> =>
  fasonDonusMiktari(db, isEmriId, adet, BigInt((await fasonFirmadaki(db, isEmriId)).saglam) * 1000n);
// 4825: fasona giden yarı parçanın FASON_OLCEK adedinin stok miktarı (binde; bir adedinki yuvarlanırdı); emir okunamazsa null.
// 5526: firmadaki muayenede ret edilen parça karar anında firmadaki stokta red olur; kabul edilenle karışmaz, dönüşte karantinaya red girer. Gönderimle
// taşınmamış parça önce dönüşteki gibi tamamlanır; firmada o kadar parça görünmüyorsa karar yazılmaz. Dönen: kalite hareketleri.
export async function firmadakiniRedYap(db: Db, kisiId: number, g: { isEmriId: number; adet: number; aciklama: string }): Promise<number[]> {
  await islemKilidiAl(db, 'stok_fason_donus', g.isEmriId);
  const is = await isEmriOzeti(db, g.isEmriId);
  if (!is?.fason) throw dogrulama('Fason işi bulunamadı.', 'red');
  const firmaId = is.kaynak?.tur === 'fason' ? is.kaynak.id : null;
  const f = await fasonFirmadaki(db, g.isEmriId);
  const plan = await fasonDonusPlani(db, is.uretimEmriId, g.isEmriId, BigInt(g.adet) * 1000n, BigInt(f.saglam) * 1000n);
  // Kartsız parçanın stoğu izlenmez.
  if (plan === null) return [];
  const adim: FasonAdimi = { uretimEmriId: is.uretimEmriId, isEmriId: g.isEmriId };
  // Firmadaki bütün parça istenir: yalnız ret kadarı tamamlansaydı kabul edilen parça yokmuş gibi görünürdü.
  const istenen = BigInt(f.adet) * 1000n;
  let konumlar = await firmaKonumlari(db, firmaId);
  if (plan.malzemesiz === true) {
    await malzemesizParcayiAc(db, kisiId, { ...adim, malzemeId: plan.urun, konumlar, yolda: () => firmaKonumuBul(db, firmaId, 'yolda'), ilkSatir: true, emirNo: is.emirNo, opNo: is.opNo, istenen, alan: 'red' });
    konumlar = await firmaKonumlari(db, firmaId);
  }
  const hareketler: number[] = [];
  for (const p of plan.parcalar) {
    let satirlar = await firmadakiYariSatirlari(db, konumlar, p, adim);
    if (await firmadakiniElledenTamamla(db, kisiId, p, { ...adim, firmaId, emirNo: is.emirNo, adet: istenen, firmada: satirlar })) {
      konumlar = await firmaKonumlari(db, firmaId);
      satirlar = await firmadakiYariSatirlari(db, konumlar, p, adim);
    }
    satirlar = satirlar.filter((b) => b.kaliteDurumu !== 'red' && binde(b.pay) > 0n);
    const olan = satirlar.reduce((t, b) => t + binde(b.pay), 0n);
    const gereken = adetMiktari(BigInt(g.adet) * 1000n, p.birim);
    if (gereken > olan + yuvarlamaPayi(p.birim, f.hareket + 1)) throw cakisma(firmadaRetYetmez(g.adet, Number(tamAdetSayisi(olan, p.birim, f.hareket + 1))));
    let kalan = gereken < olan ? gereken : olan;
    for (const b of satirlar) {
      if (kalan <= 0n) break;
      const miktar = binde(b.pay) < kalan ? binde(b.pay) : kalan;
      hareketler.push(await kaliteDegistir(db, kisiId, {
        malzemeId: p.malzemeId, konumId: b.konumId, partiId: b.partiId, statuId: p.statuId, kaynak: b.kaliteDurumu, hedef: 'red', miktar, uretimEmriId: is.uretimEmriId, aciklama: g.aciklama,
      }));
      kalan -= miktar;
    }
  }
  return hareketler;
}
// Firmada ret edilen parça ret öncesi hâline döner: karar geri alınınca hepsi, uygunsuzluğu kapanınca yalnız lotsuzu (lotlu parçayı uygunsuzluk lotuyla
// bırakır). Hareketler `firmadakiniRedYap`ın yazdıklarıdır; dönen parça kapsam dışıdır. kalan: firmada bulunmayan miktar.
export async function firmadakiRediBirak(
  db: Db, kisiId: number, g: { isEmriId: number; hareketIdler: readonly number[]; yalnizLotsuz: boolean; aciklama: string },
): Promise<{ birakilan: { konumId: number; miktar: bigint; hareketId: number }[]; kalan: bigint }> {
  await islemKilidiAl(db, 'stok_fason_donus', g.isEmriId);
  const is = await isEmriOzeti(db, g.isEmriId);
  const birakilan: { konumId: number; miktar: bigint; hareketId: number }[] = [];
  let kalan = 0n;
  const hareketler = (await sorgular.hareketleriBul(db, g.hareketIdler)).filter((h) => h.hedefKaliteDurumu === 'red' && (!g.yalnizLotsuz || h.partiId === null));
  if (is === null || hareketler.length === 0) return { birakilan, kalan };
  const konumlar = await firmaKonumlari(db, is.kaynak?.tur === 'fason' ? is.kaynak.id : null);
  const plan = await fasonDonusPlani(db, is.uretimEmriId, g.isEmriId, FASON_OLCEK);
  for (const h of hareketler) {
    const p = plan?.parcalar.find((x) => x.malzemeId === h.malzemeId && x.statuId === h.hedefStatuId);
    const satir = p === undefined ? undefined : (await firmadakiYariSatirlari(db, konumlar, p, { uretimEmriId: is.uretimEmriId, isEmriId: g.isEmriId }))
      .find((b) => b.kaliteDurumu === 'red' && b.konumId === h.hedefKonumId && b.partiId === h.partiId);
    const [istenen, olan] = [binde(h.miktar), satir === undefined ? 0n : binde(satir.pay)];
    const miktar = istenen < olan ? istenen : olan;
    kalan += istenen - miktar;
    if (miktar <= 0n) continue;
    const hareketId = await kaliteDegistir(db, kisiId, {
      malzemeId: h.malzemeId, konumId: h.hedefKonumId!, partiId: h.partiId, statuId: h.hedefStatuId, kaynak: 'red', hedef: h.kaynakKaliteDurumu ?? 'serbest', miktar, uretimEmriId: is.uretimEmriId, aciklama: g.aciklama,
    });
    birakilan.push({ konumId: h.hedefKonumId!, miktar, hareketId });
  }
  return { birakilan, kalan };
}
// Uygunsuzluğu kapanınca serbest kalan ret miktarının adedi; firmada: firmanın konumunda duran bölüm.
export async function serbestKalanAdet(db: Db, isEmriId: number, l: readonly { konumId: number; miktar: bigint }[]): Promise<{ adet: number; firmada: number }> {
  const is = await isEmriOzeti(db, isEmriId);
  const konumlar = new Set(await firmaKonumlari(db, is?.kaynak?.tur === 'fason' ? is.kaynak.id : null));
  const birim = await fasonYariMiktari(db, isEmriId);
  const adedi = (x: typeof l): number => fasonAdedi(x.reduce((t, y) => t + y.miktar, 0n), birim) ?? 0;
  const [adet, firmada] = [adedi(l), adedi(l.filter((x) => konumlar.has(x.konumId)))];
  return { adet, firmada: Math.min(adet, firmada) };
}
export async function fasonYariMiktari(db: Db, isEmriId: number): Promise<bigint | null> {
  const is = await isEmriOzeti(db, isEmriId);
  const plan = is === null ? null : await fasonDonusPlani(db, is.uretimEmriId, isEmriId, FASON_OLCEK);
  return plan === null ? null : plan.parcalar.reduce((t, p) => t + adetMiktari(FASON_OLCEK, p.birim), 0n);
}
// 3980: fason adımlarından dönen kartların numarası (satın almanın ön talebinde uygulanan parça; mal kabul "farklı kart" onayı istemez).
// Emri ya da iş emri olmayan adım haritada yoktur.
export async function fasonDonenKartlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, number>> {
  const isler = await isEmriOzetleri(db, [...new Set(isEmriIdleri)]);
  await adimlariHazirla(db, [...isler.keys()]);
  const sonuc = new Map<number, number>();
  for (const is of isler.values()) {
    const no = (await fasonDonusPlani(db, is.uretimEmriId, is.id, 1n))?.donenKart ?? null;
    if (no !== null) sonuc.set(is.id, no);
  }
  return sonuc;
}
// Fason adımının dönüş planı: yarı parça, adımın sayım planı ve dönen kart. Emrin ürünü gidiyorsa (girdisiz rota) plan yoktur, ürün döner.
// parcalar: firmada duran parçalar; birleştirmede dal başına bir tane (5057), öbüründe yarı parçanın kendisi.
async function fasonDonusPlani(db: Db, uretimEmriId: number, isEmriId: number, adet: bigint, onceki = 0n) {
  const emir = await adimOkumasi.emirOzeti(db, uretimEmriId);
  if (!emir || emir.malzemeNo === null) return null;
  const urun = emir.malzemeNo;
  const yari = await isinParcasi(db, uretimEmriId, urun, isEmriId);
  const bilgi = await adimBilgisi(db, isEmriId);
  const dallar = yari === null ? await birlesenDallar(db, uretimEmriId, urun, isEmriId) : null;
  const uretim = (yari !== null || dallar !== null) && bilgi ? await adimPlaniKur(db, uretimEmriId, urun, adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: urun, opNo: bilgi.opNo, uretimEmriId }), bilgi, adet, onceki) : null;
  const urunun: YariParca = { malzemeId: urun, statuId: null, emirPartisi: true, birim: '1' };
  if (dallar !== null && uretim !== null) return { urun, yari: urunun, parcalar: firmadakiParcalar(dallar), dalli: true, uretim, donenKart: uretim.giris?.malzemeId ?? urun, statulu: uretim.giris === null, malzemesiz: false };
  if (!yari || !uretim) {
    const malzemesiz = bilgi === null || bilgi.tasinan !== null ? false : malzemesizIs(bilgi) || 'dalli' as const;
    return { urun, yari: urunun, parcalar: [malzemesiz === true ? { ...urunun, aileLotu: true as const } : urunun], dalli: false, uretim: null, donenKart: urun, statulu: false, malzemesiz };
  }
  const donenKart = uretim.giris !== null ? (uretim.giris.malzemeId ?? urun) : yari.malzemeId;
  return { urun, yari, parcalar: [yari], dalli: false, uretim, donenKart, statulu: uretim.giris === null, malzemesiz: false };
}
// 3708: kaynağında muayene (sonraki adım fason) ve kontrolsüz geçişte fason adımı, parçanın sonraki firmaya gittiği aktarım kaydıyla kapanır;
// stok hareketi yoktur (parça firmadan firmaya geçer, TMI stoğuna girmez). Yetkiyi uç (stok.giris, fason dönüşünü yazan) denetler.
export async function fasonAktar(db: Db, kisiId: number, g: FasonAktarimGovdesi): Promise<{ aktarimId: number; uyarilar?: string[] }> {
  const is = await isEmriOzeti(db, g.isEmriId);
  if (!is?.fason) throw dogrulama('Fason işi bulunamadı.', 'isEmriId');
  if (is.kaynak === null) throw dogrulama(FIRMASIZ_DONUS_TABLODAN, 'isEmriId');
  const yol = await fasonYoluOku(db, is.uretimEmriId, g.isEmriId);
  if (yol.kapanis !== 'aktarim') throw cakisma('Bu fason adımı aktarımla kapanmaz; dönüşü mal kabulden girilir.');
  if (await birlestirmeyeDeger(db, is.uretimEmriId, g.isEmriId)) throw cakisma(BIRLESTIRME_AKTARILMAZ);
  if (yol.sonrakiFirmaId === null) throw dogrulama('Aktarım hedefi yok: sonraki fason adımının firması seçilmemiş.', 'isEmriId');
  const hedefFirmaId = yol.sonrakiFirmaId;
  return korumali(async () => {
    const soru = malzemeSorusu(g.malzemeler);
    await aktarilaniTamamla(db, kisiId, is, is.kaynak!.id, g.saglamAdet + g.hurdaAdet, soru);
    const onceki = (await fasonFirmadaki(db, g.isEmriId)).saglam;
    const sonuc = await fasonAktarimiKaydet(db, kisiId, is.uretimEmriId, g.isEmriId, { saglamAdet: g.saglamAdet, hurdaAdet: g.hurdaAdet, hedefFirmaId });
    await fasonAktarimiYansit(db, kisiId, is, is.kaynak!.id, hedefFirmaId, { saglam: g.saglamAdet, hurda: g.hurdaAdet, onceki }, soru);
    const uyarilar = await malzemeyiSor(db, [{ satir: 0, isEmriId: g.isEmriId, adet: g.saglamAdet + g.hurdaAdet, soru }]);
    const maldan = await girdiMaliUyarisi(db, is.uretimEmriId, g.isEmriId);
    if (maldan !== null && !uyarilar.includes(maldan)) uyarilar.push(maldan);
    return { ...sonuc, ...(uyarilar.length === 0 ? {} : { uyarilar }) };
  });
}
// Adım birleştirme ya da parçası bir birleştirmeye giren dal sonu mu: firmadan firmaya aktarım bir tek parçayı taşır, öteki dallar geride kalır.
async function birlestirmeyeDeger(db: Db, uretimEmriId: number, isEmriId: number): Promise<boolean> {
  const urunNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const bilgi = await adimBilgisi(db, isEmriId);
  if (urunNo === null || bilgi === null) return false;
  if (await birlesenDallar(db, uretimEmriId, urunNo, isEmriId) !== null) return true;
  // Aradaki kontrol adımı parçayı başka yere götürmez; dalın yolundaki sıradaki fason birleştirmenin kendisiyse aktarım oraya gider.
  const yol = dalYolu(bilgi.emirAdimlari, bilgi.opNo);
  if (yol?.birlesir !== true) return false;
  const fasonlar = new Set((await emirAdimlari(db, [uretimEmriId])).filter((a) => a.fason).map((a) => a.opNo));
  const sonraki = yol.adimlar.slice(yol.adimlar.findIndex((a) => a.opNo === bilgi.opNo) + 1).find((a) => fasonlar.has(a.opNo));
  return sonraki !== undefined && sonraki === yol.adimlar.at(-1);
}
// 5607'den önceki gidiş, partinin parçasını firmaya üst işin lotunda yazmıştır: firmadan çıkan kadarı partinin kendi lotuna geçer. Kalanı
// yerinde durur, gidişin düzeltmesi parçayı gittiği lotta arar.
async function ustLotlariniOnceKilitle(db: Db, adim: FasonAdimi, malzemeId: number, partiler: () => Promise<readonly (number | null)[]>): Promise<number[] | null> {
  const ustler = await ustEmirleri(db, adim.uretimEmriId);
  if (ustler.length === 0 || !await ustLotundaMi(db, ustler, await partiler())) return null;
  await elleHavuzunuOnceKilitle(db, adim.uretimEmriId, malzemeId);
  await ustLotlariniKilitle(db, ustler);
  return ustler;
}
async function eskiGidisiLotunaAl(db: Db, kisiId: number, parcalar: readonly YariParca[], adim: FasonAdimi, konumlar: readonly number[], istenen: bigint): Promise<void> {
  const { adet: acik, saglam } = await fasonFirmadaki(db, adim.isEmriId);
  for (const p of parcalar) {
    const duran = () => firmadakiYariSatirlari(db, konumlar, p, adim);
    const ustler = await ustLotlariniOnceKilitle(db, adim, p.malzemeId, async () => (await duran()).map((b) => b.partiId));
    if (ustler === null) continue;
    const satirlar = await duran();
    let kalan = istenen >= BigInt(acik) * 1000n ? null : adetMiktari(istenen, p.birim, 1, BigInt(saglam) * 1000n);
    const alinan = satirlar.flatMap((b) => {
      const pay = binde(b.pay), miktar = kalan === null || pay < kalan ? pay : kalan;
      if (kalan !== null) kalan -= miktar;
      return miktar > 0n ? [{ konumId: b.konumId, partiId: b.partiId, kaliteDurumu: b.kaliteDurumu, miktar }] : [];
    });
    await ustLotundanAl(db, kisiId, { uretimEmriId: adim.uretimEmriId, ustler, malzemeId: p.malzemeId, statuId: p.statuId }, alinan);
  }
}
type AktarilanIs = { id: number; uretimEmriId: number; emirNo: string; opNo: number };
async function aktarilaniTamamla(db: Db, kisiId: number, is: AktarilanIs, firmaId: number, adetSayisi: number, soru: MalzemeSorusu): Promise<void> {
  const adim: FasonAdimi = { uretimEmriId: is.uretimEmriId, isEmriId: is.id };
  const urunNo = (await uretimEmriOzeti(db, is.uretimEmriId))?.malzemeNo ?? null;
  const yari = urunNo === null ? null : await isinParcasi(db, is.uretimEmriId, urunNo, is.id);
  if (urunNo === null || yari === null) return;
  await fasonEmriniKilitle(db, is.id);
  const d = { ...adim, firmaId, emirNo: is.emirNo, adet: BigInt(adetSayisi) * 1000n };
  const firmada = async () => firmadakiYariSatirlari(db, await firmaKonumlari(db, firmaId), yari, adim);
  await eskiGidisiLotunaAl(db, kisiId, [yari], adim, await firmaKonumlari(db, firmaId), d.adet);
  if (yari.hammadde === true) await ondekiHaliniKaldir(db, kisiId, yari, { ...adim, konumlar: await firmaKonumlari(db, firmaId), urunNo, emirNo: is.emirNo });
  await firmadakiniElledenTamamla(db, kisiId, yari, { ...d, firmada: await firmada() });
  if (yari.hammadde === true) await firmadakiniStoktanTamamla(db, kisiId, yari, { ...d, opNo: is.opNo, firmada: await firmada(), soru });
}
// Aktarımda parça ilk firmadan ikinci firmanın Yolda konumuna geçer (gidiş gibi); hurda ilk firmadan düşer. Ürün kartı stok izlemiyorsa yansımaz.
// İlk operasyonun ham maddesi (5464) sonraki firmaya operasyonun parçasına çevrilerek geçer.
async function fasonAktarimiYansit(
  db: Db, kisiId: number, is: AktarilanIs, firmaId: number, hedefFirmaId: number, { saglam, hurda, onceki }: { saglam: number; hurda: number; onceki: number }, soru: MalzemeSorusu,
): Promise<void> {
  const uretimEmriId = is.uretimEmriId, isEmriId = is.id;
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  if (!emir || emir.malzemeNo === null) return;
  const kart = await malzemeOzeti(db, emir.malzemeNo);
  if (!kart || (kart.tur !== 'mamul' && kart.tur !== 'yarimamul')) return;
  const malzemeId = emir.malzemeNo;
  const yari = await isinParcasi(db, uretimEmriId, malzemeId, isEmriId);
  const kaynaklar = await firmaKonumlari(db, firmaId);
  const aciklama = `${sorgular.FASON_AKTARIMI} · emir ${emir.emirNo}`;
  if (saglam > 0) {
    const hedef = await firmaKonumuBul(db, hedefFirmaId, 'yolda');
    const miktar = BigInt(saglam) * 1000n;
    if (yari) {
      const f = await fasonFirmadaki(db, isEmriId);
      const satirlar = await firmadakiYariSatirlari(db, kaynaklar, yari, { uretimEmriId, isEmriId });
      const cikan = firmadanCikan({
        gereken: adetMiktari(miktar, yari.birim, 1, BigInt(f.saglam - saglam) * 1000n), firmada: satirlar.reduce((t, b) => t + binde(b.pay), 0n), sonu: f.adet === 0 && hurda === 0, birim: yari.birim, hareket: f.hareket,
      });
      const t = await yariParcayiTasi(db, kisiId, yari, { uretimEmriId, isEmriId, kaynaklar: satirlar, hedef, miktar: cikan, aciklama });
      const plan = yari.hammadde !== true ? null : (await fasonDonusPlani(db, uretimEmriId, isEmriId, miktar, BigInt(onceki) * 1000n))?.uretim ?? null;
      if (plan !== null) {
        const g = await hammaddeGirdileri(db, tasinanlaYaz(plan, yari, t.tasinan, f.hareket), { p: yari, t }, { ...is, uretimEmriId, isEmriId, kisiId, konumId: hedef, urunNo: malzemeId, soru, konumlar: kaynaklar, sonu: f.adet === 0 && hurda === 0, hareket: f.hareket });
        await uretimAdiminiYaz(db, {
          uretimEmriId, kisiId, konumId: hedef, malzemeId, aciklama, kalite: 'serbest', tasinanStokta: true, girdiSatirlari: g.satirlar,
          donenler: t.lotlar.map((l) => ({ ...l, malzemeId: yari.malzemeId, statuId: null })),
        }, g.plan);
      }
    } else {
      let kalan = miktar;
      for (const kaynak of kaynaklar) {
        if (kalan <= 0n) break;
        kalan -= await emirParcasiniTasi(db, kisiId, { malzemeId, uretimEmriId, isEmriId, kaynak, hedef, miktar: kalan, aciklama });
      }
    }
  }
  if (hurda > 0) {
    const miktar = BigInt(hurda) * 1000n;
    const d = { uretimEmriId, isEmriId, konumlar: kaynaklar, aciklama: `${aciklama} · hurda` };
    if (yari) for (const p of yari.hammadde === true ? await ilkAdimMalzemeleri(db, isEmriId, yari) : [yari]) await yariParcayiDus(db, kisiId, p, { ...d, miktar: await kayipCikisi(db, p, d, hurda, 0) });
    else await emirParcasiniDus(db, kisiId, { malzemeId, ...d, miktar });
  }
}
// Mal kabulün fason kutusu: firmanın açık emirlerindeki fason işleri, rotaya göre dönecek kartla (girdili emirde).
export async function fasonIsleri(db: Db, g: { konumId?: number | undefined; isEmriId?: number | undefined }): Promise<FasonIsleriCevabi> {
  let uygun: (x: { isEmriId: number; firmaId: number | null }) => boolean;
  if (g.isEmriId !== undefined) {
    const isEmriId = g.isEmriId;
    uygun = (x) => x.isEmriId === isEmriId;
  } else {
    const konum = await sorgular.konumBul(db, g.konumId ?? 0);
    if (!konum || konum.tur !== 'fason') throw dogrulama('Fason kutusu bulunamadı.', 'konumId');
    const firmaId = await sorgular.konumFirmasi(db, konum.id);
    if (firmaId === null) return { isler: [] };
    uygun = (x) => x.firmaId === firmaId;
  }
  const isler = (await fasonIsEmirleri(db)).filter((x) => uygun(x) && (x.gonderilen ?? 0) > 0);
  const durumlar = await emirDurumlari(db, isler.map((x) => x.uretimEmriId));
  const muayeneler = await firmadakiMuayeneler(db, isler);
  const sonuc: FasonIsleriCevabi['isler'] = [];
  for (const x of isler) {
    if (!(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(x.uretimEmriId) ?? '')) continue;
    const plan = await fasonDonusPlani(db, x.uretimEmriId, x.isEmriId, 1000n);
    if (!plan) continue;
    const kart = await malzemeOzeti(db, plan.donenKart);
    const yol = await fasonYoluOku(db, x.uretimEmriId, x.isEmriId);
    const sonrakiFirma = yol.kapanis === 'aktarim' && yol.sonrakiFirmaId !== null ? ((await firmaAdlari(db, [yol.sonrakiFirmaId])).get(yol.sonrakiFirmaId) ?? `Firma ${String(yol.sonrakiFirmaId)}`) : null;
    const kontrolModeli = (await uretimEmriOzeti(db, x.uretimEmriId))?.kontrolModeli;
    const dogrudan = rotaKontrollu(kontrolModeli) && yol.malKabul !== 'gkk' ? await dogrudanSevkHedefi(db, x.uretimEmriId, x.isEmriId) : null;
    const dogrudanSevkFirmasi = dogrudan === null ? null : ((await firmaAdlari(db, [dogrudan.firmaId])).get(dogrudan.firmaId) ?? `Firma ${String(dogrudan.firmaId)}`);
    sonuc.push({
      isEmriId: x.isEmriId, emirNo: x.emirNo, opNo: x.opNo, adim: x.adim, gonderilen: x.gonderilen ?? 0, donen: x.donen ?? 0, hurda: x.hurda ?? 0,
      donenKart: { malzemeId: plan.donenKart, kod: kart?.kod ?? null, ad: kart?.ad ?? null, birim: kart?.birim ?? null }, statulu: plan.statulu,
      donusYolu: yol.kapanis === 'aktarim' ? 'aktarim' : yol.malKabul === 'adet-hasar' ? 'adet-hasar' : 'gkk', sonrakiFirma,
      ...(kontrolModeli === undefined ? {} : { kontrolModeli }), dogrudanSevkFirmasi,
      ...(muayeneler.has(x.isEmriId) ? { muayene: muayeneler.get(x.isEmriId)! } : {}),
    });
  }
  return { isler: sonuc };
}

// Sevkiyat teslimi: gönderilen adet firmanın Yolda konumundan fason konumuna geçer; teslim geri alınırsa geri döner.
export async function fasonSevkiYansit(db: Db, olay: FasonSevkiOlayi): Promise<void> {
  for (const hareketId of olay.fasonHareketIdleri) {
    if (olay.kisiId === null) throw new Error('Fason teslimi kişisiz yazılamaz');
    await fasonGidisiniTasi(db, olay.kisiId, hareketId, olay.teslim, olay.teslim ? 'Fason sevkiyatı teslim edildi' : 'Fason sevkiyatı teslimi geri alındı');
  }
}
// Gidiş kendi yazdığı miktarla el değiştirir; taşıması bulunamayan eski gidişte adedin miktarı. Ham maddenin eski gidişi hiç taşımamıştır (5464).
async function gidisinMiktari(db: Db, h: { id: number; uretimEmriId: number; isEmriId: number }, yolda: number, adetten: bigint, yalniz?: YariParca): Promise<bigint> {
  const g = (await fasonFirmadaki(db, h.isEmriId)).gidisler.find((x) => x.id === h.id);
  if (g === undefined) return adetten;
  const gidisKonumlari = await gidisinKonumlari(db, yolda);
  const lotlar = await sorgular.fasonGidisLotlari(db, { uretimEmriId: h.uretimEmriId, gidisKonumlari, gidisId: g.id, islem: g.islem, zaman: g.zaman });
  const miktar = gidisLotKalanlari(yalniz === undefined ? lotlar : lotlar.filter((l) => ayniParca(l, yalniz))).reduce((t, l) => t + l.kalan, 0n);
  if (yalniz?.hammadde === true) return miktar;
  return miktar > 0n && miktar < adetten ? miktar : adetten;
}
async function fasonGidisiniTasi(db: Db, kisiId: number, hareketId: number, fasona: boolean, neden: string): Promise<void> {
  const b = await fasonBaglami(db, hareketId);
  if (!b || b.h.yon !== 'gidis' || b.h.adet <= 0 || b.h.firmaId === null) return;
  const yolda = await firmaKonumuBul(db, b.h.firmaId, 'yolda');
  const fason = await firmaKonumuBul(db, b.h.firmaId, 'fason');
  const [kaynak, hedef] = fasona ? [yolda, fason] : [fason, yolda];
  const aciklama = `${neden} · emir ${b.emirNo}`;
  const adet = BigInt(b.h.adet) * 1000n;
  const yari = b.yari;
  const adim: FasonAdimi = { uretimEmriId: b.h.uretimEmriId, isEmriId: b.h.isEmriId };
  if (b.dallar !== null || b.hamlar !== null) {
    const parcalar = b.hamlar ?? firmadakiParcalar(b.dallar!);
    await korumali(async () => {
      await sorgular.parcaSatirlariniKilitle(db, parcalar, [yolda, fason]);
      for (const p of parcalar) {
        await yariParcayiTasi(db, kisiId, p, { ...adim, kaynaklar: await firmadakiYariSatirlari(db, [kaynak], p, adim), hedef, miktar: await gidisinMiktari(db, b.h, yolda, adetMiktari(adet, p.birim), p), aciklama });
      }
    });
    return;
  }
  await korumali(async () => (yari
    ? yariParcayiTasi(db, kisiId, yari, { ...adim, kaynaklar: await firmadakiYariSatirlari(db, [kaynak], yari, adim), hedef, miktar: await gidisinMiktari(db, b.h, yolda, adetMiktari(adet, yari.birim)), aciklama }).then((x) => x.tasinan)
    : emirParcasiniTasi(db, kisiId, { malzemeId: b.malzemeId, ...adim, kaynak, hedef, miktar: adet, aciklama })));
}

// Firması seçilmeden giden parçanın firması seçildi: adımın firmada kalan parçası, bugünkü kalitesi ve lotuyla, firmasız konumdan firmanın
// fason konumuna geçer. Yazılmış gidiş ve dönüş değişmez; geçiş ayrı addadır ve gidiş sayılmaz, gidişin lotu ilk gidişten okunur. Aynı emrin
// firması seçilmemiş başka fasonunun parçası da aynı yerde duruyorsa yalnız bu adımın açığı kadarı geçer.
export async function fasonFirmasiSecildiYansit(db: Db, olay: FasonFirmasiSecildiOlayi): Promise<void> {
  await islemKilidiAl(db, 'stok_fason_donus', olay.isEmriId);
  const kaynak = await sorgular.firmasizFasonKonumu(db);
  const emir = await uretimEmriOzeti(db, olay.uretimEmriId);
  if (kaynak === null || emir === null || emir.malzemeNo === null) return;
  const malzemeId = emir.malzemeNo;
  const adim: FasonAdimi = { uretimEmriId: olay.uretimEmriId, isEmriId: olay.isEmriId };
  const f = await fasonFirmadaki(db, olay.isEmriId);
  const ortakYer = (await fasonIsEmirleri(db)).some((x) => x.uretimEmriId === olay.uretimEmriId && x.isEmriId !== olay.isEmriId && x.firmaId === null
    && (x.gonderilen ?? 0) > (x.donen ?? 0) + (x.hurda ?? 0));
  const gecen = (duran: bigint, birim: string): bigint => {
    const acik = adetMiktari(BigInt(f.adet) * 1000n, birim);
    return ortakYer && acik < duran ? acik : duran;
  };
  const aciklama = `${FIRMA_SECILDI} · emir ${emir.emirNo}`;
  // Yolda da açılır: gidişte taşınamamış parça sonraki dönüşte elle verilenden oraya tamamlanır.
  await firmaKonumuBul(db, olay.firmaId, 'yolda');
  const hedef = await firmaKonumuBul(db, olay.firmaId, 'fason');
  const yari = await isinParcasi(db, olay.uretimEmriId, malzemeId, olay.isEmriId);
  const parcalar = yari === null ? [] : yari.hammadde === true ? await ilkAdimMalzemeleri(db, olay.isEmriId, yari) : [yari];
  // Birleştirme fasonunun toplamı tablodan yazılmaz; orada firmasız gidiş oluşmaz, parça tek kartta ve hâldedir.
  await korumali(async () => {
    await sorgular.parcaSatirlariniKilitle(db, yari === null ? [{ malzemeId, statuId: null }] : parcalar, [kaynak, hedef]);
    const toplam = (satirlar: readonly { pay: string }[]): bigint => satirlar.reduce((t, b) => t + binde(b.pay), 0n);
    if (yari === null) {
      const duran = toplam(await fasonUrunSatirlari(db, kaynak, malzemeId, adim));
      if (duran > 0n) await emirParcasiniTasi(db, olay.kisiId, { malzemeId, ...adim, kaynak, hedef, miktar: gecen(duran, '1'), aciklama });
      return;
    }
    for (const p of parcalar) {
      const satirlar = await firmadakiYariSatirlari(db, [kaynak], p, adim);
      const duran = toplam(satirlar);
      if (duran > 0n) await yariParcayiTasi(db, olay.kisiId, p, { ...adim, kaynaklar: satirlar, hedef, miktar: gecen(duran, p.birim), aciklama });
    }
  });
}

// ---- Fason gidiş düzeltmesi (4410) -----------------------------------------------------------------------------------------------
// Fazla yazılmış gidişin parçası firmadan (önce Yolda, sonra fason konumu; dönüşteki sıra) hedefe döner: verilen konum, yoksa önceki adımın
// istasyonu. Yalnız gidişin kendi taşımasının lot, statü ve kalite anahtarı alınır (Risk k3); kalitesi firmadayken değişmiş parça aynı
// lotun bugünkü kalitesinden, yalnız emrin payı kadar döner. Kayıt taşınandan fazlaysa düzeltme önce hiç taşınmamış adedi düşürür
// (gidisGeriMiktari); dönecek parça yoksa döneceği yer de aranmaz. Firmada lotta yeterli parça yoksa eksi onayı istenir
// (stok.eksi-onayla); onaylıysa Yolda eksiye düşer.
// Taşımanın hangi gidişin olduğu bilinemez ve firmada parça varsa durur: başka lotun dönmesi izlenebilirliği geri dönülmez bozar.
export const FASON_TERS_HEDEF_YOK = 'Parçanın döneceği yeri seçin.';
export const FASON_TERS_HEDEF_FIRMA = 'Parça firmanın konumuna dönemez; atölyede bir yer seçin.';
export const FASON_TERS_LOT_YOK = 'Bu gidişin lotu bulunamadı.';
export async function fasonGidisiDuzeltildiYansit(db: Db, olay: FasonGidisiDuzeltildiOlayi): Promise<void> {
  const b = await fasonBaglami(db, olay.gidisHareketId);
  if (!b) return;
  const yolda = await firmaKonumuBul(db, olay.firmaId, 'yolda');
  const fason = await firmaKonumuBul(db, olay.firmaId, 'fason');
  const firmadakiler = yolda === fason ? [yolda] : [yolda, fason];
  const gidisKonumlari = await gidisinKonumlari(db, yolda);
  const gidisLotlari = await sorgular.fasonGidisLotlari(db, {
    uretimEmriId: olay.uretimEmriId, gidisKonumlari, gidisId: olay.gidisHareketId, islem: olay.gidisIslemi, zaman: olay.gidisZamani,
  });
  if (gidisLotlari.length === 0) {
    if (!(await sorgular.etiketsizGidisTasimasiVar(db, olay.uretimEmriId, gidisKonumlari))) return;
    for (const no of new Set(b.dallar?.map((p) => p.malzemeId) ?? [b.yari?.malzemeId ?? b.malzemeId])) {
      if (binde(await sorgular.konumlardakiKart(db, no, firmadakiler)) > 0n) throw cakisma(FASON_TERS_LOT_YOK);
    }
    return;
  }
  const adim: FasonAdimi = { uretimEmriId: olay.uretimEmriId, isEmriId: olay.isEmriId }, { yari } = b;
  const isinPayi = async () => (yari === null ? [] : firmadakiYariSatirlari(db, firmadakiler, yari, adim));
  const ustler = await ustLotlariniOnceKilitle(db, adim, gidisLotlari[0]!.malzemeId, async () => [...gidisLotlari, ...await isinPayi()].map((l) => l.partiId));
  // Firmada işin kalan gidişlerinin toplamı kadar kalsın diye geri gelen, toplamların farkıdır.
  const f = await fasonFirmadaki(db, olay.isEmriId);
  const once = f.gidisler.filter((g) => g.id < olay.gidisHareketId).reduce((t, g) => t + g.net, 0);
  const geriMiktari = (birim: string, lotlar: readonly (sorgular.GidisLotu & { kalan: bigint })[]): bigint => {
    const adedinMiktari = (adet: number, onceki: number): bigint => adetMiktari(BigInt(adet) * 1000n, birim, 1, BigInt(onceki) * 1000n);
    return gidisGeriMiktari({
      tasinan: lotlar.reduce((t, l) => t + l.kalan, 0n), oncekiKayit: adedinMiktari(olay.net + olay.adet, once), yeniKayit: adedinMiktari(olay.net, once),
      duzeltilen: adedinMiktari(olay.adet, f.giden), pay: yuvarlamaPayi(birim, f.hareket),
    });
  };
  // 5057: birleştirmede her dalın parçası kendi istasyonuna döner; kişi yer seçtiyse hepsi oraya.
  const donusler: { lotlar: (sorgular.GidisLotu & { kalan: bigint })[]; miktar: bigint; hedef: number }[] = [];
  const aciklama = `${sorgular.FASON_GIDIS_DUZELTMESI} · emir ${b.emirNo} · gidis ${String(olay.gidisHareketId)}`;
  const hamYerleri = new Set<number>();
  if (b.hamlar !== null) {
    for (const p of b.hamlar) {
      const lotlar = gidisLotKalanlari(gidisLotlari.filter((l) => ayniParca(l, p)));
      const miktar = geriMiktari(p.birim, lotlar);
      if (miktar <= 0n) continue;
      if (olay.hedefKonumId !== null) { donusler.push({ lotlar, miktar, hedef: await gidisHedefi(db, olay) }); continue; }
      const kaynaklar = await sorgular.gidisinHamKaynaklari(db, { uretimEmriId: olay.uretimEmriId, malzemeId: p.malzemeId, gidisKonumlari, gidisId: olay.gidisHareketId });
      for (const { kaynak: k, miktar: m } of hamDonusYerleri(kaynaklar, miktar)) {
        if (!k.aktif) throw dogrulama(FASON_TERS_HEDEF_YOK, 'hedefKonumId');
        hamYerleri.add(k.konumId);
        donusler.push({ lotlar: lotlar.filter((l) => l.partiId === k.partiId), miktar: m, hedef: k.konumId });
      }
    }
    if (donusler.length === 0) return;
  } else if (b.dallar === null) {
    const lotlar = gidisLotKalanlari(gidisLotlari);
    const miktar = geriMiktari(b.yari?.birim ?? '1', lotlar);
    if (miktar <= 0n) return;
    donusler.push({ lotlar, miktar, hedef: await gidisHedefi(db, olay) });
  } else {
    for (const p of firmadakiParcalar(b.dallar)) {
      const lotlar = gidisLotKalanlari(gidisLotlari.filter((l) => ayniParca(l, p)));
      let kalan = geriMiktari(p.birim, lotlar);
      const dallar = b.dallar.filter((x) => ayniParca(x, p));
      for (const [i, dal] of dallar.entries()) {
        const payi = adetMiktari(BigInt(olay.adet) * 1000n, dal.birim);
        const miktar = i === dallar.length - 1 || payi > kalan ? kalan : payi;
        if (miktar <= 0n) continue;
        kalan -= miktar;
        const hedef = olay.hedefKonumId === null ? dal.istasyonKonumId : await gidisHedefi(db, olay);
        if (hedef === null) throw dogrulama(FASON_TERS_HEDEF_YOK, 'hedefKonumId');
        donusler.push({ lotlar, miktar, hedef });
      }
    }
    await sorgular.parcaSatirlariniKilitle(db, b.dallar, [yolda, fason]);
  }
  const tasi = async (l: Pick<sorgular.GidisLotu, 'malzemeId' | 'partiId' | 'statuId' | 'kaliteDurumu'>, hedef: number, kaynak: number, m: bigint, onayliEksi: boolean): Promise<void> => {
    const anahtar = { malzemeId: l.malzemeId, partiId: l.partiId, statuId: l.statuId, kaliteDurumu: l.kaliteDurumu };
    await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: l.malzemeId, miktar: bindenMetin(m), kisiId: olay.kisiId, partiId: l.partiId, partiSecimi: l.partiId === null ? null : 'kisi',
      kaynakKonumId: kaynak, hedefKonumId: hedef, kaynakStatuId: l.statuId, hedefStatuId: l.statuId, kaynakKaliteDurumu: l.kaliteDurumu,
      hedefKaliteDurumu: l.kaliteDurumu, uretimEmriId: olay.uretimEmriId, aciklama, onayliEksi,
    }));
    await bakiyeDegistir(db, { ...anahtar, konumId: kaynak, fark: -m });
    await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: m, ilkGiris: new Date().toISOString() });
    if (ustler !== null) await ustLotundanAl(db, olay.kisiId, { uretimEmriId: olay.uretimEmriId, ustler, malzemeId: l.malzemeId, statuId: l.statuId }, [{ konumId: hedef, partiId: l.partiId, kaliteDurumu: l.kaliteDurumu, miktar: m }]);
  };
  const geriTasi = async ({ lotlar, miktar, hedef }: (typeof donusler)[number]): Promise<void> => {
    let kalan = miktar;
    const eksikler: { l: sorgular.GidisLotu; m: bigint; mevcut: bigint }[] = [];
    for (const l of lotlar) {
      const anahtar = { malzemeId: l.malzemeId, partiId: l.partiId, statuId: l.statuId, kaliteDurumu: l.kaliteDurumu };
      let lotKalan = l.kalan < kalan ? l.kalan : kalan;
      if (lotKalan <= 0n) continue;
      kalan -= lotKalan;
      l.kalan -= lotKalan;
      await siraliKilitle(db, { ...anahtar, konumId: yolda }, { ...anahtar, konumId: fason }, { ...anahtar, konumId: hedef });
      let mevcut = 0n;
      for (const kaynak of firmadakiler) {
        const bk = await sorgular.bakiyeKilitle(db, l.malzemeId, kaynak, l.partiId, l.statuId, l.kaliteDurumu);
        const olan = bk === null ? 0n : binde(bk.miktar);
        if (olan > 0n) mevcut += olan;
        const m = olan < lotKalan ? olan : lotKalan;
        if (m <= 0n) continue;
        await tasi(l, hedef, kaynak, m, false);
        lotKalan -= m;
      }
      // Dönüş önce partinin kendi lotunu harcar; 5607'den önceki gidişten kalan payı üst işin lotundadır ve oradan geçer (5619).
      for (const pay of lotKalan > 0n && ustler !== null ? await isinPayi() : []) {
        const kalanPay = binde(pay.pay), m = kalanPay < lotKalan ? kalanPay : lotKalan;
        if (m <= 0n || pay.partiId === l.partiId || pay.kaliteDurumu !== l.kaliteDurumu || !await ustLotundaMi(db, ustler!, [pay.partiId])) continue;
        const [gecen] = await ustLotundanAl(db, olay.kisiId, { uretimEmriId: olay.uretimEmriId, ustler: ustler!, malzemeId: l.malzemeId, statuId: l.statuId }, [{ konumId: pay.konumId, partiId: pay.partiId, kaliteDurumu: pay.kaliteDurumu, miktar: m }]);
        await tasi({ ...l, partiId: gecen!.partiId }, hedef, pay.konumId, m, false);
        lotKalan -= m;
      }
      if (lotKalan > 0n) eksikler.push({ l, m: lotKalan, mevcut });
    }
    const emirler = eksikler.length === 0 ? [] : await kendiEmirleri(db, { uretimEmriId: olay.uretimEmriId, isEmriId: b.h.isEmriId });
    for (const e of eksikler) {
      for (const kaliteDurumu of KALITE_DURUMLARI.filter((x) => x !== e.l.kaliteDurumu)) {
        const anahtar = { malzemeId: e.l.malzemeId, partiId: e.l.partiId, statuId: e.l.statuId, kaliteDurumu };
        await siraliKilitle(db, { ...anahtar, konumId: yolda }, { ...anahtar, konumId: fason }, { ...anahtar, konumId: hedef });
        for (const kaynak of firmadakiler) {
          const bk = e.m <= 0n ? null : await sorgular.bakiyeKilitle(db, anahtar.malzemeId, kaynak, anahtar.partiId, anahtar.statuId, kaliteDurumu);
          if (bk === null || binde(bk.miktar) <= 0n) continue;
          const pay = await firmadakiPay(db, { ...anahtar, konumId: kaynak }, binde(bk.miktar), emirler);
          const m = pay < e.m ? pay : e.m;
          if (m <= 0n) continue;
          await tasi(anahtar, hedef, kaynak, m, false);
          e.m -= m;
          e.mevcut += m;
        }
      }
      if (e.m <= 0n) continue;
      const onayli = dusumDenetle(bindenMetin(e.mevcut), bindenMetin(e.mevcut + e.m), olay.eksiOnay);
      await tasi(e.l, hedef, yolda, e.m, onayli);
    }
  };
  await korumali(async () => { for (const d of donusler) await geriTasi(d); });
  if (b.hamlar === null) return;
  const neden = `${sorgular.FASON_GONDERIMI} · emir ${b.emirNo} · gidis ${String(olay.gidisHareketId)}`;
  for (const p of b.hamlar) await gidisinAyirdiginiBirak(db, { malzemeId: p.malzemeId, uretimEmriId: olay.uretimEmriId, neden, kisiId: olay.kisiId });
  if (hamYerleri.size === 0) return;
  // Eksik malzemeyle gitmiş gidişte dönen miktar azalan adedin malzemesinden azdır: adet değil miktar yazılır.
  const kartlar = await malzemeOzetleri(db, b.hamlar.map((p) => p.malzemeId));
  const donen = b.hamlar.map((p) => ({ k: kartlar.get(p.malzemeId), miktar: donusler.filter((x) => x.lotlar[0]?.malzemeId === p.malzemeId).reduce((t, x) => t + x.miktar, 0n) })).filter((x) => x.miktar > 0n);
  olay.uyarilar.push(malzemesiDondu(donen.map((x) => ({ ad: x.k?.kod ?? x.k?.ad ?? '', miktar: `${bindenMetin(x.miktar)} ${x.k?.birim ?? ''}`.trim() })), (await sorgular.konumKodlari(db, [...hamYerleri])).map((k) => k.kod)));
}
export async function gidisHedefi(db: Db, olay: Pick<FasonGidisiDuzeltildiOlayi, 'hedefKonumId' | 'oncekiIsEmriId'>): Promise<number> {
  if (olay.hedefKonumId !== null) {
    const k = await aktifKonum(db, olay.hedefKonumId, 'hedefKonumId');
    if (k.tur === 'yolda' || k.tur === 'fason' || await sorgular.firmaYeriMi(db, k.id)) throw dogrulama(FASON_TERS_HEDEF_FIRMA, 'hedefKonumId');
    return k.id;
  }
  const onceki = olay.oncekiIsEmriId === null ? null : await isEmriOzeti(db, olay.oncekiIsEmriId);
  const konum = onceki?.istasyonId == null ? null : await sorgular.istasyonKonumu(db, onceki.istasyonId);
  if (konum === null) throw dogrulama(FASON_TERS_HEDEF_YOK, 'hedefKonumId');
  return konum;
}

// ---- Ürün sevki (235 a) ---------------------------------------------------------------------------------------------------------
// Sevkiyatta ürün işi durum değiştirince (E-12) emrin ürünü yola çıkışta müşteri firmasının Yolda konumuna geçer, teslimde Yolda'dan
// sevk çıkışıyla düşer; geri dönüşler bu hareketleri geri alır, parça geldiği konuma döner. Lot, statü ve kalite korunur. Firmasız
// noktada Yolda adımı yoktur: teslim parçayı bulunduğu konumdan düşer. Red parça çıkar, hareketin açıklaması bunu söyler (147 b).
// İş kimliği açıklamadadır: geri alma aynı işin hareketlerini bulur, aynı emrin başka işine dokunmaz.
export const RED_EKI = ' · red parça';
// 1222 a: açık uygunsuzluğu (NCR) olan partiler Kalite Merkezi'nindir; stok onu ithal edemez, bağı sunucu/kablolama.ts kurar.
// Kayıt yokken hiçbir parti açık NCR'li sayılmaz.
export type AcikNcrPartiCozucusu = (db: Db, partiIdler: readonly number[]) => Promise<ReadonlySet<number>>;
let acikNcrPartiCozucu: AcikNcrPartiCozucusu | null = null;
export function acikNcrPartiCozucusuKaydet(cozucu: AcikNcrPartiCozucusu): void { acikNcrPartiCozucu = cozucu; }
export const acikNcrPartileri = async (db: Db, bakiyeler: readonly { partiId: number | null }[]): Promise<ReadonlySet<number>> =>
  acikNcrPartiCozucu === null || bakiyeler.length === 0 ? new Set() : acikNcrPartiCozucu(db, [...new Set(bakiyeler.flatMap((b) => (b.partiId === null ? [] : [b.partiId])))]);
const ncrEngelMetni = (ncrEngelli: bigint, birim = 'adet'): string => (ncrEngelli > 0n ? ` ${bindenMetin(ncrEngelli)} ${birim} açık uygunsuzluk (NCR) kaydında; sevk edilemez.` : '');

const fasonEngelMetni = (ayrilan: bigint, birim = 'adet'): string => (ayrilan > 0n ? ` ${bindenMetin(ayrilan)} ${birim} fasona gidecek; müşteriye sevk edilemez.` : '');

// 1059 a: yetmeyen sevk reddedilmez; eksik son seçilen lota eklenir, o lot bulunduğu konumda eksiye düşer (sonraki giriş tamamlar).
// Kalite kararı bekleyen, karantinadaki, açık NCR'li ya da fasona gidecek (5031) parça varken, ya da emrin hiç parçası yokken (eksiye düşecek lot ve konum yok)
// reddedilir. Eksik red olmayan son lota yazılır: eksiye düşen miktar red parça sayılmasın.
function sevkEksiginiYukle(etiket: string, istenen: bigint, r: ReturnType<typeof sevkKaynaklariSec>, birim = 'adet'): void {
  if (r.eksik === 0n) return;
  const ileti = `${etiket}: sevk için ${bindenMetin(istenen)} ${birim} gerekli, stokta ${bindenMetin(istenen - r.eksik)} ${birim} var.`;
  const kalite = r.engelli > 0n ? ` ${bindenMetin(r.engelli)} ${birim} kalite kararı bekliyor ya da karantinada; sevk edilemez.` : '';
  if (r.engelli > 0n || r.ncrEngelli > 0n || r.fasonaAyrilan > 0n) throw cakisma(`${ileti}${kalite}${ncrEngelMetni(r.ncrEngelli, birim)}${fasonEngelMetni(r.fasonaAyrilan, birim)}`);
  const son = r.secim.findLast((b) => b.kaliteDurumu !== 'red') ?? r.secim.at(-1);
  if (son === undefined) throw cakisma(`${ileti} Eksiye düşecek lot yok.`);
  son.alinan += r.eksik;
}

// Taşınan ya da düşülen red parça ve eksiye düşen miktar döner: sevkiyat uyarıyı kullanıcıya gösterir.
async function sevkTasi(db: Db, kisiId: number, s: UrunSevkSatiri, malzemeId: number, emirNo: string, adim: 'yola' | 'teslim', hedef: number | null): Promise<{ red: bigint; eksi: bigint }> {
  const istenen = s.adet === null ? null : sevkAdediBinde(s.adet);
  if (istenen === null) throw gecersiz(`Emir ${emirNo}: sevk adedi bilinmiyor; stok yazılamaz.`);
  if (istenen <= 0n) return { red: 0n, eksi: 0n };
  const yolda = adim === 'teslim' && s.firmaId !== null ? await firmaKonumuBul(db, s.firmaId, 'yolda') : null;
  const bakiyeler = yolda === null
    ? await fasonPayiyla(db, malzemeId, istenen, () => sorgular.emrinSevkBakiyeleri(db, malzemeId, s.uretimEmriId))
    : (await sorgular.istasyondakiEmirBakiyeleri(db, yolda, malzemeId, s.uretimEmriId)).map((b) => ({ ...b, konumId: yolda, konumTuru: 'yolda' as const }));
  const r = sevkKaynaklariSec<SevkBakiyesi>(bakiyeler, istenen, await acikNcrPartileri(db, bakiyeler));
  sevkEksiginiYukle(`Emir ${emirNo}`, istenen, r);
  return sevkSeciminiYaz(db, kisiId, r.secim, { malzemeId, uretimEmriId: s.uretimEmriId, hedef, aciklama: sevkAciklamasi(s.isId, emirNo, adim) });
}
// Seçilen bakiyeler hedefe taşınır ya da (hedef yoksa) sevk çıkışıyla düşer; red parçanın açıklaması ekini taşır.
async function sevkSeciminiYaz(
  db: Db, kisiId: number, secim: readonly (SevkBakiyesi & { alinan: bigint })[], d: { malzemeId: number; uretimEmriId: number | null; hedef: number | null; aciklama: string },
): Promise<{ red: bigint; eksi: bigint; hareketIdler: number[] }> {
  const { malzemeId, hedef, aciklama } = d;
  let red = 0n, eksi = 0n;
  const hareketIdler: number[] = [];
  // Satırlar öncelik sırasıyla yazılır (alan önce); fason gönderimi ürünün satırlarını kimlik sırasıyla kilitlediğinden hepsi önce aynı sırayla alınır.
  await siraliKilitle(db, ...secim.flatMap((b) => [b.konumId, hedef].map((konumId) => ({ malzemeId, konumId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu }))));
  for (const b of secim) {
    if (b.kaliteDurumu === 'red') red += b.alinan;
    const anahtar = { malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu };
    await siraliKilitle(db, { ...anahtar, konumId: b.konumId }, { ...anahtar, konumId: hedef });
    const eksik = await kilitliEksik(db, { ...anahtar, konumId: b.konumId }, b.alinan);
    eksi += eksik;
    hareketIdler.push(await sorgular.hareketYaz(db, hareket({
      tur: hedef === null ? 'cikis' : 'transfer', malzemeId, miktar: bindenMetin(b.alinan), kisiId, partiId: b.partiId, partiSecimi: b.partiId === null ? null : 'kisi',
      kaynakKonumId: b.konumId, hedefKonumId: hedef, kaynakStatuId: b.statuId, hedefStatuId: hedef === null ? null : b.statuId,
      kaynakKaliteDurumu: b.kaliteDurumu, hedefKaliteDurumu: hedef === null ? null : b.kaliteDurumu, onayliEksi: eksik > 0n, cikisNedeni: hedef === null ? 'sevk' : null,
      uretimEmriId: d.uretimEmriId, aciklama: b.kaliteDurumu === 'red' ? aciklama + RED_EKI : aciklama,
    })));
    await bakiyeDegistir(db, { ...anahtar, konumId: b.konumId, fark: -b.alinan });
    if (hedef !== null) await bakiyeDegistir(db, { ...anahtar, konumId: hedef, fark: b.alinan, ilkGiris: new Date().toISOString() });
  }
  return { red, eksi, hareketIdler };
}
async function sevkiGeriAl(db: Db, kisiId: number, s: UrunSevkSatiri, emirNo: string, adim: 'yola' | 'teslim'): Promise<void> {
  const aciklama = sevkAciklamasi(s.isId, emirNo, adim);
  const geri = `Ürün sevki geri alındı · iş ${String(s.isId)} · emir ${emirNo}`;
  for (const id of await sorgular.geriAlinmamisSevkHareketleri(db, s.uretimEmriId, aciklama, RED_EKI)) await tersCevir(db, kisiId, id, false, geri);
}

// Dönen: red parça uyarıları (147 b), Türkçe; sevkiyat komut cevabında gösterir. Uyarı yalnız ileri adımda (yola çıkış, teslim) verilir.
export async function urunSevkiYansit(db: Db, olay: UrunSevkiOlayi): Promise<string[]> {
  const adimlar = urunSevkAdimlari(olay.onceki, olay.yeni);
  const uyarilar: string[] = [];
  if (adimlar.length === 0) return uyarilar;
  if (olay.kisiId === null) throw gecersiz('Ürün sevki kişisiz yazılamaz.');
  const kisiId = olay.kisiId;
  // Fason gönderimi önce emri, sonra stoğu kilitler; hareket de emre başvurur. İşin bütün emirleri ilk stok satırından önce, kimlik sırasıyla alınır.
  for (const id of [...new Set(olay.satirlar.map((s) => s.uretimEmriId))].sort((x, y) => x - y)) await emriStoktanOnceKilitle(db, id);
  // Fason payı ürünün bütün satırlarını (yoldakiler dahil) kilitler: sevk de hepsini aynı sırayla baştan alır; birinin satırını tutarken ötekini beklemesin.
  await sorgular.parcaSatirlariniKilitle(db, await sorgular.emirlerinSevkHalleri(db, olay.satirlar.map((s) => s.uretimEmriId)), null);
  for (const s of olay.satirlar) {
    const emir = await uretimEmriOzeti(db, s.uretimEmriId);
    if (!emir || emir.malzemeNo === null) continue;
    const malzemeId = emir.malzemeNo;
    const o = await malzemeOzeti(db, malzemeId);
    // Stoğa ürün kartıyla girmeyen emrin (mamul ve yarı mamul dışı, adımsız eski emir) ürününü stok izlemez.
    if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) continue;
    const { red, eksi } = await korumali(async () => {
      const enCok = { red: 0n, eksi: 0n };
      for (const a of adimlar) {
        let r = { red: 0n, eksi: 0n };
        if (a === 'yola_cik') {
          if (s.firmaId !== null) r = await sevkTasi(db, kisiId, s, malzemeId, emir.emirNo, 'yola', await firmaKonumuBul(db, s.firmaId, 'yolda'));
        } else if (a === 'teslim') r = await sevkTasi(db, kisiId, s, malzemeId, emir.emirNo, 'teslim', null);
        else await sevkiGeriAl(db, kisiId, s, emir.emirNo, a === 'teslim_geri' ? 'teslim' : 'yola');
        if (r.red > enCok.red) enCok.red = r.red;
        if (r.eksi > enCok.eksi) enCok.eksi = r.eksi;
      }
      return enCok;
    });
    // Havuzdan doğrudan teslimde aynı parça iki adımda geçer: uyarı bir kez, büyük miktarla.
    if (red > 0n) uyarilar.push(`Emir ${emir.emirNo}: ${bindenMetin(red)} adet red parça sevk edildi.`);
    if (eksi > 0n) uyarilar.push(`Emir ${emir.emirNo}: ${bindenMetin(eksi)} adet stokta yoktu, eksiye düştü; sonraki giriş tamamlar.`);
  }
  return uyarilar;
}

// ---- Depo sevk (944, 962 a, 966 b) ----------------------------------------------------------------------------------------------
// Sevkiyatın tetiklediği kalemde stok depoda oynar: ürün sevk çıkışıyla düşer, fason gidişi parçayı firmanın fason konumuna geçirir,
// geliş mal kabulle girer (satır kalemi taşır). Emirsiz fason gönderimi (4731) emirsiz-fason.ts'dedir. Öteki elle kalemde stok oynamaz:
// malzemesi ve lotu belli değildir, gerekirse elle çıkış yazılır.
export type FasonGidisYazici = (db: Db, kisiId: number, g: { uretimEmriId: number; isEmriId: number; adet: number; sevkKalemiId: number; depoTeslimAlir: boolean }) => Promise<{ hareketId: number; tasinamayan: number | null; uyari?: string }>;
let fasonGidisYazici: FasonGidisYazici | null = null;
// Fason gidiş kaydı üretim emrinindir; bağ sunucu/kablolama.ts'de kurulur (bugün Dış operasyonlar yazar).
export function fasonGidisYaziciKaydet(y: FasonGidisYazici): void { fasonGidisYazici = y; }
export const depoCikisAciklamasi = (kalemId: number, emirNo: string): string => `Depo çıkışı · kalem ${String(kalemId)} · emir ${emirNo}`;

// 4731: emirsiz dönüş, gidişi çıkınca her aşamada kabul edilir (firma parçayı kendisi getirebilir); kendi okumasından gelir.
export const depoSevkListesi = async (db: Db): Promise<DepoSevkCevabi> => ({ satirlar: [...await sevkiyatinDepoSatirlari(db), ...await emirsizDonusSevkSatirlari(db)] });
export async function sevkiyatinDepoSatirlari(db: Db): Promise<DepoSevkSatiri[]> {
  const kalemler = (await depoBekleyenleri(db)).filter((k) => !(k.emirsizFason && k.is === 'kabul'));
  const emirler = await emirNolari(db, [...new Set(kalemler.flatMap((k) => (k.uretimEmriId === null ? [] : [k.uretimEmriId])))]);
  const malzemeler = await malzemeOzetleri(db, [...new Set(kalemler.flatMap((k) => (k.malzemeNo === null ? [] : [k.malzemeNo])))]);
  const firmalar = await firmaAdlari(db, [...new Set(kalemler.flatMap((k) => (k.firmaId === null ? [] : [k.firmaId])))]);
  const fasonIsler = kalemler.some((k) => k.isEmriId !== null) ? await fasonIsEmirleri(db) : [];
  const adimlar = new Map(fasonIsler.map((f) => [f.isEmriId, f.opNo]));
  const cikisYeriIdler = [...new Set(kalemler.flatMap((k) => (k.cikisKonumId === null ? [] : [k.cikisKonumId])))];
  const cikisYerleri = new Map(cikisYeriIdler.length === 0 ? [] : (await sorgular.konumKodlari(db, cikisYeriIdler)).map((k) => [k.id, k.kod]));
  const haller = await fasonParcaHalleri(db, kalemler.flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId])));
  const hali = (id: number | null) => { const h = id === null ? undefined : haller.get(id); return h === undefined ? {} : { parcaHali: donmemisParcaHali(h) }; };
  return kalemler.map((k): DepoSevkSatiri => ({
    kalemId: k.kalemId, is: k.is, kaynak: k.kaynak, uretimEmriId: k.uretimEmriId, emirNo: k.uretimEmriId === null ? null : emirler.get(k.uretimEmriId) ?? null,
    isEmriId: k.isEmriId, opNo: k.isEmriId === null ? null : adimlar.get(k.isEmriId) ?? null, malzemeId: k.malzemeNo,
    malzemeAd: k.malzemeNo === null ? null : malzemeler.get(k.malzemeNo)?.ad ?? null, birim: k.malzemeNo === null ? null : malzemeler.get(k.malzemeNo)?.birim ?? null,
    adet: k.adet, kabulAdet: k.kabulAdet,
    firmaId: k.firmaId, firmaAd: k.firmaId === null ? k.yerMetni : firmalar.get(k.firmaId) ?? null, tasima: k.tasima, tetiklendi: k.tetiklendi, erken: k.erken,
    siparisSatirId: k.siparisSatiriId, ...(k.siparisSatirlari.length === 0 ? {} : { siparisSatirIdleri: k.siparisSatirlari }), ...(k.kaynak === 'fason' && k.fasonHareketId !== null ? { adetSabit: true } : {}), neden: k.neden, ...(k.emirsizFason ? { emirsizGidis: { konumKod: cikisYerleri.get(k.cikisKonumId!) ?? null } } : {}), ...hali(k.isEmriId),
  }));
}

// 4699: fason gidişinde pencerede yazılan adet çıkar; az yazılırsa kalan, arada üretilen parça gibi sonraki gidiştir. Kilit sırası emir, kalem, stok: gidecek
// adet emrin kilidi altında yeniden okunur, eşzamanlı ikinci çıkış kalemi depoda bulamaz.
// 4708: gidiş yazılmışsa (çıkışı geri alınmış) parça o adetle çıkar; başka adet sessizce yok sayılmaz.
const FASON_CIKIS_SABIT = (istenen: string, yazilan: string): string => `Bu gidiş ${yazilan} adet olarak yazılmış; ${istenen} adet çıkamaz. Listeyi yenileyin.`;
// 4000 kuralı gereği gönderim durmaz; dönüş, firmada parça olmadan kabul edilmediği için eksik çıkarken söylenir.
const FASON_CIKIS_TASINMADI = (adet: string): string => `${adet} adet stokta önceki adımın yerinde bulunamadı; stoktan düşmedi. Dönüşten önce stoğu düzeltin.`;
const CIKIS_ADEDI_AZALDI = (gorulen: string, simdi: string): string => `Gidecek adet değişti: ekranda ${gorulen}, şimdi ${simdi}. Listeyi yenileyin.`;
const KALEMDEN_COK = (adet: string): string => `Bu kalemde ${adet} var. Kalan ayrı talep olarak durur.`;
const CIKIS_ADEDI_TAM = 'Çıkacak adet tam sayı olmalı.';
const CIKIS_ADEDI_YAZILMAZ = (adet: string): string => `Bu kalem bölünmez; ${adet} adedin hepsi çıkar.`;
// 4726: emrin bitişi önce emri, sonra ürün kalemlerini kilitler; çıkış ve geri alma da aynı sırayla (stok hareketi emre başvurur).
async function urunEmriniKilitle(db: Db, kalemId: number): Promise<void> {
  const emirId = await urunKalemininEmri(db, kalemId);
  if (emirId !== null) await sevkIcinEmriKilitle(db, emirId);
}
// 5496: satış siparişi kaleminin çıkışı lotu kendisi seçer. Uygunsuzluğun kaydı lotu o arada kırmızıya çevirirse seçilen satır boşalır ve eksiye
// düşerdi; ikisi lotun kilidinde sıraya girer. Geri almadaki gibi satış satırından önce alınır.
async function siparisLotlariniKilitle(db: Db, kalemIdleri: readonly number[]): Promise<void> {
  const partiler: number[] = [];
  for (const id of kalemIdleri) {
    const k = await siparisKalemininMalzemesi(db, id);
    if (k !== null) for (const b of await sorgular.malzemeninSevkBakiyeleri(db, k.malzemeNo)) if (b.partiId !== null) partiler.push(b.partiId);
  }
  await sorgular.uygunsuzlukLotuKilidi(db, partiler);
}
// 4819: satış satırının kilidi kalemden ve stoktan önce alınır; sipariş düzenlemesi de aynı sırayla yürür (kablolama/siparisler.ts).
export async function gidisKaynaginiKilitle(db: Db, kalemId: number): Promise<void> {
  const fasonAdimi = await hareketsizFasonAdimi(db, kalemId);
  if (fasonAdimi !== null) await fasonEmriniKilitle(db, fasonAdimi);
  await urunEmriniKilitle(db, kalemId);
  await siparisLotlariniKilitle(db, [kalemId]);
  await kalemlerinSatirlariniKilitle(db, [kalemId]);
}
// Birlikte çıkan kalemler (5416): önce bütün emirler, sonra bütün lotlar, sonra bütün satış satırları, her biri kimlik sırasıyla. fasonAdimlari: kalemi daha açılmamış gidişler.
export async function gidisKaynaklariniKilitle(db: Db, kalemIdleri: readonly number[], fasonAdimlari: readonly number[] = []): Promise<void> {
  const fason = [...fasonAdimlari], urun = new Set<number>();
  for (const id of kalemIdleri) {
    const adim = await hareketsizFasonAdimi(db, id), emir = await urunKalemininEmri(db, id);
    if (adim !== null) fason.push(adim);
    if (emir !== null) urun.add(emir);
  }
  await fasonEmirleriniKilitle(db, fason);
  for (const id of [...urun].sort((a, b) => a - b)) await sevkIcinEmriKilitle(db, id);
  await siparisLotlariniKilitle(db, kalemIdleri);
  await kalemlerinSatirlariniKilitle(db, kalemIdleri);
}
// beklemeden: gönderim penceresinin çıkışı araç planını beklemez (5416, depo-gonderim.ts). teslimAlir: kişi istasyondaki parçayı depo adına teslim alabilir (5415).
export async function depoCikisiYap(db: Db, kisiId: number, kalemId: number, g: DepoCikisGovdesi = {}, gunluk?: Gunluk, { beklemeden = false, teslimAlir = false }: { beklemeden?: boolean; teslimAlir?: boolean } = {}): Promise<DepoCikisCevabi> {
  const gorulenAdet = g.adet;
  await gidisKaynaginiKilitle(db, kalemId);
  const k = await depoKalemiAl(db, kalemId, 'cikis', beklemeden);
  const sonuc: { hareketIdler: number[]; uyarilar: string[]; cikan?: string } = { hareketIdler: [], uyarilar: [] };
  if (gorulenAdet !== undefined && (k.kaynak === 'urun' || k.kaynak === 'fason') && !Number.isInteger(gorulenAdet)) throw dogrulama(CIKIS_ADEDI_TAM, 'adet');
  if (gorulenAdet !== undefined && k.kaynak !== 'urun' && k.kaynak !== 'fason' && k.kaynak !== 'siparis' && k.adet !== null && gorulenAdet !== Number(k.adet)) throw cakisma(CIKIS_ADEDI_YAZILMAZ(String(Number(k.adet))));
  if (k.kaynak === 'urun') Object.assign(sonuc, await urunDepoCikisi(db, kisiId, k, gorulenAdet));
  else if (k.kaynak === 'siparis') Object.assign(sonuc, await siparisDepoCikisi(db, kisiId, k, gorulenAdet));
  else if (k.emirsizFason) Object.assign(sonuc, await emirsizFasonCikisi(db, kisiId, k));
  else if (k.kaynak === 'fason') {
    let hareketId = k.fasonHareketId;
    if (hareketId === null) {
      if (fasonGidisYazici === null || k.uretimEmriId === null || k.isEmriId === null || k.adet === null) throw gecersiz('Fason gidişi bu kalemden yazılamıyor; Dış operasyonlardan gönderin.');
      const adet = gorulenAdet ?? Number(k.adet);
      if (adet > Number(k.adet)) throw cakisma(CIKIS_ADEDI_AZALDI(String(adet), String(Number(k.adet))));
      const g = await fasonGidisYazici(db, kisiId, { uretimEmriId: k.uretimEmriId, isEmriId: k.isEmriId, adet, sevkKalemiId: k.kalemId, depoTeslimAlir: teslimAlir });
      hareketId = g.hareketId;
      if (g.tasinamayan !== null && g.tasinamayan > 0) sonuc.uyarilar.push(FASON_CIKIS_TASINMADI(String(g.tasinamayan)));
      if (g.uyari !== undefined) sonuc.uyarilar.push(g.uyari);
    } else if (gorulenAdet !== undefined && k.adet !== null && gorulenAdet !== Number(k.adet)) throw cakisma(FASON_CIKIS_SABIT(String(gorulenAdet), String(Number(k.adet))));
    await fasonGidisiniTasi(db, kisiId, hareketId, true, 'Depo çıkışı, fasona');
  }
  await depoCikisiYaz(db, kisiId, kalemId, sonuc.cikan ?? null, g.fazlaOnayi, g.kontrol, gunluk, beklemeden);
  return { kalemId, hareketIdler: sonuc.hareketIdler, ...(sonuc.uyarilar.length ? { uyarilar: sonuc.uyarilar } : {}) };
}

// Erken çıkışta (945 a) eksik çıkışı durdurmaz: eldeki kadarı çıkar, eksik uyarıdır. Yola önceden taşınmış parça (göçten önce onaylanmış iş)
// firmanın Yolda konumundan önce alınır.
// 4746: yazilan, pencerede yazılan adettir; gidecekten az olabilir, kalan kendi kalemiyle bekler (depoCikisiYaz). Stoğu izlenmeyen üründe yalnız kaleme yazılır.
async function urunDepoCikisi(db: Db, kisiId: number, k: DepoKalemi, yazilan?: number): Promise<{ hareketIdler: number[]; uyarilar: string[]; cikan?: string }> {
  if (yazilan !== undefined && k.adet !== null && yazilan > Number(k.adet)) throw cakisma(CIKIS_ADEDI_AZALDI(String(yazilan), String(Number(k.adet))));
  const izlenmeyen = { hareketIdler: [], uyarilar: [], ...(yazilan === undefined ? {} : { cikan: String(yazilan) }) };
  const emir = k.uretimEmriId === null ? null : await uretimEmriOzeti(db, k.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return izlenmeyen;
  const malzemeId = emir.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return izlenmeyen;
  const yolda = k.firmaId === null ? null : await firmaKonumuBul(db, k.firmaId, 'yolda');
  const yoldakiler = yolda === null ? [] : (await sorgular.istasyondakiEmirBakiyeleri(db, yolda, malzemeId, emir.id)).map((b) => ({ ...b, konumId: yolda, konumTuru: 'yolda' as const }));
  const bakiyeler = [...yoldakiler, ...await fasonPayiyla(db, malzemeId, k.adet === null ? null : sevkAdediBinde(k.adet), () => sorgular.emrinSevkBakiyeleri(db, malzemeId, emir.id))];
  // Bitmemiş emrin erken çıkışında adet henüz yoktur: sevk edilebilir olanın hepsi çıkar.
  const ncr = await acikNcrPartileri(db, bakiyeler);
  const gidecek = k.adet !== null ? sevkAdediBinde(k.adet) : k.erken ? sevkKaynaklariSec(bakiyeler, 1n << 62n, ncr).secim.reduce((t, b) => t + b.alinan, 0n) : null;
  if (yazilan !== undefined && gidecek !== null && BigInt(yazilan) * 1000n > gidecek) throw cakisma(CIKIS_ADEDI_AZALDI(String(yazilan), bindenMetin(gidecek)));
  const istenen = yazilan === undefined ? gidecek : BigInt(yazilan) * 1000n;
  if (istenen === null) throw gecersiz(`Emir ${emir.emirNo}: sevk adedi bilinmiyor; stok yazılamaz.`);
  const r = sevkKaynaklariSec(bakiyeler, istenen, ncr);
  const { secim, eksik, engelli, ncrEngelli, fasonaAyrilan } = r;
  if (istenen === 0n) throw cakisma(`Emir ${emir.emirNo}: sevk edilebilir parça yok.${fasonEngelMetni(fasonaAyrilan)}`);
  const uyarilar: string[] = [];
  if (eksik > 0n && k.erken) {
    const neden = (engelli > 0n ? ` ${bindenMetin(engelli)} adet kalite kararı bekliyor ya da karantinada; sevk edilemez.` : '') + ncrEngelMetni(ncrEngelli) + fasonEngelMetni(fasonaAyrilan);
    uyarilar.push(`Emir ${emir.emirNo}: sevk için ${bindenMetin(istenen)} adet gerekli, stokta ${bindenMetin(istenen - eksik)} adet var.${neden} Erken çıkış: eldeki kadarı çıktı.`);
  } else sevkEksiginiYukle(`Emir ${emir.emirNo}`, istenen, r);
  const { red, eksi, hareketIdler } = await korumali(() => sevkSeciminiYaz(db, kisiId, secim, { malzemeId, uretimEmriId: emir.id, hedef: null, aciklama: depoCikisAciklamasi(k.kalemId, emir.emirNo) }));
  if (red > 0n) uyarilar.push(`Emir ${emir.emirNo}: ${bindenMetin(red)} adet red parça sevk edildi.`);
  if (eksi > 0n) uyarilar.push(`Emir ${emir.emirNo}: ${bindenMetin(eksi)} adet stokta yoktu, eksiye düştü; sonraki giriş tamamlar.`);
  const cikan = secim.reduce((t, b) => t + b.alinan, 0n);
  return { hareketIdler, uyarilar, ...(cikan > 0n ? { cikan: bindenMetin(cikan) } : {}) };
}
// 4726: kalemin depo çıkışında stoktan düşen, geri alınmamış adet; hareketi yoksa null.
export async function kalemdenCikanAdet(db: Db, uretimEmriId: number, kalemId: number): Promise<string | null> {
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  return emir === null ? null : sorgular.geriAlinmamisSevkAdedi(db, uretimEmriId, depoCikisAciklamasi(kalemId, emir.emirNo), RED_EKI);
}

// Toplu biçimi (Eski kayıtlar): kalem kimliği -> çıkan adet; hareketi olmayan kalem haritada yoktur.
export async function kalemlerdenCikanAdetler(db: Db, kalemler: readonly { kalemId: number; uretimEmriId: number; emirNo: string }[]): Promise<Map<number, string>> {
  if (kalemler.length === 0) return new Map();
  const aciklamalar = kalemler.map((k) => depoCikisAciklamasi(k.kalemId, k.emirNo));
  const adetler = new Map((await sorgular.geriAlinmamisSevkAdetleri(db, kalemler.map((k) => k.uretimEmriId), aciklamalar, RED_EKI)).map((x) => [x.aciklama, x.adet]));
  return new Map(kalemler.flatMap((k, i) => { const adet = adetler.get(aciklamalar[i]!); return adet === undefined ? [] : [[k.kalemId, bindenMetin(binde(adet))] as const]; }));
}

// 3429-3 F4b: satış siparişi kalemi ("Stoktan", "Satın al") son çıkışta malzemenin statüsüz stokundan sevk çıkışıyla düşer; eksik
// ürün sevkindeki gibi son lotta eksiye düşer (1059 a), kalite kararı bekleyen ya da NCR'li parça varken reddedilir. Satırın açık
// ayırma isteği çıkan kadar teslim olur. Ürünü hâlâ sevk bekleyen emrin partisi alınmaz (Risk K1): eksik emirsiz son lotta eksiye düşer.
// Hizmet stokta izlenmez: çıkış yalnız kalemi kapatır.
// 4935: yazilan, pencerede yazılan miktardır; kalemdekinden az olabilir. Kalan için kayıt açılmaz: sevk talepleri kalanı sipariş
// miktarından açık kalemleri düşerek bulur.
const siparisCikisAciklamasi = (kalemId: number, satirId: number): string => `Depo çıkışı · kalem ${String(kalemId)} · satış siparişi satırı ${String(satirId)}`;
async function siparisDepoCikisi(db: Db, kisiId: number, k: DepoKalemi, yazilan?: number): Promise<{ hareketIdler: number[]; uyarilar: string[]; cikan?: string }> {
  const yazilanBinde = yazilan === undefined ? null : BigInt(Math.round(yazilan * 1000));
  const yazilanMetni = yazilanBinde === null ? {} : { cikan: bindenMetin(yazilanBinde) };
  if (yazilan !== undefined && k.adet !== null && yazilan > Number(k.adet)) throw cakisma(KALEMDEN_COK(String(Number(k.adet))));
  if (k.malzemeNo === null || k.satisSiparisSatiriId === null) return { hareketIdler: [], uyarilar: [], ...yazilanMetni };
  const malzemeId = k.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  const birim = o?.birim ?? 'adet';
  // Birimi boş ya da sonradan adede çevrilmiş kartın kesirli kalemi bütünüyle çıkar; kesir kuralı yalnız bölünen miktaradır.
  const kesir = yazilanBinde === null || yazilan === Number(k.adet) ? null : uretimGirisiKesirEngeli(bindenMetin(yazilanBinde), adetleSayilirMi(birim));
  if (kesir) throw dogrulama(kesir, 'adet');
  if (!o || !stoklanirMi(o.tur)) return { hareketIdler: [], uyarilar: [], ...yazilanMetni };
  const etiket = `Malzeme ${o.kod}`;
  // Risk N3: işe girmiş kalem sipariş onaysız kalınca ya da kalem emre bağlanınca sevkiyatta durur; stok çıkmaz, iş iptal edilir.
  if ((await sevkEdilecekKalemler(db, [k.satisSiparisSatiriId])).length === 0) {
    throw cakisma('Satış siparişi artık onaylı değil ya da kalem stoktan/satın almadan karşılanmıyor; stok çıkmaz. Sevkiyat işi iptal edilmeli.');
  }
  if (k.firmaId !== null) await firmayaVerDenetle(db, malzemeId, k.firmaId, o.kod);
  const istenen = yazilanBinde ?? (k.adet === null ? null : sevkAdediBinde(k.adet));
  if (istenen === null) throw gecersiz(`${etiket}: sevk adedi bilinmiyor; stok yazılamaz.`);
  if (istenen === 0n) throw cakisma(`${etiket}: sevk adedi sıfır.`);
  let baskasinin = false;
  const hepsi = await fasonPayiyla(db, malzemeId, istenen, async () => {
    const duran = await sorgular.malzemeninSevkBakiyeleri(db, malzemeId);
    const cikacak = await firmayaCikacaklar(db, duran, k.firmaId);
    baskasinin = cikacak.length < duran.length;
    return cikacak;
  });
  const bekleyen = await acikUrunSevkliEmirler(db, hepsi.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId])));
  const bakiyeler = hepsi.filter((b) => b.uretimEmriId === null || !bekleyen.has(b.uretimEmriId));
  const r = sevkKaynaklariSec(bakiyeler, istenen, await acikNcrPartileri(db, bakiyeler));
  // Başka müşterinin lotu rafta dururken eksiye yazılmaz: kişi o lotu gönderiyor olabilir.
  if (baskasinin && r.eksik > 0n) throw cakisma(SIPARIS_BASKA_LOT(etiket, `${bindenMetin(istenen)} ${birim}`, `${bindenMetin(istenen - r.eksik)} ${birim}`));
  sevkEksiginiYukle(etiket, istenen, r, birim);
  const { red, eksi, hareketIdler } = await korumali(() => sevkSeciminiYaz(db, kisiId, r.secim, { malzemeId, uretimEmriId: null, hedef: null, aciklama: siparisCikisAciklamasi(k.kalemId, k.satisSiparisSatiriId!) }));
  await siparisAyirmasiniTeslimEt(db, kisiId, k.satisSiparisSatiriId, Number(bindenMetin(istenen)));
  const uyarilar: string[] = [];
  if (red > 0n) uyarilar.push(`${etiket}: ${bindenMetin(red)} ${birim} red parça sevk edildi.`);
  // Yoldaki teslime ayrılan miktar sevk edilince bakiye eksiye inmeyebilir; eksik yine uyarılır (Test B1).
  const yetmeyen = eksi > r.eksik ? eksi : r.eksik;
  if (yetmeyen > 0n) uyarilar.push(`${etiket}: ${bindenMetin(yetmeyen)} ${birim} stokta yoktu, eksiye düştü; sonraki giriş tamamlar.`);
  const maldan = await baskasininMalindanUyarisi(db, r.secim.flatMap((b) => (b.uretimEmriId === null ? [] : [b.uretimEmriId])), k.firmaId);
  if (maldan !== null) uyarilar.push(maldan);
  return { hareketIdler, uyarilar, ...yazilanMetni };
}

// Ürün ya da satış siparişi kaleminin geri alınmamış çıkışları (en yeniden) ve geri almanın açıklaması; başka kalemde null.
async function kaleminCikislari(db: Db, kalemId: number): Promise<{ hareketler: sorgular.HareketHam[]; geri: string } | null> {
  const geri = `Depo çıkışı geri alındı · kalem ${String(kalemId)}`;
  const hareketleri = async (idler: readonly number[]): Promise<sorgular.HareketHam[]> => {
    const l: sorgular.HareketHam[] = [];
    for (const id of idler) { const h = await sorgular.hareketBul(db, id); if (h !== null) l.push(h); }
    return l;
  };
  const emirId = await urunKalemininEmri(db, kalemId), emir = emirId === null ? undefined : await uretimEmriOzeti(db, emirId);
  if (emir) return { hareketler: await hareketleri(await sorgular.geriAlinmamisSevkHareketleri(db, emir.id, depoCikisAciklamasi(kalemId, emir.emirNo), RED_EKI)), geri: `${geri} · emir ${emir.emirNo}` };
  const k = await siparisKalemininMalzemesi(db, kalemId);
  if (k === null) return null;
  const idler = await sorgular.geriAlinmamisEmirsizSevkHareketleri(db, k.malzemeNo, siparisCikisAciklamasi(kalemId, k.satirId), RED_EKI);
  return { hareketler: await hareketleri(idler), geri: `${geri} · satış siparişi satırı ${String(k.satirId)}` };
}

// Depo çıkışının geri alınması (teslim geri almanın yerine): ürün hareketleri ters çevrilir, fason parçası Yolda'ya döner (gidiş kaydı
// emirde kalır; yeniden çıkışta fasona geçer). Kalem yeniden depoda bekler.
export async function depoCikisiniGeriAlYap(db: Db, kisiId: number, kalemId: number): Promise<DepoCikisCevabi> {
  await urunEmriniKilitle(db, kalemId);
  // 5495: çıkan lotun emirleri de satış satırından ve kalemden önce kilitlenir. Ürünün emri onlardan önce alınır: lotun kilidi aynı emri
  // paylaşımlı alır, sonradan tek başına istenirse eşzamanlı iki geri alma birbirini bekler.
  const once = (await kaleminCikislari(db, kalemId))?.hareketler ?? [];
  await geriDonenLotuKilitle(db, once);
  await kalemlerinSatirlariniKilitle(db, [kalemId]);
  const k = await depoCikisiniGeriAl(db, kalemId);
  // Soru 186 a, 4720: fatura kaleme (firma aldıysa) ya da işine bağlıdır. Kalem kilitliyken, stoktan önce bakılır: aynı anda kesilen fatura görülür.
  const faturali = faturaliSevkEngeli(await acikSevkFaturaNolari(db, { isId: k.isId, kalemId }));
  if (faturali) throw cakisma(faturali);
  const hareketIdler: number[] = [], uyarilar: string[] = [];
  const cikis = await kaleminCikislari(db, kalemId);
  if (cikis !== null) {
    // Çıkış, kalemin kilidi beklenirken yazılmış olabilir.
    if (cikis.hareketler.some((h) => !once.some((o) => o.id === h.id))) await geriDonenLotuKilitle(db, cikis.hareketler);
    for (const h of cikis.hareketler) hareketIdler.push(await tersCevir(db, kisiId, h.id, false, cikis.geri));
    const { uyari } = await geriDoneniAyir(db, kisiId, cikis.hareketler, { hareketIdler, onayliEksi: false });
    if (uyari !== undefined) uyarilar.push(uyari);
    if (k.kaynak === 'siparis' && k.satisSiparisSatiriId !== null && hareketIdler.length > 0) await siparisAyirmaTesliminiGeriAl(db, kisiId, k.satisSiparisSatiriId);
  } else if (k.emirsizFason) hareketIdler.push(...await emirsizFasonCikisiniGeriAl(db, kisiId, k));
  else if (k.kaynak === 'fason' && k.fasonHareketId !== null) {
    await fasonGidisiniTasi(db, kisiId, k.fasonHareketId, false, 'Depo çıkışı geri alındı');
  }
  uyarilar.push(...await ortakIrsaliyeUyarisi(db, k.isId));
  return { kalemId, hareketIdler, ...(uyarilar.length > 0 ? { uyarilar } : {}) };
}

const SIPARISSIZ_ARTMAZ = 'Belgeyi iptal edip sipariş satırından yeniden alın.';
// eskiSiparissiz: düzeltilen belgenin kalem başına siparişsiz kabulü. Kalem siparişsiz kabulde kapandığından belgede tek satır taşır.
// Mal kabul satırının sevkiyat kalemi (944, 957 a): yalnız geliş; fason dönüşünde aynı fason adımı, alımda aynı sipariş satırı.
// miktar: kalemin kabul edilen adedi, stoğa işlenendir; girilenden az olabilir (4827).
export async function sevkKalemiKabulu(db: Db, kisiId: number, s: MalKabulKomutu['satirlar'][number], alan: string, malKabulSatirId: number, miktar = binde(s.miktar), eskiSiparissiz: ReadonlyMap<number, bigint> = new Map()): Promise<void> {
  if (s.sevkKalemiId === undefined) return;
  const k = await depoKalemiAl(db, Number(s.sevkKalemiId), 'kabul');
  if (k.kaynak === 'fason-donus' && (s.fasonIsi === undefined || Number(s.fasonIsi.isEmriId) !== k.isEmriId)) {
    throw dogrulama('Bu kalem bir fason dönüşüdür; satır aynı fason işine bağlanır.', `${alan}.sevkKalemiId`);
  }
  // 5588: aynı mal bir kez sipariş satırından, bir kez kalemden girmesin. Eskiden siparişsiz yazılmış belge düzeltmede azaltılabilir, artırılamaz.
  const alim = await alimKabulDenetimi(db, k.kalemId, s.siparisSatirId === undefined ? null : Number(s.siparisSatirId));
  if (alim !== null) {
    const hak = s.siparisSatirId === undefined ? eskiSiparissiz.get(k.kalemId) : undefined;
    if (hak === undefined || hak < miktar) throw dogrulama(hak === undefined ? alim.engel : `${alim.engel} ${SIPARISSIZ_ARTMAZ}`, `${alan}.sevkKalemiId`, { alan: `${alan}.sevkKalemiId`, siparisSatirIdleri: alim.siparisSatirlari });
  }
  // Siparişsiz malzeme alımına yukarıda bakıldı; fasonunki burada reddedilir.
  const bakildi = s.siparisSatirId === undefined && k.isEmriId === null && k.talepId !== null;
  if (k.kaynak === 'alim' && k.siparisSatiriId !== null && !bakildi && (s.siparisSatirId === undefined || Number(s.siparisSatirId) !== k.siparisSatiriId)) {
    throw dogrulama('Bu kalem başka bir sipariş satırının alımıdır.', `${alan}.sevkKalemiId`);
  }
  await depoKabuluYaz(db, kisiId, k.kalemId, bindenMetin(miktar), malKabulSatirId, s.siparisSatirId === undefined ? undefined : Number(s.siparisSatirId));
}
