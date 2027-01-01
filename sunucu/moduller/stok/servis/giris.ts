import { type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz, onayGerekli } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type {
  AcikSiparisSatirlariCevabi, FasonFazlasiKalemi, KabulAsimi, KaliteDurumu, HareketCevabi, MalKabulAyrintiCevabi, MalKabulCevabi, MalKabulDuzeltKomutu, MalKabulKomutu, MalKabullerListesi, MalKabulOzeti, MalzemeOzetiCevabi, UretimGirisiKomutu,
} from '#paylasilan/sozlesme/stok.ts';
import { belgeAcVeBagla, kaydaBagla } from '../../belge-merkezi/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { gkkGerekenKartlar, malzemeBirimDonusumleri, malzemeKullanilabilirMi, malzemeMaliyetBilgileri, malzemeOzeti, malzemeOzetleri, sktTakipliKartlar } from '../../malzemeler/disari.ts';
import { siparisSatirlari, siparisSatirlarininEmri, siparisSatirlarininRezerveSecimi, onaylananFazlalariYaz, siparisNetTeslimleri, stokBirimiBasinaKg, siparisTeslimleriniKilitle, teslimDuzeltmesiniBitir, teslimIsle, teslimleriGeriAl, type TeslimDuzeltmesi, type SiparisSatiri as SiparisSatiriOkuma } from '../../satin-alma/disari.ts';
import { almaIsleriniKapat, almaIsleriniKilitle, aracKunyesi, depoKabulunuGeriAl, emirsizKabulKalemleri, emirsizKabulKaydiYaz, getirenAraciDenetle, satirlarinKabulleri, type AlmaKilidi, type AlmaSuzgeci } from '../../sevkiyat/disari.ts';
import { projeAdlari } from '../../projeler/disari.ts';
import { donmemisParcaHali, fasonEmirleriniKilitle, fasonFazlaBildirimleri, fasonParcaHalleri, fasonYoluOku, ihtiyaciBitenEmirler, isEmriOzeti, uretimEmriOzeti, emirDugumleri, emirlerinProjeleri, isEmriOzetleri, kapanisSonuclari } from '../../uretim-emirleri/disari.ts';
import {
  binde, bindenMetin, partiDenetimi, partiEtiketi, partiGereksinimi, stoklanirMi, siparisBagiEngeli, siparisMalzemeEngeli, malKabulSatirTuru, farkliKartOnayiGerekir, fasonDonusKonumuEngeli,
  karantinaYokIletisi, gkkGirisKonumuEngeli, malKabulKonumuEngeli, uretimGirisiEngeli, uretimGirisiDurumEngeli, uretimGirisiHedefi,
  rezerveSecimi, uretimGirisiKartEngeli, uretimGirisiKesirEngeli, sktGirisEngeli, revizyonUyusmuyor, girisKontrolundenGecer, iadeSatiriEngeli, HEDEF_RAF_YALNIZ_GKK, RAFA_HEDEF_GECERSIZ, rafaHedefOlurMu,
  KALITE_DURUMU_ADI, kaliteDokumu, elleDonusPaylari, ELLE_DONUS_ETIKETE_BAKIN, EMIRSIZ_DONUS_BAGI_KOPMAZ, EMIRSIZ_DONUS_MIKTARI, GETIREN_ARACI_BIZDEN, GETIREN_TURU, yenidenGirisUyarisi,
} from '../kurallar.ts';
import { donusBaglanmadi, FIRMASIZ_DONUS_TABLODAN, FASON_DONUS_HEPSI_DONDU, FASON_ISI_SIPARISTEN_FARKLI, fasonTeslimMiktari, islenenPayi, malKabulDonusumu, sevkAdediBinde, siparisBagiBirimYok, siparisBirimineCevir, type KartDonusumBilgisi, type MalzemeTuru } from '../kurallar.ts';
import { bagsizSatirlar, miktarOnaylandi, olagandisiMiktarlar } from '../olagandisi-miktar-kurallar.ts';
import { asimOnaylandi, kabulAsimiIletisi, kabulAsimlari, lotAnahtari, sadeMiktar, type DuzeltilenKabul, type KabulTeslimi } from '../kabul-asimi-kurallar.ts';
import { girmeyenBitmis } from '../devreye-girmeyen.ts';
import * as sorgular from '../sorgular.ts';
import { malzemeSorusu, malzemeyiSor, type SorulacakIs } from './fason-malzemesi.ts';
import { dogrudanSevkCikisi, dogrudanSevkHedefiniDenetle, fasonIsindenDonus, sevkKalemiKabulu } from './dis-akis.ts';
import { emirsizDonusBagi, emirsizDonusuYaz, firmadakiPaylar, type DonusBagi } from './emirsiz-fason.ts';
import { ilerleyinceEksiyiKapat } from './eksi-kapat.ts';
import { kaynakPartisi, dusumDenetle, kaliteDegistir, partiKaliteDurumuYap, karantinadanBirak, tersCevir } from './hareket.ts';
import { donusuKalitesiyleGeriVer, firmadaKalanUyarilari, kararliLotuKoru, type FirmayaVerilen } from './kabul-kalite.ts';
import { tersFarklari, yoldakiniKoru, yoldakiniSondaKoru } from './yoldaki.ts';
import { belgeNo, partiBulVeyaAc, yururluktekiRevizyonlar, korumali, adlar, emirNoDe, emirNoHaritasi, aktifKonum, varsayilanKonum, malKabulAlani, kabulKonumu, bakiyeDegistir, siraliKilitle, hareket } from './ortak.ts';
import { girisKontrolundenBirak, malKabulKaydi, tutmaDonusumunuYaz, tutmaHareketiniYaz } from './tutan.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { isFazlaOzetleri, malKabulDuzeltmeEngeli, siparisFazlaOzetleri } from './fazla.ts';
import { fasonDonusleriniKilitle, fasonDonusuEkle, fasonFazlalariniSonuclandir, type FasonDonusleri } from './fason-fazlasi.ts';
import { karantinaEksigiNedeni } from './depo.ts';
import { malzemeOzetiOku } from './malzeme.ts';
import { partiBelgeleri } from './pano.ts';
import { yenidenGirenler, type YenidenGirenler } from './yeniden-giris.ts';
import { siparisFasonIsleri } from './siparis-fason-isi.ts';
import { emirVarDenetle, bekleyenlereDagit, rezerveFisiAc, type RezerveFisi } from './uretim.ts';
import { type IadeSatiri, iadeDuzeltmesiniBildir, iadeMusterisiniDenetle, iadeSatiriniDenetle, iadeSatirlari, iadeSevkNolari, iadeSevkleriniKilitle, iadeSikayetBaglari, iadeUygunsuzluklariniAc } from './musteri-iadesi.ts';
import { iadeDuzeltmesiniTasi, iadeKabuluBildir, iadeKalemleriniKilitle, musteriyeGeriGonder, satirlarinIadeleri } from './iade-siparisi.ts';
import { baslangicAyrintisi } from './baslangic.ts';
import { fasonAcikKaldi, fasonDonusunuIsle } from './fason-gkk.ts';
import { malzemesizIsleriKilitle } from './malzemesiz-fason.ts';
import { belgeninSahibi, donenMalUyarisi, girdiMaliUyarisi } from './musteri-mali.ts';
import { duzeltilenSahip, girenSahibiYaz, kabulSahibi, partininSahibi, type SatirSahibi } from './parti-sahibi.ts';
import { gkkBekliyorBildir, gkkGoreviniKapat, gkkLotuBitti, malKabulBildir, type GirenSatir } from './gkk-bildirimi.ts';

