// Teslimi gönderme, alma, reddetme ve iptal.
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { type Kullanici, islemVarMi } from '#cekirdek/yetki.ts';
import { kapsamdaMi } from '#cekirdek/kapsam.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AcilanKart,
  KaliteDurumu,
  TeslimAlGovdesi,
  TeslimCevabi,
  TeslimGonderGovdesi,
  TeslimReddetGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { istasyonGetir, istasyondakiKisiler } from '../../istasyonlar/disari.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import {
  kisiAdlari,
  kisilerinIslemleri,
  rollerVeBayraklari,
  rollerdekiKisiler,
} from '../../kisiler/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  adimliEmirAyrintisi,
  emirDurumlari,
  emriStoktanOnceKilitle,
  isEmriOzeti,
  uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import {
  ISTEK_GECIS_KAYNAKLARI,
  KARTSIZ_ALMA,
  KARTSIZ_TESLIM,
  binde,
  bindenMetin,
  birakilanKaliteEngeli,
  birakmaGeriAlEngeli,
  hedefAdimEngeli,
  istegeKalan,
  istekGecisEngeli,
  istekliTeslimEngeli,
  istenenFazlaNotu,
  karantinaEngeli,
  kartFazlaNotu,
  kartGerekir,
  kartLotuSec,
  kartPayliSatir,
  notuBasa,
  partiSec,
  planaSayilirMi,
  refakatEtiketi,
  refakatTeslimEngeli,
  teslimAlimMiktariEngeli,
  teslimAlmaEngeli,
  teslimBolmesi,
  teslimFazlasi,
  teslimKapanisEngeli,
} from '../kurallar.ts';
import {
  type BolunenLot,
  eksiKapandiysaAdetYaz,
  hammaddeLotuKarti,
  hazirlikIstekleriniKapat,
  hazirlikIstekleriniKilitle,
  lotGonderimiCoz,
  lotTeslimPartisi,
  lotuBol,
  lotuKilitle,
  numarasizKartAcilmaz,
  verisLotDogurur,
  veristeDogur,
} from './uretim-lotu.ts';
import { hataliTeslimininKaydi } from '../hatali-pay-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { IstekHam, RefakatPartisiHam, TeslimHam } from '../sorgular.ts';
import { akisTeslimIziYaz } from '../sorgular/uretim-akisi/sorgular.ts';
import { hataliKardesleriKapat, hataliTeslimAl, hataliTeslimiMi, hataliTeslimleriniKilitle } from './kaliteye-teslim.ts';
import { adimRotaYerleri } from './rota-yeri.ts';
import { kartKalanlari, kartPayiniDenetle, numarasizLotluKart } from './kart-payi.ts';
import { lotuEmriyle, lotunEmriniKilitle } from './kol-emri.ts';
import { sayimdanSonraHurdayiDus } from './hurda-takasi.ts';
import {
  alinandanYerineKoy,
  eksiKapanisiHazirla,
  eksiKapanisiKilitleri, kardesLotlar,
  eksiyiKapat,
  ilerleyinceEksiyiKapat,
  teslimdenAlanKollariKilitle,
  yoldaykenSayilaniKapat,
} from './eksi-kapat.ts';
import { baskaIsiSorarak, baskaIstenEksilen, sorulaninAyrilaniDus, type BaskaIsSorusu } from './baska-is-payi.ts';
import { bakiyeDegistir, belgeNo, hareket, korumali, siraliKilitle, teslimYaz } from './ortak.ts';
import {
  istisnayiTekLotaBagla,
  kartAdedi,
  receteDenetimi,
  receteDisiIzi,
  refakatPartileriCevir,
  tekLotIzi,
} from './refakat.ts';
import { yoldaykenSayilanBekleyeniKapat } from './isin-payi.ts';
import { altParcaVerilir } from './alt-parca-karari.ts';
import { kapaliIsFazlaAlmaz, kapaliIseHamGider } from './kapali-is.ts';
import {
  emirSecimiIste,
  lotsuzdaDuran,
  sartliPayiniDenetle,
  teslimEmriCoz,
} from './rezerv-emri.ts';
import {
  atananIstasyonlar,
  banaGelenler,
  birakmaItirazSuresi,
  istenebilirKart,
  kalaniAc,
  kapsamOku,
  kisiKoduCoz,
  kutununGelenleri,
  serbestDenetle,
  teslimOku,
  yerCoz,
} from './teslim.ts';
import { adimBilgisi, adimGirdiPayi } from './adim-plani.ts';
import { acikIsMi, verilenIsLotu, kapaliIslerinLotlari } from './kendi-lotu.ts';
import { ikiMusteriliUyarisi } from './musteri-mali.ts';
import { baskasininLotlari } from './parti-sahibi.ts';
import { lotTasimasiniKilitle, rezerveyiAsmasin } from './rezerve.ts';
import { type GelenReddi, gelenReddiHazirla, gelenReddiniYaz } from './ayrilan-reddi.ts';
import { lotunPaylariniAyir, lotuylaAlacaklar } from './bolunen-lot.ts';
import { istasyondakiSerbest, tasinanGirdileri } from './uretim-hazirligi.ts';

// Kutunun rozet sayısı: bana gelen yoldaki teslimler; başkasının işi olan sayılmaz (5350).
export async function gelenTeslimSayisi(db: Db, k: Kullanici): Promise<number> {
  const { gelenler, baskasinin } = await kutununGelenleri(db, k, await atananIstasyonlar(db, k.id));
  return gelenler.length - baskasinin.size;
}

