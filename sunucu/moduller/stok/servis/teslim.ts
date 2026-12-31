import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, cakisma, dogrulama, gecersiz, onayGerekli, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kapsamDisiysaReddet, kapsamdaMi, kapsamSuzgeci, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kapsam } from '#cekirdek/kapsam.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import type {
  KaliteDurumu, FisAyrintiCevabi, FislerListesi, FisOzeti, MalzemeFisiAyrintiCevabi, KodCozCevabi, SepetCevabi, SepetEkleKomutu, SepetTeslimCevabi, SepetTeslimEtCevabi, SepetTeslimEtKomutu,
  StoktanDusKomutu, TeslimKomutu, MalzemeIstegi, MalzemeIstegiAcGirdisi, MalzemeIstegiCevabi, MalzemeIstegiDurumu, MalzemeIstekleriListesi, IstekAcGovdesi, IstekMalzemeleriCevabi, Teslim,
  TeslimCevabi, TeslimKutusuCevabi, SonIslemlerimCevabi, TeslimYeri, YerdekiStokCevabi, OkutCozCevabi, IstekKabulGovdesi, IstekReddetGovdesi, MalzemeYerleriCevabi, OkutarakAlCevabi, OkutarakAlGovdesi, ItirazGovdesi,
  OkutYeri, KisiKoduCevabi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, GelecekSepetCevabi, IstasyonSepetleriCevabi, IstasyonEtiketleriCevabi, TeslimBekleyenHatalilarCevabi, SepettenCekGovdesi, AcilanKart,
  AkisBaskaYereGovdesi, SonAdimYeri, KonumTuru,
} from '#paylasilan/sozlesme/stok.ts';
import { ISTASYON_ETIKETI_EN_COK, TESLIM_ZINCIRI_SINIRI, malzemeIstegiAcGirdisi, type TeslimZinciriCevabi, type BaslatmaKartiCevabi, type IstekTeslimGovdesi, type KartlaAlGovdesi, type RefakatKartSatiri, type RefakatPartisiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kodTuru, type KodTuru } from '#paylasilan/kod-sozlugu.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { aktifIstasyonlar, istasyonAdlari, istasyonGetir, istasyonKisiAtamalari, istasyondakiKisiler, istasyonlar as tumIstasyonlar, kisilerinKapsamKisiti, kisininIzinliIsMerkezleri, makineKisiAtamalari, makineler as tumMakineler } from '../../istasyonlar/disari.ts';
import { cikisAlaniCiziliMi } from '../../atolye/disari.ts';
import { bildirimGonder, kararMetni } from '../../bildirim/disari.ts';
import { basladigiGunTakvimi } from '../../vardiya/disari.ts';
import { kisiAdlari, kisiAdSirasi, kisilerinIslemleri } from '../../kisiler/disari.ts';
import { izinliKisiler } from '../../ik/disari.ts';
import { malzemeAra, malzemeKesiti, malzemeKullanilabilirMi, malzemeNoKoddan, malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { KOMUT_ISLEMI as URETIM_ISLEMI, kartEmri, acikIstasyon, adimliEmirAyrintisi, bolunmeAilesi, emirAdimlari, emirDilimi, emirMalzemeleri, emrinBirlesmisKollari, uretimEmriOzeti, uretimEmriOzetleri, emirleriStoktanOnceKilitle, emriStoktanOnceKilitle, emirlerinKatildigi, adimUretimBilgileri, emirlerinAdimIstasyonlari, emirlerinIsEmriIdleri, parcaninUgramadigiAdimlar, kurulBekleyenler, kisininAcikIsleri } from '../../uretim-emirleri/disari.ts';
import {
  binde, bindenMetin, cikisOnerisi, partiEtiketi, stoklanirMi, partiSec, ISTEK_GECIS_KAYNAKLARI, istekGecisEngeli, baskasininTeslimi, buradakiIstasyon, kapsamdakiAtananlar, istekAcilisDurumu, istekKapsamindanMuafMi, istekListeEngeli, serbestMiktarEngeli, kapananEmrinIstegiDuserMi,
  acilacakKalan, kalanlarinIstedigi, istegeKalan, arabayaAlmaEngeli, arabadanBirakmaEngeli, ISTEK_KAPANDI_ARABADA, SATIR_BASKASINDA, yoldaKismi, istenenFazlaNotu, yoldaSureSonu, sonrakiIstasyon, ciktininSonrakiYeri, hammaddeninSonrakiYeri, kolunSonrakiYeri, islenmemisGirdi, type SepetAdimi, type SonrakiIstasyon, sonAdimYerleri, kisiKoduAyristir, kisiKoduEngeli, kisiKoduGovdesi, KISI_KODU_SURESI_SN, katalogEtiketiStokKodu, geriDusmeKodlari,
  istasyondanIstekEngeli, okutarakAlmaEngeli, itirazSonu, refakatEtiketi, refakatTeslimEngeli, refakatAnaEylemi, kartHedefAdimlari, teslimOkutEylemi, teslimHedefAdimi, parcaninSiradakiAdimi, teslimBaslatmaEngeli, teslimdenKart, teslimZinciriSecimi, AYRILMIS_KONUM_TURLERI,
  iptalKartIletisi, rafaBirakilanMi, DEPODA_RAF_BEKLER, kartPayliSatir, LOT_YOLDA, SEPETTE_LOT_BITTI, sepetSatiriSec, islenenLotunAdimi, type KartKalani, planaSayilirMi, notuBasa, yersizIslenmisEngeli, type IslenmisParcaIslemi,
  kararBekleyenEtiketler, uretimEtiketiHali,
} from '../kurallar.ts';
import type { IstekGecisi } from '../kurallar.ts';
import { baskaIsAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import { hurdaLotuMu, islenmisLotMetni, kaliteLotu, kaliteLotuEngeli, KURUL_SECENEGI, uretimLotuSecenekleri } from '../uretim-lotu-kurallar.ts';
import type { IzsizKutu } from './malzeme-takibi.ts';
import { elleCikisDenetle, sahibininIsineVer } from './musteri-mali.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { baskaIsiSorarak, baskaIstenEksilen, sarftaEksilen, sorulaninAyrilaniDus, type BaskaIsSorusu } from './baska-is-payi.ts';
import { birakanaGore } from './birakilan-parca.ts';
import { donenleEksiyiKapat, kararVerilenleEksiyiKapat } from './eksi-kapat.ts';
import { konumunAcikEtiketleri } from './etiket-payi.ts';
import { hataliyiKoru, hatalisiDusulmus, type HataliDenetimi, type SatirHatalisi } from './hatali-koruma.ts';
import { istasyondakiHatalilar, teslimBekleyenHatalilar } from './hatali-parcalar.ts';
import { islenmisParcaNedeni } from './islenmis-parca.ts';
import { kartSiradakileri, lotunSiradakisi } from './kart-siradaki.ts';
import { verilenIsLotu } from './kendi-lotu.ts';
import { kartlaGidenTeslimler } from './malzeme-karti.ts';
import { lotTeslimPartisi, sepetteDogur, verisHazirla, verisPartisi } from './uretim-lotu.ts';
import { iptalinDurumu, KAYNAK_ONAYI_YOK, SURE_DOLDU } from '../malzeme-takibi-kurallar.ts';
import type { HataliEylem } from '../hatali-koruma-kurallar.ts';
import { hataliTeslimininKaydi } from '../hatali-pay-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleVerilebilirMi } from './elle-payi.ts';
import { hareketinAkisTeslimi } from '../sorgular/uretim-akisi/sorgular.ts';
import * as malzemeFisi from '../malzeme-fisi.ts';
import type { BakiyeHam, IstekHam, RefakatPartisiHam, TeslimHam } from '../sorgular.ts';
import { zeminDurumu, say, anaDepo, sevkiyatAlanlari } from './depo.ts';
import { kaynakPartisi, sevkCikisiniDenetle, eksiKaliteDenetle, geriAlinandaYoldakiniKoru, tersCevir } from './hareket.ts';
import { emirleriyle, katildigiEmir, kollarinLotlari, lotuEmriyle } from './kol-emri.ts';
import { STOKLANIR_TURLER } from './malzeme.ts';
import { belgeNo, korumali, adlar, emirNoDe, emirNoHaritasi, bakiyeSatiri, gozBakiyeleri, hareketleriCevir, aktifKonum, elleHedefKonumu, kabulKonumu, bakiyeDegistir, siraliKilitle, hareket, teslimYaz, sktBugun } from './ortak.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import { refakatPartileriCevir, refakatPartisiAc, refakatPartisiOku } from './refakat.ts';
import { eksisiDuranKapaliIsler, kapaliEmrinPayi, kapaliIslerinHammaddesiyle, kapaliIslerleBol } from './kapali-is.ts';
import { emirsizSatirlariBol, emrinOrtuluPayi, ortuluPaylarla, konumdakiSerbest, sartliPayiniDenetle, ucHane } from './rezerv-emri.ts';
import { kartKalanlari, kartPayiniDenetle, kartPaylari, numarasizLotluKart, type KartPayiOku } from './kart-payi.ts';
import {
  sarfEmriDenetle, emreKartiSagla, almadaKartiSagla, teslimGonder, kartaBagliYoldakiler, teslimAlabilir, teslimiKapat, istegiYenidenDene, adimCiktisi, adimStatusu, lotTasimasiniKilitle, rezerveyiAsmasin, rezerveDegistir,
  emirlerinParcaBirimleri, parcaBirimi, satirlariOlc, teslimYoldaBildir, yoldaGoreviniKapat,
} from './uretim.ts';

// ---- Sepet (DEP-54: kişiye özel) ------------------------------------------------------------------------------------------
const KULLANILABILIR = new Set(['raf_gozu', 'kabul', 'depo_zemini']);
const kullanilabilirToplam = (b: BakiyeHam[]): bigint => b.filter((x) => KULLANILABILIR.has(x.konumTur) && binde(x.miktar) > 0n).reduce((t, x) => t + binde(x.miktar), 0n);
export async function sepet(db: Db, kisiId: number): Promise<SepetCevabi> {
  const satirlar = await sorgular.sepetSatirlari(db, kisiId);
  const ozetler = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  const kartIdler = [...new Set(satirlar.flatMap((x) => (x.refakatPartisiId === null ? [] : [x.refakatPartisiId])))];
  const kartlar = kartIdler.length === 0 ? [] : await sorgular.refakatPartileriBul(db, kartIdler);
  const nolar = await emirNoHaritasi(db, [...satirlar.map((x) => x.partiEmirId), ...kartlar.map((r) => r.uretimEmriId)]);
  const istKodlari = await istasyonKodlari(db, satirlar.map((x) => x.hedefIstasyonId));
  const depodan = (x: sorgular.SepetHam): boolean => x.kaynakKonumTur !== null && !kartPayliSatir(x.kaynakKonumTur, null);
  const kalanlar = await kartKalanlari(db, kartlar.filter((r) => satirlar.some((x) => x.refakatPartisiId === r.id && depodan(x))));
  const cevap = [];
  for (const x of satirlar) {
    const mevcut = x.kaynakKonumId === null ? kullanilabilirToplam(await sorgular.serbestBakiyeler(db, x.malzemeId))
      : binde((await sorgular.bakiyeOku(db, x.malzemeId, x.kaynakKonumId, x.partiId))?.miktar ?? '0');
    const o = ozetler.get(x.malzemeId) ?? null;
    const r = x.refakatPartisiId === null ? undefined : kartlar.find((y) => y.id === x.refakatPartisiId);
    const kalan = r === undefined || !depodan(x) ? undefined : kalanlar.get(r.id);
    cevap.push({
      id: x.id, malzemeId: x.malzemeId, malzemeAd: o?.ad ?? null, malzemeKod: o?.kod ?? null, kaynakKonumId: x.kaynakKonumId, kaynakKonumKod: x.kaynakKonumKod,
      partiId: x.partiId, partiEtiketi: x.partiId === null ? null : partiEtiketi({ lotNo: x.lotNo, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, uretimEmriId: x.partiEmirId }, emirNoDe(nolar, x.partiEmirId)),
      miktar: bindenMetin(binde(x.miktar)), birim: o?.birim ?? null, mevcut: bindenMetin(mevcut), eklenme: x.eklenme,
      refakat: r === undefined ? null : { id: r.id, etiket: refakatEtiketi(emirNoDe(nolar, r.uretimEmriId), r.uretimEmriId, r.sira) },
      hedef: x.hedefKonumId === null ? null
        : { konumId: x.hedefKonumId, kod: x.hedefIstasyonId === null ? (x.hedefKonumKod ?? '') : (istKodlari.get(x.hedefIstasyonId) ?? x.hedefKonumKod ?? ''), ad: x.hedefKonumAd, istasyonId: x.hedefIstasyonId },
      istekId: x.istekId,
      ...(kalan === undefined ? {} : { kartKalani: kalanCevabi(kalan) }),
    });
  }
  return { satirlar: cevap };
}
const kalanCevabi = (k: KartKalani): { ihtiyac: string; kalan: string } => ({ ihtiyac: bindenMetin(k.ihtiyac), kalan: bindenMetin(k.kalan) });
// 4703: kartla eklenen satırda aynı kartın ikinci okutması kartın payını ya da kalanını iki kez saymaz; elle daha çok yazılan miktar geçer.
async function kartinSepetTavani(db: Db, r: RefakatPartisiHam, konumId: number, serbest: bigint, miktar: bigint): Promise<bigint> {
  if (!numarasizLotluKart(r)) return serbest;
  const tur = (await sorgular.konumBul(db, konumId))!.tur;
  const kartin = kartPayliSatir(tur, null) ? (await kartPaylari(db, r))({ konumId, konumTur: tur, statuId: null, kaliteDurumu: 'serbest' }, serbest)?.pay
    : (await kartKalanlari(db, [r])).get(r.id)?.kalan;
  if (kartin === undefined) return serbest;
  const sinir = miktar > kartin ? miktar : kartin;
  return sinir < serbest ? sinir : serbest;
}
// Sepet hedefi önerisi (Soru 133): kartın emrine açık istek varsa isteyen istasyon, yoksa rotada kaynaktan sonraki istasyon; ikisi de yoksa elle seçilir.
// kilit false: okuma ucundan (Okut, 4620 D4b) yalnız öneri okunur.
async function sepetHedefOnerisi(db: Db, malzemeId: number, kaynakKonumId: number | null, r: RefakatPartisiHam, kilit = true): Promise<number | null> {
  const istek = (await sorgular.emrinAcikIstekleri(db, r.uretimEmriId, kilit)).find((i) => i.malzemeId === malzemeId && i.istasyonId !== null);
  if (istek?.istasyonId != null) return istek.istasyonId;
  const e = await adimliEmirAyrintisi(db, r.uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
  if (!e) return null;
  const ugramaz = await parcaninUgramadigiAdimlar(db, [r.uretimEmriId]);
  const rota: SepetAdimi[] = e.isEmirleri.map((i) => ({ sira: i.sira, opNo: i.opNo, istasyonId: i.istasyon?.id ?? null, statuId: null, ugramaz: ugramaz.has(i.id) }));
  const buradaki = kaynakKonumId === null ? null : await sorgular.konumIstasyonu(db, kaynakKonumId);
  // Depodaki statüsüz ürünün hangi adımdan çıktığı bilinmez; hammadde gibi ilk istasyona önerilmez.
  if (malzemeId === e.urun.id && buradaki === null) return null;
  // 4842: ilk adım fasonsa hammadde ondan sonraki istasyona önerilmez; öneri boş kalır, yeri kişi seçer.
  const sonraki = malzemeId === e.urun.id && buradaki !== null ? sonrakiIstasyon(rota, buradaki, null)
    : hammaddeninSonrakiYeri(rota, buradaki, new Set(e.isEmirleri.filter((i) => i.bilesenler.some((b) => b.malzeme.id === malzemeId)).map((i) => i.opNo)));
  return 'yok' in sonraki ? null : sonraki.istasyonId;
}
// Arabaya alma ve miktar artırma (4868): isteğin kilidi çağırandadır; başkasının arabasındaki ve yoldaki pay ikinci kez alınmaz.
async function arabayiDenetle(db: Db, istek: IstekHam, kisiId: number, eklenen: bigint, haricSatirId: number | null = null): Promise<void> {
  const satirlar = (await sorgular.arabadakiler(db, [istek.id])).filter((x) => x.satirId !== haricSatirId);
  const digerleri = satirlar.filter((x) => x.kisiId !== kisiId);
  const kisiler = await kisiAdlari(db, [...new Set(digerleri.map((x) => x.kisiId))]);
  const engel = arabayaAlmaEngeli(istegeKalan(istek.miktar, await sorgular.istegeTeslimler(db, istek.id)), digerleri.map((x) => ({ kisiAd: kisiler.get(x.kisiId) ?? null, miktar: x.miktar })),
    satirlar.filter((x) => x.kisiId === kisiId).reduce((t, x) => t + binde(x.miktar), eklenen));
  if (engel) throw dogrulama(engel, 'miktar');
}
// Gözdeki lotun kişinin sepetindeki satırları, geçerli kartlarıyla; kilitlidir ki araya giren gönderim ya da ikinci cihaz satırı değiştirmesin.
async function ayniLotSatirlari(db: Db, kisiId: number, l: { malzemeId: number; kaynakKonumId: number | null; partiId: number }) {
  const satirlar = (await sorgular.sepetSatirlari(db, kisiId, true)).filter((x) => x.malzemeId === l.malzemeId && x.kaynakKonumId === l.kaynakKonumId && x.partiId === l.partiId);
  const sonuc: (sorgular.SepetHam & { kart: number | null })[] = [];
  for (const x of satirlar) sonuc.push({ ...x, kart: x.refakatPartisiId === null ? null : (await sorgular.etkinRefakatPartisiBul(db, x.refakatPartisiId))?.id ?? x.refakatPartisiId });
  return sonuc;
}
export async function sepeteEkle(db: Db, k: Kullanici, g: SepetEkleKomutu): Promise<SepetCevabi> {
  const kisiId = k.id;
  if (!(await malzemeOzeti(db, g.malzemeId))) throw dogrulama('Malzeme kartı bulunamadı.', 'malzemeId');
  let partiId: number | null = null;
  if (g.kaynakKonumId !== undefined) {
    await aktifKonum(db, g.kaynakKonumId, 'kaynakKonumId');
    partiId = (await kaynakPartisi(db, g.malzemeId, g.kaynakKonumId, g.partiId === undefined ? undefined : g.partiId)).partiId;
  } else if (g.partiId !== undefined && g.partiId !== null) throw dogrulama('Parti ancak kaynak gözle seçilir.', 'partiId');
  // Sepet satırı statü tutmaz (UYUM-BORCU): adım statüsündeki parça Teslim al ya da okutup Teslim et ile gider.
  if (g.statuId != null) throw dogrulama('Adım statüsündeki parça sepete eklenmez; okutup Teslim et ile gönderin.', 'statuId');
  let refakatPartisiId: number | null = null, hedefKonumId: number | null = null, kartEmriId: number | null = null, kart: RefakatPartisiHam | null = null;
  if (g.refakatPartisiId != null) {
    const r = await sorgular.etkinRefakatPartisiBul(db, g.refakatPartisiId);
    if (!r) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
    if (g.kaynakKonumId === undefined) throw dogrulama('Kartla sepete ekleme kartın bir satırından yapılır.', 'kaynakKonumId');
    // 4620 D4b: üretim lotunun kartında parti lotun kendi partisidir (kaynak LT değil); yoldaki ya da stoksuz lot sepete girmez.
    if (r.uretimLotNo !== null) await lotTeslimPartisi(db, r.id, { malzemeId: g.malzemeId, partiId, uretimEmriId: undefined });
    else {
      const engel = refakatTeslimEngeli(r, { malzemeId: g.malzemeId, partiId, uretimEmriId: undefined });
      if (engel) throw dogrulama(engel, 'refakatPartisiId');
    }
    refakatPartisiId = r.id;
    kart = r;
    kartEmriId = r.uretimEmriId;
    const oneri = g.hedef ? null : await sepetHedefOnerisi(db, g.malzemeId, g.kaynakKonumId, r);
    if (oneri !== null) hedefKonumId = await istasyonKonumuBul(db, oneri, 'hedef');
  }
  // 3924 a: istekten sepete atılan satır isteği taşır; hedef isteğin istasyonudur (verilmezse oradan gelir, başkası verilemez).
  let istekId: number | null = null;
  if (g.istekId != null) {
    // İsteği yalnız depo karşılar; istek satırı kilitlenir ki iki depocu aynı kalanı arabasına almasın (4868).
    if (!islemVarMi(k, 'stok.transfer')) throw dogrulama('İsteği yalnız depo karşılar.', 'istekId');
    const istek = await sorgular.istekBul(db, g.istekId, true);
    if (!istek) throw dogrulama('Malzeme isteği bulunamadı.', 'istekId');
    await istekKapsaminiDenetle(db, k, istek.istasyonId);
    if (!ISTEK_GECIS_KAYNAKLARI.teslim.includes(istek.durum)) throw dogrulama('İstek kapandı; sepete bağlanamaz.', 'istekId');
    if (istek.durum === 'hazirlandi') throw dogrulama(ISTEK_HAZIRLANDI, 'istekId');
    if (istek.malzemeId !== g.malzemeId) throw dogrulama('Sepete eklenen malzeme istenenle aynı değil.', 'istekId');
    if (istek.istasyonId === null) throw dogrulama('İstasyonsuz istek kişiye teslim edilir; sepete bağlanmaz.', 'istekId');
    if (g.hedef && !('istasyonId' in g.hedef && g.hedef.istasyonId === istek.istasyonId)) throw dogrulama('İsteğin sepet satırı isteğin istasyonuna gider.', 'hedef');
    // Emre giden lotlu hammaddenin kartı gönderimde kendiliğinden açılır (3337, 4595 a); okutulan kart başka emrinse reddedilir.
    if (istek.uretimEmriId !== null && refakatPartisiId !== null && kartEmriId !== istek.uretimEmriId) {
      // 5594: başka işin lotu isteğin işine verilir; satır partisiyle durur, kart gönderimde yeni işe doğar. Süren işinki de gönderimde sorulur.
      const verilen = await verilenIsLotu(db, { uretimEmriId: istek.uretimEmriId, malzemeId: g.malzemeId, partiId, statuId: null, kalite: 'serbest', konumId: g.kaynakKonumId!, sorulur: true });
      if (verilen === null) throw dogrulama('Malzeme isteği malzeme kartının emrine ait değil.', 'refakatPartisiId');
      refakatPartisiId = null;
      kartEmriId = null;
      kart = null;
    }
    const listede = istekListeEngeli(istek);
    if (listede) throw dogrulama(listede, 'istekId');
    await arabayiDenetle(db, istek, kisiId, binde(g.miktar));
    istekId = istek.id;
    hedefKonumId = await istasyonKonumuBul(db, istek.istasyonId, 'hedef');
  }
  if (g.hedef) hedefKonumId = 'istasyonId' in g.hedef ? await istasyonKonumuBul(db, g.hedef.istasyonId, 'hedef') : (await elleHedefKonumu(db, g.hedef.konumId, 'hedef')).id;
  if (hedefKonumId !== null && hedefKonumId === g.kaynakKonumId) hedefKonumId = null;
  const ek = { kisiId, miktar: bindenMetin(binde(g.miktar)), refakatPartisiId, hedefKonumId, istekId };
  // 3088: lotlu satırda aynı etiketin ikinci okutması lotu iki kez saymaz; partisiz satır art arda sayılarak toplanır (1919 a).
  const serbest = g.kaynakKonumId === undefined || partiId === null ? null
    : await sorgular.lotunGozdekiSerbesti(db, g.malzemeId, g.kaynakKonumId, partiId);
  // 5419: işlenmemişi olmayan yerdeki işlem görmüş parça. İşlenmemişin tamamı yoldaysa serbest 0'dır, neden aşağıda yazar.
  if (g.kaynakKonumId !== undefined && serbest === null) {
    const neden = await islenmisParcaNedeni(db, { malzemeId: g.malzemeId, konumId: g.kaynakKonumId, partiId }, { istenen: g.miktar, uretimEmriId: kartEmriId });
    if (neden !== null) throw dogrulama(neden, 'miktar');
  }
  const kartin = serbest === null || kart === null ? null : await kartinSepetTavani(db, kart, g.kaynakKonumId!, binde(serbest), binde(g.miktar));
  const ayniLot = partiId === null ? [] : await ayniLotSatirlari(db, kisiId, { malzemeId: g.malzemeId, kaynakKonumId: g.kaynakKonumId!, partiId });
  const satir = sepetSatiriSec(ayniLot.filter((x) => x.istekId === istekId), refakatPartisiId);
  // Lotun öteki satırlardaki miktarı bu satıra kalmaz: iki kartın toplamı gözdekini aşmaz.
  const otekiler = ayniLot.filter((x) => x.id !== satir?.id).reduce((t, x) => t + binde(x.miktar), 0n);
  const kalan = serbest === null ? null : binde(serbest) - otekiler;
  if (satir === null && kalan !== null && kalan <= 0n) throw dogrulama(otekiler > 0n ? SEPETTE_LOT_BITTI : LOT_YOLDA, 'miktar');
  const tavan = kalan === null ? null : bindenMetin(kartin !== null && kartin < kalan ? kartin : kalan);
  await korumali<unknown>(() => (satir === null ? sorgular.sepeteEkle(db, { ...ek, malzemeId: g.malzemeId, kaynakKonumId: g.kaynakKonumId ?? null, partiId, tavan })
    : sorgular.sepetSatirinaEkle(db, satir.id, { ...ek, tavan })));
  return sepet(db, kisiId);
}
// Herkese sepet (Soru 133): her satır kendi hedefine ayrı yoldaki teslim olur; bir satırın reddi ötekileri durdurmaz, satır sepette kalır ve nedeni döner.
export async function sepetGonder(db: Db, k: Kullanici, g: SepetTeslimEtKomutu): Promise<SepetTeslimEtCevabi> {
  // Kilit sırası arabaya almayla aynıdır: önce istekler (numara sırasıyla), sonra satırlar. Kalan bir kez, bu gönderimden
  // önceki hâliyle okunur; birlikte giden satırlar üstüne sayılır.
  const oncekiler = await sorgular.sepetSatirlari(db, k.id);
  const istekler = new Map<number, { istek: IstekHam; kalan: bigint; baskasi: bigint; giden: bigint }>();
  for (const id of [...new Set(oncekiler.flatMap((x) => (x.istekId === null ? [] : [x.istekId])))].sort((a, b) => a - b)) {
    const istek = await sorgular.istekBul(db, id, true);
    if (istek) istekler.set(id, { istek, kalan: istegeKalan(istek.miktar, await sorgular.istegeTeslimler(db, id)), baskasi: binde(await sorgular.baskasininSonradanGonderdigi(db, id, k.id)), giden: 0n });
  }
  const satirlar = await sorgular.sepetSatirlari(db, k.id, true);
  // Başka işin lotunu taşıyan satırların işleri tek seferde kilitlenir: satır satır kilitlemek, aynı iki işin lotlarını ters sırada taşıyan iki
  // arabayı birbirine bekletirdi.
  const verilenler = new Set<number>();
  for (const x of satirlar) {
    const uretimEmriId = (x.istekId === null ? undefined : istekler.get(x.istekId))?.istek.uretimEmriId ?? null;
    if (uretimEmriId === null || x.kaynakKonumId === null || !g.satirlar.some((y) => Number(y.satirId) === x.id)) continue;
    const lot = await verilenIsLotu(db, { uretimEmriId, malzemeId: x.malzemeId, partiId: x.partiId, statuId: null, kalite: 'serbest', konumId: x.kaynakKonumId, sorulur: true });
    if (lot !== null) for (const e of [uretimEmriId, ...lot.aile]) verilenler.add(e);
  }
  if (verilenler.size > 0) await emirleriStoktanOnceKilitle(db, [...verilenler]);
  const teslimler: SepetTeslimEtCevabi['teslimler'] = [], kalanlar: SepetTeslimEtCevabi['kalanlar'] = [];
  const acilanKartlar: AcilanKart[] = [];
  // Malzeme kilidi satır satır alınır; iki araba aynı iki malzemeyi aynı sırada kilitlesin.
  const malzemesi = new Map(satirlar.map((x) => [x.id, x.malzemeId]));
  for (const istenen of [...g.satirlar].sort((p, q) => (malzemesi.get(Number(p.satirId)) ?? 0) - (malzemesi.get(Number(q.satirId)) ?? 0))) {
    const satirId = Number(istenen.satirId);
    const x = satirlar.find((y) => y.id === satirId);
    if (!x) { kalanlar.push({ satirId, neden: (await sorgular.sepetSatiriSahibi(db, satirId)) === null ? 'Sepet satırı bulunamadı; sayfayı yenileyin.' : SATIR_BASKASINDA }); continue; }
    const hedef: TeslimYeri | null = istenen.hedef ?? (x.hedefKonumId === null ? null : x.hedefIstasyonId === null ? { konumId: x.hedefKonumId } : { istasyonId: x.hedefIstasyonId });
    if (hedef === null) { kalanlar.push({ satirId, neden: 'Hedef seçilmedi.' }); continue; }
    if (x.kaynakKonumId === null) { kalanlar.push({ satirId, neden: 'Satırın alınacağı yer yok; malzemeyi yerinden sepete ekleyin.' }); continue; }
    const kaynakKonumId = x.kaynakKonumId;
    const miktar = istenen.miktar === undefined ? x.miktar : bindenMetin(binde(istenen.miktar));
    if (binde(miktar) <= 0n || binde(miktar) > binde(x.miktar)) { kalanlar.push({ satirId, neden: `Miktar sepetteki ${x.miktar} miktarını aşamaz.` }); continue; }
    const kalan = binde(x.miktar) - binde(miktar);
    // 3924 a: satırın isteği hâlâ açıksa ve satır isteğin istasyonuna gidiyorsa teslim isteğe bağlanır; istasyon alınca istek karşılanır.
    // Satırlar ayrı lotlardır: aynı isteğe giden önceki teslim yolda olsa da bu satır gider (lotlarla gönderimdeki bölünen parça gibi).
    const bagli = x.istekId === null ? undefined : istekler.get(x.istekId);
    // İstekler kilitlenirken arabaya giren satırın isteği kilitli değildir; bağsız gönderilmez.
    if (x.istekId !== null && bagli === undefined) { kalanlar.push({ satirId, neden: 'Sepet bu sırada değişti; yeniden bırakın.' }); continue; }
    const istek = bagli?.istek ?? null;
    if (bagli && 'istasyonId' in hedef && Number(hedef.istasyonId) === bagli.istek.istasyonId) {
      const engel = !ISTEK_GECIS_KAYNAKLARI.teslim.includes(bagli.istek.durum) ? ISTEK_KAPANDI_ARABADA
        : arabadanBirakmaEngeli(bagli.kalan, binde(miktar), bagli.baskasi, bagli.giden);
      if (engel) { kalanlar.push({ satirId, neden: engel }); continue; }
    }
    const istekli = istek !== null && islemVarMi(k, 'stok.transfer') && ISTEK_GECIS_KAYNAKLARI.teslim.includes(istek.durum) && istek.durum !== 'hazirlandi' && 'istasyonId' in hedef && Number(hedef.istasyonId) === istek.istasyonId;
    const sonuc = await kayitNoktasi(db, async () => {
      const t = await baskaIsiSorarak(db, istenen.baskaIsOnayi, 'gonder', (soru) => teslimGonder(db, k, {
        malzemeId: x.malzemeId, miktar, partiId: x.partiId, statuId: null, kaynak: { konumId: kaynakKonumId }, hedef, aliciKodu: g.aliciKodu ?? null, not: 'Sepet',
        kaynakKimligi: `sepet:${g.kaynakKimligi}:${satirId}`, ...(x.refakatPartisiId === null ? {} : { refakatPartisiId: x.refakatPartisiId }),
        ...(istekli ? { istekId: istek.id } : {}),
      }, istekli, false, soru));
      if (kalan > 0n) await sorgular.sepetMiktari(db, satirId, k.id, bindenMetin(kalan));
      else await sorgular.sepettenSil(db, satirId, k.id);
      return t;
    });
    if (sonuc.tamam && istekli && bagli) bagli.giden += binde(miktar);
    if (sonuc.tamam) { teslimler.push({ satirId, teslimNo: sonuc.deger.teslim.no }); acilanKartlar.push(...(sonuc.deger.acilanKartlar ?? [])); }
    else {
      const sorulan = baskaIsAyrintisi.safeParse(sonuc.hata.ayrinti);
      const kart = x.refakatPartisiId === null || sorulan.success ? null : await sorgular.etkinRefakatPartisiBul(db, x.refakatPartisiId);
      const islenmis = sorulan.success ? null : await islenmisParcaNedeni(db, { malzemeId: x.malzemeId, konumId: kaynakKonumId, partiId: x.partiId }, { istenen: miktar, uretimEmriId: kart?.uretimEmriId ?? null });
      kalanlar.push({ satirId, neden: islenmis ?? sonuc.hata.message, ...(sorulan.success ? { baskaIs: sorulan.data.baskaIs } : {}) });
    }
  }
  // 4595 a: kartlar teslimle açılır; reçete dışı uyarısı gönderene döner (Risk 4595 not 2).
  return acilanKartlar.length === 0 ? { teslimler, kalanlar } : { teslimler, kalanlar, acilanKartlar };
}
// 3337 (3337-2 a): "Refakat kartına dönüştür". Lotlu sepet satırı seçilen emrin kartına dönüşür ve sepette kalır; Teslim et satırı kartla
// gönderir. Hedefi olmayan satıra kartın emrinden hedef önerilir. Kart zaten açıksa aynı kart bağlanır; o kartın satırı varsa iki satır birleşir.
export async function sepetSatiriniKartaDonustur(db: Db, kisiId: number, g: { uretimEmriId: number; sepetSatirId: number; adet?: number | undefined; receteDisiOnay?: true | undefined }): Promise<RefakatPartisiCevabi> {
  const satir = (await sorgular.sepetSatirlari(db, kisiId, true)).find((x) => x.id === g.sepetSatirId);
  if (!satir) throw bulunamadi('Sepet satırı bulunamadı.');
  if (satir.refakatPartisiId !== null) throw cakisma('Bu satır zaten refakat kartına dönüştü.');
  const dogan = await sepetteDogur(db, kisiId, satir, g);
  const c = dogan === null ? await refakatPartisiAc(db, kisiId, g) : await refakatPartisiOku(db, dogan.id);
  const kart = (await sorgular.refakatPartisiBul(db, c.refakat.id))!;
  const hedef = satir.hedefKonumId !== null ? null : await sepetHedefOnerisi(db, satir.malzemeId, satir.kaynakKonumId, kart);
  const onerilen = hedef === null ? null : await istasyonKonumuBul(db, hedef, 'hedef');
  const hedefKonumId = onerilen === satir.kaynakKonumId ? null : onerilen;
  const partiId = dogan?.partiId ?? satir.partiId;
  const kartin = partiId === null ? undefined : (await ayniLotSatirlari(db, kisiId, { malzemeId: satir.malzemeId, kaynakKonumId: satir.kaynakKonumId, partiId })).find((x) => x.kart === kart.id && x.istekId === satir.istekId);
  if (kartin === undefined) {
    if (!(await korumali(() => sorgular.sepetSatirinaKartBagla(db, satir.id, kisiId, kart.id, partiId, hedefKonumId)))) throw bulunamadi('Sepet satırı bulunamadı.');
    return c;
  }
  // Birleşen satırda kartın kendi hedefi kalır; başka isteğin satırı birleşmez, kendi bağıyla durur.
  await sorgular.sepettenSil(db, satir.id, kisiId);
  await sorgular.sepetSatirinaEkle(db, kartin.id, {
    kisiId, miktar: satir.miktar, refakatPartisiId: null, hedefKonumId: kartin.hedefKonumId ?? satir.hedefKonumId ?? hedefKonumId, tavan: null,
  });
  return c;
}
export async function sepetSatiriDegistir(db: Db, kisiId: number, id: number, miktar: string): Promise<SepetCevabi> {
  const satir = await sorgular.sepetSatiriSahibi(db, id);
  if (satir?.kisiId === kisiId && satir.istekId !== null) {
    const istek = (await sorgular.istekBul(db, satir.istekId, true))!;
    const eski = (await sorgular.arabadakiler(db, [istek.id])).find((x) => x.satirId === id);
    // Azaltma her durumda geçer: kapanan ya da başkasının götürdüğü istekte de satır düşürülebilir.
    if (eski !== undefined && binde(miktar) > binde(eski.miktar)) await arabayiDenetle(db, istek, kisiId, binde(miktar), id);
  }
  if (!(await sorgular.sepetMiktari(db, id, kisiId, bindenMetin(binde(miktar))))) throw bulunamadi('Sepet satırı bulunamadı.');
  return sepet(db, kisiId);
}
export async function sepetSatiriSil(db: Db, kisiId: number, id: number): Promise<SepetCevabi> {
  if (!(await sorgular.sepettenSil(db, id, kisiId))) throw bulunamadi('Sepet satırı bulunamadı.');
  return sepet(db, kisiId);
}

// ---- Teslim (DEP-40, DEP-41): bütün satırlar tek işlemde; bir satır karşılanamazsa hiçbiri yazılmaz -----------------------
interface Ayirma { satirId: number; malzemeId: number; konumId: number; partiId: number | null; partiSecimi: 'kisi' | 'tek_parti' | 'en_eski' | null; miktar: string; onayliEksi: boolean }
async function sepetiAyir(db: Db, kisiId: number, eksiOnay: boolean, islem: IslenmisParcaIslemi, hedefi: (satirId: number) => number | null = () => null, uretimEmriId: number | null = null): Promise<{ satirIdler: number[]; ayirmalar: Ayirma[] }> {
  const eylem: HataliEylem = islem === 'cikis' ? 'çıkarılamaz' : 'taşınamaz';
  const satirlar = await sorgular.sepetSatirlari(db, kisiId, true);
  if (satirlar.length === 0) throw gecersiz('Sepet boş.');
  const satirinki = new Map<number, Ayirma[]>(satirlar.map((s) => [s.id, []]));
  const eksikler: { malzemeId: number; mevcut: string; istenen: string }[] = [];
  let kabul: number | null = null;
  // Yeri seçilmemiş satırın alınabileceği yerler de kilitlenir: aynı anda gönderilen mal, yer seçildikten sonra yola çıkmasın.
  const adaylar: BakiyeHam[] = [];
  for (const id of new Set(satirlar.filter((s) => s.kaynakKonumId === null).map((s) => s.malzemeId))) adaylar.push(...(await sorgular.serbestBakiyeler(db, id)).filter((x) => KULLANILABILIR.has(x.konumTur)));
  await siraliKilitle(db, ...satirlar.map((s) => ({ malzemeId: s.malzemeId, konumId: s.kaynakKonumId, partiId: s.partiId })), ...adaylar.map((x) => ({ malzemeId: x.malzemeId, konumId: x.konumId, partiId: x.partiId })));
  // Aynı bakiyeden düşen satırlar birlikte denetlenir: tek tek yeten iki satır stoğu sessizce eksiye düşürmesin.
  const anahtar = (a: { malzemeId: number; konumId: number; partiId: number | null }): string => `${a.malzemeId}:${a.konumId}:${a.partiId ?? ''}`;
  const ayrilan = new Map<string, bigint>();
  const ayir = (a: Ayirma): void => {
    satirinki.get(a.satirId)!.push(a);
    ayrilan.set(anahtar(a), (ayrilan.get(anahtar(a)) ?? 0n) + binde(a.miktar));
  };
  // 5244: yoldaki teslime ayrılan miktar sepetten de alınmaz; tek satırlık taşımadaki gibi eksi onayı da bunu açmaz.
  const yolda = new Map<string, bigint>();
  const yoldaki = async (yer: { malzemeId: number; konumId: number; partiId: number | null }): Promise<bigint> => {
    const m = yolda.get(anahtar(yer)) ?? binde(await sorgular.yoldaAyrilan(db, yer.malzemeId, yer.konumId, yer.partiId, null));
    yolda.set(anahtar(yer), m);
    return m;
  };
  const yoldakiEngeli = async (malzemeId: number, yer: string, eldeki: bigint, yoldaMiktar: bigint, miktar: string): Promise<void> => {
    const engel = yoldaMiktar <= 0n ? null : serbestMiktarEngeli(bindenMetin(eldeki), bindenMetin(yoldaMiktar), miktar, 'yoldaki teslime ayrılmış');
    if (engel) throw dogrulama(`${(await adlar(db, [malzemeId])).get(malzemeId) ?? `kart ${String(malzemeId)}`} (${yer}): ${engel}`, 'miktar');
  };
  // Yeri belli satırlar önce: kaynaksız satır onlardan kalanı, varsa başka gözü alır.
  const yetmeyen = new Map<string, { malzemeId: number; mevcut: bigint }>();
  for (const s of satirlar) {
    if (s.kaynakKonumId === null) continue;
    const yer = { malzemeId: s.malzemeId, konumId: s.kaynakKonumId, partiId: s.partiId };
    const mevcut = binde((await sorgular.bakiyeKilitle(db, s.malzemeId, s.kaynakKonumId, s.partiId))?.miktar ?? '0');
    const kalan = mevcut - (ayrilan.get(anahtar(yer)) ?? 0n), yeterli = kalan >= binde(s.miktar);
    await yoldakiEngeli(s.malzemeId, s.kaynakKonumKod ?? '', kalan, await yoldaki(yer), s.miktar);
    await hataliyiKoru(db, { ...yer, statuId: null, kaliteDurumu: 'serbest' }, (ayrilan.get(anahtar(yer)) ?? 0n) + binde(s.miktar), eylem, hedefi(s.id));
    await eksiKaliteDenetle(db, yer, bindenMetin(kalan), s.miktar, islem);
    if (!yeterli) yetmeyen.set(anahtar(yer), { malzemeId: s.malzemeId, mevcut });
    ayir({ satirId: s.id, ...yer, partiSecimi: s.partiId === null ? null : 'kisi', miktar: bindenMetin(binde(s.miktar)), onayliEksi: !yeterli });
  }
  for (const [k, e] of yetmeyen) eksikler.push({ malzemeId: e.malzemeId, mevcut: bindenMetin(e.mevcut), istenen: bindenMetin(ayrilan.get(k)!) });
  for (const s of satirlar) {
    if (s.kaynakKonumId !== null) continue;
    const b = await sorgular.serbestBakiyeler(db, s.malzemeId);
    const kullanilabilir = b.filter((x) => KULLANILABILIR.has(x.konumTur));
    for (const x of kullanilabilir) await yoldaki(x);
    const isaret = await oneriIsaretleri(db, b, [uretimEmriId]);
    const oner = (miktarOf: (x: BakiyeHam) => string, istenen = s.miktar) => cikisOnerisi(b.map((x) => ({ ...isaret(x, uretimEmriId), bakiyeId: x.id, konumId: x.konumId, konumKod: x.konumKod, konumTur: x.konumTur, partiId: x.partiId, partiEtiketi: null, miktar: miktarOf(x), ilkGiris: x.ilkGiris, sonKullanma: x.sonKullanma })), istenen, sktBugun());
    const kalani = (x: BakiyeHam): bigint => binde(x.miktar) - (ayrilan.get(anahtar(x)) ?? 0n);
    const hatalisi = new Map((await hatalisiDusulmus(db, kullanilabilir)).map((x) => [x.id, x.hatali.reduce((t, h) => t + h.miktar, 0n)]));
    const o = oner((x) => bindenMetin(kalani(x) - (yolda.get(anahtar(x)) ?? 0n) - (hatalisi.get(x.id) ?? 0n)));
    if (!o.yeterli) {
      // Öneriye girmeyen lotun (son kullanma tarihi geçmiş) yoldası eksiğin nedeni değildir.
      const onerilebilir = new Set(oner((x) => x.miktar, bindenMetin(b.reduce((t, x) => t + (binde(x.miktar) > 0n ? binde(x.miktar) : 0n), 0n))).oneriler.map((x) => x.bakiyeId));
      const tutulan = kullanilabilir.filter((x) => onerilebilir.has(x.id) && (yolda.get(anahtar(x)) ?? 0n) > 0n);
      await yoldakiEngeli(s.malzemeId, [...new Set(tutulan.map((x) => x.konumKod))].join(', '), binde(o.mevcut) + tutulan.reduce((t, x) => t + yolda.get(anahtar(x))!, 0n),
        tutulan.reduce((t, x) => t + yolda.get(anahtar(x))!, 0n), s.miktar);
      for (const x of kullanilabilir) {
        if (onerilebilir.has(x.id) && (hatalisi.get(x.id) ?? 0n) > 0n) await hataliyiKoru(db, x, binde(x.miktar), eylem, null);
      }
    }
    let kalan = binde(s.miktar);
    for (const x of o.oneriler) { ayir({ satirId: s.id, malzemeId: s.malzemeId, konumId: x.konumId, partiId: x.partiId, partiSecimi: x.partiId === null ? null : 'en_eski', miktar: x.miktar, onayliEksi: false }); kalan -= binde(x.miktar); }
    if (kalan > 0n) {
      const islenmisYerler = await sorgular.islenmisDepoYerleri(db, s.malzemeId);
      if (islenmisYerler.length > 0) throw dogrulama(yersizIslenmisEngeli((await adlar(db, [s.malzemeId])).get(s.malzemeId) ?? `kart ${String(s.malzemeId)}`, o.mevcut, islenmisYerler), 'miktar');
      // Bakiyeyi sepetin öteki satırı tükettiyse eksik yine o bakiyededir; ileti ikisinin toplamını yazar.
      const butun = oner((x) => x.miktar);
      eksikler.push({ malzemeId: s.malzemeId, mevcut: butun.mevcut, istenen: bindenMetin(binde(s.miktar) + binde(butun.mevcut) - binde(o.mevcut)) });
      const son = o.oneriler[o.oneriler.length - 1] ?? butun.oneriler[butun.oneriler.length - 1];
      ayir({ satirId: s.id, malzemeId: s.malzemeId, konumId: son?.konumId ?? (kabul ??= await kabulKonumu(db)), partiId: son?.partiId ?? null, partiSecimi: son?.partiId ? 'en_eski' : null, miktar: bindenMetin(kalan), onayliEksi: true });
    }
  }
  if (eksikler.length > 0 && !eksiOnay) {
    const ad = await adlar(db, eksikler.map((e) => e.malzemeId));
    const ilk = eksikler[0]!;
    throw onayGerekli(`Yetersiz stok: ${eksikler.map((e) => `${ad.get(e.malzemeId) ?? `kart ${e.malzemeId}`} mevcut ${e.mevcut}, istenen ${e.istenen}`).join('; ')}. Yine de teslim etmek için onaylayın; bakiye eksiye düşer.`,
      { mevcut: ilk.mevcut, eksikler });
  }
  return { satirIdler: satirlar.map((x) => x.id), ayirmalar: satirlar.flatMap((x) => satirinki.get(x.id)!) };
}
async function fisOzetiCevir(db: Db, f: sorgular.FisHam): Promise<FisOzeti> {
  const { kisiId, ...geri } = f;
  const nolar = await emirNoHaritasi(db, [f.uretimEmriId]);
  return { ...geri, emirNo: emirNoDe(nolar, f.uretimEmriId), kisiAd: (await kisiAdlari(db, [kisiId])).get(kisiId) ?? null };
}
// Taşı: satırın hedefi verilmişse o, verilmemişse ortak hedef; her hedef için ayrı fiş (fiş tek hedeflidir). Hepsi tek işlemde.
export async function teslimEt(db: Db, kisiId: number, g: TeslimKomutu): Promise<SepetTeslimCevabi> {
  const satirHedefi = new Map((g.satirHedefleri ?? []).map((x) => [Number(x.satirId), Number(x.hedefKonumId)]));
  for (const h of new Set([...satirHedefi.values(), ...(g.hedefKonumId === undefined ? [] : [Number(g.hedefKonumId)])])) await elleHedefKonumu(db, h, 'hedefKonumId');
  const hedefi = (satirId: number): number | null => satirHedefi.get(satirId) ?? (g.hedefKonumId === undefined ? null : Number(g.hedefKonumId));
  const { satirIdler, ayirmalar } = await sepetiAyir(db, kisiId, g.eksiOnay === true, 'gonderme', hedefi);
  if ([...satirHedefi.keys()].some((id) => !satirIdler.includes(id))) throw dogrulama('Sepet satırı bulunamadı; sayfayı yenileyin.', 'satirHedefleri');
  if (satirIdler.some((id) => hedefi(id) === null)) throw dogrulama('Her satırın teslim yerini seçin.', 'hedefKonumId');
  await siraliKilitle(db, ...ayirmalar.flatMap((a) => [a, { ...a, konumId: hedefi(a.satirId)! }]));
  return korumali(async () => {
    const gruplar = new Map<number, number[]>();
    for (const a of ayirmalar) {
      const hedef = hedefi(a.satirId)!;
      const hareketler = gruplar.get(hedef) ?? [];
      gruplar.set(hedef, hareketler);
      if (a.konumId === hedef) continue;
      const b = await sorgular.bakiyeKilitle(db, a.malzemeId, a.konumId, a.partiId);
      hareketler.push(await sorgular.hareketYaz(db, hareket({ tur: 'transfer', malzemeId: a.malzemeId, miktar: a.miktar, kisiId, partiId: a.partiId, partiSecimi: a.partiSecimi, kaynakKonumId: a.konumId, hedefKonumId: hedef, onayliEksi: a.onayliEksi, aciklama: g.aciklama ?? null })));
      await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, fark: -binde(a.miktar) });
      const ambalaj = b?.ambalajTur && b.ambalajOlcu !== 'ozel' ? { tur: b.ambalajTur, olcu: b.ambalajOlcu ?? '', uzunluk: null, genislik: null, yukseklik: null, adet: null } : null;
      await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: hedef, partiId: a.partiId, fark: binde(a.miktar), ilkGiris: b?.ilkGiris ?? null, ambalaj });
    }
    const fisler: FisOzeti[] = [];
    for (const [hedef, hareketler] of gruplar) {
      const fisId = await sorgular.fisAc(db, { no: await belgeNo(db, 'stok.fis-no', 'stok_fis'), hedefKonumId: hedef, cikisNedeni: null, uretimEmriId: null, aciklama: g.aciklama ?? null, kisiId });
      if (hareketler.length) await sorgular.fisSatiriYaz(db, fisId, hareketler);
      fisler.push(await fisOzetiCevir(db, (await sorgular.fisBul(db, fisId))!));
    }
    await sorgular.sepetiBosalt(db, kisiId, satirIdler);
    return { fis: fisler[0]!, fisler };
  });
}
export const stoktanDus = (db: Db, kisiId: number, g: StoktanDusKomutu): Promise<{ fis: FisOzeti }> => baskaIsiSorarak(db, g.baskaIsOnayi, 'ver', (soru) => sepetiDus(db, kisiId, g, soru));
async function sepetiDus(db: Db, kisiId: number, g: StoktanDusKomutu, soru: BaskaIsSorusu): Promise<{ fis: FisOzeti }> {
  const emir = g.uretimEmriId ?? null;
  const { satirIdler, ayirmalar } = await sepetiAyir(db, kisiId, g.eksiOnay === true, 'cikis', () => null, emir === null ? null : Number(emir));
  await sevkCikisiniDenetle(db, [...new Set(ayirmalar.map((a) => a.malzemeId))], g.cikisNedeni);
  await sarfEmriDenetle(db, kisiId, emir === null ? null : Number(emir));
  await elleVerilebilirMi(db, emir === null ? null : Number(emir), g.cikisNedeni);
  await elleCikisDenetle(db, ayirmalar, emir === null ? null : Number(emir), g.cikisNedeni);
  return korumali(async () => {
    const hareketler: number[] = [];
    for (const a of ayirmalar) {
      if (g.cikisNedeni === 'uretime_sarf') await sorulaninAyrilaniDus(db, soru, kisiId, { ...a, statuId: null, kalite: 'serbest', miktar: binde(a.miktar), uretimEmriId: emir === null ? null : Number(emir) });
      await rezerveyiAsmasin(db, a.malzemeId, null, emir === null ? null : Number(emir), binde(a.miktar), { parti: a.partiId });
      const baskasinin = await sarftaEksilen(db, soru, { ...a, statuId: null, kaliteDurumu: 'serbest', miktar: binde(a.miktar), uretimEmriId: emir === null ? null : Number(emir), cikisNedeni: g.cikisNedeni });
      await rezerveDegistir(db, { malzemeId: a.malzemeId, statuId: null, uretimEmriId: emir === null ? null : Number(emir), fark: -binde(a.miktar) });
      hareketler.push(await sorgular.hareketYaz(db, hareket({ tur: 'cikis', malzemeId: a.malzemeId, miktar: a.miktar, kisiId, partiId: a.partiId, partiSecimi: a.partiSecimi, kaynakKonumId: a.konumId, onayliEksi: a.onayliEksi, cikisNedeni: g.cikisNedeni, uretimEmriId: emir, aciklama: notuBasa(baskasinin, g.aciklama ?? null) })));
      await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, fark: -binde(a.miktar) });
    }
    const fisId = await sorgular.fisAc(db, { no: await belgeNo(db, 'stok.fis-no', 'stok_fis'), hedefKonumId: null, cikisNedeni: g.cikisNedeni, uretimEmriId: emir, aciklama: g.aciklama ?? null, kisiId });
    await sorgular.fisSatiriYaz(db, fisId, hareketler);
    await sorgular.sepetiBosalt(db, kisiId, satirIdler);
    return { fis: await fisOzetiCevir(db, (await sorgular.fisBul(db, fisId))!) };
  });
}
export async function fisListesi(db: Db, s: FislerListesi): Promise<SayfaliListe<FisOzeti>> {
  const l = await sayfaliListe(s, { say: () => sorgular.fisSay(db), satirlar: (d) => sorgular.fisler(db, s, d) });
  const kisiler = await kisiAdlari(db, [...new Set(l.satirlar.map((f) => f.kisiId))]);
  return { ...l, satirlar: l.satirlar.map(({ kisiId, ...f }) => ({ ...f, kisiAd: kisiler.get(kisiId) ?? null })) };
}
export const malzemeFisiAyrintisiOku = (db: Db, id: number): Promise<MalzemeFisiAyrintiCevabi> =>
  malzemeFisi.malzemeFisiAyrintisi(db, id, (h) => hareketleriCevir(db, h));