// ---- Mal kabul (DEP-10, DEP-20, DEP-38, DEP-39) ---------------------------------------------------------------------------------
// Denetim eki komutta bir kez yazılır: satırların sertifika bağları burada toplanır, komut sonunda tek ek olur.
type DenetimDefteri = DenetimSecimi[];
async function malKabulSatirlariniYaz(
  db: Db, malKabulId: number, tur: string, satirlar: MalKabulKomutu['satirlar'], k: Kullanici, eksiOnay: boolean, denetim: DenetimDefteri, girenler: GirenSatir[] = [],
  oncedenKabul: ReadonlySet<string> | null = null, teslimler: KabulTeslimi[] = [], uyarilar: string[] = [], duzeltme: TeslimDuzeltmesi | null = null, donus?: { an: string },
  musteriFirmaId: number | null = null, oncekiDonusler: number[] = [], donusKaliteleri: ReadonlyMap<number, KaliteDurumu> = new Map(), yenidenGiren: YenidenGirenler = new Map(), sahibi: SatirSahibi = () => null,
  eskiSiparissiz: ReadonlyMap<number, bigint> = new Map(),
): Promise<{ idler: number[]; fasonFazlalari: FasonFazlasiKalemi[] }> {
  const kisiId = k.id;
  if (tur === 'iade') await iadeSevkleriniKilitle(db, satirlar);
  // Fason dönüşü emri kilitler: birden çok işin dönüşü tek belgedeyse emirler satır sırasıyla değil, baştan kimlik sırasıyla kilitlenir.
  const fasonIsleri = satirlar.flatMap((s) => (s.fasonIsi === undefined ? [] : [Number(s.fasonIsi.isEmriId)]));
  await malzemesizIsleriKilitle(db, fasonIsleri);
  await fasonEmirleriniKilitle(db, fasonIsleri);
  // 4604 D4 (kart S3 a): yazılacak satırı olan her mal kabul (satın alma, fason dönüşü, iade, düzeltme) haritadaki alanı ister; satırda
  // konum seçilmiş olsa da. Satırsız düzeltme (belgeyi iptal) istemez.
  const kabul = satirlar.some((s) => binde(s.miktar) !== 0n || (s.fasonIsi?.hasarAdet ?? 0) > 0) ? await malKabulAlani(db) : null;
  const idler: number[] = [];
  const donusler: FasonDonusleri = new Map();
  const malzemeIsleri: SorulacakIs[] = [];
  await fasonDonusleriniKilitle(db, satirlar);
  // Kalitesi karışık fason dönüşü (4731) kalite başına bir satıra bölünür; alan adı gövdedeki satırındır.
  const sirada: { s: MalKabulKomutu['satirlar'][number]; alan: string; satir: number; pay: KaliteDurumu | null }[] = satirlar.map((s, i) => ({ s, alan: `satirlar.${String(i)}`, satir: i, pay: donusKaliteleri.get(i) ?? null }));
  for (let i = 0; i < sirada.length; i += 1) {
    const { s, alan, satir, pay } = sirada[i]!;
    // Düzeltmede sıfır miktarlı satır o kalemin hiç gelmediğidir: yazılmaz (yalnız düzeltme gövdesi sıfıra izin verir).
    // 5526: yalnız hasarlı dönen fason işinin satırı sıfır miktarla gelir.
    if (binde(s.miktar) === 0n && !(s.fasonIsi !== undefined && (s.fasonIsi.hasarAdet ?? 0) > 0)) continue;
    const malzemeId = Number(s.malzemeId);
    const o = await malzemeOzeti(db, malzemeId);
    if (!o) throw dogrulama('Malzeme kartı bulunamadı.', `${alan}.malzemeId`);
    if (!(await malzemeKullanilabilirMi(db, malzemeId))) throw gecersiz(`${o.ad ?? o.kod}: kart kullanılabilir değil; mal kabul yapılamaz.`);
    // 4731: firmada bekleyen gönderimin dönüşü. Gönderim sipariş satırına bağlıysa teslim o satıradır; satır, sipariş okunmadan önce belli olur.
    const donusBagi = await emirsizDonusBagi(db, s, bindenMetin(binde(s.miktar)), alan, oncekiDonusler);
    const siparisSatirId = s.siparisSatirId === undefined ? donusBagi?.donus.siparisSatiriId ?? null : Number(s.siparisSatirId);
    const bagEngeli = siparisBagiEngeli(tur, siparisSatirId, s.fasonIsi !== undefined, donusBagi !== null);
    if (bagEngeli) throw dogrulama(bagEngeli, `${alan}.siparisSatirId`);
    const [ss] = siparisSatirId === null ? [] : await siparisSatirlari(db, [siparisSatirId]);
    const siparisKarti = ss?.malzemeNo == null ? null : await malzemeOzeti(db, ss.malzemeNo);
    const satirTuru = malKabulSatirTuru({
      malzemeTuru: o.tur, siparisMalzemeTuru: siparisKarti?.tur ?? null, siparisVar: siparisSatirId !== null, fasonVar: s.fason !== undefined || s.fasonIsi !== undefined, fasonIsiVar: s.fasonIsi !== undefined, emirsizDonusVar: donusBagi !== null,
      konumVar: s.konumId !== undefined, partiVar: s.partiId !== undefined || !!(s.parti && (s.parti.tedarikciPartiNo || s.parti.dokumNo || s.parti.sertifikaNo)),
    });
    if ('hata' in satirTuru) throw dogrulama(`${o.ad ?? o.kod}: ${satirTuru.hata}`, `${alan}.${satirTuru.alan}`);
    if (satirTuru.tur === 'fason' && ss && farkliKartOnayiGerekir({
      siparisinParcasi: ss.uygulananMalzemeNo, donenKart: malzemeId, onay: s.farkliKartOnayi === true, oncedenKabulEdildi: oncedenKabul?.has(kabulAnahtari(siparisSatirId!, malzemeId)) ?? false,
    })) {
      // Düzeltme formunda onay düğmesi yoktur; ileti depocuyu var olan yola yönlendirir (null: düzeltme değil).
      throw dogrulama(oncedenKabul === null
        ? `${o.ad ?? o.kod}: siparişin işlediği parçadan farklı kart dönüyor; "Farklı kartla kabul et" onayı olmadan kabul edilmez.`
        : `${o.ad ?? o.kod}: düzeltmede siparişin işlediği parçadan farklı başka bir karta geçilemez; belgeyi satırsız düzeltip (iptal) mal kabulde "Farklı kartla kabul et" ile yeniden alın.`, `${alan}.farkliKartOnayi`);
    }
    // Fasonda satırın kartı dönen malzemedir; sipariş hizmet kartınadır (KD-009 karşılaştırması stok ve saf hizmet satırında).
    if (satirTuru.tur !== 'fason' && ss) {
      const malzemeEngeli = siparisMalzemeEngeli(malzemeId, ss.malzemeNo);
      if (malzemeEngeli) throw dogrulama(malzemeEngeli, `${alan}.siparisSatirId`);
    }
    const teslimIle = async (t: { miktar: string; stokMiktar?: string }, malKabulSatirId: number, sayilan: string, cevrildi: boolean) => {
      await teslimIsle(db, k, { siparisSatirId: siparisSatirId!, ...t, malKabulSatirId }, duzeltme);
      if (!ss) return;
      const lot = s.partiId === undefined ? s.parti : (await sorgular.partiKimlikleri(db, [Number(s.partiId)]))[0];
      teslimler.push({ siparisSatirId: ss.id, siparisNo: ss.siparisNo || null, kalemAdi: ss.kalemAdi, birim: ss.birim, siparis: ss.miktar, miktar: t.miktar, sayilan, lot: lotAnahtari(lot), cevrildi });
    };
    if (s.hedefKonumId !== undefined && satirTuru.tur !== 'stok') throw dogrulama(HEDEF_RAF_YALNIZ_GKK, `${alan}.hedefKonumId`);
    const miktar = bindenMetin(binde(s.miktar));
    if (satirTuru.tur === 'hizmet') {
      if (s.sertifika) throw dogrulama(SERTIFIKA_PARTISIZ, `${alan}.sertifika`);
      const satirId = await korumali(() => sorgular.malKabulSatiriYaz(db, { malKabulId, sira: i + 1, malzemeId, miktar, partiId: null, konumId: null, hareketId: null, siparisSatirId, fasonCikisHareketId: null }));
      const t = ss ? await teslimMiktari(db, ss, malzemeId, miktar, s.siparisMiktari, alan, o.ad ?? o.kod ?? '') : { miktar };
      await teslimIle(t, satirId, miktar, s.siparisMiktari === undefined);
      await sevkKalemiKabulu(db, kisiId, s, alan, satirId, undefined, eskiSiparissiz);
      continue;
    }
    if (s.fasonIsi !== undefined) {
      if (s.fason !== undefined) throw dogrulama('Fason işinden dönüşte giden kart ayrıca seçilmez; giden, işin parçasıdır.', `${alan}.fason`);
      if (s.partiId !== undefined || s.parti || s.ambalaj || s.sertifika) throw dogrulama('Fason işinden dönen parça emrin parçasıdır; parti, ambalaj ve sertifika girilmez.', `${alan}.parti`);
      // 3990: dönüş, işe bağlı hizmet sipariş satırına yalnız kendi işiyle yazılır; başka işin dönüşü bu siparişe teslim sayılmaz.
      if (ss?.isEmriId != null && ss.isEmriId !== Number(s.fasonIsi.isEmriId)) throw dogrulama(FASON_ISI_SIPARISTEN_FARKLI, `${alan}.fasonIsi.isEmriId`);
      // 3708: kaynağında muayeneli fasonda dönüş karantinasız girer (yalnız adet ve hasar kontrolü); konum verilmezse Kabul konumudur.
      const isOzeti = await isEmriOzeti(db, Number(s.fasonIsi.isEmriId));
      const yol = isOzeti ? await fasonYoluOku(db, isOzeti.uretimEmriId, Number(s.fasonIsi.isEmriId)) : null;
      const karantinasiz = yol?.malKabul === 'adet-hasar';
      const konumId = s.konumId !== undefined ? Number(s.konumId) : karantinasiz ? kabul! : await sorgular.ilkKarantinaKonumu(db);
      if (konumId === null) throw dogrulama(karantinaYokIletisi(await karantinaEksigiNedeni(db), 'fason'), `${alan}.konumId`);
      const konum = await aktifKonum(db, konumId, `${alan}.konumId`);
      const konumEngeli = karantinasiz ? malKabulKonumuEngeli(konum.tur) : fasonDonusKonumuEngeli(konum.tur);
      if (konumEngeli) throw dogrulama(konumEngeli, `${alan}.konumId`);
      // 4298 (D4 f): doğrudan sevkte giriş ve sonraki firmaya çıkış aynı işlemdedir; hedef girişten önce denetlenir.
      const dogrudan = s.fasonIsi.dogrudanSevk === true ? await dogrudanSevkHedefiniDenetle(db, Number(s.fasonIsi.isEmriId), alan) : null;
      const onceki = donusler.get(Number(s.fasonIsi.isEmriId));
      const soru = malzemeSorusu(s.fasonIsi.malzemeler);
      const giren = await korumali(() => fasonIsindenDonus(db, kisiId, {
        isEmriId: Number(s.fasonIsi!.isEmriId), malzemeId, adet: binde(s.miktar), konumId, alan, ...(s.fasonIsi!.hasarAdet === undefined ? {} : { hasarAdet: s.fasonIsi!.hasarAdet }), ...(s.fasonIsi!.retAdet === undefined ? {} : { retAdet: s.fasonIsi!.retAdet }),
        ...(dogrudan === null ? {} : { dogrudanSevk: true }), ...(onceki === undefined ? {} : { onceki }), ...(donus === undefined ? {} : { tam: donus }), soru,
      }));
      malzemeIsleri.push({ satir, isEmriId: Number(s.fasonIsi.isEmriId), adet: giren.pay.islenen + (s.fasonIsi.hasarAdet ?? 0), soru });
      const toplam = fasonDonusuEkle(donusler, satir, s.fasonIsi, { firmada: giren.firmada, girilen: Number(binde(s.miktar) / 1000n), pay: giren.pay });
      // Belgede aynı işin önceki satırı firmadakini bitirdi: bu satır stok yazmaz, adedi fazla olarak sorulur.
      if (giren.hareketId === null) {
        uyarilar.push(...giren.uyarilar);
        if (s.sevkKalemiId !== undefined) throw dogrulama(FASON_DONUS_HEPSI_DONDU, `${alan}.fasonIsi`);
        continue;
      }
      const hareketId = giren.hareketId;
      uyarilar.push(...giren.uyarilar);
      // Dönüş, operasyonun malzemesini de düşürür: sayımdaki gibi yazılır, başka müşterinin malıysa söylenir.
      const girdiMali = isOzeti === null ? null : await girdiMaliUyarisi(db, isOzeti.uretimEmriId, Number(s.fasonIsi.isEmriId));
      if (girdiMali !== null && !uyarilar.includes(girdiMali)) uyarilar.push(girdiMali);
      if (dogrudan !== null && giren.saglam > 0n) await korumali(() => dogrudanSevkCikisi(db, kisiId, { ...dogrudan, adet: giren.saglam, konumId }));
      // 4828: sipariş birimindeki karşılığı bilinmeyen dönüş yine yazılır (parça geldi) ama siparişe bağlanmaz; satır bağ bekleyenlere düşer.
      // Yazılan sipariş miktarı girilen adedindir; işlenmeyen kısmı teslime girmez.
      // 5526: muayenede ret edilen parça teslime girmez; ayrılmadan önce hasarlı yazılıyordu ve yine girmiyordu.
      const teslimAdedi = giren.retAyri ? giren.saglam : giren.adet;
      const verilen = islenenPayi(s.siparisMiktari, teslimAdedi, binde(s.miktar));
      const teslim = siparisSatirId === null || teslimAdedi === 0n ? null
        : await fasonTeslimi(db, ss?.birim ?? 'adet', malzemeId, { adet: teslimAdedi, miktar: teslimAdedi === giren.adet ? giren.miktar : giren.miktar * teslimAdedi / giren.adet }, verilen, `${alan}.siparisMiktari`);
      const bagliSatir = teslim !== null && 'eksik' in teslim ? null : siparisSatirId;
      if (teslim !== null && 'eksik' in teslim) uyarilar.push(donusBaglanmadi(o.ad ?? o.kod ?? '', teslim.eksik));
      const satirId = await korumali(() => sorgular.malKabulSatiriYaz(db, { malKabulId, sira: i + 1, malzemeId, miktar: bindenMetin(giren.miktar), partiId: null, konumId, hareketId, siparisSatirId: bagliSatir, fasonCikisHareketId: null, fasonIsEmriId: Number(s.fasonIsi!.isEmriId) }));
      toplam.malKabulSatirId = satirId;
      idler.push(hareketId);
      if (bagliSatir !== null && teslim !== null && !('eksik' in teslim)) await teslimIle(teslim, satirId, teslim.stokMiktar, verilen === undefined || verilen !== s.siparisMiktari);
      await sevkKalemiKabulu(db, kisiId, s, alan, satirId, giren.adet);
      if (giren.saglam < giren.adet || karantinasiz) {
        const acikKaldi = await korumali(() => fasonDonusunuIsle(db, kisiId, Number(s.fasonIsi!.isEmriId)));
        if (acikKaldi !== null) uyarilar.push(fasonAcikKaldi(acikKaldi));
      }
      if (giren.lotsuzKart !== null) await ilerleyinceEksiyiKapat(db, kisiId, isOzeti!.uretimEmriId, giren.lotsuzKart);
      continue;
    }
    const fason = satirTuru.tur === 'fason' ? donusBagi?.giden ?? await fasonGideni(db, s.fason!, miktar, `${alan}.fason`, true) : null;
    if (donusBagi !== null && !donusBagi.miktarVerildi && (await malzemeOzeti(db, donusBagi.giden.malzemeId))?.birim !== o.birim) {
      throw dogrulama('Giden ve dönen malzemenin birimi farklı; giden miktarı yazın.', `${alan}.fason.miktar`);
    }
    if (donusBagi !== null && donusBagi.giden.malzemeId === malzemeId && binde(donusBagi.giden.miktar) !== binde(miktar)) throw dogrulama(EMIRSIZ_DONUS_MIKTARI, `${alan}.fason.miktar`);
    const paylar = fason === null ? [] : pay !== null ? [{ kaliteDurumu: pay, miktar: binde(fason.miktar) }]
      : donusBagi === null ? elleDonusPaylari(await sorgular.kaliteSatirlariniKilitle(db, fason.malzemeId, fason.konumId, fason.partiId), binde(fason.miktar)) ?? [] : await firmadakiPaylar(db, fason, binde(fason.miktar), 'dönemez');
    if (paylar.length > 1) { sirada.splice(i, 1, ...donusuBol(s, alan, miktar, fason!, donusBagi?.donus ?? null, paylar).map((x) => ({ ...x, satir }))); i -= 1; continue; }
    const donusKalitesi = paylar[0]?.kaliteDurumu ?? 'serbest';
    // Kalite kararı lota verilmiştir: aynı kart kendi lotuyla döner, karar onda kalır. Başka kartla dönen parça yeni lottur; kararını giriş kontrolü verir.
    const kararli = donusKalitesi !== 'serbest', kendiLotu = kararli && fason!.malzemeId === malzemeId;
    if (kendiLotu && binde(fason!.miktar) !== binde(miktar)) throw dogrulama(EMIRSIZ_DONUS_MIKTARI, `${alan}.fason.miktar`);
    if (kendiLotu && (s.parti?.tedarikciPartiNo || s.parti?.dokumNo || s.parti?.sertifikaNo || (s.partiId !== undefined && Number(s.partiId) !== fason!.partiId))) throw dogrulama(FASON_KARARLI_LOT(donusKalitesi), `${alan}.parti`);
    const partiId = kendiLotu ? fason!.partiId ?? undefined : s.partiId === undefined ? undefined : Number(s.partiId);
    const hata = partiDenetimi(o.tur as MalzemeTuru, 'mal_kabul', { parti: s.parti ?? null, partiId });
    if (hata) throw dogrulama(hata, `${alan}.parti`);
    const iadeEngeli = iadeSatiriEngeli(tur, { malzemeTuru: o.tur, partiSecili: partiId !== undefined });
    if (iadeEngeli) throw dogrulama(iadeEngeli.ileti, `${alan}.${iadeEngeli.alan}`);
    const iade = await iadeSatiriniDenetle(db, tur, musteriFirmaId, s, alan);
    // 1246 (1247 d, 1251), 4477: kartı GKK isteyen satın alma ve "diğer" lotu ile her müşteri iadesi (4892) karantinaya karar bekliyor girer;
    // kararı giriş kontrolü verir.
    const kararsizLot = kararli && !kendiLotu && donusKalitesi !== 'sartli';
    // 5472: kabulü kalkmış reddin yeniden girilen parçası da kontrole gider; seçilen kabul yeri girişi durdurmaz.
    const oncekiKabul = satirTuru.tur === 'stok' ? yenidenGiren.get(satir) ?? null : null;
    const gkk = kararsizLot || oncekiKabul !== null || (satirTuru.tur === 'stok' && girisKontrolundenGecer(tur, (await gkkGerekenKartlar(db, [malzemeId])).has(malzemeId)));
    const secilenYer = oncekiKabul === null || s.konumId === undefined ? null : await yenidenGirisYeri(db, Number(s.konumId), `${alan}.konumId`);
    const konumId = s.konumId !== undefined && secilenYer === null ? Number(s.konumId) : gkk ? await sorgular.ilkKarantinaKonumu(db) : kabul!;
    if (konumId === null) throw dogrulama(karantinaYokIletisi(await karantinaEksigiNedeni(db), 'gkk'), `${alan}.konumId`);
    const konum = await aktifKonum(db, konumId, `${alan}.konumId`);
    const gkkEngeli = gkk ? gkkGirisKonumuEngeli(konum.tur) : malKabulKonumuEngeli(konum.tur);
    if (gkkEngeli) throw dogrulama(gkkEngeli, `${alan}.konumId`);
    const hedefKonumId = await hedefRafiDenetle(db, s.hedefKonumId, gkk, `${alan}.hedefKonumId`) ?? (secilenYer?.raf === true ? Number(s.konumId) : null);
    const kalite: KaliteDurumu = gkk ? 'karar_bekliyor' : donusKalitesi;
    const maldan = fason === null ? null : await donenMalUyarisi(db, fason.malzemeId, malzemeId, fason.partiId);
    if (maldan !== null && !uyarilar.includes(maldan)) uyarilar.push(maldan);
    if (kararli) uyarilar.push(`${fasonKaliteUyarisi(o.ad ?? o.kod ?? '', miktar, donusKalitesi, gkk)}${donusBagi === null ? ` ${ELLE_DONUS_ETIKETE_BAKIN}` : ''}`);
    if (oncekiKabul !== null) uyarilar.push(yenidenGirisUyarisi(o.ad ?? o.kod ?? '', oncekiKabul.neden, secilenYer));
    let parti: number | null = partiId ?? null;
    // Fasondan dönen, gidenin sahibini taşır; iade edilen parça kendi lotunundur.
    const sahip = tur === 'iade' ? null : fason === null ? sahibi(malzemeId) : await partininSahibi(db, fason.partiId);
    // 2099-3 b: SKT takipli kartın satırı tarihle gelir ve lot açar (tarih lota yazılır).
    const sonKullanma = s.sonKullanma ?? null;
    const sktTakipli = satirTuru.tur !== 'fason' && (await sktTakipliKartlar(db, [malzemeId])).has(malzemeId);
    const sktEngeli = sktGirisEngeli({ takipli: sktTakipli, sonKullanma, lotunki: parti === null ? null : await sorgular.partiSonKullanma(db, parti) });
    if (sktEngeli) throw dogrulama(`${o.ad ?? o.kod}: ${sktEngeli}`, `${alan}.sonKullanma`);
    // Lotlu türde numarasız satır da parti açar (#1018); sarfta parti yalnız numara girilince açılır.
    const lotlu = partiGereksinimi(o.tur as MalzemeTuru, 'mal_kabul') === 'lot';
    if (parti === null && (lotlu || kararsizLot || sonKullanma !== null || sahip !== null || (s.parti && (s.parti.tedarikciPartiNo || s.parti.dokumNo)))) {
      const p = s.parti;
      parti = await korumali(() => partiBulVeyaAc(db, { malzemeId, tedarikciPartiNo: p?.tedarikciPartiNo ?? null, dokumNo: p?.dokumNo ?? null, sertifikaNo: p?.sertifikaNo ?? null, uretimEmriId: null, kisiId }, ss?.parcaRevizyonu ?? iade.parcaRevizyonu));
    }
    if (parti !== null && tur !== 'iade') await girenSahibiYaz(db, kisiId, { partiId: parti, malzemeId, yeni: partiId === undefined, sahip, alan: `${alan}.parti` });
    if (s.sertifika && parti === null) throw dogrulama(SERTIFIKA_PARTISIZ, `${alan}.sertifika`);
    if (sonKullanma !== null && parti === null) throw dogrulama('Son kullanma tarihi lota yazılır; bu satır lot açmıyor.', `${alan}.sonKullanma`);
    if (sonKullanma !== null && parti !== null) {
      // Aynı tedarikçi parti no'suyla var olan lota eklenen satırın tarihi lotunkiyle aynı olmalı.
      const lotunki = await sorgular.partiSonKullanma(db, parti);
      const ayni = sktGirisEngeli({ takipli: sktTakipli, sonKullanma, lotunki });
      if (ayni) throw dogrulama(`${o.ad ?? o.kod}: ${ayni}`, `${alan}.sonKullanma`);
      if (lotunki === null) await sorgular.partiSonKullanmaYaz(db, { partiId: parti, sonKullanma, kisiId });
    }
    // Kalite kararı partiye verilir; GKK kartı lotsuz türde olamaz (malzemeler kuralı), bu yalnız savunmadır.
    if (gkk && parti === null) throw dogrulama('Giriş kalite kontrolü isteyen satır lotla girer.', `${alan}.parti`);
    const teslim = siparisSatirId === null ? null : ss ? await teslimMiktari(db, ss, malzemeId, miktar, s.siparisMiktari, alan, o.ad ?? o.kod ?? '') : { miktar };
    const a = s.ambalaj ?? null;
    const yazilan = await korumali(async () => {
      const id = await sorgular.hareketYaz(db, hareket({
        tur: 'giris', malzemeId, miktar, kisiId, partiId: parti, partiSecimi: parti === null ? null : 'giris', hedefKonumId: konumId, girisKaynagi: 'mal_kabul',
        hedefKaliteDurumu: kalite === 'serbest' ? null : kalite,
      }));
      await bakiyeDegistir(db, {
        malzemeId, konumId, partiId: parti, kaliteDurumu: kalite, fark: binde(miktar),
        ambalaj: a ? { tur: a.tur, olcu: a.olcu, uzunluk: a.ozelOlcu?.uzunlukCm ?? null, genislik: a.ozelOlcu?.genislikCm ?? null, yukseklik: a.ozelOlcu?.yukseklikCm ?? null, adet: a.adet ?? null } : null,
      });
      const donusYazisi = donusBagi === null ? null : await emirsizDonusuYaz(db, kisiId, donusBagi);
      const fasonCikisHareketId = fason ? await fasonCikisiYaz(db, kisiId, fason, eksiOnay, donusBagi === null && !kararli ? null : donusKalitesi) : null;
      const satirId = await sorgular.malKabulSatiriYaz(db, { malKabulId, sira: i + 1, malzemeId, miktar, partiId: parti, konumId, hareketId: id, siparisSatirId, fasonCikisHareketId, hedefKonumId, iade: iade.bilgi });
      if (gkk) await tutmaHareketiniYaz(db, { ...malKabulKaydi(satirId), olay: 'tut', hareketId: id, kisiId });
      // Kararıyla dönen lotu yine önceki kaydı tutar.
      else if (kalite !== 'serbest' && fasonCikisHareketId !== null) await tutmaDonusumunuYaz(db, { cikisHareketId: fasonCikisHareketId, girisHareketId: id, miktar: fason!.miktar, urunMiktari: miktar });
      if (donusBagi !== null && donusYazisi !== null) await emirsizKabulKaydiYaz(db, kisiId, { kalemId: donusBagi.donus.kalemId, malKabulSatiriId: satirId, miktar: donusYazisi.yazilan });
      return { id, satirId, fasonCikisHareketId };
    });
    if (s.sertifika && parti !== null) {
      const ad = `Sertifika ${s.parti?.sertifikaNo ?? s.parti?.dokumNo ?? s.parti?.tedarikciPartiNo ?? `P-${parti}`} (${o.kod})`;
      const belgeId = await belgeAcVeBagla(db, k, { ad, tur: 'sertifika', ozet: s.sertifika.ozet, dosyaAdi: s.sertifika.dosyaAdi }, 'stok', parti, (x) => { denetim.push(...x); });
      // Satın alma sertifikayı sipariş satırından da görür (kullanıcı isteği 13.10, #1026).
      if (siparisSatirId !== null) await kaydaBagla(db, k, belgeId, 'satin-alma', siparisSatirId);
    }
    // SH1 a: teslim satın almaya aynı işlemde yazılır; kalanı aşan miktar reddedilmez (önce sorulur, 4820), satın almada fazla teslim görünür.
    if (teslim !== null) await teslimIle(teslim, yazilan.satirId, miktar, s.siparisMiktari === undefined);
    // Gelen parça emirsiz dönüşe yazıldıysa başka kaleme ikinci kez yazılmaz; aynı siparişin alım kalemi teslimle kapanır.
    if (donusBagi === null) await sevkKalemiKabulu(db, kisiId, s, alan, yazilan.satirId, undefined, eskiSiparissiz);
    girenler.push({ satirId: yazilan.satirId, kod: o.kod ?? null, ad: o.ad ?? null, birim: o.birim ?? null, miktar, gkk, oncekiKabul: oncekiKabul?.metin ?? null, tedarikci: ss?.tedarikciAdi ?? null, iade: tur === 'iade', sikayetKimligi: s.iade?.sikayetKimligi ?? null,
      siparisNo: ss?.siparisNo ?? null, siparisMiktari: ss?.miktar ?? null, siparisBirimi: ss?.birim ?? null });
    idler.push(yazilan.id, ...(yazilan.fasonCikisHareketId === null ? [] : [yazilan.fasonCikisHareketId]));
  }
  const fasonFazlalari = await fasonFazlalariniSonuclandir(db, kisiId, donusler);
  uyarilar.push(...await malzemeyiSor(db, malzemeIsleri));
  return { idler, fasonFazlalari };
}
// 4820: satırlar yazıldıktan sonra, aynı işlemde denetlenir: teslimIsle sipariş talebini kilitlediğinden okunan net teslim eşzamanlı öteki
// kabulü de içerir, birim dönüşümü ikinci kez hesaplanmaz. Onay yoksa işlem geri sarılır, hiçbir şey yazılmaz. Dönen: onaylanan aşımlar.
async function kabulAsiminiDenetle(db: Db, kisiId: number, teslimler: readonly KabulTeslimi[], onay: MalKabulKomutu['asimOnayi'], duzeltilen?: DuzeltilenKabul): Promise<KabulAsimi[]> {
  if (teslimler.length === 0) return [];
  const asimlar = kabulAsimlari(teslimler, await siparisNetTeslimleri(db, [...new Set(teslimler.map((t) => t.siparisSatirId))]), duzeltilen);
  if (!asimOnaylandi(asimlar, onay ?? [])) throw onayGerekli(kabulAsimiIletisi(asimlar), { kabulAsimi: asimlar });
  await onaylananFazlalariYaz(db, kisiId, asimlar.flatMap((a) => (a.fazla === null ? [] : [a.siparisSatirId])));
  return asimlar;
}
// 4927: siparişe, fason işine, sevk kalemine ya da iadenin sevkine bağlı olmayan satırın miktarını karşılaştıracak kayıt yoktur; malzemenin eski kabullerine göre
// çok büyükse sorulur. Satırlar yazıldıktan sonra bakılır (önce doğrulama hataları görünür); bu belge ölçüye girmez.
async function olagandisiMiktariDenetle(
  db: Db, belgeId: number, satirlar: MalKabulDuzeltKomutu['satirlar'], onay: MalKabulKomutu['miktarOnayi'], duzeltilen: readonly { malzemeId: number; sayilanMiktar: string }[] = [],
): Promise<void> {
  const bagsiz = bagsizSatirlar(satirlar).map((s) => ({ malzemeId: Number(s.malzemeId), miktar: s.miktar }));
  if (bagsiz.length === 0) return;
  const olcu = new Map((await sorgular.enBuyukKabuller(db, [...new Set(bagsiz.map((s) => s.malzemeId))], belgeId)).map((x) => [x.malzemeId, x.miktar]));
  const sorulan = olagandisiMiktarlar(bagsiz, olcu, duzeltilen.map((s) => ({ malzemeId: s.malzemeId, miktar: s.sayilanMiktar })));
  if (miktarOnaylandi(sorulan, onay ?? [])) return;
  const kartlar = await malzemeOzetleri(db, sorulan.map((s) => s.malzemeId));
  const l = sorulan.map((s) => { const m = kartlar.get(s.malzemeId); return { ...s, ad: m?.ad ?? m?.kod ?? String(s.malzemeId), birim: m?.birim ?? null }; });
  throw onayGerekli(`Mal kabul onay bekliyor. ${l.map((x) => `${x.ad}: yazılan ${sadeMiktar(x.miktar)}, bugüne dek en büyük kabul ${sadeMiktar(x.enBuyuk)}`).join('. ')}. Doğruysa onaylayarak kaydedin.`, { olagandisiMiktar: l });
}
// 4682 b: hedef raf yalnız GKK'ya giden kalemde seçilir (öbürünün yeri Konum alanıdır) ve rafa yerleştirmenin kabul edeceği bir yer olmalıdır.
async function hedefRafiDenetle(db: Db, hedef: MalKabulKomutu['satirlar'][number]['hedefKonumId'], gkk: boolean, alan: string): Promise<number | null> {
  if (hedef === undefined) return null;
  if (!gkk) throw dogrulama(HEDEF_RAF_YALNIZ_GKK, alan);
  const konum = await aktifKonum(db, Number(hedef), alan);
  if (!rafaHedefOlurMu(konum.tur)) throw dogrulama(RAFA_HEDEF_GECERSIZ, alan);
  return Number(hedef);
}
// Yeniden girilen parçanın karantina olmayan kabul yeri; karantina seçilmişse null'dur, parça oraya girer.
async function yenidenGirisYeri(db: Db, konumId: number, alan: string): Promise<{ kod: string; raf: boolean } | null> {
  const konum = await aktifKonum(db, konumId, alan);
  if (gkkGirisKonumuEngeli(konum.tur) === null) return null;
  const engel = malKabulKonumuEngeli(konum.tur);
  if (engel) throw dogrulama(engel, alan);
  return { kod: konum.kod, raf: rafaHedefOlurMu(konum.tur) };
}
// Fasona giden yarı mamul: fason konumunda durur (oraya Depo işleri'nden gider); dönüşte o konumdan düşülür.
export interface FasonGideni { malzemeId: number; konumId: number; partiId: number | null; secim: string | null; miktar: string }
export async function fasonGideni(db: Db, f: NonNullable<MalKabulKomutu['satirlar'][number]['fason']>, donenMiktar: string, alan: string, herKalite = false): Promise<FasonGideni> {
  const malzemeId = Number(f.malzemeId);
  const o = await malzemeOzeti(db, malzemeId);
  if (!o) throw dogrulama('Giden malzemenin kartı bulunamadı.', `${alan}.malzemeId`);
  if (!stoklanirMi(o.tur)) throw dogrulama(`${o.ad ?? o.kod}: hizmet stoklanmaz; giden malzeme fason konumundaki karttır.`, `${alan}.malzemeId`);
  const konumId = Number(f.konumId);
  const konum = await sorgular.konumBul(db, konumId);
  if (!konum || !konum.aktif) throw dogrulama('Fason konumu bulunamadı.', `${alan}.konumId`);
  if (konum.tur !== 'fason') throw dogrulama('Giden malzeme yalnız fason konumundan düşülür.', `${alan}.konumId`);
  if (konumId === await sorgular.firmasizFasonKonumu(db)) throw dogrulama(FIRMASIZ_DONUS_TABLODAN, `${alan}.konumId`);
  const p = await kaynakPartisi(db, malzemeId, konumId, f.partiId === undefined ? undefined : f.partiId === null ? null : Number(f.partiId), `${alan}.partiId`, herKalite ? null : 'serbest');
  return { malzemeId, konumId, partiId: p.partiId, secim: p.secim, miktar: f.miktar === undefined ? donenMiktar : bindenMetin(binde(f.miktar)) };
}
// Kayıtlı gönderimin ve kararı olan parçanın dönüşü (kalite verilir) firmadaki satırın kalitesiyle düşer ve eksi onayı yoktur: firmada olmayan parça dönemez.
async function fasonCikisiYaz(db: Db, kisiId: number, f: FasonGideni, eksiOnay: boolean, kayitliKalite: KaliteDurumu | null): Promise<number> {
  const kaliteDurumu = kayitliKalite ?? 'serbest';
  const b = await sorgular.bakiyeKilitle(db, f.malzemeId, f.konumId, f.partiId, null, kaliteDurumu);
  const onayliEksi = dusumDenetle(b?.miktar ?? '0', f.miktar, kayitliKalite === null && eksiOnay);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId: f.malzemeId, miktar: f.miktar, kisiId, partiId: f.partiId, partiSecimi: f.secim, kaynakKonumId: f.konumId, onayliEksi,
    kaynakKaliteDurumu: kaliteDurumu === 'serbest' ? null : kaliteDurumu, cikisNedeni: 'diger', aciklama: 'Fason dönüşü',
  }));
  await bakiyeDegistir(db, { malzemeId: f.malzemeId, konumId: f.konumId, partiId: f.partiId, kaliteDurumu, fark: -binde(f.miktar) });
  return id;
}
// Hangi parçanın hangi kalitede döndüğü yalnız giden ve dönen aynı sayıdayken bölünebilir; öbüründe kişi ayrı satır yazar.
function donusuBol(
  s: MalKabulKomutu['satirlar'][number], alan: string, miktar: string, giden: FasonGideni, donus: DonusBagi['donus'] | null, paylar: readonly { kaliteDurumu: KaliteDurumu; miktar: bigint }[],
): { s: MalKabulKomutu['satirlar'][number]; alan: string; pay: KaliteDurumu }[] {
  if (binde(giden.miktar) !== binde(miktar) || (donus !== null && binde(giden.miktar) > binde(donus.kalan)) || s.siparisMiktari !== undefined || s.ambalaj) {
    throw cakisma(`Firmadaki parçanın kalitesi karışık (${kaliteDokumu(paylar)}); bu miktarları ayrı satırlarda kabul edin.`);
  }
  return paylar.map((p, sira) => ({
    alan, pay: p.kaliteDurumu,
    s: { ...s, miktar: bindenMetin(p.miktar), ...(donus === null ? {} : { sevkKalemiId: donus.kalemId }), fason: { ...s.fason!, partiId: giden.partiId, miktar: bindenMetin(p.miktar) }, ...(sira === 0 ? {} : { sertifika: undefined }) },
  }));
}
async function malKabulOzetiCevir(db: Db, b: sorgular.MalKabulHam): Promise<MalKabulOzeti> {
  const kisi = await kisiAdlari(db, [b.kisiId]);
  const { kisiId, musteriFirmaId, getiren, getirenAracId, getirenSoforKisiId, ...geri } = b;
  const soforAd = getirenSoforKisiId === null ? null : (await kisiAdlari(db, [getirenSoforKisiId])).get(getirenSoforKisiId) ?? `#${getirenSoforKisiId}`;
  const musteriAdi = musteriFirmaId === null ? undefined : (await firmaAdlari(db, [musteriFirmaId])).get(musteriFirmaId);
  return { ...geri, kisiAd: kisi.get(kisiId) ?? null, musteri: musteriFirmaId === null ? null : { id: musteriFirmaId, ad: musteriAdi ?? `#${musteriFirmaId}` },
    getiren: getiren === null ? null : { kim: getiren, arac: getirenAracId === null ? null : await aracKunyesi(db, getirenAracId), sofor: soforAd === null ? null : { id: getirenSoforKisiId!, ad: soforAd } } };
}
const sahipKimligi = (x: string | number | null | undefined): number | null | undefined => (x == null ? x : Number(x));
const kabulAnahtari = (siparisSatirId: number, malzemeId: number): string => `${siparisSatirId}:${malzemeId}`;
const FASON_KARARLI_LOT = (k: KaliteDurumu): string => `Firmadaki parça ${KALITE_DURUMU_ADI[k]}; kendi lotuyla döner, başka parti yazılmaz.`;
const fasonKaliteUyarisi = (ad: string, miktar: string, k: KaliteDurumu, gkk: boolean): string =>
  gkk ? `${ad}: firmadaki parça ${KALITE_DURUMU_ADI[k]}; dönen ${miktar} karantinada giriş kontrolünü bekliyor.` : `${ad}: ${miktar} ${KALITE_DURUMU_ADI[k]} olarak girdi; kalite kararı değişmedi.`;