// Emre giden malzeme kartla gider (615-2 a, 633 b). Bu yol kartı kendisi açar: emir ve lotun açık kartı yoksa kart açılır (lotsuzda
// istisna kartı), kâğıt Etiket Merkezi bekleyenlerine düşer; kartsız gönderim engeli (3337) `teslimGonder`dedir, kartsız alma engeli
// `kartsizAlmaEngeli`dedir. Kart çoğunlukla hazırlıkta lot seçilince açılmıştır. Açılan kart döner (yalnız kimlik ve etiket): gönderen kullanıcıya söylenir; var olan kart dönmez.
export async function emreKartiSagla(db: Db, kisiId: number, t: { uretimEmriId: number | null; partiId: number | null; malzemeId: number; statuId?: number | null; kalite?: KaliteDurumu; kapaliEksisine?: boolean }): Promise<AcilanKart | null> {
  if (t.uretimEmriId === null) return null;
  const emir = await uretimEmriOzeti(db, t.uretimEmriId);
  const lot = t.partiId === null ? null : await sorgular.partiBul(db, t.partiId);
  const { tur } = kartGerekir({ ...t, statuId: null, malzemeTuru: null, kalite: 'serbest', emirDurumu: emir?.durum ?? null, lot });
  if (tur === null) return null;
  if (await numarasizKartAcilmaz(db, { ...t, uretimEmriId: t.uretimEmriId })) return null;
  const malzemeId = tur === 'lot' ? lot!.malzemeId : t.malzemeId;
  // 4494 D2: emrin bu malzemedeki lotu tekse lot uydurulmadan bilinir: lotsuz teslim kartı o lotla açar, lot bekleyen kart o lota bağlanır.
  const istisna = await sorgular.acikIstisnaKarti(db, t.uretimEmriId, malzemeId);
  const tekLot = kartLotuSec((await sorgular.emrinMalKabulLotlari(db, t.uretimEmriId, malzemeId)).map((id) => ({ id, uretimEmriId: null })));
  let kartLotu: number | null = tur === 'lot' ? t.partiId! : null;
  if (tur === 'lot') {
    if (await sorgular.acikRefakatPartisi(db, t.uretimEmriId, t.partiId!)) return null;
    if (istisna !== null && tekLot === t.partiId && await istisnayiTekLotaBagla(db, kisiId, istisna.id, t.partiId!)) return null;
  } else {
    // Açık lot bekleyen kart varsa ikinci kart açılmaz (Test plan 2); tek lot belliyse bağlanır, değilse olduğu gibi bekler.
    if (istisna !== null) {
      if (tekLot !== null) await istisnayiTekLotaBagla(db, kisiId, istisna.id, tekLot);
      return null;
    }
    if (tekLot !== null) {
      if (await sorgular.acikRefakatPartisi(db, t.uretimEmriId, tekLot)) return null;
      kartLotu = tekLot;
    }
  }
  // 4348 A1: reçete dışı malzemede Durdurur'da teslim reddedilir (işlem geri döner); Uyarır'da kart açılır, uyarı gönderene döner ve iz yazılır.
  const recete = await receteDenetimi(db, t.uretimEmriId, malzemeId);
  if (recete !== null && recete.kip === 'durdur') throw dogrulama(`${recete.metin} Ayar Durdurur: kart açılmaz, teslim yapılmadı.`, 'malzemeId');
  const adet = await kartAdedi(db, t.uretimEmriId, t.malzemeId, null);
  const id = kartLotu !== null ? await sorgular.refakatPartisiAc(db, { uretimEmriId: t.uretimEmriId, malzemeId, partiId: kartLotu, kisiId, adet })
    : await sorgular.istisnaKartiAc(db, { uretimEmriId: t.uretimEmriId, malzemeId: t.malzemeId, kisiId, adet });
  const kart = id === null ? null : await sorgular.refakatPartisiBul(db, id);
  if (kart === null) return null;
  if (tur === 'istisna' && kartLotu !== null) await tekLotIzi(db, kisiId, { uretimEmriId: t.uretimEmriId, refakatPartisiId: kart.id, partiId: kartLotu, yol: 'acilis' });
  if (recete !== null) await receteDisiIzi(db, kisiId, { yol: 'teslim', uretimEmriId: t.uretimEmriId, malzemeId, partiId: kartLotu ?? t.partiId, refakatPartisiId: kart.id, metin: recete.metin });
  return { id: kart.id, etiket: refakatEtiketi(emir?.emirNo ?? null, kart.uretimEmriId, kart.sira), ...(recete === null ? {} : { uyari: recete.metin }) };
}
// 4595 a: istasyonlar arası alma yolları (okutarak al, istasyon isteğini kabul) da kaydı sessiz açar. Kart gerekmezse (emirsiz, hammadde
// dışı, kapalı emir, emir çıktısı lot) ya da açıksa null. Eşzamanlı ikinci almada açılış null döner: açık kart yeniden okunur; yine yoksa
// alma kartsız yazılmasın diye KARTSIZ_ALMA atılır (D1 teslim yoluyla aynı koruma). Kapalı emre almayı daha önce emir denetimi reddeder.
// İşlem (korumali) içinde çağrılır.
export async function almadaKartiSagla(db: Db, kisiId: number, t: { uretimEmriId: number | null; partiId: number | null; statuId: number | null; malzemeId: number }, alan: string): Promise<AcilanKart | null> {
  if (await kartsizAlmaEngeli(db, t) === null) return null;
  const acilan = await emreKartiSagla(db, kisiId, t);
  if (acilan === null && await sorgular.acikRefakatPartisi(db, t.uretimEmriId!, t.partiId!) === null) throw dogrulama(KARTSIZ_ALMA, alan);
  return acilan;
}
// Kart gerekiyor ve emir + lot için açık kart yoksa ileti döner; kendisi kart açmaz (açan almadaKartiSagla).
export async function kartsizAlmaEngeli(db: Db, t: { uretimEmriId: number | null; partiId: number | null; statuId: number | null; malzemeId: number }): Promise<string | null> {
  if (t.uretimEmriId === null || t.partiId === null) return null;
  const emir = await uretimEmriOzeti(db, t.uretimEmriId);
  const lot = await sorgular.partiBul(db, t.partiId);
  const malzemeTuru = (await malzemeOzeti(db, t.malzemeId))?.tur ?? null;
  const karar = kartGerekir({ uretimEmriId: t.uretimEmriId, partiId: t.partiId, statuId: t.statuId, malzemeTuru, kalite: 'serbest', emirDurumu: emir?.durum ?? null, lot });
  if (!karar.acikEmirdeZorunlu) return null;
  return (await sorgular.acikRefakatPartisi(db, t.uretimEmriId, t.partiId)) === null ? KARTSIZ_ALMA : null;
}
// Okutulan ya da partisi seçilen lot başka işin olup açık işe veriliyorsa gönderilecek parti; değilse null.
async function verilenLotPartisi(
  db: Db, kart: RefakatPartisiHam, g: Pick<TeslimGonderGovdesi, 'uretimEmriId' | 'istekId' | 'partiId'> & { malzemeId: number; statuId: number | null; kalite: KaliteDurumu; konumId: number; sorulur: boolean },
): Promise<number | null> {
  if (kart.uretimLotNo === null) return null;
  const uretimEmriId = g.uretimEmriId != null ? Number(g.uretimEmriId) : g.istekId == null ? null : (await sorgular.istekBul(db, Number(g.istekId)))?.uretimEmriId ?? null;
  const partiId = await sorgular.uretimLotuHmPartisi(db, kart.id, g.malzemeId);
  if (partiId === null || (g.partiId != null && Number(g.partiId) !== partiId)) return null;
  return await verilenIsLotu(db, { uretimEmriId, malzemeId: g.malzemeId, partiId, statuId: g.statuId, kalite: g.kalite, konumId: g.konumId, sorulur: g.sorulur }) === null ? null : partiId;
}
// Teslim et: stok yazılmaz, kayıt "yolda" açılır; parça olduğu statü ve partiyle gider. Aynı kaynak kimliği ikinci teslim açmaz.
// bolunenParca: bölünen teslimin ilkinden sonraki parçası; isteğin yoldaki teslimi o bölmenin önceki parçasıdır, yeni teslimi engellemez.
// takimhane: Takımhane'nin kendi komutudur; refakat kartı emirdeki parçanın malzemesini izler; takımhane takımı emre bağlı gitse de parça malzemesi değildir, kart açmaz.
// soru (5279): kişinin elle gönderimi başka işin hammaddesini de alıyorsa buraya yazılır; içeriden yazılan teslimde null'dır, sorulmaz.
export async function teslimGonder(db: Db, k: Kullanici, g: TeslimGonderGovdesi, bolunenParca = false, takimhane = false, soru: BaskaIsSorusu | null = null): Promise<TeslimCevabi> {
  const kaynakKimligi = `kisi:${k.id}:${g.kaynakKimligi}`.slice(0, 120);
  const onceki = await sorgular.teslimKaynaktan(db, kaynakKimligi);
  if (onceki) return teslimOku(db, onceki.id);
  const malzemeId = Number(g.malzemeId);
  await istenebilirKart(db, malzemeId);
  const kapsam = await kapsamOku(db, k.id);
  const kaynak = await yerCoz(db, k, g.kaynak, 'kaynak', true, kapsam, takimhane);
  let hedef = await yerCoz(db, k, g.hedef, 'hedef', false, kapsam, takimhane);
  const istenenHedef = hedef;
  if (kaynak === hedef) throw dogrulama('Kaynak ve hedef aynı.', 'hedef');
  // Bırakınca teslim (Soru 133): depo rafına yalnız depo bırakır; başkasının depoya bıraktığı mal kabul alanına düşer.
  if (g.birak === true && !islemVarMi(k, 'stok.transfer') && ['raf_gozu', 'depo_zemini'].includes((await sorgular.konumBul(db, hedef))?.tur ?? '')) {
    const kabul = await sorgular.ilkKabulKonumu(db);
    if (kabul === null) throw dogrulama('Mal kabul alanı tanımlı değil; depo rafına yalnız depo bırakır.', 'hedef');
    hedef = kabul;
  }
  // Kişiye teslim: kod yeniden doğrulanır, hedef kişinin bulunduğu istasyon olmalıdır (istemcinin yazdığı kişiye güvenilmez).
  const alici = g.aliciKodu == null ? null : await kisiKoduCoz(db, g.aliciKodu, 'aliciKodu');
  if (g.aliciKodu != null && alici === null) throw dogrulama('Kişi kodu tanınmadı.', 'aliciKodu');
  if (alici?.kisiId === k.id) throw dogrulama('Kendinize teslim edemezsiniz; karşıdakinin kodunu okutun.', 'aliciKodu');
  if (alici && !('istasyonId' in g.hedef && Number(g.hedef.istasyonId) === alici.istasyon.id)) throw dogrulama(`${alici.ad ?? 'Kişi'} şu an ${alici.istasyon.ad} istasyonunda; teslim oraya gider.`, 'hedef');
  // Elden teslim (537 a): alıcının gösterdiği kod onay sayılır; teslim Bıraktım gibi hemen kapanır, alıcı taraf vardiya sonuna kadar itiraz eder.
  const birak = g.birak === true || alici !== null;
  const statuId = g.statuId === null ? null : Number(g.statuId);
  const kalite = g.kaliteDurumu ?? 'serbest';
  // Refakat kartıyla teslim (kart #123): lot ve emir karttan gelir; gövdedeki farklıysa yanlış kart okutulmuştur.
  // Kart okutulmadan üretim lotunun partisi seçildiyse kart odur (4706): lot bütün gider ya da bölünür, kartsız dağılmaz.
  const kartId = g.refakatPartisiId != null ? Number(g.refakatPartisiId) : takimhane ? null
    : await hammaddeLotuKarti(db, { malzemeId, partiId: g.partiId == null ? null : Number(g.partiId), statuId });
  const okunan = kartId === null ? null : await sorgular.etkinRefakatPartisiBul(db, kartId);
  // 5594: işin lotu başka işe verilirken kart o işin değildir; verilen kısım aşağıda yeni işin lotu olarak doğar. Süren işinki yalnız sorulacaksa.
  const sorulur = soru !== null;
  const verilenParti = okunan === null || takimhane ? null : await verilenLotPartisi(db, okunan, { ...g, malzemeId, statuId, kalite, konumId: kaynak, sorulur });
  const refakat = verilenParti === null ? okunan : null;
  // 4620 D4: üretim lotunun kartıyla parti lotun kendi partisidir; lot satırı kilitlenir, yoldaki lot ikinci kez gitmez.
  let lotPartisi: number | null = null;
  if (refakat?.uretimLotNo != null) {
    await lotunEmriniKilitle(db, refakat);
    lotPartisi = await lotTeslimPartisi(db, refakat.id, { malzemeId, partiId: g.partiId == null ? g.partiId : Number(g.partiId), uretimEmriId: g.uretimEmriId == null ? g.uretimEmriId : Number(g.uretimEmriId) });
    // D5 (Risk koşul 2): aynı gönderim ikinci kez gelirse lot kilidini birincinin bitmesini bekleyerek alır; bölünmüş lotun üstü yolda
    // görünmediği için yolda denetimi onu durdurmaz, kaynak kimliği durdurur (ikinci çocuk ve ikinci teslim doğmaz).
    const ilk = await sorgular.teslimKaynaktan(db, kaynakKimligi);
    if (ilk) return teslimOku(db, ilk.id);
  } else if (g.refakatPartisiId != null && verilenParti === null) {
    if (!refakat) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
    const engel = refakatTeslimEngeli(refakat, { malzemeId, partiId: g.partiId == null ? g.partiId : Number(g.partiId), uretimEmriId: g.uretimEmriId == null ? g.uretimEmriId : Number(g.uretimEmriId) });
    if (engel) throw dogrulama(engel, 'refakatPartisiId');
  }
  let partiId: number | null;
  if (refakat) partiId = lotPartisi ?? refakat.partiId;
  else if (verilenParti !== null) partiId = verilenParti;
  else if (g.partiId !== undefined) partiId = g.partiId === null ? null : Number(g.partiId);
  else {
    const p = partiSec(await sorgular.konumdakiPartiler(db, malzemeId, kaynak, statuId, kalite), undefined);
    if (p.tur === 'secim-gerekli') {
      // 1229 a: miktar partilere en eskiden bölünür (eksiden çevrilen lotsuz parça lotlu parçayla birlikte gider).
      const istekEmri = g.uretimEmriId != null || g.istekId == null ? null : (await sorgular.istekBul(db, Number(g.istekId)))?.uretimEmriId ?? null;
      return bolunmusTeslim(db, k, istekEmri === null ? g : { ...g, uretimEmriId: istekEmri }, kaynak, statuId, kalite, takimhane, soru);
    }
    partiId = p.partiId;
  }
  const kartEmri = refakat === null ? null : (await lotuEmriyle(db, refakat)).uretimEmriId;
  let uretimEmriId = kartEmri ?? (g.uretimEmriId === undefined || g.uretimEmriId === null ? null : Number(g.uretimEmriId));
  let aciklama = g.not ?? null;
  const istekId = g.istekId === undefined || g.istekId === null ? null : Number(g.istekId);
  if (istekId !== null) {
    // İstek kilitlenir: aynı isteğe eşzamanlı iki teslim açılmaz (STK-H3).
    const istek = await sorgular.istekBul(db, istekId, true);
    if (!istek) throw dogrulama('Malzeme isteği bulunamadı.', 'istekId');
    const hedefIstasyonId = 'istasyonId' in g.hedef ? Number(g.hedef.istasyonId) : null;
    // Yoldaki ve alınan kilitten sonra okunur: eşzamanlı iki teslim aynı kalanı görmez.
    const onceki = await sorgular.istegeTeslimler(db, istekId);
    const engel = istekliTeslimEngeli(istek, { malzemeId, hedefIstasyonId, depoIslemi: islemVarMi(k, 'stok.transfer'), ...(bolunenParca ? {} : { kalan: istegeKalan(istek.miktar, onceki) }) });
    if (engel) throw dogrulama(engel, 'istekId');
    if (refakat && istek.uretimEmriId !== null && istek.uretimEmriId !== kartEmri) throw dogrulama('Malzeme isteği malzeme kartının emrine ait değil.', 'refakatPartisiId');
    // Toplam istenenle karşılaştırılır: fazlalık notu isteği aşan gönderimde yazar.
    const fazla = istenenFazlaNotu(istek.miktar, bindenMetin(binde(onceki.yolda) + binde(onceki.alinan) + binde(g.miktar)));
    if (fazla) aciklama = (aciklama === null ? fazla : `${aciklama} · ${fazla}`).slice(0, 200);
    uretimEmriId ??= istek.uretimEmriId;
  }
  // 4703: karttan fazlası geçer (#1413), teslimin kaydında görünür. Yalnız depodaki serbest satırda: üretim yerindeki malzeme zaten verilmiştir.
  if (refakat !== null && numarasizLotluKart(refakat) && !kartPayliSatir((await sorgular.konumBul(db, kaynak))!.tur, statuId)) {
    const kalan = (await kartKalanlari(db, [refakat])).get(refakat.id);
    const fazla = kalan === undefined ? null : kartFazlaNotu(kalan.kalan, binde(g.miktar));
    if (fazla !== null) aciklama = (aciklama === null ? fazla : `${aciklama} · ${fazla}`).slice(0, 200);
  }
  // 4475: seçilen adım kayda yazılır (etiket OP'yi buradan okur); adım bu emrin, yer adımın istasyonu olmalı.
  let isEmriId: number | undefined;
  if (g.isEmriId != null) {
    if (uretimEmriId === null) throw dogrulama('Adım seçilince üretim emri de seçilmelidir.', 'isEmriId');
    const e = await adimliEmirAyrintisi(db, uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
    const adim = e?.isEmirleri.find((i) => i.id === Number(g.isEmriId));
    const engel = hedefAdimEngeli(adim === undefined ? undefined : { opNo: adim.opNo, istasyonId: adim.istasyon?.id ?? null, iptal: adim.durum === 'iptal' }, await sorgular.konumIstasyonu(db, hedef));
    if (engel) throw dogrulama(engel, 'isEmriId');
    isEmriId = Number(g.isEmriId);
  }
  // 4494 D1: emirsiz partinin statülü satırı emre yalnız rezervle bağlıdır; emir verilmezse rezervden bulunur, payı aşan emir yazılmaz.
  if (g.emirsiz === true && g.uretimEmriId != null) throw dogrulama('Emirsiz gönderimde emir verilmez.', 'uretimEmriId');
  // 5031: fasona gönderim ortak lottaki işlenmiş parçayı sevkiyat alanında yalnız işinin adıyla bulur.
  if (g.emirsiz === true && statuId !== null && (await sorgular.konumBul(db, hedef))?.tur === 'sevkiyat') throw dogrulama('İşlenmiş parça sevkiyat alanına üretim emriyle taşınır; emri seçin.', 'uretimEmriId');
  const emriCozulur = refakat === null && istekId === null && g.emirsiz !== true;
  if (emriCozulur) {
    const c = await teslimEmriCoz(db, { malzemeId, konumId: kaynak, partiId, statuId, kalite, miktar: binde(g.miktar), uretimEmriId });
    if (c?.tur === 'emir') uretimEmriId = c.uretimEmriId;
    else emirSecimiIste(c);
  }
  const akis = g.akis === undefined ? null : await akisTeslimiDenetle(db, { isEmriId: Number(g.akis.isEmriId), gerekce: g.akis.gerekce ?? null }, { uretimEmriId, malzemeId, statuId, hedef, istenenHedef });
  await altParcaVerilir(db, { uretimEmriId, malzemeId, partiId, statuId, kalite, hedefKonumId: hedef });
  // 3337 (4595 a): emre giden lotlu hammadde kartsız gitmez; kart kişiye sorulmaz, teslimle aynı işlemde açılır (emreKartiSagla).
  // Kart açılamıyorsa (emir kapalı, lot bir emrin çıktısı, takım) teslim yazılmaz.
  // 5060: kapanmış işin istasyondaki eksisini kapatan hammadde de kartla gider; kart, iş açıkken açılacağı gibi açılır.
  const eksiyeGider = async (): Promise<Awaited<ReturnType<typeof kapaliIseHamGider>>> => (uretimEmriId !== null && partiId !== null && statuId === null && kalite === 'serbest'
    ? await kapaliIseHamGider(db, { malzemeId, uretimEmriId, kaynakKonumId: kaynak, hedefKonumId: hedef, miktar: binde(g.miktar) }) : 'acik');
  const kapaliEksisine = await eksiyeGider() === 'kapatir';
  const kartKarari = refakat === null ? kartGerekir({
    uretimEmriId, partiId, statuId, malzemeTuru: (await malzemeOzeti(db, malzemeId))?.tur ?? null, kalite, kapaliEksisine,
    emirDurumu: uretimEmriId === null ? null : (await uretimEmriOzeti(db, uretimEmriId))?.durum ?? null,
    lot: partiId === null ? null : await verilenIsLotu(db, { uretimEmriId, malzemeId, partiId, statuId, kalite, konumId: kaynak, sorulur }) === null ? await sorgular.partiBul(db, partiId) : { uretimEmriId: null },
  }) : null;
  if (kartKarari?.zorunlu === true && (takimhane || kartKarari.tur === null)) throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
  // 4703: kilitten önceki okuma doğru kartı söyler (rezerve reddi "müdür kaldırır" derdi); kesin denetim kilitler alındıktan sonradır.
  const kartPayiDenetimi = refakat !== null && numarasizLotluKart(refakat)
    ? () => kartPayiniDenetle(db, refakat, { konumId: kaynak, statuId, kaliteDurumu: kalite }, binde(g.miktar)) : null;
  await kartPayiDenetimi?.();
  await lotTasimasiniKilitle(db, { malzemeId, partiId, statuId, kalite, konumId: kaynak, uretimEmriId, miktar: binde(g.miktar), sorulur });
  await emriStoktanOnceKilitle(db, uretimEmriId);
  let acilan = null as AcilanKart | null;
  let bolunen = null as BolunenLot | null;
  let dogdu = false;
  const id = await korumali(async () => {
    const veris = { uretimEmriId, malzemeId, partiId, statuId, kalite, konumId: kaynak, miktar: binde(g.miktar), sorulur };
    const dogacak = refakat === null && !takimhane && await verisLotDogurur(db, k.id, veris);
    // Emir kilidini bekleyen ikinci aynı gönderim birincinin teslimini burada görür; ikinci lot doğmaz.
    if (dogacak && await sorgular.teslimKaynaktan(db, kaynakKimligi)) return null;
    await serbestDenetle(db, malzemeId, kaynak, partiId, statuId, bindenMetin(binde(g.miktar)), 'gönderilemez', { hedefKonumId: hedef }, kalite, uretimEmriId);
    const lotGonderimi = lotPartisi === null ? null : await lotGonderimiCoz(db, lotPartisi, { konumId: kaynak, statuId, kaliteDurumu: kalite, miktar: binde(g.miktar) });
    // Karar bekleyen ve red parça rezerveye girmez (135); yalnız kullanılabilir stok başkasının ayrılmışını yiyebilir.
    if (emriCozulur || uretimEmriId !== null) await sartliPayiniDenetle(db, { malzemeId, konumId: kaynak, partiId, statuId, kalite, miktar: binde(g.miktar), uretimEmriId });
    await sorulaninAyrilaniDus(db, soru, k.id, veris);
    if (uretimEmriId !== null && planaSayilirMi(kalite)) await rezerveyiAsmasin(db, malzemeId, statuId, uretimEmriId, binde(g.miktar), { yerDegistirir: { ...veris, hedefKonumId: hedef, kisiId: k.id } });
    // Kilidi beklerken eksi başka teslimle kapanmış olabilir.
    if (kapaliEksisine && await eksiyeGider() === 'kapatmaz') throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
    await kartPayiDenetimi?.();
    const baskasinin = await baskaIstenEksilen(db, soru, { malzemeId, konumId: kaynak, partiId, statuId, kaliteDurumu: kalite, miktar: binde(g.miktar), uretimEmriId, hedefKonumId: hedef });
    // D5: lotun bir kısmı gidiyorsa giden kısım aynı işlemde yeni lot olur; teslim yeni lotun partisiyle açılır.
    if (lotGonderimi === 'bolme') {
      bolunen = await lotuBol(db, k.id, refakat!, { malzemeId, partiId: lotPartisi!, konumId: kaynak, statuId, kalite, miktar: binde(g.miktar) });
      partiId = bolunen.partiId;
    }
    if (dogacak) {
      const d = await veristeDogur(db, k.id, veris);
      partiId = d.partiId;
      acilan = d.kart;
      dogdu = true;
    } else if (!refakat && !takimhane) acilan = await emreKartiSagla(db, k.id, { uretimEmriId, partiId, malzemeId, statuId, kalite, kapaliEksisine });
    // Risk 4595 not 1: null "kart zaten açık" da olabilir; zorunlu kart gerçekten yoksa teslim geri döner.
    if (kartKarari?.zorunlu === true && acilan === null && await sorgular.acikRefakatPartisi(db, uretimEmriId!, partiId!) === null) throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
    // Kararı verilmiş (serbest, şartlı) parça karantinada duruyorsa buradan çıkar; kararsız ve kırmızı parçanın yolu Kalite Merkezi kararıdır.
    // Lotlu işe verilirken bunu önce kart açılışı söyler.
    const karantina = planaSayilirMi(kalite) ? null : karantinaEngeli((await sorgular.konumBul(db, kaynak))!.tur, { hedefTuru: (await sorgular.konumBul(db, hedef))!.tur });
    if (karantina !== null) throw dogrulama(karantina, 'kaynak');
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId, miktar: g.miktar, partiId, statuId, kaliteDurumu: kalite, kaynakKonumId: kaynak, hedefKonumId: hedef,
      uretimEmriId, istekId, aciklama: notuBasa(baskasinin, birak ? (aciklama === null ? birakmaNotu(alici !== null) : `${birakmaNotu(alici !== null)} · ${aciklama}`).slice(0, 200) : aciklama),
      gonderenKisiId: k.id, aliciKisiId: alici?.kisiId ?? null, itirazSonu: birak ? await birakmaItirazSuresi(db, hedef, kaynak) : null,
      ...(isEmriId === undefined ? {} : { isEmriId }),
    });
  });
  if (id === null) {
    // Bölünen lot teslimsiz kalmaz: aynı kimlikle yazılmış teslim varsa bu işlem bölmesiyle birlikte geri döner.
    if (bolunen !== null || dogdu) throw cakisma('Aynı gönderim az önce yazıldı; lotu yeniden okutun.');
    return teslimOku(db, (await sorgular.teslimKaynaktan(db, kaynakKimligi))!.id);
  }
  // İz teslimle aynı işlemdedir (Risk c): teslim yazılıp iz yazılamazsa ikisi birlikte geri döner.
  if (akis !== null) await akisTeslimIziYaz(db, { teslimId: id, ...akis, kisiId: k.id });
  const urunUyarisi = await ikiMusteriliUyarisi(db, partiId, uretimEmriId);
  const cevap = async (): Promise<TeslimCevabi> => ({ ...kartliCevap(await teslimOku(db, id), acilan), ...(urunUyarisi === null ? {} : { uyari: urunUyarisi }) });
  if (birak) {
    const t = (await sorgular.teslimBul(db, id, true))!;
    await teslimiKapat(db, k.id, t, bindenMetin(binde(t.miktar)), t.surum, 'miktar');
    const hedefIstasyonId = (await sorgular.teslimUclari(db, [hedef]))[0]?.istasyonId ?? null;
    if (hedefIstasyonId !== null) {
      const fiil = alici === null ? 'bırakıldı' : 'elden teslim edildi';
      await bildirimGonder(db, {
        tur: 'stok.birakildi', kayitNo: t.no, baslik: `${t.no}: malzeme ${fiil}`, metin: `${t.miktar} ${fiil} (${t.no}). Yanlışsa vardiya sonuna kadar itiraz edin: Okut > Teslim et.`,
        kisiler: (await istasyondakiKisiler(db, hedefIstasyonId)).map((x) => x.kisiId), haric: k.id, kaynakKimlik: t.no,
      });
    }
    return cevap();
  }
  // Serbest ara alanda alan taraf yoktur: bırakılan teslim bırakıldığı an alınmış sayılır, transfer gönderimle yazılır (kart #1289).
  if ((await sorgular.konumBul(db, hedef))?.tur === 'ara_alan') {
    const t = (await sorgular.teslimBul(db, id, true))!;
    await teslimiKapat(db, k.id, t, bindenMetin(binde(t.miktar)), t.surum, 'miktar');
  } else await teslimYoldaBildir(db, k.id, id);
  return cevap();
}
// Kişinin elle gönderimi. Üretim akışından düzeltme (`akis`) adımın çıktısını taşır, sorulmaz.
export async function elleGonder(db: Db, k: Kullanici, g: TeslimGonderGovdesi): Promise<TeslimCevabi> {
  if (g.akis === undefined && 'istasyonId' in g.kaynak && 'konumId' in g.hedef) {
    const engel = birakilanKaliteEngeli({ kalite: g.kaliteDurumu ?? 'serbest', hedefTuru: (await sorgular.konumBul(db, Number(g.hedef.konumId)))?.tur ?? null, birak: g.birak === true });
    if (engel) throw dogrulama(engel, 'kaliteDurumu');
  }
  return baskaIsiSorarak(db, g.baskaIsOnayi, 'gonder', (soru) => teslimGonder(db, k, g, false, false, g.akis === undefined ? soru : null));
}
// 3619: yoldaki teslimi alacak taraf, teslimi gerçekten alabilenlerdir (teslim-al ucu stok.istek, teslimAlaniDenetle kapsam ya da
// stok.transfer ister): alıcı kişi belliyse yalnız o; hedef istasyonsa ona bugün atanmış, iş merkezi kapsamı tutan ve stok.istek taşıyanlar;
// hedef depoysa stok.istek ve stok.transfer taşıyanlar. Depo dalında yönetici rolünü taşıyan alınmaz: yönetici bütün işlemleri taşıdığı
// için her depo teslimi ona da görev açardı (olay kapalıyken bile Gelenler'e); isteyen yönetici Bildirim yönetimi'nden ek alıcı seçilir.
async function yoldaAlicilari(db: Db, t: TeslimHam): Promise<number[]> {
  const islemler = await kisilerinIslemleri(db);
  const tasir = (kisiId: number, gereken: readonly Islem[]): boolean => gereken.every((i) => islemler.get(kisiId)?.includes(i) === true);
  if (t.aliciKisiId !== null) return tasir(t.aliciKisiId, ['stok.istek']) ? [t.aliciKisiId] : [];
  const istasyonId = (await sorgular.teslimUclari(db, [t.hedefKonumId]))[0]?.istasyonId ?? null;
  if (istasyonId !== null) {
    const isMerkeziId = (await istasyonGetir(db, istasyonId))?.isMerkeziId ?? null;
    const sonuc: number[] = [];
    for (const { kisiId } of await istasyondakiKisiler(db, istasyonId)) {
      if (tasir(kisiId, ['stok.istek']) && kapsamdaMi(await kapsamOku(db, kisiId), isMerkeziId)) sonuc.push(kisiId);
    }
    return sonuc;
  }
  const yoneticiRolleri = (await rollerVeBayraklari(db)).filter((r) => r.yonetici).map((r) => r.id);
  const yoneticiler = new Set(await rollerdekiKisiler(db, yoneticiRolleri));
  return [...islemler.keys()].filter((kisiId) => !yoneticiler.has(kisiId) && tasir(kisiId, ['stok.istek', 'stok.transfer']));
}
const malzemeAdi = (o: KatalogMalzemeOzeti | null): string => o?.ad ?? o?.kod ?? 'malzeme';
const miktarMetni = (miktar: string, o: KatalogMalzemeOzeti | null): string => `${bindenMetin(binde(miktar))}${o?.birim ? ` ${o.birim}` : ''}`;
export async function teslimYoldaBildir(db: Db, gonderenKisiId: number, teslimId: number): Promise<void> {
  const t = await sorgular.teslimBul(db, teslimId);
  if (t === null || t.durum !== 'yolda') return;
  const o = await malzemeOzeti(db, t.malzemeId);
  await bildirimGonder(db, {
    tur: 'stok.teslim-yolda', kayitNo: t.no, baslik: `${t.no}: ${malzemeAdi(o)} yolda`.slice(0, 200),
    metin: `${miktarMetni(t.miktar, o)} yolda (${t.no}). Teslim kutusundan alın ya da gerekçeyle reddedin.`,
    kisiler: await yoldaAlicilari(db, t), haric: gonderenKisiId, kaynakKimlik: t.no,
  });
}
export const yoldaGoreviniKapat = (db: Db, t: TeslimHam): Promise<number> => bildirimKapat(db, { tur: 'stok.teslim-yolda', kaynakKimlik: t.no });
const kartliCevap = (c: TeslimCevabi, acilan: AcilanKart | null): TeslimCevabi => (acilan === null ? c : { ...c, acilanKartlar: [acilan] });
// Bölünen teslimin her parçası kendi partisiyle ayrı kayıttır; kaynak kimliği parça sırasıyla türetilir, aynı istek ikinci kez gelirse
// ilk parçadan tanınır ve aynı kayıtlar döner.
async function bolunmusTeslim(db: Db, k: Kullanici, g: TeslimGonderGovdesi, kaynak: number, statuId: number | null, kalite: KaliteDurumu, takimhane: boolean, soru: BaskaIsSorusu | null): Promise<TeslimCevabi> {
  const parcaKimligi = (i: number) => `${g.kaynakKimligi}:${String(i + 1)}`;
  const teslimler: TeslimCevabi['teslim'][] = [];
  for (let i = 0, t = await sorgular.teslimKaynaktan(db, `kisi:${k.id}:${parcaKimligi(0)}`.slice(0, 120)); t; i += 1, t = await sorgular.teslimKaynaktan(db, `kisi:${k.id}:${parcaKimligi(i)}`.slice(0, 120))) {
    teslimler.push((await teslimOku(db, t.id)).teslim);
  }
  if (teslimler.length > 0) return { teslim: teslimler[0]!, ekTeslimler: teslimler.slice(1) };
  // Süren emre hazırlanmış lot başka emre gitmez; emrin kendi lotu (reddedilip rafta kalan) yeni lottan önce verilir.
  const satirlar = await sorgular.konumdakiPartiMiktarlari(db, Number(g.malzemeId), kaynak, statuId, kalite);
  const lotEmirleri = statuId === null ? await sorgular.hammaddeLotEmirleri(db, satirlar.flatMap((x) => (x.partiId === null ? [] : [x.partiId]))) : new Map<number, number>();
  const emirId = g.uretimEmriId == null ? null : Number(g.uretimEmriId);
  const lotEmri = (partiId: number | null): number | undefined => (partiId === null ? undefined : lotEmirleri.get(partiId));
  const satiri = (x: { partiId: number | null }) => ({ malzemeId: Number(g.malzemeId), konumId: kaynak, partiId: x.partiId });
  const kapaliIsin = lotEmirleri.size > 0 && kalite === 'serbest' && await acikIsMi(db, emirId) ? await kapaliIslerinLotlari(db, satirlar.map(satiri)) : () => null;
  // Bitmiş işin müşteri malı lotu başka müşterinin işine kendiliğinden seçilmez (5459).
  const baskasinin = await baskasininLotlari(db, [{ uretimEmriId: emirId ?? undefined, partiIdler: satirlar.flatMap((x) => (kapaliIsin(satiri(x)) === null ? [] : [x.partiId!])) }]);
  const kendi = (x: { partiId: number | null }): boolean => lotEmri(x.partiId) !== undefined && lotEmri(x.partiId) === emirId;
  const uygun = satirlar.filter((x) => lotEmri(x.partiId) === undefined || kendi(x) || (kapaliIsin(satiri(x)) !== null && !baskasinin(x.partiId, emirId ?? undefined)));
  const adaylar = [...uygun.filter(kendi), ...uygun.filter((x) => !kendi(x))].map((x) => ({ partiId: x.partiId, serbest: binde(x.serbest) }));
  const bolme = teslimBolmesi(adaylar, binde(g.miktar));
  if (bolme === null) {
    const toplam = adaylar.reduce((t, x) => t + (x.serbest > 0n ? x.serbest : 0n), 0n);
    throw dogrulama(`Burada ${bindenMetin(toplam)} var; fazlası gönderilemez.`, 'miktar');
  }
  const acilanKartlar: AcilanKart[] = [];
  for (const [i, p] of bolme.entries()) {
    const c = await teslimGonder(db, k, { ...g, kaynakKimligi: parcaKimligi(i), partiId: p.partiId, miktar: bindenMetin(p.miktar) }, i > 0, takimhane, soru);
    teslimler.push(c.teslim);
    acilanKartlar.push(...(c.acilanKartlar ?? []));
  }
  return { teslim: teslimler[0]!, ekTeslimler: teslimler.slice(1), ...(acilanKartlar.length > 0 ? { acilanKartlar } : {}) };
}
// 4248 G5 (Risk a, i): akıştan teslim edilen parça adımın çıktısıdır: sonraki adımın taşıdığı parça (562 taşıma çözümü, statüsüyle), son
// adımda emrin ürünü. Rota hedefi sonraki adımın istasyonudur (fason ve son adımda yok); karşılaştırma gerçek hedefle (depo rafı yerine
// düşülen kabul alanı) yapılır; 4248 R: rota yeri depo türündeyse (operatörün bırakışı kabul alanına düşer) seçilen yer rota yeriyse rota
// içidir. Rota içinde gerekçe yazılmaz (iz kısıtı), rota dışında zorunludur.
// Adımın akıştan gönderilebilen çıktısı: sonraki adımın taşınan girdisi (statüsüyle), son adımda emrin ürünü (statüsüz). Emrin ürünü yoksa null.
async function adimAkisCiktilari(db: Db, isEmriId: number, uretimEmriId: number): Promise<{ malzemeId: number; statuId: number | null }[] | null> {
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  if (emir?.malzemeNo == null) return null;
  const adimlar = [...(await adimliEmirAyrintisi(db, uretimEmriId)).isEmirleri].sort((a, b) => a.sira - b.sira);
  const sonraki = adimlar[adimlar.findIndex((a) => a.id === isEmriId) + 1];
  const sonrakiBilgi = sonraki === undefined ? null : await adimBilgisi(db, sonraki.id);
  return sonrakiBilgi === null ? [{ malzemeId: emir.malzemeNo, statuId: null }] : tasinanGirdileri(db, emir.malzemeNo, sonrakiBilgi, uretimEmriId);
}
// 4248 D6: akış hücresinin Onayla'sı için gönderilecek parça (STK-UA3): adımın çıktısı ve istasyonundaki serbest miktarı. Ekran gövdeyi
// buradan kurar; sunucu teslimde aynı çıktıyı yeniden denetler (akisTeslimiDenetle). Çıktı yoksa ya da adımın istasyonu yoksa null.
export async function akisGonderilecek(
  db: Db, a: { isEmriId: number; uretimEmriId: number }, istasyonKonumId: number | null,
): Promise<{ malzemeId: number; statuId: number | null; kaynakKonumId: number | null; serbest: string } | null> {
  const p = (await adimAkisCiktilari(db, a.isEmriId, a.uretimEmriId))?.[0];
  if (p === undefined) return null;
  const serbest = await istasyondakiSerbest(db, p.malzemeId, p.statuId, istasyonKonumId, a.uretimEmriId);
  return { malzemeId: p.malzemeId, statuId: p.statuId, kaynakKonumId: istasyonKonumId, serbest: bindenMetin(serbest) };
}
async function akisTeslimiDenetle(
  db: Db, akis: { isEmriId: number; gerekce: string | null },
  t: { uretimEmriId: number | null; malzemeId: number; statuId: number | null; hedef: number; istenenHedef: number },
): Promise<{ uretimEmriId: number; kaynakIsEmriId: number; rotaDisi: boolean; gerekce: string | null }> {
  const adim = await isEmriOzeti(db, akis.isEmriId);
  if (adim === null || t.uretimEmriId === null || adim.uretimEmriId !== t.uretimEmriId) throw dogrulama('Adım bu emrin değil.', 'akis.isEmriId');
  const beklenen = await adimAkisCiktilari(db, adim.id, t.uretimEmriId);
  if (beklenen === null) throw dogrulama('Emrin ürünü yok; akıştan teslim edilemez.', 'akis.isEmriId');
  if (!beklenen.some((p) => p.malzemeId === t.malzemeId && p.statuId === t.statuId)) throw dogrulama('Gönderilen parça bu adımın çıktısı değil.', 'akis.isEmriId');
  // 4248 R, 4338: rota içi hedef adımın Nereye'si ya da sonraki adımın girişi (seçili değilse istasyonu); fason ve son adımda yok.
  const rotaIci = (await adimRotaYerleri(db, [{ isEmriId: adim.id, uretimEmriId: t.uretimEmriId }])).get(adim.id)?.rotaIciHedefler ?? [];
  const rotaDisi = !rotaIci.includes(t.hedef) && !rotaIci.includes(t.istenenHedef);
  if (rotaDisi && akis.gerekce === null) throw dogrulama('Rota dışı yere gönderiyorsunuz; gerekçe yazın.', 'akis.gerekce');
  return { uretimEmriId: t.uretimEmriId, kaynakIsEmriId: adim.id, rotaDisi, gerekce: rotaDisi ? akis.gerekce : null };
}
const birakmaNotu = (elden: boolean): string => (elden ? 'Elden teslim, alıcı kodu okutuldu' : 'Bırakıldı, alan onayı yok');
async function teslimAlaniDenetle(db: Db, k: Kullanici, t: TeslimHam): Promise<void> {
  const hedef = (await sorgular.teslimUclari(db, [t.hedefKonumId]))[0];
  let alan: Parameters<typeof teslimAlmaEngeli>[1];
  // Kişiye (zimmet) giden teslimi yalnız o kişi alır (3613 K3); gönderenin alıp alamayacağı teslimAlmaEngeli'ndedir.
  const hedefKisiId = hedef?.tur === 'kisi' ? await sorgular.konumKisisi(db, t.hedefKonumId) : null;
  if (hedefKisiId !== null) alan = { tur: 'kisi', benimMi: hedefKisiId === k.id };
  else if (hedef?.istasyonId != null) {
    const ist = await istasyonGetir(db, hedef.istasyonId);
    alan = { tur: 'istasyon', kapsamda: kapsamdaMi(await kapsamOku(db, k.id), ist?.isMerkeziId ?? null) };
  } else alan = { tur: 'depo', depoIslemi: islemVarMi(k, 'stok.transfer') };
  const engel = teslimAlmaEngeli(t.gonderenKisiId === k.id, alan, t.aliciKisiId !== null && t.aliciKisiId !== k.id);
  if (engel) throw yetkiYok(engel);
}
// Kişiye refakat kartıyla gelen lotu kişi lot etiketiyle değil kartla alır (kullanıcı akışı 14:16): lot okutulursa kart söylenir.
export async function kartaBagliYoldakiler(db: Db, k: Kullanici, partiId: number): Promise<{ etiket: string | null; teslimNo: string; miktar: string }[]> {
  const sonuc = [];
  for (const t of await banaGelenler(db, k, await sorgular.kartliYoldakiTeslimler(db, partiId))) {
    if (!(await teslimAlabilir(db, k, t))) continue;
    const r = await sorgular.acikRefakatPartisi(db, t.uretimEmriId!, partiId);
    sonuc.push({ etiket: r === null ? null : (await refakatPartileriCevir(db, [r]))[0]!.etiket, teslimNo: t.no, miktar: bindenMetin(binde(t.miktar)) });
  }
  return sonuc;
}
export const teslimAlabilir = (db: Db, k: Kullanici, t: TeslimHam): Promise<boolean> =>
  teslimAlaniDenetle(db, k, t).then(() => true, (h: unknown) => { if (h instanceof UygulamaHatasi) return false; throw h; });