export async function fisAyrintisi(db: Db, id: number): Promise<FisAyrintiCevabi> {
  const f = await sorgular.fisBul(db, id);
  if (!f) throw bulunamadi('Fiş bulunamadı.');
  return { fis: await fisOzetiCevir(db, f), hareketler: await hareketleriCevir(db, await sorgular.fisinHareketleri(db, id)) };
}

// ---- Kod çözümleme (DEP-55): önek ayrımı ortak kod sözlüğünden (#1070); kaydın varlığını stok doğrular, bilinmeyen kod uydurulmaz --
async function lotCoz(db: Db, lotNo: string): Promise<KodCozCevabi | null> {
  const p = await sorgular.lotNoylaParti(db, lotNo);
  if (!p) return null;
  const o = await malzemeOzeti(db, p.malzemeId);
  if (!o) return null;
  const b = await sorgular.lotBakiyeleri(db, p.id);
  const ad = new Map(o.ad === null ? [] : [[o.id, o.ad]]);
  const nolar = await emirNoHaritasi(db, [p.uretimEmriId, ...b.map((x) => x.uretimEmriId)]);
  return {
    tur: 'lot', parti: { id: p.id, lotNo: p.lotNo, etiket: partiEtiketi(p, emirNoDe(nolar, p.uretimEmriId)) ?? p.lotNo },
    ozet: { id: o.id, tur: o.tur, kod: o.kod, ad: o.ad, onayDurumu: o.onayDurumu, kullanilabilir: await malzemeKullanilabilirMi(db, o.id), birim: o.birim },
    toplam: bindenMetin(b.reduce((t, x) => t + binde(x.miktar), 0n)), bakiyeler: b.map((x) => bakiyeSatiri(x, ad, nolar)),
  };
}
// 4877: bölünmüş hatalı lotunun etiketi okutulunca, yerine geçen etiketler söylenir.
function bolunmusEtiketiReddet(r: RefakatPartisiHam | null): void {
  if (r !== null && (r.bolunenler ?? []).length > 0) throw dogrulama(iptalKartIletisi(r), 'kod');
}
// Refakat kartı: lotun çözümü ve kartın partisi.
async function refakatCoz(db: Db, id: number): Promise<KodCozCevabi | null> {
  const r = await sorgular.etkinRefakatPartisiBul(db, id);
  bolunmusEtiketiReddet(r);
  // Lot bekleyen (istisna) kartın lot satırı yok; kodu tanınmaz, kart Lot bekleyen kartlar listesinden açılır.
  // 4620 D3: üretim lotunun stoğu kendi partisindedir (numarası UL no); kaynak lota (LT) hiç düşülmez (Risk D3 koşul 1).
  const lotNo = r === null ? null : r.uretimLotNo === null ? r.lotNo : (await sorgular.uretimLotuHmPartisi(db, r.id, r.malzemeId)) === null ? null : r.uretimLotNo;
  const lot = r === null || lotNo === null ? null : await lotCoz(db, lotNo);
  if (!r || lot?.tur !== 'lot') return null;
  return { ...lot, refakat: (await refakatPartileriCevir(db, [r]))[0]! };
}
async function konumCoz(db: Db, kod: string): Promise<KodCozCevabi | null> {
  const k = await sorgular.konumKoduyla(db, kod);
  if (!k) return null;
  const { sonHareketId, bakiyeler: b } = await gozBakiyeleri(db, k.id);
  const nolar = await emirNoHaritasi(db, b.map((x) => x.uretimEmriId));
  return { tur: 'konum', konum: k, sonHareketId, bakiyeler: b.map((x) => bakiyeSatiri(x, new Map(), nolar)) };
}
async function malzemeCoz(db: Db, no: number): Promise<KodCozCevabi | null> {
  const o = await malzemeOzeti(db, no);
  if (!o) return null;
  const b = await sorgular.malzemeBakiyeleri(db, o.id);
  const ad = new Map(o.ad === null ? [] : [[o.id, o.ad]]);
  const nolar = await emirNoHaritasi(db, b.map((x) => x.uretimEmriId));
  return {
    tur: 'malzeme', ozet: { id: o.id, tur: o.tur, kod: o.kod, ad: o.ad, onayDurumu: o.onayDurumu, kullanilabilir: await malzemeKullanilabilirMi(db, o.id), birim: o.birim },
    toplam: bindenMetin(b.reduce((t, x) => t + binde(x.miktar), 0n)), bakiyeler: b.map((x) => bakiyeSatiri(x, ad, nolar)),
    kesit: await malzemeKesiti(db, o.id),
  };
}
// Üretim emri kodu stokta çözülmez (emre çıkış bağlamada); sözlüğün tanımadığı öneksiz konum kodu (A-01-01, KABUL), eski `LOC-`
// biçimi ve düz kart no stokun kendi geri düşmesiyle aranır.
export async function kodCoz(db: Db, ham: string): Promise<KodCozCevabi> {
  const bulunan = await sirayliCoz<KodCozCevabi>(db, ham, {
    onekli: async (t) => (t.tur === 'lot' ? lotCoz(db, t.deger) : t.tur === 'refakat-partisi' ? refakatCoz(db, Number(t.deger)) : t.tur === 'konum' ? konumCoz(db, t.deger) : t.tur === 'malzeme' ? malzemeCoz(db, Number(t.deger)) : null),
    konum: (kod) => konumCoz(db, kod),
    malzeme: (no) => malzemeCoz(db, no),
  });
  return bulunan ?? { tur: 'bilinmiyor', kod: ham.trim() };
}
// Çözüm sırası iki okuma ucunda (kodCoz, okutCoz) aynıdır ve yalnız burada yazılır: önekli kod kendi yolundan; önek tanınmaz ya da
// kayıt bulunmazsa öneksiz konum kodu, en son düz kart no ya da katalog etiketi. Cevabı her uç kendi yetkisine göre kurar.
interface CozumYollari<T> {
  onekli: (t: KodTuru) => Promise<T | null>;
  konum: (kod: string) => Promise<T | null>;
  malzeme: (no: number) => Promise<T | null>;
}
async function sirayliCoz<T>(db: Db, ham: string, y: CozumYollari<T>): Promise<T | null> {
  const bulunan = await y.onekli(kodTuru(ham));
  if (bulunan) return bulunan;
  // 4620 D3: elle yazılan üretim lotu numarası karta çözülür. Önekle değil tam eşleşmeyle (numara kalıbı ayardandır; Risk D3 koşul 3).
  const ul = await sorgular.uretimLotuNoyla(db, ham.trim());
  if (ul !== null) {
    const kart = await y.onekli({ tur: 'refakat-partisi', deger: String(ul) });
    if (kart) return kart;
  }
  const g = geriDusmeKodlari(ham);
  const konum = await y.konum(g.konumKodu);
  if (konum) return konum;
  const no = g.kartNo ?? await katalogEtiketiKartNo(db, ham);
  return no === null ? null : y.malzeme(no);
}
// DEP-64: katalog etiketi (MK:<stok kodu>); kart no'yu Malzemeler verir, stok onun tablosunu okumaz. Kart yoksa null.
async function katalogEtiketiKartNo(db: Db, ham: string): Promise<number | null> {
  const stokKodu = katalogEtiketiStokKodu(ham);
  return stokKodu === null ? null : malzemeNoKoddan(db, stokKodu);
}