const SERTIFIKA_PARTISIZ = 'Sertifika dosyası partiye bağlanır; satıra parti bilgisi girin.';
function denetimiYaz(denetim: DenetimDefteri, denetimEki: (s: readonly DenetimSecimi[]) => void): void {
  if (denetim.length > 0) denetimEki(denetim);
}
// 5416: malı kim getirdi. eski: düzeltilen belgedeki; komut bir şey yazmadıysa o kalır.
async function getireniBelirle(db: Db, k: Kullanici, tur: string, g: Pick<MalKabulKomutu, 'getiren' | 'getirenAracId' | 'getirenSoforKisiId'>, eski: sorgular.Getiren | null = null): Promise<sorgular.Getiren> {
  const aracId = g.getirenAracId == null ? null : Number(g.getirenAracId), soforKisiId = g.getirenSoforKisiId == null ? null : Number(g.getirenSoforKisiId);
  if (g.getiren === undefined && aracId === null && soforKisiId === null) return { getiren: eski?.getiren ?? null, getirenAracId: eski?.getirenAracId ?? null, getirenSoforKisiId: eski?.getirenSoforKisiId ?? null };
  if (g.getiren != null && tur !== 'satin_alma' && tur !== 'diger') throw dogrulama(GETIREN_TURU, 'getiren');
  if (g.getiren !== 'biz' && (aracId !== null || soforKisiId !== null)) throw dogrulama(GETIREN_ARACI_BIZDEN, 'getirenAracId');
  if (aracId !== (eski?.getirenAracId ?? null) || soforKisiId !== (eski?.getirenSoforKisiId ?? null)) await getirenAraciDenetle(db, { kisiId: k.id, yetkili: (i) => islemVarMi(k, i) }, { aracId, soforKisiId });
  return { getiren: g.getiren ?? null, getirenAracId: aracId, getirenSoforKisiId: soforKisiId };
}
// 5416: belgenin malını almaya gidecek sevkiyat işleri bu bağlarla bulunur.
export async function almaSuzgeci(db: Db, satirlar: readonly Pick<MalKabulKomutu['satirlar'][number], 'siparisSatirId' | 'fasonIsi' | 'fason'>[]): Promise<AlmaSuzgeci> {
  const siparisler = [...new Set(satirlar.flatMap((s) => (s.siparisSatirId === undefined ? [] : [Number(s.siparisSatirId)])))];
  const okunan = siparisler.length === 0 ? [] : await siparisSatirlari(db, siparisler);
  return {
    siparisSatirIdleri: siparisler, talepIdleri: [...new Set(okunan.map((x) => x.talepId))], isEmriIdleri: [...new Set(satirlar.flatMap((s) => (s.fasonIsi === undefined ? [] : [Number(s.fasonIsi.isEmriId)])))],
    gidenMalzemeler: [...new Set(satirlar.flatMap((s) => (s.fason === undefined ? [] : [Number(s.fason.malzemeId)])))],
  };
}
const aractanGelenler = (satirlar: readonly Pick<MalKabulKomutu['satirlar'][number], 'sevkKalemiId'>[]): Set<number> => new Set(satirlar.flatMap((s) => (s.sevkKalemiId === undefined ? [] : [Number(s.sevkKalemiId)])));
export const malKabulNosuAl = (db: Db): Promise<string> => belgeNo(db, 'stok.mal-kabul-no', 'stok_mal_kabul');
// 4770 D3: no önceden alınmışsa (sayaç emirlerden önce kilitlenir) o kullanılır. donus: fason dönüşü verilen anla ve adedi kırpılmadan yazılır;
// belge ve stok hareketi kayıt anındadır.
export async function malKabulYap(
  db: Db, k: Kullanici, g: MalKabulKomutu, denetimEki: (s: readonly DenetimSecimi[]) => void, secenek: { no?: string; donus?: { an: string }; almaKilidi?: AlmaKilidi } = {},
): Promise<MalKabulCevabi> {
  const musteriFirmaId = g.musteriFirmaId === undefined ? null : Number(g.musteriFirmaId);
  await iadeMusterisiniDenetle(db, g.tur, musteriFirmaId);
  const sahibi = await kabulSahibi(db, { tur: g.tur, malzemeIdler: g.satirlar.map((x) => Number(x.malzemeId)), verilen: sahipKimligi(g.sahipFirmaId), sorulur: true });
  if (g.tur === 'iade') await iadeKalemleriniKilitle(db, iadeSevkNolari(g.satirlar));
  const getiren = await getireniBelirle(db, k, g.tur, g);
  const alma = await almaSuzgeci(db, g.satirlar), almaKilidi = secenek.almaKilidi ?? await almaIsleriniKilitle(db, alma);
  const id = await sorgular.malKabulAc(db, { no: secenek.no ?? await malKabulNosuAl(db), tur: g.tur, irsaliyeNo: g.irsaliyeNo ?? null, irsaliyeTarihi: g.irsaliyeTarihi ?? null, duzeltilenId: null, kisiId: k.id, musteriFirmaId, getiren });
  const denetim: DenetimDefteri = [];
  const girenler: GirenSatir[] = [];
  const teslimler: KabulTeslimi[] = [];
  const uyarilar: string[] = [];
  const yenidenGiren = await yenidenGirenler(db, { belgeId: id, tur: g.tur, duzeltilenId: null, satirlar: g.satirlar });
  const { idler: hareketIdler, fasonFazlalari } = await malKabulSatirlariniYaz(db, id, g.tur, g.satirlar, k, g.eksiOnay === true, denetim, girenler, null, teslimler, uyarilar, null, secenek.donus, musteriFirmaId, [], new Map(), yenidenGiren, sahibi);
  if (g.tur === 'iade') {
    await iadeUygunsuzluklariniAc(db, k, girenler);
    await iadeKabuluBildir(db, k, girenler.map((x) => x.satirId));
  }
  await kabulAsiminiDenetle(db, k.id, teslimler, g.asimOnayi);
  await olagandisiMiktariDenetle(db, id, g.satirlar, g.miktarOnayi);
  uyarilar.push(...await almaIsleriniKapat(db, almaKilidi, alma, aractanGelenler(g.satirlar)));
  // Gelen serbest malzeme bekleyen emirlere sırayla ayrılır (fason dönüşü emrin kendi parçasıdır, ayrılmaz); talepte seçilen emir öne geçer,
  // talepte rezerve işareti kaldırılan emir bu kabulde ayırma almaz (4680).
  const serbest = g.satirlar.filter((x) => x.fason === undefined && x.fasonIsi === undefined);
  const secimler = await siparisSatirlarininRezerveSecimi(db, serbest.flatMap((x) => (x.siparisSatirId === undefined ? [] : [Number(x.siparisSatirId)])));
  const secim = rezerveSecimi(serbest.flatMap((x) => {
    const y = x.siparisSatirId === undefined ? undefined : secimler.get(Number(x.siparisSatirId));
    return y === undefined ? [] : [{ malzemeId: Number(x.malzemeId), ...y }];
  }));
  const fis = rezerveFisiAc(db);
  await bekleyenlereDagit(db, k.id, serbest.map((x) => Number(x.malzemeId)), secim, fis);
  denetimiYaz(denetim, denetimEki);
  const belge = (await sorgular.malKabulBul(db, id))!;
  if (g.tur === 'satin_alma') await malKabulBildir(db, belge, girenler);
  await gkkBekliyorBildir(db, belge, girenler);
  return { belge: await malKabulOzetiCevir(db, belge), hareketIdler, rezerveFisi: await rezerveFisiOzeti(db, fis), ...(uyarilar.length === 0 ? {} : { uyarilar }), ...(fasonFazlalari.length === 0 ? {} : { fasonFazlalari }) };
}
// 4638: cevaptaki fiş; emir no ve malzeme adı birimiyle. Ayırma olmadıysa null.
export async function rezerveFisiOzeti(db: Db, fis: RezerveFisi): Promise<MalKabulCevabi['rezerveFisi']> {
  if (fis.satirlar.length === 0) return null;
  const nolar = await emirNoHaritasi(db, fis.satirlar.map((x) => x.uretimEmriId));
  const kartlar = await malzemeOzetleri(db, [...new Set(fis.satirlar.map((x) => x.malzemeId))]);
  return { no: await fis.no(), satirlar: fis.satirlar.map((x) => ({
    ...x, emirNo: emirNoDe(nolar, x.uretimEmriId), malzemeAd: kartlar.get(x.malzemeId)?.ad ?? null, birim: kartlar.get(x.malzemeId)?.birim ?? null,
  })) };
}
// Düzeltme (DEP-53): eski belgenin her satırı aynı işlemde ters çevrilir, siparişe bağlı satırın teslimi geri alınır, doğru
// satırlarla yeni belge açılır. Satırsız düzeltme belgeyi tamamen iptal eder: yeni belge satırsız kalır, iptalin kaydıdır.
export async function malKabulDuzelt(db: Db, k: Kullanici, id: number, g: MalKabulDuzeltKomutu, denetimEki: (s: readonly DenetimSecimi[]) => void): Promise<MalKabulCevabi> {
  const kisiId = k.id;
  const eski = await sorgular.malKabulBul(db, id, true);
  if (!eski) throw bulunamadi('Mal kabul belgesi bulunamadı.');
  const hareketIdler: number[] = [];
  const satirlar = await sorgular.malKabulSatirlari(db, id);
  const engel = await malKabulDuzeltmeEngeli(db, eski, satirlar);
  if (engel) throw cakisma(engel);
  const eskiIadeler = eski.tur === 'iade' ? await satirlarinIadeleri(db, satirlar.map((s) => s.id)) : [];
  if (eski.tur === 'iade') await iadeKalemleriniKilitle(db, iadeSevkNolari(g.satirlar), eskiIadeler);
  const getiren = await getireniBelirle(db, k, eski.tur, g, eski);
  const alma = await almaSuzgeci(db, g.satirlar), almaKilidi = await almaIsleriniKilitle(db, alma);
  // Müşterisi yazılmamış eski iadede müşteri istenir; satırsız düzeltme (iptal) istemez.
  const musteriFirmaId = g.musteriFirmaId !== undefined ? Number(g.musteriFirmaId) : eski.musteriFirmaId;
  if (musteriFirmaId !== null || g.satirlar.some((s) => binde(s.miktar) !== 0n)) await iadeMusterisiniDenetle(db, eski.tur, musteriFirmaId);
  const gkkSatirlari = satirlar.filter((s) => s.gkk).map((s) => s.id);
  const belgeninSahibi = eski.tur !== 'diger' ? undefined : await duzeltilenSahip(db, satirlar, new Set(g.satirlar.map((x) => Number(x.malzemeId))));
  const sahibi = await kabulSahibi(db, {
    tur: eski.tur, malzemeIdler: g.satirlar.map((x) => Number(x.malzemeId)), sorulur: false,
    verilen: g.sahipFirmaId !== undefined ? sahipKimligi(g.sahipFirmaId) : belgeninSahibi,
  });
  // B-4 (1405 a): satırın kabul ettiği sevkiyat kalemi kabulü geri alır; kalem depoda yeniden bekler, yeni satır ona yeniden bağlanabilir.
  // Kalem stoktan önce kilitlenir (kabulle aynı sıra); eski satırların kapattığı emirsiz dönüşler yeni satırlara yeniden verilir (4731).
  const satirIdler = satirlar.map((s) => s.id);
  const oncekiDonusler = await emirsizKabulKalemleri(db, satirIdler);
  // Bağı düşen satır olağan giriş olur ve parça hem firmada hem depoda görünür.
  // Aynı kartın belgede olağan girişi de olabilir: bağ eksilmişse, o kartların bağsız satırı öncekinden çok olamaz.
  const dolu = g.satirlar.filter((s) => binde(s.miktar) !== 0n);
  const donusler = satirlar.filter((s) => oncekiDonusler.some((x) => x.satirId === s.id));
  const eksilen = donusler.filter((d) => dolu.filter((s) => Number(s.fason?.malzemeId) === d.fasonMalzemeId).length < donusler.filter((x) => x.fasonMalzemeId === d.fasonMalzemeId).length);
  const olagan = new Map(eksilen.flatMap((d) => [d.malzemeId, d.fasonMalzemeId]).map((m) => [m, satirlar.filter((s) => s.malzemeId === m && s.fasonCikisHareketId === null).length]));
  const kopan = g.satirlar.findIndex((s) => {
    const m = Number(s.malzemeId);
    const kalan = s.fason === undefined && dolu.includes(s) ? olagan.get(m) : undefined;
    if (kalan !== undefined) olagan.set(m, kalan - 1);
    return kalan === 0;
  });
  if (kopan >= 0) throw dogrulama(EMIRSIZ_DONUS_BAGI_KOPMAZ, `satirlar.${String(kopan)}.fason`);
  const eskiSiparissiz = new Map<number, bigint>();
  for (const x of await satirlarinKabulleri(db, satirlar.flatMap((s) => (s.siparisSatirId === null ? [s.id] : [])))) eskiSiparissiz.set(x.bekleyenId, (eskiSiparissiz.get(x.bekleyenId) ?? 0n) + (sevkAdediBinde(x.adet) ?? 0n));
  await depoKabulunuGeriAl(db, kisiId, satirIdler);
  // Lotlu malın doğrusu yeni lota yazılır: eski lotun yoldaki parçası düzeltmeyle yerinden gider.
  const eskiGirisler = (await sorgular.hareketleriBul(db, satirlar.flatMap((s) => (s.hareketId === null ? [] : [s.hareketId])))).flatMap(tersFarklari);
  // İptalin net etkisi baştan bellidir: eksi onayı sorulmadan bakılır.
  if (g.satirlar.length === 0) await yoldakiniKoru(db, eskiGirisler);
  const yoldakiDuruyorMu = await yoldakiniSondaKoru(db, eskiGirisler);
  const kararli = await kararliLotuKoru(db, eski.tur, satirlar, g.satirlar);
  // Bırakılıp taşınmış parça ara adımda eksiye düşebilir; bütün terslerden sonra net sonuç yalnız girişin kendisidir.
  for (const h of kararli.kararTersleri) hareketIdler.push(await tersCevir(db, kisiId, h, true, `Düzeltme: ${eski.no}`, true));
  const firmaya: FirmayaVerilen[] = [];
  const girisiCevir = async (s: sorgular.MalKabulSatirHam, hareketId: number): Promise<void> => {
    const { hareketIdler: tasinan, verilen } = await donusuKalitesiyleGeriVer(db, kisiId, s, eski.no, g.eksiOnay === true);
    firmaya.push(...verilen);
    hareketIdler.push(...tasinan, await tersCevir(db, kisiId, hareketId, g.eksiOnay === true, `Düzeltme: ${eski.no}`, true));
  };
  for (const s of satirlar) {
    // Kendi lotuna dönen satırda önce çıkış çevrilir: firmada parça kalmamışken de karar almış parçanın karşılığı oradadır.
    if (s.fasonCikisHareketId !== null) hareketIdler.push(await tersCevir(db, kisiId, s.fasonCikisHareketId, g.eksiOnay === true, `Düzeltme: ${eski.no}`, true));
    if (s.hareketId !== null && !kararli.sonraTersler.has(s.hareketId)) await girisiCevir(s, s.hareketId);
  }
  const duzeltme = await teslimleriGeriAl(db, k, satirlar.flatMap((s) => (s.siparisSatirId === null ? [] : [s.id])));
  // 3596: ters çevrilen GKK satırının görevi kalkar; doğru satır GKK isterse yeni görev açılır. Düzeltme "mal kabul yapıldı" yaymaz.
  for (const satirId of gkkSatirlari) await gkkGoreviniKapat(db, satirId, kisiId, 'geri-cekildi');
  const yeni = await korumali(async () => sorgular.malKabulAc(db, { no: await belgeNo(db, 'stok.mal-kabul-no', 'stok_mal_kabul'), tur: eski.tur, irsaliyeNo: eski.irsaliyeNo, irsaliyeTarihi: eski.irsaliyeTarihi, duzeltilenId: id, kisiId, musteriFirmaId, getiren }));
  const denetim: DenetimDefteri = [];
  const girenler: GirenSatir[] = [];
  const uyarilar: string[] = [...kararli.uyarilar];
  const oncedenKabul = new Set(satirlar.flatMap((s) => (s.siparisSatirId === null ? [] : [kabulAnahtari(s.siparisSatirId, s.malzemeId)])));
  const teslimler: KabulTeslimi[] = [];
  const yenidenGiren = await yenidenGirenler(db, { belgeId: yeni, tur: eski.tur, duzeltilenId: id, satirlar: kararli.satirlar, yerinde: kararli.yerinde });
  const { idler, fasonFazlalari } = await malKabulSatirlariniYaz(db, yeni, eski.tur, kararli.satirlar, k, g.eksiOnay === true, denetim, girenler, oncedenKabul, teslimler, uyarilar, duzeltme, undefined, musteriFirmaId, oncekiDonusler.map((x) => x.kalemId), kararli.donusKalitesi, yenidenGiren, sahibi, eskiSiparissiz);
  for (const s of satirlar) if (s.hareketId !== null && kararli.sonraTersler.has(s.hareketId)) await girisiCevir(s, s.hareketId);
  uyarilar.push(...await firmadaKalanUyarilari(db, firmaya, idler));
  await yoldakiDuruyorMu();
  hareketIdler.push(...idler);
  if (eski.tur === 'iade') {
    await iadeDuzeltmesiniBildir(db, k, { satirIdler: satirlar.map((s) => s.id), eskiNo: eski.no, yeniNo: (await sorgular.malKabulBul(db, yeni))!.no });
    await iadeUygunsuzluklariniAc(db, k, girenler);
    await iadeDuzeltmesiniTasi(db, k, eskiIadeler, girenler.map((x) => x.satirId));
  }
  await kabulAsiminiDenetle(db, kisiId, teslimler, g.asimOnayi, { geriAlinan: duzeltme.geriAlinan, satirlar });
  await olagandisiMiktariDenetle(db, yeni, g.satirlar, g.miktarOnayi, satirlar);
  await teslimDuzeltmesiniBitir(db, k, duzeltme);
  uyarilar.push(...await almaIsleriniKapat(db, almaKilidi, alma, aractanGelenler(g.satirlar)));
  denetimiYaz(denetim, denetimEki);
  const belge = (await sorgular.malKabulBul(db, yeni))!;
  await gkkBekliyorBildir(db, belge, girenler);
  return { belge: await malKabulOzetiCevir(db, belge), hareketIdler, ...(uyarilar.length === 0 ? {} : { uyarilar }), ...(fasonFazlalari.length === 0 ? {} : { fasonFazlalari }) };
}
// Depocu tek kutudan malzeme, tedarikçi, emir ve projeyle arar. Emir talebin ya da kalemin kaynak talebinin emridir, fason
// satırında iş emrinin emri. Satır sayısından bağımsız sabit sayıda toplu okuma (N+1 yok).
// 3332: kartın stok birimi, stok biriminin kg'ı, parça ağırlığı ve alış birimi; olmayan kart haritada yok. İki toplu okuma.
export async function kartDonusumBilgileri(db: Db, nolar: number[]): Promise<Map<number, KartDonusumBilgisi>> {
  const agirliklar = await malzemeMaliyetBilgileri(db, nolar);
  const alislar = await malzemeBirimDonusumleri(db, nolar);
  return new Map([...agirliklar].map(([no, b]) => {
    const a = alislar.get(no);
    return [no, { stokBirimi: b.stokBirimi, kgBasina: stokBirimiBasinaKg(b.stokBirimi, b.birimKg), birimKg: b.birimKg, alisBirimi: a?.alisBirimi ?? null, alisKatsayisi: a?.katsayi ?? null }];
  }));
}
// Kartsız sipariş kaleminde seçilen kartın özeti ve sipariş birimiyle dönüşümü.
export async function siparisIcinMalzemeOzeti(db: Db, id: number, siparisBirimi: string | undefined): Promise<MalzemeOzetiCevabi> {
  const ozet = await malzemeOzetiOku(db, id);
  return siparisBirimi === undefined ? ozet : { ...ozet, donusum: malKabulDonusumu(siparisBirimi, (await kartDonusumBilgileri(db, [id])).get(id)) };
}
// 3332-2 a: teslimin sipariş birimindeki miktarı. Depocunun yazdığı (tartılan kg gibi) önce gelir; yoksa karttan çevrilir; birimler
// farklı ve dönüşüm yoksa satır reddedilir (stok birimindeki sayı sipariş birimine yazılmaz).
async function teslimMiktari(db: Db, ss: { birim: string; malzemeNo: number | null }, malzemeId: number, miktar: string, verilen: string | undefined, alan: string, ad: string): Promise<{ miktar: string; stokMiktar: string }> {
  if (verilen !== undefined) {
    if (binde(verilen) <= 0n) throw dogrulama(`${ad}: sipariş birimindeki miktar sıfırdan büyük olmalı.`, `${alan}.siparisMiktari`);
    return { miktar: bindenMetin(binde(verilen)), stokMiktar: miktar };
  }
  const kart = (await kartDonusumBilgileri(db, [malzemeId])).get(malzemeId);
  const m = siparisBirimineCevir(miktar, ss.birim, kart);
  if (m === null) throw dogrulama(`${ad}: sipariş ${ss.birim}, stok ${kart?.stokBirimi ?? '?'}; kartta dönüşüm yok. Sipariş birimindeki miktarı (${ss.birim}) yazın ya da malzeme kartına birim ağırlığı girin.`, `${alan}.siparisMiktari`);
  return { miktar: m, stokMiktar: miktar };
}
// 4828: fason dönüşünün teslimi (mal kabulde ve sonradan siparişe bağlamada): sipariş birimindeki miktar ve dönen kartın stok miktarı.
// Depocunun yazdığı sipariş miktarı önce gelir; karşılık bilinmiyorsa eksik, nedeniyle.
export async function fasonTeslimi(
  db: Db, siparisBirimi: string, malzemeId: number, g: { adet: bigint; miktar: bigint }, verilen: string | undefined, alan: string,
): Promise<{ miktar: string; stokMiktar: string } | { eksik: string }> {
  const stokMiktar = bindenMetin(g.miktar);
  if (verilen !== undefined) {
    if (binde(verilen) <= 0n) throw dogrulama('Sipariş birimindeki miktar sıfırdan büyük olmalı.', alan);
    return { miktar: bindenMetin(binde(verilen)), stokMiktar };
  }
  const kart = (await kartDonusumBilgileri(db, [malzemeId])).get(malzemeId);
  const miktar = fasonTeslimMiktari({ adet: bindenMetin(g.adet), stokMiktari: stokMiktar, siparisBirimi, kart });
  return miktar === null ? { eksik: siparisBagiBirimYok(siparisBirimi, kart?.stokBirimi ?? null) } : { miktar, stokMiktar };
}
// 4731: fasona giden miktarın sipariş birimindeki karşılığı; kartta dönüşüm yoksa null. Bağı sunucu/kablolama kurar (sevkiyat çözücüsü).
export async function gonderiminSiparisKarsiligi(db: Db, satirlar: readonly { malzemeNo: number; miktar: string; siparisBirimi: string }[]): Promise<(string | null)[]> {
  const kartlar = await kartDonusumBilgileri(db, [...new Set(satirlar.map((s) => s.malzemeNo))]);
  return satirlar.map((s) => { const m = sevkAdediBinde(s.miktar); return m === null ? null : siparisBirimineCevir(bindenMetin(m), s.siparisBirimi, kartlar.get(s.malzemeNo)); });
}
// Sipariş satırının emri (kalemin emri, yoksa fason iş emrinin emri) ve projesi: emirli satırda emrin projesi, emirsizde talebin kendi
// projesi (4615: talepteki proje mal kabulde ve depo işlerinde düşmesin). Emirli talep projeye bağlanmadığından ikisi çakışmaz.
async function satirEmirProjeleri(db: Db, l: readonly SiparisSatiriOkuma[]): Promise<{ emirler: (number | null)[]; projeler: (number | null)[] }> {
  const kalemEmri = await siparisSatirlarininEmri(db, l.map((x) => x.id));
  const isEmirleri = await isEmriOzetleri(db, l.flatMap((x) => (x.isEmriId === null || kalemEmri.has(x.id) ? [] : [x.isEmriId])));
  const emirler = l.map((x): number | null => kalemEmri.get(x.id) ?? (x.isEmriId === null ? null : isEmirleri.get(x.isEmriId)?.uretimEmriId ?? null));
  const projesi = await emirlerinProjeleri(db, emirler.filter((e): e is number => e !== null));
  return { emirler, projeler: l.map((x, i) => { const e = emirler[i] ?? null; return e === null ? x.talepProjeId : projesi.get(e) ?? null; }) };
}
// 4615: sipariş satırlarının projesi (depo işleri ve yapılanlar); projesiz satır haritada yoktur.
export async function siparisSatiriProjeleri(db: Db, satirIdler: readonly number[]): Promise<Map<number, number>> {
  const tekil = [...new Set(satirIdler)];
  if (tekil.length === 0) return new Map();
  const l = await siparisSatirlari(db, tekil);
  const { projeler } = await satirEmirProjeleri(db, l);
  return new Map(l.flatMap((x, i) => { const p = projeler[i] ?? null; return p === null ? [] : [[x.id, p] as [number, number]]; }));
}
export async function acikSiparisSatirlari(db: Db): Promise<AcikSiparisSatirlariCevabi> {
  const l = await siparisSatirlari(db);
  const malzemeNolari = [...new Set(l.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])))];
  // 3712: hizmet satırında işlenen parçanın kartı (satın almanın uygulananMalzemeNo'su); yalnız hizmet satırında okunur.
  const kartlar = await malzemeOzetleri(db, malzemeNolari);
  const isTuru = (x: (typeof l)[number]) => (x.malzemeNo === null ? null : kartlar.get(x.malzemeNo)?.tur ?? null);
  const uygulananNolar = [...new Set(l.flatMap((x) => (isTuru(x) === 'hizmet' && x.uygulananMalzemeNo !== null ? [x.uygulananMalzemeNo] : [])))];
  const uygulananKartlari = await malzemeOzetleri(db, uygulananNolar);
  // 3332: kalemin birimi ile stok birimi arasındaki dönüşüm (birim ağırlığı ve alış katsayısı karttan, iki toplu okuma).
  const bilgiler = await kartDonusumBilgileri(db, malzemeNolari);
  const donusumu = (x: (typeof l)[number]) => (x.malzemeNo === null || !bilgiler.has(x.malzemeNo) ? null : malKabulDonusumu(x.birim, bilgiler.get(x.malzemeNo)));
  const { emirler, projeler } = await satirEmirProjeleri(db, l);
  const nolar = await emirNoHaritasi(db, emirler);
  const projeAdi = await projeAdlari(db, [...new Set(projeler.flatMap((p) => (p === null ? [] : [p])))]);
  // 2881: revizyonun kartı fasonda uygulanacak parçadır (satın almanın revizyonMalzemeNo'su); eşleşme malzemeNo ile kalır.
  const yururlukte = await yururluktekiRevizyonlar(db, l.flatMap((x) => (x.revizyonMalzemeNo === null || x.parcaRevizyonu === null ? [] : [x.revizyonMalzemeNo])));
  const haller = await fasonParcaHalleri(db, l.flatMap((x) => (x.isEmriId === null || x.isEmriId === undefined ? [] : [x.isEmriId])));
  const fasonIsleri = await siparisFasonIsleri(db, l.flatMap((x) => (x.isEmriId === null || isTuru(x) !== 'hizmet' ? [] : [x.isEmriId])));
  const iptaller = await ihtiyaciBitenEmirler(db, emirler.filter((e): e is number => e !== null));
  return { satirlar: l.map((x, i) => {
    const hal = x.isEmriId == null ? undefined : haller.get(x.isEmriId);
    const emirId = emirler[i] ?? null;
    const projeId = projeler[i] ?? null;
    const is = isTuru(x) !== 'hizmet' || x.isEmriId === null ? undefined : fasonIsleri.get(x.isEmriId);
    // Siparişte revizyon yoksa karşılaştırılacak bir şey yoktur; yürürlükteki de yazılmaz.
    const yur = x.revizyonMalzemeNo === null || x.parcaRevizyonu === null ? null : yururlukte.get(x.revizyonMalzemeNo) ?? null;
    return {
      id: x.id, siparisNo: x.siparisNo, talepNo: x.talepNo, tedarikciAdi: x.tedarikciAdi, malzemeId: x.malzemeNo,
      malzemeTur: (x.malzemeNo === null ? null : (kartlar.get(x.malzemeNo)?.tur as MalzemeTuru | undefined)) ?? null, kalemAdi: x.kalemAdi,
      miktar: x.miktar, kalanMiktar: x.kalanMiktar, birim: x.birim, beklenenTeslim: x.beklenenTeslim, getiren: x.teslimYontemi === null ? null : x.teslimYontemi === 'biz_alacagiz' ? 'biz' : 'firma',
      stokBirimi: x.malzemeNo === null ? null : bilgiler.get(x.malzemeNo)?.stokBirimi ?? null, donusum: donusumu(x),
      uretimEmriId: emirId, emirNo: emirNoDe(nolar, emirId), projeId, projeAdi: projeId === null ? null : projeAdi.get(projeId) ?? null,
      isEmriId: x.isEmriId, parcaRevizyonu: x.parcaRevizyonu, yururlukRevizyonu: yur,
      // Kartın özeti okunamazsa da bağ döner: sunucu denetimi ham numarayla çalışır, istemci onayı sunabilmeli.
      uygulananMalzeme: isTuru(x) !== 'hizmet' || x.uygulananMalzemeNo === null ? null
        : ((no, k) => (k ? { no, kod: k.kod, ad: k.ad } : { no, kod: `#${no}`, ad: null }))(x.uygulananMalzemeNo, uygulananKartlari.get(x.uygulananMalzemeNo)),
      hizmetAdi: isTuru(x) !== 'hizmet' || x.malzemeNo === null ? null : kartlar.get(x.malzemeNo)?.ad ?? null,
      fasonIsi: is === undefined ? null : { emirNo: is.emirNo, opNo: is.opNo, adim: is.adim, gonderilen: is.gonderilen, cikacak: is.cikacak, donen: is.donen, hurda: is.hurda, firmada: is.firmada }, emirIptal: emirId !== null && iptaller.has(emirId),
      revizyonUyusmuyor: revizyonUyusmuyor(x.parcaRevizyonu, yur), ...(hal === undefined ? {} : { parcaHali: donmemisParcaHali(hal) }),
    };
  }) };
}
export async function malKabulListesi(db: Db, s: MalKabullerListesi): Promise<SayfaliListe<MalKabulOzeti>> {
  const suzgec = { asil: s.asil === '1', tur: s.tur, logoDurumu: s.logoDurumu, baslangic: s.baslangic, bitis: s.bitis, metin: s.metin };
  const l = await sayfaliListe(s, { say: () => sorgular.malKabulSay(db, suzgec), satirlar: (d) => sorgular.malKabuller(db, suzgec, s, d) });
  const kisiler = await kisiAdlari(db, [...new Set(l.satirlar.map((b) => b.kisiId))]);
  return { ...l, satirlar: l.satirlar.map(({ kisiId, musteriFirmaId: _musteri, getiren: _getiren, getirenAracId: _arac, getirenSoforKisiId: _sofor, ...b }) => ({ ...b, kisiAd: kisiler.get(kisiId) ?? null })) };
}
export async function malKabulAyrintisi(db: Db, k: Kullanici, id: number): Promise<MalKabulAyrintiCevabi> {
  const b = await sorgular.malKabulBul(db, id);
  if (!b) throw bulunamadi('Mal kabul belgesi bulunamadı.');
  const s = await sorgular.malKabulSatirlari(db, id);
  const ad = await adlar(db, [...s.map((x) => x.malzemeId), ...s.flatMap((x) => (x.fasonMalzemeId === null ? [] : [x.fasonMalzemeId]))]);
  const fasonSiparisleri = s.flatMap((x) => (x.fasonCikisHareketId === null || x.siparisSatirId === null ? [] : [x.siparisSatirId]));
  const hizmetKarti = new Map((fasonSiparisleri.length === 0 ? [] : await siparisSatirlari(db, fasonSiparisleri)).map((x) => [x.id, x.malzemeNo]));
  const donusKalemi = new Map((await emirsizKabulKalemleri(db, s.flatMap((x) => (x.fasonCikisHareketId === null ? [] : [x.id])))).map((x) => [x.satirId, x.kalemId]));
  const belgeler = await partiBelgeleri(db, s.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
  const nolar = await emirNoHaritasi(db, s.map((x) => x.partiEmirId));
  const iadeler = b.tur === 'iade' ? await iadeSatirlari(db, s.map((x) => x.id)) : new Map<number, IadeSatiri>();
  const sikayetler = await iadeSikayetBaglari(db, [...iadeler.keys()]);
  const iadesi = (satirId: number) => { const i = iadeler.get(satirId); return i === undefined ? null : { neden: i.neden, aciklama: i.aciklama, sevk: i.sevk, sikayet: sikayetler.get(satirId) ?? null }; };
  const fazlalar = await fasonFazlaBildirimleri(db, s.filter((x) => x.emirAdimi).map((x) => x.id));
  // Düzeltilmiş belgenin hareketi ters çevrilmiştir; siparişin bugünkü fazlası onun değildir.
  const siparisFazlalari = b.duzeltenId !== null ? new Map<number, FazlaOzeti>() : await siparisFazlaOzetleri(db, s.flatMap((x) => (x.siparisSatirId === null ? [] : [x.siparisSatirId])));
  const isFazlalari = await isFazlaOzetleri(db, b.duzeltenId !== null ? [] : s.flatMap((x) => (x.siparisSatirId !== null || !fazlalar.has(x.id) || x.fasonIsEmriId === null ? [] : [x.fasonIsEmriId])));
  return {
    belge: { ...await malKabulOzetiCevir(db, b), sahip: await belgeninSahibi(db, k, s.flatMap((x) => x.partiId ?? [])) },
    baslangic: b.tur === 'baslangic' ? await baslangicAyrintisi(db, id) : null,
    satirlar: s.map((x) => ({
      sira: x.sira, malzemeId: x.malzemeId, malzemeAd: ad.get(x.malzemeId) ?? null, sayilanMiktar: x.sayilanMiktar, konumKod: x.konumKod, hareketId: x.hareketId, siparisSatirId: x.siparisSatirId,
      fason: x.fasonCikisHareketId === null || x.fasonMalzemeId === null ? null
        : { malzemeId: x.fasonMalzemeId, malzemeAd: ad.get(x.fasonMalzemeId) ?? null, miktar: x.fasonMiktar!, konumId: x.fasonKonumId!, konumKod: x.fasonKonumKod!, hareketId: x.fasonCikisHareketId,
          hizmetMalzemeId: x.siparisSatirId === null ? null : hizmetKarti.get(x.siparisSatirId) ?? null,
          ...(donusKalemi.has(x.id) ? { emirsizDonus: { kalemId: donusKalemi.get(x.id)!, partiId: x.fasonPartiId } } : {}) },
      partiId: x.partiId,
      partiEtiketi: x.partiId === null ? null : partiEtiketi({ lotNo: x.lotNo, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, uretimEmriId: x.partiEmirId }, emirNoDe(nolar, x.partiEmirId)),
      partiBelgeleri: x.partiId === null ? [] : belgeler.get(x.partiId) ?? [],
      logoDurumu: x.logoDurumu, logoIrsaliyeSatirNo: x.logoIrsaliyeSatirNo, logoIrsaliyeMiktari: x.logoIrsaliyeMiktari, gkk: x.gkk,
      hedefKonum: x.hedefKonumId === null || x.hedefKonumKod === null ? null : { konumId: x.hedefKonumId, kod: x.hedefKonumKod },
      iade: iadesi(x.id),
      fazlaBildirimi: fazlalar.get(x.id) ?? null, fazla: (x.siparisSatirId !== null ? siparisFazlalari.get(x.siparisSatirId) : fazlalar.has(x.id) && x.fasonIsEmriId !== null ? isFazlalari.get(x.fasonIsEmriId) : null) ?? null, fasonIsEmriId: x.fasonIsEmriId,
    })),
  };
}

// ---- Giriş kontrolü (1246; 1251 a, 1252, 1253 a) -------------------------------------------------------------------------------------
// Kalite Merkezi'nin listesi için GKK satırları: kimlik verilmezse karantinada karar bekleyeni olanlar. Yetkiyi çağıran korur.
export interface GirisKontroluSatiri {
  malKabulSatirId: number; malKabulNo: string; malKabulTuru: string; zaman: string; malzemeId: number; partiId: number; partiEtiketi: string | null; sertifikaVar: boolean;
  siparisSatirId: number | null; irsaliyeNo: string | null; irsaliyeTarihi: string | null; miktar: string; bekleyen: string;
}
export async function girisKontroluSatirlari(db: Db, idler: readonly number[] | null): Promise<GirisKontroluSatiri[]> {
  if (idler !== null && idler.length === 0) return [];
  const l = await sorgular.girisKontroluSatirlari(db, idler === null ? null : [...new Set(idler)]);
  const belgeler = await partiBelgeleri(db, l.map((x) => x.partiId));
  return l.map((x) => ({
    malKabulSatirId: x.id, malKabulNo: x.malKabulNo, malKabulTuru: x.malKabulTuru, zaman: x.zaman, malzemeId: x.malzemeId, partiId: x.partiId,
    partiEtiketi: partiEtiketi({ lotNo: x.lotNo, tedarikciPartiNo: x.tedarikciPartiNo, dokumNo: x.dokumNo, uretimEmriId: null }, null),
    sertifikaVar: (belgeler.get(x.partiId) ?? []).length > 0, siparisSatirId: x.siparisSatirId, irsaliyeNo: x.irsaliyeNo, irsaliyeTarihi: x.irsaliyeTarihi,
    miktar: bindenMetin(binde(x.miktar)), bekleyen: bindenMetin(binde(x.bekleyen)),
  }));
}
// Kabul edilen giriş kontrolü lotunun gideceği konum: mal kabul alanı (yoksa haritasız KABUL, kabulKonumu).

// 1252: giriş kontrolünün stok yansıması. Karantinadaki `kaynak` kalitesinden `miktar` kadarı: serbest ya da şartlıysa mal kabul alanına
// taşınır ve kalitesi çevrilir; redse karantinada red olur; iadeyse (yalnız red kaynaktan, 1253 a) tedarikçiye iade çıkışıdır. Miktar
// karantinadaki kullanılabilir bakiyeyi aşarsa hiçbir şey yazılmaz. Yazılan hareketler döner. Yetkiyi çağıran korur.
// 4892: 'hurda' ve 'musteriye_iade' yalnız müşteri iadesinin kararıdır; hurda emre bağlanmaz, emrin fire sayısına girmez.
export type GirisKontroluSonucu = 'serbest' | 'sartli' | 'red' | 'iade' | 'hurda' | 'musteriye_iade';
const RED_CIKISI = { iade: 'tedarikci_iade', hurda: 'fire', musteriye_iade: 'musteriye_iade' } as const;
export async function girisKontroluUygula(db: Db, kisiId: number, g: {
  malKabulSatirId: number; partiId: number; kaynak: 'karar_bekliyor' | 'red'; miktar: string; sonuc: GirisKontroluSonucu; aciklama: string;
}): Promise<number[]> {
  // 3596: karar bekleyenden verilen giriş kontrolü (kabul ya da hatalı) lotun GKK görevini kapatır; red kaynaklı karar ikinci aşamadır.
  if (g.kaynak === 'karar_bekliyor') await gkkLotuBitti(db, g.malKabulSatirId, kisiId);
  if (g.sonuc === 'iade' || g.sonuc === 'hurda' || g.sonuc === 'musteriye_iade') {
    if (g.kaynak !== 'red') throw gecersiz('İade ve hurda çıkışı yalnız red kararından sonra yazılır.');
    const cikis = { partiId: g.partiId, miktar: g.miktar, aciklama: g.aciklama, neden: RED_CIKISI[g.sonuc] };
    const cik = async (): Promise<number[]> => {
      const cikislar = await redCikisi(db, kisiId, cikis);
      // Çıkanın giriş kontrolünün reddi olduğunu olay söyler: aynı lotta başka kaydın kırmızısı da olabilir.
      for (const hareketId of cikislar) await girisKontrolundenBirak(db, { tur: 'mal_kabul', hareketId, kisiId });
      return cikislar;
    };
    return g.sonuc === 'musteriye_iade' ? musteriyeGeriGonder(db, kisiId, g.malKabulSatirId, cik) : cik();
  }
  const kaydi = malKabulKaydi(g.malKabulSatirId);
  if (g.sonuc === 'red') {
    let kalan = binde(g.miktar);
    if (kalan <= 0n) throw gecersiz('Hatalı miktar sıfırdan büyük olmalı.');
    const idler: number[] = [];
    for (const x of (await sorgular.partininKarantinaBakiyeleri(db, g.partiId)).filter((b) => b.kaliteDurumu === g.kaynak)) {
      if (kalan <= 0n) break;
      const b = await sorgular.bakiyeKilitle(db, x.malzemeId, x.konumId, g.partiId, x.statuId, g.kaynak);
      const eldeki = binde(b?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, g.partiId, x.statuId, g.kaynak));
      const miktar = kalan < eldeki ? kalan : eldeki;
      if (miktar <= 0n) continue;
      kalan -= miktar;
      const hareketId = await kaliteDegistir(db, kisiId, { ...x, partiId: g.partiId, kaynak: g.kaynak, hedef: 'red', miktar, uretimEmriId: null, aciklama: g.aciklama });
      await tutmaHareketiniYaz(db, { ...kaydi, olay: 'tut', hareketId, kisiId });
      idler.push(hareketId);
    }
    if (kalan > 0n) throw gecersiz('Hatalı miktar karantinadaki bakiyeyi aşıyor.');
    return idler;
  }
  const tasinan = await karantinadanBirak(db, kisiId, { partiId: g.partiId, hedefKonumId: await kabulKonumu(db), aciklama: g.aciklama, miktar: g.miktar, kaliteDurumu: g.kaynak });
  const satirlar = new Map<string, { konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }>();
  for (const t of tasinan) {
    // Aynı lot birden çok satırla gelmiş olabilir: taşınanın bu satırınki olduğunu olay söyler, açan aşağıdaki çevirmedir.
    await tutmaHareketiniYaz(db, { ...kaydi, olay: 'tut', hareketId: t.hareketId, kisiId });
    const k = `${t.hedefKonumId}:${t.statuId ?? ''}`;
    satirlar.set(k, { konumId: t.hedefKonumId, statuId: t.statuId, kaliteDurumu: t.kaliteDurumu, miktar: (satirlar.get(k)?.miktar ?? 0n) + binde(t.miktar) });
  }
  const cevrilen = await partiKaliteDurumuYap(db, kisiId, {
    partiId: g.partiId, hedef: g.sonuc, aciklama: g.aciklama, satirlar: [...satirlar.values()].map((x) => ({ ...x, miktar: bindenMetin(x.miktar) })),
  });
  for (const c of cevrilen) await girisKontrolundenBirak(db, { tur: 'mal_kabul', hareketId: c.hareketId, kisiId });
  // Serbest kalan lot mal kabuldeki gibi bekleyen emirlere ayrılır; siparişin talebinde seçilen emir öne geçer (işareti kaldırılmışsa ayrılmaz; 4680). Şartlı kabul ayrılmaz.
  if (g.sonuc === 'serbest') {
    const [s] = await sorgular.girisKontroluSatirlari(db, [g.malKabulSatirId]);
    if (s !== undefined) {
      const y = s.siparisSatirId === null ? undefined : (await siparisSatirlarininRezerveSecimi(db, [s.siparisSatirId])).get(s.siparisSatirId);
      // 4829: aynı işlemde red kararı da verilirse siparişe iade yazılır; mal kabuldeki sırayla sipariş, malzemenin ayırma kilidinden önce kilitlenir.
      if (s.siparisSatirId !== null) await siparisTeslimleriniKilitle(db, [s.siparisSatirId]);
      // 4638: giriş kontrolünden serbest kalan lotun ayırması da numaralı Rezerve fişidir.
      await bekleyenlereDagit(db, kisiId, [s.malzemeId], rezerveSecimi(y === undefined ? [] : [{ malzemeId: s.malzemeId, ...y }]), rezerveFisiAc(db));
    }
  }
  return [...tasinan.map((t) => t.hareketId), ...cevrilen.map((c) => c.hareketId)];
}