async function yoldakiTeslim(db: Db, id: number): Promise<TeslimHam> {
  const hatali = hataliTeslimininKaydi((await sorgular.teslimBul(db, id))?.kaynakKimligi ?? '');
  if (hatali !== null) await hataliTeslimleriniKilitle(db, hatali);
  const t = await sorgular.teslimBul(db, id, true);
  if (!t) throw bulunamadi('Teslim bulunamadı.');
  const engel = teslimKapanisEngeli(t.durum);
  if (engel) throw cakisma(engel);
  return t;
}
// Teslim al: alınan miktar kaynaktan hedefe transfer olarak yazılır (parti ve statü değişmez); kaynakta yetmezse onay istenir.
export async function teslimAl(db: Db, k: Kullanici, id: number, g: TeslimAlGovdesi): Promise<TeslimCevabi> {
  const t = await yoldakiTeslim(db, id);
  await teslimAlaniDenetle(db, k, t);
  if (hataliTeslimiMi(t)) return hataliTeslimAl(db, k, t, g);
  const alinan = bindenMetin(binde(g.alinan));
  const { uyari } = await teslimiKapat(db, k.id, t, alinan, g.surum, 'alinan', { onay: g.fazlaOnayi === true });
  const fazla = teslimFazlasi(t.miktar, alinan);
  const o = await malzemeOzeti(db, t.malzemeId);
  const alan = (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
  await bildirimGonder(db, {
    tur: 'stok.teslim-alindi', kayitNo: t.no, baslik: `${t.no}: ${malzemeAdi(o)} teslim alındı`.slice(0, 200),
    metin: `${miktarMetni(alinan, o)} alındı${binde(alinan) === binde(t.miktar) ? '' : ` (gönderilen ${bindenMetin(binde(t.miktar))})`}${alan ? `, alan ${alan}` : ''}.${fazla === null ? '' : ` Fazla ${fazla} gönderilen yerden düşüldü.`}`,
    kisiler: [t.gonderenKisiId], haric: k.id, kaynakKimlik: t.no,
  });
  const cevap = await teslimOku(db, id);
  return uyari === null ? cevap : { ...cevap, uyari };
}
// fazla: yalnız Teslim al (4404 k1); öteki kapanışlar gönderilenden fazlasını almaz.
export async function teslimiKapat(db: Db, kisiId: number, t: TeslimHam, miktar: string, surum: number, alan: string, fazla?: { onay: boolean }): Promise<{ uyari: string | null }> {
  const id = t.id, uyarilar: string[] = [];
  let gelenReddi: GelenReddi = [];
  await korumali(async () => {
    const alanlar = await teslimdenAlanKollariKilitle(db, t);
    if (t.kaliteDurumu === 'serbest') gelenReddi = await gelenReddiHazirla(db, kisiId, alanlar.kendi, t);
    // 4620 D4 (T4): lotun teslimi lot satırını bakiyeden önce kilitler (Risk D4 koşul B).
    const lot = await lotuKilitle(db, t.partiId);
    const hazirlik = lot === null ? null : await hazirlikIstekleriniKilitle(db, t.partiId, t.kaynakKonumId);
    const istek = t.istekId === null ? null : await sorgular.istekBul(db, t.istekId, true);
    const fazlaNotu = istek === null ? null : istenenFazlaNotu(istek.miktar, miktar);
    const q = t.kaliteDurumu;
    const eksi = await eksiKapanisiHazirla(db, t, alanlar, async (kol) => (await adimGirdiPayi(db, kol.adimEmriId, kol.isEmriId, 1) ?? []).some((x) => x.malzemeId === t.malzemeId && x.statuId === t.statuId));
    const kardesler = eksi === null ? [] : await kardesLotlar(db, t);
    await siraliKilitle(db, ...[t.partiId, ...kardesler].flatMap((partiId) => [
      ...eksiKapanisiKilitleri({ ...t, partiId }, eksi), { malzemeId: t.malzemeId, konumId: t.kaynakKonumId, partiId, statuId: t.statuId, kaliteDurumu: q },
    ]),
      { malzemeId: t.malzemeId, konumId: t.hedefKonumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: q });
    // 4580: itiraz iadesi alınınca hedef satırın etiketli payı geri açılır; eşzamanlı etiket basımı payı eksik okumasın diye satır kilitlenir.
    if (t.uretimEmriId !== null && t.kaynakKimligi.startsWith('itiraz:')) {
      await sorgular.uretimEtiketiSatiriniKilitle(db, { konumId: t.hedefKonumId, malzemeId: t.malzemeId, partiId: t.partiId, statuId: t.statuId, uretimEmriId: t.uretimEmriId });
    }
    const b = await sorgular.bakiyeKilitle(db, t.malzemeId, t.kaynakKonumId, t.partiId, t.statuId, q);
    // Kaynak bakiye satırı kilitli: aynı yerden eşzamanlı fazla alım ya da yeni gönderim serbest payı birlikte okuyamaz.
    const fazlaVar = fazla !== undefined && binde(miktar) > binde(t.miktar);
    const yolda = fazlaVar ? await sorgular.yoldaAyrilan(db, t.malzemeId, t.kaynakKonumId, t.partiId, t.statuId, q) : null;
    if (fazlaVar && t.uretimEmriId !== null && t.statuId === null) await kapaliIsFazlaAlmaz(db, t, binde(miktar));
    const ortulu = t.uretimEmriId !== null && t.partiId === null && q === 'serbest' && !fazlaVar && binde(miktar) > binde(b?.miktar ?? '0');
    const duran = ortulu ? bindenMetin(await lotsuzdaDuran(db, { malzemeId: t.malzemeId, konumId: t.kaynakKonumId, statuId: t.statuId }, t.uretimEmriId!, binde(b?.miktar ?? '0'))) : b?.miktar ?? '0';
    const sayilan = await yoldaykenSayilaniKapat(db, t, binde(miktar));
    const engel = teslimAlimMiktariEngeli(t.miktar, miktar, bindenMetin(binde(duran) + sayilan), fazla && yolda !== null ? { yolda, onay: fazla.onay } : undefined);
    const fazlaPay = teslimFazlasi(t.miktar, miktar);
    if (engel !== null) throw dogrulama(alan === 'miktar' ? `Kaynakta yeterli stok yok (mevcut ${bindenMetin(binde(b?.miktar ?? '0'))}).` : engel, alan);
    const hareketId = await sorgular.hareketYaz(db, hareket({
      tur: 'transfer', malzemeId: t.malzemeId, miktar, kisiId, partiId: t.partiId, partiSecimi: t.partiId === null ? null : 'kisi',
      kaynakKonumId: t.kaynakKonumId, hedefKonumId: t.hedefKonumId, onayliEksi: false, uretimEmriId: t.uretimEmriId, kaynakStatuId: t.statuId, hedefStatuId: t.statuId,
      kaynakKaliteDurumu: q, hedefKaliteDurumu: q, aciklama: [`Teslim ${t.no}`, fazlaNotu, fazlaPay === null ? null : `fazla ${fazlaPay}`].filter((x) => x !== null).join(' · '),
    }));
    await bakiyeDegistir(db, { malzemeId: t.malzemeId, konumId: t.kaynakKonumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: q, fark: -binde(miktar) });
    await bakiyeDegistir(db, { malzemeId: t.malzemeId, konumId: t.hedefKonumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: q, fark: binde(miktar), ilkGiris: b?.ilkGiris ?? null });
    await surumluGuncelle({
      guncelle: () => sorgular.teslimKapat(db, id, surum, { durum: 'teslim', alinan: miktar, redNedeni: null, hareketId, kisiId }),
      varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
    });
    const lotuyla = eksi === null ? new Set<number>() : await lotuylaAlacaklar(db, t);
    if (eksi !== null) await eksiyiKapat(db, kisiId, { ...t, uyarilar }, binde(miktar), eksi.filter((x) => !lotuyla.has(x.birim.id)), kardesler);
    // Hedefe yalnız alınan girmiştir; sayılanın fazlası kaynakta işin kendi eksisi kalır, gelecek parçasıyla kapanır.
    if (sayilan > 0n) await alinandanYerineKoy(db, kisiId, t, sayilan < binde(miktar) ? sayilan : binde(miktar));
    if (istek) await istegiTeslimlerleKapat(db, kisiId, istek);
    await hazirlikIstekleriniKapat(db, kisiId, hazirlik);
  });
  await yoldaGoreviniKapat(db, t);
  // 5208: eksik alınan lotlu teslimin kaynakta kalanı boşta kalır.
  const kapanabilir = t.partiId === null ? t.statuId !== null : binde(miktar) < binde(t.miktar);
  if (kapanabilir && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, kisiId, t.uretimEmriId, t.malzemeId);
  await yoldaykenSayilanBekleyeniKapat(db, kisiId, t, binde(miktar));
  await gelenReddiniYaz(db, gelenReddi);
  if (t.uretimEmriId !== null) {
    await sayimdanSonraHurdayiDus(db, kisiId, t.uretimEmriId);
    await eksiKapandiysaAdetYaz(db, t.uretimEmriId);
  }
  await lotunPaylariniAyir(db, kisiId, [t.partiId]);
  return { uyari: uyarilar.length === 0 ? null : uyarilar.join(' ') };
}
// İstek, teslimlerinin sonuncusu kapanınca alınanların toplamıyla kapanır; kalanı yeni istek olur. Tek teslimde bu o teslimin alınanıdır;
// bölünen teslimde (1229 a) parçalar ayrı alınır, yolda parça kaldıkça istek açık kalır. Hiçbir parça alınmadıysa istek açık kalır
// (yeniden gönderilir). İstek bu arada iptal edildiyse teslim yine geçerlidir; istek olduğu gibi kalır.
async function istegiTeslimlerleKapat(db: Db, kisiId: number, istek: IstekHam): Promise<void> {
  const t = await sorgular.istegeTeslimler(db, istek.id);
  if (binde(t.yolda) > 0n || binde(t.alinan) <= 0n || istekGecisEngeli(istek.durum, 'teslim') !== null) return;
  const karsilanan = bindenMetin(binde(t.alinan));
  await sorgular.istekGecir(db, istek.id, istek.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.teslim, durum: 'teslim', karsilanan, kapatanKisiId: kisiId });
  await kalaniAc(db, istek, karsilanan);
}
// Reddedilen ya da iptal edilen teslim bölünen isteğin son yoldaki parçasıysa istek alınan parçalarla kapanır.
export async function istegiYenidenDene(db: Db, kisiId: number, istekId: number | null): Promise<void> {
  const istek = istekId === null ? null : await sorgular.istekBul(db, istekId, true);
  if (istek) await istegiTeslimlerleKapat(db, kisiId, istek);
}
// Kapanmış işin eksisi için açılan kart, malzeme gitmeyince boşta kalmasın (5060). İşin eskiden açık kartı durur.
async function kapaliIsinKartiniKapat(db: Db, kisiId: number, t: TeslimHam): Promise<void> {
  if (t.uretimEmriId === null || t.partiId === null || t.statuId !== null) return;
  const durum = (await emirDurumlari(db, [t.uretimEmriId])).get(t.uretimEmriId) ?? '';
  if (!(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durum)) await sorgular.teslimsizKartiKapat(db, t.uretimEmriId, t.partiId, kisiId);
}
// Alınmadan kapanan teslim kaynağında kalır. Hatalı parça kararını bekler: isteği, kartı ve kapatacağı eksisi yoktur.
async function geriDonenTeslim(db: Db, kisiId: number, t: TeslimHam, k: { durum: 'red' | 'iptal'; redNedeni: string | null }): Promise<void> {
  await yoldaGoreviniKapat(db, t);
  if (hataliTeslimiMi(t)) return hataliKardesleriKapat(db, t, { ...k, kisiId });
  await istegiYenidenDene(db, kisiId, t.istekId);
  await kapaliIsinKartiniKapat(db, kisiId, t);
  // 5208: parça yoldayken sayılan adımın eksisi, geri dönen lotlu parçayla kapanır. Lotsuz ürün geri dönünce kapanmaz: ürün ilerleyince kapanır (4748).
  if (t.partiId !== null && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, kisiId, t.uretimEmriId, t.malzemeId);
  if (t.uretimEmriId !== null) await sayimdanSonraHurdayiDus(db, kisiId, t.uretimEmriId);
  await lotunPaylariniAyir(db, kisiId, [t.partiId]);
}
export async function teslimReddet(db: Db, k: Kullanici, id: number, g: TeslimReddetGovdesi): Promise<TeslimCevabi> {
  const t = await yoldakiTeslim(db, id);
  await teslimAlaniDenetle(db, k, t);
  await lotuKilitle(db, t.partiId);
  await surumluGuncelle({
    guncelle: () => sorgular.teslimKapat(db, id, g.surum, { durum: 'red', alinan: null, redNedeni: g.neden, hareketId: null, kisiId: k.id }),
    varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
  });
  await geriDonenTeslim(db, k.id, t, { durum: 'red', redNedeni: g.neden });
  const o = await malzemeOzeti(db, t.malzemeId);
  await bildirimGonder(db, {
    tur: 'stok.teslim-reddedildi', kayitNo: t.no, baslik: `${t.no}: ${malzemeAdi(o)} reddedildi`.slice(0, 200),
    metin: `${miktarMetni(t.miktar, o)} alınmadı, malzeme kaynakta kalır. Neden: ${g.neden}`,
    kisiler: [t.gonderenKisiId], haric: k.id, kaynakKimlik: t.no,
  });
  return teslimOku(db, id);
}
export async function teslimIptal(db: Db, k: Kullanici, id: number, g: { surum: number }): Promise<TeslimCevabi> {
  const t = await yoldakiTeslim(db, id);
  if (t.gonderenKisiId !== k.id) throw yetkiYok('Teslimi yalnız gönderen iptal eder.');
  await lotuKilitle(db, t.partiId);
  await surumluGuncelle({
    guncelle: () => sorgular.teslimKapat(db, id, g.surum, { durum: 'iptal', alinan: null, redNedeni: null, hareketId: null, kisiId: k.id }),
    varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
  });
  await geriDonenTeslim(db, k.id, t, { durum: 'iptal', redNedeni: null });
  return teslimOku(db, id);
}
const GERI_ALINDI = 'Bırakan geri aldı';
// Bırakılan parçanın teslimi kapanmıştır; geri alma ters yönde ikinci teslim yazar, ilk kayıt durur. İtiraz iadesiyle aynı bağı kullanır:
// etiketin yeniden basılacak payı da aynı yoldan açılır.
export async function birakilaniGeriAl(db: Db, k: Kullanici, id: number, g: { surum: number }): Promise<TeslimCevabi> {
  const t = await sorgular.teslimBul(db, id, true);
  if (!t) throw bulunamadi('Teslim bulunamadı.');
  if (t.gonderenKisiId !== k.id) throw yetkiYok('Bırakılanı yalnız bırakan geri alır.');
  const uclar = await sorgular.teslimUclari(db, [t.kaynakKonumId, t.hedefKonumId]);
  const istasyonu = (konumId: number): number | null => uclar.find((u) => u.konumId === konumId)?.istasyonId ?? null;
  const engel = birakmaGeriAlEngeli(t, { kaynakIstasyonId: istasyonu(t.kaynakKonumId), hedefIstasyonId: istasyonu(t.hedefKonumId) }, Date.now());
  if (engel) throw cakisma(engel);
  await surumluGuncelle({
    guncelle: () => sorgular.itirazYaz(db, id, g.surum, { neden: GERI_ALINDI, kisiId: k.id }),
    varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
  });
  const miktar = t.alinan ?? t.miktar;
  await emriStoktanOnceKilitle(db, t.uretimEmriId);
  const iadeId = await korumali(async () => {
    // Raf, sevk ya da başka taşıma parçayı götürdüyse istasyona hayali stok dönmez.
    await serbestDenetle(db, t.malzemeId, t.hedefKonumId, t.partiId, t.statuId, miktar, 'taşınamaz', { hedefKonumId: t.kaynakKonumId }, t.kaliteDurumu, t.uretimEmriId);
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi: `itiraz:${t.id}`, malzemeId: t.malzemeId, miktar, partiId: t.partiId, statuId: t.statuId,
      kaliteDurumu: t.kaliteDurumu, kaynakKonumId: t.hedefKonumId, hedefKonumId: t.kaynakKonumId, uretimEmriId: t.uretimEmriId, istekId: null,
      aciklama: `${GERI_ALINDI} · ${t.no}`, gonderenKisiId: k.id,
    });
  });
  if (iadeId === null) throw cakisma('Bu bırakma geri alınmış ya da itiraz edilmiş.');
  await sorgular.iadeBagla(db, t.id, iadeId);
  const iade = (await sorgular.teslimBul(db, iadeId, true))!;
  await teslimiKapat(db, k.id, iade, bindenMetin(binde(iade.miktar)), iade.surum, 'miktar');
  return teslimOku(db, id);
}