// ---- Malzeme isteği: üretim (Arkon) açar, depo hazırlar ve teslim eder ------------------------------------------------------
// İsteği üretim yapan kişi açar (emri başlatan işlem); istasyon kişinin iş merkezi kapsamında olmalıdır. Aynı kaynak kimliği
// ikinci kez istek açmaz, ilk kaydı döner (çağıranın tekrar denemesi ve eşzamanlı iki çağrı tek istek bırakır).
export async function malzemeIstegiAc(db: Db, k: Kullanici, girdi: MalzemeIstegiAcGirdisi): Promise<{ id: number; no: string; durum: MalzemeIstegiDurumu }> {
  if (!islemVarMi(k, URETIM_ISLEMI)) throw yetkiYok();
  const c = malzemeIstegiAcGirdisi.safeParse(girdi);
  if (!c.success) throw dogrulama(c.error.issues[0]!.message, c.error.issues[0]!.path.join('.') || undefined);
  const g = c.data;
  const kapsam = await kisininKapsami(db, k.id, kisininIzinliIsMerkezleri);
  const onceki = (await sorgular.istekleriKaynaktan(db, [g.kaynakKimligi]))[0];
  if (onceki) {
    kapsamDisiysaReddet(kapsam, onceki.istasyonId === null ? null : (await istasyonGetir(db, onceki.istasyonId))?.isMerkeziId ?? null);
    return { id: onceki.id, no: onceki.no, durum: onceki.durum };
  }
  const o = await malzemeOzeti(db, g.malzemeId);
  if (!o) throw dogrulama('Malzeme kartı bulunamadı.', 'malzemeId');
  if (!stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoklanmaz; istek malzeme kartıyla açılır.`, 'malzemeId');
  if (!(await malzemeKullanilabilirMi(db, g.malzemeId))) throw gecersiz(`${o.ad ?? o.kod}: kart kullanılabilir değil.`);
  const istasyon = await istasyonGetir(db, g.istasyonId);
  if (!istasyon || !istasyon.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
  kapsamDisiysaReddet(kapsam, istasyon.isMerkeziId);
  await emriStoktanOnceKilitle(db, g.uretimEmriId);
  if (g.uretimEmriId !== null) await istenebilirEmir(db, g.uretimEmriId);
  const durum = istekAcilisDurumu(await depodakiMiktar(db, g.malzemeId), g.miktar);
  const id = await sorgular.istekAc(db, { no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi: g.kaynakKimligi, malzemeId: g.malzemeId, miktar: g.miktar, istasyonId: g.istasyonId, uretimEmriId: g.uretimEmriId, aciklama: g.not ?? null, kisiId: k.id, durum });
  const i = id === null ? (await sorgular.istekleriKaynaktan(db, [g.kaynakKimligi]))[0]! : (await sorgular.istekBul(db, id))!;
  return { id: i.id, no: i.no, durum: i.durum };
}
export async function malzemeIstekleriniOku(db: Db, kaynakKimlikleri: string[]): Promise<Map<string, { id: number; no: string; durum: MalzemeIstegiDurumu; miktar: string; karsilanan: string | null; guncelleme: string }>> {
  if (kaynakKimlikleri.length === 0) return new Map();
  const satirlar = await sorgular.istekleriKaynaktan(db, [...new Set(kaynakKimlikleri)]);
  // Teslimi geri alınıp yerine kalanı açılan istek iptal görünür (5774); isteyene zincirin durumu söylenir, yoksa beklenen malzeme yeniden istenirdi.
  const iptaller = satirlar.filter((i) => i.durum === 'iptal').map((i) => i.id), zincirler = await sorgular.istekZincirleri(db, iptaller);
  return new Map(satirlar.map((i) => [i.kaynakKimligi, {
    id: i.id, no: i.no, miktar: i.miktar, guncelleme: i.guncelleme, ...iptalinDurumu(i, zincirler.filter((z) => i.durum === 'iptal' && z.kok === i.id && z.id !== i.id)),
  }]));
}
export async function stokYokIstekleri(db: Db, sinir: number): Promise<{ id: number; no: string; malzemeId: number; miktar: string; birim: string | null; uretimEmriId: number | null; istasyonId: number | null; acilma: string; guncelleme: string }[]> {
  const satirlar = await sorgular.stokYokIstekleri(db, Math.min(Math.max(1, Math.trunc(sinir)), 500));
  const ozetler = await malzemeOzetleri(db, satirlar.map((i) => i.malzemeId));
  return satirlar.map(({ acilis, ...i }) => ({ ...i, birim: ozetler.get(i.malzemeId)?.birim ?? null, acilma: acilis }));
}
export async function istekleriAdlandir(db: Db, satirlar: IstekHam[]): Promise<MalzemeIstegi[]> {
  const ad = await adlar(db, satirlar.map((i) => i.malzemeId));
  const yolda = new Map((await sorgular.yoldaTeslimleri(db, satirlar.map((i) => i.id))).map((t) => [t.istekId, t]));
  const istasyonlar = await istasyonAdlari(db, [...new Set(satirlar.flatMap((i) => [i.istasyonId, i.kaynakIstasyonId].filter((x): x is number => x !== null)))]);
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((i) => (i.kapatanKisiId === null ? [i.kisiId] : [i.kisiId, i.kapatanKisiId])))]);
  const yoldaki = (i: { id: number; miktar: string }): Pick<MalzemeIstegi, 'yoldaTeslim' | 'yoldaKismi'> => {
    const y = yolda.get(i.id);
    return y === undefined ? { yoldaTeslim: null, yoldaKismi: null } : { yoldaTeslim: { id: y.id, no: y.no }, yoldaKismi: yoldaKismi(i.miktar, y) };
  };
  return satirlar.map(({ kisiId, kapatanKisiId, toplamaDurumu, toplamaId, toplamaNo, ...i }) => ({
    ...i, malzemeAd: ad.get(i.malzemeId) ?? null, istasyonAd: i.istasyonId === null ? null : istasyonlar.get(i.istasyonId) ?? null,
    kaynakIstasyonAd: i.kaynakIstasyonId === null ? null : istasyonlar.get(i.kaynakIstasyonId) ?? null,
    kisiAd: kisiler.get(kisiId) ?? null, kapatanKisiAd: kapatanKisiId === null ? null : kisiler.get(kapatanKisiId) ?? null,
    ...(toplamaDurumu === 'topluyor' ? { toplamaId, toplamaNo } : { toplamaId: null, toplamaNo: null }),
    ...yoldaki(i),
  }));
}
// 4843: satırın hangi işin malzemesi olduğu (emir no, ürün adı); listeler tek okumayla adlandırılır, satır başına sorgu yoktur.
export async function islerineBagla<T extends { uretimEmriId: number | null }>(db: Db, listeler: readonly T[][]): Promise<(T & { emirNo?: string; urunAd?: string })[][]> {
  const idler = [...new Set(listeler.flat().flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
  if (idler.length === 0) return listeler.map((l) => [...l]);
  const [nolar, urunler] = [await emirNoHaritasi(db, idler), await emirMalzemeleri(db, idler)];
  const ad = await adlar(db, [...urunler.values()].flatMap((u) => (u.malzemeNo === null ? [] : [u.malzemeNo])));
  return listeler.map((l) => l.map((x) => {
    if (x.uretimEmriId === null) return x;
    const emirNo = emirNoDe(nolar, x.uretimEmriId), urunNo = urunler.get(x.uretimEmriId)?.malzemeNo ?? null;
    const urunAd = urunNo === null ? null : ad.get(urunNo) ?? null;
    return { ...x, ...(emirNo === null ? {} : { emirNo }), ...(urunAd === null ? {} : { urunAd }) };
  }));
}
export async function malzemeIstekleriListesi(db: Db, k: IstekKisisi, s: MalzemeIstekleriListesi): Promise<SayfaliListe<MalzemeIstegi>> {
  const istasyonlar = await istekIstasyonlari(db, k);
  const kisiSirasi = s.sirala === 'kim' ? await kisiAdSirasi(db) : [];
  const l = await sayfaliListe(s, { say: () => sorgular.istekSay(db, s.durum, istasyonlar), satirlar: (d) => sorgular.istekler(db, s.durum, s, kisiSirasi, d, istasyonlar) });
  return { ...l, satirlar: (await islerineBagla(db, [await istekleriAdlandir(db, l.satirlar)]))[0]! };
}
export async function malzemeIstegiGor(db: Db, k: IstekKisisi, id: number): Promise<MalzemeIstegiCevabi> {
  await istekKapsaminiDenetle(db, k, (await sorgular.istekBul(db, id))?.istasyonId ?? null);
  return malzemeIstegiOku(db, id);
}
export async function malzemeIstegiOku(db: Db, id: number): Promise<MalzemeIstegiCevabi> {
  const i = await sorgular.istekBul(db, id);
  if (!i) throw bulunamadi('Malzeme isteği bulunamadı.');
  return { istek: (await istekleriAdlandir(db, [i]))[0]! };
}
export const ISTASYON_ISTEGI = 'Bu istek bir istasyondan istendi; o istasyon karşılar ya da reddeder.';
export const ISTEK_HAZIRLANDI = 'Bu isteğin üretim lotu hazırlandı; lot Okut > Teslim et ile gider, vazgeçilirse depoya iade edilir.';
// Hazırlama istek açık kalır; teslim ve iptal kapatır. Teslim stok hareketi yazmaz: malzeme sepetle ya da çıkışla düşülür.
export async function malzemeIstegiGecir(db: Db, k: IstekKisisi, id: number, gecis: IstekGecisi, g: { surum: number; karsilanan?: string }): Promise<MalzemeIstegiCevabi> {
  const i = await sorgular.istekBul(db, id, true);
  if (i) {
    await istekKapsaminiDenetle(db, k, i.istasyonId);
    // Teslim alınınca kapanış (teslimiKapat) bu işlevden geçmez; buradaki geçişler depo işidir.
    if (i.kaynakIstasyonId !== null) throw cakisma(ISTASYON_ISTEGI);
    // 4620 D2: hazırlanan isteğin lotu doğdu; elle teslim lotu yerinde bırakır, iptal lotu sahipsiz bırakır (Durdur: kayıp kayıt).
    if (i.durum === 'hazirlandi') throw cakisma(ISTEK_HAZIRLANDI);
    const engel = istekGecisEngeli(i.durum, gecis);
    if (engel) throw cakisma(engel);
    // Listedeki istek iptal edilmez: liste onu yine toplar ve taşır (kart #1410).
    const liste = gecis === 'iptal' ? istekListeEngeli(i) : null;
    if (liste) throw cakisma(liste);
  }
  const durum = ({ hazirla: 'hazirlaniyor', teslim: 'teslim', iptal: 'iptal' } as const)[gecis];
  await surumluGuncelle({
    guncelle: () => sorgular.istekGecir(db, id, g.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI[gecis], durum, karsilanan: gecis === 'teslim' ? g.karsilanan! : null, kapatanKisiId: gecis === 'hazirla' ? null : k.id }),
    varMi: () => sorgular.istekVarMi(db, id),
    bulunamadiIletisi: 'Malzeme isteği bulunamadı.',
  });
  if (i && gecis === 'teslim') await kalaniAc(db, i, g.karsilanan!);
  if (i && gecis === 'hazirla') await istekHazirBildir(db, k.id, i);
  if (i && gecis === 'iptal') await istekKarsilanmadiBildir(db, k.id, i, null);
  if (i && gecis === 'teslim') await istekTeslimEdildiBildir(db, k.id, i, g.karsilanan!);
  return malzemeIstegiOku(db, id);
}
// 3619: isteği açan kişiye. Teslim yalnız doğrudan kapanışta (depo "Teslim et"); yolda teslimle kapanan istek teslim alınınca
// istegiTeslimlerleKapat'tan geçer ve bunu yaymaz: o teslim "teslim yolda" ile zaten duyurulmuştur.
async function istekHazirBildir(db: Db, yapanKisiId: number, i: IstekHam): Promise<void> {
  const o = await malzemeOzeti(db, i.malzemeId);
  await bildirimGonder(db, {
    tur: 'stok.istek-hazir', kayitNo: i.no, baslik: `${i.no}: ${o?.ad ?? o?.kod ?? 'malzeme'} hazırlanıyor`.slice(0, 200),
    metin: `${bindenMetin(binde(i.miktar))}${o?.birim ? ` ${o.birim}` : ''} isteğin hazırlanmaya başladı.`, kisiler: [i.kisiId], haric: yapanKisiId, kaynakKimlik: i.no,
  });
}
// 5046: istasyonun reddettiği (nedenli) ya da deponun iptal ettiği istek isteyene; kendi isteğini iptal eden almaz.
async function istekKarsilanmadiBildir(db: Db, yapanKisiId: number, i: IstekHam, neden: string | null): Promise<void> {
  const o = await malzemeOzeti(db, i.malzemeId);
  await bildirimGonder(db, {
    tur: 'stok.istek-reddedildi', kayitNo: i.no, baslik: `${i.no}: ${o?.ad ?? o?.kod ?? 'malzeme'} isteğin ${neden === null ? 'iptal edildi' : 'reddedildi'}`,
    metin: kararMetni(`${bindenMetin(binde(i.miktar))}${o?.birim ? ` ${o.birim}` : ''}`, neden), kisiler: [i.kisiId], haric: yapanKisiId, kaynakKimlik: i.no,
  });
}
async function istekTeslimEdildiBildir(db: Db, yapanKisiId: number, i: IstekHam, karsilanan: string): Promise<void> {
  const o = await malzemeOzeti(db, i.malzemeId);
  const birim = o?.birim ? ` ${o.birim}` : '';
  await bildirimGonder(db, {
    tur: 'stok.istek-teslim-edildi', kayitNo: i.no, baslik: `${i.no}: ${o?.ad ?? o?.kod ?? 'malzeme'} teslim edildi`.slice(0, 200),
    metin: `${bindenMetin(binde(karsilanan))}${birim} teslim edildi${binde(karsilanan) === binde(i.miktar) ? '' : ` (istenen ${bindenMetin(binde(i.miktar))}${birim})`}; istek kapandı.`,
    kisiler: [i.kisiId], haric: yapanKisiId, kaynakKimlik: i.no,
  });
}
// Kısmi karşılanan isteğin kalanı aynı kişiye, istasyona ve emre yeni istekle açılır. Kimliği kapanan isteğe ve sırasına bağlıdır: teslimi geri
// alınan istek yeniden eksik kapanınca iptal edilen kalan dirilmez, sıradaki kimlikle yenisi açılır (5769). Çağıran ana isteği kilitler.
const kalanKimligi = (i: IstekHam, sira: number): string => `${i.kaynakKimligi.slice(0, 100)}~k${i.id}${sira === 1 ? '' : `.${sira}`}`;
async function kalanlari(db: Db, i: IstekHam): Promise<IstekHam[]> {
  const kalanlar: IstekHam[] = [];
  for (;;) {
    const x = (await sorgular.istekleriKaynaktan(db, [kalanKimligi(i, kalanlar.length + 1)]))[0];
    if (!x) return kalanlar;
    kalanlar.push(x);
  }
}
async function kalanlardaIstenen(db: Db, i: IstekHam): Promise<bigint> {
  const kalanlar = [];
  for (const x of await kalanlari(db, i)) {
    const t = x.durum === 'iptal' ? await sorgular.istegeTeslimler(db, x.id) : null;
    kalanlar.push({ ...x, giden: t === null ? 0n : binde(t.yolda) + binde(t.alinan) + await kalanlardaIstenen(db, x) });
  }
  return kalanlarinIstedigi(kalanlar);
}
// Teslimi geri alınan istek bütün miktarıyla açılır. Kalanı duruyorsa açılmaz (5774): ikisi birlikte istenenden fazlasını isterdi; eksiği yeni
// kalan ister. Hiç alınmamış sayılan istek iptal görünür, "0 teslim edildi" yazmaz.
export async function geriAlinaninIsteginiAc(db: Db, i: IstekHam, kisiId: number): Promise<void> {
  await kalanlariniIptalEt(db, i, kisiId);
  const kaynaklar = ['teslim'];
  if (await kalanlardaIstenen(db, i) <= 0n) { await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar, durum: 'acik', karsilanan: null, kapatanKisiId: null }); return; }
  const alinan = binde((await sorgular.istegeTeslimler(db, i.id)).alinan), karsilanan = bindenMetin(alinan);
  await sorgular.istekGecir(db, i.id, i.surum, alinan > 0n ? { kaynaklar, durum: 'teslim', karsilanan, kapatanKisiId: i.kapatanKisiId } : { kaynaklar, durum: 'iptal', karsilanan: null, kapatanKisiId: kisiId });
  await kalaniAc(db, i, karsilanan);
}
// Ana istek yeniden bütün miktarla açılınca kalanı iptal olur. Teslimi yolda ya da bir kısmı alınmış kalan
// durur: iptal edilse o parça sayılmaz, bir daha istenirdi. Kilit, aynı anda gönderilen teslimi bekler.
async function kalanlariniIptalEt(db: Db, i: IstekHam, kisiId: number): Promise<void> {
  for (const { id } of await kalanlari(db, i)) {
    const x = (await sorgular.istekBul(db, id, true))!;
    const t = await sorgular.istegeTeslimler(db, id);
    if (binde(t.yolda) > 0n || binde(t.alinan) > 0n) continue;
    await sorgular.istekGecir(db, id, x.surum, { kaynaklar: ['acik', 'stok_yok'], durum: 'iptal', karsilanan: null, kapatanKisiId: kisiId });
  }
}
// Emrin o anki durumu okunur: bitişi geri alınan emrin isteği yaşar (4927).
export async function emriKapananIstekMi(db: Db, uretimEmriId: number | null): Promise<boolean> {
  const e = uretimEmriId === null ? null : await uretimEmriOzeti(db, uretimEmriId);
  return e !== null && kapananEmrinIstegiDuserMi(e, (await emirlerinKatildigi(db, [e.id])).get(e.id)?.emirId ?? null);
}
export async function kalaniAc(db: Db, i: IstekHam, karsilanan: string): Promise<void> {
  const miktar = acilacakKalan(i.miktar, karsilanan, await kalanlardaIstenen(db, i));
  if (miktar === null || await emriKapananIstekMi(db, i.uretimEmriId)) return;
  await sorgular.istekAc(db, {
    no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi: kalanKimligi(i, (await kalanlari(db, i)).length + 1), malzemeId: i.malzemeId, miktar, istasyonId: i.istasyonId,
    uretimEmriId: i.uretimEmriId, aciklama: `${i.no} kalanı`, kisiId: i.kisiId, kaynakIstasyonId: i.kaynakIstasyonId,
    durum: i.kaynakIstasyonId !== null ? 'acik' : istekAcilisDurumu(await depodakiMiktar(db, i.malzemeId), miktar),
  });
}

// ---- Malzeme · Teslim: bütün sayfalardan istek ve iki adımlı teslim (kart #1208) ------------------------------------------------
// Depo isteği teslim eder. İstasyonsuz istekte malzeme kişinin istasyonuna taşınır (kart #1289, "İstasyonuna aktar"): istasyon
// verilmezse kişinin bulunduğu istasyon (STK-T7); o da bilinmiyorsa depo seçer. İstasyonlu istek teslim kaydıyla taşınır, burada yalnız kapanır.
export const istekTeslimEt = (db: Db, k: Kullanici, id: number, g: IstekTeslimGovdesi): Promise<MalzemeIstegiCevabi> =>
  baskaIsiSorarak(db, g.baskaIsOnayi, 'ver', (soru) => istegiTeslimEt(db, k, id, g, soru));
async function istegiTeslimEt(db: Db, k: Kullanici, id: number, g: IstekTeslimGovdesi, soru: BaskaIsSorusu): Promise<MalzemeIstegiCevabi> {
  const i = await sorgular.istekBul(db, id, true);
  if (i) await istekKapsaminiDenetle(db, k, i.istasyonId);
  if (i?.kaynakIstasyonId != null) throw cakisma(ISTASYON_ISTEGI);
  if (i?.durum === 'hazirlandi') throw cakisma(ISTEK_HAZIRLANDI);
  const listede = i ? istekListeEngeli(i) : null;
  if (listede) throw cakisma(listede);
  let acilan = null as AcilanKart | null;
  if (i && i.istasyonId === null) {
    const engel = istekGecisEngeli(i.durum, 'teslim');
    if (engel) throw cakisma(engel);
    if (g.kaynakKonumId === undefined) throw dogrulama('Malzemenin verildiği konumu seçin.', 'kaynakKonumId');
    const kaynak = await aktifKonum(db, Number(g.kaynakKonumId), 'kaynakKonumId');
    if (kaynak.tur === 'istasyon') throw dogrulama('İstasyondan kişiye teslim, teslim et ile yapılır.', 'kaynakKonumId');
    let istasyonId = g.istasyonId === undefined || g.istasyonId === null ? null : Number(g.istasyonId);
    if (istasyonId === null) {
      const kapsamdakiler = await kapsamdakiIstasyonlar(db, await kapsamOku(db, i.kisiId));
      istasyonId = buradakiIstasyon(await acikIstasyon(db, i.kisiId), kapsamdakiler.map((x) => x.id), await atananIstasyonlar(db, i.kisiId));
    }
    if (istasyonId === null) throw dogrulama('Kişinin bulunduğu istasyon bilinmiyor; istasyonu seçin.', 'istasyonId');
    const hedef = await istasyonKonumuBul(db, istasyonId, 'istasyonId');
    const statuId = g.statuId === undefined || g.statuId === null ? null : Number(g.statuId);
    let partiId: number | null;
    if (g.partiId !== undefined) partiId = g.partiId === null ? null : Number(g.partiId);
    else {
      const p = partiSec(await sorgular.konumdakiPartiler(db, i.malzemeId, kaynak.id, statuId), undefined);
      if (p.tur === 'secim-gerekli') throw dogrulama('Bu konumda birden çok parti var; partiyi seçin.', 'partiId', { partiler: p.partiler });
      partiId = p.partiId;
    }
    const miktar = bindenMetin(binde(g.karsilanan));
    // Emre ve lota açık kart varsa kart bu teslimin malzemesi ve lotuyla uyumlu olmalı; yoksa aşağıda aynı işlemde açılır (depocu etiketi görür).
    const kart = i.uretimEmriId === null || partiId === null ? null : await sorgular.acikRefakatPartisi(db, i.uretimEmriId, partiId);
    const kartEngeli = kart === null ? null : refakatTeslimEngeli(kart, { malzemeId: i.malzemeId, partiId, uretimEmriId: i.uretimEmriId });
    if (kartEngeli) throw dogrulama(kartEngeli, 'partiId');
    await korumali(async () => {
      const veris = { uretimEmriId: i.uretimEmriId, malzemeId: i.malzemeId, partiId, statuId, kalite: 'serbest' as const, konumId: kaynak.id, miktar: binde(miktar), sorulur: true };
      const hazir = await verisHazirla(db, k.id, veris);
      await siraliKilitle(db, { malzemeId: i.malzemeId, konumId: kaynak.id, partiId, statuId }, { malzemeId: i.malzemeId, konumId: hedef, partiId, statuId });
      const b = await sorgular.bakiyeKilitle(db, i.malzemeId, kaynak.id, partiId, statuId);
      if (binde(b?.miktar ?? '0') < binde(miktar)) throw dogrulama(`Konumda yeterli stok yok (mevcut ${bindenMetin(binde(b?.miktar ?? '0'))}).`, 'karsilanan');
      await hataliyiKoru(db, { malzemeId: i.malzemeId, konumId: kaynak.id, partiId, statuId, kaliteDurumu: 'serbest' }, binde(miktar), 'verilemez', hedef);
      await sorulaninAyrilaniDus(db, soru, k.id, veris);
      if (i.uretimEmriId !== null) await rezerveyiAsmasin(db, i.malzemeId, statuId, i.uretimEmriId, binde(miktar), { yerDegistirir: { ...veris, hedefKonumId: hedef, kisiId: k.id } });
      const baskasinin = await baskaIstenEksilen(db, soru, { ...veris, kaliteDurumu: veris.kalite, hedefKonumId: hedef });
      if (hazir === null) acilan = await emreKartiSagla(db, k.id, { uretimEmriId: i.uretimEmriId, partiId, malzemeId: i.malzemeId });
      else ({ partiId, kart: acilan } = await verisPartisi(db, k.id, hazir, veris));
      await sorgular.hareketYaz(db, hareket({
        tur: 'transfer', malzemeId: i.malzemeId, miktar, kisiId: k.id, partiId, partiSecimi: partiId === null ? null : 'kisi', kaynakKonumId: kaynak.id, hedefKonumId: hedef,
        onayliEksi: false, uretimEmriId: i.uretimEmriId, kaynakStatuId: statuId, hedefStatuId: statuId,
        aciklama: notuBasa(baskasinin, [`İstek ${i.no}`, istenenFazlaNotu(i.miktar, miktar)].filter((x) => x !== null).join(' · ')),
      }));
      await bakiyeDegistir(db, { malzemeId: i.malzemeId, konumId: kaynak.id, partiId, statuId, fark: -binde(miktar) });
      await bakiyeDegistir(db, { malzemeId: i.malzemeId, konumId: hedef, partiId, statuId, fark: binde(miktar), ilkGiris: b?.ilkGiris ?? null });
    });
  }
  const cevap = await malzemeIstegiGecir(db, k, id, 'teslim', g);
  return acilan === null ? cevap : { ...cevap, acilanKartlar: [acilan] };
}

// Biten ya da iptal edilen emre istek açılmaz (kart #1413): kapanınca açık istekleri de iptal olur. İstek açan her yol, durumu okumadan önce
// emri kilitler (5245): aynı anda kapanan emir isteği ya görüp kapatır ya da istek kapanışı görür.
async function istenebilirEmir(db: Db, uretimEmriId: number): Promise<void> {
  const e = await uretimEmriOzeti(db, uretimEmriId);
  if (e === null) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  if (e.durum === 'bitti' || e.durum === 'iptal') throw dogrulama(`Emir ${e.emirNo} ${e.durum === 'bitti' ? 'bitti' : 'iptal edildi'}; malzeme istenmez.`, 'uretimEmriId');
}
// 5000: okutarak alma istek değildir; kapanmış iş, buradaki parçası eksisini kapatıyorsa alabilir. Kilit altında
// sorulur: aynı anda ikinci okutma birincinin kapattığı eksiyi görür. Miktarı rezerveyiAsmasin sınırlar.
async function alinabilirEmir(db: Db, uretimEmriId: number, x: { malzemeId: number; partiId: number | null; statuId: number | null; konumId: number }): Promise<void> {
  await sorgular.rezerveKilidi(db, x.malzemeId);
  const durum = (await uretimEmriOzeti(db, uretimEmriId))?.durum;
  if ((durum === 'bitti' || durum === 'iptal') && x.statuId !== null && (await kapaliEmrinPayi(db, x.malzemeId, x.statuId, uretimEmriId, { ...x, kalite: 'serbest' }) ?? 0n) > 0n) return;
  await istenebilirEmir(db, uretimEmriId);
}
// Depo konumlarındaki (raf, kabul, zemin) serbest ve statülü toplam; istek açılış durumunun ölçüsüdür (STK-T1).
export async function depodakiMiktar(db: Db, malzemeId: number): Promise<string> {
  return bindenMetin((await sorgular.istekStoklari(db, [malzemeId])).reduce((t, r) => t + binde(r.miktar), 0n));
}
export const kapsamOku = (db: Db, kisiId: number): Promise<Kapsam> => kisininKapsami(db, kisiId, kisininIzinliIsMerkezleri);
// Liste süzgeci için kapsamdaki bütün istasyonlar (pasifler dahil); sınırsız kapsamda null (süzülmez). İstasyonu olmayan kayıt süzgeçte ayrıca geçer.
export async function istasyonKapsamiIdleri(db: Db, kapsam: Kapsam): Promise<number[] | null> {
  if (kapsamSuzgeci(kapsam) === null) return null;
  return (await tumIstasyonlar(db, { pasiflerDahil: true })).filter((i) => kapsamdaMi(kapsam, i.isMerkeziId)).map((i) => i.id);
}
// İstek ve toplama listelerinin kişisi: muafiyet (3094 a) işlem listesinden okunur.
export interface IstekKisisi { id: number; islemler: readonly string[] }
export async function istekIstasyonlari(db: Db, k: IstekKisisi): Promise<number[] | null> {
  return istekKapsamindanMuafMi(k.islemler) ? null : istasyonKapsamiIdleri(db, await kapsamOku(db, k.id));
}
export async function istekKapsaminiDenetle(db: Db, k: IstekKisisi, istasyonId: number | null): Promise<void> {
  if (!istekKapsamindanMuafMi(k.islemler)) await istasyonKapsaminiDenetle(db, k.id, istasyonId);
}
// Tekil kayıt ve komut: istasyonlu kaydın iş merkezi kişinin kapsamında olmalıdır; istasyonsuz kayıt geçer.
export async function istasyonKapsaminiDenetle(db: Db, kisiId: number, istasyonId: number | null): Promise<void> {
  if (istasyonId === null) return;
  kapsamDisiysaReddet(await kapsamOku(db, kisiId), (await istasyonGetir(db, istasyonId))?.isMerkeziId ?? null);
}
// Kapsamdaki aktif istasyonlar; sınırsız kapsamda null (hepsi).
export async function kapsamdakiIstasyonlar(db: Db, kapsam: Kapsam): Promise<{ id: number; kod: string; ad: string; isMerkeziId: number | null }[]> {
  return (await aktifIstasyonlar(db)).filter((i) => kapsamdaMi(kapsam, i.isMerkeziId)).map((i) => ({ id: i.id, kod: i.kod, ad: i.ad, isMerkeziId: i.isMerkeziId }));
}
// İstasyonun stok konumu ilk kullanımda ana depoda açılır; adı istasyonun adıdır (harita ve istasyonlar aynı kaydı gösterir).
export async function istasyonKonumuBul(db: Db, istasyonId: number, alan: string): Promise<number> {
  const varOlan = await sorgular.istasyonKonumu(db, istasyonId);
  if (varOlan !== null) return varOlan;
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist || !ist.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', alan);
  const id = await sorgular.istasyonKonumuAc(db, { depoId: await anaDepo(db), kod: `IST-${istasyonId}`, ad: ist.ad.slice(0, 60), istasyonId });
  return id ?? (await sorgular.istasyonKonumu(db, istasyonId))!;
}
// Yer, istasyon ya da stok konumudur. Kaynak istasyonsa kişinin kapsamında olmalıdır; kaynak depo konumuysa depo işlemi gerekir.
export async function yerCoz(db: Db, k: Kullanici, yer: TeslimYeri, alan: string, kaynakMi: boolean, kapsam: Kapsam, takimhane = false): Promise<number> {
  if ('istasyonId' in yer) {
    const istasyonId = Number(yer.istasyonId);
    if (kaynakMi) {
      const ist = await istasyonGetir(db, istasyonId);
      if (!ist || !ist.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', alan);
      kapsamDisiysaReddet(kapsam, ist.isMerkeziId);
    }
    return istasyonKonumuBul(db, istasyonId, alan);
  }
  const konumId = Number(yer.konumId);
  const konum = await (kaynakMi ? aktifKonum : elleHedefKonumu)(db, konumId, alan, takimhane);
  // Okutulan istasyon etiketi konum kodu taşır: istasyon olarak çözülür, kapsam denetimi aynı yoldan geçer.
  if (konum.tur === 'istasyon') {
    const istasyonId = await sorgular.konumIstasyonu(db, konumId);
    if (istasyonId === null) throw dogrulama('İstasyon bulunamadı ya da pasif.', alan);
    return yerCoz(db, k, { istasyonId }, alan, kaynakMi, kapsam);
  }
  // Serbest ara alan fabrikadaki ortak bekleme yeridir: oradan almak depo işlemi istemez.
  if (kaynakMi && konum.tur !== 'ara_alan' && !islemVarMi(k, 'stok.transfer')) throw yetkiYok();
  return konumId;
}
// İstasyon konumunun saklı kodu (IST-<id>) yalnız konum tekilliği içindir; ekranda istasyonun kendi kodu görünür.
export async function istasyonKodlari(db: Db, istasyonIdler: readonly (number | null)[]): Promise<Map<number, string>> {
  if (!istasyonIdler.some((i) => i !== null)) return new Map();
  return new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.kod]));
}
export async function toplamaHedefiGoster(db: Db, toplamaId: number) {
  const h = await sorgular.toplamaHedefi(db, toplamaId);
  if (h === null || h.istasyonId === null) return h;
  return { ...h, kod: (await istasyonKodlari(db, [h.istasyonId])).get(h.istasyonId) ?? h.kod };
}
// "Depo rafa koysun" ile bırakılan bitmiş parçanın teslimleri; geri verilen hammadde kendi yerinin adıyla kalır.
async function rafaBirakilanlar(
  db: Db, satirlar: readonly { id: number; okutarak: boolean; malzemeId: number; uretimEmriId: number | null; kaynakKonumId: number | null; hedefKonumId: number }[], uclar: ReadonlyMap<number, { istasyonId: number | null; tur: KonumTuru }>,
): Promise<Set<number>> {
  const bitmis = (t: (typeof satirlar)[number], urun: boolean): boolean => rafaBirakilanMi({
    okutarak: t.okutarak, urun, kaynakIstasyonId: uclar.get(t.kaynakKonumId ?? 0)?.istasyonId ?? null, hedefTuru: uclar.get(t.hedefKonumId)?.tur ?? null });
  const aday = satirlar.filter((t) => t.uretimEmriId !== null && bitmis(t, true));
  const emirler = await uretimEmriOzetleri(db, aday.map((t) => t.uretimEmriId!));
  return new Set(aday.filter((t) => bitmis(t, emirler.get(t.uretimEmriId!)?.malzemeNo === t.malzemeId)).map((t) => t.id));
}
export async function teslimleriAdlandir(db: Db, satirlar: TeslimHam[]): Promise<Teslim[]> {
  const ad = await adlar(db, satirlar.map((t) => t.malzemeId));
  const sureDk = satirlar.some((t) => t.durum === 'yolda') ? await sistemAyariOku(db, 'stok.yolda-suresi-dk') : null;
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(satirlar.flatMap((t) => [t.kaynakKonumId, t.hedefKonumId]))])).map((u) => [u.konumId, u]));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((t) => [t.gonderenKisiId, t.kapatanKisiId, t.aliciKisiId, t.itirazKisiId].filter((x): x is number => x !== null)))]);
  const istKodlari = await istasyonKodlari(db, [...uclar.values()].map((u) => u.istasyonId));
  const uc = (id: number) => { const u = uclar.get(id); return { konumId: id, kod: (u?.istasyonId == null ? undefined : istKodlari.get(u.istasyonId)) ?? u?.kod ?? '', ad: u?.ad ?? null, istasyonId: u?.istasyonId ?? null }; };
  const rafa = await rafaBirakilanlar(db, satirlar, uclar);
  const baglar = await sorgular.teslimEtiketBaglari(db, satirlar.map((t) => t.id));
  const etiketleri = (id: number) => { const b = baglar.filter((x) => x.teslimId === id); return b.length === 0 ? {} : { uretimEtiketleri: b.map((x) => ({ no: x.etiketNo, miktar: x.miktar })) }; };
  const kartla = await kartlaGidenTeslimler(db, satirlar.flatMap((t) => (t.partiId !== null && t.statuId === null ? [t.id] : [])));
  const kartiyla = (id: number) => { const k = kartla.get(id); return k === undefined ? {} : { malzemeKarti: k }; };
  const hataliLotNolari = await sorgular.partiUretimLotNolari(db, satirlar.flatMap((t) => (t.partiId !== null && hataliTeslimininKaydi(t.kaynakKimligi) !== null ? [t.partiId] : [])));
  const hatalisi = (t: TeslimHam) => {
    const hataliKaydiId = hataliTeslimininKaydi(t.kaynakKimligi), hataliLotNo = t.partiId === null ? undefined : hataliLotNolari.get(t.partiId);
    return hataliKaydiId === null ? {} : { hataliKaydiId, ...(hataliLotNo === undefined ? {} : { hataliLotNo }) };
  };
  return satirlar.map((t) => ({
    ...etiketleri(t.id), ...kartiyla(t.id), ...hatalisi(t),
    id: t.id, no: t.no, malzemeId: t.malzemeId, malzemeAd: ad.get(t.malzemeId) ?? null, miktar: t.miktar, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kaliteDurumu,
    kaynak: uc(t.kaynakKonumId), hedef: { ...uc(t.hedefKonumId), ...(rafa.has(t.id) ? { ad: DEPODA_RAF_BEKLER } : {}) }, uretimEmriId: t.uretimEmriId, istekId: t.istekId, aciklama: t.aciklama, durum: t.durum,
    alinan: t.alinan, redNedeni: t.redNedeni, gonderenAd: kisiler.get(t.gonderenKisiId) ?? null,
    kapatanAd: t.kapatanKisiId === null ? null : kisiler.get(t.kapatanKisiId) ?? null, aliciAd: t.aliciKisiId === null ? null : kisiler.get(t.aliciKisiId) ?? null, gonderim: t.gonderim, kapanis: t.kapanis, surum: t.surum,
    okutarak: t.okutarak, itirazSonu: t.itirazSonu, sureSonu: t.durum === 'yolda' ? yoldaSureSonu(t.gonderim, sureDk) : null,
    itiraz: t.itirazNedeni === null || t.itirazZamani === null ? null
      : { neden: t.itirazNedeni, kisiAd: t.itirazKisiId === null ? null : kisiler.get(t.itirazKisiId) ?? null, zaman: t.itirazZamani, iadeTeslimId: t.iadeTeslimId },
  }));
}
// Son yaptıklarım (3085): yalnız kişinin kendi kaydı; kabul edilen teslim "Alındı"dır. Hedef istasyonsa istasyonun kodu yazılır.
export async function sonIslemlerim(db: Db, k: Kullanici): Promise<SonIslemlerimCevabi> {
  const satirlar = await sorgular.sonIslemlerim(db, k.id);
  const ad = await adlar(db, satirlar.map((x) => x.malzemeId));
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(satirlar.flatMap((x) => (x.kaynakKonumId === null ? [x.hedefKonumId] : [x.hedefKonumId, x.kaynakKonumId])))])).map((u) => [u.konumId, u]));
  const rafa = await rafaBirakilanlar(db, satirlar.filter((x) => x.tur === 'teslim'), uclar);
  const istKodlari = await istasyonKodlari(db, [...uclar.values()].map((u) => u.istasyonId));
  const kisiler = await kisiAdlari(db, [...new Set(satirlar.flatMap((x) => (x.aliciKisiId === null ? [] : [x.aliciKisiId])))]);
  return {
    islemler: satirlar.map((x) => {
      const u = uclar.get(x.hedefKonumId);
      return {
        tur: x.tur, id: x.id, no: x.no, malzemeAd: ad.get(x.malzemeId) ?? null, partiEtiketi: x.lotNo, miktar: x.miktar,
        nereye: { kod: (u?.istasyonId == null ? undefined : istKodlari.get(u.istasyonId)) ?? u?.kod ?? '', ad: x.tur === 'teslim' && rafa.has(x.id) ? DEPODA_RAF_BEKLER : u?.ad ?? null },
        aliciAd: x.aliciKisiId === null ? null : kisiler.get(x.aliciKisiId) ?? null,
        durum: x.durum === 'teslim' ? 'alindi' : x.durum, redNedeni: x.redNedeni, zaman: x.zaman, surum: x.surum,
      };
    }),
  };
}
export async function teslimOku(db: Db, id: number): Promise<TeslimCevabi> {
  const t = await sorgular.teslimBul(db, id);
  if (!t) throw bulunamadi('Teslim bulunamadı.');
  return { teslim: (await teslimleriAdlandir(db, [t]))[0]! };
}
// 4404 D6: kartın malzeme akışı (teslim zinciri); okuma /iz ile aynı yetkide.
export async function refakatTeslimZinciri(db: Db, id: number): Promise<TeslimZinciriCevabi> {
  const r = await sorgular.refakatPartisiBul(db, id);
  if (!r) throw bulunamadi('Malzeme kartı bulunamadı.');
  const sec = teslimZinciriSecimi(r, await sorgular.emrinRefakatPartileri(db, r.uretimEmriId));
  const satirlar = await sorgular.emrinTeslimZinciri(db, r.uretimEmriId, sec.haricPartiler, TESLIM_ZINCIRI_SINIRI);
  const gosterilen = satirlar.slice(0, TESLIM_ZINCIRI_SINIRI);
  return {
    teslimler: await teslimleriAdlandir(db, gosterilen),
    ortakIdler: gosterilen.filter((t) => sec.ortakMi(t.partiId)).map((t) => t.id),
    sinirda: satirlar.length > TESLIM_ZINCIRI_SINIRI,
  };
}
// Stoklanan, kullanılabilir kart; hizmet istenmez (satın alma talebiyle alınır).
export async function istenebilirKart(db: Db, malzemeId: number) {
  const o = await malzemeOzeti(db, malzemeId);
  if (!o) throw dogrulama('Malzeme kartı bulunamadı.', 'malzemeId');
  if (!stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoktan istenmez; satın alma talebiyle alınır.`, 'malzemeId');
  if (!(await malzemeKullanilabilirMi(db, malzemeId))) throw gecersiz(`${o.ad ?? o.kod}: kart kullanılabilir değil.`);
  return o;
}