// 1253 a: kalitenin kararı partinin karantinadaki red bakiyesini kararın çıkış nedeniyle (tedarikçiye ya da müşteriye iade, hurda) düşürür; yoldaki teslime ayrılan
// dokunulmaz. Miktar kullanılabilir red bakiyesini aşarsa hiçbir şey yazılmaz. Yetkiyi çağıran korur.
export async function redCikisi(db: Db, kisiId: number, g: { partiId: number; miktar: string; aciklama: string; neden: (typeof RED_CIKISI)[keyof typeof RED_CIKISI] }): Promise<number[]> {
  let kalan = binde(g.miktar);
  if (kalan <= 0n) throw gecersiz('Çıkış miktarı sıfırdan büyük olmalı.');
  const satirlar = (await sorgular.partininKarantinaBakiyeleri(db, g.partiId)).filter((x) => x.kaliteDurumu === 'red');
  await siraliKilitle(db, ...satirlar.map((x) => ({ ...x, partiId: g.partiId })));
  const plan: { s: (typeof satirlar)[number]; miktar: bigint }[] = [];
  for (const x of satirlar) {
    if (kalan <= 0n) break;
    const b = await sorgular.bakiyeKilitle(db, x.malzemeId, x.konumId, g.partiId, x.statuId, 'red');
    const eldeki = binde(b?.miktar ?? '0') - binde(await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, g.partiId, x.statuId, 'red'));
    const miktar = kalan < eldeki ? kalan : eldeki;
    if (miktar <= 0n) continue;
    kalan -= miktar;
    plan.push({ s: x, miktar });
  }
  if (kalan > 0n) throw gecersiz('Karantinadaki red bakiyesi bu miktara yetmiyor.');
  const idler: number[] = [];
  for (const { s: x, miktar } of plan) {
    idler.push(await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: x.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: g.partiId, partiSecimi: 'kisi', kaynakKonumId: x.konumId,
      kaynakStatuId: x.statuId, kaynakKaliteDurumu: 'red', cikisNedeni: g.neden, aciklama: g.aciklama,
    })));
    await bakiyeDegistir(db, { malzemeId: x.malzemeId, konumId: x.konumId, partiId: g.partiId, statuId: x.statuId, kaliteDurumu: 'red', fark: -miktar });
  }
  return idler;
}