// Bütün sayfalardan istek: kaynak kimliği kişiye bağlanır (başkasının ya da Arkon'un kimliğiyle çakışmaz). İstasyonsuz istek
// isteyen kişiye teslim edilir; istasyon verilirse kişinin kapsamında olmalıdır.
export async function genelIstekAc(db: Db, k: Kullanici, g: IstekAcGovdesi): Promise<MalzemeIstegiCevabi> {
  const kaynakKimligi = `kisi:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = (await sorgular.istekleriKaynaktan(db, [kaynakKimligi]))[0];
  if (onceki) return malzemeIstegiOku(db, onceki.id);
  const malzemeId = Number(g.malzemeId);
  await istenebilirKart(db, malzemeId);
  const istasyonId = g.istasyonId === null ? null : Number(g.istasyonId);
  if (istasyonId !== null) {
    const ist = await istasyonGetir(db, istasyonId);
    if (!ist || !ist.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
    kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  }
  const uretimEmriId = g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId);
  await emriStoktanOnceKilitle(db, uretimEmriId);
  if (uretimEmriId !== null) {
    await istenebilirEmir(db, uretimEmriId);
    await sahibininIsineVer(db, malzemeId, uretimEmriId);
  }
  // Soru 96 a: istasyondan istenen istek depo stoğuna bakmaz, açık açılır; o istasyonun yetkilisi karşılar. Kaynak istasyon kapsam dışı olabilir.
  const kaynakIstasyonId = g.kaynakIstasyonId === undefined || g.kaynakIstasyonId === null ? null : Number(g.kaynakIstasyonId);
  if (kaynakIstasyonId !== null) {
    const kaynak = await istasyonGetir(db, kaynakIstasyonId);
    if (!kaynak || !kaynak.aktif) throw dogrulama('Kaynak istasyon bulunamadı ya da pasif.', 'kaynakIstasyonId');
    const engel = istasyondanIstekEngeli(kaynakIstasyonId, istasyonId);
    if (engel) throw dogrulama(engel, istasyonId === null ? 'istasyonId' : 'kaynakIstasyonId');
  }
  const durum = kaynakIstasyonId !== null ? 'acik' : istekAcilisDurumu(await depodakiMiktar(db, malzemeId), g.miktar);
  const id = await sorgular.istekAc(db, {
    no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi, malzemeId, miktar: g.miktar, istasyonId, uretimEmriId,
    aciklama: g.not ?? null, kisiId: k.id, durum, kaynakIstasyonId,
  });
  return malzemeIstegiOku(db, id ?? (await sorgular.istekleriKaynaktan(db, [kaynakKimligi]))[0]!.id);
}

// Seçici: katalogdaki onaylı stoklanan kartlar, depo konumlarındaki serbest miktar ve statü kırılımıyla. Stoğu olmayan kart da listelenir.
export async function istekMalzemeleri(db: Db, ara: string | undefined): Promise<IstekMalzemeleriCevabi> {
  // Yalnız onaylı (aktif) kart: onaysız kart istenemez, seçicide de sunulmaz.
  const kartlar = (await malzemeAra(db, { metin: ara ?? '', turler: STOKLANIR_TURLER, yalnizAktif: true, sayfa: 1, sayfaBoyu: 30 })).satirlar;
  const stok = await sorgular.istekStoklari(db, kartlar.map((m) => m.id));
  return {
    malzemeler: kartlar.map((m) => {
      const satirlar = stok.filter((r) => r.malzemeId === m.id);
      return {
        id: m.id, kod: m.kod, ad: m.ad, birim: m.birim, tur: m.tur,
        kullanilabilir: satirlar.find((r) => r.statuId === null)?.miktar ?? '0',
        statuler: satirlar.flatMap((r) => (r.statuId === null ? [] : [{ statuId: r.statuId, miktar: r.miktar }])),
      };
    }),
  };
}

async function teslimHaritasi(db: Db): Promise<TeslimKutusuCevabi['harita']> {
  const depoId = await anaDepo(db);
  const y = await sorgular.yerlesim(db, depoId);
  if (!y) return null;
  return {
    bina: { x0: say(y.bina_x0), x1: say(y.bina_x1), z0: say(y.bina_z0), z1: say(y.bina_z1) }, kareBoyu: say(y.kare_boyu),
  };
}
async function teslimZemini(db: Db, konumIdleri: ReadonlySet<number>): Promise<TeslimKutusuCevabi['zemin']> {
  const { z, konumKaresi } = await zeminDurumu(db);
  if (z.bolumler.length === 0) return null;
  return {
    bolumler: z.bolumler.map(({ salonId, kod, sutunlar, satirlar }) => ({ salonId, kod, sutunlar, satirlar })),
    istasyonlar: z.bolumler.flatMap((b) => b.nesneler.flatMap((n) => (n.tur === 'istasyon' ? [{ istasyonId: n.id, salonId: b.salonId, hucre: n.hucre }] : []))),
    konumlar: [...konumKaresi].flatMap(([konumId, y]) => (konumIdleri.has(konumId) ? [{ konumId, salonId: y.salonId, hucre: y.hucre }] : [])),
  };
}
// Kendi gönderdiğim, istasyona gidiyorsa ve depo işlemim yoksa gelendir (4748 D2: iki tezgâha bakan operatör alır). Deponun istasyonlara
// gönderdikleri deponun gelenlerini doldurmaz; onları Depo işleri gösterir.
// Soru 133: kişiye teslim istasyona teslimdir; alıcı adı yalnız bilgi, istasyondaki herkes görür (kapsamı çağıran süzer).
export async function banaGelenler(db: Db, k: Kullanici, l: readonly TeslimHam[]): Promise<TeslimHam[]> {
  const benim = islemVarMi(k, 'stok.transfer') ? [] : l.filter((t) => t.gonderenKisiId === k.id);
  const istasyonlar = new Set(benim.length === 0 ? [] : (await sorgular.teslimUclari(db, [...new Set(benim.map((t) => t.hedefKonumId))])).filter((u) => u.istasyonId !== null).map((u) => u.konumId));
  return l.filter((t) => t.gonderenKisiId !== k.id || istasyonlar.has(t.hedefKonumId));
}
// 5350: verilen istasyonlardan, bugün atanmış (istasyona ya da oradaki makineye), izinli olmayan ve teslimi alabilen (hesabı açık, stok.istek,
// kapsamı tutan) en az bir kişisi olanlar. Okuma sayısı istasyon ve kişi sayısından bağımsızdır: sayaç herkeste dakikada bir çalışır.
async function alicisiOlanIstasyonlar(db: Db, istasyonIdler: ReadonlySet<number>): Promise<Set<number>> {
  const makineninIstasyonu = new Map((await tumMakineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.istasyonId]));
  const islemler = await kisilerinIslemleri(db);
  const izinli = new Set(await izinliKisiler(db, tesisGunu(new Date())));
  const adaylar = [
    ...await istasyonKisiAtamalari(db),
    ...(await makineKisiAtamalari(db)).map((a) => ({ istasyonId: makineninIstasyonu.get(a.makineId) ?? null, kisiId: a.kisiId })),
  ].filter((a): a is typeof a & { istasyonId: number } => a.istasyonId !== null && istasyonIdler.has(a.istasyonId) && !izinli.has(a.kisiId)
    && islemler.get(a.kisiId)?.includes('stok.istek') === true);
  const kisitlar = await kisilerinKapsamKisiti(db, [...new Set(adaylar.map((a) => a.kisiId))]);
  const kisitiVer = (_: Db, kisiId: number): Promise<number[]> => Promise.resolve(kisitlar.get(kisiId) ?? []);
  const isMerkezleri = new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  const sonuc = new Set<number>();
  for (const { istasyonId, kisiId } of adaylar) {
    if (!sonuc.has(istasyonId) && kapsamdaMi(await kisininKapsami(db, kisiId, kisitiVer), isMerkezleri.get(istasyonId) ?? null)) sonuc.add(istasyonId);
  }
  return sonuc;
}
// Teslim kutusunun gelenleri ve içlerinden başkasının işi olanlar (5350); kutu ile sayaç bunu okur. Başkasınınki cevaptan düşmez, işaretlenir:
// istasyonun kendi ekranı, "yolda" sayısı ve açık onay kutusu onu yine okur. Depo işlemi olan ile hiçbir yere atanmamış sınırsız kişi (müdür,
// yönetici) her geleni kendi işi görür. Ötekinde kendi işi listenin sınırına takılmasın diye önce okunur.
export async function kutununGelenleri(db: Db, k: Kullanici, atananlar: readonly number[]): Promise<{ gelenler: TeslimHam[]; baskasinin: ReadonlySet<number> }> {
  const kapsam = await kapsamOku(db, k.id);
  const sinirsiz = kapsamSuzgeci(kapsam) === null;
  const hedefler = sinirsiz ? null : (await kapsamdakiIstasyonlar(db, kapsam)).map((i) => i.id);
  const depo = islemVarMi(k, 'stok.transfer');
  if (depo || (sinirsiz && atananlar.length === 0)) return { gelenler: await banaGelenler(db, k, await sorgular.yoldakiGelenler(db, hedefler, depo)), baskasinin: new Set() };
  const acik = await acikIstasyon(db, k.id);
  const kendi = new Set([...atananlar, ...(await kisininAcikIsleri(db, k.id)).map((i) => i.istasyonId), ...(acik === null ? [] : [acik])]);
  const gelenler = await banaGelenler(db, k, await sorgular.yoldakiGelenler(db, hedefler, false, undefined, { istasyonlar: [...kendi], kisiId: k.id }));
  const uclar = new Map(gelenler.length === 0 ? [] : (await sorgular.teslimUclari(db, [...new Set(gelenler.map((t) => t.hedefKonumId))])).map((u) => [u.konumId, u.istasyonId]));
  const teslimler = gelenler.map((t) => ({ id: t.id, hedefIstasyonId: uclar.get(t.hedefKonumId) ?? null, adima: t.aliciKisiId === k.id }));
  const yabanci = new Set(teslimler.flatMap((t) => (t.hedefIstasyonId === null || t.adima || kendi.has(t.hedefIstasyonId) ? [] : [t.hedefIstasyonId])));
  const alicisiOlanlar = yabanci.size === 0 ? yabanci : await alicisiOlanIstasyonlar(db, yabanci);
  return { gelenler, baskasinin: new Set(teslimler.filter((t) => baskasininTeslimi(t, kendi, alicisiOlanlar)).map((t) => t.id)) };
}
// 4656 (kart c): Depo işlerinde yolda gelen bütün teslimler görünür, kişinin kendi gönderdiği dahil (Teslim kutusundaki "gelenler"den
// farkı yalnız budur; kapsam aynı).
export async function yoldakiTeslimIsleri(db: Db, k: Kullanici, enYeni: number): Promise<Teslim[]> {
  const kapsam = await kapsamOku(db, k.id);
  const sinirsiz = kapsamSuzgeci(kapsam) === null;
  const istasyonlar = sinirsiz ? null : (await kapsamdakiIstasyonlar(db, kapsam)).map((i) => i.id);
  return teslimleriAdlandir(db, await sorgular.yoldakiGelenler(db, istasyonlar, islemVarMi(k, 'stok.transfer'), enYeni));
}
async function sonAdiminYerleri(db: Db, depolar: readonly sorgular.TeslimDepoKonumu[], araAlanlar: Parameters<typeof sonAdimYerleri>[0]['araAlanlar']): Promise<SonAdimYeri[]> {
  const giris = await sorgular.ilkKabulKonumu(db);
  return sonAdimYerleri({ sevkiyat: await sevkiyatAlanlari(db), depoGirisi: depolar.find((d) => d.id === giris) ?? null, zemin: depolar.filter((d) => d.tur === 'depo_zemini'), araAlanlar });
}
export async function teslimKutusu(db: Db, k: Kullanici): Promise<IzsizKutu> {
  const kapsam = await kapsamOku(db, k.id);
  const istasyonlar = await kapsamdakiIstasyonlar(db, kapsam);
  // Kapsamı sınırsız kişi bütün istasyonlara geleni görür (iş merkezi olmayan istasyon dahil).
  const sinirsiz = kapsamSuzgeci(kapsam) === null;
  const depoKonumlari = await sorgular.teslimDepoKonumlari(db);
  const araAlanlar = await sorgular.teslimAraAlanlari(db);
  const sonAdim = await sonAdiminYerleri(db, depoKonumlari, araAlanlar);
  const atananlar = await atananIstasyonlar(db, k.id);
  const kapsamIdleri = sinirsiz ? null : istasyonlar.map((i) => i.id);
  const { gelenler: bana, baskasinin } = await kutununGelenleri(db, k, atananlar);
  const [gelenler, gonderdiklerim, okutarakAlinanlar] = await islerineBagla(db, [
    await satirlariOlc(db, await teslimleriAdlandir(db, bana)),
    await teslimleriAdlandir(db, await sorgular.gonderdiklerim(db, k.id)),
    await teslimleriAdlandir(db, await sorgular.okutarakAlinanlar(db, kapsamIdleri, k.id)),
  ]);
  const [isteklerim, bendenIstenenler] = await islerineBagla(db, [
    await istekleriAdlandir(db, await sorgular.isteklerim(db, k.id)),
    await istekleriAdlandir(db, await sorgular.istasyondanIstenenler(db, kapsamIdleri)),
  ]);
  return {
    gelenler: gelenler!.map((t) => (baskasinin.has(t.id) ? { ...t, baskasinin: true as const } : t)), gonderdiklerim: gonderdiklerim!, isteklerim: isteklerim!, bendenIstenenler: bendenIstenenler!, okutarakAlinanlar: okutarakAlinanlar!,
    istasyonlar: istasyonlar.map(({ id, kod, ad }) => ({ id, kod, ad })),
    hedefIstasyonlar: (await aktifIstasyonlar(db)).map((i) => ({ id: i.id, kod: i.kod, ad: i.ad })),
    depoKonumlari: depoKonumlari.map(({ id, kod, ad }) => ({ id, kod, ad })),
    araAlanlar,
    sonAdimYerleri: sonAdim,
    buradakiIstasyonId: buradakiIstasyon(await acikIstasyon(db, k.id), istasyonlar.map((i) => i.id), atananlar),
    atananIstasyonIdler: kapsamdakiAtananlar(istasyonlar.map((i) => i.id), atananlar),
    harita: await teslimHaritasi(db),
    zemin: await teslimZemini(db, new Set([...[...depoKonumlari, ...araAlanlar].map((x) => x.id), ...sonAdim.map((x) => x.konumId)])),
  };
}
// Kaynak satırı kilitlenir: eşzamanlı iki gönderim aynı serbest miktarı ikisi birden ayıramaz.
export async function serbestDenetle(
  db: Db, malzemeId: number, konumId: number, partiId: number | null, statuId: number | null, miktar: string, eylem: HataliEylem, hatali: HataliDenetimi, kalite: KaliteDurumu = 'serbest', uretimEmriId: number | null = null,
): Promise<void> {
  const b = await sorgular.bakiyeKilitle(db, malzemeId, konumId, partiId, statuId, kalite);
  const engel = serbestMiktarEngeli(b?.miktar ?? '0', await sorgular.yoldaAyrilan(db, malzemeId, konumId, partiId, statuId, kalite), miktar, eylem);
  if (engel && uretimEmriId !== null && partiId === null && statuId !== null && kalite === 'serbest') {
    // Satır bütünüyle örtülüyse kilitlenecek bakiye satırı yoktur; iki gönderim aynı parçayı ayrılan kilidiyle sırayla okur.
    await sorgular.rezerveKilidi(db, malzemeId);
    const ortulu = await emrinOrtuluPayi(db, { malzemeId, konumId, statuId }, uretimEmriId);
    if (binde(miktar) <= ortulu) return;
    if (ortulu > 0n) throw dogrulama(serbestMiktarEngeli(bindenMetin(ortulu), '0', miktar, eylem)!, 'miktar');
  }
  if (engel) throw dogrulama(engel, 'miktar');
  if (hatali !== 'serbest') await hataliyiKoru(db, { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite }, binde(miktar), eylem, hatali.hedefKonumId);
}
// Gönderilecek yerdeki stok: istasyon kişinin kapsamında olmalı, depo konumu depo işlemi ister (gönderimle aynı kural).
export async function yerdekiStok(db: Db, k: Kullanici, yer: TeslimYeri): Promise<YerdekiStokCevabi> {
  let konumId: number | null;
  if ('istasyonId' in yer) {
    const ist = await istasyonGetir(db, Number(yer.istasyonId));
    if (!ist) throw bulunamadi('İstasyon bulunamadı.');
    kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
    konumId = await sorgular.istasyonKonumu(db, ist.id);
  } else {
    konumId = Number(yer.konumId);
    if ((await sorgular.konumBul(db, konumId))?.tur !== 'ara_alan' && !islemVarMi(k, 'stok.transfer')) throw yetkiYok();
  }
  if (konumId === null) return { satirlar: [] };
  const bolum = await ortuluPaylarla(db, konumId, await kapaliIslerleBol(db, await emirsizSatirlariBol(db, await konumdakiSerbest(db, konumId))));
  const b = 'istasyonId' in yer ? await hatalisiDusulmus(db, bolum) : await kapaliIslerinHammaddesiyle(db, await hatalisiDusulmus(db, await birakanaGore(db, bolum)));
  // Payı başka istasyonda ayrılmış hatalı oraya dönebilsin diye hepsi hatalı olan satır da gelir; kendi istasyonunda kaliteye teslim edilir.
  const donebilen = (x: (typeof b)[number]): SatirHatalisi[] => x.hatali.filter((h) => h.istasyonId !== null && h.konumId !== konumId);
  const istasyonAdi = await istasyonAdlari(db, [...new Set(b.flatMap((x) => donebilen(x).map((h) => h.istasyonId!)))]);
  const kartlar = await malzemeOzetleri(db, [...new Set(b.map((x) => x.malzemeId))]);
  const nolar = await emirNoHaritasi(db, b.map((x) => x.uretimEmriId));
  const satirlar = b.filter((x) => binde(x.miktar) > 0n || donebilen(x).length > 0).map((x) => {
    const m = kartlar.get(x.malzemeId), hatali = donebilen(x).map((h) => ({ istasyonId: h.istasyonId!, ad: istasyonAdi.get(h.istasyonId!) ?? '', miktar: ucHane(h.miktar) }));
    return { malzemeId: x.malzemeId, kod: m?.kod ?? null, ad: m?.ad ?? null, partiId: x.partiId, partiEtiketi: partiEtiketi(x.partiId === null ? null : x, emirNoDe(nolar, x.uretimEmriId)), statuId: x.statuId,
      kaliteDurumu: x.kaliteDurumu, miktar: x.miktar, uretimEmriId: x.uretimEmriId, emirNo: emirNoDe(nolar, x.uretimEmriId), ...(x.rezervPayi ? { rezervPayi: true } : {}), ...(x.kapaliIs ? { kapaliIs: x.kapaliIs } : {}),
      ...(hatali.length === 0 ? {} : { hatali }) };
  });
  return { satirlar: (await satirlariOlc(db, satirlar)).map(({ birim: _birim, ...x }) => x) };
}
// 4653: kişinin bugün geçerli istasyon atamaları ve makine atamalarının istasyonları (istasyonlar modülünden; tekrar olabilir, kural tekler).
// Bitmiş ya da henüz başlamamış atama gelmez (geçerli atama sorgusu). İstasyonsuz makine sayılmaz.
export async function atananIstasyonlar(db: Db, kisiId: number): Promise<number[]> {
  const istasyonlar = (await istasyonKisiAtamalari(db, { kisiId })).map((a) => a.istasyonId);
  const makineAtamalari = await makineKisiAtamalari(db, { kisiId });
  if (makineAtamalari.length === 0) return istasyonlar;
  const makineninIstasyonu = new Map((await tumMakineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.istasyonId]));
  return [...istasyonlar, ...makineAtamalari.flatMap((a) => makineninIstasyonu.get(a.makineId) ?? [])];
}
// Kişi kodu anahtarı süreç başına üretilir ve hiçbir yere yazılmaz: kod kısa ömürlüdür, sunucu yeniden başlayınca ekran yeni kodu alır.
const KISI_KODU_ANAHTARI = randomBytes(32);
const kisiKoduImzasi = (govde: string): string => createHmac('sha256', KISI_KODU_ANAHTARI).update(govde).digest('hex').slice(0, 32);
export function kisiKodu(k: Kullanici, simdiMs = Date.now()): KisiKoduCevabi {
  const sonSn = Math.floor(simdiMs / 1000) + KISI_KODU_SURESI_SN;
  const govde = kisiKoduGovdesi(k.id, sonSn);
  return { kod: `${govde}-${kisiKoduImzasi(govde)}`, gecerlilikSonu: new Date(sonSn * 1000).toISOString() };
}
// Kişi kodu değilse null; kişi koduysa imza ve süre doğrulanır, kişinin bulunduğu istasyon (STK-T7) bulunur.
export async function kisiKoduCoz(db: Db, ham: string, alan = 'kod'): Promise<{ kisiId: number; ad: string | null; istasyon: { id: number; kod: string; ad: string } } | null> {
  const p = kisiKoduAyristir(ham);
  if (!p) return null;
  const beklenen = Buffer.from(kisiKoduImzasi(p.govde)), gelen = Buffer.from(p.imza);
  const engel = kisiKoduEngeli(p.sonSn, Math.floor(Date.now() / 1000), gelen.length === beklenen.length && timingSafeEqual(gelen, beklenen));
  if (engel) throw dogrulama(engel, alan);
  const ad = (await kisiAdlari(db, [p.kisiId])).get(p.kisiId) ?? null;
  const istasyonlar = await kapsamdakiIstasyonlar(db, await kapsamOku(db, p.kisiId));
  const buradaki = buradakiIstasyon(await acikIstasyon(db, p.kisiId), istasyonlar.map((i) => i.id), await atananIstasyonlar(db, p.kisiId));
  const ist = istasyonlar.find((i) => i.id === buradaki);
  if (!ist) throw dogrulama(`${ad ?? 'Kişi'} şu an bir istasyonda görünmüyor; teslim yerinin etiketini okutun.`, alan);
  return { kisiId: p.kisiId, ad, istasyon: { id: ist.id, kod: ist.kod, ad: ist.ad } };
}
// 4706: malzemesi bitmiş üretim lotunun kartı, malzemenin işlendiği lotun kartı gibi okunur (iki malzemeli emirde ikinci kartın işi odur).
async function lotunGuncelKarti(db: Db, id: number): Promise<RefakatPartisiHam | null> {
  let r = await sorgular.etkinRefakatPartisiBul(db, id);
  for (let i = 0; i < 20 && r !== null && r.uretimLotNo !== null && r.durum === 'acik'; i += 1) {
    if ((await sorgular.lotunStokluPartileri(db, r.id)).length > 0) return r;
    const tuketen = await sorgular.tuketenLot(db, r.id);
    if (tuketen === null) return r;
    r = await sorgular.etkinRefakatPartisiBul(db, tuketen);
  }
  return r;
}
// 4877: hatalı parçanın kartı okutulunca kararı kurul imzasındaysa "karar bekliyor" denmez.
async function okutulanKaliteEngeli(db: Db, r: { id: number; uretimLotNo: string | null; kaliteKarari?: string | null }): Promise<string | null> {
  if (kaliteLotu(r.uretimLotNo, r.kaliteKarari) === 'kalitede') {
    const kayit = await sorgular.lotunHataliKaydi(db, r.id);
    if (kayit !== null && (await kurulBekleyenler(db, [kayit])).has(kayit)) return KURUL_SECENEGI;
  }
  return kaliteLotuEngeli(r.uretimLotNo, r.kaliteKarari)?.kisa ?? null;
}
// QR Okut paneli (karar 91 a): alınabilir yer teslim gönderimiyle aynı kuraldır (yerCoz): kapsamdaki istasyon, serbest ara alan; depo
// işlemi olana her konum. Pasif ya da bilinmeyen kod "bilinmiyor" döner.
export async function okutCoz(db: Db, k: Kullanici, ham: string): Promise<OkutCozCevabi> {
  const kisi = await kisiKoduCoz(db, ham);
  if (kisi) return { tur: 'kisi', kod: ham.trim(), kisi: { id: kisi.kisiId, ad: kisi.ad }, istasyon: kisi.istasyon };
  const kapsam = await kapsamOku(db, k.id);
  const istasyonlar = new Set((await kapsamdakiIstasyonlar(db, kapsam)).map((i) => i.id));
  const depocu = islemVarMi(k, 'stok.transfer');
  const yerOku = async (konumIdler: number[]): Promise<Map<number, OkutYeri>> => {
    const uclar = await sorgular.teslimUclari(db, [...new Set(konumIdler)]);
    const kodlar = await istasyonKodlari(db, uclar.map((u) => u.istasyonId));
    return new Map(uclar.filter((u) => u.aktif).map((u) => [u.konumId, {
      konumId: u.konumId, kod: (u.istasyonId === null ? undefined : kodlar.get(u.istasyonId)) ?? u.kod, ad: u.ad, tur: u.tur, istasyonId: u.istasyonId,
    }]));
  };
  const alinir = (y: OkutYeri): boolean => (y.tur === 'istasyon' ? y.istasyonId !== null && istasyonlar.has(y.istasyonId) : depocu || y.tur === 'ara_alan');
  // Hepsi hatalı satır yalnız gönderme penceresinde seçilir; okutulan yerin içeriği alınabilecek olandır.
  const icerik = async (yer: TeslimYeri): Promise<YerdekiStokCevabi['satirlar']> => (await yerdekiStok(db, k, yer)).satirlar.filter((x) => binde(x.miktar) > 0n);
  // Lot ve malzeme etiketi parçanın emrini söylemez; payı yerin listesinden okunur. İki işin payı farklıysa yazılmaz, satır stok birimiyle kalır.
  const payiYerinden = async (c: OkutCozCevabi | null): Promise<OkutCozCevabi | null> => {
    if (c?.tur !== 'malzeme' || c.yerler.every((y) => y.statuId === null)) return c;
    const listeler = new Map<number, YerdekiStokCevabi['satirlar']>();
    for (const y of c.yerler) if (y.statuId !== null && !listeler.has(y.konumId)) listeler.set(y.konumId, await icerik(y.istasyonId === null ? { konumId: y.konumId } : { istasyonId: y.istasyonId }));
    return { ...c, yerler: c.yerler.map((y) => {
      const ayni = (listeler.get(y.konumId) ?? []).filter((x) => x.malzemeId === c.malzeme.id && x.partiId === y.partiId && x.statuId === y.statuId && x.kaliteDurumu === y.kaliteDurumu);
      const birAdet = ayni[0]?.birAdet;
      return y.statuId === null || birAdet === undefined || ayni.some((x) => x.birAdet !== birAdet) ? y : { ...y, birAdet };
    }) };
  };
  const yerCevabi = async (kod: string): Promise<OkutCozCevabi | null> => {
    const satir = await sorgular.konumKoduyla(db, kod);
    const yer = satir === null ? undefined : (await yerOku([satir.id])).get(satir.id);
    if (yer === undefined) return null;
    if (!alinir(yer)) return { tur: 'yer', yer, satirlar: null };
    return { tur: 'yer', yer, satirlar: await icerik(yer.istasyonId === null ? { konumId: yer.konumId } : { istasyonId: yer.istasyonId }) };
  };
  // Serbest miktar okutulan bakiyelerden tek seferde çıkar: yerler ve yoldaki ayrılanlar topluca okunur, yer başına sorgu atılmaz.
  const malzemeCevabi = async (malzemeId: number, parti: { id: number; etiket: string; uretimEmriId: number | null } | null, bakiyeler: BakiyeHam[], kartPayi: KartPayiOku | null = null): Promise<OkutCozCevabi | null> => {
    const o = await malzemeOzeti(db, malzemeId);
    if (!o) return null;
    const dolu = bakiyeler.filter((b) => b.malzemeId === malzemeId && (parti === null || b.partiId === parti.id) && binde(b.miktar) > 0n);
    const yerHaritasi = await yerOku(dolu.map((b) => b.konumId));
    const alinanlar = await hatalisiDusulmus(db, dolu.filter((b) => { const y = yerHaritasi.get(b.konumId); return y !== undefined && alinir(y); }));
    const yolda = await sorgular.konumlardakiYoldaAyrilanlar(db, malzemeId, [...new Set(alinanlar.map((b) => b.konumId))]);
    const nolar = await emirNoHaritasi(db, alinanlar.map((b) => b.uretimEmriId));
    const yerler: Extract<OkutCozCevabi, { tur: 'malzeme' }>['yerler'] = [];
    for (const konumId of new Set(alinanlar.map((b) => b.konumId))) {
      const yer = yerHaritasi.get(konumId)!;
      for (const x of alinanlar.filter((b) => b.konumId === konumId)) {
        const y = binde(yolda.find((t) => t.konumId === konumId && t.partiId === x.partiId && t.statuId === x.statuId && t.kaliteDurumu === x.kaliteDurumu)?.miktar ?? '0');
        const serbest = kartPayi?.(x, binde(x.miktar) - y)?.pay ?? binde(x.miktar) - y;
        if (serbest <= 0n) continue;
        yerler.push({ ...yer, partiId: x.partiId, partiEtiketi: partiEtiketi(x.partiId === null ? null : x, emirNoDe(nolar, x.uretimEmriId)), statuId: x.statuId, kaliteDurumu: x.kaliteDurumu, miktar: ucHane(serbest) });
      }
    }
    return { tur: 'malzeme', malzeme: { id: o.id, kod: o.kod, ad: o.ad, birim: o.birim, tur: o.tur }, parti, yerler, digerIstasyonlar: await digerIstasyonlar(malzemeId, parti) };
  };
  // Kişinin istasyon atamaları kart ve teslim cevabında sorulur; bir kez okunur.
  let atama: Promise<number[]> | undefined;
  const atananlar = (): Promise<number[]> => (atama ??= atananIstasyonlar(db, k.id));
  // Soru 93 a: kapsam dışı istasyonlardaki serbest miktar yalnız gösterilir; teslim akışına girmez (Malzeme iste ile alınır).
  const digerIstasyonlar = async (malzemeId: number, parti: { id: number } | null) =>
    (await malzemeninIstasyonlari(db, malzemeId, parti?.id)).filter((x) => !istasyonlar.has(x.istasyonId))
      .map(({ istasyonId, kod, ad, miktar }) => ({ istasyonId, kod, ad, miktar }));
  // 4704: kartın emri yalnız bir adımı okutanın istasyonundaysa cevaba girer; emir okuma yetkisi aranmaz (karar 22.12).
  const kartinEmri = async (emirId: number, g: {
    kartAdedi: number | null; etiketAdimi: number | null; gelenler: readonly TeslimHam[]; parcaIstasyonlari: readonly (number | null)[]; engel: string | null;
  }): Promise<Pick<Extract<OkutCozCevabi, { tur: 'malzeme' }>, 'kartEmri'>> => {
    const emir = await kartEmri(db, emirId);
    if (emir === null) return {};
    const gelenIstasyonlari: (number | null)[] = [];
    for (const x of g.gelenler) gelenIstasyonlari.push(await sorgular.konumIstasyonu(db, x.hedefKonumId));
    const hedefAdimlar = kartHedefAdimlari({
      adimlar: emir.adimlar, etiketAdimi: g.etiketAdimi, kapsam: istasyonlar, sinirsiz: kapsamSuzgeci(kapsam) === null, gelenIstasyonlari,
      acikIstasyon: await acikIstasyon(db, k.id), atananlar: await atananlar(), parcaIstasyonlari: g.parcaIstasyonlari,
    });
    return hedefAdimlar.length === 0 ? {} : { kartEmri: { ...emir, kartAdedi: g.kartAdedi, hedefAdimlar, engel: g.engel } };
  };
  const onekli = async (t: KodTuru): Promise<OkutCozCevabi | null> => {
    let bulunan: OkutCozCevabi | null = null;
    if (t.tur === 'konum') bulunan = await yerCevabi(t.deger);
    else if (t.tur === 'malzeme') bulunan = await payiYerinden(await malzemeCevabi(Number(t.deger), null, await sorgular.malzemeBakiyeleri(db, Number(t.deger))));
    else if (t.tur === 'lot') {
      const p = await sorgular.lotNoylaParti(db, t.deger);
      const nolar = p === null ? new Map() : await emirNoHaritasi(db, [p.uretimEmriId]);
      if (p) bulunan = await payiYerinden(await malzemeCevabi(p.malzemeId, { id: p.id, etiket: partiEtiketi(p, emirNoDe(nolar, p.uretimEmriId)) ?? p.lotNo, uretimEmriId: p.uretimEmriId }, await sorgular.lotBakiyeleri(db, p.id)));
      // 4703: lotun bir kısmı kartla yoldayken depoda kalanı etiketle çözülür, yoldaki kartla alınır; depoda serbest yoksa kart söylenir.
      const kartliYolda = p ? await kartaBagliYoldakiler(db, k, p.id) : [];
      if (kartliYolda.length > 0) {
        if (bulunan?.tur !== 'malzeme' || !bulunan.yerler.some((y) => !kartPayliSatir(y.tur, y.statuId))) {
          throw dogrulama(`Bu malzeme ${kartliYolda[0]!.etiket ?? 'bir'} malzeme kartına bağlı; teslim almak için kartı okutun.`, 'kod');
        }
        bulunan = { ...bulunan, kartliYolda };
      }
    } else if (t.tur === 'refakat-partisi') {
      // Refakat kartı (kart #123): veren için lotun alabileceği yerleri, alan için kendisine o kartla yoldaki teslimleri taşır (Soru 118 a).
      // Lot bekleyen (istisna) kartın lotu yok: okutma ekranı onu Dal 8'de gösterir; burada kod tanınmaz.
      // Soru 128: kartın satırları her okutana gelir; istisna kartı (lotsuz) da okutulur, alınacak yeri yoktur.
      const lot = await lotunGuncelKarti(db, Number(t.deger));
      bolunmusEtiketiReddet(lot);
      const r = lot === null ? null : await lotuEmriyle(db, lot);
      // 4620 D3: üretim lotunda okunan parti lotun kendi hammadde partisidir; yoksa (lotsuz kaynak, ya da henüz yok) yerler boş kalır,
      // kaynak lota (r.partiId, LT) düşülmez: yoksa LT'nin kalanı lot stoğu gibi görünür ve Teslim et yanlış partiden yazar (Risk D3 koşul 1).
      const lotId = r === null ? null : r.uretimLotNo === null ? r.partiId : await sorgular.uretimLotuHmPartisi(db, r.id, r.malzemeId);
      const refakat = r === null ? undefined : (await refakatPartileriCevir(db, [r]))[0];
      const m = !r || !refakat ? null : lotId === null
        ? await malzemeCevabi(r.malzemeId, null, [])
        : await malzemeCevabi(r.malzemeId, { id: lotId, etiket: refakat.etiket, uretimEmriId: null }, await sorgular.lotBakiyeleri(db, lotId), numarasizLotluKart(r) ? await kartPaylari(db, r) : null);
      if (r && refakat && m?.tur === 'malzeme') {
        const gelenler: TeslimHam[] = [];
        const yoldakiler = lotId === null ? [] : await sorgular.refakatYoldakiTeslimleri(db, r.uretimEmriId, lotId);
        for (const x of await banaGelenler(db, k, yoldakiler)) if (await teslimAlabilir(db, k, x)) gelenler.push(x);
        const okunanSatirlar = await satirlariOlc(db, (await refakatKartSatirlari(db, r.id)).map((x) => ({ ...x, uretimEmriId: r.uretimEmriId })));
        // 5417: sıradaki adımı depocunun kartı ve numaralı lotun "Teslim et"i okur; ötekilerde rota okunmaz.
        const depoKarti = depocu && refakat.durum !== 'iptal';
        // Numarasız kartın depodaki parçası kart satırı değildir; payı yerinden okunur.
        const paylariyla = async <T extends { statuId: number | null }>(l: readonly T[]): Promise<(T & { birAdet?: number })[]> =>
          (await satirlariOlc(db, l.map((x) => ({ malzemeId: r.malzemeId, statuId: x.statuId, uretimEmriId: r.uretimEmriId })))).map((x, i) => ({ ...l[i]!, ...(x.birAdet === undefined ? {} : { birAdet: x.birAdet }) }));
        const yerler = await paylariyla(m.yerler);
        const siradakiOku = depoKarti || (r.uretimLotNo !== null && m.yerler.length > 0) ? await kartSiradakileri(db, r, [...m.yerler, ...okunanSatirlar]) : null;
        const yoldaYerleri = depoKarti && yoldakiler.length > 0 ? await yerOku(yoldakiler.flatMap((x) => [x.kaynakKonumId, x.hedefKonumId])) : null;
        const yerAdi = (konumId: number): string[] => { const y = yoldaYerleri?.get(konumId); return y === undefined ? [] : [y.ad ?? y.kod]; };
        const satirdanMi = (t: TeslimHam, x: (typeof okunanSatirlar)[number]): boolean => t.kaynakKonumId === x.konumId && t.malzemeId === x.malzemeId && t.partiId === x.partiId && t.statuId === x.statuId;
        // Numarasız kartın depodaki malzemesi kart satırı değildir; oradan yola çıkanı kart başka yerden bilemez.
        const satirsizYoldakiler = yoldakiler.filter((t) => !gelenler.some((g) => g.id === t.id) && !okunanSatirlar.some((x) => satirdanMi(t, x)));
        const kartSatirlari = okunanSatirlar.map((x) => (!depoKarti ? x : {
          ...x, siradaki: siradakiOku!(x),
          ...(yoldaYerleri === null ? {} : { yoldaHedefler: [...new Set(yoldakiler.filter((t) => satirdanMi(t, x)).flatMap((t) => yerAdi(t.hedefKonumId)))] }),
        }));
        const kaliteEngeli = await okutulanKaliteEngeli(db, r);
        const kalan = m.yerler.some((y) => !kartPayliSatir(y.tur, y.statuId)) ? (await kartKalanlari(db, [r])).get(r.id) : undefined;
        // 3744: kartın emrinde başlamış (çalışan) adımın istasyonu; orada iş yeniden açılmaz, işe gidilir.
        const baslamisIstasyonlar = new Set((await emirAdimlari(db, [r.uretimEmriId])).filter((a) => a.durum === 'calisiyor' && a.istasyonId !== null).map((a) => a.istasyonId!));
        const anaEylem = refakatAnaEylemi({ gelenSayisi: gelenler.length, kartAcik: refakat.durum === 'acik', satirIstasyonlari: kartSatirlari.map((x) => x.istasyonId), kapsamdakiIstasyonlar: istasyonlar, baslamisIstasyonlar });
        // 4620 D4b: numaralı lotta üç seçenek; eski kartta bugünkü tek ana eylem.
        let lotSecenekleri: ReturnType<typeof uretimLotuSecenekleri> | undefined;
        if (r.uretimLotNo !== null) {
          const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, r.id);
          const gelen = gelenler[0];
          const adlar = await yerOku([...(yoldaki ? [yoldaki.hedefKonumId] : []), ...(gelen ? [gelen.hedefKonumId] : [])]);
          const stoklu = (await sorgular.lotunStokluPartileri(db, r.id)).length > 0;
          const sarf = stoklu ? null : await sorgular.lotunSonSarfi(db, r.id);
          const islendi = sarf === null ? null : islenmisLotMetni(islenenLotunAdimi(await teslimRotasi(db, r.uretimEmriId), sarf.isEmriId));
          const buradakiler = kartSatirlari.flatMap((x) => (x.istasyonId !== null && istasyonlar.has(x.istasyonId) ? [x.istasyonId] : []));
          lotSecenekleri = uretimLotuSecenekleri({
            kartAcik: refakat.durum === 'acik', anaEylem, kaliteEngeli,
            gelen: gelen === undefined ? null : { hedef: adlar.get(gelen.hedefKonumId)?.ad ?? null, miktar: bindenMetin(binde(gelen.miktar)) },
            yoldaki: yoldaki === null ? null : { hedef: adlar.get(yoldaki.hedefKonumId)?.ad ?? null },
            yerVar: m.yerler.length > 0, stoklu, islendi,
            istasyonda: buradakiler.length > 0, baslamis: buradakiler.some((i) => baslamisIstasyonlar.has(i)),
            siradaki: m.yerler.length === 0 || yoldaki !== null ? null : lotunSiradakisi(m.yerler.map((y) => ({ istasyonId: y.istasyonId, siradaki: siradakiOku!(y) }))),
          });
        }
        const emri = refakat.durum === 'iptal' ? {} : await kartinEmri(r.uretimEmriId, {
          kartAdedi: refakat.adet, etiketAdimi: null, gelenler, parcaIstasyonlari: kartSatirlari.map((x) => x.istasyonId), engel: kaliteEngeli,
        });
        const isIstasyonlari = emri.kartEmri?.adimlar.flatMap((a) => (emri.kartEmri!.hedefAdimlar.includes(a.isEmriId) && a.istasyon !== null ? [a.istasyon.id] : [])) ?? [];
        bulunan = { ...m, yerler, ...(lotId === null ? { parti: null, digerIstasyonlar: [] } : {}),
          ...(!depoKarti ? {} : {
            yerler: yerler.map((y) => ({ ...y, siradaki: siradakiOku!(y) })),
            depoKarti: {
              atanmis: (await atananlar()).some((i) => isIstasyonlari.includes(i)), emirDurumu: (await uretimEmriOzeti(db, r.uretimEmriId))?.durum ?? null, engel: kaliteEngeli,
              ...(satirsizYoldakiler.length === 0 ? {} : { yoldakiler: (await paylariyla(satirsizYoldakiler)).flatMap((t) => {
                const kaynak = yoldaYerleri?.get(t.kaynakKonumId);
                return kaynak === undefined ? [] : [{ malzemeId: t.malzemeId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: t.kaliteDurumu, miktar: t.miktar, kaynak, hedef: yerAdi(t.hedefKonumId)[0] ?? null, ...(t.birAdet === undefined ? {} : { birAdet: t.birAdet }) }];
              }) }),
            },
          }),
          refakat, gelenler: await satirlariOlc(db, await teslimleriAdlandir(db, gelenler)), kartSatirlari, ...(kalan === undefined ? {} : { kartKalani: kalanCevabi(kalan) }), anaEylem, ...(lotSecenekleri ? { lotSecenekleri } : {}),
          ...emri };
      }
    } else if (t.tur === 'raf') {
      const raf = await sorgular.rafKoduyla(db, t.deger);
      if (raf) {
        const gozler = await sorgular.rafinGozleri(db, raf.id);
        const yerler = await yerOku(gozler.map((g) => g.konumId));
        const icerikli: Extract<OkutCozCevabi, { tur: 'raf' }>['gozler'] = [];
        for (const y of gozler.flatMap((g) => yerler.get(g.konumId) ?? [])) {
          icerikli.push({ ...y, satirlar: alinir(y) ? await icerik({ konumId: y.konumId }) : null });
        }
        bulunan = { tur: 'raf', raf, gozler: icerikli };
      }
    } else if (t.tur === 'teslim') {
      const ts = t.bicim === 'kimlik' ? await sorgular.teslimBul(db, Number(t.deger)) : await sorgular.teslimNoyla(db, t.deger);
      if (ts) {
        // 4475 D4: alan adım ve parçanın ilerleyip ilerlemediği; alınmış etiket alan istasyonda işi açar (başlatmaz).
        const hedefIstasyonu = await sorgular.konumIstasyonu(db, ts.hedefKonumId);
        const adim = ts.uretimEmriId === null ? null : teslimHedefAdimi(await emirAdimlari(db, [ts.uretimEmriId]), ts.isEmriId);
        const sonraki = ts.durum !== 'yolda' && ts.uretimEmriId !== null
          ? await sorgular.sonrakiTeslim(db, { id: ts.id, uretimEmriId: ts.uretimEmriId, malzemeId: ts.malzemeId, partiId: ts.partiId }) : null;
        // 4666: adıma bağlanmamış alınmış teslimde parça bırakıldığı yerde rotadaki sıradaki adımını bekler; iş açılmaz.
        const siradaki = adim !== null || ts.durum !== 'teslim' || sonraki !== null || ts.uretimEmriId === null || ts.statuId === null
          ? null : parcaninSiradakiAdimi(await teslimRotasi(db, ts.uretimEmriId), ts.statuId);
        const eylem = teslimOkutEylemi({
          durum: ts.durum, gonderenBenim: ts.gonderenKisiId === k.id, alabilir: ts.durum === 'yolda' && (await banaGelenler(db, k, [ts])).length > 0 && await teslimAlabilir(db, k, ts),
          burada: hedefIstasyonu !== null && istasyonlar.has(hedefIstasyonu), adimDurumu: adim?.durum ?? null, sonrakiVar: sonraki !== null, siradakiVar: siradaki !== null,
        });
        // 4706: kâğıdı eskimiş üretim lotu, kartı okutulmuş gibi güncel hâliyle açılır.
        const lotKarti = eylem === 'kapandi' && ts.partiId !== null ? (await sorgular.partiLotlari(db, [ts.partiId])).get(ts.partiId) : undefined;
        if (lotKarti !== undefined && (await sorgular.etkinRefakatPartisiBul(db, lotKarti))?.durum === 'acik') {
          const kart = await onekli({ tur: 'refakat-partisi', deger: String(lotKarti) });
          if (kart !== null) return kart;
        }
        const [adli, guncel] = await satirlariOlc(db, await teslimleriAdlandir(db, sonraki === null || eylem !== 'kapandi' ? [ts] : [ts, sonraki]));
        return {
          tur: 'teslim', kod: ham.trim(), teslim: adli!, eylem, guncel: guncel ?? null, adim: adim === null ? null : { opNo: adim.opNo, isEmriId: adim.isEmriId },
          ...(siradaki === null ? {} : { siradaki: { opNo: siradaki.opNo, ad: siradaki.ad } }),
          // Gönderen ve başka istasyon yalnız bilgi görür; adedi yalnız birimi adet olan işlenmiş parçada bellidir (kg ile izlenen parça ve hammadde olabilir).
          ...(ts.uretimEmriId === null || (eylem !== 'teslim-al' && eylem !== 'isi-ac' && eylem !== 'ise-git') ? {} : await kartinEmri(ts.uretimEmriId, {
            kartAdedi: ts.statuId === null || (await malzemeOzetleri(db, [ts.malzemeId])).get(ts.malzemeId)?.birim?.toLocaleLowerCase('tr') !== 'adet' ? null : Number(ts.alinan ?? ts.miktar), etiketAdimi: ts.isEmriId, gelenler: eylem === 'teslim-al' ? [ts] : [],
            parcaIstasyonlari: ts.durum === 'teslim' ? [hedefIstasyonu] : [], engel: null,
          })),
        };
      }
    } else if (t.tur === 'uretim-emri' && t.bicim === 'kimlik') {
      return { tur: 'eski-kart', kod: ham.trim(), uretimEmriId: Number(t.deger) };
    }
    return bulunan;
  };
  // 1338 a, 1342 a: okutulan yerde başkasının sepetindeki miktar etiket olarak gelir; stok ayrılmaz.
  const sepetler = async (c: OkutCozCevabi): Promise<OkutCozCevabi> => {
    const konumlar = c.tur === 'yer' ? [c.yer.konumId] : c.tur === 'malzeme' ? c.yerler.map((y) => y.konumId) : c.tur === 'raf' ? c.gozler.map((g) => g.konumId) : [];
    const satirlar = await sorgular.baskaSepetlerdekiler(db, [...new Set(konumlar)], k.id);
    if (satirlar.length === 0) return c;
    const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
    const baskaSepetler = satirlar.filter((x) => c.tur !== 'malzeme' || x.malzemeId === c.malzeme.id)
      .map(({ kisiId, ...x }) => ({ ...x, kisiAd: adlar.get(kisiId) ?? null }));
    return baskaSepetler.length === 0 ? c : { ...c, baskaSepetler } as OkutCozCevabi;
  };
  const stokluCevap = async (c: OkutCozCevabi): Promise<OkutCozCevabi> =>
    sepetler((c.tur === 'malzeme' || c.tur === 'yer') && stokOkurMu(k) ? { ...c, stok: await kodCoz(db, (c.tur === 'malzeme' ? c.refakat?.qr : undefined) ?? ham) } : c);
  const c = await sirayliCoz(db, ham, { onekli, konum: yerCevabi, malzeme: async (no) => payiYerinden(await malzemeCevabi(no, null, await sorgular.malzemeBakiyeleri(db, no))) });
  if (c === null) return { tur: 'bilinmiyor', kod: ham.trim() };
  return c.tur === 'eski-kart' || c.tur === 'teslim' ? c : stokluCevap(c);
}
// 4404 D5 (Risk k3, k5): terminal işi malzeme etiketiyle başlatırken etiket başlatılan emrin malzeme kartına çevrilir; başlatma bugünkü kart
// yoluyla gider ve kartı orada yeniden denetler (bu okuma yalnız aramadır). Kart başlatılan emrindir, yakın emrin etiketinde de.
export async function teslimBaslatmaKarti(db: Db, k: Kullanici, g: { kod: string; uretimEmriId: number; isEmriId: number }): Promise<BaslatmaKartiCevabi> {
  const t = kodTuru(g.kod);
  if (t.tur !== 'teslim') throw dogrulama('Malzeme etiketi değil; malzeme kartını ya da etiketini okutun.', 'kod');
  const ts = t.bicim === 'kimlik' ? await sorgular.teslimBul(db, Number(t.deger)) : await sorgular.teslimNoyla(db, t.deger);
  if (!ts) throw dogrulama('Malzeme etiketi bulunamadı.', 'kod');
  const adim = (await emirAdimlari(db, [g.uretimEmriId])).find((a) => a.isEmriId === g.isEmriId);
  if (!adim || adim.istasyonId === null) throw bulunamadi('İş emri bulunamadı.');
  if (!(await kapsamdakiIstasyonlar(db, await kapsamOku(db, k.id))).some((i) => i.id === adim.istasyonId)) throw yetkiYok();
  const hedef = (await sorgular.teslimUclari(db, [ts.hedefKonumId]))[0];
  const ustler = await emirMalzemeleri(db, ts.uretimEmriId === null ? [g.uretimEmriId] : [g.uretimEmriId, ts.uretimEmriId]);
  const yakinEmirler = [ustler.get(g.uretimEmriId)?.ustEmirId ?? null].filter((x): x is number => x !== null);
  if (ts.uretimEmriId !== null && ustler.get(ts.uretimEmriId)?.ustEmirId === g.uretimEmriId) yakinEmirler.push(ts.uretimEmriId);
  const engel = teslimBaslatmaEngeli({
    durum: ts.durum, hedefIstasyonId: hedef?.istasyonId ?? null, hedefAd: hedef?.ad ?? null, istasyonId: adim.istasyonId, teslimEmriId: ts.uretimEmriId, uretimEmriId: g.uretimEmriId, yakinEmirler,
  });
  if (engel !== null) throw dogrulama(engel, 'kod');
  const kartlar = (await sorgular.emrinRefakatPartileri(db, g.uretimEmriId)).filter((r) => r.durum === 'acik' && r.birlestigiRefakatPartisiId === null);
  const partininKarti = ts.partiId === null ? null : (await sorgular.partiKaynagi(db, ts.partiId))?.refakatPartisiId ?? null;
  const etkinKart = partininKarti === null ? null : (await sorgular.etkinRefakatPartisiBul(db, partininKarti))?.id ?? null;
  kartlar.push(...(await kollarinLotlari(db, g.uretimEmriId)).filter((l) => l.id === etkinKart));
  const sec = teslimdenKart(ts.partiId, kartlar, etkinKart);
  if (sec === 'birden') throw dogrulama(`Bu emrin ${String(kartlar.filter((r) => r.partiId !== null).length)} malzeme kartı var; hangisiyle çalışıldığını kartı okutarak seçin.`, 'kod');
  if (sec === null) throw dogrulama('Bu emrin açık malzeme kartı yok; depo malzemeyi emre versin ya da iş kartsız başlatılsın.', 'kod');
  const r = (await refakatPartileriCevir(db, kartlar.filter((x) => x.id === sec.id)))[0]!;
  return { refakatPartisiId: r.id, etiket: r.etiket, teslimNo: ts.no };
}
// Stok okuması (sayfa ya da herhangi bir stok işlemi): okutma cevabına gözler ve toplam eklenir; panel ayrıca istek atmaz.
const stokOkurMu = (k: Kullanici): boolean => islemVarMi(k, 'sayfa.stok') || STOK_ISLEMLERI.some((i) => islemVarMi(k, i));
// İstasyon sepeti (kart #1353): istasyonun stoğu kapsamdaki herkese açıktır. Getiren, satıra son giren hareketin kişisidir (teslim,
// üretim sayımı ya da statü dönüşümü). Sonraki istasyon emrin iş emirlerinden okunur; adımın statüsünü Reçete ve Rota çözer.
export async function istasyonSepeti(db: Db, k: Kullanici, istasyonId: number): Promise<IstasyonSepetiCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  const sepet = await sepetiOku(db, ist);
  return { ...sepet, satirlar: await satirlariOlc(db, sepet.satirlar) };
}
// 1868: bir okumada birden çok sepet (iki sepet, gelecek sepet) aynı emir dilimini ve emir adımlarını paylaşır; emir başına ayrıntı
// okunmaz. Yalnız tek okumanın içinde yaşar (yazımdan sonra yeniden kurulur).
interface SepetBellegi { dilim: Promise<Awaited<ReturnType<typeof emirDilimi>>> | null; adimlar: Map<number, Awaited<ReturnType<typeof emirlerinAdimIstasyonlari>> extends Map<number, infer A> ? A | null : never> }
const sepetBellegi = (): SepetBellegi => ({ dilim: null, adimlar: new Map() });
async function bellektenEmirAdimlari(db: Db, idler: readonly number[], b: SepetBellegi): Promise<void> {
  const eksik = [...new Set(idler)].filter((id) => !b.adimlar.has(id));
  if (eksik.length === 0) return;
  const okunan = await emirlerinAdimIstasyonlari(db, eksik);
  for (const id of eksik) b.adimlar.set(id, okunan.get(id) ?? null);
}
async function sepetiOku(db: Db, ist: { id: number; kod: string; ad: string }, bellek: SepetBellegi = sepetBellegi()): Promise<IstasyonSepetiCevabi> {
  return (await sepetiOkuHam(db, ist, bellek)).cevap;
}
// 4570: üretim etiketi satırın sonraki sonucunu (çıkış adımı dahil) sunucuda yeniden hesaplar; sepet okumasıyla aynı yoldan geçer.
export type SepetSatiriSonucu = { satir: IstasyonSepetiSatiri; sonraki: SonrakiIstasyon; konumId: number };
// Etiket serbest satırındır: aynı lotun şartlı satırı aynı anahtarı taşır.
export async function sepetSatiriniBul(db: Db, ist: { id: number; kod: string; ad: string }, a: { malzemeId: number; partiId: number | null; statuId: number | null; uretimEmriId: number }): Promise<SepetSatiriSonucu | null> {
  const { cevap, sonuclar, konumId } = await sepetiOkuHam(db, ist, sepetBellegi());
  const i = cevap.satirlar.findIndex((x) => x.malzemeId === a.malzemeId && x.partiId === a.partiId && x.statuId === a.statuId && x.uretimEmriId === a.uretimEmriId && x.kaliteDurumu === undefined);
  return i < 0 || konumId === null ? null : { satir: cevap.satirlar[i]!, sonraki: sonuclar[i]!, konumId };
}
const sonrakiAlanlari = (s: SonrakiIstasyon, adlar: ReadonlyMap<number, { kod: string | null; ad: string }>): Pick<IstasyonSepetiSatiri, 'sonraki' | 'sonrakiYok' | 'sonrakiAdim'> => {
  if ('yok' in s) return { sonraki: null, sonrakiYok: s.yok, sonrakiAdim: 'adim' in s ? s.adim : null };
  const ad = adlar.get(s.istasyonId);
  return { sonraki: { istasyonId: s.istasyonId, kod: ad?.kod ?? null, ad: ad?.ad ?? `#${s.istasyonId}`, opNo: s.opNo }, sonrakiYok: null, sonrakiAdim: null };
};
// Yalnız hız içindir: tek geçişte iki kural aynı yeri verir; uğramadığı adım geçiş sayılmaz.
const cokGecer = (rota: readonly SepetAdimi[], istasyonId: number): boolean => rota.filter((a) => a.istasyonId === istasyonId && a.ugramaz !== true).length > 1;
async function ciktiAdimlari(db: Db, uretimEmriId: number, malzemeNo: number, rota: readonly SepetAdimi[], malzemeId: number): Promise<ReadonlySet<number>> {
  const opNolar = new Set<number>();
  if (adimCiktisi === null) return opNolar;
  for (const a of rota) if (await adimCiktisi(db, { malzemeNo, opNo: a.opNo, uretimEmriId }) === malzemeId) opNolar.add(a.opNo);
  return opNolar;
}
async function sepetiOkuHam(db: Db, ist: { id: number; kod: string; ad: string }, bellek: SepetBellegi): Promise<{ cevap: IstasyonSepetiCevabi; sonuclar: SonrakiIstasyon[]; islenmemisler: boolean[]; konumId: number | null }> {
  const konumId = await sorgular.istasyonKonumu(db, ist.id);
  const istasyon = { id: ist.id, kod: ist.kod, ad: ist.ad };
  const emirler = await istasyonEmirleri(db, ist.id, bellek);
  if (konumId === null) return { cevap: { istasyon, emirler, satirlar: [] }, sonuclar: [], islenmemisler: [], konumId };
  const b = (await hatalisiDusulmus(db, await ortuluPaylarla(db, konumId, await kapaliIslerleBol(db, await emirsizSatirlariBol(db, await konumdakiSerbest(db, konumId))))))
    .filter((x) => x.hatali.length === 0 || binde(x.miktar) > 0n || binde(x.yolda) > 0n);
  const etiketler = await emirleriyle(db, await konumunAcikEtiketleri(db, konumId));
  const nolar = await emirNoHaritasi(db, b.map((x) => x.uretimEmriId));
  const sepettekiEmirler = [...new Set(b.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
  await bellektenEmirAdimlari(db, sepettekiEmirler, bellek);
  // 4652 D3: emrin ürün adı satır malzemeleriyle tek okumada gelir (satır başına istek yok).
  const urunler = sepettekiEmirler.flatMap((id) => { const e = bellek.adimlar.get(id); return e ? [e.urunId] : []; });
  const kartlar = await malzemeOzetleri(db, [...new Set([...b.map((x) => x.malzemeId), ...urunler])]);
  const girisler = await sorgular.konumaSonGirisler(db, konumId);
  const giris = (x: BakiyeHam) => girisler.find((g) => g.malzemeId === x.malzemeId && g.partiId === x.partiId && g.statuId === x.statuId && g.kaliteDurumu === x.kaliteDurumu);
  const kisiler = await kisiAdlari(db, [...new Set(girisler.map((g) => g.kisiId))]);
  const adimlar = new Map<number, SepetAdimi[]>();
  const birlesmeler = new Map<number, SepetAdimi>();
  const adlar = new Map<number, { kod: string | null; ad: string }>();
  for (const emirId of sepettekiEmirler) {
    const e = bellek.adimlar.get(emirId) ?? null;
    if (e === null) continue;
    const malzemeNo = e.urunId;
    for (const i of e.birlesme === null ? e.adimlar : [...e.adimlar, e.birlesme]) if (i.istasyon) adlar.set(i.istasyon.id, i.istasyon);
    if (e.birlesme !== null) birlesmeler.set(emirId, { sira: e.birlesme.sira, opNo: e.birlesme.opNo, ad: e.birlesme.ad, istasyonId: e.birlesme.istasyon?.id ?? null, statuId: null });
    const rota: SepetAdimi[] = [];
    for (const i of e.adimlar) {
      rota.push({ sira: i.sira, opNo: i.opNo, ad: i.ad, istasyonId: i.istasyon?.id ?? null, statuId: adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: i.opNo, uretimEmriId: emirId }), ugramaz: i.ugramaz, onculler: i.onculler });
    }
    adimlar.set(emirId, rota);
  }
  const ciktiYerleri = new Map<BakiyeHam, SonrakiIstasyon>();
  for (const x of b) {
    const rota = x.uretimEmriId === null ? undefined : adimlar.get(x.uretimEmriId);
    if (rota === undefined || x.statuId !== null || !cokGecer(rota, ist.id)) continue;
    const s = ciktininSonrakiYeri(rota, ist.id, await ciktiAdimlari(db, x.uretimEmriId!, bellek.adimlar.get(x.uretimEmriId!)!.urunId, rota, x.malzemeId));
    if (s !== null) ciktiYerleri.set(x, s);
  }
  const sonuclar: SonrakiIstasyon[] = [];
  const cevap: IstasyonSepetiCevabi = {
    istasyon, emirler,
    satirlar: b.map((x) => {
      const m = kartlar.get(x.malzemeId);
      const g = giris(x);
      const rota = x.uretimEmriId === null ? undefined : adimlar.get(x.uretimEmriId);
      const s: SonrakiIstasyon = rota === undefined ? { yok: 'rota-disi' }
        : kolunSonrakiYeri(ciktiYerleri.get(x) ?? sonrakiIstasyon(rota, ist.id, x.statuId), rota, birlesmeler.get(x.uretimEmriId!) ?? null, ist.id);
      sonuclar.push(s);
      // Ara adımdaki parça ham malzeme kartında durur; operatör onu emrin ürünüyle tanır. Satır zaten ürün kartındaysa ad tekrar edilmez.
      const urunId = x.uretimEmriId === null ? null : bellek.adimlar.get(x.uretimEmriId)?.urunId ?? null;
      const urunAd = urunId === null || urunId === x.malzemeId ? null : kartlar.get(urunId)?.ad ?? null;
      const uretenOpNo = 'cikisOpNo' in s ? s.cikisOpNo : x.statuId === null ? undefined : rota?.find((a) => a.statuId === x.statuId)?.opNo;
      const etiket = x.uretimEmriId === null || x.kaliteDurumu !== 'serbest' ? [] : etiketler.filter((e) => e.malzemeId === x.malzemeId && e.partiId === x.partiId && e.statuId === x.statuId && e.uretimEmriId === x.uretimEmriId);
      return {
        malzemeId: x.malzemeId, kod: m?.kod ?? null, ad: m?.ad ?? null, partiId: x.partiId, partiEtiketi: partiEtiketi(x.partiId === null ? null : x, emirNoDe(nolar, x.uretimEmriId)), statuId: x.statuId,
        ...(x.kaliteDurumu === 'serbest' ? {} : { kaliteDurumu: x.kaliteDurumu }), miktar: x.miktar, yolda: x.yolda, uretimEmriId: x.uretimEmriId, emirNo: emirNoDe(nolar, x.uretimEmriId), ...(urunAd === null ? {} : { urunAd }), getiren: g === undefined ? null : kisiler.get(g.kisiId) ?? null, gelis: g?.zaman ?? null,
        // 5000: kapanmış işin parçası burada işlenmez, nasıl gelmiş olursa olsun gönderilir.
        koken: x.kapaliIs ? 'uretim' : g?.koken ?? null,
        ...sonrakiAlanlari(s, adlar),
        ...(uretenOpNo === undefined ? {} : { uretenOpNo }),
        ...(x.rezervPayi ? { rezervPayi: true } : {}),
        ...(x.kapaliIs ? { kapaliIs: x.kapaliIs } : {}),
        ...(x.baskaYerde ? { baskaYerde: x.baskaYerde } : {}),
        ...(etiket.length > 0 ? { etiketlenen: bindenMetin(etiket.reduce((t, e) => t + binde(e.acik), 0n)), sonEtiketId: etiket.at(-1)!.etiketId } : {}),
      };
    }),
  };
  const islenmemisler = cevap.satirlar.map((x) => {
    const rota = x.uretimEmriId === null ? undefined : adimlar.get(x.uretimEmriId);
    return rota !== undefined && islenmemisGirdi({ koken: x.koken ?? null, malzemeId: x.malzemeId, statuId: x.statuId }, bellek.adimlar.get(x.uretimEmriId!)!.urunId, rota, ist.id);
  });
  // 4842: işlenmemiş satırın yazılan sonraki yeri işleneceği adımdandır; istasyonların birbirinden çektiği (sonuclar) değişmez.
  for (const [i, x] of cevap.satirlar.entries()) {
    const rota = x.uretimEmriId === null ? undefined : adimlar.get(x.uretimEmriId);
    if (!islenmemisler[i]! || rota === undefined || !cokGecer(rota, ist.id) || ciktiYerleri.has(b[i]!)) continue;
    const girdiler = await emrinAdimGirdileri(db, x.uretimEmriId!);
    const s = hammaddeninSonrakiYeri(rota, ist.id, new Set(girdiler.filter((g) => g.malzemeler.includes(x.malzemeId)).map((g) => g.opNo)));
    Object.assign(x, sonrakiAlanlari(kolunSonrakiYeri(s, rota, birlesmeler.get(x.uretimEmriId!) ?? null, ist.id), adlar));
  }
  await fasonBilgisiEkle(db, ist.id, cevap.satirlar, bellek);
  await depodaBilgisiEkle(db, ist.id, cevap.satirlar);
  return { cevap, sonuclar, islenmemisler, konumId };
}
// 5031: fasona gidecek satır, sevkiyat alanına taşımanın yazılacağı adımı ve parçanın nerede bekleyeceğini de söyler.
async function fasonBilgisiEkle(db: Db, istasyonId: number, satirlar: IstasyonSepetiSatiri[], bellek: SepetBellegi): Promise<void> {
  const gidecek = satirlar.filter((x) => x.sonrakiYok === 'fason' && x.sonrakiAdim);
  if (gidecek.length === 0) return;
  const cikisAlani = await cikisAlaniCiziliMi(db, istasyonId);
  const alanlar = await sevkiyatAlanlari(db);
  for (const x of gidecek) {
    const adim = bellek.adimlar.get(x.uretimEmriId!)?.adimlar.find((a) => a.opNo === x.sonrakiAdim!.opNo);
    if (adim) x.sonrakiAdim = { ...x.sonrakiAdim!, fason: { isEmriId: adim.id, cikisAlani, alanlar } };
  }
}
// 5440: deponun kendi istasyonunda biten parça zaten depodadır.
async function depodaBilgisiEkle(db: Db, istasyonId: number, satirlar: IstasyonSepetiSatiri[]): Promise<void> {
  const biten = satirlar.filter((x) => x.sonrakiYok === 'son-adim' && x.koken === 'uretim');
  if (biten.length === 0 || (await istasyonGetir(db, istasyonId))?.tip !== 'depo') return;
  const sevkiyatAlani = (await sorgular.sevkiyatKonumlari(db)).some((s) => s.alanId !== null);
  for (const x of biten) x.depoda = { sevkiyatAlani };
}
async function istasyonEmirleri(db: Db, istasyonId: number, bellek?: SepetBellegi): Promise<{ id: number; emirNo: string }[]> {
  if (bellek && bellek.dilim === null) bellek.dilim = emirDilimi(db, 'acik');
  return (await (bellek?.dilim ?? emirDilimi(db, 'acik')))
    .filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal' && e.durum !== 'taslak' && e.isEmirleri.some((i) => i.istasyonId === istasyonId && i.durum !== 'tamam'))
    .map((e) => ({ id: e.id, emirNo: e.emirNo }));
}
// Teslim edilmeyen parça (kart #1289): kullanacak istasyon, emirlerinin rotasındaki öteki istasyonların sepetinde sonraki adımı
// kendisi olan satırları görür. Kaynak istasyon çekenin kapsamında olmak zorunda değildir; parça zaten ona gidecektir.
export async function gelecekSepet(db: Db, k: Kullanici, istasyonId: number, bellek: SepetBellegi = sepetBellegi()): Promise<GelecekSepetCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  const kaynaklar = new Set<number>();
  const emirler = await istasyonEmirleri(db, ist.id, bellek);
  const konumId = await sorgular.istasyonKonumu(db, ist.id);
  const beklenenler = [...emirler.map((e) => e.id), ...(konumId === null ? [] : await eksisiDuranKapaliIsler(db, konumId))];
  await bellektenEmirAdimlari(db, beklenenler, bellek);
  for (const id of beklenenler) {
    for (const i of bellek.adimlar.get(id)?.adimlar ?? []) if (i.istasyon && i.istasyon.id !== ist.id) kaynaklar.add(i.istasyon.id);
  }
  const satirlar: GelecekSepetCevabi['satirlar'] = [];
  const istasyonlar = kaynaklar.size === 0 ? new Map<number, { id: number; kod: string; ad: string }>() : new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  const girdiler = new Map<number, ReadonlySet<number>>();
  // Bu istasyondaki adımların kendi hammaddesi: önceki istasyonda bekliyorsa oradan alınır, işlenmemiş sayılmaz.
  const buradaGirdi = async (emirId: number, malzemeId: number): Promise<boolean> => {
    if (!girdiler.has(emirId)) girdiler.set(emirId, await istasyondakiAdimlarinGirdileri(db, emirId, ist.id, bellek));
    return girdiler.get(emirId)!.has(malzemeId);
  };
  for (const kaynakId of kaynaklar) {
    const kaynak = istasyonlar.get(kaynakId);
    if (!kaynak) continue;
    const { cevap: sepet, sonuclar, islenmemisler } = await sepetiOkuHam(db, kaynak, bellek);
    for (const [i, x] of sepet.satirlar.entries()) {
      const s = sonuclar[i]!;
      if ('yok' in s || s.istasyonId !== ist.id || binde(x.miktar) <= 0n || !planaSayilirMi(x.kaliteDurumu ?? 'serbest')) continue;
      if (!islenmemisler[i]! || await buradaGirdi(x.uretimEmriId!, x.malzemeId)) satirlar.push({ ...x, kaynak: sepet.istasyon });
    }
  }
  return { satirlar };
}
async function istasyondakiAdimlarinGirdileri(db: Db, emirId: number, istasyonId: number, bellek: SepetBellegi): Promise<ReadonlySet<number>> {
  const buradakiler = new Set((bellek.adimlar.get(emirId)?.adimlar ?? []).filter((i) => i.istasyon?.id === istasyonId).map((i) => i.opNo));
  return new Set((await emrinAdimGirdileri(db, emirId)).filter((a) => buradakiler.has(a.opNo)).flatMap((a) => a.malzemeler));
}
async function emrinAdimGirdileri(db: Db, emirId: number): Promise<{ opNo: number; malzemeler: number[] }[]> {
  const [ilk] = (await emirlerinIsEmriIdleri(db, [emirId])).get(emirId) ?? [];
  const adimlar = ilk === undefined ? [] : (await adimUretimBilgileri(db, [ilk])).get(ilk)?.emirAdimlari ?? [];
  // Üst emirde yapılmış dalın (miras) girdisi bu emre teslim edilmez.
  return adimlar.filter((a) => a.miras === undefined).map((a) => ({ opNo: a.opNo, malzemeler: a.girdiler.map((g) => g.malzemeNo) }));
}
export async function bekleyenSepet(db: Db, k: Kullanici, istasyonId: number): Promise<GelecekSepetCevabi> {
  return { satirlar: await satirlariOlc(db, (await gelecekSepet(db, k, istasyonId)).satirlar) };
}
// İki sepet (745): emre süzülmüş gelecek sepet ve yoldaki teslimler gelendir, istasyonun kendi sepeti çıkandır. Düğmeler var olan
// uçlardır (sepetten çek, teslim al, teslim gönder); bu okuma yeni işlem açmaz.
export async function istasyonSepetleri(db: Db, k: Kullanici, istasyonId: number, uretimEmriId: number): Promise<IstasyonSepetleriCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  const bellek = sepetBellegi();
  const bekleyen = (await gelecekSepet(db, k, istasyonId, bellek)).satirlar.filter((x) => x.uretimEmriId === uretimEmriId);
  const yolda = (await sorgular.yoldakiGelenler(db, [istasyonId], false)).filter((t) => t.uretimEmriId === uretimEmriId);
  const sepet = await sepetiOku(db, ist, bellek);
  const konumId = await sorgular.istasyonKonumu(db, ist.id);
  const teslimler = konumId === null ? [] : await sorgular.konumdanEmirTeslimleri(db, konumId, uretimEmriId);
  const kartlar = await malzemeOzetleri(db, teslimler.map((x) => x.malzemeId));
  const edilen = teslimler.map((x) => ({ malzemeId: x.malzemeId, kod: kartlar.get(x.malzemeId)?.kod ?? null, statuId: x.statuId, miktar: x.miktar }));
  const kendi = sepet.satirlar.filter((x) => x.uretimEmriId === uretimEmriId);
  const cikan = kendi.length > 0 || konumId === null ? kendi : await katildigiEmrinSatirlari(db, sepet.satirlar, uretimEmriId, konumId);
  // Statülü satır yoksa birim sorulmaz: boş sepet dakikada bir okunur.
  const parcaBirimleri = [...bekleyen, ...yolda, ...cikan, ...edilen].some((x) => x.statuId !== null) ? (await emirlerinParcaBirimleri(db, [uretimEmriId])).get(uretimEmriId) ?? [] : [];
  const okunan = new Map([[uretimEmriId, parcaBirimleri]]);
  return {
    istasyon: sepet.istasyon, cikan: await satirlariOlc(db, cikan, okunan), edilen, parcaBirimleri,
    gelen: { bekleyen: await satirlariOlc(db, bekleyen, okunan), yolda: await satirlariOlc(db, await teslimleriAdlandir(db, yolda), okunan) },
  };
}
// 4738: emre katılmış kolun parçası katıldığı emrindir; kolun ekranı onu oradan, kolun buraya bıraktığı miktar kadar gösterir. Teslim emrin adınadır.
async function katildigiEmrinSatirlari(db: Db, satirlar: readonly IstasyonSepetiSatiri[], kolId: number, konumId: number): Promise<IstasyonSepetiSatiri[]> {
  const hedefId = (await bolunmeAilesi(db, kolId)).find((a) => a.emirId === kolId)?.birimId ?? kolId;
  if (hedefId === kolId) return [];
  const kollar = await emrinBirlesmisKollari(db, kolId);
  const sonuc: IstasyonSepetiSatiri[] = [];
  for (const x of satirlar) {
    if (x.uretimEmriId !== hedefId) continue;
    const net = (await sorgular.emrinKonumdakiNeti(db, [kolId, ...kollar], [], konumId, x.malzemeId, x.statuId))
      .filter((n) => n.partiId === x.partiId && n.kaliteDurumu === (x.kaliteDurumu ?? 'serbest')).reduce((t, n) => t + binde(n.miktar), 0n);
    const miktar = net < binde(x.miktar) ? net : binde(x.miktar);
    if (miktar > 0n) sonuc.push({ ...x, miktar: bindenMetin(miktar) });
  }
  return sonuc;
}
// 5349: istasyonda durup kaliteye teslim edilmemiş hatalılar; iş açık olmasa da sorulur. Kapsam istasyon sepetleriyle aynıdır.
export async function istasyonunTeslimsizHatalilari(db: Db, k: Kullanici, istasyonId: number, hepsi = false): Promise<TeslimBekleyenHatalilarCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  return { hataliParcalar: await teslimBekleyenHatalilar(db, ist.id, hepsi) };
}
async function kararBekleyenEtiketleri(db: Db, konumId: number, paylar: readonly sorgular.AcikEtiketPayi[]): Promise<Set<number>> {
  const adaylar = paylar.filter((p) => binde(p.bekleyen ?? '0') > 0n);
  if (adaylar.length === 0) return new Set();
  const anahtar = (x: { malzemeId: number; partiId: number | null; statuId: number | null }) => [x.malzemeId, x.partiId, x.statuId].join(':');
  const bakiyeler = (await sorgular.konumunIsBakiyeleri(db, konumId)).filter((b) => b.kaliteDurumu === 'karar_bekliyor');
  return new Set([...new Set(adaylar.map(anahtar))].flatMap((satir) => kararBekleyenEtiketler(
    adaylar.filter((p) => anahtar(p) === satir).map((p) => ({ etiketId: p.etiketId, bekleyen: binde(p.bekleyen ?? '0') })),
    bakiyeler.filter((b) => anahtar(b) === satir).reduce((t, b) => t + binde(b.miktar), 0n))));
}
// 4569: terminalin Etiketler penceresi; kapsam istasyon sepetleriyle aynıdır. Üretim etiketi ile teslim etiketi tek listede, yeni önce.
export async function istasyonEtiketleri(db: Db, k: Kullanici, istasyonId: number, uretimEmriId: number): Promise<IstasyonEtiketleriCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  const konumId = await sorgular.istasyonKonumu(db, ist.id);
  const hataliParcalar = await istasyondakiHatalilar(db, ist.id, uretimEmriId);
  if (konumId === null) return { etiketler: [], hataliParcalar };
  // Katılmış kolun etiketi kökün sepetinde sayılır, listede de kökündedir.
  const emirler = [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];
  const ue = await sorgular.konumEmirUretimEtiketleri(db, konumId, emirler, ISTASYON_ETIKETI_EN_COK);
  // Pay sepetin hesabıyla, istasyonun bütün etiketlerinden okunur: emirsiz çıkış önce en eski etiketten düşer.
  const paylar = ue.some((e) => binde(e.acik) > 0n) ? new Map((await konumunAcikEtiketleri(db, konumId)).map((p) => [p.etiketId, p])) : new Map<number, sorgular.AcikEtiketPayi>();
  const kararBekleyen = await kararBekleyenEtiketleri(db, konumId, [...paylar.values()]);
  const hali = (e: sorgular.KonumEmirEtiketi) => uretimEtiketiHali({ miktar: binde(e.miktar), ham: binde(e.acik), acik: binde(paylar.get(e.id)?.acik ?? e.acik), yolda: e.yolda, kararBekleyen: kararBekleyen.has(e.id) });
  const ts = await teslimleriAdlandir(db, await sorgular.konumdanEmirTeslimListesi(db, konumId, uretimEmriId, ISTASYON_ETIKETI_EN_COK));
  const kisiler = await kisiAdlari(db, [...new Set(ue.map((e) => e.kisiId))]);
  const birimler = [...ue, ...ts].some((x) => x.statuId !== null) ? (await emirlerinParcaBirimleri(db, [uretimEmriId])).get(uretimEmriId) ?? [] : [];
  const birAdet = (x: { malzemeId: number; statuId: number | null }) => { const b = parcaBirimi(x, birimler); return b === undefined || b === 1 ? {} : { birAdet: b }; };
  const etiketler: IstasyonEtiketleriCevabi['etiketler'] = [
    ...ue.map((e) => ({
      ...birAdet(e),
      tur: 'uretim-etiketi' as const, id: e.id, no: e.no, miktar: e.miktar, zaman: e.zaman, kisiAd: kisiler.get(e.kisiId) ?? null,
      hedef: `${e.fason ? 'FASON ' : ''}OP ${String(e.hedefOpNo)}${e.hedefAd === null ? '' : ` · ${e.hedefAd}`}`,
      ...hali(e),
    })),
    ...ts.map((t) => ({
      ...birAdet(t),
      tur: 'teslim' as const, id: t.id, no: t.no, miktar: t.durum === 'teslim' && t.alinan !== null ? t.alinan : t.miktar, zaman: t.gonderim, kisiAd: t.gonderenAd,
      hedef: t.hedef.kod === '' ? t.hedef.ad : t.hedef.kod, durum: t.durum === 'yolda' ? 'yolda' as const : 'teslim' as const,
    })),
  ];
  etiketler.sort((x, y) => (x.zaman === y.zaman ? y.id - x.id : x.zaman < y.zaman ? 1 : -1));
  // 4620 D8: istasyondaki lot kartları (emrin ve ona katılmış kolların; -H kapalı, listede yok). Kol emri lot akışı kaydı taşımaz,
  // ama rework lotu (-W) kolun emrindedir: lot varsa liste döner; lotsuz emrin cevabı bugünkü gibi kalır.
  const lotlar = (await sorgular.istasyonLotKartlari(db, konumId, emirler, ISTASYON_ETIKETI_EN_COK))
    .filter((l) => !hurdaLotuMu(l.lotNo));
  if (lotlar.length === 0 && !(await sorgular.emirLotAkisinda(db, uretimEmriId))) return { etiketler: etiketler.slice(0, ISTASYON_ETIKETI_EN_COK), hataliParcalar };
  const acanlar = await kisiAdlari(db, [...new Set(lotlar.map((l) => l.kisiId))]);
  return {
    etiketler: etiketler.slice(0, ISTASYON_ETIKETI_EN_COK), hataliParcalar,
    lotKartlari: lotlar.map((l) => ({ id: l.id, lotNo: l.lotNo, miktar: l.miktar, zaman: l.zaman, kisiAd: acanlar.get(l.kisiId) ?? null })),
  };
}
// Teslim al ile çekme: çeken hem gönderen hem alan olur; teslim açılır ve aynı anda kapanır (kayıt ve hareket teslim etle aynıdır).
export async function sepettenCek(db: Db, k: Kullanici, g: SepettenCekGovdesi): Promise<TeslimCevabi> {
  const kaynakKimligi = `cek:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (onceki) return teslimOku(db, onceki.id);
  const istasyonId = Number(g.istasyonId);
  const kaynakIstasyonId = Number(g.kaynakIstasyonId);
  const partiId = g.partiId === null ? null : Number(g.partiId);
  const statuId = g.statuId === null ? null : Number(g.statuId);
  const kaliteDurumu = g.kaliteDurumu ?? 'serbest';
  const kaynak = await istasyonKonumuBul(db, kaynakIstasyonId, 'kaynakIstasyonId');
  const hedef = await istasyonKonumuBul(db, istasyonId, 'istasyonId');
  // Hatalının payı listede görünmez; "sepette yok" demeden önce neden söylenir.
  await hataliyiKoru(db, { malzemeId: Number(g.malzemeId), konumId: kaynak, partiId, statuId, kaliteDurumu }, binde(g.miktar), 'çekilemez', hedef);
  const x = (await gelecekSepet(db, k, istasyonId)).satirlar.find((s) => s.kaynak.id === kaynakIstasyonId && s.malzemeId === Number(g.malzemeId)
    && s.partiId === partiId && s.statuId === statuId && (s.kaliteDurumu ?? 'serbest') === kaliteDurumu && (g.uretimEmriId === undefined || s.uretimEmriId === (g.uretimEmriId === null ? null : Number(g.uretimEmriId))));
  if (!x) throw dogrulama('Bu parça önceki istasyonun sepetinde yok ya da sonraki adımı bu istasyon değil.', 'malzemeId');
  if (binde(g.miktar) > binde(x.miktar)) throw dogrulama(`Sepette ${bindenMetin(binde(x.miktar))} var; fazlası çekilemez.`, 'miktar');
  const miktar = bindenMetin(binde(g.miktar));
  const id = await korumali(async () => {
    await lotTasimasiniKilitle(db, { malzemeId: x.malzemeId, partiId, statuId, kalite: kaliteDurumu, konumId: kaynak, uretimEmriId: x.uretimEmriId, miktar: binde(miktar) });
    await serbestDenetle(db, x.malzemeId, kaynak, partiId, statuId, miktar, 'çekilemez', { hedefKonumId: hedef }, kaliteDurumu, x.uretimEmriId);
    if (x.uretimEmriId !== null) await sartliPayiniDenetle(db, { malzemeId: x.malzemeId, konumId: kaynak, partiId, statuId, kalite: kaliteDurumu, miktar: binde(miktar), uretimEmriId: x.uretimEmriId });
    if (x.uretimEmriId !== null) await rezerveyiAsmasin(db, x.malzemeId, statuId, x.uretimEmriId, binde(miktar), { yerDegistirir: { konumId: kaynak, partiId, kalite: kaliteDurumu, hedefKonumId: hedef, kisiId: k.id } });
    if (x.kapaliIs && x.uretimEmriId !== null && (await kapaliEmrinPayi(db, x.malzemeId, statuId ?? 0, x.uretimEmriId, { konumId: kaynak, partiId, kalite: kaliteDurumu }) ?? 0n) < binde(miktar)) throw dogrulama('Bu işin eksiği az önce kapandı; sayfayı yenileyin.', 'miktar');
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId: x.malzemeId, miktar, partiId, statuId, kaliteDurumu, kaynakKonumId: kaynak, hedefKonumId: hedef,
      uretimEmriId: x.uretimEmriId, istekId: null, aciklama: `Önceki istasyonun sepetinden çekildi · ${x.kaynak.ad}`.slice(0, 200), gonderenKisiId: k.id,
    });
  });
  if (id === null) return teslimOku(db, (await sorgular.teslimKaynaktan(db, kaynakKimligi))!.id);
  const t = (await sorgular.teslimBul(db, id, true))!;
  await teslimiKapat(db, k.id, t, miktar, t.surum, 'miktar');
  return teslimOku(db, id);
}

// ---- Malzeme iste: istasyondan istek (soru 96 a) ve okutarak alma (soru 96 b) ----------------------------------------------------
// İstasyonlardaki serbest miktar (yoldaki düşülür, kalitesi serbest), istasyon ve statü başına. Kapsam süzmez: soru 93 a ve 96 bunu
// malzeme isteyebilen herkese açtı; çağıran yalnız miktarı gösterir, gönderim yine kendi kuralından geçer.
async function malzemeninIstasyonlari(db: Db, malzemeId: number, partiId?: number): Promise<MalzemeYerleriCevabi['istasyonlar']> {
  const konumlar = [...new Set((await sorgular.malzemeBakiyeleri(db, malzemeId))
    .filter((b) => b.konumTur === 'istasyon' && binde(b.miktar) > 0n && (partiId === undefined || b.partiId === partiId)).map((b) => b.konumId))];
  const ist = new Map((await aktifIstasyonlar(db)).map((i) => [i.id, i]));
  const sonuc: MalzemeYerleriCevabi['istasyonlar'] = [];
  for (const u of await sorgular.teslimUclari(db, konumlar)) {
    const i = u.aktif && u.istasyonId !== null ? ist.get(u.istasyonId) : undefined;
    if (!i) continue;
    const toplam = new Map<number | null, bigint>();
    for (const x of await hatalisiDusulmus(db, (await konumdakiSerbest(db, u.konumId)).filter((y) => y.malzemeId === malzemeId))) {
      if (x.kaliteDurumu === 'serbest' && (partiId === undefined || x.partiId === partiId)) toplam.set(x.statuId, (toplam.get(x.statuId) ?? 0n) + binde(x.miktar));
    }
    for (const [statuId, m] of toplam) if (m > 0n) sonuc.push({ istasyonId: i.id, kod: i.kod, ad: i.ad, statuId, miktar: bindenMetin(m) });
  }
  return sonuc;
}
export async function malzemeYerleri(db: Db, malzemeId: number): Promise<MalzemeYerleriCevabi> {
  await istenebilirKart(db, malzemeId);
  return { depo: await depodakiMiktar(db, malzemeId), istasyonlar: await malzemeninIstasyonlari(db, malzemeId) };
}
// İstasyondan istenen istek o istasyonun kapsamındaki kişiye düşer; kabul eden teslimi istekle gönderir, isteyen istasyon teslimi alınca
// istek kapanır (iki imza korunur). İsteği açan kendi isteğini kabul edemez.
async function istasyonIstegiAl(db: Db, k: Kullanici, id: number): Promise<IstekHam & { kaynakIstasyonId: number }> {
  const i = await sorgular.istekBul(db, id, true);
  if (!i) throw bulunamadi('Malzeme isteği bulunamadı.');
  if (i.kaynakIstasyonId === null) throw cakisma('Bu istek depodan istendi; depo karşılar.');
  await istasyonKapsaminiDenetle(db, k.id, i.kaynakIstasyonId);
  if (i.kisiId === k.id) throw yetkiYok('Kendi isteğinizi kabul edemez ya da reddedemezsiniz.');
  return { ...i, kaynakIstasyonId: i.kaynakIstasyonId };
}
export const istekKabulEt = (db: Db, k: Kullanici, id: number, g: IstekKabulGovdesi): Promise<MalzemeIstegiCevabi> =>
  baskaIsiSorarak(db, g.baskaIsOnayi, 'gonder', (soru) => istegiKabulEt(db, k, id, g, soru));
async function istegiKabulEt(db: Db, k: Kullanici, id: number, g: IstekKabulGovdesi, soru: BaskaIsSorusu): Promise<MalzemeIstegiCevabi> {
  const kaynakKimligi = `kabul:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  if (await sorgular.teslimKaynaktan(db, kaynakKimligi)) return malzemeIstegiOku(db, id);
  const i = await istasyonIstegiAl(db, k, id);
  if (i.istasyonId === null) throw cakisma('İsteğin teslim yeri yok.');
  await istenebilirKart(db, i.malzemeId);
  const kaynak = await istasyonKonumuBul(db, i.kaynakIstasyonId, 'kaynakIstasyonId');
  const hedef = await istasyonKonumuBul(db, i.istasyonId, 'istasyonId');
  const statuId = g.statuId === undefined || g.statuId === null ? null : Number(g.statuId);
  let partiId: number | null;
  if (g.partiId !== undefined) partiId = g.partiId === null ? null : Number(g.partiId);
  else {
    const p = partiSec(await sorgular.konumdakiPartiler(db, i.malzemeId, kaynak, statuId), undefined);
    if (p.tur === 'secim-gerekli') throw dogrulama('Bu istasyonda birden çok parti var; partiyi seçin.', 'partiId', { partiler: p.partiler });
    partiId = p.partiId;
  }
  // K2: başka emrin partisi bu isteğe gönderilmez.
  const partiEmri = partiId === null ? null : await katildigiEmir(db, (await sorgular.partiBul(db, partiId))?.uretimEmriId ?? null);
  if (partiEmri !== null && partiEmri !== i.uretimEmriId) throw dogrulama('Bu parti başka bir emrin; isteğe gönderilmez.', 'partiId');
  const miktar = bindenMetin(binde(g.miktar));
  await surumluGuncelle({
    guncelle: () => sorgular.istekGecir(db, id, g.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.hazirla, durum: 'hazirlaniyor', karsilanan: null, kapatanKisiId: null }),
    varMi: () => sorgular.istekVarMi(db, id), bulunamadiIletisi: 'Malzeme isteği bulunamadı.',
  });
  let acilan: AcilanKart | null = null;
  const teslimId = await korumali(async () => {
    const veris = { uretimEmriId: i.uretimEmriId, malzemeId: i.malzemeId, partiId, statuId, kalite: 'serbest' as const, konumId: kaynak, miktar: binde(miktar) };
    const hazir = await verisHazirla(db, k.id, veris);
    await serbestDenetle(db, i.malzemeId, kaynak, partiId, statuId, miktar, 'gönderilemez', { hedefKonumId: hedef }, 'serbest', i.uretimEmriId);
    if (i.uretimEmriId !== null) await rezerveyiAsmasin(db, i.malzemeId, statuId, i.uretimEmriId, binde(miktar), { yerDegistirir: { ...veris, hedefKonumId: hedef, kisiId: k.id } });
    const baskasinin = await baskaIstenEksilen(db, soru, { ...veris, kaliteDurumu: veris.kalite, hedefKonumId: hedef });
    if (hazir === null) acilan = await almadaKartiSagla(db, k.id, { uretimEmriId: i.uretimEmriId, partiId, statuId, malzemeId: i.malzemeId }, 'partiId');
    else ({ partiId, kart: acilan } = await verisPartisi(db, k.id, hazir, veris));
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId: i.malzemeId, miktar, partiId, statuId, kaliteDurumu: 'serbest', kaynakKonumId: kaynak, hedefKonumId: hedef,
      uretimEmriId: i.uretimEmriId, istekId: i.id, aciklama: notuBasa(baskasinin, [`İstek ${i.no}`, istenenFazlaNotu(i.miktar, miktar)].filter((x) => x !== null).join(' · ')), gonderenKisiId: k.id,
    });
  });
  await istekHazirBildir(db, k.id, i);
  if (teslimId !== null) await teslimYoldaBildir(db, k.id, teslimId);
  const cevap = await malzemeIstegiOku(db, id);
  const acilanKart: AcilanKart | null = acilan;
  return acilanKart === null ? cevap : { ...cevap, acilanKartlar: [acilanKart] };
}
export async function istekReddet(db: Db, k: Kullanici, id: number, g: IstekReddetGovdesi): Promise<MalzemeIstegiCevabi> {
  const i = await istasyonIstegiAl(db, k, id);
  await surumluGuncelle({
    guncelle: () => sorgular.istekReddet(db, id, g.surum, { neden: g.neden, kisiId: k.id }),
    varMi: () => sorgular.istekVarMi(db, id), bulunamadiIletisi: 'Malzeme isteği bulunamadı.',
  });
  await istekKarsilanmadiBildir(db, k.id, i, g.neden);
  return malzemeIstegiOku(db, id);
}
// Okutulan malzeme ya da lot (okutCoz ile aynı çözüm sırası); konum ve bilinmeyen kod malzeme değildir.
async function okutulanMalzeme(db: Db, ham: string): Promise<{ malzemeId: number; partiId: number | null } | null> {
  const t = kodTuru(ham);
  if (t.tur === 'lot') { const p = await sorgular.lotNoylaParti(db, t.deger); return p ? { malzemeId: p.malzemeId, partiId: p.id } : null; }
  if (t.tur === 'malzeme') return { malzemeId: Number(t.deger), partiId: null };
  if (t.tur === 'refakat-partisi') { const r = await sorgular.etkinRefakatPartisiBul(db, Number(t.deger)); bolunmusEtiketiReddet(r); return r ? { malzemeId: r.malzemeId, partiId: r.partiId } : null; }
  if (t.tur === 'konum') return null;
  const no = geriDusmeKodlari(ham).kartNo ?? await katalogEtiketiKartNo(db, ham);
  return no === null ? null : { malzemeId: no, partiId: null };
}
// Okutulan yer etiketi yalnız aktif istasyon konumu olabilir: okutarak alma istasyondan istasyona yapılır.
async function okutulanIstasyonYeri(db: Db, ham: string): Promise<{ konumId: number; istasyonId: number; kod: string; ad: string } | null> {
  const t = kodTuru(ham);
  const kod = t.tur === 'konum' ? t.deger : geriDusmeKodlari(ham).konumKodu;
  const satir = await sorgular.konumKoduyla(db, kod);
  const u = satir === null ? undefined : (await sorgular.teslimUclari(db, [satir.id]))[0];
  if (!u || !u.aktif || u.tur !== 'istasyon' || u.istasyonId === null) return null;
  const ist = await istasyonGetir(db, u.istasyonId);
  return ist && ist.aktif ? { konumId: u.konumId, istasyonId: ist.id, kod: ist.kod, ad: ist.ad } : null;
}
async function okutarakAlinacak(db: Db, kod: string, yerKodu: string) {
  const m = await okutulanMalzeme(db, kod);
  const o = m === null ? null : await malzemeOzeti(db, m.malzemeId);
  if (m === null || !o) throw dogrulama('Okutulan kod malzeme ya da lot değil.', 'kod');
  const yer = await okutulanIstasyonYeri(db, yerKodu);
  if (yer === null) throw dogrulama('Aldığınız yerin istasyon etiketini okutun.', 'yerKodu');
  return { m, o, yer };
}
// Şartlı kabul edilen parça okutarak alınmaz (yalnız serbest); yerinde yalnız o varsa "0 var" yerine nedeni ve alınacağı yol söylenir.
export const SARTLI_OKUTULMAZ = 'Burada yalnız şartlı kabul edilmiş parça var; okutarak alınmaz, işin Teslim al listesinden alın.';
async function okutulanSerbest(db: Db, konumId: number, m: { malzemeId: number; partiId: number | null }): Promise<BakiyeHam[]> {
  const satirlar = (await hatalisiDusulmus(db, await ortuluPaylarla(db, konumId, await konumdakiSerbest(db, konumId)))).filter((x) => x.malzemeId === m.malzemeId && (m.partiId === null || x.partiId === m.partiId) && binde(x.miktar) > 0n);
  const serbest = satirlar.filter((x) => x.kaliteDurumu === 'serbest');
  if (serbest.length === 0 && satirlar.some((x) => x.kaliteDurumu === 'sartli')) throw dogrulama(SARTLI_OKUTULMAZ, 'kod');
  return serbest;
}
export async function okutarakAlOnizle(db: Db, kod: string, yerKodu: string): Promise<OkutarakAlCevabi> {
  const { m, o, yer } = await okutarakAlinacak(db, kod, yerKodu);
  const serbest = await okutulanSerbest(db, yer.konumId, m);
  const nolar = await emirNoHaritasi(db, serbest.map((x) => x.uretimEmriId));
  return {
    malzeme: { id: o.id, kod: o.kod, ad: o.ad, birim: o.birim }, yer,
    satirlar: serbest.map((x) => ({ partiId: x.partiId, partiEtiketi: partiEtiketi(x.partiId === null ? null : x, emirNoDe(nolar, x.uretimEmriId)), statuId: x.statuId, uretimEmriId: x.uretimEmriId, miktar: x.miktar })),
  };
}
// Bırakınca teslimde itiraz eden hedef taraftır: süre hedef istasyonun (hedef depo ise kaynağın) vardiyasıdır; ikisi de istasyon değilse tesis günü.
export async function birakmaItirazSuresi(db: Db, hedefKonumId: number, kaynakKonumId: number): Promise<string> {
  const uclar = await sorgular.teslimUclari(db, [hedefKonumId, kaynakKonumId]);
  const ist = uclar.find((u) => u.konumId === hedefKonumId)?.istasyonId ?? uclar.find((u) => u.konumId === kaynakKonumId)?.istasyonId ?? null;
  if (ist !== null) return itirazSuresi(db, ist);
  return new Date(tesisGunBasi(tesisGunu(Date.now() + 24 * 3600 * 1000))).toISOString();
}
// İtiraz süresi kaynak istasyonun o gün başlayan vardiyalarının bitişidir; takvim okunamazsa tesis gününün sonu.
async function itirazSuresi(db: Db, istasyonId: number): Promise<string> {
  const an = Date.now();
  const gun = tesisGunu(an);
  const yarin = new Date(tesisGunBasi(gun) + 36 * 3600 * 1000);
  const takvim = await basladigiGunTakvimi(db, { tur: 'istasyon', id: istasyonId }, gun).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
  return itirazSonu(an, takvim?.bitis ?? null, tesisGunBasi(tesisGunu(yarin)));
}
// Soru 96 b: alan kişi malzemeyi ve aldığı yeri okutur; teslim kaynak onayı olmadan açılıp aynı anda alınır (T7 değişti). Telafi:
// 1 yalnız serbest ve kalitesi serbest stok, başka emrin partisi değil; 2 kaynak istasyona bildirim; 3 süre içinde itiraz; 4 kayıt işaretli.
export const okutarakAl = (db: Db, k: Kullanici, g: OkutarakAlGovdesi): Promise<TeslimCevabi> => baskaIsiSorarak(db, g.baskaIsOnayi, 'al', (soru) => okutulaniAl(db, k, g, soru));
async function okutulaniAl(db: Db, k: Kullanici, g: OkutarakAlGovdesi, soru: BaskaIsSorusu): Promise<TeslimCevabi> {
  const kaynakKimligi = `okut:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (onceki) return teslimOku(db, onceki.id);
  const { m, o, yer } = await okutarakAlinacak(db, g.kod, g.yerKodu);
  await istenebilirKart(db, m.malzemeId);
  let partiId = g.partiId === null ? null : Number(g.partiId);
  if (m.partiId !== null && m.partiId !== partiId) throw dogrulama('Okutulan lot ile seçilen parti aynı değil.', 'partiId');
  const hedefIstasyon = await istasyonGetir(db, Number(g.istasyonId));
  if (!hedefIstasyon || !hedefIstasyon.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), hedefIstasyon.isMerkeziId);
  const partiEmriId = partiId === null ? null : await katildigiEmir(db, (await sorgular.partiBul(db, partiId))?.uretimEmriId ?? null);
  const uretimEmriId = g.uretimEmriId === undefined || g.uretimEmriId === null ? partiEmriId : Number(g.uretimEmriId);
  const verilen = await verilenIsLotu(db, { uretimEmriId, malzemeId: m.malzemeId, partiId, statuId: g.statuId === null ? null : Number(g.statuId), kalite: 'serbest', konumId: yer.konumId, sorulur: true });
  const engel = okutarakAlmaEngeli({ kalite: 'serbest', partiEmriId: verilen === null ? partiEmriId : null, uretimEmriId, kaynakIstasyonId: yer.istasyonId, hedefIstasyonId: hedefIstasyon.id });
  if (engel) throw dogrulama(engel, 'kod');
  await okutulanSerbest(db, yer.konumId, m);
  const statuId = g.statuId === null ? null : Number(g.statuId);
  const hedef = await istasyonKonumuBul(db, hedefIstasyon.id, 'istasyonId');
  const miktar = bindenMetin(binde(g.miktar));
  const sure = await itirazSuresi(db, yer.istasyonId);
  let acilan: AcilanKart | null = null;
  const id = await korumali(async () => {
    const veris = { uretimEmriId, malzemeId: m.malzemeId, partiId, statuId, kalite: 'serbest' as const, konumId: yer.konumId, miktar: binde(miktar), sorulur: true };
    const hazir = await verisHazirla(db, k.id, veris);
    // Aynı okutmanın ikincisi emir kilidini bekledikten sonra birincinin kaydını bulur.
    if (hazir !== null && await sorgular.teslimKaynaktan(db, kaynakKimligi)) return null;
    await serbestDenetle(db, m.malzemeId, yer.konumId, partiId, statuId, miktar, 'alınamaz', { hedefKonumId: hedef }, 'serbest', uretimEmriId);
    if (uretimEmriId !== null && uretimEmriId !== partiEmriId) await alinabilirEmir(db, uretimEmriId, veris);
    await sorulaninAyrilaniDus(db, soru, k.id, veris);
    if (uretimEmriId !== null) await rezerveyiAsmasin(db, m.malzemeId, statuId, uretimEmriId, binde(miktar), { yerDegistirir: { ...veris, hedefKonumId: hedef, kisiId: k.id } });
    const baskasinin = await baskaIstenEksilen(db, soru, { ...veris, kaliteDurumu: veris.kalite, hedefKonumId: hedef });
    if (hazir === null) acilan = await almadaKartiSagla(db, k.id, { uretimEmriId, partiId, statuId, malzemeId: m.malzemeId }, 'kod');
    else ({ partiId, kart: acilan } = await verisPartisi(db, k.id, hazir, veris));
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId: m.malzemeId, miktar, partiId, statuId, kaliteDurumu: 'serbest', kaynakKonumId: yer.konumId, hedefKonumId: hedef,
      uretimEmriId, istekId: null, aciklama: notuBasa(baskasinin, `Okutarak alındı, ${KAYNAK_ONAYI_YOK}`), gonderenKisiId: k.id, itirazSonu: sure,
    });
  });
  if (id === null) return teslimOku(db, (await sorgular.teslimKaynaktan(db, kaynakKimligi))!.id);
  const t = (await sorgular.teslimBul(db, id, true))!;
  await teslimiKapat(db, k.id, t, miktar, t.surum, 'miktar');
  const alan = (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
  await bildirimGonder(db, {
    tur: 'stok.okutarak-alindi', kayitNo: t.no, baslik: `${yer.ad}: ${o.ad ?? o.kod} okutarak alındı`.slice(0, 200),
    metin: `${miktar}${o.birim ? ` ${o.birim}` : ''} ${hedefIstasyon.ad} istasyonuna alındı${alan ? ` (${alan})` : ''}, ${t.no}. İtiraz: Okut > Teslim et.`,
    kisiler: (await istasyondakiKisiler(db, yer.istasyonId)).map((x) => x.kisiId), haric: k.id, kaynakKimlik: t.no,
  });
  const cevap = await teslimOku(db, id);
  const acilanKart: AcilanKart | null = acilan;
  return acilanKart === null ? cevap : { ...cevap, acilanKartlar: [acilanKart] };
}
// 4703: numarasız kartın lotu (LT) birden çok emre verilebilir; lot satırından yalnız kartın payı ve kendi yoldakisi kalır, payı olmayan
// satır düşer. Kartla sayılmış üretim partileri zaten kartındır.
async function kartinKendiSatirlari(db: Db, kartId: number): Promise<sorgular.KartSatiriHam[]> {
  const satirlar = await sorgular.kartSatirlari(db, kartId);
  const r = await sorgular.etkinRefakatPartisiBul(db, kartId);
  if (r === null || !numarasizLotluKart(r) || !satirlar.some((x) => x.partiId === r.partiId)) return satirlar;
  const payOku = await kartPaylari(db, r);
  return satirlar.flatMap((x) => {
    const p = x.partiId === r.partiId ? payOku(x, binde(x.miktar) - binde(x.yolda)) : null;
    if (p === null || p.pay + p.yolda === binde(x.miktar)) return [x];
    return p.pay + p.yolda <= 0n ? [] : [{ ...x, miktar: ucHane(p.pay + p.yolda), yolda: ucHane(p.yolda) }];
  });
}
const KARTLA_ALINMAZ = new Set<string>([...AYRILMIS_KONUM_TURLERI, 'yolda', 'fason']);
const yoldakisiz = (x: { kaliteDurumu: KaliteDurumu; konumTur: string; miktar: string; yolda: string }): bigint => {
  const kalan = binde(x.miktar) - binde(x.yolda);
  return x.kaliteDurumu === 'serbest' && !KARTLA_ALINMAZ.has(x.konumTur) && kalan > 0n ? kalan : 0n;
};
// Kartın satırları (Soru 128). Alınabilir: kalitesi serbest, ayrılmış, yolda ve fason konumunda değil; yoldaki ve hatalı düşülür.
export async function refakatKartSatirlari(db: Db, kartId: number): Promise<RefakatKartSatiri[]> {
  const satirlar = await kartinKendiSatirlari(db, kartId);
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.map((x) => x.malzemeId))]);
  const hatalisi = (await hatalisiDusulmus(db, satirlar.map((x) => ({ ...x, uretimEmriId: null })))).map((x) => x.hatali.reduce((t, h) => t + h.miktar, 0n));
  return satirlar.map((x, n) => {
    const m = kartlar.get(x.malzemeId);
    const kalan = yoldakisiz(x) - hatalisi[n]!;
    return {
      konumId: x.konumId, konumKod: x.konumKod, konumAd: x.konumAd, konumTur: x.konumTur, istasyonId: x.istasyonId, malzemeId: x.malzemeId, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null,
      birim: m?.birim ?? null, partiId: x.partiId, partiEtiketi: x.lotNo, statuId: x.statuId, kaliteDurumu: x.kaliteDurumu, miktar: x.miktar, yolda: x.yolda, alinabilir: bindenMetin(kalan > 0n ? kalan : 0n),
      ...(hatalisi[n]! > 0n ? { hatali: bindenMetin(hatalisi[n]!) } : {}),
    };
  });
}
// Serbest Al (Soru 133): kartı okutan, kartın satırından kendi istasyonuna alır. Okutarak almanın (96 b) telafileri aynıdır: yalnız serbest,
// kaynak istasyona bildirim, süre içinde itiraz; kaynak depo ise itiraz süresi alanın istasyonunun vardiyasıdır.
export async function kartlaAl(db: Db, k: Kullanici, id: number, g: KartlaAlGovdesi): Promise<TeslimCevabi> {
  const kaynakKimligi = `kart-al:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (onceki) return teslimOku(db, onceki.id);
  const r = await sorgular.etkinRefakatPartisiBul(db, id);
  if (!r) throw bulunamadi('Malzeme kartı bulunamadı.');
  if (r.durum !== 'acik') throw cakisma((r.bolunenler ?? []).length > 0 ? iptalKartIletisi(r) : 'Malzeme kartı iptal edilmiş.');
  const statuId = g.statuId === null ? null : Number(g.statuId);
  const partiId = Number(g.partiId);
  const satir = (await refakatKartSatirlari(db, r.id)).find((x) => x.konumId === Number(g.konumId) && x.partiId === partiId && x.statuId === statuId && x.kaliteDurumu === 'serbest');
  if (!satir) throw dogrulama('Kartın bu satırı yok ya da kalitesi serbest değil.', 'konumId');
  const miktar = bindenMetin(binde(g.miktar));
  const hedefIstasyon = await istasyonGetir(db, Number(g.istasyonId));
  if (!hedefIstasyon || !hedefIstasyon.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), hedefIstasyon.isMerkeziId);
  if (satir.istasyonId === hedefIstasyon.id) throw dogrulama('Malzeme zaten bu istasyonda.', 'istasyonId');
  const hedef = await istasyonKonumuBul(db, hedefIstasyon.id, 'istasyonId');
  // Hatalının kendi istasyonu onu da alır; başkasına yazılan sayı, "Bu satırdan en çok" değil hatalıyı söyleyen iletidir.
  if (yoldakisiz(satir) > 0n) await hataliyiKoru(db, { malzemeId: satir.malzemeId, konumId: satir.konumId, partiId, statuId, kaliteDurumu: 'serbest' }, binde(miktar), 'alınamaz', hedef);
  if (binde(miktar) > yoldakisiz(satir)) throw dogrulama(`Bu satırdan en çok ${bindenMetin(yoldakisiz(satir))} alınır.`, 'miktar');
  const sure = await itirazSuresi(db, satir.istasyonId ?? hedefIstasyon.id);
  const tid = await korumali(async () => {
    await lotTasimasiniKilitle(db, { malzemeId: satir.malzemeId, partiId, statuId, kalite: 'serbest', konumId: satir.konumId, uretimEmriId: r.uretimEmriId, miktar: binde(miktar) });
    await serbestDenetle(db, satir.malzemeId, satir.konumId, partiId, statuId, miktar, 'alınamaz', { hedefKonumId: hedef });
    await rezerveyiAsmasin(db, satir.malzemeId, statuId, r.uretimEmriId, binde(miktar), { yerDegistirir: { konumId: satir.konumId, partiId, kalite: 'serbest', hedefKonumId: hedef, kisiId: k.id } });
    if (numarasizLotluKart(r) && partiId === r.partiId) await kartPayiniDenetle(db, r, { konumId: satir.konumId, statuId, kaliteDurumu: 'serbest' }, binde(miktar));
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId: satir.malzemeId, miktar, partiId, statuId, kaliteDurumu: 'serbest', kaynakKonumId: satir.konumId, hedefKonumId: hedef,
      uretimEmriId: r.uretimEmriId, istekId: null, aciklama: `Kartla alındı (Serbest Al), ${KAYNAK_ONAYI_YOK}`, gonderenKisiId: k.id, itirazSonu: sure,
    });
  });
  if (tid === null) return teslimOku(db, (await sorgular.teslimKaynaktan(db, kaynakKimligi))!.id);
  const t = (await sorgular.teslimBul(db, tid, true))!;
  await teslimiKapat(db, k.id, t, miktar, t.surum, 'miktar');
  if (satir.istasyonId !== null) {
    const alan = (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
    await bildirimGonder(db, {
      tur: 'stok.okutarak-alindi', kayitNo: t.no, baslik: `${satir.konumAd ?? satir.konumKod}: ${satir.malzemeAd ?? satir.malzemeKod ?? 'malzeme'} kartla alındı`.slice(0, 200),
      metin: `${miktar}${satir.birim ? ` ${satir.birim}` : ''} ${hedefIstasyon.ad} istasyonuna alındı${alan ? ` (${alan})` : ''}, ${t.no}. İtiraz: Okut > Teslim et.`,
      kisiler: (await istasyondakiKisiler(db, satir.istasyonId)).map((x) => x.kisiId), haric: k.id, kaynakKimlik: t.no,
    });
  }
  return teslimOku(db, tid);
}
// Yolda süresi (Soru 133): süresi dolan teslim "Süre doldu" notuyla iptal olur; stok kaynakta kalır, ayırma kalkar (yolda düşülmez olur).
// İstek teslim alınana kadar açık kaldığından yeniden gönderilebilir. Gönderen ve hedef istasyon bildirim alır. Döner: iptal edilen sayısı.
export async function suresiDolanTeslimleriIptal(db: Db): Promise<number> {
  const dk = await sistemAyariOku(db, 'stok.yolda-suresi-dk');
  if (dk === null) return 0;
  let n = 0;
  for (const t of await sorgular.suresiDolanTeslimler(db, dk)) {
    const kapandi = await sorgular.teslimKapat(db, t.id, t.surum, { durum: 'iptal', alinan: null, redNedeni: null, hareketId: null, kisiId: t.gonderenKisiId });
    if (!kapandi) continue;
    await sorgular.teslimeNotYaz(db, t.id, SURE_DOLDU);
    await istegiYenidenDene(db, t.gonderenKisiId, t.istekId);
    await yoldaGoreviniKapat(db, t);
    n++;
    const hedefIstasyonId = (await sorgular.teslimUclari(db, [t.hedefKonumId]))[0]?.istasyonId ?? null;
    const alicilar = hedefIstasyonId === null ? [] : (await istasyondakiKisiler(db, hedefIstasyonId)).map((x) => x.kisiId);
    await bildirimGonder(db, {
      tur: 'stok.teslim-suresi-doldu', kayitNo: t.no, baslik: `${t.no}: yolda süresi doldu`,
      metin: `${t.no} alınmadan süresi doldu ve iptal oldu; malzeme kaynakta kalır. Göndermek için yeniden Teslim et.`,
      kisiler: [...new Set([t.gonderenKisiId, ...alicilar])], kaynakKimlik: t.no,
    });
  }
  return n;
}
// 5208: kaynağında kalan parça, yoldayken yazılan eksiyi kapatır; teslimi kapatan işlem satırı kısa sürede kilitleyemezse iş bitmiş olabilir,
// başka ilerleyiş gelmez. Kapanıştan sonraki on dakika boyunca dakikada bir yeniden denenir; süresi dolan teslimin eksisi yalnız burada kapanır.
export async function donenlerinEksisiniKapat(db: Db): Promise<void> {
  for (const x of await sorgular.kaynagindaKalanTeslimler(db, 10)) await donenleEksiyiKapat(db, x.kisiId, x.uretimEmriId, x.malzemeId);
  // 5754, 5771: kabul ya da reddedilen lot da kararın içinde kapatamamış olabilir.
  for (const x of await sorgular.kararVerilenPartiler(db, 10)) await kararVerilenleEksiyiKapat(db, x.kisiId, [x.partiId]);
}
// Telafi 3: kaynak istasyonun kapsamındaki kişi süre içinde bir kez itiraz eder. İtiraz geri almaz: malzeme alanın istasyonunda serbestse
// alan kişiden kaynağa iade teslimi açılır (kaynak taraf teslim alır); kullanılmışsa yalnız itiraz kalır, alan kişi ve depo görür.
export async function teslimItiraz(db: Db, k: Kullanici, id: number, g: ItirazGovdesi): Promise<TeslimCevabi> {
  const t = await sorgular.teslimBul(db, id, true);
  if (!t) throw bulunamadi('Teslim bulunamadı.');
  if (!t.okutarak || t.durum !== 'teslim') throw cakisma('Yalnız onaysız teslime (okutarak alınan ya da bırakılan) itiraz edilir.');
  // Karşı taraf itiraz eder: okutarak almada kaynak, bırakınca teslimde hedef (Soru 133). İki uç da istasyon değilse depo işlemi gerekir.
  const uclar = await sorgular.teslimUclari(db, [t.kaynakKonumId, t.hedefKonumId]);
  const istasyonlari = [t.kaynakKonumId, t.hedefKonumId].map((kid) => uclar.find((u) => u.konumId === kid)?.istasyonId ?? null);
  const kapsam = await kapsamOku(db, k.id);
  let yetkili = false;
  for (const ist of istasyonlari) {
    if (ist === null) { yetkili ||= islemVarMi(k, 'stok.transfer'); continue; }
    const i = await istasyonGetir(db, ist);
    yetkili ||= kapsamdaMi(kapsam, i?.isMerkeziId ?? null);
  }
  if (!yetkili) throw yetkiYok('Bu teslimin iki ucunda da yetkiniz yok.');
  if (t.kapatanKisiId === k.id) throw yetkiYok('Kendi aldığınız malzemeye itiraz edemezsiniz.');
  if (t.itirazNedeni !== null) throw cakisma('Bu teslime itiraz edildi.');
  if (t.itirazSonu === null || Date.parse(t.itirazSonu) <= Date.now()) throw cakisma('İtiraz süresi bitti; depoya ya da amirinize bildirin.');
  await surumluGuncelle({
    guncelle: () => sorgular.itirazYaz(db, id, g.surum, { neden: g.neden, kisiId: k.id }),
    varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
  });
  const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, t.kaliteDurumu);
  const serbest = binde(b?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, t.kaliteDurumu));
  const alinan = binde(t.alinan ?? t.miktar);
  const iade = serbest < alinan ? serbest : alinan;
  if (iade > 0n) {
    const iadeId = await teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi: `itiraz:${t.id}`, malzemeId: t.malzemeId, miktar: bindenMetin(iade), partiId: t.partiId, statuId: t.statuId,
      kaliteDurumu: t.kaliteDurumu, kaynakKonumId: t.hedefKonumId, hedefKonumId: t.kaynakKonumId, uretimEmriId: t.uretimEmriId, istekId: null,
      aciklama: `İtiraz iadesi · ${t.no}`, gonderenKisiId: t.kapatanKisiId ?? t.gonderenKisiId,
    });
    if (iadeId !== null) await sorgular.iadeBagla(db, t.id, iadeId);
  }
  return teslimOku(db, id);
}

export const BASKA_YERE_AKIS_DEGIL = 'Yalnız Kayıtlar sayfasından yapılmış taşıma başka yere taşınır.';
export const BASKA_YERE_KAPALI = 'Taşıma kapanmamış ya da geri alınmış; başka yere taşınmaz.';
// 4401 D3: Üretim akışından yanlış yere bırakılan parça tek işlemde doğru yere. Taşıma Stok Merkezi'nin elle geri alma kuralıyla
// (1388 a) geri alınır, aynı parça aynı kaynaktan, aynı adımla yeni hedefe yeniden gönderilir; biri reddedilirse hiçbiri yazılmaz.
// Yetki iki adımı ayrı ayrı yapabilenle aynıdır: uç geri almayı (stok.geri-al), burada akıştan göndermeyi (stok.istek) ister.
export async function akisTeslimiBaskaYere(db: Db, k: Kullanici, hareketId: number, g: AkisBaskaYereGovdesi): Promise<TeslimCevabi> {
  if (!islemVarMi(k, 'stok.istek')) throw yetkiYok('Akıştan gönderme yetkiniz yok; başka yere taşınamaz.');
  const t = await hareketinAkisTeslimi(db, hareketId);
  if (t === null) throw cakisma(BASKA_YERE_AKIS_DEGIL);
  const h = await sorgular.hareketBul(db, hareketId);
  if (!h) throw bulunamadi('Hareket bulunamadı.');
  const hedef = await yerCoz(db, k, g.hedef, 'hedef', false, await kapsamOku(db, k.id));
  if (hedef === t.hedefKonumId) throw dogrulama('Parça zaten bu yerde.', 'hedef');
  if (hedef === t.kaynakKonumId) throw dogrulama('Bu yer taşımanın çıktığı yer; Geri al yeter.', 'hedef');
  // Risk k4: üç konumun satırı işlem başında tek sırayla kilitlenir; geri alma ve yeni teslim aynı satırları yeniden ister.
  const kalite = h.hedefKaliteDurumu ?? 'serbest';
  await siraliKilitle(db, ...[t.kaynakKonumId, t.hedefKonumId, hedef].map((konumId) => ({ malzemeId: h.malzemeId, konumId, partiId: h.partiId, statuId: t.statuId, kaliteDurumu: kalite })));
  // Durum kilitten sonra okunur: aynı taşımayı aynı anda taşıyan ikinci istek ilkinin geri almasını görür.
  if ((await hareketinAkisTeslimi(db, hareketId))?.durum !== 'teslim') throw cakisma(BASKA_YERE_KAPALI);
  await geriAlinandaYoldakiniKoru(db, [h], 'stok-merkezi');
  await tersCevir(db, k.id, hareketId, g.eksiOnay === true, 'Başka yere taşındı', false, 'stok-merkezi');
  return teslimGonder(db, k, {
    malzemeId: h.malzemeId, miktar: h.miktar, partiId: h.partiId, statuId: t.statuId, kaliteDurumu: kalite, kaynak: { konumId: t.kaynakKonumId }, hedef: g.hedef,
    uretimEmriId: t.uretimEmriId, birak: true, not: null, kaynakKimligi: g.kaynakKimligi, akis: { isEmriId: t.kaynakIsEmriId, gerekce: g.gerekce ?? null },
  });
}