// ---- Üretim girişi (DEP-47, DEP-48, DEP-52): kaynak hazır olana kadar elle --------------------------------------------------------
export async function uretimGirisi(db: Db, kisiId: number, g: UretimGirisiKomutu): Promise<HareketCevabi> {
  const malzemeId = Number(g.malzemeId);
  const o = await malzemeOzeti(db, malzemeId);
  if (!o) throw dogrulama('Malzeme kartı bulunamadı.', 'malzemeId');
  if (o.tur !== 'mamul' && o.tur !== 'yarimamul') throw dogrulama('Üretim girişi yalnız yarı mamul ve mamul için yapılır.', 'malzemeId');
  if (!(await malzemeKullanilabilirMi(db, malzemeId))) throw gecersiz(`${o.ad ?? o.kod}: kart kullanılabilir değil.`);
  const konumId = g.konumId === undefined ? await varsayilanKonum(db, 'URETIM') : Number(g.konumId);
  await aktifKonum(db, konumId, 'konumId');
  const emir = Number(g.uretimEmriId);
  await emirVarDenetle(db, emir);
  const miktar = bindenMetin(binde(g.miktar));
  // 21.4: emrin kendi ürünü sayım ve tamamlamayla da girer; elle giriş adedi aşmaz. Tamamlamayla aynı kilit: eşzamanlı iki giriş
  // sınırı birlikte aşamaz.
  const e = await uretimEmriOzeti(db, emir);
  if (e !== null && e.malzemeNo === malzemeId) await sorgular.emirTamamlamaKilidi(db, emir);
  const durumEngeli = e === null ? null : uretimGirisiDurumEngeli(e.durum, (await kapanisSonuclari(db, [emir])).get(emir) != null);
  if (durumEngeli) throw cakisma(durumEngeli);
  // Ürünü tanımlı olmayan emirde ağaç bilinmez; kart denetimi ürünlü emirde yapılır.
  if (e !== null && e.malzemeNo !== null) {
    const kartlar = new Set([e.malzemeNo, ...[...(await emirDugumleri(db, emir)).values()].flatMap((d) => (d.malzemeNo === null ? [] : [d.malzemeNo]))]);
    const kartEngeli = uretimGirisiKartEngeli(o.tur, malzemeId, kartlar);
    if (kartEngeli) throw dogrulama(kartEngeli, 'malzemeId');
  }
  const kesir = uretimGirisiKesirEngeli(miktar, o.birim?.toLocaleLowerCase('tr') === 'adet' || e?.malzemeNo === malzemeId);
  if (kesir) throw dogrulama(kesir, 'miktar');
  if (e !== null && e.malzemeNo === malzemeId) {
    const asim = uretimGirisiEngeli(uretimGirisiHedefi(e.durum, e.saglamAdet, e.adet), await sorgular.emirUretimGirisi(db, emir, malzemeId), miktar, await girmeyenBitmis(db, emir));
    if (asim) throw dogrulama(asim, 'miktar');
  }
  return korumali(async () => {
    const parti = await partiBulVeyaAc(db, { malzemeId, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, uretimEmriId: emir, kisiId });
    const id = await sorgular.hareketYaz(db, hareket({ tur: 'giris', malzemeId, miktar, kisiId, partiId: parti, partiSecimi: 'giris', hedefKonumId: konumId, girisKaynagi: 'uretim', uretimEmriId: emir }));
    await bakiyeDegistir(db, { malzemeId, konumId, partiId: parti, fark: binde(miktar) });
    return { hareketIdler: [id], onayliEksi: false };
  });
}
