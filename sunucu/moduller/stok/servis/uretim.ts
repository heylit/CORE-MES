import { type Db } from '#cekirdek/db.ts';
import {
  UygulamaHatasi,
  bagimliKayit,
  bulunamadi,
  cakisma,
  dogrulama,
  gecersiz,
  yetkiYok,
} from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  kapsamDisiysaReddet,
  kapsamSuzgeci,
  kapsamdaMi,
  kisininKapsami,
} from '#cekirdek/kapsam.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { type KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AcilanKart,
  EmirTamamlaKomutu,
  EmirTamamlamaCevabi,
  HareketCevabi,
  IsMalzemeleriCevabi,
  IsMalzemesiIsteGovdesi,
  KaliteDurumu,
  RezerveEtKomutu,
  RezerveKaldirKomutu,
  RezervelerCevabi,
  SahipsizStatuluCevabi,
  TeslimAlGovdesi,
  TeslimCevabi,
  TeslimGonderGovdesi,
  TeslimReddetGovdesi,
  UretimHazirligiCevabi,
  UretimHazirligiGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import type { StatulerCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import {
  istasyonGetir,
  istasyondakiKisiler,
  kisininIzinliIsMerkezleri,
} from '../../istasyonlar/disari.ts';
import { numaraAl, sistemAyariOku } from '../../ayarlar/disari.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import {
  kisiAdlari,
  kisilerinIslemleri,
  rollerVeBayraklari,
  rollerdekiKisiler,
} from '../../kisiler/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  UST_KAYIT_ISLEM,
  acikAdimKalanlari,
  acikKolaAyrilan,
  adimKararSayaclari,
  adimKokleri,
  adimUretimBilgileri,
  adimUretimBilgisi,
  adimdaKatilmisKollar,
  adimdakiAdet,
  adimdakiParcaKollari,
  adimdakiPay,
  adimliEmirAyrintisi,
  araAdimKokleri,
  aralikAdetleri,
  baslatmaDenetle,
  bilesenIkameleri,
  birlesmeBaglari,
  bolunmeAileleri,
  bolunmeAilesi,
  emirDilimi,
  emirDugumleri,
  emirDurumlari,
  emirMalzemeIhtiyaci,
  emirMalzemeleri,
  emirNolari,
  emirOzeti,
  emirlerinBirlesmisKollari,
  emirlerinDugumleri,
  emirlerinIsEmriIdleri,
  emirlerinKatildigi,
  emirlerinMalzemeIhtiyaci,
  emrinBirlesmisKollari,
  hurdaKararlari,
  isEmriOzeti,
  isEmriOzetleri,
  kapanisSonuclari,
  parcayiBirakanEmirler,
  parcayiUsttenAlanKollar,
  uretimEmriOzeti,
  uretimEmriOzetleri,
  ustleriyleStoktanOnceKilitle,
  usttenGelenOnculler,
} from '../../uretim-emirleri/disari.ts';
import {
  emriStoktanOnceKilitle,
  stogaYansiyanlari,
  ustleriPaylas,
} from '../../uretim-emirleri/disari.ts';
import type { AcikAdimKalani, ParcaninAdimi } from '../../uretim-emirleri/disari.ts';
import type { RezerveSecimi } from '../kurallar.ts';
import {
  BITIS_GERI_ALINDI_NEDENI,
  BOSTA_KALMADI_NEDENI,
  type BaslatmaEksigi,
  EMIR_BITTI_NEDENI,
  type ElleVerilen,
  type GelenOrani,
  type HavuzAkisi,
  ISTEK_GECIS_KAYNAKLARI,
  KARTSIZ_ALMA,
  KARTSIZ_BASLATMA,
  KARTSIZ_TESLIM,
  LOT_PARCASI_YERINDE_DEGIL,
  type MirasHali,
  type MirasParca,
  type OncekiHurda,
  type PlanMirasi,
  type ReceteGirdisi,
  type RedKaydi,
  type TasimaKaynagi,
  type UretimAdimPlani,
  adetMiktari,
  adimKalanIhtiyaci,
  ayrilanEngeli,
  ayrilanSiniri,
  ayrilanUyarisi,
  baslatmaEksikUyarisi,
  baslatmaEksikleri,
  baslatmaKartiEngeli,
  binde,
  bindenMetin,
  birikimliMiktar,
  birimTopla,
  bolunmePayi,
  cikisOnerisi,
  dalliAdimPlani,
  eksiOnceGeriAlimi,
  eksiOnceGeriCevir,
  eksiYeri,
  eksikGirdiEngeli,
  eksilenAdet,
  enAzGeriPayi,
  enKotuKalite,
  fazlaCikislar,
  gelecekHamPayi,
  gelenBirimi,
  gelenOrani,
  geriCevirmeKaliteleri,
  girdiSec,
  gkkBekleyenDonusEngeli,
  hangiLotla,
  havuzAkisi,
  hedefAdimEngeli,
  hurdaDahaCok,
  hurdaliIhtiyac,
  hurdayiCevir,
  ihtiyacToplami,
  iptalKartIletisi,
  isMalzemesiYeterli,
  istasyondanBeklenen,
  istegeKalan,
  istekAcilisDurumu,
  istekGecisEngeli,
  istekListeEngeli,
  istekliTeslimEngeli,
  istenecekGirdi,
  istenenFazlaNotu,
  kalanSarf,
  kalanSarfi,
  kaliteSirasi,
  kapaliIsIletisi,
  kartFazlaNotu,
  kartGerekir,
  kartLotuSec,
  kartPayliSatir,
  kaynaklardanAl,
  kendiHaldenHurda,
  kolEksisiUstten,
  konumdakiPay,
  kullanilabilirGirdi,
  mirasCekileni,
  mirasEksigi,
  mirasEksigiUyarisi,
  mirasGeriPayi,
  mirasGirmeyeni,
  mirastanCekilecek,
  oranliAdet,
  oranliGirdi,
  parcaMirasi,
  partiSec,
  planaSayilirMi,
  raftaKalanRedler,
  reddenAlinabilir,
  refakatEtiketi,
  refakatSayimEngeli,
  refakatTeslimEngeli,
  rezerveSecimi,
  rezerveSiniri,
  sahipsizStatuluHesapla,
  sarfKapanisEngeli,
  satirBasinaTek,
  sayimArtisPlani,
  sayimAzalisPlani,
  statuAkisi,
  stoklanirMi,
  tamamlamaEngeli,
  tasimaKaynagi,
  tasinanMahsubu,
  tekSeferdekiMiktar,
  teslimAlimMiktariEngeli,
  teslimAlmaEngeli,
  teslimBolmesi,
  teslimFazlasi,
  teslimKapanisEngeli,
  uretimAdimPlani,
  yerindeKalan,
  yuvarlamaPayi,
} from '../kurallar.ts';
import { calisilanLotEngeli } from '../uretim-lotu-kurallar.ts';
import {
  type BolunenLot,
  bugunkuLot,
  hammaddeLotuKarti,
  hazirlikIstekleriniKapat,
  hazirlikIstekleriniKilitle,
  kapananLotStogunuTasi,
  lotGonderimiCoz,
  lotTeslimPartisi,
  lotaDevret,
  lotuBol,
  lotuKilitle,
  numarasizKartAcilmaz,
  verisHazirla,
  verisLotDogurur,
  verisPartisi,
  veristeDogur,
} from './uretim-lotu.ts';
import { girmeyenBitmis } from '../devreye-girmeyen.ts';
import * as sorgular from '../sorgular.ts';
import { akisAraAlanlari, akisTeslimIziYaz } from '../sorgular/uretim-akisi/sorgular.ts';
import { type AdimRotaYeri, adimRotaYerleri } from './rota-yeri.ts';
import { baslatmaLotlari, lotAdlari } from './baslatma-karti.ts';
import { kartKalanlari, kartPayiniDenetle, numarasizLotluKart } from './kart-payi.ts';
import type { BakiyeHam, IstekHam, TeslimHam } from '../sorgular.ts';
import { adimParcasi } from './dis-akis.ts';
import { biraktigiPay } from './birakilan-parca.ts';
import { emirAilesi, lotuEmriyle, lotunEmriniKilitle, paylaraBol } from './kol-emri.ts';
import { fazlaGirisleriKaldir } from './donen-fazla.ts';
import {
  type DonenHurdasi,
  azalaninHurdasiniDus,
  donenHurdayiDus,
  donenHurdayiGeriAl,
} from './donen-hurda.ts';
import {
  type DonenSayimi,
  donenAilesiniKilitle,
  donenParcayiAl,
  donenParcayiGeriTasi,
} from './donen-parca.ts';
import { ortuluParcalar } from './lotsuz-eksi.ts';
import * as adimOkumasi from './adim-okumasi.ts';
import {
  gorunurUyari,
  malzemeYokGec,
  operatorUyarisiAcik,
  siradakiIsEmri,
  terminalMalzemeYokGecer,
  teslimsizBaslatmaGec,
} from '../../uretim-emirleri/disari.ts';
import {
  eksiKapanisiHazirla,
  eksiKapanisiKilitleri,
  eksiYerleriniKilitle,
  eksiyiKapat,
  ilerleyinceEksiyiKapat,
  isBitinceAileninEksisiniKapat,
  kolDonunceEksiyiKapat,
  lotsuzAcik,
  teslimdenAlanKollariKilitle,
} from './eksi-kapat.ts';
import { geriDonenAyirmayiSinirla, hamBekleyenler } from './verilen.ts';
import {
  type ElleZinciri,
  adiminHavuzu,
  aileElleOkumasi,
  birimi,
  elleHamBirlestir,
  elleHamGeriVer,
  elleHamPaylastir,
  elleSarfi,
  elleZinciri,
  firesizIhtiyac,
  havuzMahsubu,
  sayilincaGidisEksisiniKapat,
} from './elle-payi.ts';
import { elleMahsubu, havuzdaAsan } from './elle-sayimi.ts';
import { uretimGirisi } from './giris.ts';
import {
  bakiyeDegistir,
  belgeNo,
  hareket,
  kilitliEksik,
  korumali,
  siraliKilitle,
  sktBugun,
  teslimYaz,
  uretimPartisi,
} from './ortak.ts';
import {
  istisnayiTekLotaBagla,
  kartAdedi,
  receteDenetimi,
  receteDisiIzi,
  refakatKartlariniBirlestir,
  refakatPartileriCevir,
  tekLotIzi,
} from './refakat.ts';
import { hamKullanilir, hamPaylariniOku } from './ham-payi.ts';
import { geriCevirmePaylari } from './geri-cevirme-payi.ts';
import {
  type KaynakSatiri,
  kapaliIsFazlaAlmaz,
  kapaliIsSiniri,
  kapaliIseHamGider,
} from './kapali-is.ts';
import { artanDokumuOku, dokumunDefteri, type ArtanDefteri } from './artan-defteri.ts';
import {
  type ArtanBeklentisi,
  bekleyenArtanlar,
  isinArtanIstekleriniKapat,
} from './artan-istegi.ts';
import { artandanAyrilmasin, artaniAsmasin, buradakiArtanNotu } from './artan-kapisi.ts';
import {
  aileSiniri,
  emirSecimiIste,
  emrinDuranEksisi,
  emrinOrtuluPayi,
  emrinSatirPayi,
  emrinStatuPayi,
  kaynakPaylari,
  kullanilabilirRezervler,
  lotsuzdaDuran,
  sartliPayiniDenetle,
  teslimEmriCoz,
  yerdekiPayiniAsmasin,
} from './rezerv-emri.ts';
import {
  banaGelenler,
  birakmaItirazSuresi,
  depodakiMiktar,
  istasyonKodlari,
  istasyonKonumuBul,
  istenebilirKart,
  kalaniAc,
  kapsamOku,
  kapsamdakiIstasyonlar,
  kisiKoduCoz,
  serbestDenetle,
  teslimOku,
  yerCoz,
} from './teslim.ts';

// ---- Emir tamamlama (EK "Stok ve tamamlama"): bitmiş emrin kalan sarfı ve çıktısı tek işlemde ------------------------------------
interface TamamlamaPlani {
  cevap: EmirTamamlamaCevabi;
  sarflar: { malzemeId: number; konumId: number; partiId: number | null; miktar: string }[];
}
// Yalnız okuma hesabında (sayaç) verilir; yazan komut her zaman taze okur.
export interface TamamlamaOnbellegi {
  bakiye: Map<number, BakiyeHam[]>;
  ozet: Map<number, KatalogMalzemeOzeti>;
}
export async function onbellekliOzetler(db: Db, idler: number[], onbellek?: TamamlamaOnbellegi): Promise<Map<number, KatalogMalzemeOzeti>> {
  if (!onbellek) return malzemeOzetleri(db, idler);
  const eksik = [...new Set(idler)].filter((id) => !onbellek.ozet.has(id));
  if (eksik.length > 0) for (const [id, o] of await malzemeOzetleri(db, eksik)) onbellek.ozet.set(id, o);
  return new Map(idler.flatMap((id) => { const o = onbellek.ozet.get(id); return o === undefined ? [] : [[id, o] as const]; }));
}
async function onbellekliBakiyeler(db: Db, malzemeId: number, onbellek?: TamamlamaOnbellegi): Promise<BakiyeHam[]> {
  if (!onbellek) return sorgular.serbestBakiyeler(db, malzemeId);
  let b = onbellek.bakiye.get(malzemeId);
  if (b === undefined) { b = await sorgular.serbestBakiyeler(db, malzemeId); onbellek.bakiye.set(malzemeId, b); }
  return b;
}
// Açık emrin plana göre kalan ihtiyacı ve en eski girişten karşılanan: yalnız iş kutusu sayacı (eksik malzemeli emir) için bir öngörüdür,
// tüketim yazmaz. Tamamlama fiili tüketimle kapanır (K-1 a, aşağıda).
export async function kalanIhtiyacPlani(
  db: Db, ihtiyac: Map<number, bigint>, verilen: Map<number, bigint>, ozet: Map<number, KatalogMalzemeOzeti>, onbellek?: TamamlamaOnbellegi,
): Promise<Pick<TamamlamaPlani, 'sarflar'> & { bilesenler: EmirTamamlamaCevabi['bilesenler'] }> {
  const sarflar: TamamlamaPlani['sarflar'] = [];
  const bilesenler: EmirTamamlamaCevabi['bilesenler'] = [];
  for (const [malzemeId, brut] of ihtiyac) {
    const o = ozet.get(malzemeId);
    const hizmet = o !== undefined && !stoklanirMi(o.tur);
    const v = verilen.get(malzemeId) ?? 0n;
    const kalan = hizmet ? 0n : kalanSarf(brut, v);
    let mevcut = 0n;
    let alinan = 0n;
    if (kalan > 0n) {
      const b = await onbellekliBakiyeler(db, malzemeId, onbellek);
      const o2 = cikisOnerisi(b.map((x) => ({ bakiyeId: x.id, konumId: x.konumId, konumKod: x.konumKod, konumTur: x.konumTur, partiId: x.partiId, partiEtiketi: null, miktar: x.miktar, ilkGiris: x.ilkGiris, sonKullanma: x.sonKullanma })), bindenMetin(kalan), sktBugun());
      mevcut = binde(o2.mevcut);
      for (const a of o2.oneriler) {
        sarflar.push({ malzemeId, konumId: a.konumId, partiId: a.partiId, miktar: a.miktar });
        alinan += binde(a.miktar);
      }
    }
    bilesenler.push({
      malzemeId, malzemeAd: o?.ad ?? o?.kod ?? null, hizmet, brut: bindenMetin(brut), verilen: bindenMetin(v), kalan: bindenMetin(kalan),
      mevcut: bindenMetin(mevcut), eksik: bindenMetin(kalan - alinan),
    });
  }
  return { sarflar, bilesenler };
}
// K-1 a (1385): emrin hammadde tüketimi fiilidir: terminalde düşülen ve hurdanın fire çıkışı (emre verilmiş net sarf). Plandaki fire
// payı tüketim sayılmaz; tamamlama sarf yazmaz, yalnız çıktıyı girer. Brüt plan bilgisi olarak gösterilir, kalan her zaman sıfırdır.
// Böylece tamamlamanın istasyondaki malzemeyi görmeden depodan ikinci kez düşmesi (S-2) de ortadan kalkar.
const SIFIR = bindenMetin(0n);
function bilesenPlani(
  ihtiyac: ReadonlyMap<number, bigint>, verilen: ReadonlyMap<number, bigint>, ozet: ReadonlyMap<number, KatalogMalzemeOzeti>,
): Pick<TamamlamaPlani, 'sarflar'> & { bilesenler: EmirTamamlamaCevabi['bilesenler'] } {
  const bilesenler: EmirTamamlamaCevabi['bilesenler'] = [];
  for (const [malzemeId, brut] of ihtiyac) {
    const o = ozet.get(malzemeId);
    const hizmet = o !== undefined && !stoklanirMi(o.tur);
    bilesenler.push({
      malzemeId, malzemeAd: o?.ad ?? o?.kod ?? null, hizmet, brut: bindenMetin(brut), verilen: bindenMetin(verilen.get(malzemeId) ?? 0n), kalan: SIFIR,
      mevcut: SIFIR, eksik: SIFIR,
    });
  }
  return { sarflar: [], bilesenler };
}
async function tamamlamaPlani(db: Db, emirId: number, ciktiMiktari?: string, onbellek?: TamamlamaOnbellegi): Promise<TamamlamaPlani> {
  const emir = await uretimEmriOzeti(db, emirId);
  if (emir === null) throw bulunamadi('Üretim emri bulunamadı.');
  if (emir.malzemeNo === null) throw gecersiz('Bu emrin ürün kartı yok (eski emir); stokta tamamlanmaz.');
  const ihtiyac = ihtiyacToplami(((await emirMalzemeIhtiyaci(db, emirId)) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })));
  const verilen = new Map<number, bigint>();
  for (const p of await sorgular.emrinPartileri(db, emirId)) verilen.set(p.malzemeId, (verilen.get(p.malzemeId) ?? 0n) + binde(p.miktar));
  const ozet = await onbellekliOzetler(db, [emir.malzemeNo, ...ihtiyac.keys()], onbellek);
  const { sarflar, bilesenler } = bilesenPlani(ihtiyac, verilen, ozet);
  const girilen = binde(await sorgular.emirUretimGirisi(db, emirId, emir.malzemeNo));
  // Çıktı emrin sağlam adedine göre girer (fire düşülmüş, bitmiş emirde dolu); bitmemiş emirde adet gösterilir, engel zaten vardır.
  // Devreye alırken "girme" denen parça yeniden önerilmez (4760).
  const girmeyen = await girmeyenBitmis(db, emirId);
  const hedef = BigInt(Math.max((emir.saglamAdet ?? emir.adet) - girmeyen, 0)) * 1000n;
  const kalanCikti = hedef > girilen ? hedef - girilen : 0n;
  // Sağlam adedi girmiş ve sarfı kalmamış emir tamamlanmıştır (hepsi fire olmuş emirde sağlam 0'dır).
  const tamam = girilen >= hedef && sarflar.length === 0;
  const girecek = tamam ? 0n : ciktiMiktari === undefined ? kalanCikti : binde(ciktiMiktari);
  if (girecek > kalanCikti) throw dogrulama(`Sağlam adet emrin girilmemiş adedini (${bindenMetin(kalanCikti)}) aşamaz.`, 'miktar');
  const engel = tamamlamaEngeli({
    durum: emir.durum, eksikVar: bilesenler.some((b) => binde(b.eksik) > 0n), yapilacakVar: girecek > 0n || sarflar.length > 0,
  });
  const urun = ozet.get(emir.malzemeNo);
  return {
    sarflar,
    cevap: {
      emir: { id: emir.id, emirNo: emir.emirNo, durum: emir.durum, adet: emir.adet, malzemeId: emir.malzemeNo, malzemeAd: urun?.ad ?? urun?.kod ?? null },
      cikti: { girilen: bindenMetin(girilen), kalan: bindenMetin(girecek), girmeyen }, bilesenler, engel,
    },
  };
}
// 3437: alternatifle ikame edilen bileşen ekranda "Alternatif: <kod> (istenen <kod>)" notuyla görünür; istenen kart yalnız ikame kaydındadır.
export async function emirTamamlamaOku(db: Db, emirId: number): Promise<EmirTamamlamaCevabi> {
  const cevap = (await tamamlamaPlani(db, emirId)).cevap;
  const ikameler = await bilesenIkameleri(db, [emirId]);
  const ozet = ikameler.length === 0 ? new Map<number, KatalogMalzemeOzeti>() : await malzemeOzetleri(db, ikameler.flatMap((k) => [k.anaMalzemeNo, k.alternatifMalzemeNo]));
  const bilesenler = cevap.bilesenler.map((b) => {
    const k = ikameler.find((x) => x.alternatifMalzemeNo === b.malzemeId);
    const alinan = k === undefined ? undefined : ozet.get(k.alternatifMalzemeNo);
    const istenen = k === undefined ? undefined : ozet.get(k.anaMalzemeNo);
    return { ...b, ikame: alinan === undefined || istenen === undefined ? null : { kod: alinan.kod, istenenKod: istenen.kod, kart: k!.kart?.metin ?? null } };
  });
  return { ...cevap, bilesenler };
}
// Uç giriş işlemiyle açılır; çıkış işlemi de istenir (yetki K-1 a öncesiyle aynı kalır, genişletilmez). K-1 a: tamamlama sarf yazmaz,
// yalnız sağlam adedin girilmemiş kısmını girer. Hesap emir kilidi alındıktan sonra yeniden yapılır.
export async function emirTamamla(db: Db, k: Kullanici, emirId: number, g: EmirTamamlaKomutu): Promise<HareketCevabi> {
  if (!islemVarMi(k, 'stok.cikis')) throw yetkiYok('Stokta tamamlama için stok çıkış yetkisi de gerekir.');
  await sorgular.emirTamamlamaKilidi(db, emirId);
  const plan = await tamamlamaPlani(db, emirId, g.miktar);
  if (plan.cevap.engel !== null) throw cakisma(plan.cevap.engel, { bilesenler: plan.cevap.bilesenler });
  // DEP-36 kapsamı sarf yazılmasa da korunur: kapsam dışındaki emri tamamlayamaz.
  await sarfEmriDenetle(db, k.id, emirId);
  const hareketIdler: number[] = [];
  if (binde(plan.cevap.cikti.kalan) > 0n) {
    const giris = await uretimGirisi(db, k.id, { uretimEmriId: emirId, malzemeId: plan.cevap.emir.malzemeId, miktar: plan.cevap.cikti.kalan });
    hareketIdler.push(...giris.hareketIdler);
  }
  return { hareketIdler, onayliEksi: false };
}

// Emre yabancı anahtar Aşama 2'de gelir (STK6 b: emir modeli değişiyor); o zamana kadar emrin varlığını sahibi söyler.
export async function emirVarDenetle(db: Db, id: number | null): Promise<void> {
  if (id !== null && (await emirOzeti(db, id)) === null) throw bulunamadi('Üretim emri bulunamadı.');
}
// DEP-36: üretime sarfı yalnız emrin iş merkezi kişinin kapsamındaysa yazar.
export async function sarfEmriDenetle(db: Db, kisiId: number, id: number | null): Promise<void> {
  if (id === null) return;
  const emir = await emirOzeti(db, id);
  if (emir === null) throw bagimliKayit('Üretim emri bulunamadı.');
  const kapanis = sarfKapanisEngeli((await kapanisSonuclari(db, [id])).get(id) != null);
  if (kapanis !== null) throw cakisma(kapanis);
  const istasyon = await istasyonGetir(db, emir.istasyonId);
  kapsamDisiysaReddet(await kisininKapsami(db, kisiId, kisininIzinliIsMerkezleri), istasyon?.isMerkeziId ?? null);
}

// ---- Üretime hazırlık (kart #1289) ------------------------------------------------------------------------------------------------
// Adımın girdileri istasyonda serbest (statüsüz, yoldaki teslime ayrılmamış) miktarla karşılaştırılır; bir adetlik yoksa eksiktir.
async function baslatmaGirdiEksikleri(db: Db, uretimEmriId: number, isEmriId: number, istasyonId: number, adet: number): Promise<BaslatmaEksigi[]> {
  const bilgi = await adimBilgisi(db, isEmriId);
  if (bilgi === null || bilgi.girdiler.length === 0) return [];
  // Hizmet stoklanmaz: istasyona gelmesi beklenmez.
  const kartlar = await malzemeOzetleri(db, [...new Set(bilgi.girdiler.map((g) => g.malzemeNo))]);
  const girdiler = bilgi.girdiler.filter((g) => stoklanirMi(kartlar.get(g.malzemeNo)?.tur ?? ''));
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  // 4337: üste birleşmiş kolun partisi üstün sarfına girer (4335 D2); uyarı da onu sayar, yoksa "eksik" görünür.
  const kollar = await emrinBirlesmisKollari(db, uretimEmriId);
  const istasyonda = new Map<number, bigint>();
  for (const m of new Set(girdiler.map((g) => g.malzemeNo))) {
    const satirlar = konumId === null ? [] : (await sorgular.uretimGirdiKaynaklari(db, m, null, konumId, uretimEmriId, false, false, kollar)).filter((k) => k.konumId === konumId);
    istasyonda.set(m, await emreDusenToplam(db, m, null, uretimEmriId, kollar, satirlar));
  }
  // Çok katmanlı emirde alt düğümün girdisi alt parça başınadır: emrin bütün adedi kök başına adetle çarpılır (1476-C). Dal çarpanı
  // malzemeyi çarpmaz (1333 a): tek katmanlı emirde ve kökte emir adedi.
  const carpan = Number((await emirDugumleri(db, uretimEmriId)).get(bilgi.opNo)?.birimCarpani ?? 1);
  // B-2501-3: istek emrin kalan ihtiyacıdır (kopyanın fire payı eklenir, emre verilmiş sarf düşülür); kopyası okunamayan emirde adet x miktar.
  const ihtiyac = await emirMalzemeIhtiyaci(db, uretimEmriId);
  const verilen = new Map<number, bigint>();
  for (const m of new Set(girdiler.map((g) => g.malzemeNo))) verilen.set(m, binde(await sorgular.emrinNetSarfi(db, uretimEmriId, m)));
  const kalanlar = ihtiyac === null ? undefined : adimKalanIhtiyaci(ihtiyac, bilgi.opNo, verilen);
  const elle = await elleVerilenleriOku(db, [uretimEmriId]);
  const verilenler = new Map(girdiler.flatMap((g) => { const v = elle.girdi(uretimEmriId, g.malzemeNo); return v === undefined ? [] : [[g.malzemeNo, v] as const]; }));
  // 5167: sayımın durmayacağı kadar küçük eksik (işlerin ayrı ayrı yuvarlanması) başlatmada da eksik değildir.
  const gercek: BaslatmaEksigi[] = [];
  for (const e of baslatmaEksikleri(girdiler, istasyonda, BigInt(Math.round(adet * carpan * 1000)), kalanlar, verilenler)) {
    // Yuvarlama iş başına en çok bir binde kaydırır: bir tam birimi bulan eksik gerçektir, ailenin sayımları okunmaz.
    if (e.istenecek >= 1000n) { gercek.push(e); continue; }
    const birim = girdiler.filter((g) => g.malzemeNo === e.malzemeId).map((g) => gelenBirimi(g.miktar, undefined, undefined)).reduce(birimTopla);
    if (await yuvarlamaDisi(db, { uretimEmriId, isEmriId }, { malzemeId: e.malzemeId, statuId: null, hedefStatuId: null, birim }, e.istenecek, null) > 0n) gercek.push(e);
  }
  return gercek;
}
// 4675: emre elle verilen malzemenin okuması; başlatma denetimi, iş malzemeleri, hazırlık maddesi ve uyarı aynı okumayı kullanır. Emir
// sayısından bağımsız sorgu; elle verilen yoksa tek sorgu. Yalnız okur: sayımın kendi hesabı (elleZinciri) kilitlidir ve ondan ayrıdır.
export interface ElleOkumasi {
  girdi: (uretimEmriId: number, malzemeId: number) => ElleVerilen | undefined;
  // Önceki adımın parçası: elle verilen o adımda çevrilmediği için buraya en çok ihtiyaç eksi elle verilen kadar gelir.
  tasinan: (uretimEmriId: number, malzemeId: number, statuId: number | null) => ElleVerilen | undefined;
}
export async function elleVerilenleriOku(db: Db, uretimEmriIdler: readonly number[]): Promise<ElleOkumasi> {
  const akislar = new Map<string, HavuzAkisi[]>();
  const satirlar = uretimEmriIdler.length === 0 ? [] : await sorgular.emirlerinElleAkisi(db, uretimEmriIdler);
  for (const { uretimEmriId, malzemeId, miktar, ...a } of satirlar) {
    const anahtar = `${uretimEmriId}:${malzemeId}`;
    akislar.set(anahtar, [...(akislar.get(anahtar) ?? []), { ...a, miktar: binde(miktar) }]);
  }
  // 5010: bölünmüş işte elle verilen üst emirde durabilir; o emirler sayımın hesabından okunur.
  const aile = uretimEmriIdler.length === 0 ? new Map() as Awaited<ReturnType<typeof aileElleOkumasi>> : await aileElleOkumasi(db, uretimEmriIdler);
  if (akislar.size === 0 && aile.size === 0) return { girdi: () => undefined, tasinan: () => undefined };
  const emirler = [...new Set(satirlar.map((x) => x.uretimEmriId))];
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirler);
  const isEmriIdleri = [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat();
  const bilgiler = await adimBilgileri(db, isEmriIdleri);
  const adetler = await aralikAdetleri(db, 'is_emri', isEmriIdleri, '-infinity', 'infinity');
  const kararlar = new Map([...(await adimKararSayaclari(db, emirler)).values()].flat().map((x) => [x.isEmriId, x]));
  const sayilan = new Map<string, bigint>();
  for (const [id, b] of bilgiler) {
    const a = adetler.get(id);
    const saglam = BigInt((a?.saglam ?? 0) + (kararlar.get(id)?.kararBekliyor ?? 0) + (kararlar.get(id)?.red ?? 0)) * 1000n;
    for (const [i, g] of b.girdiler.entries()) {
      const anahtar = `${b.uretimEmriId}:${g.malzemeNo}`;
      // Hurda yalnız taşınanı (ilk adımın ilk girdisi) çeker.
      const hurda = i === 0 && b.oncekiOpNolari.length === 0 ? adetMiktari(BigInt(a?.hurda ?? 0) * 1000n, g.miktar) : 0n;
      sayilan.set(anahtar, (sayilan.get(anahtar) ?? 0n) + adetMiktari(saglam, g.miktar, g.bolen) + hurda);
    }
  }
  const oku = (uretimEmriId: number, malzemeId: number): (ElleVerilen & { akis: HavuzAkisi[] }) | undefined => {
    const akis = akislar.get(`${uretimEmriId}:${malzemeId}`);
    if (akis === undefined) return undefined;
    const ihtiyac = ihtiyacToplami((ihtiyaclar.get(uretimEmriId) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut }))).get(malzemeId) ?? null;
    const { elle, cekilen } = havuzAkisi(akis, null);
    return { akis, elle, ihtiyac, cekilen };
  };
  return {
    girdi: (e, m) => { if (aile.has(e)) return aile.get(e)!.get(m)?.get(null); const v = oku(e, m); return v && { elle: v.elle, ihtiyac: v.ihtiyac, cekilen: v.cekilen, sayilan: sayilan.get(`${e}:${m}`) ?? 0n }; },
    tasinan: (e, m, statuId) => { const bolunmus = aile.get(e)?.get(m)?.get(statuId); if (bolunmus !== undefined) return bolunmus; const v = oku(e, m); return v && { elle: v.elle, ihtiyac: v.ihtiyac, ...(statuId === null ? { cekilen: v.cekilen } : statuAkisi(v.akis, statuId)) }; },
  };
}

// Terminal başlatmadan önce sorar: her eksik girdi için istasyona malzeme isteği bir kez açılır (aynı adım ve malzeme ikinci istek açmaz,
// kapanmış istek yeniden açılmaz). İsteği depo karşılar, istasyon teslim alınca başlatılır.
export async function uretimHazirligi(db: Db, k: Kullanici, g: UretimHazirligiGovdesi): Promise<UretimHazirligiCevabi> {
  const istasyonId = Number(g.istasyonId);
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist || !ist.aktif) throw dogrulama('İstasyon bulunamadı ya da pasif.', 'istasyonId');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  await emriStoktanOnceKilitle(db, Number(g.uretimEmriId));
  const emir = await uretimEmriOzeti(db, Number(g.uretimEmriId));
  if (!emir) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  // Kapanan emre istek açılmaz (5245); başlatmayı emrin durumu reddeder.
  if (emir.durum === 'bitti' || emir.durum === 'iptal' || emir.siradakiIsEmriId === null) return { hazir: true, eksikler: [] };
  // Sıradaki adım bu istasyonun değilse (önceki adım bitmedi) o adımın girdisi burada aranmaz, buraya istek açılmaz;
  // başlatmayı sıra kuralı reddeder ve operatör tek ileti görür (622).
  if ((await isEmriOzeti(db, emir.siradakiIsEmriId))?.istasyonId !== istasyonId) return { hazir: true, eksikler: [] };
  const sonuc = await eksikIstekleriAc(db, k.id, emir, emir.siradakiIsEmriId, istasyonId, 'Üretime başlarken istasyonda yok');
  const eksikler = [...sonuc, ...await tasinanEksikleri(db, emir, emir.siradakiIsEmriId, istasyonId)];
  return { hazir: eksikler.length === 0, eksikler };
}
// Önceki adımın parçası (745, 2 b) bu adıma statüsüyle gelir ve sayımda yalnız bu istasyondan düşülür. Hazırlık ve Teslim al onu öteki
// girdiler gibi gösterir; depodan istenmez, bulunduğu istasyondan teslimle alınır. İlk adımda, taşınan stoklanmıyorsa ya da adımın
// kendi girdisiyle aynı kartsa yoktur (o kart girdi satırında zaten görünür).
// ustten (5019): parça üst emirden gelir; stokta bulunmasa da adım başlar ve sayılır.
export interface TasinanGirdi { malzemeId: number; statuId: number | null; birAdet: bigint; ustten?: true }
// Dallı emirde (1348 a) birleştirme adımına her dalın parçası ayrı gelir; dal başına önceki parça gelmez.
export async function tasinanGirdileri(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<TasinanGirdi[]> {
  const stoklanir = async (m: number) => stoklanirMi(await adimOkumasi.kartTuru(db, m));
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli !== null) {
    const l: TasinanGirdi[] = [];
    for (const p of dalli.gelenler) {
      if (bilgi.girdiler.some((g) => g.malzemeNo === p.malzemeId) || !(await stoklanir(p.malzemeId))) continue;
      l.push({ malzemeId: p.malzemeId, statuId: p.statuId, birAdet: adetMiktari(oranliAdet(1000n, p.oran), p.miktar, p.bolen), ...(p.miras === undefined ? {} : { ustten: true as const }) });
    }
    return l;
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  if (oncekiOpNo === null || tasinan === null || bilgi.girdiler.some((g) => g.malzemeNo === tasinan.malzemeNo)) return [];
  if (!(await stoklanir(tasinan.malzemeNo))) return [];
  const statuId = tasinanStatusu === null || (await cikti(oncekiOpNo)) !== null ? null : await tasinanStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
  if (statuId === 'acilmamis') return [];
  return [{ malzemeId: tasinan.malzemeNo, statuId, birAdet: adetMiktari(1000n, tasinan.miktar, tasinan.bolen) }];
}
// 4755: hatalı parçanın kalite ve rework adımı stoktan parça düşmez ve hâlini değiştirmez; parça hatalı adımın girdisi olarak durur ve oradan
// tekrar adımına gider. Bu adımda parça aranırsa hatalı adımın hiç oluşmamış çıktısı aranır ve başka işin aynı hâldeki parçası önerilir.
const beklenenTasinanlar = async (db: Db, malzemeNo: number, bilgi: AdimBilgisi | null, uretimEmriId: number): Promise<TasinanGirdi[]> =>
  (bilgi === null || bilgi.zincirDisi ? [] : tasinanGirdileri(db, malzemeNo, bilgi, uretimEmriId));
// 4698: emrin parçası stokta hangi birimle durur. Ara adımın statüsündeki parça taşınan malzemenin biriminde (kg, metre) durur; bir parça
// `birAdet` kadardır. Adımın çıktı kartı ve emrin ürünü bir parça için birdir. Çok adım tek okumada çözülür, bitmiş adım da sayılır.
// opNo: parçanın son bitirdiği adım (4746, Adetlerin yeri).
export interface ParcaBirimi { malzemeId: number; statuId: number | null; birAdet: number; opNo: number | null }
export async function emirlerinParcaBirimleri(db: Db, uretimEmriIdleri: readonly number[]): Promise<Map<number, ParcaBirimi[]>> {
  const isEmirleri = await emirlerinIsEmriIdleri(db, uretimEmriIdleri);
  await adimlariHazirla(db, [...isEmirleri.values()].flat());
  const l = new Map<number, ParcaBirimi[]>();
  for (const id of uretimEmriIdleri) l.set(id, await emrinParcaBirimleri(db, id, isEmirleri.get(id) ?? []));
  return l;
}
export function parcaBirimi(x: { malzemeId: number; statuId: number | null }, birimler: readonly ParcaBirimi[]): number | undefined {
  return birimler.find((y) => y.malzemeId === x.malzemeId && y.statuId === x.statuId)?.birAdet;
}
// Satırın ölçüsü: ara adım parçasında bir adedinin stoktaki miktarı, parça olmayan malzemede (kg, metre) stok birimi. İkisi de yoksa sayı adettir.
export interface SatirOlcusu { birAdet?: number; birim?: string }
interface OlculenSatir { malzemeId: number; statuId: number | null; uretimEmriId: number | null }
export async function satirlariOlc<T extends OlculenSatir>(db: Db, satirlar: readonly T[], okunan?: ReadonlyMap<number, ParcaBirimi[]>): Promise<(T & SatirOlcusu)[]> {
  if (satirlar.length === 0) return [];
  const emirler = [...new Set(satirlar.flatMap((x) => (x.statuId === null || x.uretimEmriId === null ? [] : [x.uretimEmriId])))];
  const birimler = okunan ?? (emirler.length === 0 ? new Map<number, ParcaBirimi[]>() : await emirlerinParcaBirimleri(db, emirler));
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  return satirlar.map((x) => {
    const birAdet = parcaBirimi(x, (x.uretimEmriId === null ? undefined : birimler.get(x.uretimEmriId)) ?? []);
    if (birAdet !== undefined) return birAdet === 1 ? x : { ...x, birAdet };
    const birim = kartlar.get(x.malzemeId)?.birim?.trim();
    return !birim || birim.toLocaleLowerCase('tr') === 'adet' ? x : { ...x, birim };
  });
}
async function emrinParcaBirimleri(db: Db, uretimEmriId: number, isEmriIdleri: readonly number[]): Promise<ParcaBirimi[]> {
  const malzemeNo = (await adimOkumasi.emirOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null) return [];
  const l = new Map<string, ParcaBirimi>();
  const ekle = (malzemeId: number, statuId: number | null, birAdet: number, opNo: number | null) => { if (birAdet > 0) l.set(`${malzemeId}:${statuId ?? ''}`, { malzemeId, statuId, birAdet, opNo }); };
  ekle(malzemeNo, null, 1, null);
  for (const id of isEmriIdleri) {
    const bilgi = await adimBilgisi(db, id);
    if (bilgi === null) continue;
    if (bilgi.sonAdim) { ekle(malzemeNo, null, 1, bilgi.opNo); continue; }
    const { tasinan: duzTasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
    const c = await cikti(bilgi.opNo);
    if (c !== null) { ekle(c, null, 1, bilgi.opNo); continue; }
    const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
    const tasinan = dalli === null ? duzTasinan : dalli.tasinan;
    const statuId = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
    if (tasinan !== null && typeof statuId === 'number') ekle(tasinan.malzemeNo, statuId, Number(tasinan.miktar) / Math.max(1, tasinan.bolen ?? 1), bilgi.opNo);
  }
  return [...l.values()];
}
async function adimTasinanGirdileri(db: Db, uretimEmriId: number, malzemeNo: number, opNo: number): Promise<TasinanGirdi[]> {
  const isEmriId = (await adimliEmirAyrintisi(db, uretimEmriId)).isEmirleri.find((x) => x.opNo === opNo)?.id;
  const bilgi = isEmriId === undefined ? null : await adimBilgisi(db, isEmriId);
  return beklenenTasinanlar(db, malzemeNo, bilgi, uretimEmriId);
}
async function istasyondakiSerbest(
  db: Db, malzemeId: number, statuId: number | null, konumId: number | null, uretimEmriId: number, kollar: readonly number[] = [],
): Promise<bigint> {
  if (konumId === null) return 0n;
  return (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, false, kollar)).filter((x) => x.konumId === konumId).reduce((t, x) => t + binde(x.serbest), 0n);
}
// İstasyonda bir adetlik önceki adım parçası yoksa ve parça başka yerdeyse eksiktir; istek açılmaz (depo karşılamaz), yer gösterilir.
// Önceki adım henüz parça çıkarmadıysa gösterilecek yer yoktur; sıra kuralı başlatmayı zaten bekletir.
async function tasinanEksikleri(
  db: Db, emir: { id: number; malzemeNo: number | null }, isEmriId: number, istasyonId: number,
): Promise<UretimHazirligiCevabi['eksikler']> {
  if (emir.malzemeNo === null) return [];
  const bilgi = await adimBilgisi(db, isEmriId);
  const l: UretimHazirligiCevabi['eksikler'] = [];
  for (const t of await beklenenTasinanlar(db, emir.malzemeNo, bilgi, emir.id)) {
    if (t.ustten === true) continue;
    const e = await tasinanEksigi(db, emir.id, isEmriId, t, istasyonId);
    if (e !== null) l.push(e);
  }
  return l;
}
async function tasinanEksigi(db: Db, emirId: number, isEmriId: number, t: TasinanGirdi, istasyonId: number): Promise<UretimHazirligiCevabi['eksikler'][number] | null> {
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  const kollar = await adimParcasininEmirleri(db, emirId, isEmriId);
  const gorunen = konumId === null ? 0n : await emreDusenToplam(db, t.malzemeId, t.statuId, emirId, kollar,
    await konumAdaylari(db, EK_KONUM_YOK, konumId, t.malzemeId, t.statuId, emirId, false, kollar));
  const istasyonda = konumId === null ? 0n : gorunen + (await ortuluParcalar(db, [t.malzemeId]))({ malzemeId: t.malzemeId, konumId, statuId: t.statuId }, [emirId, ...kollar], gorunen);
  const gereken = istasyondanBeklenen(t.birAdet, (await elleVerilenleriOku(db, [emirId])).tasinan(emirId, t.malzemeId, t.statuId));
  if (istasyonda + await akisAraAlanindaki(db, t.malzemeId, t.statuId, emirId, isEmriId, konumId) >= gereken) return null;
  const yerler = await girdiYerleri(db, t.malzemeId, konumId, emirId, t.statuId, kollar);
  if (yerler.length === 0) return null;
  const kart = await malzemeOzeti(db, t.malzemeId);
  return { malzemeId: t.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, gereken: bindenMetin(t.birAdet), istasyonda: bindenMetin(istasyonda), yerler, istek: null };
}
// Her eksik girdi için istasyona malzeme isteği bir kez açılır (aynı adım ve malzeme ikinci istek açmaz, kapanmış istek yeniden açılmaz).
async function eksikIstekleriAc(
  db: Db, kisiId: number, emir: { id: number; emirNo: string; adet: number }, isEmriId: number, istasyonId: number, neden: string,
): Promise<UretimHazirligiCevabi['eksikler']> {
  const opNo = (await adimBilgisi(db, isEmriId))?.opNo ?? 0;
  const eksikler = await baslatmaGirdiEksikleri(db, emir.id, isEmriId, istasyonId, emir.adet);
  const kartlar = await malzemeOzetleri(db, eksikler.map((e) => e.malzemeId));
  const istasyonKonumu = await sorgular.istasyonKonumu(db, istasyonId);
  // 4213 B10: Çalışma kurallarında otomatik istek kapalıysa eksik yalnız döner, istek açılmaz (açık istek varsa gösterilir).
  const otomatik = eksikler.length > 0 && (await sistemAyariOku(db, 'uretim-emirleri.terminal-otomatik-malzeme-istegi')) !== false;
  const sonuc: UretimHazirligiCevabi['eksikler'] = [];
  for (const e of eksikler) {
    const yerler = await girdiYerleri(db, e.malzemeId, istasyonKonumu, emir.id, null, await emrinBirlesmisKollari(db, emir.id));
    const kok = uretimIstekKoku(emir.id, opNo, e.malzemeId);
    const onceki = await sorgular.istekleriKoktan(db, kok);
    let istek = onceki.find((x) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(x.durum)) ?? null;
    // Önceki istek kapandı (teslim, iptal) ama girdi hâlâ eksik: adım bitene kadar yeni istek açılır.
    if (istek === null && otomatik) {
      const kaynakKimligi = `${kok}${onceki.length + 1}`;
      const miktar = bindenMetin(e.istenecek);
      const yerMetni = yerler.length === 0 ? 'stokta yok' : yerler.slice(0, 3).map((y) => `${y.konum} (${y.miktar})`).join(', ');
      const id = await sorgular.istekAc(db, {
        no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi, malzemeId: e.malzemeId, miktar, istasyonId, uretimEmriId: emir.id,
        aciklama: `${neden} · emir ${emir.emirNo} · OP ${opNo} · bulunduğu yer: ${yerMetni}`.slice(0, 500), kisiId,
        durum: istekAcilisDurumu(await depodakiMiktar(db, e.malzemeId), miktar),
      });
      istek = (id === null ? (await sorgular.istekleriKaynaktan(db, [kaynakKimligi]))[0] : await sorgular.istekBul(db, id)) ?? null;
    }
    const kart = kartlar.get(e.malzemeId);
    sonuc.push({
      malzemeId: e.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, gereken: bindenMetin(e.gereken), istasyonda: bindenMetin(e.istasyonda), yerler,
      istek: istek === null ? null : { id: istek.id, no: istek.no, durum: istek.durum },
    });
  }
  return sonuc;
}
const uretimIstekKoku = (emirId: number, opNo: number, malzemeId: number): string => `uretim:${emirId}:${opNo}:${malzemeId}:`;
// Girdinin istasyon dışında bulunduğu yerler (depo, üretim çıkışı, öteki istasyonlar), en eskisi önce.
// Aynı konumdaki partiler tek yer olarak toplanır (kart #1418): kişi yeri seçer, partiyi sistem en eskiden alır.
async function girdiYerleri(
  db: Db, malzemeId: number, istasyonKonumu: number | null, uretimEmriId: number, statuId: number | null = null, kollar: readonly number[] = [],
): Promise<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['yerler']> {
  const kaynaklar = await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, istasyonKonumu ?? 0, uretimEmriId, true, false, kollar);
  const emirler = [uretimEmriId, ...kollar];
  const yerler = statuId === null ? (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler, kaynaklar }]))[0]! : kaynaklar.map((x) => ({ ...x, buEmrin: emrinMi(x, emirler) }));
  const toplam = yerToplamlari(yerler, istasyonKonumu);
  return (await yerleriAdlandir(db, [toplam]))[0]!;
}
type YerToplami = { konumId: number; buEmrin: boolean; m: bigint }[];
// Bu emrin parçası: partisi emre ya da üste birleşmiş koluna bağlı (4337) ya da fason dönüşüyle kabule girmiş (3942).
const emrinMi = (x: { partiEmriId: number | null; donen: boolean }, emirler: readonly number[]): boolean => (x.partiEmriId !== null && emirler.includes(x.partiEmriId)) || x.donen;
// 4716: partisi emre bağlı olmayan statülü parça (satın alma lotunda ilerleyen iş) rezerviyle bir emrindir: başka emrin payı bu emre ne
// gösterilir ne verilir, kendi payı "bu emrin"dir. 4866: istasyondaki hammadde de bölünür (ham-payi.ts).
type GirdiKaynagi = Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>[number];
const payaBolunur = (statuId: number | null, x: GirdiKaynagi): boolean => statuId !== null && x.partiEmriId === null && (x.kaliteDurumu === 'serbest' || x.kaliteDurumu === 'sartli') && binde(x.serbest) > 0n;
const hamBolunur = (statuId: number | null, x: GirdiKaynagi): boolean => statuId === null && x.partiEmriId === null && hamKullanilir(x.kaliteDurumu) && binde(x.serbest) > 0n;
const redBolunur = (statuId: number | null, x: GirdiKaynagi): boolean =>
  statuId !== null && x.partiEmriId === null && (x.kaliteDurumu === 'red' || x.kaliteDurumu === 'karar_bekliyor') && binde(x.serbest) > 0n;
// 5109: başka işin red ya da karar bekleyen parçası bu emrin adayı değildir; sayım onu harcasa reddi stokta kaybolurdu. Kol geldiği emrin adıyla
// duranı alır (ret ana emirde yazılı, parça hatalı kolda olabilir); kolunun ya da kardeşinin adıyla durandan yalnız onun beklemediğini alır.
async function redPayiniOku(
  db: Db, istenen: readonly { malzemeId: number; statuId: number | null; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[],
): Promise<(malzemeId: number, statuId: number | null, emirler: readonly number[], x: GirdiKaynagi) => bigint> {
  const [satirlar, eksililer] = [new Map<string, sorgular.RedSatiriNeti[]>(), new Set<number>()];
  const anahtar = (malzemeId: number, statuId: number | null, x: { konumId: number; partiId: number | null; kaliteDurumu: KaliteDurumu }): string => [malzemeId, statuId, x.konumId, x.partiId, x.kaliteDurumu].join(':');
  for (const { malzemeId, statuId, kaynaklar } of istenen) {
    const yerler = kaynaklar.filter((x) => redBolunur(statuId, x) && !satirlar.has(anahtar(malzemeId, statuId, x)));
    if (statuId === null || yerler.length === 0) continue;
    for (const y of yerler) satirlar.set(anahtar(malzemeId, statuId, y), []);
    for (const n of await sorgular.redSatiriNetleri(db, malzemeId, statuId, yerler)) {
      satirlar.get(anahtar(malzemeId, statuId, n))!.push(n);
      if (n.uretimEmriId !== null && binde(n.red) < 0n) eksililer.add(n.uretimEmriId);
    }
  }
  if (satirlar.size === 0) return (_m, _s, _e, x) => binde(x.serbest);
  const { uyeler, ustleri } = await emirAilesi(db, [...new Set([...eksililer, ...istenen.flatMap((i) => i.emirler)])]);
  const koku = (emir: number): number => ustleri(emir).at(-1) ?? emir;
  // Üyenin ayrılanı bütün istasyonlardadır; başka satırda ya da yolda duran sağlamı onu karşılar.
  const malzemeler = uyeler.length < 2 ? [] : [...new Set(istenen.map((i) => i.malzemeId))];
  const [rezervler, saglamlar] = malzemeler.length === 0 ? [[], []] : [await sorgular.rezerveler(db, malzemeler), await sorgular.emirlerinSatirNetleri(db, malzemeler, uyeler)];
  const bekledigi = (malzemeId: number, statuId: number | null, x: GirdiKaynagi, emir: number): bigint => {
    const onun = (y: { malzemeId: number; statuId: number | null; uretimEmriId: number }): boolean => y.malzemeId === malzemeId && y.statuId === statuId && y.uretimEmriId === emir;
    const baskaYerde = saglamlar.reduce((t, n) => (onun(n) && (n.konumId !== x.konumId || n.partiId !== x.partiId) ? t + binde(n.net) : t), 0n);
    return rezervler.reduce((t, k) => (onun(k) ? t + binde(k.miktar) : t), 0n) - (baskaYerde > 0n ? baskaYerde : 0n);
  };
  return (malzemeId, statuId, emirler, x) => {
    const netler = satirlar.get(anahtar(malzemeId, statuId, x))!;
    const emirli = netler.flatMap((n) => (n.uretimEmriId === null ? [] : [{ uretimEmriId: n.uretimEmriId, red: binde(n.red), acik: binde(n.acik) }]));
    const redler = kolEksisiUstten(new Map(emirli.map((n) => [n.uretimEmriId, n.red])), ustleri);
    const [okunan, duran] = [binde(x.serbest), binde(netler[0]!.redBakiye)];
    const red = duran < okunan ? duran : okunan;
    if (red <= 0n) return 0n;
    const kokler = new Set(emirler.map(koku));
    return reddenAlinabilir({ red, acik: binde(netler[0]!.acikBakiye), netler: emirli.map((n) => ({ ...n, red: redler.get(n.uretimEmriId)! })) },
      [...emirler, ...emirler.flatMap((e) => ustleri(e))], new Map(uyeler.filter((e) => kokler.has(koku(e))).map((e) => [e, bekledigi(malzemeId, statuId, x, e)])));
  };
}
// emirler'in ilki emrin kendisidir. sira (4980): 0 emrin kendi payı, 1 parçasını kullanabildiği üst emrinki, 2 ayrılmamış kalan.
type DusenKaynak = GirdiKaynagi & { buEmrin: boolean; sira: 0 | 1 | 2; kendi?: true };
async function emreDusenKaynaklar(
  db: Db, istenen: readonly { malzemeId: number; statuId: number | null; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[], g: { tekIs?: boolean; defter?: ArtanDefteri } = {},
): Promise<DusenKaynak[][]> {
  const pay = await kaynakPaylari(db, istenen.flatMap(({ malzemeId, statuId, kaynaklar }) => kaynaklar.filter((x) => payaBolunur(statuId, x)).map((x) => ({ ...x, malzemeId, statuId }))), g.defter);
  const ham = await hamPaylariniOku(db, istenen.filter((i) => i.kaynaklar.some((x) => hamBolunur(i.statuId, x))), g);
  const red = await redPayiniOku(db, istenen);
  return istenen.map(({ malzemeId, statuId, emirler, kaynaklar }) => kaynaklar.flatMap((x): DusenKaynak[] => {
    const kalan = { buEmrin: emrinMi(x, emirler), sira: emrinMi(x, emirler) ? 0 : 2, ...(x.partiEmriId !== null && x.partiEmriId === emirler[0] ? { kendi: true as const } : {}) } as const;
    const bol = (l: readonly { m: bigint; buEmrin: boolean; sira: DusenKaynak['sira']; kendi?: true }[]): DusenKaynak[] => l.flatMap(({ m, ...g }) => (m > 0n ? [{ ...x, serbest: bindenMetin(m), ...g }] : []));
    const bolme = hamBolunur(statuId, x) ? ham({ ...x, malzemeId }, emirler) : null;
    if (bolme !== null) return bol([{ m: bolme.kendi, buEmrin: true, sira: 0, kendi: true }, { m: bolme.ortak, ...kalan }]);
    if (redBolunur(statuId, x)) return bol([{ m: red(malzemeId, statuId, emirler, x), ...kalan }]);
    if (!payaBolunur(statuId, x)) return [{ ...x, ...kalan }];
    const paylar = pay({ ...x, malzemeId, statuId });
    const topla = (sec: (emir: number | null) => boolean): bigint => paylar.filter((p) => sec(p.uretimEmriId)).reduce((t, p) => t + p.miktar, 0n);
    return bol([
      { m: topla((e) => e === emirler[0]), buEmrin: true, sira: 0, kendi: true }, { m: topla((e) => e !== null && e !== emirler[0] && emirler.includes(e)), buEmrin: true, sira: 1 }, { m: topla((e) => e === null), ...kalan },
    ]);
  }));
}
// Hammadde satırlarının emre düşen kısmı, istek sırasıyla (hazırlık uyarısı ve akışın "Nereden" yerleri; miktar satır satır küçülür).
export const emreDusenHammadde = async (db: Db, istenen: readonly { malzemeId: number; emirler: readonly number[]; kaynaklar: readonly GirdiKaynagi[] }[]): Promise<GirdiKaynagi[][]> =>
  emreDusenKaynaklar(db, istenen.map((x) => ({ ...x, statuId: null })));
// 4980: kol kendi adıyla aldığı lotu üst emrinkinden önce bitirir, yoksa ikisi birbirinin lotunu harcar. Hâlâ üstün adıyla duran payı üstünkiyle
// aynı sıradadır (4719: önce eski lot).
async function alisSirasiyla(db: Db, malzemeId: number, statuId: number | null, emir: number, dusen: readonly DusenKaynak[]): Promise<DusenKaynak[]> {
  const sirala = (l: readonly DusenKaynak[]): DusenKaynak[] => [...l].sort((a, b) => a.sira - b.sira);
  if (!dusen.some((x) => x.sira === 1)) return sirala(dusen);
  const kendiAdiyla = new Set<string>();
  for (const konumId of new Set(dusen.filter((x) => x.sira === 0).map((x) => x.konumId))) {
    for (const n of await sorgular.emrinKonumdakiNeti(db, [emir], [], konumId, malzemeId, statuId)) kendiAdiyla.add(`${String(konumId)}:${String(n.partiId)}`);
  }
  return sirala(dusen.map((x) => (x.sira === 0 && x.partiEmriId === null && !kendiAdiyla.has(`${String(x.konumId)}:${String(x.partiId)}`) ? { ...x, sira: 1 } : x)));
}
// Verilen satırlardan emrin alabileceği: parti başına kendi payı ve hiçbir emre ayrılmamış kalan ayrı ayrı (4758: fason taşıması).
export interface AlinabilirPay { partiId: number | null; sira: number; miktar: bigint }
export async function emrinAlabilecekleri(
  db: Db, malzemeId: number, statuId: number | null, emirler: readonly number[], kaynaklar: readonly GirdiKaynagi[],
): Promise<AlinabilirPay[]> {
  const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler, kaynaklar }]))[0]!;
  return (await alisSirasiyla(db, malzemeId, statuId, emirler[0]!, dusen)).map((x) => ({ partiId: x.partiId, sira: x.sira, miktar: binde(x.serbest) }));
}
// Uyarı ve eksik okumaları: sayımın düşebileceği kadarı (4719), başka emrin payı sayılmaz.
async function emreDusenToplam(
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, kollar: readonly number[], kaynaklar: readonly GirdiKaynagi[],
): Promise<bigint> {
  const [dusen] = await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [uretimEmriId, ...kollar], kaynaklar }]);
  return dusen!.reduce((t, x) => t + (binde(x.serbest) > 0n ? binde(x.serbest) : 0n), 0n);
}
function yerToplamlari(kaynaklar: readonly { konumId: number; buEmrin: boolean; serbest: string }[], istasyonKonumu: number | null): YerToplami {
  const toplam = new Map<string, { konumId: number; buEmrin: boolean; m: bigint }>();
  for (const x of kaynaklar) {
    if (x.konumId === istasyonKonumu || binde(x.serbest) <= 0n) continue;
    const a = `${x.konumId}:${x.buEmrin}`;
    toplam.set(a, { konumId: x.konumId, buEmrin: x.buEmrin, m: (toplam.get(a)?.m ?? 0n) + binde(x.serbest) });
  }
  return [...toplam.values()];
}
// Emir başına üste birleşmiş kollar (iç içe dahil; emrinBirlesmisKollari'nın bütün emirlere tek okuması).
function birlesmisKolHaritasi(baglar: readonly { id: number; birlestigiEmirId: number }[]): Map<number, readonly number[]> {
  const altlar = new Map<number, number[]>();
  for (const e of baglar) altlar.set(e.birlestigiEmirId, [...(altlar.get(e.birlestigiEmirId) ?? []), e.id]);
  const topla = (id: number, gorulen: Set<number>): number[] =>
    (altlar.get(id) ?? []).filter((k) => !gorulen.has(k)).flatMap((k) => { gorulen.add(k); return [k, ...topla(k, gorulen)]; });
  return new Map([...altlar.keys()].map((id) => [id, topla(id, new Set([id])).sort((a, b) => a - b)]));
}
// Bütün yer listeleri tek konum ve istasyon okumasıyla adlandırılır (1868).
async function yerleriAdlandir(db: Db, listeler: readonly YerToplami[]): Promise<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['yerler'][]> {
  const uclar = new Map((await sorgular.teslimUclari(db, [...new Set(listeler.flatMap((l) => l.map((x) => x.konumId)))])).map((u) => [u.konumId, u]));
  const istKodlari = await istasyonKodlari(db, [...uclar.values()].map((u) => u.istasyonId));
  const yerKodu = (konumId: number): string => { const u = uclar.get(konumId); return (u?.istasyonId == null ? undefined : istKodlari.get(u.istasyonId)) ?? u?.kod ?? `#${konumId}`; };
  return listeler.map((l) => l.map(({ konumId, buEmrin, m }) => ({
    konum: yerKodu(konumId), miktar: bindenMetin(m), konumId, istasyonId: uclar.get(konumId)?.istasyonId ?? null, tur: uclar.get(konumId)?.tur ?? null, buEmrin,
  })));
}
// 4826: red kararlı parçanın yerinde hâlâ duran miktarı. Aynı parça ana emrin ve kolun satırında görünebilir, aynı yerdeki iki adım aynı
// çıkışı görür: yer, malzeme ve hâl başına kayıtlar tek listede dağıtılır.
async function raftakiRedler(
  db: Db, girdiler: readonly { konumId: number; malzemeId: number; statuId: number | null; birAdet: bigint; adim: AcikAdimKalani }[],
): Promise<(adim: AcikAdimKalani, konumId: number, malzemeId: number, statuId: number | null) => bigint> {
  const anahtarOf = (konumId: number, malzemeId: number, statuId: number | null): string => `${konumId}:${malzemeId}:${statuId ?? ''}`;
  const kayitlar = new Map<string, Map<number, RedKaydi>>();
  const yerler = new Map<string, { konumId: number; malzemeId: number; baslangic: string }>();
  for (const g of girdiler) for (const x of g.adim.redler) {
    const grup = kayitlar.get(anahtarOf(g.konumId, g.malzemeId, g.statuId)) ?? new Map<number, RedKaydi>();
    kayitlar.set(anahtarOf(g.konumId, g.malzemeId, g.statuId), grup);
    grup.set(x.kayitId, { kayitId: x.kayitId, miktar: g.birAdet * BigInt(x.adet), zaman: x.zaman, emirler: [...(grup.get(x.kayitId)?.emirler ?? []), ...g.adim.emirler] });
    const yer = yerler.get(`${g.konumId}:${g.malzemeId}`);
    if (yer === undefined || Date.parse(x.zaman) < Date.parse(yer.baslangic)) yerler.set(`${g.konumId}:${g.malzemeId}`, { konumId: g.konumId, malzemeId: g.malzemeId, baslangic: x.zaman });
  }
  const cikanlar = (await sorgular.elleCikanlar(db, [...yerler.values()])).map((c) => ({ ...c, miktar: binde(c.miktar) }));
  const kalan = new Map([...kayitlar].map(([a, grup]) => [a, raftaKalanRedler([...grup.values()], cikanlar.filter((c) => anahtarOf(c.konumId, c.malzemeId, c.statuId) === a))]));
  return (adim, konumId, malzemeId, statuId) => adim.redler.reduce((t, x) => t + (kalan.get(anahtarOf(konumId, malzemeId, statuId))?.get(x.kayitId) ?? 0n), 0n);
}
// 4852: hâl değiştirmeyen adımda işlenen parça stokta girdisiyle aynı satırda durur; satır başına (adım, malzeme, hâl) burada işlenip hâlâ
// duranı ve aynı istasyondaki önceki adımdan geçeni döner. Önceki adım da hâl değiştirmiyorsa raftaki her parça ondan geçmiş değildir.
interface YerindeIslenen { duran: (isEmriId: number, malzemeId: number, statuId: number | null) => bigint; gecen: (isEmriId: number, malzemeId: number, statuId: number | null) => number | null }
async function yerindeIslenenler(
  db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number; konumId: number; adim: AcikAdimKalani }[], bilgiler: ReadonlyMap<number, AdimBilgisi>,
): Promise<YerindeIslenen> {
  const sorulan = new Map(adimlar.flatMap((a) => [...(a.adim.islenen === null ? [] : [a.isEmriId]), ...a.adim.oncekiler.map((o) => o.isEmriId)].map((id) => [id, a.uretimEmriId] as const)));
  const parcalar = new Map<number, { malzemeId: number; statuId: number | null; miktar: bigint }>();
  for (const [isEmriId, uretimEmriId] of sorulan) {
    const bilgi = bilgiler.get(isEmriId);
    const p = bilgi === undefined || bilgi.zincirDisi ? null : await degismeyenParca(db, { isEmriId, uretimEmriId }, 1000n, true, bilgi);
    if (p !== null) parcalar.set(isEmriId, p);
  }
  const duranlar = adimlar.flatMap((a) => {
    const p = a.adim.islenen === null ? undefined : parcalar.get(a.isEmriId);
    return p === undefined ? [] : [{ ...a, parca: p, islenen: a.adim.islenen! }];
  });
  const ileri = await sorgular.ileriGidenler(db, duranlar.map(({ konumId, parca, islenen: { adimlar: ayni, emirler, sonrakiler } }) => ({ konumId, malzemeId: parca.malzemeId, statuId: parca.statuId, adimlar: ayni, emirler, sonrakiler })));
  const duran = new Map(duranlar.map((x, n) => [x.isEmriId, yerindeKalan(x.parca.miktar * BigInt(x.islenen.adet), binde(ileri[n]!))]));
  const ayniMi = (isEmriId: number, malzemeId: number, statuId: number | null): boolean => parcalar.get(isEmriId)?.malzemeId === malzemeId && parcalar.get(isEmriId)?.statuId === statuId;
  const oncekiler = new Map(adimlar.map((a) => [a.isEmriId, a.adim.oncekiler]));
  return {
    duran: (isEmriId, malzemeId, statuId) => (ayniMi(isEmriId, malzemeId, statuId) ? duran.get(isEmriId) ?? 0n : 0n),
    gecen: (isEmriId, malzemeId, statuId) => oncekiler.get(isEmriId)?.find((o) => ayniMi(o.isEmriId, malzemeId, statuId))?.bekleyen ?? null,
  };
}
// Teslim al'daki iş malzemeleri (kart #1289): istasyonda bitmemiş her adımın stoklanan girdileri, adım bitene kadar; bulunduğu yer ve
// açık istekle. Kalan adet adımın hedefi eksi işlenendir (4772, acikAdimKalanlari): iş panosu ve terminalin hedefiyle aynı sayı.
export async function isMalzemeleri(db: Db, k: Kullanici, istasyonId: number): Promise<IsMalzemeleriCevabi> {
  const ist = await istasyonGetir(db, istasyonId);
  if (!ist) throw bulunamadi('İstasyon bulunamadı.');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  return { isler: (await istasyonlarinIsMalzemeleri(db, [ist.id])).map(({ istasyonId: _i, ...x }) => x) };
}
// Aynı liste komutun içinden (5175): yazma işleminde de toplu okunur, sorgu sayısı istasyondaki işle büyümez.
export const komuttaIsMalzemeleri = (db: Db, k: Kullanici, istasyonId: number): Promise<IsMalzemeleriCevabi> =>
  adimOkumasi.topluOkumaKapsaminda(db, () => isMalzemeleri(db, k, istasyonId));
// 4705: birden çok istasyonun iş malzemeleri aynı okumayla (operatörün iş panosu); sorgu sayısı istasyon sayısıyla büyümez. Yetki ve kapsam
// denetlemez, çağıran korur.
export type IstasyonIsMalzemesi = IsMalzemeleriCevabi['isler'][number] & { istasyonId: number };
export async function istasyonlarinIsMalzemeleri(db: Db, istasyonIdleri: readonly number[]): Promise<IstasyonIsMalzemesi[]> {
  const istenen = new Set(istasyonIdleri);
  if (istenen.size === 0) return [];
  const dilim = await emirDilimi(db, 'acik');
  const emirler = dilim.filter((e) => e.durum !== 'bitti' && e.durum !== 'iptal' && e.durum !== 'taslak');
  const adimlar = emirler.flatMap((e) => e.isEmirleri.flatMap((i) => (i.istasyonId === null || !istenen.has(i.istasyonId) || i.durum === 'tamam' ? [] : [{ e, i, istasyonId: i.istasyonId }])));
  const kartlar = await malzemeOzetleri(db, [...new Set(adimlar.flatMap(({ e, i }) => [...(e.malzemeNo === null ? [] : [e.malzemeNo]), ...i.bilesenler.map((b) => b.malzemeId)]))]);
  const konumlar = new Map((await sorgular.istasyonKonumlari(db, [...istenen])).map((x) => [x.istasyonId, x.konumId]));
  // 1868: her adımın girdileri, taşınanı, bulunduğu yerler ve istekleri toplu okunur; adım ve girdi başına sorgu yoktur. Taşınanın statüsü ve
  // çıktısı Reçete ve Rota'nın çözücüsündendir: okumada toplu hazırlanır, yazma işleminde emir başına sorulur.
  const isEmriIdleri = await emirlerinIsEmriIdleri(db, [...new Set(adimlar.map(({ e }) => e.id))]);
  const butunAdimlar = [...isEmriIdleri.values()].flat();
  await adimlariHazirla(db, butunAdimlar);
  const bilgiler = await adimBilgileri(db, butunAdimlar);
  const bilgiOf = (emirId: number, opNo: number): AdimBilgisi | null => {
    const id = (isEmriIdleri.get(emirId) ?? []).find((x) => bilgiler.get(x)?.opNo === opNo);
    return id === undefined ? null : bilgiler.get(id) ?? null;
  };
  const kalanlar = await acikAdimKalanlari(db, adimlar.map(({ e }) => e.id));
  const satirlar: { e: (typeof adimlar)[number]['e']; i: (typeof adimlar)[number]['i']; istasyonId: number; adim: AcikAdimKalani; birim: Map<number, bigint>; tasinanlar: TasinanGirdi[] }[] = [];
  for (const { e, i, istasyonId } of adimlar) {
    const birim = new Map<number, bigint>();
    for (const b of i.bilesenler) if (stoklanirMi(kartlar.get(b.malzemeId)?.tur ?? '')) birim.set(b.malzemeId, (birim.get(b.malzemeId) ?? 0n) + adetMiktari(1000n, b.miktar));
    const bilgi = bilgiOf(e.id, i.opNo);
    const tasinanlar = (await beklenenTasinanlar(db, e.malzemeNo, bilgi, e.id)).filter((t) => !birim.has(t.malzemeId));
    satirlar.push({ e, i, istasyonId, adim: kalanlar.get(i.id) ?? { kalan: e.adet, raftaHatali: 0, redler: [], emirler: [e.id], islenen: null, oncekiler: [] }, birim, tasinanlar });
  }
  // Başka emrin partisi bu iş için kullanılamaz (K2): istasyondaki ve yerler emir başına hesaplanır. Aynı anahtar bir kez okunur.
  // 4337: üste birleşmiş kolun partisi üstün kendi parçası sayılır (sarf 4335 D2 ile aynı). Bütün bağlar tek okumadır: terminal dakikada
  // bir çağırır, emir başına sorgu eklenmez (1868).
  const kolHaritasi = birlesmisKolHaritasi(await birlesmeBaglari(db));
  // 4756: kolun bölündüğü adımda önceki adımın parçası üst emrindir; sayım onu kullanır, ekran da gösterir.
  const adimIdleri = new Map(satirlar.map((x) => [x, (isEmriIdleri.get(x.e.id) ?? []).find((id) => bilgiler.get(id)?.opNo === x.i.opNo)]));
  const kokler = await adimKokleri(db, [...adimIdleri.values()].filter((x) => x !== undefined));
  // 5019: dallı işte birleşme adımının üst emirde yapılmış dalı da oradan gelir.
  const daldanGelen = (x: (typeof satirlar)[number]): number[] => {
    const b = bilgiler.get(adimIdleri.get(x) ?? 0);
    return (b?.emirAdimlari ?? []).flatMap((a) => (a.miras !== undefined && b?.onculOpNolari?.includes(a.opNo) === true ? [a.miras] : []));
  };
  const ustKumesi = (x: (typeof satirlar)[number]): number[] => [...new Set([...kokler.filter((k) => k.isEmriId === adimIdleri.get(x) && k.kokEmirId !== x.e.id).map((k) => k.kokEmirId), ...daldanGelen(x)])]
    .flatMap((id) => [id, ...(kolHaritasi.get(id) ?? [])]);
  const anahtarlar = new Map<string, sorgular.GirdiKaynagiAnahtari>();
  const anahtarOf = (istasyonId: number, emirId: number, malzemeId: number, statuId: number | null): string => `${istasyonId}:${emirId}:${malzemeId}:${statuId ?? ''}`;
  for (const satir of satirlar) {
    const { e, istasyonId, birim, tasinanlar } = satir;
    const kollar = kolHaritasi.get(e.id) ?? [];
    const tasinanKollari = [...kollar, ...ustKumesi(satir)];
    const istasyonKonumId = konumlar.get(istasyonId) ?? 0;
    for (const malzemeId of birim.keys()) anahtarlar.set(anahtarOf(istasyonId, e.id, malzemeId, null), { malzemeId, statuId: null, uretimEmriId: e.id, kollar, istasyonKonumId });
    for (const t of tasinanlar) anahtarlar.set(anahtarOf(istasyonId, e.id, t.malzemeId, t.statuId), { malzemeId: t.malzemeId, statuId: t.statuId, uretimEmriId: e.id, kollar: tasinanKollari, istasyonKonumId });
  }
  const okunan = await sorgular.uretimGirdiKaynaklariToplu(db, [...anahtarlar.values()], 0, true);
  const artanlar = await artanDokumuOku(db, [...anahtarlar.values()].filter((x) => x.statuId !== null).map((x) => x.malzemeId));
  const kaynaklar = await emreDusenKaynaklar(db, [...anahtarlar.values()].map((x, n) => ({ malzemeId: x.malzemeId, statuId: x.statuId, emirler: [x.uretimEmriId!, ...(x.kollar ?? [])], kaynaklar: okunan[n]! })), { defter: dokumunDefteri(artanlar) });
  const sira = [...anahtarlar.keys()];
  const yerListeleri = await yerleriAdlandir(db, sira.map((a, n) => yerToplamlari(kaynaklar[n]!, anahtarlar.get(a)!.istasyonKonumId || null)));
  const ortulu = await ortuluParcalar(db, [...new Set([...anahtarlar.values()].map((x) => x.malzemeId))]);
  const istasyonda = new Map(sira.map((a, n) => {
    const { malzemeId, statuId, uretimEmriId, kollar, istasyonKonumId } = anahtarlar.get(a)!;
    const buradakiler = kaynaklar[n]!.filter((x) => x.konumId === istasyonKonumId);
    const topla = (l: typeof buradakiler): bigint => l.reduce((t, x) => t + binde(x.serbest), 0n);
    return [a, topla(buradakiler) + ortulu({ malzemeId, konumId: istasyonKonumId ?? 0, statuId }, [uretimEmriId!, ...(kollar ?? [])], topla(buradakiler.filter((x) => x.partiId === null)))];
  }));
  const yerler = new Map(sira.map((a, n) => [a, yerListeleri[n]!]));
  const istekler = await sorgular.istekleriKoklerden(db, satirlar.flatMap(({ e, i, birim }) => [...birim.keys()].map((m) => uretimIstekKoku(e.id, i.opNo, m))));
  const tasinanKartlar = await malzemeOzetleri(db, satirlar.flatMap((x) => x.tasinanlar.map((t) => t.malzemeId)));
  const elle = await elleVerilenleriOku(db, [...new Set(satirlar.map(({ e }) => e.id))]);
  const yoldakiler = new Map((await sorgular.yoldakiGirdiler(db, [...istenen])).map((t) => [anahtarOf(t.istasyonId, t.uretimEmriId, t.malzemeId, t.statuId), binde(t.miktar)]));
  // Yoldaki, gelince istasyondaki sayıya girecek olandır: aynı emir kümesi (4337, 4756) sayılır. enCok kolun kendi payında durdurur.
  const yoldaki = (istasyonId: number, malzemeId: number, statuId: number | null, emirler: readonly number[], enCok: bigint | null): { yolda?: string } => {
    const toplam = [...new Set(emirler)].reduce((t, emirId) => t + (yoldakiler.get(anahtarOf(istasyonId, emirId, malzemeId, statuId)) ?? 0n), 0n);
    const pay = enCok !== null && toplam > enCok ? enCok : toplam;
    return pay > 0n ? { yolda: bindenMetin(pay) } : {};
  };
  // Kalan işin elle verilenden karşılanan payı; yoksa alan cevapta yer almaz.
  const emreVerilen = (gereken: bigint, v: ElleVerilen | undefined): { emreVerilen?: string } => {
    const pay = gereken - istasyondanBeklenen(gereken, v);
    return pay > 0n ? { emreVerilen: bindenMetin(pay) } : {};
  };
  const redKalan = await raftakiRedler(db, satirlar.flatMap(({ istasyonId, adim, birim, tasinanlar }) => [
    ...[...birim].map(([malzemeId, birAdet]) => ({ konumId: konumlar.get(istasyonId) ?? 0, malzemeId, statuId: null, birAdet, adim })),
    ...tasinanlar.map((t) => ({ konumId: konumlar.get(istasyonId) ?? 0, malzemeId: t.malzemeId, statuId: t.statuId, birAdet: t.birAdet, adim })),
  ]));
  const islenmis = await yerindeIslenenler(db, satirlar.map(({ e, i, istasyonId, adim }) => ({ isEmriId: i.id, uretimEmriId: e.id, konumId: konumlar.get(istasyonId) ?? 0, adim })), bilgiler);
  const isler: IstasyonIsMalzemesi[] = [];
  const parcaBekleyen: (ArtanBeklentisi & { bekleniyor: boolean; m: IsMalzemeleriCevabi['isler'][number]['malzemeler'][number] })[] = [];
  for (const satir of satirlar) {
    const { e, i, istasyonId, adim, birim, tasinanlar } = satir;
    const kalan = BigInt(adim.kalan), konumId = konumlar.get(istasyonId) ?? 0;
    const redler = adim.redler.reduce((t, x) => t + BigInt(x.adet), 0n);
    // Emre elle verilen malzeme stoktan çıkmıştır ama işlenenlerin içindedir: o kadarı rafta durmaz.
    const iseYarayan = (malzemeId: number, statuId: number | null, birAdet: bigint, hatali: bigint, v: ElleVerilen | undefined): bigint => {
      const gecen = islenmis.gecen(i.id, malzemeId, statuId);
      return kullanilabilirGirdi({ istasyonda: istasyonda.get(anahtarOf(istasyonId, e.id, malzemeId, statuId))!, hatali, islenmis: yerindeKalan(islenmis.duran(i.id, malzemeId, statuId), v?.elle ?? 0n), enCok: gecen === null ? null : birAdet * BigInt(gecen) });
    };
    // 4756: üstün parçasından kola yalnız kendi adedi düşer; ekran üstün bütün parçasını göstermez.
    const ustler = ustKumesi(satir), kolda = ustler.length > 0;
    const emirler = [e.id, ...(kolHaritasi.get(e.id) ?? [])];
    const kendiPayi = (duran: bigint, gerekli: bigint): bigint => (kolda && duran > gerekli ? gerekli : duran);
    const malzemeler: IsMalzemeleriCevabi['isler'][number]['malzemeler'] = [];
    for (const [malzemeId, birAdet] of birim) {
      const anahtar = anahtarOf(istasyonId, e.id, malzemeId, null);
      const istek = istekler.get(uretimIstekKoku(e.id, i.opNo, malzemeId))?.[0] ?? null;
      const kart = kartlar.get(malzemeId);
      const v = elle.girdi(e.id, malzemeId);
      const mevcut = kendiPayi(iseYarayan(malzemeId, null, birAdet, birAdet * (BigInt(adim.raftaHatali) - redler) + redKalan(adim, konumId, malzemeId, null), v), birAdet * kalan);
      malzemeler.push({
        malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, birim: kart?.birim ?? null, birAdet: bindenMetin(birAdet), gereken: bindenMetin(birAdet * kalan), istasyonda: bindenMetin(mevcut),
        ...emreVerilen(birAdet * kalan, v), ...yoldaki(istasyonId, malzemeId, null, emirler, null), eksik: kalan > 0n && mevcut < istasyondanBeklenen(birAdet, v), yerler: yerler.get(anahtar)!, istek: istek === null ? null : { id: istek.id, no: istek.no, durum: istek.durum }, tasinan: false,
      });
    }
    for (const t of tasinanlar) {
      const anahtar = anahtarOf(istasyonId, e.id, t.malzemeId, t.statuId);
      const kart = tasinanKartlar.get(t.malzemeId);
      const v = elle.tasinan(e.id, t.malzemeId, t.statuId);
      const duran = iseYarayan(t.malzemeId, t.statuId, t.birAdet, redKalan(adim, konumId, t.malzemeId, t.statuId), v), gerekli = t.birAdet * kalan;
      const mevcut = kendiPayi(duran, gerekli);
      malzemeler.push({
        malzemeId: t.malzemeId, kod: kart?.kod ?? null, ad: kart?.ad ?? null, birim: kart?.birim ?? null, birAdet: bindenMetin(t.birAdet), gereken: bindenMetin(t.birAdet * kalan),
        istasyonda: bindenMetin(mevcut), ...emreVerilen(t.birAdet * kalan, v), ...yoldaki(istasyonId, t.malzemeId, t.statuId, [...emirler, ...ustler], kolda ? gerekli - mevcut : null), eksik: kalan > 0n && mevcut < istasyondanBeklenen(t.birAdet, v), yerler: yerler.get(anahtar)!, istek: null, tasinan: true,
      });
      // Önceki adım eksik üretip bittiyse adımın kalanı o kadara iner; artan parça işin bütün adedine kadar istenebilir.
      const butun = adim.emirler.length > 1 ? 0 : e.adet - (adim.islenen?.adet ?? 0);
      if (t.statuId !== null) parcaBekleyen.push({ uretimEmriId: e.id, malzemeId: t.malzemeId, statuId: t.statuId, bekleniyor: mevcut < istasyondanBeklenen(t.birAdet * BigInt(Math.max(adim.kalan, butun)), v), m: malzemeler.at(-1)! });
    }
    const urunAd = e.malzemeNo === null ? null : kartlar.get(e.malzemeNo)?.ad ?? null;
    if (malzemeler.length > 0) isler.push({ istasyonId, uretimEmriId: e.id, emirNo: e.emirNo, ...(urunAd === null ? {} : { urunAd }), ...(siradakiIsEmri(e.isEmirleri)?.id === i.id ? { siradaki: true as const } : {}), opNo: i.opNo, adimAd: i.ad, calisiyor: i.durum === 'calisiyor', kalanAdet: Number(kalan), malzemeler });
  }
  for (const [n, artan] of (await bekleyenArtanlar(db, parcaBekleyen, artanlar)).entries()) if (artan !== null) parcaBekleyen[n]!.m.artan = artan;
  // Depo isteği "Yolda" gösterirken operatör de aynı isteği yolda görür (Akış A provası 2. tur Y2).
  const acikIstekler = isler.flatMap((x) => x.malzemeler.flatMap((m) => (m.istek === null ? [] : [m.istek])));
  const yolda = new Map((await sorgular.yoldaTeslimleri(db, acikIstekler.map((x) => x.id))).map((t) => [t.istekId, { id: t.id, no: t.no }]));
  for (const x of acikIstekler) x.yoldaTeslim = yolda.get(x.id) ?? null;
  return isler;
}
// Kişi ekranda gördüğü miktarı onaylar; arada stok ya da kalan iş değiştiyse başka miktar yazılmaz (4843).
function beklenenMiktardaMi(beklenen: string | undefined, yazilacak: bigint): void {
  if (beklenen !== undefined && binde(beklenen) !== yazilacak) throw cakisma('Miktar siz onaylarken değişti; yeni sayıyı görüp yeniden onaylayın.');
}
// İşin malzemesini iste (kart #1418): depodan eksik miktarla istek; emrin rotasındaki başka istasyondan teslim kaydıyla alma.
export async function isMalzemesiIste(db: Db, k: Kullanici, g: IsMalzemesiIsteGovdesi): Promise<IsMalzemeleriCevabi> {
  const istasyonId = Number(g.istasyonId), uretimEmriId = Number(g.uretimEmriId), malzemeId = Number(g.malzemeId);
  await emriStoktanOnceKilitle(db, uretimEmriId);
  const liste = await komuttaIsMalzemeleri(db, k, istasyonId);
  const is = liste.isler.find((x) => x.uretimEmriId === uretimEmriId && x.opNo === g.opNo);
  const m = is?.malzemeler.find((x) => x.malzemeId === malzemeId);
  if (!is || !m) throw dogrulama('Bu istasyonda bu işin böyle bir malzemesi yok.', 'malzemeId');
  const { miktar: eksik, yoldaKarsiliyor } = istenecekGirdi(m);
  if (eksik === 0n) throw dogrulama(isMalzemesiYeterli(is.kalanAdet, m.emreVerilen !== undefined, yoldaKarsiliyor), 'malzemeId');
  const kaynakKonumId = g.kaynakKonumId === null ? null : Number(g.kaynakKonumId);
  const kaynak = kaynakKonumId === null ? null : (await sorgular.teslimUclari(db, [kaynakKonumId]))[0];
  if (kaynakKonumId !== null && !kaynak) throw dogrulama('Kaynak yer bulunamadı.', 'kaynakKonumId');
  const urun = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  const tasinan = urun === null ? undefined : (await adimTasinanGirdileri(db, uretimEmriId, urun, is.opNo)).find((t) => t.malzemeId === malzemeId);
  const tasinanMi = tasinan !== undefined;
  const statuId = tasinanMi ? tasinan.statuId : null;
  // 3919: fasondan dönen önceki adım parçası GKK'dan sonra mal kabuldedir; oradan statüsüyle alınır (depodan istek açılmaz).
  const kabulden = tasinanMi && kaynak?.tur === 'kabul';
  if (tasinanMi && !kabulden && (!kaynak || kaynak.istasyonId === null)) throw dogrulama('Önceki adımın parçası depodan istenmez; bulunduğu istasyondan ya da fason dönüşüyse mal kabulden alın.', 'kaynakKonumId');
  if (!kaynak || (kaynak.istasyonId === null && !kabulden)) {
    const kok = uretimIstekKoku(uretimEmriId, is.opNo, malzemeId);
    const onceki = await sorgular.istekleriKoktan(db, kok);
    if (onceki.some((x) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(x.durum))) throw cakisma('Bu malzeme için açık istek var.');
    beklenenMiktardaMi(g.beklenenMiktar, eksik);
    const miktar = bindenMetin(eksik);
    const yer = kaynak ? ` · bulunduğu yer: ${kaynak.kod}` : '';
    await sorgular.istekAc(db, {
      no: await belgeNo(db, 'stok.malzeme-istegi-no', 'stok_malzeme_istegi'), kaynakKimligi: `${kok}${onceki.length + 1}`, malzemeId, miktar, istasyonId, uretimEmriId,
      aciklama: `İş malzemesi · emir ${is.emirNo} · OP ${is.opNo}${yer}`.slice(0, 200), kisiId: k.id, durum: istekAcilisDurumu(await depodakiMiktar(db, malzemeId), miktar),
    });
    return komuttaIsMalzemeleri(db, k, istasyonId);
  }
  // Başka istasyondan alma yalnız emrin rotasındaki istasyondan ve yalnız bu emrin ya da emirsiz partisinden (K2); alma teslim kaydıdır.
  const rota = await adimliEmirAyrintisi(db, uretimEmriId);
  const isEmriId = tasinanMi ? rota.isEmirleri.find((i) => i.opNo === is.opNo)?.id ?? null : null;
  // 4756: kolun ilk adımının parçası üst emrin istasyonundan, üst emrin payından da alınır.
  const ek = isEmriId === null ? EK_KONUM_YOK : await tasinanEkKonumlari(db, uretimEmriId, isEmriId, null);
  if (!kabulden && (kaynak.istasyonId === istasyonId || !(rota.isEmirleri.some((i) => i.istasyon?.id === kaynak.istasyonId) || ek.konumlar.includes(kaynak.konumId)))) throw dogrulama('Yalnız bu emrin rotasındaki başka bir istasyondan alınır.', 'kaynakKonumId');
  const hedef = await istasyonKonumuBul(db, istasyonId, 'istasyonId');
  const buEmrin = g.buEmrin ?? null;
  // 4337: ekranın "bu emrin" saydığı yer (birleşmiş kolun partisi dahil) alınabilir; ekran ve alma aynı kümeyi okur.
  const kollar = await parcaninEmirleri(db, uretimEmriId, ek.ustEmirler);
  // Emrin kendi payı önce alınır; aynı lotun payı ve emirsiz kalanı tek teslimdir.
  const alinabilir = async (): Promise<Map<number | null, bigint>> => {
    const kaynaklar = (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, kaynak.konumId, uretimEmriId, false, false, kollar)).filter((x) => x.konumId === kaynak.konumId);
    const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [uretimEmriId, ...kollar], kaynaklar }]))[0]!;
    const partiler = new Map<number | null, bigint>();
    for (const x of [...dusen.filter((y) => y.buEmrin), ...dusen.filter((y) => !y.buEmrin)]) {
      if (buEmrin === null || x.buEmrin === buEmrin) partiler.set(x.partiId, (partiler.get(x.partiId) ?? 0n) + binde(x.serbest));
    }
    return partiler;
  };
  const alinacaklar = kaynaklardanAl([...await alinabilir()].map(([partiId, m]) => ({ partiId, serbest: bindenMetin(m) })), eksik);
  if (alinacaklar.length === 0) throw dogrulama(`${kaynak.kod} yerinde bu emir için serbest malzeme yok.`, 'kaynakKonumId');
  beklenenMiktardaMi(g.beklenenMiktar, alinacaklar.reduce((t, a) => t + a.miktar, 0n));
  const acilanKartlar: AcilanKart[] = [];
  for (const [n, a] of alinacaklar.entries()) {
    const kaynakKimligi = `al:${k.id}:${g.kaynakKimligi}:${n}`;
    if (await sorgular.teslimKaynaktan(db, kaynakKimligi)) continue;
    const miktar = bindenMetin(a.miktar);
    let acilan = null as AcilanKart | null;
    const id = await korumali(async () => {
      const veris = { uretimEmriId, malzemeId, partiId: a.partiId, statuId, kalite: 'serbest' as const, konumId: kaynak.konumId, miktar: a.miktar };
      if (ek.ustEmirler.length > 0) await ustleriPaylas(db, uretimEmriId);
      const hazir = await verisHazirla(db, k.id, veris);
      await ustPayiKilidi(db, uretimEmriId, ek.ustEmirler);
      await serbestDenetle(db, malzemeId, kaynak.konumId, a.partiId, statuId, miktar, 'alınamaz');
      if (ek.ustEmirler.length > 0) {
        await sorgular.rezerveKilidi(db, malzemeId);
        await ustPayiniGecir(db, { uretimEmriId, isEmriId, kisiId: k.id }, [{ malzemeId, statuId, miktar: eksik }]);
      }
      if (statuId !== null) {
        await rezerveyiAsmasin(db, malzemeId, statuId, uretimEmriId, a.miktar, { yerDegistirir: veris, payiOkundu: true });
        // Aynı anda alan başka emir emirsiz kalanı bitirmiş olabilir; pay kilitten sonra yeniden okunur.
        if (((await alinabilir()).get(a.partiId) ?? 0n) < a.miktar) throw cakisma(`${kaynak.kod} yerindeki malzeme az önce başka emre alındı; listeyi yenileyin.`);
      }
      let partiId = a.partiId;
      if (hazir === null) acilan = await emreKartiSagla(db, k.id, { uretimEmriId, partiId, malzemeId });
      else ({ partiId, kart: acilan } = await verisPartisi(db, k.id, hazir, veris));
      return teslimYaz(db, {
        no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId, miktar, partiId, statuId, kaliteDurumu: 'serbest', kaynakKonumId: kaynak.konumId, hedefKonumId: hedef,
        uretimEmriId, istekId: null, aciklama: `İş malzemesi alındı · emir ${is.emirNo} · OP ${is.opNo}`.slice(0, 200), gonderenKisiId: k.id,
      });
    });
    if (id === null) continue;
    if (acilan) acilanKartlar.push(acilan);
    const t = (await sorgular.teslimBul(db, id, true))!;
    await teslimiKapat(db, k.id, t, miktar, t.surum, 'miktar');
  }
  return { ...await komuttaIsMalzemeleri(db, k, istasyonId), ...(acilanKartlar.length > 0 ? { acilanKartlar } : {}) };
}

// Karar 110 b: adımın girdisi istasyonda bir adetlik yokken iş yine başlar. Eksik, başlatmayla aynı işlemde istasyona açılan malzeme
// isteğiyle iz bırakır (Hazırlık'ta depo karşılar ya da iptal eder); stok burada yazılmaz. Kart 3340: girdi istasyona gelmeden
// sayım yazılmaz, stok eksiye inmez; 4390: terminalin "Malzeme istasyonda yok" satırı Uyarır iken sayım istasyonda eksiye düşer.
baslatmaDenetle(async (db, o) => {
  const emir = await uretimEmriOzeti(db, o.uretimEmriId);
  if (!emir) return null;
  const eksikler = await eksikIstekleriAc(db, o.kisiId, emir, o.isEmriId, o.istasyonId, 'Malzeme eksikken üretim başladı');
  if (eksikler.length === 0) return null;
  const adlar = eksikler.map((e) => `${e.kod ?? e.ad ?? `#${e.malzemeId}`}${e.istek === null ? '' : ` (istek ${e.istek.no})`}`);
  const kapali = (await sistemAyariOku(db, 'uretim-emirleri.terminal-otomatik-malzeme-istegi')) === false;
  const uyari = await gorunurUyari(db, 'baslatma-malzeme-eksik', baslatmaEksikUyarisi(adlar, kapali && eksikler.some((e) => e.istek === null), await terminalMalzemeYokGecer(db)));
  return uyari === null ? null : { uyari };
});

// 4706: ilk başlatma hangi lotla başlandığının izini bırakır; malzeme başına bir satır. Okutulan (ya da seçilen) kart 'okutuldu',
// istasyondaki tek lotu sistem bulduysa 'sistem'. Aynı malzemeden birden çok lot varken seçim kişinindir. Kart seçilince öteki
// malzemenin belirsizliği başlatmayı durdurmaz: komut tek kart taşır, o malzemenin lotu yazılmaz.
// Yakın emir: bu emrin üstü (bölünmüş kol) ve kartın emrinin üstü bu emirse (montaja giren alt parça).
baslatmaDenetle(async (db, o) => {
  if (o.kart === undefined) return null;
  const { refakatPartisiId, gerekce } = o.kart;
  const iz = { uretimEmriId: o.uretimEmriId, isEmriId: o.isEmriId, kisiId: o.kisiId, istasyonId: o.istasyonId, an: o.an ?? null };
  if (gerekce !== null) {
    await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: null, gerekce, kaynak: null });
    return null;
  }
  const kart = refakatPartisiId === null ? null : await sorgular.etkinRefakatPartisiBul(db, refakatPartisiId);
  const ustler = await emirMalzemeleri(db, kart === null ? [o.uretimEmriId] : [o.uretimEmriId, kart.uretimEmriId]);
  const yakinEmirler = [ustler.get(o.uretimEmriId)?.ustEmirId ?? null].filter((x): x is number => x !== null);
  if (kart !== null && ustler.get(kart.uretimEmriId)?.ustEmirId === o.uretimEmriId) yakinEmirler.push(kart.uretimEmriId);
  const engel = baslatmaKartiEngeli({ refakatPartisiId, gerekce, kart, uretimEmriId: o.uretimEmriId, yakinEmirler });
  if (engel !== null) return { engel };
  const lotEngeli = kart === null ? null : calisilanLotEngeli(kart.uretimLotNo, kart.kaliteKarari);
  if (lotEngeli !== null) return { engel: lotEngeli };
  if (kart === null && ((await emirMalzemeIhtiyaci(db, o.uretimEmriId)) ?? []).length === 0) return null;
  const tasinan = (await adimBilgisi(db, o.isEmriId))?.tasinan?.malzemeNo ?? null;
  const { tekler, belirsiz } = await baslatmaLotlari(db, o.uretimEmriId, o.istasyonId, tasinan);
  if (kart === null && belirsiz.length > 0) return { engel: hangiLotla(await lotAdlari(db, belirsiz)) };
  if (kart !== null) await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: kart.id, gerekce: null, kaynak: o.kart.sistemden === true ? 'sistem' : 'okutuldu' });
  const sistemden = tekler.filter((t) => t.malzemeId !== kart?.malzemeId);
  for (const t of sistemden) await sorgular.refakatBaslatmaYaz(db, { ...iz, refakatPartisiId: t.id, gerekce: null, kaynak: 'sistem' });
  if (kart !== null || (tasinan === null ? tekler.length > 0 : tekler.some((t) => t.malzemeId === tasinan))) return null;
  // 4697: öncülü olan adımda parçanın teslim alınmamış olması kendi ayarındadır; kartsız başlatma kuralı ilk adımın hammaddesine bakar.
  const teslimsiz = await teslimsizBaslatmaGec(db, { uretimEmriId: o.uretimEmriId, isEmriId: o.isEmriId, kisiId: o.kisiId });
  if (teslimsiz !== null) return teslimsiz.gecti ? (teslimsiz.uyari === null ? null : { uyari: teslimsiz.uyari }) : { engel: KARTSIZ_BASLATMA };
  // Yalnız yan malzemenin lotu görünüyorsa da işin malzemesi istasyonda değildir: kural bakar, iz kalır.
  return { kartsiz: KARTSIZ_BASLATMA };
});

// Kutunun rozet sayısı: bana gelen yoldaki teslimler.
export async function gelenTeslimSayisi(db: Db, k: Kullanici): Promise<number> {
  const kapsam = await kapsamOku(db, k.id);
  const istasyonlar = await kapsamdakiIstasyonlar(db, kapsam);
  const sinirsiz = kapsamSuzgeci(kapsam) === null;
  return (await sorgular.yoldakiGelenler(db, sinirsiz ? null : istasyonlar.map((i) => i.id), islemVarMi(k, 'stok.transfer')).then((l) => banaGelenler(db, k, l))).length;
}

// Emre giden malzeme kartla gider (615-2 a, 633 b). Bu yol kartı kendisi açar: emir ve lotun açık kartı yoksa kart açılır (lotsuzda
// istisna kartı), kâğıt Etiket Merkezi bekleyenlerine düşer; kartsız gönderim engeli (3337) `teslimGonder`dedir, kartsız alma engeli
// `kartsizAlmaEngeli`dedir. Kart çoğunlukla hazırlıkta lot seçilince açılmıştır. Açılan kart döner (yalnız kimlik ve etiket): gönderen kullanıcıya söylenir; var olan kart dönmez.
export async function emreKartiSagla(db: Db, kisiId: number, t: { uretimEmriId: number | null; partiId: number | null; malzemeId: number; kapaliEksisine?: boolean }): Promise<AcilanKart | null> {
  if (t.uretimEmriId === null) return null;
  const emir = await uretimEmriOzeti(db, t.uretimEmriId);
  const lot = t.partiId === null ? null : await sorgular.partiBul(db, t.partiId);
  const { tur } = kartGerekir({ ...t, statuId: null, malzemeTuru: null, kalite: 'serbest', emirDurumu: emir?.durum ?? null, lot });
  if (tur === null) return null;
  if (await numarasizKartAcilmaz(db, { uretimEmriId: t.uretimEmriId, partiId: t.partiId, malzemeId: t.malzemeId })) return null;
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
// Teslim et: stok yazılmaz, kayıt "yolda" açılır; parça olduğu statü ve partiyle gider. Aynı kaynak kimliği ikinci teslim açmaz.
// bolunenParca: bölünen teslimin ilkinden sonraki parçası; isteğin yoldaki teslimi o bölmenin önceki parçasıdır, yeni teslimi engellemez.
// takimhane: Takımhane'nin kendi komutudur; refakat kartı emirdeki parçanın malzemesini izler; takımhane takımı emre bağlı gitse de parça malzemesi değildir, kart açmaz.
export async function teslimGonder(db: Db, k: Kullanici, g: TeslimGonderGovdesi, bolunenParca = false, takimhane = false): Promise<TeslimCevabi> {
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
  const refakat = kartId === null ? null : await sorgular.etkinRefakatPartisiBul(db, kartId);
  // 4620 D4: üretim lotunun kartıyla parti lotun kendi partisidir; lot satırı kilitlenir, yoldaki lot ikinci kez gitmez.
  let lotPartisi: number | null = null;
  if (refakat?.uretimLotNo != null) {
    await lotunEmriniKilitle(db, refakat);
    lotPartisi = await lotTeslimPartisi(db, refakat.id, { malzemeId, partiId: g.partiId == null ? g.partiId : Number(g.partiId), uretimEmriId: g.uretimEmriId == null ? g.uretimEmriId : Number(g.uretimEmriId) });
    // D5 (Risk koşul 2): aynı gönderim ikinci kez gelirse lot kilidini birincinin bitmesini bekleyerek alır; bölünmüş lotun üstü yolda
    // görünmediği için yolda denetimi onu durdurmaz, kaynak kimliği durdurur (ikinci çocuk ve ikinci teslim doğmaz).
    const ilk = await sorgular.teslimKaynaktan(db, kaynakKimligi);
    if (ilk) return teslimOku(db, ilk.id);
  } else if (g.refakatPartisiId != null) {
    if (!refakat) throw dogrulama('Malzeme kartı bulunamadı.', 'refakatPartisiId');
    const engel = refakatTeslimEngeli(refakat, { malzemeId, partiId: g.partiId == null ? g.partiId : Number(g.partiId), uretimEmriId: g.uretimEmriId == null ? g.uretimEmriId : Number(g.uretimEmriId) });
    if (engel) throw dogrulama(engel, 'refakatPartisiId');
  }
  let partiId: number | null;
  if (refakat) partiId = lotPartisi ?? refakat.partiId;
  else if (g.partiId !== undefined) partiId = g.partiId === null ? null : Number(g.partiId);
  else {
    const p = partiSec(await sorgular.konumdakiPartiler(db, malzemeId, kaynak, statuId, kalite), undefined);
    if (p.tur === 'secim-gerekli') {
      // 1229 a: miktar partilere en eskiden bölünür (eksiden çevrilen lotsuz parça lotlu parçayla birlikte gider).
      const istekEmri = g.uretimEmriId != null || g.istekId == null ? null : (await sorgular.istekBul(db, Number(g.istekId)))?.uretimEmriId ?? null;
      return bolunmusTeslim(db, k, istekEmri === null ? g : { ...g, uretimEmriId: istekEmri }, kaynak, statuId, kalite, takimhane);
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
  // 3337 (4595 a): emre giden lotlu hammadde kartsız gitmez; kart kişiye sorulmaz, teslimle aynı işlemde açılır (emreKartiSagla).
  // Kart açılamıyorsa (emir kapalı, lot bir emrin çıktısı, takım) teslim yazılmaz.
  // 5060: kapanmış işin istasyondaki eksisini kapatan hammadde de kartla gider; kart, iş açıkken açılacağı gibi açılır.
  const eksiyeGider = async (): Promise<Awaited<ReturnType<typeof kapaliIseHamGider>>> => (uretimEmriId !== null && partiId !== null && statuId === null && kalite === 'serbest'
    ? await kapaliIseHamGider(db, { malzemeId, uretimEmriId, kaynakKonumId: kaynak, hedefKonumId: hedef, miktar: binde(g.miktar) }) : 'acik');
  const kapaliEksisine = await eksiyeGider() === 'kapatir';
  const kartKarari = refakat === null ? kartGerekir({
    uretimEmriId, partiId, statuId, malzemeTuru: (await malzemeOzeti(db, malzemeId))?.tur ?? null, kalite, kapaliEksisine,
    emirDurumu: uretimEmriId === null ? null : (await uretimEmriOzeti(db, uretimEmriId))?.durum ?? null,
    lot: partiId === null ? null : await sorgular.partiBul(db, partiId),
  }) : null;
  if (kartKarari?.zorunlu === true && (takimhane || kartKarari.tur === null)) throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
  // 4703: kilitten önceki okuma doğru kartı söyler (rezerve reddi "müdür kaldırır" derdi); kesin denetim kilitler alındıktan sonradır.
  const kartPayiDenetimi = refakat !== null && numarasizLotluKart(refakat)
    ? () => kartPayiniDenetle(db, refakat, { konumId: kaynak, statuId, kaliteDurumu: kalite }, binde(g.miktar)) : null;
  await kartPayiDenetimi?.();
  await emriStoktanOnceKilitle(db, uretimEmriId);
  let acilan = null as AcilanKart | null;
  let bolunen = null as BolunenLot | null;
  let dogdu = false;
  const id = await korumali(async () => {
    const veris = { uretimEmriId, malzemeId, partiId, statuId, kalite, konumId: kaynak, miktar: binde(g.miktar) };
    const dogacak = refakat === null && !takimhane && await verisLotDogurur(db, k.id, veris);
    // Emir kilidini bekleyen ikinci aynı gönderim birincinin teslimini burada görür; ikinci lot doğmaz.
    if (dogacak && await sorgular.teslimKaynaktan(db, kaynakKimligi)) return null;
    await serbestDenetle(db, malzemeId, kaynak, partiId, statuId, bindenMetin(binde(g.miktar)), 'gönderilemez', kalite, uretimEmriId);
    const lotGonderimi = lotPartisi === null ? null : await lotGonderimiCoz(db, lotPartisi, { konumId: kaynak, statuId, kaliteDurumu: kalite, miktar: binde(g.miktar) });
    // Karar bekleyen ve red parça rezerveye girmez (135); yalnız kullanılabilir stok başkasının ayrılmışını yiyebilir.
    if (emriCozulur || uretimEmriId !== null) await sartliPayiniDenetle(db, { malzemeId, konumId: kaynak, partiId, statuId, kalite, miktar: binde(g.miktar), uretimEmriId });
    if (uretimEmriId !== null && planaSayilirMi(kalite)) await rezerveyiAsmasin(db, malzemeId, statuId, uretimEmriId, binde(g.miktar), { yerDegistirir: veris });
    // Kilidi beklerken eksi başka teslimle kapanmış olabilir.
    if (kapaliEksisine && await eksiyeGider() === 'kapatmaz') throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
    await kartPayiDenetimi?.();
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
    } else if (!refakat && !takimhane) acilan = await emreKartiSagla(db, k.id, { uretimEmriId, partiId, malzemeId, kapaliEksisine });
    // Risk 4595 not 1: null "kart zaten açık" da olabilir; zorunlu kart gerçekten yoksa teslim geri döner.
    if (kartKarari?.zorunlu === true && acilan === null && await sorgular.acikRefakatPartisi(db, uretimEmriId!, partiId!) === null) throw dogrulama(KARTSIZ_TESLIM, 'uretimEmriId');
    return teslimYaz(db, {
      no: await belgeNo(db, 'stok.teslim-no', 'stok_teslim'), kaynakKimligi, malzemeId, miktar: g.miktar, partiId, statuId, kaliteDurumu: kalite, kaynakKonumId: kaynak, hedefKonumId: hedef,
      uretimEmriId, istekId, aciklama: birak ? (aciklama === null ? birakmaNotu(alici !== null) : `${birakmaNotu(alici !== null)} · ${aciklama}`).slice(0, 200) : aciklama,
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
    return kartliCevap(await teslimOku(db, id), acilan);
  }
  // Serbest ara alanda alan taraf yoktur: bırakılan teslim bırakıldığı an alınmış sayılır, transfer gönderimle yazılır (kart #1289).
  if ((await sorgular.konumBul(db, hedef))?.tur === 'ara_alan') {
    const t = (await sorgular.teslimBul(db, id, true))!;
    await teslimiKapat(db, k.id, t, bindenMetin(binde(t.miktar)), t.surum, 'miktar');
  } else await teslimYoldaBildir(db, k.id, id);
  return kartliCevap(await teslimOku(db, id), acilan);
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
async function bolunmusTeslim(db: Db, k: Kullanici, g: TeslimGonderGovdesi, kaynak: number, statuId: number | null, kalite: KaliteDurumu, takimhane: boolean): Promise<TeslimCevabi> {
  const parcaKimligi = (i: number) => `${g.kaynakKimligi}:${String(i + 1)}`;
  const teslimler: TeslimCevabi['teslim'][] = [];
  for (let i = 0, t = await sorgular.teslimKaynaktan(db, `kisi:${k.id}:${parcaKimligi(0)}`.slice(0, 120)); t; i += 1, t = await sorgular.teslimKaynaktan(db, `kisi:${k.id}:${parcaKimligi(i)}`.slice(0, 120))) {
    teslimler.push((await teslimOku(db, t.id)).teslim);
  }
  if (teslimler.length > 0) return { teslim: teslimler[0]!, ekTeslimler: teslimler.slice(1) };
  // Emre hazırlanmış lot başka emre gitmez; emrin kendi lotu (reddedilip rafta kalan) yeni lottan önce verilir.
  const satirlar = await sorgular.konumdakiPartiMiktarlari(db, Number(g.malzemeId), kaynak, statuId, kalite);
  const lotEmirleri = statuId === null ? await sorgular.hammaddeLotEmirleri(db, satirlar.flatMap((x) => (x.partiId === null ? [] : [x.partiId]))) : new Map<number, number>();
  const emirId = g.uretimEmriId == null ? null : Number(g.uretimEmriId);
  const lotEmri = (partiId: number | null): number | undefined => (partiId === null ? undefined : lotEmirleri.get(partiId));
  const uygun = satirlar.filter((x) => [undefined, emirId].includes(lotEmri(x.partiId)));
  const adaylar = [...uygun.filter((x) => lotEmri(x.partiId) !== undefined), ...uygun.filter((x) => lotEmri(x.partiId) === undefined)].map((x) => ({ partiId: x.partiId, serbest: binde(x.serbest) }));
  const bolme = teslimBolmesi(adaylar, binde(g.miktar));
  if (bolme === null) {
    const toplam = adaylar.reduce((t, x) => t + (x.serbest > 0n ? x.serbest : 0n), 0n);
    throw dogrulama(`Burada ${bindenMetin(toplam)} var; fazlası gönderilemez.`, 'miktar');
  }
  const acilanKartlar: AcilanKart[] = [];
  for (const [i, p] of bolme.entries()) {
    const c = await teslimGonder(db, k, { ...g, kaynakKimligi: parcaKimligi(i), partiId: p.partiId, miktar: bindenMetin(p.miktar) }, i > 0, takimhane);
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
  const alinan = bindenMetin(binde(g.alinan));
  await teslimiKapat(db, k.id, t, alinan, g.surum, 'alinan', { onay: g.fazlaOnayi === true });
  const fazla = teslimFazlasi(t.miktar, alinan);
  const o = await malzemeOzeti(db, t.malzemeId);
  const alan = (await kisiAdlari(db, [k.id])).get(k.id) ?? null;
  await bildirimGonder(db, {
    tur: 'stok.teslim-alindi', kayitNo: t.no, baslik: `${t.no}: ${malzemeAdi(o)} teslim alındı`.slice(0, 200),
    metin: `${miktarMetni(alinan, o)} alındı${binde(alinan) === binde(t.miktar) ? '' : ` (gönderilen ${bindenMetin(binde(t.miktar))})`}${alan ? `, alan ${alan}` : ''}.${fazla === null ? '' : ` Fazla ${fazla} gönderilen yerden düşüldü.`}`,
    kisiler: [t.gonderenKisiId], haric: k.id, kaynakKimlik: t.no,
  });
  return teslimOku(db, id);
}
// fazla: yalnız Teslim al (4404 k1); öteki kapanışlar gönderilenden fazlasını almaz.
export async function teslimiKapat(db: Db, kisiId: number, t: TeslimHam, miktar: string, surum: number, alan: string, fazla?: { onay: boolean }): Promise<void> {
  const id = t.id;
  await korumali(async () => {
    const alanlar = await teslimdenAlanKollariKilitle(db, t);
    // 4620 D4 (T4): lotun teslimi lot satırını bakiyeden önce kilitler (Risk D4 koşul B).
    const lot = await lotuKilitle(db, t.partiId);
    const hazirlik = lot === null ? null : await hazirlikIstekleriniKilitle(db, t.partiId, t.kaynakKonumId);
    const istek = t.istekId === null ? null : await sorgular.istekBul(db, t.istekId, true);
    const fazlaNotu = istek === null ? null : istenenFazlaNotu(istek.miktar, miktar);
    const q = t.kaliteDurumu;
    const eksi = await eksiKapanisiHazirla(db, t, alanlar, async (kol) => (await adimGirdiPayi(db, kol.adimEmriId, kol.isEmriId, 1) ?? []).some((x) => x.malzemeId === t.malzemeId && x.statuId === t.statuId));
    await siraliKilitle(db, ...eksiKapanisiKilitleri(t, eksi), { malzemeId: t.malzemeId, konumId: t.kaynakKonumId, partiId: t.partiId, statuId: t.statuId, kaliteDurumu: q },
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
    const engel = teslimAlimMiktariEngeli(t.miktar, miktar, duran, fazla && yolda !== null ? { yolda, onay: fazla.onay } : undefined);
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
    if (eksi !== null) await eksiyiKapat(db, kisiId, t, binde(miktar), eksi);
    if (istek) await istegiTeslimlerleKapat(db, kisiId, istek);
    await hazirlikIstekleriniKapat(db, kisiId, hazirlik);
  });
  await yoldaGoreviniKapat(db, t);
  // 5208: eksik alınan lotlu teslimin kaynakta kalanı boşta kalır.
  const kapanabilir = t.partiId === null ? t.statuId !== null : binde(miktar) < binde(t.miktar);
  if (kapanabilir && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, kisiId, t.uretimEmriId, t.malzemeId);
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
export async function teslimReddet(db: Db, k: Kullanici, id: number, g: TeslimReddetGovdesi): Promise<TeslimCevabi> {
  const t = await yoldakiTeslim(db, id);
  await teslimAlaniDenetle(db, k, t);
  await lotuKilitle(db, t.partiId);
  await surumluGuncelle({
    guncelle: () => sorgular.teslimKapat(db, id, g.surum, { durum: 'red', alinan: null, redNedeni: g.neden, hareketId: null, kisiId: k.id }),
    varMi: () => sorgular.teslimVarMi(db, id), bulunamadiIletisi: 'Teslim bulunamadı.',
  });
  await istegiYenidenDene(db, k.id, t.istekId);
  await kapaliIsinKartiniKapat(db, k.id, t);
  await yoldaGoreviniKapat(db, t);
  // 5208: parça yoldayken sayılan adımın eksisi, geri dönen lotlu parçayla kapanır. Lotsuz ürün geri dönünce kapanmaz: ürün ilerleyince kapanır (4748).
  if (t.partiId !== null && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, k.id, t.uretimEmriId, t.malzemeId);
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
  await istegiYenidenDene(db, k.id, t.istekId);
  await kapaliIsinKartiniKapat(db, k.id, t);
  await yoldaGoreviniKapat(db, t);
  // 5208: parça yoldayken sayılan adımın eksisi, geri dönen lotlu parçayla kapanır. Lotsuz ürün geri dönünce kapanmaz: ürün ilerleyince kapanır (4748).
  if (t.partiId !== null && t.uretimEmriId !== null) await ilerleyinceEksiyiKapat(db, k.id, t.uretimEmriId, t.malzemeId);
  return teslimOku(db, id);
}

// ---- Üretim sayımının stoğa yansıması (kart #1289) --------------------------------------------------------------------------------
// Sağlam sayım girilince parça istasyonun konumuna girer (STK-U1); teslim edilen sayı kilitlidir (STK-U2). Adımın statüsünü Reçete ve
// Rota çözer: stok onu ithal edemez (o stoğu ithal eder), başlangıçta çözücüsünü kaydeder. Kayıt yokken parça statüsüz girer.
// kaliteDurumu: ilk parça kararı beklenirken sayılan parça stoğa karar bekliyor girer (131 b); hatalı parçanın şartlı kabulü şartlı (1211); yoksa serbest.
// Kalite kararının hareketi kalite adımındadır; parçayı işleyen adım açıklamada okunur.
const kararOpu = (parca: ParcaninAdimi | undefined, opNo: number | undefined): string =>
  (parca === undefined || opNo === undefined ? '' : ` · hatalı adım OP ${String(opNo)}`);
export interface UretimSayimiYansimasi {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; fark: string; kaliteDurumu?: KaliteDurumu;
  refakatPartisiId?: number | null;
  // 4514 b: uretim-emirleri adımın stoğa yansıyanını sınırladıysa yazılacak fark ve adımın bu olaydan önce yansıyanı (adet). Varsa fark
  // ve sayımdan okunan önceki yerine bunlar kullanılır: (a) adım planının tamamı (sarf, çevirme, giriş) ve (b) yeni giriş aynı miktarı alır.
  stokFarki?: string; stokOncesi?: string;
  yalnizKendiLotu?: true;
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
  // 4883: anlamı SaglamSayimOlayi'ndaki gibidir.
  ayrilanDurdurmaz?: true;
}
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
interface SayimKarti { id: number | null; partiler: readonly number[]; once?: readonly number[]; baslatma?: readonly number[]; ustLotu?: true; yalniz?: true }
async function sayimKarti(db: Db, uretimEmriId: number, refakatPartisiId: number | null | undefined, kaliteKarariLotu = false, artis = false): Promise<SayimKarti> {
  if (refakatPartisiId === null || refakatPartisiId === undefined) return { id: null, partiler: [] };
  const kendi = await sorgular.refakatPartisiBul(db, refakatPartisiId);
  const r = kendi !== null && kendi.uretimEmriId === uretimEmriId
    ? (kendi.uretimLotNo === null ? kendi : await sorgular.refakatPartisiBul(db, await bugunkuLot(db, uretimEmriId, kendi.id)))
    : await sorgular.etkinRefakatPartisiBul(db, refakatPartisiId);
  const ustEmirId = r === null ? null : (await uretimEmriOzeti(db, uretimEmriId))?.ustEmirId ?? null;
  const ustLotu = kaliteKarariLotu && r !== null && r.uretimEmriId !== uretimEmriId && r.uretimEmriId === ustEmirId && r.uretimLotNo !== null;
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
type SarfPayi = Map<number | null, bigint>;
async function girisKarti(db: Db, y: UretimYazimi, paylar: ReadonlyMap<number | null, bigint>): Promise<{ id: number | null; not: string | null }> {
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
const geriAlmaAdaylari = <T extends { partiId: number | null }>(l: readonly T[], kart: SayimKarti | undefined): T[] =>
  kartOnce(kart?.yalniz === true ? l.filter((x) => x.partiId === null || kart.partiler.includes(x.partiId)) : l, kart);
export type AdimStatusuCozucusu = (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<number | null>;
// Statü çözücüsü 'acilmamis' da döner: adım statü açar ama satırı henüz yoktur ve okuma (salt okunur işlem) satırı açamaz. O statüde
// stok olamaz; null (statüsüz) sayılırsa taşınan parça statüsüz stokla, örneğin depodaki mamulle eşlenir.
export type StatuCozumu = number | null | 'acilmamis';
export type AdimStatusuOkuyucusu = (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<StatuCozumu>;
// 1476-C: çok katmanlı emirde alt düğümün adımı emrin ürününün rotasında değil, düğümün malzemesinin rotasında kaynak op numarasıyladır.
// Çözücüye düğümün malzemesi, rotadaki numarası ve emir gider; Reçete ve Rota alt parçanın revizyonunu emrin patlatmasında donmuş olandan
// okur (1558 a). Düğümün son adımının çıktısı düğümün malzemesidir: alt parça stoğa girmeden tüketen adıma akar (1482 a). Kök düğümde ve
// tek katmanlı emirde çağrı olduğu gibi geçer.
const dugumlu = <T,>(cozucu: (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }) => Promise<T>, cikti: boolean) =>
  async (db: Db, g: { malzemeNo: number; opNo: number; uretimEmriId?: number | null }): Promise<T | number> => {
  const d = g.uretimEmriId == null ? undefined : (await adimOkumasi.emirDugumleri(db, g.uretimEmriId)).get(g.opNo);
  if (d === undefined || d.dugum === '0') return cozucu(db, g);
  if (cikti && d.dugumSonu) return d.malzemeNo;
  return cozucu(db, { malzemeNo: d.malzemeNo, opNo: d.kaynakOpNo, uretimEmriId: g.uretimEmriId });
};
// tasinanStatusu taşınan parçanın stoğunu arayan yollar içindir ('acilmamis'ta parça aranmaz). adimStatusu öteki yollar içindir: yazma
// komutunda satır açıldığından 'acilmamis' gelmez; okumada statülü adımla eşleşme aranırken null zararsızdır (sepette statülü parça eşleşmez).
export let tasinanStatusu: AdimStatusuOkuyucusu | null = null;
export let adimStatusu: AdimStatusuCozucusu | null = null;
export function adimStatusuCozucusuKaydet(cozucu: AdimStatusuOkuyucusu): void {
  const okuyucu = dugumlu(cozucu, false) as AdimStatusuOkuyucusu;
  tasinanStatusu = okuyucu;
  adimStatusu = async (db, g) => { const s = await okuyucu(db, g); return s === 'acilmamis' ? null : s; };
}
// Çok emrin statüsünü ve çıktısını soran okuma emirleri çözücüye baştan bildirir; çözücü onları tek seferde okur. Kayıtsızken bir şey olmaz.
export type AdimCozumuHazirlayici = (db: Db, uretimEmriIdleri: readonly number[]) => Promise<void>;
let adimCozumunuHazirla: AdimCozumuHazirlayici | null = null;
export function adimCozumuHazirlayiciKaydet(hazirlayici: AdimCozumuHazirlayici): void { adimCozumunuHazirla = hazirlayici; }
export async function adimlariHazirla(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  const emirIdleri = await adimOkumasi.adimlariOku(db, isEmriIdleri);
  if (emirIdleri.length > 0) await adimCozumunuHazirla?.(db, emirIdleri);
}
// Adımın çıktı kartı da Reçete ve Rota'dadır (rotanın "çıkan" kalemi); kayıt yokken her adım çıktısız sayılır.
export let adimCiktisi: AdimStatusuCozucusu | null = null;
export function adimCiktisiCozucusuKaydet(cozucu: AdimStatusuCozucusu): void { adimCiktisi = dugumlu(cozucu, true); }
// Statü adları Reçete ve Rota'nındır; stok depocuya kendi ucundan verir (depocunun reçete-rota okuması yok). Kayıt yokken liste boştur
// (kablolama eksik bağda süreci zaten açmaz).
export type StatuListesiCozucusu = (db: Db) => Promise<StatulerCevabi['statuler']>;
let statuListesiCozucu: StatuListesiCozucusu | null = null;
export function statuListesiCozucusuKaydet(cozucu: StatuListesiCozucusu): void { statuListesiCozucu = cozucu; }
export async function statuler(db: Db): Promise<StatulerCevabi> {
  return { statuler: statuListesiCozucu ? await statuListesiCozucu(db) : [] };
}

// 1532 a (1333 a): dal adımında reçete miktarı mamul başınadır, adım mamul başına çarpan kadar parça işler; her girdi adımın kendi dal
// çarpanını bölen olarak taşır (adetMiktari). Çok katmanlı emirde (1476) alt düğümün bileşeni zaten alt parça başınadır: bölen yalnız
// düğümün kendi dal çarpanıdır (emirdeki çarpan / kök başına adet).
export type AdimBilgisi = Omit<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, 'girdiler' | 'emirAdimlari'> & {
  girdiler: ReceteGirdisi[];
  emirAdimlari: (Omit<NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>['emirAdimlari'][number], 'girdiler'> & { girdiler: ReceteGirdisi[] })[];
};
export async function adimBilgisi(db: Db, isEmriId: number): Promise<AdimBilgisi | null> {
  const b = adimOkumasi.okunanAdim(db, isEmriId) ?? await adimUretimBilgisi(db, isEmriId);
  return b === null ? null : bolenliBilgi(b, await adimOkumasi.emirDugumleri(db, b.uretimEmriId));
}
// adimBilgisi'nin toplu biçimi (1868): iş emri sayısından bağımsız dört okuma.
export async function adimBilgileri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimBilgisi>> {
  const okunan = new Map<number, AdimBilgisi>();
  for (const id of isEmriIdleri) {
    const b = adimOkumasi.okunanAdim(db, id);
    if (b !== undefined) okunan.set(id, bolenliBilgi(b, await adimOkumasi.emirDugumleri(db, b.uretimEmriId)));
  }
  if (okunan.size > 0 && okunan.size === new Set(isEmriIdleri).size) return okunan;
  const ham = await adimUretimBilgileri(db, isEmriIdleri);
  const dugumler = await emirlerinDugumleri(db, [...new Set([...ham.values()].map((b) => b.uretimEmriId))], true);
  return new Map([...ham].map(([id, b]) => [id, bolenliBilgi(b, dugumler.get(b.uretimEmriId) ?? new Map())]));
}
function bolenliBilgi(b: NonNullable<Awaited<ReturnType<typeof adimUretimBilgisi>>>, dugumler: Awaited<ReturnType<typeof emirDugumleri>>): AdimBilgisi {
  const bolenli = (opNo: number, carpan: number | null, girdiler: readonly { malzemeNo: number; miktar: string }[]): ReceteGirdisi[] => {
    const bolen = Math.round((carpan ?? 1) / Number(dugumler.get(opNo)?.birimCarpani ?? 1));
    return girdiler.map((g) => (bolen > 1 ? { ...g, bolen } : { ...g }));
  };
  const emirAdimlari = b.emirAdimlari.map((a) => ({ ...a, girdiler: bolenli(a.opNo, a.adetCarpani, a.girdiler) }));
  const kendi = b.emirAdimlari.find((a) => a.opNo === b.opNo);
  return { ...b, emirAdimlari, girdiler: bolenli(b.opNo, kendi?.adetCarpani ?? null, b.girdiler) };
}
// Taşınan, en yakın çıktılı önceki adımın çıktısıdır (bir adet); çıktılı önceki adım yoksa ilk adımın ilk girdisi. Taşınan yoksa null:
// sayım eski yolla (yalnız ürün girişi) yansır.
// Çıktı emrin revizyonundan çözülür (1214 D-8): yürürlükteki rota sonradan değişse de açık emir statüsüyle aynı rotayı okur.
export async function adimTasinani(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<{ oncekiOpNo: number | null; tasinan: ReceteGirdisi | null; cikti: (opNo: number) => Promise<number | null> }> {
  const cikti = async (opNo: number) => (adimCiktisi === null ? null : adimCiktisi(db, { malzemeNo, opNo, uretimEmriId }));
  const oncekiOpNo = bilgi.oncekiOpNolari.at(-1) ?? null;
  let oncekiCikti: number | null = null;
  for (const op of [...bilgi.oncekiOpNolari].reverse()) {
    oncekiCikti = await cikti(op);
    if (oncekiCikti !== null) break;
  }
  return { oncekiOpNo, tasinan: oncekiCikti !== null ? { malzemeNo: oncekiCikti, miktar: '1' } : bilgi.tasinan, cikti };
}
// Dallı emirde (1348 a) adımın taşıdığı ve öncüllerinden gelen parçalar; öncül listesi olmayan emirde null (adimTasinani geçerli).
// Gelen parça öncülün çıktısıdır (statüsüz, bir adet) ya da öncülün taşıdığı malzemenin öncül statüsündeki hâli; adedi dal çarpanı oranıyla
// (1360): adımın bir adedine öncülden oran kadar parça gelir.
interface GelenParca { opNo: number; malzemeId: number; statuId: number | null; miktar: string; bolen?: number; oran?: GelenOrani; miras?: MirasParca }
interface DalliTasima { kaynak: TasimaKaynagi; tasinan: ReceteGirdisi | null; gelenler: GelenParca[] }
export async function dalliTasima(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number,
): Promise<DalliTasima | null> {
  if (bilgi.onculOpNolari === null) return null;
  const dugumler = await adimOkumasi.emirDugumleri(db, uretimEmriId);
  const zincir = bilgi.emirAdimlari.map((a) => ({ ...a, dugum: dugumler.get(a.opNo)?.dugum ?? null }));
  const cikti = async (opNo: number) => (adimCiktisi === null ? null : adimCiktisi(db, { malzemeNo, opNo, uretimEmriId }));
  // Statü satırı açılmamış öncülün parçası (yalnız okumada) zincirde malzemesiyle kalır, gelenlerde aranmaz: o statüde stok yoktur.
  const acilmamis = new Set<number>();
  const statu = async (opNo: number) => {
    const s = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo, uretimEmriId });
    if (s !== 'acilmamis') return s;
    acilmamis.add(opNo);
    return null;
  };
  const adimi = (opNo: number) => zincir.find((a) => a.opNo === opNo) ?? {};
  const tasinanlar = new Map<number, ReceteGirdisi | null>();
  const parca = async (opNo: number): Promise<GelenParca | null> => {
    const c = await cikti(opNo);
    if (c !== null) return { opNo, malzemeId: c, statuId: null, miktar: '1' };
    const t = await tasinanOf(opNo);
    return t === null ? null : { opNo, malzemeId: t.malzemeNo, statuId: await statu(opNo), miktar: t.miktar, ...(t.bolen === undefined ? {} : { bolen: t.bolen }) };
  };
  const tasinanOf = async (opNo: number): Promise<ReceteGirdisi | null> => {
    if (tasinanlar.has(opNo)) return tasinanlar.get(opNo)!;
    const k = tasimaKaynagi(zincir, opNo);
    let t: ReceteGirdisi | null = null;
    if (k?.tur === 'ilk') t = k.girdi;
    else if (k?.tur === 'birlesme') t = { malzemeNo: dugumler.get(opNo)?.malzemeNo ?? malzemeNo, miktar: '1' };
    else if (k?.tur === 'oncul') {
      const p = await parca(k.opNo);
      t = p === null ? null : { malzemeNo: p.malzemeId, ...oranliGirdi(p, gelenOrani(adimi(k.opNo), adimi(opNo))) };
    }
    tasinanlar.set(opNo, t);
    return t;
  };
  const kaynak = tasimaKaynagi(zincir, bilgi.opNo);
  if (kaynak === null) return null;
  const oncul = kaynak.tur === 'oncul' ? [kaynak.opNo] : kaynak.tur === 'birlesme' ? kaynak.opNolari : [];
  const adim = zincir.find((a) => a.opNo === bilgi.opNo) ?? {};
  const ciktililar = new Set<number>();
  if (zincir.some((a) => a.miras !== undefined)) for (const a of zincir) if (await cikti(a.opNo) !== null) ciktililar.add(a.opNo);
  const mirasi = (opNo: number): { miras?: MirasParca } => { const m = parcaMirasi(zincir, opNo, (x) => ciktililar.has(x)); return m === undefined ? {} : { miras: m }; };
  const gelenler = (await Promise.all(oncul.map(parca))).filter((p): p is GelenParca => p !== null && !acilmamis.has(p.opNo))
    .map((p) => ({ ...p, ...mirasi(p.opNo), oran: gelenOrani(zincir.find((a) => a.opNo === p.opNo) ?? {}, adim) }));
  return { kaynak, tasinan: await tasinanOf(bilgi.opNo), gelenler };
}
export async function adimPlaniKur(
  db: Db, uretimEmriId: number, malzemeNo: number, statuId: number | null, bilgi: AdimBilgisi, adet: bigint, onceki = 0n,
): Promise<UretimAdimPlani | null> {
  const sayim = { uretimEmriId, opNo: bilgi.opNo, onceki, adet };
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli !== null) {
    if (dalli.tasinan === null && dalli.gelenler.length === 0) return null;
    const cikti = bilgi.sonAdim || adimCiktisi === null ? null : await adimCiktisi(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId });
    const tasinan = dalli.tasinan ?? { malzemeNo, miktar: '1' };
    const plan = dalliAdimPlani({
      adet, sonAdim: bilgi.sonAdim, statuId, cikti, girdiler: bilgi.girdiler, tasinan, gelenler: dalli.gelenler, kaynak: dalli.kaynak.tur, onceki,
    });
    const oncekiTasinanlar = new Map<number, bigint>(dalli.kaynak.tur === 'ilk' ? [[tasinan.malzemeNo, 0n]] : dalli.gelenler.map((p) => [p.malzemeId, 0n]));
    return { ...plan, oncekiTasinanlar, sayim: { ...sayim, dalli: true } };
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  if (tasinan === null) return null;
  const plan = uretimAdimPlani({
    adet, ilkAdim: oncekiOpNo === null, sonAdim: bilgi.sonAdim, statuId,
    oncekiStatuId: oncekiOpNo === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId }),
    oncekiCiktili: oncekiOpNo !== null && (await cikti(oncekiOpNo)) !== null,
    cikti: bilgi.sonAdim ? null : await cikti(bilgi.opNo), girdiler: bilgi.girdiler, tasinan, onceki,
  });
  return { ...plan, oncekiTasinanlar: new Map([[tasinan.malzemeNo, adetMiktari(onceki, tasinan.miktar, tasinan.bolen)]]), sayim: { ...sayim, dalli: false } };
}

// adet: adımın adedi (emrin adedi değil; adimdakiAdet).
// 4620 D7c2: adımın adet kadar sayımında düşecek girdi (sarflar ve çevrilen taşınan parçanın kaynak statüsü); planı sayımla aynı kurar.
// Rework kararı -W'nin payını bununla taşır (Risk D7c2 koşul 1). Planı olmayan adımda null.
export async function adimGirdiPayi(db: Db, uretimEmriId: number, isEmriId: number, adet: number): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint }[] | null> {
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  const bilgi = await adimBilgisi(db, isEmriId);
  const adim = await isEmriOzeti(db, isEmriId);
  if (emir?.malzemeNo == null || bilgi === null || adim === null) return null;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: adim.opNo, uretimEmriId });
  const plan = await adimPlaniKur(db, uretimEmriId, emir.malzemeNo, statuId, bilgi, BigInt(adet) * 1000n);
  if (plan === null) return null;
  const kalemler = plan.sarflar.map((x) => ({ malzemeId: x.malzemeId, statuId: x.statuId, miktar: x.miktar }));
  if (plan.cevirme !== null) kalemler.push({ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar });
  // 4641: statüsüz ilk adım taşıdığı hammaddeyi ne düşer ne çevirir (parça sonraki adımda düşer); hatalı parçanın payı yine odur.
  const tasinan = bilgi.oncekiOpNolari.length === 0 ? bilgi.girdiler.find((x) => x.malzemeNo === bilgi.tasinan?.malzemeNo) : undefined;
  if (tasinan !== undefined && !kalemler.some((k) => k.malzemeId === tasinan.malzemeNo)) {
    kalemler.push({ malzemeId: tasinan.malzemeNo, statuId: null, miktar: adetMiktari(BigInt(adet) * 1000n, tasinan.miktar, tasinan.bolen) });
  }
  return kalemler;
}

// 1554 a: adımın bu sayımdan önceki toplam adedi (binde, adetMiktari'nin onceki'si). Sayım satırı olaydan önce aynı işlemde yazılır;
// okunan toplam bu sayımı içerir. Sağlam akışı sağlam, karar bekleyen ve red toplamıdır: kalite kararı karar bekleyenden düşüp sağlam ya da
// redde yazar, toplam değişmez (stok da kararda sarf yazmaz). Hurda akışı adımın net hurdasıdır. Artı farkta önceki toplamdan farkı
// düşülmüş hâl, eksi farkta (geri alma) sayım sonrası toplam; ikisinde de geri alınan aralık önce yazılanla aynıdır.
export async function oncekiSayilan(db: Db, uretimEmriId: number, isEmriId: number, akis: 'saglam' | 'hurda', fark: bigint): Promise<bigint> {
  const a = (await aralikAdetleri(db, 'is_emri', [isEmriId], '-infinity', 'infinity')).get(isEmriId);
  let toplam = akis === 'hurda' ? a?.hurda ?? 0 : a?.saglam ?? 0;
  if (akis === 'saglam') {
    const k = (await adimKararSayaclari(db, [uretimEmriId])).get(uretimEmriId)?.find((x) => x.isEmriId === isEmriId);
    toplam += (k?.kararBekliyor ?? 0) + (k?.red ?? 0);
  }
  const sonra = BigInt(toplam) * 1000n;
  const once = fark > 0n ? sonra - fark : sonra;
  return once > 0n ? once : 0n;
}
// Döner: sayım cevabına giden uyarı (yoksa null); sayım hiçbir uyarıda durmaz.
export async function uretimSayimiYansit(db: Db, g: UretimSayimiYansimasi): Promise<{ uyari: string | null }> {
  const yok = { uyari: null };
  const fark = binde(g.stokFarki ?? g.fark);
  if (fark === 0n) return yok;
  // 4514 b: sayımsız uzlaştırma (sayım farkı 0) adımın son kartına yazar; kart kapanmışsa önceki adımın sayımı reddedilmesin diye
  // kartsız sayım gibi emrin partisine düşer.
  const sayilan = binde(g.fark) === 0n
    ? await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId).catch(() => sayimKarti(db, g.uretimEmriId, null))
    : await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId, g.kaliteKarariLotu === true, binde(g.fark) > 0n);
  const kart: SayimKarti = {
    ...sayilan, ...(g.isEmriId === null ? {} : { baslatma: await sorgular.baslatmaPartileri(db, g.isEmriId) }),
    ...(g.yalnizKendiLotu === true && sayilan.id !== null && fark < 0n ? { yalniz: true as const } : {}),
  };
  const kalite: KaliteDurumu = g.kaliteDurumu ?? 'serbest';
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  // Adımsız eski emrin kartı yok; mamul ve yarı mamul dışı kart stoğa üretimle girmez (üretim girişiyle aynı kural).
  if (emir.malzemeNo === null) return yok;
  const malzemeId = emir.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return yok;
  const adim = g.isEmriId === null ? null : await isEmriOzeti(db, g.isEmriId);
  // Kabulde sayım kalite adımınındır, parçanın geçtiği adım hatalı adımdır: plan, statü ve yer ondan okunur; hareket sayımın emrinde kalır.
  const parca = g.parcaninAdimi;
  const parcaEmri = parca?.uretimEmriId ?? g.uretimEmriId;
  const gecilen = parca === undefined ? adim : await isEmriOzeti(db, parca.isEmriId);
  const statuId = gecilen === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: malzemeId, opNo: gecilen.opNo, uretimEmriId: parcaEmri });
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const aciklama = `${sorgular.URETIM_SAYIMI}${emir.emirNo}${adim ? ` · OP ${String(adim.opNo)}` : ''}${kararOpu(parca, gecilen?.opNo)}`;
  const okunan = g.isEmriId === null ? null : await adimBilgisi(db, parca?.isEmriId ?? g.isEmriId);
  const bilgi = okunan !== null && parca?.sonAdim === true ? { ...okunan, sonAdim: true } : okunan;
  // 4641 D3 (Risk D3 koşul 1-2): hatalı parçanın kalite ve rework adımının sağlam sayımı parçanın hâlini değiştirmez; artış da geri alma
  // da hareket yazmaz. Hurda sayımı (hurdaSayimiYansit) bugünkü gibi düşer. Kabulde tekrar adımı kalkar: parçayı hatalı adımdan geçiren
  // tek sayım kalite kararınınkidir, o yansır.
  if (bilgi?.zincirDisi === true) return yok;
  // 4514 b: sınırlı yansımada önceki, stoğa yansıyandır (artıda olaydan önceki, ekside sonraki; oncekiSayilan ile aynı anlam).
  // Kabulde önceki, hatalı adımın kendi sağlamıdır; kolda parça ayrı sayılır (kolun tekrar adımı gibi sıfırdan).
  const onceki = g.isEmriId === null || parcaEmri !== g.uretimEmriId ? 0n
    : parca !== undefined ? await oncekiSayilan(db, parcaEmri, parca.isEmriId, 'saglam', 0n)
    : g.stokOncesi !== undefined ? binde(g.stokOncesi) + (fark < 0n ? fark : 0n)
    : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', fark);
  // Dallı kolda parça üst emirden gelir: plan kolun aynı adımından kurulur, elle verilenle açıklanan eksik orada bilinir (mirastaKabulEdilen).
  const kolunki = bilgi === null || parcaEmri === g.uretimEmriId || bilgi.onculOpNolari === null ? null : await emrindekiKarsiligi(db, g.uretimEmriId, bilgi);
  const plan = bilgi === null ? null : await adimPlaniKur(db, kolunki?.uretimEmriId ?? parcaEmri, malzemeId, statuId, kolunki ?? bilgi, fark > 0n ? fark : -fark, onceki);
  if (plan !== null) {
    const y: UretimYazimi = { uretimEmriId: g.uretimEmriId, kisiId: g.kisiId, konumId, malzemeId, aciklama, kalite, isEmriId: g.isEmriId, kart, uyarilar: new Set(), lotsuzDusen: new Set(), ...(parca === undefined ? {} : { parcaninAdimi: parca }) };
    const z = bilgi === null ? null : await elleZinciri(db, g.uretimEmriId, malzemeId, parca === undefined ? bilgi : await emrindekiKarsiligi(db, g.uretimEmriId, bilgi));
    await korumali(async () => {
      if (fark > 0n) {
        await uretimAdiminiYaz(db, y, plan, z);
        await sayilincaGidisEksisiniKapat(db, z, { kisiId: g.kisiId, urunNo: malzemeId, konumId, aciklama });
        return;
      }
      await geriDonenAyirmayiSinirla(db, g.uretimEmriId, async () => {
        const hurda: HurdaYansimasi = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, istasyonId: g.istasyonId, kisiId: g.kisiId, fark: '0' };
        const duzeltme = parca === undefined ? await hurdayiYerineKoy(db, hurda, -fark) : null;
        // İlk adımın girdisi hammaddedir: hatalının parçası önceki adımdan gelmediği için dönen, kararın payı değildir.
        const gelenVar = plan.cevirme?.tasinan === true || plan.sarflar.some((x) => x.tasinan === true);
        const kararlar: KararBorclari = parca !== undefined || g.isEmriId === null || bilgi === null || !gelenVar ? { adet: 0n, bekleyen: 0n, borclar: [] }
          : await kararBorclari(db, { ...hurda, isEmriId: g.isEmriId }, { opNo: bilgi.opNo, isEmriId: g.isEmriId, saglam: onceki, azalan: -fark });
        const { adet: borcAdedi, borclar } = kararlar;
        const kabuller = borclar.length === 0 || bilgi === null ? kararsiz : await kararKabulleri(db, y, plan, borclar, { opNo: bilgi.opNo, isEmriId: g.isEmriId, saglam: onceki, azalan: -fark });
        const kararDuzeltmeleri: { b: KararBorcu; adet: bigint; duzeltme: HurdaDuzeltmesi }[] = [];
        let kalanBorc = duzeltme === null ? borcAdedi : 0n;
        for (const b of borclar) {
          const adet = b.hurda < kalanBorc ? b.hurda : kalanBorc;
          const yerine = adet > 0n ? await hurdayiYerineKoy(db, b.sayim, adet, { birakan: g.uretimEmriId, eksi: false }) : null;
          if (yerine !== null) { kararDuzeltmeleri.push({ b, adet, duzeltme: yerine }); kalanBorc -= adet; }
        }
        const kendiLotu = duzeltme === null || kart.yalniz === true ? {} : { kart: { ...kart, partiler: [...duzeltme.partiler, ...kart.partiler], once: [...duzeltme.partiler, ...(kart.once ?? kart.partiler)] } };
        const gelenler = await uretimAdiminiGeriAl(db, { ...y, ...kendiLotu }, plan, z, { adet: -fark, kalan: onceki, durdurmaz: g.ayrilanDurdurmaz === true }, kararlar, kabuller);
        for (const [m, eksik] of duzeltme?.eksikler ?? []) {
          const gelen = gelenler.get(m) ?? 0n;
          if (gelen > 0n) duzeltme!.miktarlar.set(m, (duzeltme!.miktarlar.get(m) ?? 0n) + (gelen < eksik ? gelen : eksik));
        }
        if (duzeltme !== null && duzeltme.miktarlar.size > 0) {
          const azalan = -fark, sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId!, 'hurda', 0n);
          // Yerine konan kadarı düşer: varsa eksiği hurda girilirken bildirilmiştir, azaltmada yinelenmez.
          await hurdayiYaz(db, { ...hurda, fark: bindenMetin(sayilan < azalan ? sayilan : azalan) }, { ...duzeltme, asama: 'yaz' });
        }
        for (const [m, borc] of kabuller.borc) gelenler.set(m, enAzi(gelenler.get(m) ?? 0n, borc));
        for (const { b, adet, duzeltme: k } of kararDuzeltmeleri) {
          for (const [m, eksik] of k.eksikler) {
            const gelen = gelenler.get(m) ?? 0n, pay = gelen < eksik ? gelen : eksik;
            k.eksikler.set(m, pay);
            gelenler.set(m, gelen - pay);
          }
          await hurdayiYaz(db, { ...b.sayim, fark: bindenMetin(adet) }, { ...k, asama: 'yaz' });
        }
        for (const b of borclar) kalanBorc -= await kabulunPayiniYaz(db, { ...y, lotsuzDusen: y.lotsuzDusen! }, b, statuId, kalanBorc, gelenler);
        for (const b of borclar) {
          await kararEksisiniKapat(db, b, kalanBorc, g.uretimEmriId);
          await kabulEksisiniKapat(db, y, b, kalanBorc, statuId);
        }
        await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
      });
      await artanPayiGecir(db, g);
    });
    if (fark > 0n && bilgi?.sonAdim === true) await besledigiEmreAyir(db, g.kisiId, emir.besledigiEmirId, malzemeId, fark);
    for (const kart of y.lotsuzDusen!) await ilerleyinceEksiyiKapat(db, g.kisiId, g.uretimEmriId, kart);
    return { uyari: y.uyarilar!.size === 0 ? null : [...y.uyarilar!].join(' ') };
  }
  // 5235: önce hurda, sonra sağlamın düzeltmesi girildiyse sağlamdan çıkan parça zaten hurdadır; hurdanın düşmemiş payı şimdi düşer.
  const hurdasiniDus = async (): Promise<bigint> => {
    if (fark >= 0n || g.isEmriId === null || bilgi === null || parca !== undefined) return 0n;
    return korumali(() => azalaninHurdasiniDus(db, donenHurdasi(g.isEmriId!, malzemeId, konumId, statuId, emir.emirNo, bilgi.opNo, g), -fark));
  };
  // Girdisiz rotada ara adım ürün girmez: emrin ürünü rotanın sonunda çıkar; yoksa her adımın sayımı mamulü yeniden ekler.
  if (bilgi !== null && !bilgi.sonAdim) {
    await hurdasiniDus();
    return yok;
  }
  // 4335: üste birleşmiş kolun dönüşü (kolun partisinde) üstün son adımında alınır; geri alma ve azalış onu da görür.
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const donen: DonenSayimi = { malzemeId, konumId, uretimEmriId: g.uretimEmriId, statuId, kalite, aciklama, emirler, onceki: fark > 0n ? onceki : onceki - fark };
  if (bilgi?.sonAdim === true) await donenAilesiniKilitle(db, emirler);
  const azaldi = fark < 0n && bilgi?.sonAdim === true && parca === undefined;
  const kendiGirisi = async (): Promise<bigint> => (azaldi ? binde(await sorgular.sayimGirisleri(db, malzemeId, emirler)) : 0n);
  const oncekiGiris = await kendiGirisi();
  await korumali(async () => {
    const bakiyeler = kartOnce(await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, emirler), kart);
    if (fark > 0n) {
      if (bilgi?.sonAdim === true) {
        const bekleyen = binde(await sorgular.emrinKararBekleyeni(db, malzemeId, [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)]));
        if (bekleyen > 0n) throw cakisma(gkkBekleyenDonusEngeli(bekleyen));
      }
      const plan = sayimArtisPlani(fark, statuId, bakiyeler, kalite);
      for (const d of plan.donusumler) await statuCevir(db, g.kisiId, { malzemeId, konumId, ...d, aciklama, uretimEmriId: g.uretimEmriId });
      // 3871 a: girdisiz rotada son adım önce emrin dönen parçasından düşer (fason dönüşü kabulde); yalnız kalanı yeni giriştir.
      // Adımsız (eski) emrin sayımı bu kurala girmez: fason adımı yoktur.
      const giris = plan.giris - (plan.giris > 0n && bilgi?.sonAdim === true ? await donenParcayiAl(db, g.kisiId, donen, plan.giris, fark - plan.giris) : 0n);
      if (giris > 0n) {
        const partiId = await uretimPartisi(db, { malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: kart.id, kisiId: g.kisiId });
        const miktar = bindenMetin(giris);
        await sorgular.hareketYaz(db, hareket({
          tur: 'giris', malzemeId, miktar, kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: statuId,
          hedefKaliteDurumu: kalite, girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, aciklama,
        }));
        await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId, kaliteDurumu: kalite, fark: giris });
      }
      return;
    }
    // 3888 a: son adımın geri alınan sayımı önce kabulden aldığı fason dönüşünü kabule geri taşır; kalanı eski yoldan düşer.
    const { geri, havuzda } = bilgi?.sonAdim === true ? await donenParcayiGeriTasi(db, g.kisiId, donen, -fark) : { geri: 0n, havuzda: false };
    if (geri === -fark) return;
    const kalanBakiyeler = geriAlmaAdaylari(geri === 0n ? bakiyeler : await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, emirler), kart);
    // 5231: dönen parça üst işin ya da işin kartsız lotundadır; yeni giriş sayımın lotundan düşer.
    if (havuzda) {
      const girisliler = await sorgular.sayimGirisliPartiler(db, malzemeId, emirler);
      kalanBakiyeler.sort((a, b) => Number(girisliler.includes(b.partiId)) - Number(girisliler.includes(a.partiId)));
    }
    const plan = sayimAzalisPlani(-fark - geri, statuId, kalanBakiyeler, await sorgular.netStatuDonusumleri(db, konumId, malzemeId, emirler, statuId), kalite);
    if (plan === null) {
      if (kart.yalniz === true) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
      const edilen = await sorgular.konumdanTeslimEdilen(db, konumId, g.uretimEmriId);
      throw dogrulama(`${bindenMetin(binde(edilen))} adet teslim edildi; sayı bunun altına düşürülemez.`, 'saglamAdet');
    }
    for (const d of plan.donusumler) await statuCevir(db, g.kisiId, { malzemeId, konumId, ...d, aciklama, uretimEmriId: g.uretimEmriId });
    for (const x of plan.geriAlinacaklar) await uretimGirisiniDus(db, g.kisiId, { malzemeId, konumId, uretimEmriId: g.uretimEmriId, ...x, aciklama });
  });
  const dusen = await hurdasiniDus();
  if (azaldi) return korumali(async () => fazlaGirisleriKaldir(db, { malzemeId, uretimEmriId: g.uretimEmriId, kisiId: g.kisiId }, -fark - (oncekiGiris - await kendiGirisi()) - dusen));
  if (fark > 0n && bilgi?.sonAdim === true) await besledigiEmreAyir(db, g.kisiId, emir.besledigiEmirId, malzemeId, fark);
  return yok;
}
// Kabul edilen parçanın hatalı adımı üst işte, sayımı koldadır: elle verilenin hesabı kolun aynı op numaralı adımından okunur (karar sırasında
// tekrar adımı henüz durur). Kol açılmadıysa adım zaten bu işindir.
async function emrindekiKarsiligi(db: Db, uretimEmriId: number, bilgi: AdimBilgisi): Promise<AdimBilgisi> {
  if (bilgi.uretimEmriId === uretimEmriId) return bilgi;
  const idler = (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  return [...(await adimBilgileri(db, idler)).values()].find((b) => b.opNo === bilgi.opNo && !b.zincirDisi) ?? bilgi;
}
// 4531 D3c2: SmartES emrinin açılış devri. Ara adımın senkron açılışından önce üretilip ardılına geçmemiş parçası (adet: öncülün tabanı
// eksi bu adımın tabanı) stokta yoktur; bu adımın SmartES sayımı onu tüketemezse sayım yazılmaz (kart 3340). Devir, bu adımın tüketim
// planındaki taşınan kalemi (öncülün çıktısı ya da öncül statüsündeki taşınan malzeme; birim, bölen ve oran plandan) tüketmeden adımın
// istasyonuna giriş yazar. Hammadde (ilk adımın depodan gelen girdisi) ve adımın öteki girdileri devre girmez. Birleşmeli (birden çok
// öncüllü) adımda devir kurulmaz: false. Maliyet ve sarf yoktur; malzeme fişine (Logo) bağlanmaz.
export async function smartesAcilisDevri(db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number; adet: number; kisiId: number }): Promise<boolean> {
  if (g.adet <= 0) return true;
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return true;
  const malzemeId = emir.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return true;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return true;
  const dalli = await dalliTasima(db, malzemeId, bilgi, g.uretimEmriId);
  if (dalli !== null && dalli.kaynak.tur === 'birlesme') return false;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: malzemeId, opNo: bilgi.opNo, uretimEmriId: g.uretimEmriId });
  const adet = BigInt(g.adet) * 1000n;
  const plan = await adimPlaniKur(db, g.uretimEmriId, malzemeId, statuId, bilgi, adet, await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n));
  if (plan === null) return true;
  const kalemler = [
    ...plan.sarflar.filter((x) => x.tasinan === true).map((x) => ({ malzemeId: x.malzemeId, statuId: x.statuId, miktar: x.miktar })),
    ...(plan.cevirme?.tasinan === true ? [{ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar }] : []),
  ].filter((x) => x.miktar > 0n);
  if (kalemler.length === 0) return true;
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const aciklama = `${sorgular.SMARTES_DEVRI} · emir ${emir.emirNo} · OP ${String(bilgi.opNo)}`;
  for (const k of kalemler) {
    const partiId = await uretimPartisi(db, { malzemeId: k.malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: null, kisiId: g.kisiId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: k.malzemeId, miktar: bindenMetin(k.miktar), kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: k.statuId,
      hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, aciklama, malzemeFissiz: true,
    }));
    await bakiyeDegistir(db, { malzemeId: k.malzemeId, konumId, partiId, statuId: k.statuId, kaliteDurumu: 'serbest', fark: k.miktar });
  }
  return true;
}
// ---- Hurdanın girdisi (kart G1) ---------------------------------------------------------------------------------------------------
// Terminalde hurdaya ayrılan parçanın taşınan HM'si (reçetedeki adet miktarı, sağlam sayımdaki gibi yukarı yuvarlı) istasyondaki emrin
// stoğundan FİRE ÇIKIŞI olarak düşer; HM serbestte kalmaz. Seçim (ayrılan statüden fire çıkışı) yalnız hurdaHmDus ve hurdaHmGeriAl'dadır.
// 4369: önceki adımın parçası (tasinan) sağlam sayımdaki yerlerden düşer (istasyon, sonra tasinanEkKonumlari); ilk adım yalnız istasyon.
// Yetmeyen varsa hurda yazılmaz (kart 3340); eksi fark (hurda geri alma) bu hurdanın fire çıkışlarını geri alır.
// Parçanın HM'sinin arandığı statüler: önceki adımdan gelen statü, serbest, adım statüsü (ilk adımda önceki statü yoktur).
export interface HurdaSayimiYansimasi {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; hurdaNedeniId: number; fark: string; refakatPartisiId?: number | null;
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
}
// Adıma gelen parçalar: dallı emirde (1348 a) birleştirmede her dalın parçası, öteki adımda taşınan; adımın statüsü yalnız taşınanındır.
// Hurda sayımı ve kalite istasyonunun lot reddi (4823) aynı listeyi okur.
export interface AdimaGelenParca { malzemeId: number; miktar: string; bolen?: number; statuler: (number | null)[]; oran?: GelenOrani; tasinan: boolean; miras?: MirasParca }
export async function adimaGelenParcalar(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number, statuId: number | null,
): Promise<{ dalli: boolean; parcalar: AdimaGelenParca[] }> {
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  if (dalli?.kaynak.tur === 'birlesme') {
    return { dalli: true, parcalar: dalli.gelenler.map((p) => ({ malzemeId: p.malzemeId, miktar: p.miktar, bolen: p.bolen, statuler: p.miras === undefined ? [p.statuId, null] : [p.statuId], oran: p.oran, tasinan: true, miras: p.miras })) };
  }
  if (dalli !== null) {
    const p = dalli.gelenler[0], t = dalli.tasinan;
    // Taşınanın miktarı adımın adediyledir (oran içinde); oran ayrıca verilirse iki kez uygulanır.
    return { dalli: true, parcalar: t === null ? [] : [{ malzemeId: t.malzemeNo, miktar: t.miktar, bolen: t.bolen, statuler: [p?.statuId ?? null, null, statuId], ...(p ? { miras: p.miras } : {}), tasinan: dalli.kaynak.tur === 'oncul' }] };
  }
  const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
  const oncekiStatuId = oncekiOpNo === null || adimStatusu === null || (await cikti(oncekiOpNo)) !== null
    ? null : await adimStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
  return { dalli: false, parcalar: tasinan === null ? [] : [{ malzemeId: tasinan.malzemeNo, miktar: tasinan.miktar, statuler: [oncekiStatuId, null, statuId], tasinan: oncekiOpNo !== null }] };
}
const SAYIM_ACIKLAMASI = 'Üretim sayımı';
// Dallı rotada rework'ün ara adımının öncülü yoktur, gelen parçası rotadan okunamaz: oradaki parça, hatalı ayrıldığı adıma gelen parçadır (5112).
export async function reworktekiParcaninAdimi(db: Db, isEmriId: number, bilgi: AdimBilgisi): Promise<AdimBilgisi> {
  if (!bilgi.zincirDisi || bilgi.yerineOpNo != null) return bilgi;
  const birakanlar = await parcayiBirakanEmirler(db, bilgi.uretimEmriId);
  const opNo = (await reworkYerleri(db, birakanlar))(isEmriId, bilgi);
  const idler = (await emirlerinIsEmriIdleri(db, [bilgi.uretimEmriId])).get(bilgi.uretimEmriId) ?? [];
  const adimlar = opNo === null ? [] : [...(await adimBilgileri(db, idler)).values()].filter((b) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  if (!bilgi.emirAdimlari.some((a) => a.onculOpNolari != null)) {
    // Düz rotada tekrar adımından yeniden ayrılan parçanın önünde hatalı adım da görünür; parça o adımdan geçmemiştir (5118). Rework'teyken bölünen
    // partide o adımın yerinde tekrar adımının kopyası durur, numarası onunkidir (5140).
    const i = bilgi.oncekiOpNolari.findIndex((o) => o === opNo || adimlar.some((a) => a.opNo === o));
    return i < 0 ? bilgi : { ...bilgi, oncekiOpNolari: bilgi.oncekiOpNolari.slice(0, i) };
  }
  if (adimlar.length > 0 || opNo === null) return adimlar[0] ?? bilgi;
  // 5209: hepsi hurda olan kol kapanınca adımları silinir; hatalı adım parçayı bırakan işte durur.
  const bulunanlar = [...(await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, birakanlar)).values()].flat())).values()].filter((b) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  return birakanlar.flatMap((e) => bulunanlar.filter((b) => b.uretimEmriId === e))[0] ?? bilgi;
}

// 5285: fazla sayımlar aynı yerin eksisine yazılır: bir partinin geri aldığı parça ötekinin eksisini kapatır, ötekinin geri aldığı da payı dolmuş
// partiye ayrılı kalırdı. Azaltan işin payını aşan ayrılanı, aynı işten bölünmüş ve parçası eksik kalan işe geçer. Hammadde ve satın alınan parça
// bütün işin ihtiyacına göre ayrılır, burada geçmez (geriDonenAyirmayiSinirla). Kalite ve rework adımında sayılan parça kolunundur, geçmez.
// Partiler sıraya üst işin kilidiyle girer: çağıran sayıyı azaltmadan önce almıştır.
async function artanPayiGecir(db: Db, g: { uretimEmriId: number; isEmriId: number | null; kisiId: number }): Promise<void> {
  if (g.isEmriId === null) return;
  const aile = (await bolunmeAilesi(db, g.uretimEmriId)).map((e) => e.emirId);
  const bilgi = aile.length < 2 ? null : await adimBilgisi(db, g.isEmriId);
  if (bilgi === null || bilgi.zincirDisi) return;
  for (const k of await adimGirdiPayi(db, g.uretimEmriId, g.isEmriId, 1) ?? []) {
    if (k.statuId === null) continue;
    const ayrilanlar = await acikRezerveler(db, k.malzemeId, k.statuId), ayrili = (emirId: number): bigint => ayrilanlar.get(emirId) ?? 0n;
    if (ayrili(g.uretimEmriId) <= 0n) continue;
    const isler = await adimdaKalanlar(db, aile, bilgi.yerineOpNo ?? bilgi.opNo, k, ayrilanlar);
    const azaltan = isler.find((a) => a.emirId === g.uretimEmriId);
    if (azaltan === undefined) continue;
    let fazla = ayrili(azaltan.emirId) - (azaltan.kendi > azaltan.gereken ? azaltan.kendi : azaltan.gereken);
    for (const a of isler) {
      const eksik = a.gereken - ayrili(a.emirId);
      // Binde beşe kadar eksik yuvarlamadır.
      if (a === azaltan || eksik <= 5n || fazla <= 0n) continue;
      fazla -= await ayrilaniDevret(db, { malzemeId: k.malzemeId, statuId: k.statuId, miktar: fazla < eksik ? fazla : eksik, kaynakId: azaltan.emirId, hedefId: a.emirId, neden: 'Fazla sayımdan dönen parçanın payı', kisiId: g.kisiId });
    }
  }
}
// İşlerin bu adımda daha sayacağı parçanın miktarı (gereken) ve bu hâle kendi soktuğundan ne kendisinin ne hatalısının kolunun kullandığı ya da
// elinde tuttuğu (kendi). Bu hâli kendi adımında yapan işin gerekeni onu aşmaz: önceki adımı bitmemiş işin parçası henüz yoktur, eksik değildir. Kapalı işin ve biten adımın gerekeni sıfırdır.
async function adimdaKalanlar(
  db: Db, emirler: readonly number[], opNo: number, k: { malzemeId: number; statuId: number | null }, ayrilanlar: ReadonlyMap<number, bigint>,
): Promise<{ emirId: number; gereken: bigint; kendi: bigint }[]> {
  const hedefler = await adimHedefleri(db, emirler, opNo);
  const sayilan = await adimSayilanlari(db, emirler, opNo);
  const adimlar = await isEmriOzetleri(db, hedefler.map((h) => h.isEmriId));
  const durumlar = await emirDurumlari(db, emirler);
  const kalanlar: { emirId: number; gereken: bigint; kendi: bigint }[] = [];
  for (const h of hedefler) {
    const s = sayilan.get(h.isEmriId), bitti = adimlar.get(h.isEmriId)?.durum === 'tamam' || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(h.uretimEmriId) ?? '');
    const adet = bitti ? 0n : h.adet - BigInt(await acikKolaAyrilan(db, h.isEmriId)) * 1000n - (s?.saglam ?? 0n) - (s?.hurda ?? 0n);
    const pay = adet <= 0n ? [] : await adimGirdiPayi(db, h.uretimEmriId, h.isEmriId, Number(adet) / 1000) ?? [];
    const gereken = pay.filter((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId).reduce((t, x) => t + x.miktar, 0n);
    const kollar = [...new Set((await parcayiUsttenAlanKollar(db, h.uretimEmriId, false)).map((x) => x.emirId))];
    const akis = await sorgular.emrinHavuzAkisi(db, [h.uretimEmriId, ...kollar], k.malzemeId);
    const giren = akis.reduce((t, a) => (a.hedefStatuId === k.statuId && a.kaynakStatuId !== k.statuId ? t + binde(a.miktar) : t), 0n);
    const kullanilan = akis.reduce((t, a) => (a.kaynakStatuId === k.statuId && a.hedefStatuId !== k.statuId ? t + binde(a.miktar) : t), 0n);
    const kendi = sifirdan(giren - kullanilan - kollar.reduce((t, id) => t + (ayrilanlar.get(id) ?? 0n), 0n));
    const kendiYapar = gereken > kendi && await halinAdimiVarMi(db, h.uretimEmriId, k.statuId);
    kalanlar.push({ emirId: h.uretimEmriId, gereken: kendiYapar ? kendi : gereken, kendi });
  }
  return kalanlar;
}
// Parçayı bu hâle getiren adım bu işte mi: önceki adımdan sonra bölünen partinin ve hatalının kolunun parçası üst işte yapılmıştır.
async function halinAdimiVarMi(db: Db, uretimEmriId: number, statuId: number | null): Promise<boolean> {
  const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
  if (malzemeNo === null || adimStatusu === null) return false;
  for (const b of (await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? [])).values()) {
    if (!b.zincirDisi && await adimStatusu(db, { malzemeNo, opNo: b.opNo, uretimEmriId }) === statuId) return true;
  }
  return false;
}

export async function hurdaSayimiYansit(db: Db, g: HurdaSayimiYansimasi): Promise<{ uyari: string | null }> {
  if (binde(g.fark) > 0n) return hurdayiYaz(db, g, null);
  let sonuc: { uyari: string | null } = { uyari: null };
  await geriDonenAyirmayiSinirla(db, g.uretimEmriId, async () => { sonuc = await hurdayiYaz(db, g, null); });
  await artanPayiGecir(db, g);
  return sonuc;
}
// 5153: bütün parçalar sayıldıktan sonra girilen hurda, parçasını gelen hâlin dışından (sayılmış olandan) düşmüştür (4865). Sağlam azaltılınca o
// parça zaten hurdadır: hurdanın o payı önce yerine döner ('al'), sağlam azalır, pay gelen hâlden yeniden düşer ('yaz'). Sayım kaydı değişmez.
// eksikler: üst işin parçası stokta bulunmadığı için hiç düşülmemiş hurda payı (5019); azaltmada dönen parça kadarı 'yaz'da düşer.
interface HurdaDuzeltmesi { asama: 'al' | 'yaz'; miktarlar: Map<number, bigint>; eksikler: Map<number, bigint>; partiler: Set<number>; karar?: KararYeri }
// birakan: parçayı bırakan iş, payı ondan geçer. eksi: yalnız açık eksi yazılmış hurda.
interface KararYeri { birakan: number; eksi: boolean }
type HurdaYansimasi = Omit<HurdaSayimiYansimasi, 'hurdaNedeniId'>;
async function hurdayiYerineKoy(db: Db, g: HurdaYansimasi, azalan: bigint, karar?: KararYeri): Promise<HurdaDuzeltmesi | null> {
  if (g.isEmriId === null) return null;
  const sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', 0n);
  const duzeltme: HurdaDuzeltmesi = { asama: 'al', miktarlar: new Map(), eksikler: new Map(), partiler: new Set(), ...(karar === undefined ? {} : { karar }) };
  if (sayilan > 0n) await hurdayiYaz(db, { ...g, fark: bindenMetin(sayilan < azalan ? -sayilan : -azalan) }, duzeltme);
  return duzeltme.miktarlar.size + duzeltme.eksikler.size === 0 ? null : duzeltme;
}
// 5210, 5242: hatalı parçanın payını fazla sağlam sayım almışken verilen kararın sayımı onu bulamamış ya da hammaddeden, eksiden düşmüştür. Fazla
// geri alınınca parça o kararındır. azalan: bu düzeltmede geri alınan adet.
interface KararBorcu { sayim: HurdaYansimasi; saglam: bigint; hurda: bigint }
// bekleyen: kararı verilmemiş, sayımı yansımamış adet.
interface KararBorclari { adet: bigint; bekleyen: bigint; borclar: KararBorcu[] }
async function kararBorclari(db: Db, g: HurdaYansimasi & { isEmriId: number }, d: MirasDuzeltmesi): Promise<KararBorclari> {
  const { butunu, hedef } = await adimSayisi(db, g.uretimEmriId, d);
  const fazla = butunu.saglam + butunu.hurda + d.azalan - hedef;
  if (fazla <= 0n) return { adet: 0n, bekleyen: 0n, borclar: [] };
  const opNo = await duzeltilenOp(db, d);
  const ayrilanlar = await parcayiUsttenAlanKollar(db, g.uretimEmriId, false), kollar = [...new Set(ayrilanlar.map((k) => k.emirId))];
  const sayilanlar = [...await adimSayilanlari(db, [g.uretimEmriId, ...kollar], opNo)].filter(([id, s]) => id !== g.isEmriId && s.saglam + s.hurda > 0n);
  const kokler = new Map((await araAdimKokleri(db, [g.uretimEmriId, ...kollar])).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  const bilgiler = await adimBilgileri(db, sayilanlar.flatMap(([id]) => [id, kokler.get(id) ?? id]));
  const durumlar = await emirDurumlari(db, kollar);
  const acik = (emirId: number): boolean => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(emirId) ?? '');
  const borclar: KararBorcu[] = [];
  const adimdan = new Set<number>();
  for (const k of ayrilanlar) if (k.isEmriId === g.isEmriId || adimdan.has(k.adimEmriId)) adimdan.add(k.emirId);
  let bekleyen = 0n;
  for (const kol of adimdan) if (acik(kol)) bekleyen += BigInt(Math.round(await adimdakiPay(db, g.isEmriId, kol) * 1000));
  for (const [isEmriId, s] of sayilanlar) {
    const b = bilgiler.get(isEmriId), hatali = kokler.get(isEmriId), kok = hatali === undefined ? undefined : bilgiler.get(hatali);
    if (b === undefined) continue;
    if (adimdan.has(b.uretimEmriId) && acik(b.uretimEmriId)) bekleyen -= s.saglam + s.hurda;
    const karar = b.zincirDisi && kok !== undefined ? { parcaninAdimi: { uretimEmriId: kok.uretimEmriId, isEmriId: hatali! } } : {};
    borclar.push({ sayim: { ...g, uretimEmriId: b.uretimEmriId, isEmriId, ...karar }, ...s });
  }
  return { adet: d.azalan < fazla ? d.azalan : fazla, bekleyen: bekleyen > 0n ? bekleyen : 0n, borclar };
}
// Dallı rotada kabul edilenin parçası stokta bulunmadığı için düşülmemişse dönen parçadan düşer; katılmış kolun yapılmış parçası işindir.
const kararaDevret = (db: Db, k: { malzemeId: number; statuId: number | null; miktar: bigint; kisiId: number }, kaynakId: number, hedefId: number): Promise<bigint> =>
  (kaynakId === hedefId ? Promise.resolve(k.miktar) : ayrilaniDevret(db, { ...k, kaynakId, hedefId, neden: 'Kararı verilen hatalı parçanın payı' }));
async function kabulunPayiniYaz(
  db: Db, y: UretimYazimi, { sayim, saglam }: KararBorcu, statuId: number | null, enCok: bigint, gelenler: Map<number, bigint>,
): Promise<bigint> {
  const adet = saglam < enCok ? saglam : enCok;
  if (adet <= 0n || sayim.uretimEmriId === y.uretimEmriId || sayim.isEmriId === null) return 0n;
  const adimi = await adimBilgisi(db, sayim.parcaninAdimi?.isEmriId ?? sayim.isEmriId);
  if (adimi === null || adimi.onculOpNolari === null) return 0n;
  const kolunki = await emrindekiKarsiligi(db, sayim.uretimEmriId, adimi);
  const plan = await adimPlaniKur(db, kolunki.uretimEmriId, y.malzemeId, statuId, kolunki, saglam);
  if (plan === null) return 0n;
  const kolYazimi: UretimYazimi = { ...y, uretimEmriId: sayim.uretimEmriId, isEmriId: sayim.isEmriId, ...(sayim.parcaninAdimi === undefined ? {} : { parcaninAdimi: sayim.parcaninAdimi }) };
  const payi = async (k: { malzemeId: number; statuId: number | null; miktar: bigint }, cekilen: bigint): Promise<bigint> => {
    const eksik = k.miktar - cekilen, gelen = gelenler.get(k.malzemeId) ?? 0n;
    const pay = [eksik, gelen, kalanSarfi(k.miktar, { onceki: adet, adet: saglam })].reduce((a, b) => (b < a ? b : a));
    if (pay <= 5n) return 0n;
    const devredilen = await kararaDevret(db, { ...k, miktar: pay, kisiId: y.kisiId }, y.uretimEmriId, sayim.uretimEmriId);
    gelenler.set(k.malzemeId, gelen - devredilen);
    return devredilen;
  };
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const x of plan.sarflar) {
    if (x.tasinan !== true) continue;
    const miktar = await payi(x, cikisToplami((await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, x.malzemeId)).filter((h) => h.statuId === x.statuId)));
    if (miktar > 0n) sarflar.push({ ...x, miktar });
  }
  const c = plan.cevirme;
  const cevrilecek = c?.tasinan !== true ? 0n : await payi({ ...c, statuId: c.kaynakStatuId }, await netCevrilen(db, [sayim.uretimEmriId], c));
  if (sarflar.length === 0 && cevrilecek <= 0n) return 0n;
  await uretimAdiminiYaz(db, kolYazimi, { sarflar, cevirme: cevrilecek > 0n ? { ...c!, miktar: cevrilecek } : null, giris: null });
  if (cevrilecek > 0n) await ayrilaniDevret(db, { malzemeId: c!.malzemeId, statuId: c!.hedefStatuId, miktar: cevrilecek, kaynakId: sayim.uretimEmriId, hedefId: y.uretimEmriId, neden: 'Katılan kolun parçası', kisiId: y.kisiId });
  return adet;
}
// Elle verilen boşa çıkınca, onun yerine eksiye yazılmış kararın hurdası ondan sayılır; eksi hâlâ açıksa yeniden hesaplanır.
async function kararEksisiniKapat(db: Db, { sayim, hurda }: KararBorcu, enCok: bigint, birakan: number): Promise<void> {
  const adet = hurda < enCok ? hurda : enCok;
  if (adet <= 0n || sayim.parcaninAdimi === undefined) return;
  const yerine = await hurdayiYerineKoy(db, sayim, adet, { birakan, eksi: true });
  if (yerine !== null) await hurdayiYaz(db, { ...sayim, fark: bindenMetin(adet) }, { ...yerine, asama: 'yaz' });
}
// Düz rotada kabul edilenin eksisi de öyle: açık eksi çıkışı olan kabulün parçası, fazla geri alındıktan sonraki sayımlarla yeniden düşer.
async function kabulEksisiniKapat(db: Db, y: UretimYazimi, { sayim, saglam }: KararBorcu, enCok: bigint, statuId: number | null): Promise<void> {
  const { uretimEmriId, isEmriId, parcaninAdimi } = sayim;
  if (saglam <= 0n || enCok <= 0n || isEmriId === null || parcaninAdimi === undefined) return;
  const adimi = await adimBilgisi(db, parcaninAdimi.isEmriId);
  if (adimi === null || adimi.onculOpNolari !== null) return;
  // Kolda parça ayrı sayılır (uretimSayimiYansit'taki gibi sıfırdan).
  const onceki = parcaninAdimi.uretimEmriId === uretimEmriId ? await oncekiSayilan(db, uretimEmriId, parcaninAdimi.isEmriId, 'saglam', 0n) : 0n;
  const plan = await adimPlaniKur(db, parcaninAdimi.uretimEmriId, y.malzemeId, statuId, adimi, saglam, onceki);
  const kabul: UretimYazimi = { ...y, uretimEmriId, isEmriId, parcaninAdimi };
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const x of plan?.sarflar ?? []) {
    if (x.tasinan !== true) continue;
    const cikislar = (await sorgular.geriAlinmamisSarflar(db, uretimEmriId, x.malzemeId)).filter((h) => h.isEmriId === isEmriId && h.statuId === x.statuId);
    if ((await suz(cikislar, (h) => eksideMi(db, x.malzemeId, h, async () => aile ??= await bolunmeAilesi(db, uretimEmriId)))).length === 0) continue;
    await cikislariGeriAl(db, kabul, x.malzemeId, cikislar, cikisToplami(cikislar), 'uretime_sarf');
    sarflar.push(x);
  }
  if (sarflar.length === 0) return;
  // Karar verilince kolun tekrar adımı kalkar; elle verilenin zinciri kalite adımından okunur.
  const z = await elleZinciri(db, uretimEmriId, y.malzemeId, uretimEmriId === parcaninAdimi.uretimEmriId ? adimi : (await adimBilgisi(db, isEmriId))!);
  await uretimAdiminiYaz(db, kabul, { ...plan!, sarflar, cevirme: null, giris: null }, z);
}
const eksideMi = async (db: Db, malzemeId: number, h: sorgular.GeriAlinacakCikis, aile: () => ReturnType<typeof bolunmeAilesi>): Promise<boolean> => h.onayliEksi && h.partiId === null
  && await lotsuzAcik(db, malzemeId, { konumId: h.konumId, statuId: h.statuId, kaliteDurumu: 'serbest' }, await aile()) > 0n;
async function suz<T>(l: readonly T[], kosul: (x: T) => Promise<boolean>): Promise<T[]> {
  const kalan: T[] = [];
  for (const x of l) if (await kosul(x)) kalan.push(x);
  return kalan;
}
async function yersizHurdalar(
  db: Db, uretimEmriId: number, isEmriId: number, parcalar: readonly AdimaGelenParca[], sayilan: bigint, dalli: boolean, eksi: boolean | undefined,
): Promise<Map<number, { cikislar: sorgular.GeriAlinacakCikis[]; eksik: bigint }>> {
  const sonuc = new Map<number, { cikislar: sorgular.GeriAlinacakCikis[]; eksik: bigint }>();
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  for (const malzemeId of new Set(parcalar.map((p) => p.malzemeId))) {
    const bunlar = parcalar.filter((p) => p.malzemeId === malzemeId);
    const hepsi = await sorgular.geriAlinmamisHurdaCikislari(db, uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI);
    const cikislar = eksi === true ? await suz(hepsi, (h) => eksideMi(db, malzemeId, h, async () => aile ??= await bolunmeAilesi(db, uretimEmriId)))
      : hepsi.filter((h) => !bunlar.some((p) => (p.statuler[0] ?? null) === h.statuId));
    const gereken = eksi === true ? 0n : (eksi === false && dalli) || bunlar.every((p) => p.miras !== undefined) ? bunlar.reduce((t, p) => t + birikimliMiktar(sayilan, 0n, p.miktar, p.bolen, p.oran), 0n) : 0n;
    const eksik = gereken - cikisToplami(hepsi);
    if (cikislar.length > 0 || eksik > 0n) sonuc.set(malzemeId, { cikislar, eksik });
  }
  return sonuc;
}
const donenHurdasi = (
  isEmriId: number, malzemeId: number, konumId: number, statuId: number | null, emirNo: string, opNo: number, g: { uretimEmriId: number; kisiId: number }, hataliAdim: number | null = null,
): DonenHurdasi => ({ malzemeId, uretimEmriId: g.uretimEmriId, isEmriId, kisiId: g.kisiId, konumId, statuId, aciklama: `${sorgular.HURDA_ACIKLAMASI} · emir ${emirNo} · OP ${String(opNo)}`, hataliAdim });
async function hurdayiYaz(db: Db, g: HurdaYansimasi, duzeltme: HurdaDuzeltmesi | null): Promise<{ uyari: string | null }> {
  const yok = { uyari: null };
  const fark = binde(g.fark);
  if (fark === 0n) return yok;
  // Mamul hurdası üretimden giriş fişinin "Hurda" satırıdır; hareket yazılmasa da fiş değişir.
  await sorgular.emirFisiDegisti(db, g.uretimEmriId, 'uretim_girisi');
  if (g.isEmriId === null) return yok;
  const isEmriId = g.isEmriId;
  const refakat: SayimKarti = duzeltme === null ? await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId, g.kaliteKarariLotu === true, fark > 0n) : { id: null, partiler: [...duzeltme.partiler] };
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return yok;
  const o = await malzemeOzeti(db, emir.malzemeNo);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return yok;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return yok;
  // Kalite kararında (4694) hurda kalite adımına yazılır ama parça hatalı adımın parçasıdır: girdisi, statüsü ve yeri o adımdan okunur.
  const parca = g.parcaninAdimi;
  const parcaBilgisi = parca === undefined ? await reworktekiParcaninAdimi(db, g.isEmriId, bilgi) : await adimBilgisi(db, parca.isEmriId) ?? bilgi;
  const parcaEmri = parca?.uretimEmriId ?? g.uretimEmriId;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: emir.malzemeNo, opNo: parcaBilgisi.opNo, uretimEmriId: parcaEmri });
  // Dallı kolda parça üst emirden gelir (uretimSayimiYansit'teki gibi): kolun aynı adımından okunur.
  const kolunki = parcaEmri === g.uretimEmriId || parcaBilgisi.onculOpNolari === null ? null : await emrindekiKarsiligi(db, g.uretimEmriId, parcaBilgisi);
  const { dalli, parcalar } = await adimaGelenParcalar(db, emir.malzemeNo, kolunki ?? parcaBilgisi, kolunki?.uretimEmriId ?? parcaEmri, statuId);
  const sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', fark);
  const yersiz = duzeltme?.asama === 'al' ? await yersizHurdalar(db, g.uretimEmriId, isEmriId, parcalar, sayilan, dalli, duzeltme.karar?.eksi) : null;
  if (yersiz !== null) {
    if (yersiz.size === 0) return yok;
    // Azaltmanın ve yeniden yazmanın bütün satırları baştan, tek sırayla kilitlenir.
    await sorgular.parcaSatirlariniKilitle(db, parcalar.flatMap((p) => [...new Set([...p.statuler, statuId])].map((s) => ({ malzemeId: p.malzemeId, statuId: s }))), null);
  }
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const uyarilar = new Set<string>();
  if (parcalar.length === 0 && !dalli && duzeltme === null) {
    const h = donenHurdasi(isEmriId, emir.malzemeNo, konumId, statuId, emir.emirNo, bilgi.opNo, g, parca?.isEmriId ?? null);
    await korumali(async () => {
      if (fark > 0n) {
        const { uyari } = await donenHurdayiDus(db, h, fark);
        if (uyari !== null) uyarilar.add(uyari);
        return;
      }
      const gelen = await donenHurdayiGeriAl(db, h, -fark);
      if (parca !== undefined) return;
      const { uyari } = await fazlaGirisleriKaldir(db, { malzemeId: emir.malzemeNo!, uretimEmriId: g.uretimEmriId, kisiId: g.kisiId }, gelen);
      if (uyari !== null) uyarilar.add(uyari);
      await azalaninHurdasiniDus(db, h, -fark);
    });
  }
  const lotsuzDusen = new Set<number>();
  const onceki = yersiz === null ? sayilan : sayilan + fark;
  const z = dalli ? null : await elleZinciri(db, g.uretimEmriId, emir.malzemeNo, bilgi);
  const havuz = adiminHavuzu(z);
  // 5055: hurdası geri alınan parçalar aynı karttansa hangi dalınki olduğu hâlinden bilinir; tek parçalı kartta en yeni çıkış geri alınır.
  const karisabilir = (malzemeId: number): boolean => duzeltme === null && fark < 0n && parcalar.filter((p) => p.malzemeId === malzemeId).length > 1;
  const dalIstekleri: DalGeriIstegi[] = [];
  let dalYazimi: UretimYazimi | null = null;
  for (const p of parcalar) {
    if (!stoklanirMi((await malzemeOzeti(db, p.malzemeId))?.tur ?? '')) continue;
    const y: UretimYazimi = {
      uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kisiId: g.kisiId, konumId, malzemeId: p.malzemeId, aciklama: `${sorgular.HURDA_ACIKLAMASI} · emir ${emir.emirNo} · OP ${String(bilgi.opNo)}${kararOpu(parca, parcaBilgisi.opNo)}`,
      kart: refakat, uyarilar, lotsuzDusen, ...(parca === undefined ? {} : { parcaninAdimi: parca }),
    };
    const tam = birikimliMiktar(fark > 0n ? fark : -fark, onceki, p.miktar, p.bolen, p.oran);
    if (yersiz !== null && duzeltme !== null) {
      const { cikislar, eksik } = yersiz.get(p.malzemeId) ?? { cikislar: [], eksik: 0n };
      const duran = cikisToplami(cikislar);
      const al = tam < duran ? tam : duran;
      if (eksik > 0n) duzeltme.eksikler.set(p.malzemeId, eksik);
      if (al <= 0n) continue;
      for (const h of cikislar) if (h.partiId !== null) duzeltme.partiler.add(h.partiId);
      await eksiOnceCikislariGeriAl(db, y, p.malzemeId, cikislar, al, 'fire');
      yersiz.set(p.malzemeId, { cikislar: [], eksik });
      duzeltme.miktarlar.set(p.malzemeId, al);
      continue;
    }
    // 4235: doğrusal rotada elle verilen taşınanın hurdası adımın kaynak havuzundan çeker (havuz dışı statüye düşmez; düşseydi bir havuzun
    // çekileni öbürünün sayılanı olurdu). Geri almada da aynı aralığın mahsubu düşülür: mahsup edilen pay için fire çıkışı yazılmamıştır.
    const kayitli = fark > 0n || duzeltme !== null ? [] : await sorgular.geriAlinmamisHurdaCikislari(db, g.uretimEmriId, isEmriId, p.malzemeId, sorgular.HURDA_ACIKLAMASI);
    // Gelen hâli ve elle verileni bitiren fazla hurda yedek hâlden (hammadde, sayılmış parça) çeker: geri almada ilk o döner.
    const yedekMi = (h: sorgular.GeriAlinacakCikis): boolean => havuz === undefined && p.miras === undefined && h.statuId !== (p.statuler[0] ?? null);
    const yedek = cikisToplami(kayitli.filter(yedekMi));
    const asan = enAzGeriPayi(tam, cikisToplami(kayitli), birikimliMiktar(onceki, 0n, p.miktar, p.bolen, p.oran));
    const enAz = yedek <= asan ? asan : yedek < tam ? yedek : tam;
    const havuzdan = havuz === undefined ? null : await havuzMahsubu(db, { kisiId: g.kisiId, malzemeId: emir.malzemeNo }, z, p.malzemeId, havuz, tam, fark > 0n ? 'ileri' : 'geri', tam - enAz);
    let miktar = tam - (havuzdan ?? await hurdaElleMahsubu(db, g, { urunNo: emir.malzemeNo, opNo: bilgi.opNo, dalli, p, istenen: tam, onceki, fark }));
    if (miktar < enAz) miktar = enAz;
    const yerineKonan = duzeltme === null ? miktar : duzeltme.miktarlar.get(p.malzemeId) ?? 0n;
    const alinan = yerineKonan + (duzeltme?.karar === undefined ? 0n : duzeltme.eksikler.get(p.malzemeId) ?? 0n);
    if (alinan < miktar) miktar = alinan;
    duzeltme?.miktarlar.delete(p.malzemeId);
    if (karisabilir(p.malzemeId)) {
      dalYazimi = y;
      dalIstekleri.push({ malzemeId: p.malzemeId, statuId: p.statuler[0] ?? null, miktar, gereken: birikimliMiktar(onceki, 0n, p.miktar, p.bolen, p.oran) });
      continue;
    }
    if (miktar <= 0n) continue;
    // 4865: hurdaya ayrılan parça adıma gelen hâldedir; kendi hâlindeki, sayılmış başka bir parçadır. Kendi hâlinden yalnız gelen hâldeki payı
    // aşan kadar alınır (sayılmış parça sonradan hurda çıkmıştır); kalite kararında o da yalnız ayrılmamış serbest parçadan (elle çevrilmiş).
    // 4866: ilk adıma gelen hâl hammaddedir; payı emrin adıyla yola çıkmış, henüz sayılmamış olanıdır (gelecekHamPayi).
    const gelen = p.statuler[0] ?? null;
    const kendiAyri = statuId !== null && gelen !== statuId;
    const adaylar = havuzdan !== null ? [havuz ?? null] : [...new Set(p.statuler)];
    const kendiHali = havuzdan === null && kendiAyri ? { gelen, kendi: statuId, karar: parca !== undefined } : null;
    if (duzeltme?.karar !== undefined && gelen !== null) {
      // Hiç düşülmemiş hurda yalnız gerçekten dönen parçadan düşer; eksiye yazılmaz.
      const devredilen = await kararaDevret(db, { malzemeId: p.malzemeId, statuId: gelen, miktar, kisiId: g.kisiId }, duzeltme.karar.birakan, g.uretimEmriId);
      const enCok = devredilen > yerineKonan ? devredilen : yerineKonan;
      if (enCok < miktar) miktar = enCok;
      if (miktar <= 0n) continue;
    }
    await korumali(async () => {
      if (fark > 0n) await hurdaHmDus(db, y, miktar, adaylar, p.tasinan, kendiHali, p.miras === undefined ? undefined : { ...p.miras, miktar: p.miktar, ...(p.bolen === undefined ? {} : { bolen: p.bolen }), ...(p.oran === undefined ? {} : { oran: p.oran }), oncekiIstenen: await hurdadanOnceIstenen(db, g, p, onceki) }, { birim: gelenBirimi(p.miktar, p.bolen, p.oran), sayilan: onceki + fark });
      else {
        const gereken = await hurdadanOnceIstenen(db, g, p, onceki);
        const yer = p.miras !== undefined ? null : (havuzdan === null ? null : zincirinYeri(z, havuz, gereken)) ?? { malzemeId: p.malzemeId, havuz: gelen, hedef: statuId, aile: await birimi(db, g.uretimEmriId), gereken,
          ...(dalli ? { asan: () => havuzdaAsan(db, g.uretimEmriId, emir.malzemeNo!, { uretimEmriId: g.uretimEmriId, opNo: bilgi.opNo, hurda: onceki }, p.malzemeId, gelen) } : {}) };
        await hurdaHmGeriAl(db, y, isEmriId, miktar, yer, yedekMi);
        if (havuzdan === null && parca === undefined && yer !== null) await bosaCikaniGeriAl(db, y, yer, isEmriId, tam - miktar);
        await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
      }
    });
  }
  if (dalYazimi !== null) {
    const y = dalYazimi;
    await korumali(async () => {
      await dalParcalariniGeriAl(db, y, dalIstekleri, (malzemeId) => sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI), 'fire');
      await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
    });
  }
  if (duzeltme === null && fark < 0n && parca === undefined && parcalar.some((p) => p.miras !== undefined)) {
    const yansiyan = (await stogaYansiyanlari(db, [isEmriId])).get(isEmriId);
    const saglam = yansiyan === undefined ? await oncekiSayilan(db, g.uretimEmriId, isEmriId, 'saglam', 0n) : BigInt(yansiyan) * 1000n;
    // Sağlam sayılmamışsa plan yalnız gelen parçayı bilmek içindir.
    const plan = await adimPlaniKur(db, g.uretimEmriId, emir.malzemeNo, statuId, bilgi, saglam > 0n ? saglam : 1000n);
    const donen = new Map<number, bigint>();
    for (const p of parcalar) donen.set(p.malzemeId, (donen.get(p.malzemeId) ?? 0n) + birikimliMiktar(-fark, onceki, p.miktar, p.bolen, p.oran));
    const y: UretimYazimi = { uretimEmriId: g.uretimEmriId, isEmriId, kisiId: g.kisiId, konumId, malzemeId: emir.malzemeNo, aciklama: `${sorgular.URETIM_SAYIMI}${emir.emirNo} · OP ${String(bilgi.opNo)}`, kart: refakat, uyarilar, lotsuzDusen };
    const d: MirasDuzeltmesi = { opNo: bilgi.opNo, isEmriId, saglam, azalan: -fark };
    if (plan !== null) await korumali(async () => {
      if (saglam > 0n) await saglamiTamamla(db, y, plan, d, donen);
      await mirasFazlasiniKapat(db, y, plan, d);
    });
  }
  for (const kart of lotsuzDusen) await ilerleyinceEksiyiKapat(db, g.kisiId, g.uretimEmriId, kart);
  return { uyari: uyarilar.size === 0 ? null : [...uyarilar].join(' ') };
}

// 4231 (2522 a): hurdaya giden parçanın payı da sağlam sayımdaki gibi elle verilenden mahsup edilir; geri almada aynı aralığın mahsubu düşülür.
async function hurdaElleMahsubu(
  db: Db, g: HurdaYansimasi, x: { urunNo: number; opNo: number; dalli: boolean; p: AdimaGelenParca; istenen: bigint; onceki: bigint; fark: bigint },
): Promise<bigint> {
  const { p, istenen } = x;
  if (x.dalli) {
    if (p.miras !== undefined) return 0n;
    const bu = { uretimEmriId: g.uretimEmriId, opNo: x.opNo, hurda: x.fark > 0n ? x.onceki + x.fark : x.onceki };
    return elleMahsubu(db, g.uretimEmriId, x.urunNo, bu, x.fark > 0n ? 'ileri' : 'geri')(p.malzemeId, p.statuler[0] ?? null, istenen);
  }
  if (g.isEmriId === null || (await elleSarfi(db, g.uretimEmriId, p.malzemeId)).elle <= 0n) return 0n;
  const yansiyan = (await stogaYansiyanlari(db, [g.isEmriId])).get(g.isEmriId);
  const saglam = yansiyan !== undefined ? BigInt(yansiyan) * 1000n : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n);
  return tasinanMahsubuOku(db, g.uretimEmriId, p.malzemeId, istenen, birikimliMiktar(saglam + x.onceki, 0n, p.miktar, p.bolen, p.oran));
}
// 5019: adımın bu hurdadan önceki sağlam ve hurda sayımlarının istediği gelen parça.
async function hurdadanOnceIstenen(db: Db, g: HurdaYansimasi, p: { miktar: string; bolen?: number; oran?: GelenOrani }, oncekiHurda: bigint): Promise<bigint> {
  const saglam = g.isEmriId === null ? 0n : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n);
  return birikimliMiktar(saglam + oncekiHurda, 0n, p.miktar, p.bolen, p.oran);
}
async function hurdaHmDus(
  db: Db, y: UretimYazimi, miktar: bigint, statuAdaylari: readonly (number | null)[], tasinan: boolean, kendiHali: { gelen: number | null; kendi: number; karar: boolean } | null,
  miras: PlanMirasi | undefined, hurda: { birim: string; sayilan: bigint },
): Promise<void> {
  let kalan = miktar;
  if (tasinan) await ustPayiniGecir(db, kolunAdimi(y), statuAdaylari.map((statuId) => ({ malzemeId: y.malzemeId, statuId, miktar })));
  const mirasKalemi: YazilanKalem = { miktar, malzemeId: y.malzemeId, statuId: statuAdaylari[0] ?? null, hedefStatuId: kendiHali?.kendi ?? null, ...(miras === undefined ? {} : { miras }) };
  const kendiVar = kendiHali !== null && statuAdaylari.includes(kendiHali.kendi);
  const gelecek = kendiVar && kendiHali.gelen === null ? await sorgular.emrinGelecekHammaddesi(db, { malzemeId: y.malzemeId, konumId: y.konumId, uretimEmriId: y.uretimEmriId }) : null;
  const ham = gelecek === null ? null : gelecekHamPayi(binde(gelecek.yolda), binde(gelecek.eksi));
  const gelenPayi = !kendiVar ? 0n : kendiHali.gelen === null ? ham ?? miktar : await kalanAyrilan(db, y.malzemeId, kendiHali.gelen, y.uretimEmriId);
  const dus = async (statuId: number | null, istenen: bigint): Promise<void> => {
    if (istenen <= 0n) return;
    const ayrilmamis = kendiHali !== null && statuId === kendiHali.kendi && kendiHali.karar;
    const sec = async () => {
      const hak = await kullanilabilirStatu(db, y.malzemeId, statuId, ayrilmamis ? null : y.uretimEmriId, istenen);
      const satirlar = await dusumAdaylari(db, y, y.malzemeId, statuId, tasinan, { tekIs: hak < istenen });
      return satirBasinaTek(girdiSec(ayrilmamis ? satirlar.flatMap(({ kendi: _kendi, ...x }) => (x.kaliteDurumu === 'serbest' ? [x] : [])) : satirlar, istenen, hak, ayrilmamis || statuId === null ? null : await aileSiniri(db, y.malzemeId, statuId, y.uretimEmriId)));
    };
    for (const a of ayrilmamis ? await sec() : await eksikseKilitliSec(db, y, y.malzemeId, statuId, istenen, () => ortuluyleTamamla(db, y, y.malzemeId, statuId, istenen, sec, statuId === (statuAdaylari[0] ?? null) ? mirasKabulu(db, y, mirasKalemi) : kabulYok))) {
      const anahtar = { malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu };
      await kilitliYeter(db, anahtar, gorunenMiktar(a));
      await kilitliPayYeter(db, y, y.malzemeId, statuId, a);
      await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId: y.malzemeId, miktar: bindenMetin(a.miktar), kisiId: y.kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski',
        kaynakKonumId: a.konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: a.kaliteDurumu, onayliEksi: false, cikisNedeni: 'fire', uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
      }));
      await bakiyeDegistir(db, { malzemeId: y.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId, kaliteDurumu: a.kaliteDurumu, fark: -a.miktar });
      await rezerveDegistir(db, { malzemeId: y.malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -a.miktar });
      if (a.partiId === null && statuId !== null) y.lotsuzDusen?.add(y.malzemeId);
      kalan -= a.miktar;
    }
  };
  const yuvarlamasiz = (eksik: bigint): Promise<bigint> =>
    yuvarlamaDisi(db, y, { malzemeId: y.malzemeId, statuId: statuAdaylari[0] ?? null, hedefStatuId: kendiHali?.kendi ?? null, birim: hurda.birim }, eksik, { akis: 'hurda', sayilan: hurda.sayilan });
  let mirasSoruldu = miras === undefined;
  const mirassiz = async (): Promise<void> => {
    if (mirasSoruldu) return;
    mirasSoruldu = true;
    kalan -= await mirastaKabulEdilen(db, y, mirasKalemi, kalan, miktar - kalan);
  };
  for (const [i, statuId] of statuAdaylari.entries()) {
    // Yuvarlamadan doğan eksik sayılmış parçadan alınmaz: sonraki adım o kadar eksik kalırdı.
    if (i > 0 && miras === undefined) kalan = await yuvarlamasiz(kalan);
    // Üst işte elle verilenle yapılmış parçanın payı boştaki hammaddeden çekilmez.
    if (i > 0 && statuId === null) { kalan = await yuvarlamasiz(kalan); await mirassiz(); }
    await dus(statuId, kendiHali !== null && statuId === kendiHali.kendi ? kendiHaldenHurda(miktar, kalan, gelenPayi) : kalan);
  }
  kalan = await yuvarlamasiz(kalan);
  await mirassiz();
  // Kart 3340: istasyonda yetmeyen hurda payı eksiye yazılmaz; hurda sayımı yazılmaz. Elle girişte Uyarıyla geç'te (4275 D2c) ve operatör
  // terminalinde "Malzeme istasyonda yok" Uyarır iken (4390, kurulum) eksiye düşer.
  if (kalan > 0n && !(await elleEksiyeDus(db, y, y.malzemeId, statuAdaylari[0] ?? null, kalan, 'fire', (statuAdaylari[0] ?? null) === null))) {
    // 4866: hammadde eksiye düşemiyorsa hurda kaybolmaz, sayılmış parçadan gider.
    if (kendiVar && gelecek !== null && ham === null) await dus(kendiHali.kendi, kalan);
    if (kalan > 0n) await eksikGirdiReddi(db, y, y.malzemeId, statuAdaylari[0] ?? null, kalan, (statuAdaylari[0] ?? null) === null);
  }
}
async function hurdaHmGeriAl(db: Db, y: UretimYazimi, isEmriId: number, miktar: bigint, yer: GeriYeri | null, onceMi: (h: sorgular.GeriAlinacakCikis) => boolean): Promise<void> {
  const hepsi = await sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, isEmriId, y.malzemeId, sorgular.HURDA_ACIKLAMASI);
  const cikislar = [...hepsi].sort((a, b) => Number(onceMi(b)) - Number(onceMi(a)));
  await eksiOnceCikislariGeriAl(db, y, y.malzemeId, cikislar, miktar, 'fire');
  await otekiSayiminEksisiniGeriAl(db, y, yer, miktar - cikisToplami(cikislar));
}

// Operatöre uyarı (kart #1289): sayım bu adımda stoktan malzeme düşemeyecekse nedeni; düşebilecekse null. Adımlı ürün emrinde girdisi
// hiç tanımlı değilse (taşınan da yok) sayım yalnız son adımda ürün girer; tanımlı girdi hiçbir yerde serbest değilse sarf yazılamaz.
// stokYok: yalnız stok eksikliği sorulur (sayımda; girdisiz uyarısı başlatmada bir kez söylenir).
export async function uretimGirdiUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number; stokYok?: boolean }): Promise<string | null> {
  const uyarilar = [await girdiStokUyarisi(db, g), await kaliteUyarisi(db, g)].filter((x): x is string => x !== null);
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}
// 135: red ve karar bekleyen parça üretimde durmaz, operatör her sayımda görür. Adımın parçası (numunedeki gibi) istasyonda red ya da
// karar bekliyorsa söylenir; o parçadan yapılan ürün de aynı durumu alır (138 a).
async function kaliteUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number }): Promise<string | null> {
  const konumId = await sorgular.kaliteBekleyenIstasyonKonumu(db, g.istasyonId);
  const parca = konumId === null ? null : await adimParcasi(db, g.uretimEmriId, g.isEmriId, 1n);
  if (konumId === null || parca === null) return null;
  const toplam = await sorgular.konumKaliteToplamlari(db, konumId, parca.malzemeId, parca.statuId);
  const red = toplam.find((x) => x.kaliteDurumu === 'red');
  const bekleyen = toplam.find((x) => x.kaliteDurumu === 'karar_bekliyor');
  const parcalar = [
    ...(red ? [`${bindenMetin(binde(red.miktar))} red`] : []),
    ...(bekleyen ? [`${bindenMetin(binde(bekleyen.miktar))} karar bekleyen`] : []),
  ];
  return parcalar.length === 0 || !(await operatorUyarisiAcik(db, 'istasyonda-red')) ? null : `Bu istasyonda ${parcalar.join(' ve ')} parça var; bu parçadan yapılan ürün de aynı durumu alır. Kalite kararını bekleyin.`;
}
// Adımın bir adetlik girdisi istasyondan beklenmiyor: elle verilen karşılıyor.
export const birAdetElleVerildi = (bilgi: AdimBilgisi, malzemeId: number, v: ElleVerilen | undefined): boolean => {
  const birAdet = bilgi.girdiler.filter((x) => x.malzemeNo === malzemeId).reduce((t, x) => t + adetMiktari(1000n, x.miktar), 0n);
  return birAdet > 0n && istasyondanBeklenen(birAdet, v) <= 0n;
};
async function girdiStokUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number; stokYok?: boolean }): Promise<string | null> {
  if (g.isEmriId === null) return null;
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return null;
  const urun = await malzemeOzeti(db, emir.malzemeNo);
  if (!urun || (urun.tur !== 'mamul' && urun.tur !== 'yarimamul')) return null;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return null;
  if (bilgi.tasinan === null && bilgi.girdiler.length === 0) {
    return g.stokYok === true ? null : gorunurUyari(db, 'rotada-girdi-yok', `OP ${String(bilgi.opNo)}: rotada girdi tanımlı değil; sayım stoktan malzeme düşmez. Reçete ve Rota'da ilk adıma girdi ekleyin.`);
  }
  const kartlar = await malzemeOzetleri(db, [...new Set(bilgi.girdiler.map((x) => x.malzemeNo))]);
  const konumId = (await sorgular.istasyonKonumu(db, g.istasyonId)) ?? 0;
  const elle = await elleVerilenleriOku(db, [g.uretimEmriId]);
  const yok: string[] = [];
  const teslimsiz: string[] = [];
  for (const m of new Set(bilgi.girdiler.map((x) => x.malzemeNo))) {
    const kart = kartlar.get(m);
    if (!stoklanirMi(kart?.tur ?? '')) continue;
    if (birAdetElleVerildi(bilgi, m, elle.girdi(g.uretimEmriId, m))) continue;
    const kollar = await emrinBirlesmisKollari(db, g.uretimEmriId);
    const kaynaklar = (await emreDusenKaynaklar(db, [{ malzemeId: m, statuId: null, emirler: [g.uretimEmriId, ...kollar], kaynaklar: await sorgular.uretimGirdiKaynaklari(db, m, null, konumId, g.uretimEmriId, false, false, kollar) }]))[0]!;
    const ad = kart?.kod ?? kart?.ad ?? `#${String(m)}`;
    if (kaynaklar.every((k) => binde(k.serbest) <= 0n)) yok.push(ad);
    else if (!kaynaklar.some((k) => k.konumId === konumId && binde(k.serbest) > 0n)) teslimsiz.push(ad);
  }
  // 562 2 b: istasyona teslim edilmemiş girdi depodan düşülmez; kart 3340: sayım yazılmaz (4390: terminal satırı Uyarır iken istasyonda
  // eksiye düşer). Operatör bunu başlatmada ve sayımda görür.
  const eksiye = yok.length + teslimsiz.length > 0 && await terminalMalzemeYokGecer(db);
  const uyarilar = [
    ...(await tasinanTeslimUyarisi(db, emir.malzemeNo, bilgi, g.uretimEmriId, g.isEmriId, konumId)),
    ...(yok.length === 0 || !(await operatorUyarisiAcik(db, 'girdi-stokta-yok')) ? [] : [`OP ${String(bilgi.opNo)}: girdi stokta yok (${yok.join(', ')}); ${eksiye ? 'malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer' : 'malzeme istasyona gelmeden sayım yazılmaz'}. Malzemeyi istasyona teslim ettirin.`]),
    ...(teslimsiz.length === 0 || !(await operatorUyarisiAcik(db, 'girdi-teslim')) ? [] : [`OP ${String(bilgi.opNo)}: girdi istasyona teslim edilmedi (${teslimsiz.join(', ')}); sayım depodan düşmez; ${eksiye ? 'teslim alınmadan sayılırsa istasyonda eksiye düşer' : 'teslim alınmadan sayım yazılmaz'}. Malzemeyi teslim alın.`]),
  ];
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}
// İş 558: önceki adımın parçası K2 ve 562 gereği yalnız bu istasyondan alınır. Teslim edilmemişse sayım
// yazılmaz (kart 3340); operatör başlatmada ve sayımda görür.
async function tasinanTeslimUyarisi(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number, isEmriId: number | null, konumId: number,
): Promise<string[]> {
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  let gelenler: GelenParca[] = dalli?.gelenler ?? [];
  if (dalli === null) {
    const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
    if (oncekiOpNo === null || tasinan === null) return [];
    const statuId = tasinanStatusu === null || (await cikti(oncekiOpNo)) !== null ? null : await tasinanStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
    if (statuId === 'acilmamis') return [];
    gelenler = [{ opNo: oncekiOpNo, malzemeId: tasinan.malzemeNo, statuId, miktar: tasinan.miktar }];
  }
  const uyarilar: string[] = [];
  if (!(await operatorUyarisiAcik(db, 'parca-teslim'))) return uyarilar;
  const elle = await elleVerilenleriOku(db, [uretimEmriId]);
  for (const p of gelenler) {
    const kart = await malzemeOzeti(db, p.malzemeId);
    if (!stoklanirMi(kart?.tur ?? '')) continue;
    if (istasyondanBeklenen(adetMiktari(1000n, p.miktar), elle.tasinan(uretimEmriId, p.malzemeId, p.statuId)) <= 0n) continue;
    const kollar = await adimParcasininEmirleri(db, uretimEmriId, isEmriId);
    const kaynaklar = await sorgular.uretimGirdiKaynaklari(db, p.malzemeId, p.statuId, konumId, uretimEmriId, false, true, kollar);
    if (await emreDusenToplam(db, p.malzemeId, p.statuId, uretimEmriId, kollar, kaynaklar.filter((k) => k.konumId === konumId)) > 0n) continue;
    if (await akisAraAlanindaki(db, p.malzemeId, p.statuId, uretimEmriId, isEmriId, konumId) > 0n) continue;
    if ((await ortuluParcalar(db, [p.malzemeId]))({ malzemeId: p.malzemeId, konumId, statuId: p.statuId }, [uretimEmriId, ...kollar], 0n) > 0n) continue;
    // Önceki adım henüz parça çıkarmadıysa söylenecek bir şey yoktur: parça başka yerde durmalı, statülüde emre ayrılmış olmalı.
    const baskaYerde = (await sorgular.uretimGirdiKaynaklari(db, p.malzemeId, p.statuId, konumId, uretimEmriId, true, false, kollar)).some((k) => binde(k.serbest) > 0n);
    if (!baskaYerde || (p.statuId !== null && ((await acikRezerveler(db, p.malzemeId, p.statuId)).get(uretimEmriId) ?? 0n) <= 0n)) continue;
    uyarilar.push(`OP ${String(bilgi.opNo)}: OP ${String(p.opNo)} parçası (${kart?.kod ?? kart?.ad ?? `#${String(p.malzemeId)}`}) bu istasyona teslim edilmedi; teslim alınmadan ${p.miras === undefined ? 'sayım yazılmaz' : 'sayılırsa stokta kalabilir'}. Parçayı teslim alın.`);
  }
  return uyarilar;
}
// kalite: sayımın kalite durumu; ürün bununla tüketilen girdinin en kötüsünü alır (138 a).
export interface UretimYazimi {
  uretimEmriId: number; kisiId: number; konumId: number; malzemeId: number; aciklama: string; kalite?: KaliteDurumu; isEmriId?: number | null; kart?: SayimKarti;
  // Kalite kararında hurdanın parçasını işleyen adım (4694): kolda parçayı üst emir bırakmıştır, yeri ve partisi oradan aranır.
  parcaninAdimi?: ParcaninAdimi;
  // Sayım cevabına giden uyarılar (126 b): uyarı sayımı durdurmaz, operatör ne olduğunu ekranda görür (Dal 11 sayım cevabında gösterir).
  uyarilar?: Set<string>;
  // Adımın düştüğü lotsuz ara parçaların kartları (4748): emrin açık eksisi bunlarla kapanabilir.
  lotsuzDusen?: Set<number>;
  // Fason dönüşü: dönen parça firmada gerçek stoktur (5020), elle verilenden mahsup edilmez.
  tasinanStokta?: true;
}
// İş 558, 562: girdi yalnız bu istasyondan düşülür (kartın partileri önce); depo, kabul (fason dönüşü dahil) ve başka istasyon
// aranmaz. Yetmeyen varsa sayım yazılmaz (kart 3340).
// 4248 STK-UA6 (4218 ek 2 a): önceki adımın parçası (tasinan) istasyondan sonra aynı emrin akıştan bırakıldığı ara alanlardan da düşülür;
// ham madde ve ilk adım kuralı değişmez, iz yoksa yalnız istasyon (bugünkü davranış).
// Kalite kararında parça, ayrıldığı işin hatalı adımından geçer; payı da oradan aranır (5198).
const kolunAdimi = (y: UretimYazimi) => ({ uretimEmriId: y.uretimEmriId, isEmriId: y.parcaninAdimi?.isEmriId ?? y.isEmriId ?? null, kisiId: y.kisiId, ayrildigiEmirId: y.parcaninAdimi?.uretimEmriId ?? y.uretimEmriId });
async function uretimKaynaklariSec(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, tasinan = false, mirastan: MirasKabulu = kabulYok): Promise<SecilenGirdi[]> {
  return eksikseKilitliSec(db, y, malzemeId, statuId, istenen, async () => {
    const hak = await kullanilabilirStatu(db, malzemeId, statuId, y.uretimEmriId, istenen);
    return ortuluyleTamamla(db, y, malzemeId, statuId, istenen, async () => satirBasinaTek(girdiSec(await dusumAdaylari(db, y, malzemeId, statuId, tasinan, { tekIs: hak < istenen }), istenen, hak, statuId === null ? null : await aileSiniri(db, malzemeId, statuId, y.uretimEmriId))), mirastan);
  });
}
// 5059: paylar birkaç okumadan bulunur; aynı satırdan sayan başka iş araya girerse eksik görünen pay gerçekte durur ve haksız eksi yazılırdı.
// Eksik kalan seçim, istasyonun satırları kilitlenip yeniden yapılır. Yer kilidi bakiyeden önce alınır (eksinin kapanışıyla aynı sıra).
async function eksikseKilitliSec(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, sec: () => Promise<SecilenGirdi[]>): Promise<SecilenGirdi[]> {
  const secilen = await sec();
  if (secilen.reduce((t, a) => t + a.miktar, 0n) >= istenen) return secilen;
  const satirlar = (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, y.konumId, y.uretimEmriId, false, false, [])).filter((x) => x.konumId === y.konumId);
  if (satirlar.length === 0) return secilen;
  await eksiYerleriniKilitle(db, malzemeId, [{ konumId: y.konumId, statuId }]);
  await siraliKilitle(db, ...satirlar.map((x) => ({ malzemeId, konumId: x.konumId, partiId: x.partiId, statuId, kaliteDurumu: x.kaliteDurumu })));
  return sec();
}
// 4919: bakiyeden seçilen yetmiyorsa işin istasyondaki lotsuz satırda duran, başka işin eksisi yüzünden bakiyede görünmeyen kendi parçası da
// alınır. Satır hiç olmayabilir: o zaman kilitlenecek bakiye yoktur, eksinin kapanışıyla ortak yer kilidi alınır ve yeniden seçilir (eksi o arada
// kapandıysa parça artık bakiyededir). 5109: görünmeyen parça sağlamdır, işin red ya da karar bekleyen parçasından önce alınır.
// 5106: bölünmüş işin lotsuz parçası bir üyenin adıyla durur; öteki üye payından fazla sayıp onaylı eksi yazsa da satır artıda kalır, açık sıradaki
// haklı işte çıkardı. fazlaninOrttugu: işin payı içinde kalan eksiğinden, ötekilerin fazlasının açtığı kısım. Kapanış ve ayrılanlar bunu okumaz.
// 5174: üst işte elle verilenle yapılmış parça stokta hiç olmamıştır (mirastaKabulEdilen); eksiğin o kadarı öteki üyenin parçasından alınmaz.
type MirasKabulu = () => Promise<bigint>;
const kabulYok: MirasKabulu = () => Promise.resolve(0n);
const mirasKabulu = (db: Db, y: UretimYazimi, k: YazilanKalem): MirasKabulu => async () => (k.miras?.tur !== 'zincir' || k.statuId === null ? 0n
  : mirasEksigi({ ...await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, k.miras), oncekiIstenen: await mirastanOncekiIstenen(db, y, k.miras, k.miktar) }));
async function gorunmeyenPay(db: Db, y: UretimYazimi, yer: { malzemeId: number; konumId: number; statuId: number | null }, emirler: readonly number[], gorunen: bigint, eksik: bigint, mirastan: MirasKabulu = kabulYok): Promise<bigint> {
  const ortulu = (await ortuluParcalar(db, [yer.malzemeId]))(yer, emirler, gorunen);
  if (ortulu >= eksik) return eksik;
  const kalan = eksik - ortulu - await mirastan();
  return kalan <= 0n ? ortulu : ortulu + await fazlaninOrttugu(db, y, yer, kalan, gorunen + ortulu);
}
async function fazlaninOrttugu(db: Db, y: UretimYazimi, yer: { malzemeId: number; konumId: number; statuId: number | null }, eksik: bigint, alinan: bigint): Promise<bigint> {
  const { malzemeId, konumId, statuId } = yer;
  if (statuId === null) return 0n;
  const { uyeler } = await emirAilesi(db, [y.uretimEmriId]);
  if (uyeler.length < 2 || await paydanFazlasi(db, y.uretimEmriId, malzemeId, statuId, true) > 0n) return 0n;
  // Katılmış kolun sayısı ve adedi katıldığı işindir.
  const katilanlar = new Set([...(await emirlerinBirlesmisKollari(db, uyeler)).values()].flat());
  let fazla = 0n;
  for (const e of uyeler) if (e !== y.uretimEmriId && !katilanlar.has(e)) fazla += await paydanFazlasi(db, e, malzemeId, statuId);
  if (fazla === 0n) return 0n;
  const duran = (await sorgular.satirdakiOtekiNetler(db, { malzemeId, konumId, partiId: null, statuId, emirler: [] })).reduce((t, n) => (uyeler.includes(n.uretimEmriId) ? t + binde(n.net) : t), 0n);
  const acilan = duran + fazla - alinan;
  return acilan <= 0n ? 0n : [acilan, fazla, eksik].reduce((a, b) => (b < a ? b : a));
}
// Emrin o hâlden çeken adımında adedinden (dalda parça adedi) fazla saydığının girdisi; onaylı eksi yazdığını aşmaz: elle verilenden karşılanan ya
// da düşülmeyen fazla stokta bir şey örtmez. sayimda: süren sayımın kendisi, düşümü henüz yazılmamıştır.
async function paydanFazlasi(db: Db, uretimEmriId: number, malzemeId: number, statuId: number, sayimda = false): Promise<bigint> {
  const emir = await adimliEmirAyrintisi(db, uretimEmriId);
  const birim = [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)];
  for (const adim of emir.isEmirleri) {
    const payi = async (adet: number): Promise<bigint> => (await adimGirdiPayi(db, uretimEmriId, adim.id, adet) ?? []).filter((x) => x.malzemeId === malzemeId && x.statuId === statuId).reduce((t, x) => (x.miktar > t ? x.miktar : t), 0n);
    const pay = await payi(await adimdakiAdet(db, adim.id, emir.adet));
    if (pay === 0n) continue;
    const sayilan = [...(await adimSayilanlari(db, birim, adim.opNo)).values()].reduce((t, s) => t + s.saglam + s.hurda, 0n);
    const fazla = await payi(Number(sayilan / 1000n)) - pay;
    if (sayimda) return fazla > 0n ? fazla : 0n;
    if (fazla <= 0n) return 0n;
    const malzemeNo = (await uretimEmriOzeti(db, uretimEmriId))?.malzemeNo ?? null;
    const hedefStatuId = malzemeNo === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo, opNo: adim.opNo, uretimEmriId });
    let eksi = (await sorgular.emirlerinAcikEksileri(db, { emirler: birim, malzemeId, statuId, teslimId: null })).reduce((t, x) => (x.cikis === null ? t : t + binde(x.miktar)), 0n);
    if (hedefStatuId !== null && hedefStatuId !== statuId) for (const e of birim) eksi += binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: e, malzemeId, konumId: null, kaynakStatuId: statuId, hedefStatuId }));
    return fazla < eksi ? fazla : eksi;
  }
  return 0n;
}
async function ortuluyleTamamla(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, istenen: bigint, sec: () => Promise<SecilenGirdi[]>, mirastan: MirasKabulu): Promise<SecilenGirdi[]> {
  const yer = { malzemeId, konumId: y.konumId, statuId };
  const satiri = (a: SecilenGirdi): boolean => a.konumId === y.konumId && a.partiId === null && a.kaliteDurumu === 'serbest';
  const kusurlu = (a: SecilenGirdi): boolean => a.kaliteDurumu === 'red' || a.kaliteDurumu === 'karar_bekliyor';
  const oku = async () => {
    const secilen = await sec();
    const [eksik, once] = [secilen.reduce((t, a) => (kusurlu(a) ? t : t - a.miktar), istenen), secilen.find(satiri)];
    if (eksik <= 0n) return { secilen, once, kollar: [], ortulu: 0n };
    const kollar = once?.payli ?? await parcaninEmirleri(db, y.uretimEmriId, [(y.parcaninAdimi ?? y).uretimEmriId]);
    return { secilen, once, kollar, ortulu: await gorunmeyenPay(db, y, yer, [y.uretimEmriId, ...kollar], once?.miktar ?? 0n, eksik, mirastan) };
  };
  const kilitsiz = await oku();
  if (kilitsiz.ortulu <= 0n) return kilitsiz.secilen;
  await eksiYerleriniKilitle(db, malzemeId, [yer]);
  const { secilen, once, kollar, ortulu } = await oku();
  if (ortulu <= 0n) return secilen;
  const satir = once ?? { konumId: y.konumId, partiId: null, partiEmriId: null, donen: false, kaliteDurumu: 'serbest' as const, serbest: '0', miktar: 0n };
  let kusurluKalan = istenen - ortulu - secilen.reduce((t, a) => (kusurlu(a) ? t : t + a.miktar), 0n);
  const oteki = secilen.filter((a) => !satiri(a)).flatMap((a) => {
    if (!kusurlu(a)) return [a];
    const miktar = a.miktar < kusurluKalan ? a.miktar : kusurluKalan;
    kusurluKalan -= miktar;
    return miktar > 0n ? [{ ...a, miktar }] : [];
  });
  return [...oteki, { ...satir, miktar: satir.miktar + ortulu, payli: kollar, ortulu }];
}
// Sağlam sarf ve hurda payı (4369) aynı yerlerden, aynı sırayla ve aynı kilitle seçer: istasyon, sonra taşınanın ek yerleri; kartın
// partileri önce.
async function dusumAdaylari(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, tasinan: boolean, g: { baskaEmrinkiDahil?: boolean; tekIs?: boolean } = {}): Promise<DusumAdayi[]> {
  const adaylar: DusumAdayi[] = [];
  const adim = y.parcaninAdimi ?? { uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null };
  const ek = tasinan ? await tasinanEkKonumlari(db, adim.uretimEmriId, adim.isEmriId, y.konumId) : EK_KONUM_YOK;
  // 4335: üste birleşmiş kolun ürettiği parça (kolun partisinde) üstün sarfında emrinki sayılır; açık kolunki sayılmaz.
  const kollar = await parcaninEmirleri(db, y.uretimEmriId, [adim.uretimEmriId, ...ek.ustEmirler]);
  // Emrin statüdeki payı iki kez kullanılmaz: eksiye düşerek saydığı kadarı ile buradan alınamayan yerlerdeki parçasından büyüğü geride kalır.
  const kalanKendiPayi = async (statu: number): Promise<bigint> => {
    const { pay, duranEksi } = await emrinDuranEksisi(db, malzemeId, statu, y.uretimEmriId) ?? { pay: 0n, duranEksi: 0n };
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const baskaYerde = (await sorgular.emirlerinSatirNetleri(db, [malzemeId], emirler)).reduce((t, n) => (n.statuId === statu && n.konumId !== y.konumId && !ek.konumlar.includes(n.konumId) && binde(n.net) > 0n ? t + binde(n.net) : t), 0n);
    return adaylar.reduce((t, a) => (a.kendi === true && a.kaliteDurumu === 'serbest' ? t - binde(a.serbest) : t), pay - (duranEksi > baskaYerde ? duranEksi : baskaYerde));
  };
  let kilitli = false;
  for (const konumId of [y.konumId, ...ek.konumlar]) {
    // Öncülün istasyonunda konum başına kilit: aynı anda iki sayım aynı neti okuyup ikisi de düşmesin (net okuma ve düşüm aynı işlemde,
    // sırayla). Kilitler birlikte ve kimlik sırasıyla alınır; istasyonları ters yönde gezen iki emir birbirini beklemez.
    if (!kilitli && ek.yalnizEmrinBiraktigi.has(konumId)) {
      for (const k of [...ek.yalnizEmrinBiraktigi].sort((a, b) => a - b)) await islemKilidiAl(db, 'stok.oncul-istasyon-neti', k);
      kilitli = true;
    }
    const satirlar = await konumAdaylari(db, ek, konumId, malzemeId, statuId, y.uretimEmriId, true, kollar);
    // Öncülün istasyonu zaten emrin netiyle sınırlıdır.
    if (ek.yalnizEmrinBiraktigi.has(konumId)) adaylar.push(...(g.tekIs !== true || statuId === null || satirlar.length === 0 ? satirlar : await onculdekiKendiPayi(db, y, malzemeId, statuId, satirlar, await kalanKendiPayi(statuId))));
    else adaylar.push(...(g.baskaEmrinkiDahil === true ? satirlar : await emrinAdaylari(db, y, malzemeId, statuId, satirlar, kollar, g)));
  }
  const sirali = statuId === null || !adaylar.some((a) => a.konumId !== y.konumId) ? adaylar : await kendiParcasiOnce(db, adaylar, malzemeId, statuId, [y.uretimEmriId, ...kollar]);
  if (y.kart?.ustLotu === true) sirali.push(...await sorgular.kartPartiKaynaklari(db, malzemeId, statuId, y.konumId, y.kart.partiler));
  // Okutulan lotun emre ayrılmamış kalanı öne alınmaz: kart emrin payını söyler, bitmiş işin artığı öteki lottaki kendi parçanın yerine geçmez (4980).
  const kendisi = sirali.some((a) => a.ortak !== true);
  return kartOnce(sirali, y.kart, undefined, (a) => kendisi && a.ortak === true);
}
// 5076: öncülün istasyonunda duran parçanın emre ayrılmış kısmı kendi payıdır; başka işin eksisi yalnız kalanın hakkını azaltır (girdiSec). hak:
// emrin statüdeki payından başka yerlerde kendi payı sayılmamış olanı; emrin eksiye düşerek saydığı parça hâlâ burada durur ama bir daha sayılmaz.
async function onculdekiKendiPayi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, satirlar: readonly GirdiKaynagi[], hak: bigint): Promise<DusumAdayi[]> {
  const adaylar: DusumAdayi[] = [];
  let kalan = hak;
  for (const k of satirlar) {
    const miktar = binde(k.serbest);
    const pay = kalan <= 0n || k.kaliteDurumu !== 'serbest' ? 0n : await emrinSatirPayi(db, malzemeId, statuId, y.uretimEmriId, { konumId: k.konumId, partiId: k.partiId, kalite: k.kaliteDurumu });
    const kendi = [pay, kalan, miktar].reduce((a, b) => (b < a ? b : a));
    if (kendi > 0n) adaylar.push({ ...k, serbest: bindenMetin(kendi), kendi: true });
    if (miktar > kendi) adaylar.push({ ...k, serbest: bindenMetin(miktar - kendi) });
    kalan -= kendi;
  }
  return adaylar;
}
// 4753: emrin önceki istasyonda ya da ara alanda duran kendi parçası, istasyondaki hiçbir emre ait olmayan parçadan önce düşer; yoksa sahipsiz
// parça emrin yerine harcanır, emrinki geride kalır. Kendi parçası: partisi emrin ya da emir onu oraya bırakmış. Rezerv payına bakılmaz:
// ayrılanın sahipsiz satıra düşen payı emrin oraya bıraktığı parça olmayabilir. Aynı gruptakilerin sırası (önce istasyon) değişmez.
async function kendiParcasiOnce(db: Db, adaylar: readonly DusumAdayi[], malzemeId: number, statuId: number, emirler: readonly number[]): Promise<DusumAdayi[]> {
  const kendi = new Set<string>();
  for (const konumId of new Set(adaylar.map((a) => a.konumId))) {
    for (const n of await sorgular.emrinKonumdakiNeti(db, emirler, [], konumId, malzemeId, statuId)) kendi.add(`${konumId}:${String(n.partiId)}`);
  }
  const sira = (a: DusumAdayi): number => (emrinMi(a, emirler) || kendi.has(`${a.konumId}:${String(a.partiId)}`) ? 0 : 1);
  return [...adaylar].sort((a, b) => sira(a) - sira(b));
}
// 4719: ortak istasyonda duran başka emrin payı bu emrin sayımında düşülmez. Emrin bütün satırlardaki kendi payı önce, ayrılmamış kalan sonra
// alınır (4980: ilk satırdaki sahipsiz parça, sonraki lottaki kendi parçanın yerine geçmez). payli: miktarı emir paylarından bulunan satırda, payı bu emrin sayılan öteki emirler (parcaninEmirleri).
// ortulu (4919): seçilenin, bakiyede görünmeyen kısmı. kendi (5059): işin yalnız kendi payı; üstünün ve kollarının payı bugünkü sınırla kalır.
type DusumAdayi = GirdiKaynagi & { payli?: readonly number[]; ortak?: true; kendi?: true };
type SecilenGirdi = DusumAdayi & { miktar: bigint; ortulu?: bigint };
const gorunenMiktar = (a: SecilenGirdi): bigint => a.miktar - (a.ortulu ?? 0n);
async function emrinAdaylari(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, satirlar: readonly GirdiKaynagi[], kollar: readonly number[], g: { tekIs?: boolean } = {}): Promise<DusumAdayi[]> {
  const dusen = (await emreDusenKaynaklar(db, [{ malzemeId, statuId, emirler: [y.uretimEmriId, ...kollar], kaynaklar: kartOnce(satirlar, y.kart) }], g))[0]!;
  return (await alisSirasiyla(db, malzemeId, statuId, y.uretimEmriId, dusen))
    .map(({ buEmrin: _buEmrin, sira, ...x }) => ({ ...x, ...(sira === 2 ? { ortak: true as const } : {}), ...(payaBolunur(statuId, x) || hamBolunur(statuId, x) || redBolunur(statuId, x) ? { payli: kollar } : {}) }));
}
// Aynı anda sayan başka emir ayrılmamış kalanı bitirmiş olabilir: satır kilitlendikten sonra pay yeniden okunur, yoksa kalan eksik öteki
// emrin parçasından düşerdi.
async function kilitliPayYeter(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, a: SecilenGirdi): Promise<void> {
  const kollar = a.payli;
  if (kollar === undefined) return;
  const gorunen = gorunenMiktar(a);
  if (a.ortulu !== undefined && await gorunmeyenPay(db, y, { malzemeId, konumId: a.konumId, statuId }, [y.uretimEmriId, ...kollar], gorunen, a.ortulu) < a.ortulu) throw cakisma(STOK_AZALDI);
  const satirlar = (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, a.konumId, y.uretimEmriId, false, a.kaliteDurumu !== 'serbest', kollar))
    .filter((k) => k.konumId === a.konumId && k.kaliteDurumu === a.kaliteDurumu);
  const kalan = (await emrinAdaylari(db, y, malzemeId, statuId, satirlar, kollar)).reduce((t, k) => (k.partiId === a.partiId ? t + binde(k.serbest) : t), 0n);
  if (kalan < gorunen) throw cakisma(STOK_AZALDI);
}
// Önceki adımın parçası için istasyondan sonra bakılan yerler: önce rota yerleri (4248 R: adımın giriş yeri, öncüllerin çıkış yeri;
// yalnız istasyon ve ara alan), sonra emrin akıştan bırakıldığı ara alanlar (STK-UA6), en son çıkış yeri seçilmemiş öncülün istasyonu
// (4338). İstasyonun kendisi tekrar sayılmaz. Öncülün istasyonunda yalnız emrin oraya bıraktığı kadarı alınır (Risk r1).
interface TasinanEkKonumlari { konumlar: readonly number[]; yalnizEmrinBiraktigi: ReadonlySet<number>; ustEmirler: readonly number[] }
const EK_KONUM_YOK: TasinanEkKonumlari = { konumlar: [], yalnizEmrinBiraktigi: new Set(), ustEmirler: [] };
async function tasinanEkKonumlari(db: Db, uretimEmriId: number, isEmriId: number | null, istasyonKonumId: number | null): Promise<TasinanEkKonumlari> {
  const rotalar = isEmriId === null ? [] : await parcaninRotasi(db, { isEmriId, uretimEmriId });
  const ustEmirler = [...new Set(rotalar.flatMap((r) => r.ustEmirler))];
  const araAlanlar: number[] = [];
  for (const id of [uretimEmriId, ...ustEmirler]) araAlanlar.push(...await akisAraAlanlari(db, id));
  const secili = [...new Set([...rotalar.flatMap((r) => r.tuketimKonumlari), ...araAlanlar])].filter((k) => k !== istasyonKonumId);
  const oncekiIstasyon = [...new Set(rotalar.flatMap((r) => r.oncekiIstasyonKonumlari))].filter((k) => k !== istasyonKonumId && !secili.includes(k));
  return { konumlar: [...secili, ...oncekiIstasyon], yalnizEmrinBiraktigi: new Set(oncekiIstasyon), ustEmirler };
}
// 4743: hâl değiştirmeyen önceki adım (emre sonradan eklenen kontrol ya da ek işlem, hâl açmayan rota adımı) stokta hareket yazmaz; parça
// ondan önceki adımın bıraktığı yerdedir. Adımın rota yerine, en yakından başlayarak o adımlarınki eklenir. Zincirin başı alınmaz: onun
// yerlerinde duran, önceki adımın parçası değil hammaddedir.
async function parcaninRotasi(db: Db, adim: { isEmriId: number; uretimEmriId: number }): Promise<AdimRotaYeri[]> {
  const rotalar: AdimRotaYeri[] = [];
  const kuyruk = [adim];
  const gorulen = new Set([adim.isEmriId]);
  for (const a of kuyruk) {
    const rota = (await adimRotaYerleri(db, [a])).get(a.isEmriId);
    if (rota === undefined) continue;
    rotalar.push(rota);
    for (const p of rota.oncekiAdimlar) {
      if (!p.istasyonunda || gorulen.has(p.isEmriId)) continue;
      gorulen.add(p.isEmriId);
      if (await degismeyenParca(db, p, 1000n) !== null) kuyruk.push(p);
    }
  }
  return rotalar;
}
// Adımın hâlini değiştirmeden geçirdiği parça (önceki adımın bıraktığı); hâl değiştiren ya da parça giren adımda null. Zincir başında parça
// hammaddenin kendisidir: yalnız zincirBasi istenirse döner (4852).
export async function degismeyenParca(
  db: Db, a: { isEmriId: number; uretimEmriId: number }, adet: bigint, zincirBasi = false, okunan?: AdimBilgisi,
): Promise<{ malzemeId: number; statuId: number | null; miktar: bigint } | null> {
  const malzemeNo = (await adimOkumasi.emirOzeti(db, a.uretimEmriId))?.malzemeNo ?? null;
  const bilgi = okunan ?? await adimBilgisi(db, a.isEmriId);
  if (malzemeNo === null || bilgi === null) return null;
  const statuId = tasinanStatusu === null ? null : await tasinanStatusu(db, { malzemeNo, opNo: bilgi.opNo, uretimEmriId: a.uretimEmriId });
  if (statuId === 'acilmamis') return null;
  const plan = await adimPlaniKur(db, a.uretimEmriId, malzemeNo, statuId, bilgi, adet);
  if (plan === null || plan.cevirme !== null || plan.giris !== null) return null;
  const girdi = (g: ReceteGirdisi | null) => (zincirBasi && g !== null ? { malzemeId: g.malzemeNo, statuId: null, miktar: adetMiktari(adet, g.miktar, g.bolen) } : null);
  const dalli = await dalliTasima(db, malzemeNo, bilgi, a.uretimEmriId);
  if (dalli !== null) {
    if (dalli.kaynak.tur === 'ilk') return girdi(dalli.tasinan);
    const p = dalli.kaynak.tur === 'oncul' ? dalli.gelenler[0] : undefined;
    return p === undefined ? null : { malzemeId: p.malzemeId, statuId, miktar: birikimliMiktar(adet, 0n, p.miktar, p.bolen, p.oran) };
  }
  const { oncekiOpNo, tasinan } = await adimTasinani(db, malzemeNo, bilgi, a.uretimEmriId);
  if (oncekiOpNo === null) return girdi(tasinan);
  return tasinan === null ? null : { malzemeId: tasinan.malzemeNo, statuId, miktar: adetMiktari(adet, tasinan.miktar, tasinan.bolen) };
}
// Emrin kendisi dışında parçası emrinki sayılan emirler: üste birleşmiş kolları ve (kolda) parçayı bırakan üst emirler, onların kollarıyla.
async function parcaninEmirleri(db: Db, uretimEmriId: number, ustEmirler: readonly number[]): Promise<number[]> {
  const l = [...await emrinBirlesmisKollari(db, uretimEmriId)];
  for (const id of new Set(ustEmirler)) if (id !== uretimEmriId) l.push(id, ...await emrinBirlesmisKollari(db, id));
  return [...new Set(l)];
}
export async function adimParcasininEmirleri(db: Db, uretimEmriId: number, isEmriId: number | null): Promise<number[]> {
  if (isEmriId === null) return parcaninEmirleri(db, uretimEmriId, []);
  const kokler = await adimKokleri(db, [isEmriId]);
  return parcaninEmirleri(db, uretimEmriId, [...kokler.map((k) => k.kokEmirId), ...(await usttenGelenOnculler(db, [{ isEmriId, uretimEmriId }])).map((u) => u.oncul.uretimEmriId)]);
}
// Konumdaki adaylar; öncülün istasyonunda serbest miktar emrin oraya net girişiyle sınırlanır (Risk r1).
async function konumAdaylari(
  db: Db, ek: TasinanEkKonumlari, konumId: number, malzemeId: number, statuId: number | null, uretimEmriId: number, tumKalite: boolean,
  kollar: readonly number[],
): Promise<Awaited<ReturnType<typeof sorgular.uretimGirdiKaynaklari>>> {
  if (!ek.yalnizEmrinBiraktigi.has(konumId)) {
    return (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, tumKalite, kollar)).filter((k) => k.konumId === konumId);
  }
  const satirlar = (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, konumId, uretimEmriId, false, tumKalite, kollar)).filter((k) => k.konumId === konumId);
  // Risk n1 (4335): üste birleşmiş kolun öncül istasyona bıraktığı parça da emrinkidir. 4728: kardeş kolun aldığı ikinci kez alınamaz.
  const emrinki = new Map((await sorgular.emrinKonumdakiNeti(db, [uretimEmriId, ...kollar], await bolunmeAilesi(db, uretimEmriId), konumId, malzemeId, statuId)).map((n) => [`${String(n.partiId)}:${n.kaliteDurumu}`, binde(n.miktar)]));
  return satirlar.flatMap((k) => {
    const anahtar = `${String(k.partiId)}:${k.kaliteDurumu}`;
    const kalan = emrinki.get(anahtar) ?? 0n;
    const al = binde(k.serbest) < kalan ? binde(k.serbest) : kalan;
    if (al <= 0n) return [];
    emrinki.set(anahtar, kalan - al);
    return [{ ...k, serbest: bindenMetin(al) }];
  });
}
// STK-UA6: parçanın rota yerlerindeki ve akıştan bırakıldığı ara alanlardaki serbest miktarı (başlatma hazırlığı ve teslim uyarısı
// istasyona ek sayar).
async function akisAraAlanindaki(
  db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number, isEmriId: number | null, istasyonKonumId: number | null,
): Promise<bigint> {
  let t = 0n;
  const ek = await tasinanEkKonumlari(db, uretimEmriId, isEmriId, istasyonKonumId);
  const kollar = await parcaninEmirleri(db, uretimEmriId, ek.ustEmirler);
  for (const konumId of ek.konumlar) {
    const satirlar = await konumAdaylari(db, ek, konumId, malzemeId, statuId, uretimEmriId, false, kollar);
    t += ek.yalnizEmrinBiraktigi.has(konumId) ? satirlar.reduce((n, x) => n + (binde(x.serbest) > 0n ? binde(x.serbest) : 0n), 0n)
      : await emreDusenToplam(db, malzemeId, statuId, uretimEmriId, kollar, satirlar);
  }
  return t;
}
// Düşümden sonra istasyonda bu girdiden kalan: düşüm yetmediyse kalan başka emre ayrılı olduğu için alınamamıştır (1214 D-7).
async function istasyondaKalanGirdi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null): Promise<bigint> {
  return (await sorgular.uretimGirdiKaynaklari(db, malzemeId, statuId, y.konumId, y.uretimEmriId, false, true, await emrinBirlesmisKollari(db, y.uretimEmriId)))
    .filter((k) => k.konumId === y.konumId).reduce((t, k) => t + (binde(k.serbest) > 0n ? binde(k.serbest) : 0n), 0n);
}
const STOK_AZALDI = 'Stok bu sırada başka kayıtla düştü; yeniden sayın.';
// Kart 3340: üretim eksiye yazmaz. Kilitten sonra satır istenenden az kaldıysa (başka kayıt aynı anda düştü) sayım yazılmaz.
export async function kilitliYeter(db: Db, anahtar: Parameters<typeof kilitliEksik>[1], miktar: bigint): Promise<void> {
  if (await kilitliEksik(db, anahtar, miktar) > 0n) throw cakisma(STOK_AZALDI);
}
// Kart 3340: istasyonda yetmeyen girdi eksiye düşülmez, istisna kartı açılmaz; sayım bütün işlemiyle geri alınır (dinleyici reddi).
async function eksikGirdiReddi(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, ilkAdim: boolean): Promise<never> {
  const baskaEmreAyrili = await istasyondaKalanGirdi(db, y, malzemeId, statuId);
  const kart = await malzemeOzeti(db, malzemeId);
  throw dogrulama(eksikGirdiEngeli({ ilkAdim, kod: kart?.kod ?? kart?.ad ?? `#${String(malzemeId)}`, eksik, baskaEmreAyrili }) + await buradakiArtanNotu(db, { malzemeId, statuId, konumId: y.konumId }, y.uretimEmriId));
}
// Kart "a" (4275 D2c, Risk D2c R1; kullanıcı 08.12 07:35: önceki adımın parçası da aynı kural): elle girişte Uyarıyla geçilen eksik girdi
// (hammadde ya da önceki adımın statülü parçası) istasyonda kendi statüsünde partisiz eksiye düşer (onaylı eksi, kişi sayan). Eksi bakiye
// stok iş kutusunda kalır; emrin parçası istasyona teslim alınınca kapanır (4748, eksi-kapat.ts). Onaysız istekte de yazılır: giriş 409 ile bütün işlemi
// geri alır. 4390: Üretim Terminali'nde terminal satırı Uyarır iken aynı yol yürür. Öteki yollarda (SmartES, tezgâh) false: ret sürer.
async function elleEksiyeDus(
  db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, cikisNedeni: 'uretime_sarf' | 'fire', ilkAdim: boolean,
): Promise<boolean> {
  if (!(await eksikGirdiyiGec(db, y, malzemeId, statuId, eksik, ilkAdim, cikisNedeni === 'fire' ? 'hurda' : 'sayim'))) return false;
  await sorgular.hareketYaz(db, hareket({
    tur: 'cikis', malzemeId, miktar: bindenMetin(eksik), kisiId: y.kisiId, partiId: null, partiSecimi: null, kaynakKonumId: y.konumId, kaynakStatuId: statuId,
    kaynakKaliteDurumu: 'serbest', onayliEksi: true, cikisNedeni, uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId: null, statuId, kaliteDurumu: 'serbest', fark: -eksik });
  await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -eksik });
  return true;
}
// 4719: eksik, sayımın baktığı yerlerde duran başka emrin payı kadarsa ve emrin kendi parçası başka yerde duruyorsa makineden gelen sayım
// kaybolmaz: eksik bu emrin adına eksiye düşer. Emrin statüde kullanabileceği parça yoksa ret sürer. 4866: hammaddede yalnız ilk koşul aranır.
async function baskaEmrinPayiKarsilar(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, tasinan: boolean): Promise<boolean> {
  // Eksiye düşerek saydığı parça hâlâ başka yerde durur ama bir daha sayılmaz: taban, payından kendi eksisi düşülerek bulunur.
  const kalanPay = async (): Promise<bigint> => {
    const { pay, eksi } = await emrinStatuPayi(db, malzemeId, statuId!, y.uretimEmriId);
    return pay > eksi ? pay - eksi : 0n;
  };
  if (statuId !== null && await emrinHakki(db, malzemeId, statuId, y.uretimEmriId, eksik, kalanPay) < eksik) return false;
  const topla = async (baskaEmrinkiDahil: boolean): Promise<bigint> =>
    (await dusumAdaylari(db, y, malzemeId, statuId, tasinan, { baskaEmrinkiDahil })).reduce((t, k) => t + binde(k.serbest), 0n);
  return await topla(true) - await topla(false) >= eksik;
}
// Elle girişte engel listeye girer; terminalde iz aynı işlemde yazılır ve operatöre sayım cevabında uyarı döner (sayım durmaz).
async function eksikGirdiyiGec(db: Db, y: UretimYazimi, malzemeId: number, statuId: number | null, eksik: bigint, ilkAdim: boolean, eylem: 'sayim' | 'hurda'): Promise<boolean> {
  const kart = await malzemeOzeti(db, malzemeId);
  const girdi = `${ilkAdim ? 'Hammadde' : 'Önceki adımın parçası'} (${kart?.kod ?? kart?.ad ?? `#${String(malzemeId)}`}) istasyonda ${bindenMetin(eksik)} eksik`;
  const gecis = await malzemeYokGec(db, `${girdi}; istasyonda eksiye düşer.`, { uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, kisiId: y.kisiId, eylem },
    { kaliteKarari: y.parcaninAdimi !== undefined, baskaEmrinParcasi: () => baskaEmrinPayiKarsilar(db, y, malzemeId, statuId, eksik, !ilkAdim) });
  if (gecis === 'terminal') y.uyarilar?.add(`${girdi}; eksiye düştü, stok düzeltecek.${await buradakiArtanNotu(db, { malzemeId, statuId, konumId: y.konumId }, y.uretimEmriId)}`);
  return gecis !== null;
}

// Doğrusal rotada taşınanın zincir hesabı kurulamazsa (bir hâl iki kez beslenir) mahsup adımın birikimli miktarından gelir.
async function tasinanMahsubuOku(db: Db, uretimEmriId: number, malzemeId: number, istenen: bigint, oncekiTasinan: bigint): Promise<bigint> {
  const { elle } = await elleSarfi(db, uretimEmriId, malzemeId);
  if (elle <= 0n) return 0n;
  return tasinanMahsubu({ istenen, elle, oncekiTasinan, ihtiyac: (await firesizIhtiyac(db, uretimEmriId)).get(malzemeId) ?? null });
}
// Plandaki bir kalemin elle verilenden karşılanan (azalışta geri verilmeyecek) kısmı: zincir hesabı (elle-payi.ts), yoksa elle-sayimi.ts.
function planMahsubu(db: Db, y: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null, yon: 'ileri' | 'geri'): (x: { malzemeId: number; statuId: number | null; miktar: bigint; tasinan?: true; miras?: PlanMirasi; enCok?: bigint }) => Promise<bigint> {
  const s = plan.sayim;
  const bu = s === undefined || s.uretimEmriId !== y.uretimEmriId ? null : { uretimEmriId: s.uretimEmriId, opNo: s.opNo, saglam: yon === 'ileri' ? s.onceki + s.adet : s.onceki };
  const havuzdan = elleMahsubu(db, y.uretimEmriId, y.malzemeId, bu, yon);
  // Dallı olmayan rotanın taşınanı, zinciri kurulamıyorsa adımın birikimli miktarından; fason dönüşünde parça gerçek stoktur.
  const dogrusal = async (malzemeId: number, miktar: bigint, onceki: bigint): Promise<bigint> =>
    (y.tasinanStokta === true ? 0n : tasinanMahsubuOku(db, y.uretimEmriId, malzemeId, miktar, onceki));
  return async (x) => {
    if (x.statuId !== null && x.tasinan !== true) return 0n;
    const zincirden = await havuzMahsubu(db, y, z, x.malzemeId, x.statuId, x.miktar, yon, x.enCok);
    if (zincirden !== null) return zincirden;
    // Üst emirden gelen parça bu işin elle verileninden değildir; eksiği mirastaKabulEdilen karşılar.
    if (x.miras !== undefined) return 0n;
    const onceki = s?.dalli === true ? undefined : plan.oncekiTasinanlar?.get(x.malzemeId);
    const mahsup = onceki === undefined ? await havuzdan(x.malzemeId, x.statuId, x.miktar) : await dogrusal(x.malzemeId, x.miktar, onceki);
    return x.enCok !== undefined && mahsup > x.enCok ? x.enCok : mahsup;
  };
}
// Zincir mirasında öncül adımın bıraktığı ve bu adımın çektiği.
async function mirasHali(db: Db, y: UretimYazimi, malzemeId: number, statuId: number, hedefStatuId: number | null, miras: PlanMirasi): Promise<MirasHali> {
  return emirlerinMirasi(db, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)], malzemeId, statuId, hedefStatuId, miras);
}
async function emirlerinMirasi(db: Db, emirler: readonly number[], malzemeId: number, statuId: number, hedefStatuId: number | null, miras: PlanMirasi): Promise<MirasHali> {
  const akis = (await sorgular.emrinHavuzAkisi(db, emirler, malzemeId)).map((a) => ({ ...a, miktar: binde(a.miktar) }));
  const sayilan = [...(await adimSayilanlari(db, emirler, miras.opNo)).values()].reduce((x, s) => x + s.saglam, 0n);
  return { beklenen: adetMiktari(sayilan, miras.miktar, miras.bolen), akis, statuId, hedefStatuId };
}
// Adımda bu yazımdan önce sayılanların istediği. Çekilen hurdanın çıkışını ve birleşen kolun çektiğini içerir, istenen de onlarla sayılır; yoksa
// önceki sayımda hiç kabul edilmemiş eksik ikinci kez kabul edilmiş görünür.
async function mirastanOncekiIstenen(db: Db, y: UretimYazimi, miras: PlanMirasi, buYazim: bigint): Promise<bigint> {
  const adim = y.isEmriId == null ? null : await adimBilgisi(db, y.isEmriId);
  if (adim === null) return miras.oncekiIstenen;
  const l = await adimSayilanlari(db, [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)], adim.yerineOpNo ?? adim.opNo);
  const butunu = birikimliMiktar([...l.values()].reduce((t, s) => t + s.saglam + s.hurda, 0n), 0n, miras.miktar, miras.bolen, miras.oran) - buYazim;
  return butunu > miras.oncekiIstenen ? butunu : miras.oncekiIstenen;
}
// 5152: üst işin parçasını kullanan sayımın düzeltmesi. Çekilen ile sayılan aynı işlerden okunur: birleşen kolun, kabul edilen ve rework'ten geçen
// parçanın sayımı da adımındır. azalan: bu düzeltmede geri alınan adet; kalan sağlam satırından okunmaz (sınırlı yansıma).
interface MirasDuzeltmesi { opNo: number; isEmriId: number | null; saglam: bigint; azalan: bigint }
const duzeltilenOp = async (db: Db, d: MirasDuzeltmesi): Promise<number> => (d.isEmriId === null ? null : await adimBilgisi(db, d.isEmriId))?.yerineOpNo ?? d.opNo;
async function kalanSayilan(db: Db, isler: readonly number[], d: MirasDuzeltmesi): Promise<{ saglam: bigint; hurda: bigint }> {
  const l = await adimSayilanlari(db, isler, await duzeltilenOp(db, d));
  if (d.isEmriId !== null) l.set(d.isEmriId, { hurda: l.get(d.isEmriId)?.hurda ?? 0n, saglam: d.saglam });
  return [...l.values()].reduce((t, s) => ({ saglam: t.saglam + s.saglam, hurda: t.hurda + s.hurda }), { saglam: 0n, hurda: 0n });
}
// 5174: üst işte elle verilenle yapılmış parçayı azalan sayım bırakınca onu öteki sayım kullanır; o sayımın bunun yerine yazdığı açık eksi kapanır.
async function mirasFazlasiniKapat(db: Db, y: UretimYazimi, plan: UretimAdimPlani, d: MirasDuzeltmesi, kabuller: KararKabulleri = kararsiz): Promise<void> {
  const cevirme = plan.cevirme === null ? [] : [{ ...plan.cevirme, statuId: plan.cevirme.kaynakStatuId }];
  for (const k of [...plan.sarflar.map((s) => ({ ...s, hedefStatuId: null })), ...cevirme]) {
    const { miras } = k;
    if (miras?.tur !== 'zincir' || k.statuId === null) continue;
    const aile = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const kalan = await kalanSayilan(db, aile, d);
    const hali = kabuldenSonra(await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, miras), kabuller);
    const asan = enAzGeriPayi(mirasCekileni(hali), mirasCekileni(hali), mirastanCekilecek(hali, birikimliMiktar(kalan.saglam + kalan.hurda, 0n, miras.miktar, miras.bolen, miras.oran)));
    await acikEksiyiGeriAl(db, y, { malzemeId: k.malzemeId, havuz: k.statuId, hedef: k.hedefStatuId, aile }, asan);
  }
}
// 5274: üst işte elle verilenle yapılmış parçadan, işe katılmamış kolların kararının kullandığı (düşülmemiş eksiği). O pay işin kalan sayımının
// değildir: iki kez sayılırsa geri alma fazla parça döndürür. kullanilan: geldiği hâl başına. borc: eksiğin onu aşanı, kart başına; yalnız o
// kadarı dönen parçadan karara verilir.
interface KararKabulleri { kullanilan: ReadonlyMap<number, bigint>; borc: ReadonlyMap<number, bigint> }
const kararsiz: KararKabulleri = { kullanilan: new Map(), borc: new Map() };
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const kabuldenSonra = (h: MirasHali, { kullanilan }: KararKabulleri): MirasHali => ({ ...h, beklenen: h.beklenen - (kullanilan.get(h.statuId) ?? 0n) });
// Öteki partilerin elle verilen payından artan: parçasını bütünüyle stoktan almış, sayılacak parçası da kalmamış partinin payı kullanılmamıştır.
// Kararın eksiği önce ondandır.
async function kardeslerinArtani(
  db: Db, y: UretimYazimi, k: { malzemeId: number; statuId: number; hedefStatuId: number | null; miras: PlanMirasi }, opNo: number, miktari: (adet: bigint) => bigint,
): Promise<bigint> {
  const kendi = new Set([y.uretimEmriId, ...(await parcayiUsttenAlanKollar(db, y.uretimEmriId, false)).map((u) => u.emirId)]);
  const kardesler = (await bolunmeAilesi(db, y.uretimEmriId)).filter((e) => !kendi.has(e.emirId) && !kendi.has(e.birimId)).map((e) => e.emirId);
  if (kardesler.length === 0) return 0n;
  const hali = await emirlerinMirasi(db, kardesler, k.malzemeId, k.statuId, k.hedefStatuId, k.miras);
  const adet = async (op: number, hurdayla: boolean): Promise<bigint> => [...(await adimSayilanlari(db, kardesler, op)).values()].reduce((t, s) => t + s.saglam + (hurdayla ? s.hurda : 0n), 0n);
  const sayilan = await adet(opNo, true), gelecek = sifirdan(await adet(k.miras.opNo, false) - sayilan);
  const artan = mirasGirmeyeni(hali) - sifirdan(miktari(sayilan) - mirasCekileni(hali)) - miktari(gelecek);
  return artan > 5n ? artan : 0n;
}
async function kararKabulleri(db: Db, y: UretimYazimi, plan: UretimAdimPlani, borclar: readonly KararBorcu[], d: MirasDuzeltmesi): Promise<KararKabulleri> {
  const birim = await birimi(db, y.uretimEmriId);
  const kendi = await kalanSayilan(db, birim, d);
  const c = plan.cevirme;
  const kalemler = [...plan.sarflar.map((s) => ({ ...s, cevirme: null })), ...(c === null ? [] : [{ ...c, statuId: c.kaynakStatuId, cevirme: c }])];
  const kullanilan = new Map<number, bigint>(), borc = new Map<number, bigint>();
  for (const { malzemeId, statuId, miras, cevirme } of kalemler) {
    if (miras?.tur !== 'zincir' || statuId === null) continue;
    const oteki = new Set(kalemler.filter((k) => k.malzemeId === malzemeId && k.statuId !== statuId).map((k) => k.statuId));
    // Kararların istediği, kalan sayımın üstüne birikimli bulunur: ayrı ayrı yukarı yuvarlanırsa binde bir fazla istenirdi.
    const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
    let eksik = 0n, sayilan = kendi.saglam + kendi.hurda;
    for (const { sayim, saglam, hurda } of borclar) {
      if (sayim.isEmriId === null || birim.includes(sayim.uretimEmriId)) continue;
      const cikislar = [...(await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, malzemeId)).filter((h) => h.isEmriId === sayim.isEmriId),
        ...await sorgular.geriAlinmamisHurdaCikislari(db, sayim.uretimEmriId, sayim.isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI)];
      const cekilen = cikisToplami(cikislar.filter((h) => !oteki.has(h.statuId))) + (cevirme === null ? 0n : await netCevrilen(db, [sayim.uretimEmriId], cevirme));
      // Sayım başka sırada yuvarlanmışsa bir binde oynar; o fark eksik değildir.
      const acik = miktari(sayilan + saglam + hurda) - miktari(sayilan) - cekilen;
      if (acik > 1n) eksik += acik;
      sayilan += saglam + hurda;
    }
    const hedefStatuId = cevirme === null ? null : cevirme.hedefStatuId;
    if (eksik > 0n) eksik = sifirdan(eksik - await kardeslerinArtani(db, y, { malzemeId, statuId, hedefStatuId, miras }, await duzeltilenOp(db, d), miktari));
    const kabul = eksik <= 5n ? 0n : enAzi(eksik, sifirdan(mirasGirmeyeni(await mirasHali(db, y, malzemeId, statuId, hedefStatuId, miras))));
    kullanilan.set(statuId, kabul);
    borc.set(malzemeId, (borc.get(malzemeId) ?? 0n) + eksik - kabul);
  }
  return { kullanilan, borc };
}
// miktar: bu yazımın istediği.
type YazilanKalem = MirasKalemi & { miktar: bigint };
type MirasKalemi = { malzemeId: number; statuId: number | null; hedefStatuId: number | null; miras?: PlanMirasi };
// İşin adımda (düzeltmeden sonra) sayılanı ve yapacağı adet.
async function adimSayisi(db: Db, uretimEmriId: number, d: MirasDuzeltmesi): Promise<{ butunu: { saglam: bigint; hurda: bigint }; hedef: bigint }> {
  const butunu = await kalanSayilan(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)], d);
  return { butunu, hedef: await adimHedefi(db, uretimEmriId, await duzeltilenOp(db, d)) };
}
// 5173: karar bekleyen parça da işin payından çıkmıştır; sayısı ve malzemesi kendi kolundadır. Birleşen kolun yaptığı da adetten düşülüdür (5211):
// sayılanı işinkine eklendiğinden adedi de eklenir. Kolun eksik saydığı, işin fazlasını örtmez.
async function adimHedefi(db: Db, uretimEmriId: number, opNo: number): Promise<bigint> {
  let hedef = 0n;
  for (const h of await adimHedefleri(db, [uretimEmriId], opNo)) hedef += h.adet - BigInt(await acikKolaAyrilan(db, h.isEmriId)) * 1000n;
  const kollar = await emrinBirlesmisKollari(db, uretimEmriId);
  if (kollar.length === 0) return hedef;
  // Hurda kararının adımı hatalının ayrıldığı işten okunur: sayılanlar işle birlikte istenir.
  const sayilanlar = await adimSayilanlari(db, [uretimEmriId, ...kollar], opNo);
  const adimlar = await adimBilgileri(db, [...sayilanlar.keys()]);
  for (const kol of kollar) {
    const sayilan = [...sayilanlar].reduce((t, [id, s]) => (adimlar.get(id)?.uretimEmriId === kol ? t + s.saglam + s.hurda : t), 0n);
    const [kendi] = await adimHedefleri(db, [kol], opNo);
    hedef += kendi === undefined ? sayilan : enAzi(sayilan, kendi.adet);
  }
  return hedef;
}
// gereken: kalan sağlamın çekmiş olması gereken miktar. fazla: düzeltmeden önce işin adedini (hurda dahil) aşan sayının miktarı; yalnız o
// kadarı hiç düşülmemiş sayılır. Fazlası olmayan eksik, parçası eski kuralla düşülmemiş sayımdandır: son sayımların çektiği geri verilir (K15).
async function mirasHesabi(db: Db, y: UretimYazimi, k: MirasKalemi, emirler: readonly number[], d: MirasDuzeltmesi, kabuller: KararKabulleri = kararsiz): Promise<{ gereken: bigint; fazla: bigint }> {
  const miras = k.miras!;
  const miktari = (adet: bigint): bigint => birikimliMiktar(adet, 0n, miras.miktar, miras.bolen, miras.oran);
  const kendi = await kalanSayilan(db, emirler, d);
  const gereken = miras.tur !== 'zincir' || k.statuId === null ? miktari(kendi.saglam)
    : mirastanCekilecek(kabuldenSonra(await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, miras), kabuller), miktari(kendi.saglam));
  const { butunu, hedef } = await adimSayisi(db, y.uretimEmriId, d);
  const fazla = miktari(butunu.saglam + butunu.hurda + d.azalan) - miktari(hedef);
  return { gereken, fazla: fazla > 0n ? fazla : 0n };
}
// 5019: bölünen işe üst emirden gelen parça stokta eksikse sayım durmaz, eksiye de yazılmaz: bölmeden önce eski kuralla sayılmış iş o parçayı hiç
// bırakmamış olabilir ve canlıda yürüyen iş durmamalıdır. Döner: kabul edilen eksik. Eksik elle verilenle açıklanıyorsa (elle verilen kadar
// parça o adımda çevrilmez) uyarı da yoktur. yazilan: bu sayımın düştüğü; hareketleri okunan akışın içindedir.
async function mirastaKabulEdilen(
  db: Db, y: UretimYazimi, k: YazilanKalem, eksik: bigint, yazilan: bigint,
): Promise<bigint> {
  if (k.miras === undefined || eksik <= 0n) return 0n;
  if (k.miras.tur === 'zincir') {
    if (k.statuId === null) return 0n;
    const kabul = mirasEksigi({ ...await mirasHali(db, y, k.malzemeId, k.statuId, k.hedefStatuId, k.miras), oncekiIstenen: await mirastanOncekiIstenen(db, y, k.miras, k.miktar) + yazilan });
    return kabul < eksik ? kabul : eksik;
  }
  const kabul = eksik - await baskaYerdekiPayi(db, y, k, eksik);
  if (kabul <= 0n) return 0n;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const kart = await malzemeOzeti(db, k.malzemeId);
  if (binde((await sorgular.emrinStatusuzSarfi(db, aile, k.malzemeId)).elle) < kabul) {
    y.uyarilar?.add(mirasEksigiUyarisi(k.miras.opNo, bindenMetin(kabul), kart?.birim ?? null, kart?.kod ?? null));
  }
  return kabul;
}
// 5298: eksiğin, işe ayrılı olup istasyona daha gelmemiş (yolda ya da başka yerde duran) kadarı. O parça vardır: kabul edilirse teslim
// alındığında bitmiş işin üstünde fazladan kalır. Ayrılanı durup kendisi stokta olmayan parça sayılmaz.
async function baskaYerdekiPayi(db: Db, y: UretimYazimi, k: YazilanKalem, eksik: bigint): Promise<bigint> {
  if (k.statuId === null) return 0n;
  const ayrili = await kalanAyrilan(db, k.malzemeId, k.statuId, y.uretimEmriId);
  if (ayrili <= 0n) return 0n;
  const hak = await kullanilabilirStatu(db, k.malzemeId, k.statuId, y.uretimEmriId, eksik);
  return [ayrili, hak, eksik].reduce((a, b) => (b < a ? b : a));
}
// Verilen emirlerin bir adımında sayılanlar (binde), adım kaydı başına. Hatalı adımın yerine geçen tekrar adımı ile kabul ve hurda kararının
// kalite adımı da o adımın sayılanıdır. saglam: oncekiSayilan'ın toplamı; 4514 b: sınıra girmiş adımın stoğa yansıyanı sayılanın yerine geçer (dal
// payı ve mahsup stoktaki parça üzerinden).
// Rework'ün ara adımları planda yoktur; oradaki hurda, parçanın hatalı ayrıldığı adımınkidir (o adımın gelen parçası çekilir). Sağlamı tekrar adımında sayılır.
// Kolu olmayan işte (bütün parçalar hatalı) ara adım işin kendisindedir: yeri hatalı kaydından, kopyalanmış adımınki kolun ayrıldığı adımdan okunur.
export async function reworkYerleri(db: Db, emirler: readonly number[]): Promise<(isEmriId: number, b: AdimBilgisi) => number | null> {
  const yer = new Map<number, number>();
  for (const e of emirler) for (const k of await parcayiUsttenAlanKollar(db, e, false)) yer.set(k.emirId, k.isEmriId);
  const kokler = new Map((await araAdimKokleri(db, [...new Set([...emirler, ...yer.keys()])])).map((k) => [k.isEmriId, k.hataliIsEmriId]));
  const hatalilar = await adimBilgileri(db, [...new Set([...yer.values(), ...kokler.values()])]);
  const bul = (isEmriId: number, b: AdimBilgisi | undefined, derinlik: number): number | null => {
    if (b === undefined || derinlik > yer.size + kokler.size) return null;
    if (b.yerineOpNo != null || !b.zincirDisi) return b.yerineOpNo ?? b.opNo;
    const ustu = kokler.get(isEmriId) ?? yer.get(b.uretimEmriId) ?? 0;
    return bul(ustu, hatalilar.get(ustu), derinlik + 1);
  };
  return (isEmriId, b) => bul(isEmriId, b, 0);
}
async function adimSayilanlari(db: Db, emirler: readonly number[], opNo: number): Promise<Map<number, { saglam: bigint; hurda: bigint }>> {
  const bilgiler = await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat());
  const hurdalar = new Map((await hurdaKararlari(db, emirler)).map((h) => [h.isEmriId, bilgiler.get(h.hataliIsEmriId)]));
  const adiminIsi = (b: AdimBilgisi | undefined): boolean => b !== undefined && ((b.opNo === opNo && !b.zincirDisi) || b.yerineOpNo === opNo);
  const idler = [...bilgiler].filter(([id, b]) => adiminIsi(b) || adiminIsi(hurdalar.get(id))).map(([id]) => id);
  const aralar = [...bilgiler].filter(([id, b]) => b.zincirDisi && b.yerineOpNo == null && !hurdalar.has(id));
  const adetler = await aralikAdetleri(db, 'is_emri', [...idler, ...aralar.map(([id]) => id)], '-infinity', 'infinity');
  const hurdali = aralar.filter(([id]) => (adetler.get(id)?.hurda ?? 0) > 0);
  const yeri = hurdali.length === 0 ? null : await reworkYerleri(db, emirler);
  const reworkte = hurdali.filter(([id, b]) => yeri?.(id, b) === opNo).map(([id]) => [id, { saglam: 0n, hurda: BigInt(adetler.get(id)!.hurda) * 1000n }] as const);
  if (idler.length === 0) return new Map(reworkte);
  const kararlar = new Map([...(await adimKararSayaclari(db, emirler)).values()].flat().map((k) => [k.isEmriId, k]));
  const yansiyan = await stogaYansiyanlari(db, idler);
  return new Map([...reworkte, ...idler.map((id) => {
    const a = adetler.get(id), k = kararlar.get(id);
    const saglam = yansiyan.get(id) ?? (a?.saglam ?? 0) + (k?.kararBekliyor ?? 0) + (k?.red ?? 0);
    return [id, { saglam: BigInt(saglam) * 1000n, hurda: BigInt(a?.hurda ?? 0) * 1000n }] as const;
  })]);
}
// Önceki adımlarda hurda olan parçalar, ayrı ayrı yuvarlanıp düşülen hurda başına ve bu adımın birimiyle (üçü bir mamul olan parçanın biri 1/3
// mamuldür). Ayrı dallarda eksilen aynı mamuldür: en çoğu sayılır. Kalite kararının ve tekrar adımının hurdası, işten ayrılan hatalı parçanın
// kolunda yazılıdır; işin adedinden o da eksilir.
async function oncedenHurda(db: Db, b: AdimBilgisi, kollar: readonly number[]): Promise<OncekiHurda[]> {
  const emirler = [b.uretimEmriId, ...kollar];
  const adim = (opNo: number) => b.emirAdimlari.find((a) => a.opNo === opNo);
  const carpan = (opNo: number): number => adim(opNo)?.adetCarpani ?? 1;
  // Bütün parçalar hatalı ayrılınca öncül tekrar adımıdır, hatalı adım zincirde olmayabilir: zincir tekrardan yürür, hurda yerine geçtiği adımdan okunur.
  const emrinAdimlari = (await emirlerinIsEmriIdleri(db, [b.uretimEmriId])).get(b.uretimEmriId) ?? [];
  const yerineGectigi = new Map([...(await adimBilgileri(db, emrinAdimlari)).values()].map((a) => [a.opNo, a.yerineOpNo ?? a.opNo]));
  const oncekilerde = async (opNo: number, okunan: readonly number[]): Promise<OncekiHurda[]> => {
    const once = b.emirAdimlari.slice(0, b.emirAdimlari.findIndex((a) => a.opNo === opNo)).at(-1);
    let enCok: OncekiHurda[] = [];
    for (const o of adim(opNo)?.onculOpNolari ?? (once === undefined ? [] : [once.opNo])) {
      const asil = yerineGectigi.get(o) ?? o;
      const sayilanlar = okunan.includes(asil) ? [] : [...(await adimSayilanlari(db, emirler, asil)).values()];
      const burada = sayilanlar.flatMap((s) => (s.hurda > 0n ? [{ adet: s.hurda, bolen: 1n }] : []));
      const kayip = [...burada, ...await oncekilerde(o, [...okunan, asil])].map((h) => hurdayiCevir(h, carpan(o), carpan(opNo)));
      if (hurdaDahaCok(kayip, enCok)) enCok = kayip;
    }
    return enCok;
  };
  return oncekilerde(b.opNo, []);
}
// Emirlerin bir adımda yapacağı adet (binde; önceki adımlarda hurda olan düşülür), emir başına; o adımı olmayan ve bütünüyle dağıtılmış emir girmez.
export async function adimHedefleri(db: Db, emirler: readonly number[], opNo: number): Promise<{ uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[]> {
  const hedefler: { uretimEmriId: number; isEmriId: number; adet: bigint; hurdalar: OncekiHurda[] }[] = [];
  // Rework'teyken bölünen partide hatalı adım yoktur, yerinde tekrar adımının kopyası durur (5139). İkisi de olan işte asıl adım okunur.
  const adimlar = [...await adimBilgileri(db, [...(await emirlerinIsEmriIdleri(db, emirler)).values()].flat())].filter(([, b]) => !b.zincirDisi && (b.yerineOpNo ?? b.opNo) === opNo);
  const asli = new Set(adimlar.filter(([, b]) => b.opNo === opNo).map(([, b]) => b.uretimEmriId));
  for (const [id, b] of adimlar) {
    if (b.opNo !== opNo && asli.has(b.uretimEmriId)) continue;
    const emir = await uretimEmriOzeti(db, b.uretimEmriId);
    if (emir === null || emir.ustKayit) continue;
    const kollar = [...new Set([...(await parcayiUsttenAlanKollar(db, b.uretimEmriId, false)).map((k) => k.emirId), ...await adimdaKatilmisKollar(db, id)])];
    const durumlar = await emirDurumlari(db, kollar);
    const kapali = kollar.filter((k) => !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(k) ?? ''));
    const hurdalar = await oncedenHurda(db, b, kollar);
    // Kol kapanana kadar parçaları işin adedinde değildir; hurdası da adetten düşülmez. Parça sayan kolunki adettedir: kendi işlediği adımda
    // parçası, sonraki adımlarda hurdası düşer.
    const parca = await adimdakiParcaKollari(db, id);
    const eksilten = kollar.filter((k) => kapali.includes(k) || parca.islemeyen.includes(k));
    const dusulen = eksilten.length === kollar.length ? hurdalar : await oncedenHurda(db, b, eksilten);
    const adet = BigInt(await adimdakiAdet(db, id, emir.adet) - parca.islenen) * 1000n - eksilenAdet(dusulen);
    hedefler.push({ uretimEmriId: b.uretimEmriId, isEmriId: id, adet: adet > 0n ? adet : 0n, hurdalar });
  }
  return hedefler;
}
// Ailenin bu adıma yetecek malzemesi: bu sayım dahil çektikleri (elle verilenin hepsi çekilmiş sayılır), bu hâlde başka işe ayrılmamış kalan ve
// önceki hâllerde ona ayrılı duran (öteki partiler geride ya da firmada olabilir; fasona gidişte yuvarlanan birkaç gram da önceki hâlde kalır).
async function aileninMalzemesi(db: Db, aile: readonly number[], k: YuvarlananKalem): Promise<{ cekilen: bigint; toplam: bigint }> {
  const akis = await sorgular.emrinHavuzAkisi(db, aile, k.malzemeId);
  const gecen = (kaynak: number | null, hedef: number | null): bigint => akis.reduce((t, a) => (a.tur === 'transfer' && a.kaynakStatuId === kaynak && a.hedefStatuId === hedef ? t + binde(a.miktar) : t), 0n);
  // Hurdada ve sarfta hedef hâl bilinmez: bu hâlden net çıkış olan hâller sonrakidir.
  const sonrakiler = new Set(k.hedefStatuId !== null ? [k.hedefStatuId]
    : akis.flatMap((a) => (a.tur === 'transfer' && a.kaynakStatuId === k.statuId && a.hedefStatuId !== null && gecen(k.statuId, a.hedefStatuId) > gecen(a.hedefStatuId, k.statuId) ? [a.hedefStatuId] : [])));
  let toplam = akis.reduce((t, a) => (a.elle || (a.tur === 'cikis' && a.kaynakStatuId === k.statuId) ? t + binde(a.miktar) : t), 0n);
  for (const hal of sonrakiler) toplam += gecen(k.statuId, hal) - gecen(hal, k.statuId);
  const cekilen = toplam;
  const haller = new Set([k.statuId]);
  for (const hal of haller) {
    let ayrili = 0n, eldeki = binde(await sorgular.statuToplami(db, k.malzemeId, hal));
    for (const [emir, m] of await acikRezerveler(db, k.malzemeId, hal)) if (aile.includes(emir)) ayrili += m; else eldeki -= m;
    toplam += hal === k.statuId || eldeki < ayrili ? eldeki : ayrili;
    for (const a of akis) if (a.tur === 'transfer' && a.hedefStatuId === hal && a.kaynakStatuId !== null && !sonrakiler.has(a.kaynakStatuId)) haller.add(a.kaynakStatuId);
  }
  return { cekilen, toplam };
}
interface YuvarlananKalem { malzemeId: number; statuId: number | null; hedefStatuId: number | null; birim?: string | undefined }
// 5072: eksik, işlerin ve hurdanın ayrı ayrı yuvarlanmasından doğuyorsa sayım durmaz, eksiye ve uyarıya da yazılmaz: olan kadar düşülür.
// bu: yazılan sayım. Satırından okunmaz: kararın hurdası henüz yazılmamıştır, sınırlı yansımada satır stoğa yansıyandan büyüktür.
async function yuvarlamaDisi(
  db: Db, y: Pick<UretimYazimi, 'uretimEmriId' | 'isEmriId' | 'parcaninAdimi'>, { birim, ...kalem }: YuvarlananKalem, eksik: bigint, bu: { akis: 'saglam' | 'hurda'; sayilan: bigint } | null,
): Promise<bigint> {
  if (eksik <= 0n || birim === undefined || y.isEmriId == null) return eksik;
  // Kararda sayım, parçanın geçtiği hatalı adımındır.
  const adimId = y.parcaninAdimi?.isEmriId ?? y.isEmriId;
  const adim = await adimBilgisi(db, adimId);
  if (adim === null) return eksik;
  const aile = (await bolunmeAilesi(db, y.uretimEmriId)).map((a) => a.emirId);
  const opNo = adim.yerineOpNo ?? (adim.zincirDisi ? (await reworkYerleri(db, aile))(adimId, adim) : null) ?? adim.opNo;
  const sayilanlar = await adimSayilanlari(db, aile, opNo);
  if (bu !== null) {
    const id = bu.akis === 'saglam' && y.parcaninAdimi?.uretimEmriId === y.uretimEmriId ? y.parcaninAdimi.isEmriId : y.isEmriId;
    sayilanlar.set(id, { saglam: 0n, hurda: 0n, ...sayilanlar.get(id), [bu.akis]: bu.sayilan });
  }
  // Pay ailenindir, her işe baştan verilmez: çekilenlerin toplamı sayılanın tek seferdeki ihtiyacından az olamaz.
  const sayilan = [...sayilanlar.values()].flatMap((s) => [s.saglam, s.hurda]);
  const { cekilen, toplam } = await aileninMalzemesi(db, aile, kalem);
  if (eksik <= bolunmePayi(birim, sayilan) && cekilen >= tekSeferdekiMiktar(birim, sayilan.reduce((t, a) => t + a, 0n))) return 0n;
  // Tek seferde yuvarlanmış parça sonradan bölünen işlere paylaşılmış olabilir (fasona ayrı ayrı giden partiler): eksik ilk işin sayımında da çıkar.
  // Aile eksiğin gerçeğini burada görmezse sonraki partiler fasona gidemez: malzemesi planın tek seferdeki ihtiyacını karşılamalıdır.
  // Ayrılan partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir. Önceki adımın hurdası da ayrı yuvarlanıp düşülmüştür.
  const hedefler = await adimHedefleri(db, aile, opNo);
  const plan = hurdaliIhtiyac(birim, hedefler);
  const bolme = hedefler.length > 1 ? yuvarlamaPayi(birim, 1) : 0n;
  const sayimda = bolunmePayi(birim, sayilan);
  return eksik <= (plan.pay > sayimda ? plan.pay : sayimda) + bolme && toplam >= plan.gereken ? 0n : eksik;
}
const planSayilani = (plan: UretimAdimPlani): { akis: 'saglam'; sayilan: bigint } | null =>
  (plan.sayim === undefined ? null : { akis: 'saglam', sayilan: plan.sayim.onceki + plan.sayim.adet });
// Artış: girdiler yalnız istasyondan emre sarf edilir, taşınan malzeme adımın statüsüne istasyonda çevrilir; çıktılı
// ve son adımda çıktı (son adımda emrin ürünü) emir partisiyle istasyona girer. Yetmeyen girdi varsa sayım yazılmaz (kart 3340).
// Döner: konuma giren son hareket (çıktı girişi ya da statü çevirme); yalnız sarf varsa null.
// z: 4235 doğrusal rotada elle verilen taşınanın havuzu (yalnız sayımda; yoksa eski mahsup).
export async function uretimAdiminiYaz(db: Db, y: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null = null): Promise<number | null> {
  let giren: number | null = null;
  let kalite: KaliteDurumu = y.kalite ?? 'serbest';
  const sarfPayi: SarfPayi = new Map();
  const tasinanPayi: SarfPayi = new Map();
  const cevirmePayi: SarfPayi = new Map();
  const pay = (m: SarfPayi, partiId: number | null, miktar: bigint) => { m.set(partiId, (m.get(partiId) ?? 0n) + miktar); };
  const tasinanKalemler = plan.sarflar.filter((s) => s.tasinan === true).map((s) => ({ malzemeId: s.malzemeId, statuId: s.statuId, miktar: s.miktar }));
  if (plan.cevirme?.tasinan === true) tasinanKalemler.push({ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar });
  await ustPayiniGecir(db, kolunAdimi(y), tasinanKalemler);
  const mahsup = planMahsubu(db, y, plan, z, 'ileri');
  for (const s of plan.sarflar) {
    const istenen = s.miktar - await mahsup(s);
    if (istenen <= 0n) continue;
    const hedefPay = s.tasinan === true || plan.oncekiTasinanlar?.has(s.malzemeId) === true ? tasinanPayi : sarfPayi;
    let dusulen = 0n;
    for (const a of await uretimKaynaklariSec(db, y, s.malzemeId, s.statuId, istenen, s.tasinan === true, mirasKabulu(db, y, { ...s, hedefStatuId: null }))) {
      const anahtar = { malzemeId: s.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: s.statuId, kaliteDurumu: a.kaliteDurumu };
      await kilitliYeter(db, anahtar, gorunenMiktar(a));
      await kilitliPayYeter(db, y, s.malzemeId, s.statuId, a);
      const sarfId = await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId: s.malzemeId, miktar: bindenMetin(a.miktar), kisiId: y.kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski',
        kaynakKonumId: a.konumId, kaynakStatuId: s.statuId, kaynakKaliteDurumu: a.kaliteDurumu, onayliEksi: false, cikisNedeni: 'uretime_sarf', uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null,
        aciklama: y.aciklama,
      }));
      await tuketimSoyu(db, y, a.partiId, a.miktar, sarfId);
      if (a.partiId === null && s.statuId !== null) y.lotsuzDusen?.add(s.malzemeId);
      await bakiyeDegistir(db, { malzemeId: s.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: s.statuId, kaliteDurumu: a.kaliteDurumu, fark: -a.miktar });
      await rezerveDegistir(db, { malzemeId: s.malzemeId, statuId: s.statuId, uretimEmriId: y.uretimEmriId, fark: -a.miktar });
      kalite = enKotuKalite(kalite, a.kaliteDurumu);
      pay(hedefPay, a.partiId, a.miktar);
      dusulen += a.miktar;
    }
    // Kart 3340: istasyonda yetmeyen hammadde ya da önceki adımın parçası eksiye düşülmez; sayım yazılmaz. Elle girişte Uyarıyla
    // geç'te statüsüz hammadde eksiye düşer (4275 D2c).
    if (dusulen < istenen) {
      const gercek = await yuvarlamaDisi(db, y, { ...s, hedefStatuId: null }, istenen - dusulen, planSayilani(plan));
      const eksik = gercek - await mirastaKabulEdilen(db, y, { ...s, hedefStatuId: null }, gercek, dusulen);
      if (eksik > 0n) {
        if (await elleEksiyeDus(db, y, s.malzemeId, s.statuId, eksik, 'uretime_sarf', s.statuId === null)) pay(hedefPay, null, eksik);
        else await eksikGirdiReddi(db, y, s.malzemeId, s.statuId, eksik, s.statuId === null);
      }
    }
  }
  const tam = plan.cevirme;
  const c = tam === null ? null : { ...tam, miktar: tam.miktar - await mahsup({ malzemeId: tam.malzemeId, statuId: tam.kaynakStatuId, miktar: tam.miktar, tasinan: true }) };
  if (c !== null && c.miktar > 0n) {
    let cevrilen = 0n;
    // Kalite döngüde birikir: şartlı satır önce çevrilirse arkasındaki serbest parça da şartlı olur.
    const secilen = await uretimKaynaklariSec(db, y, c.malzemeId, c.kaynakStatuId, c.miktar, c.tasinan === true, mirasKabulu(db, y, { ...c, statuId: c.kaynakStatuId }));
    for (const a of [...secilen].sort((x, z) => kaliteSirasi(x.kaliteDurumu, z.kaliteDurumu))) {
      const anahtar = { malzemeId: c.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: c.kaynakStatuId, kaliteDurumu: a.kaliteDurumu };
      await siraliKilitle(db, anahtar);
      await kilitliYeter(db, anahtar, gorunenMiktar(a));
      await kilitliPayYeter(db, y, c.malzemeId, c.kaynakStatuId, a);
      giren = await statuTasi(db, y.kisiId, {
        malzemeId: c.malzemeId, partiId: a.partiId, kaynakKonumId: a.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId,
        kaynakKalite: a.kaliteDurumu, hedefKalite: enKotuKalite(kalite, a.kaliteDurumu), miktar: a.miktar, aciklama: y.aciklama, uretimEmriId: y.uretimEmriId,
        ...(a.ortulu === undefined ? {} : { eksiden: false }),
      });
      kalite = enKotuKalite(kalite, a.kaliteDurumu);
      if (a.partiId === null && c.kaynakStatuId !== null) y.lotsuzDusen?.add(c.malzemeId);
      pay(cevirmePayi, a.partiId, a.miktar);
      cevrilen += a.miktar;
    }
    // Kart 3340: istasyonda yetmeyen parça eksiden çevrilmez; sayım yazılmaz. Elle girişte Uyarıyla geç'te (4275 D2c) ve terminalde
    // Uyarır'da (4390) hammadde ya da önceki adımın parçası, bütün adaylar (öncülün istasyonu dahil) düşüldükten sonra kalan kadar,
    // istasyonda kendi statüsünde partisiz eksiden çevrilir.
    const gercek = await yuvarlamaDisi(db, y, { ...c, statuId: c.kaynakStatuId }, c.miktar - cevrilen, planSayilani(plan));
    const eksik = gercek - await mirastaKabulEdilen(db, y, { ...c, statuId: c.kaynakStatuId }, gercek, cevrilen);
    if (eksik > 0n && await eksikGirdiyiGec(db, y, c.malzemeId, c.kaynakStatuId, eksik, c.tasinan !== true, 'sayim')) {
      giren = await statuTasi(db, y.kisiId, {
        malzemeId: c.malzemeId, partiId: null, kaynakKonumId: y.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId,
        kaynakKalite: 'serbest', hedefKalite: kalite, miktar: eksik, aciklama: y.aciklama, uretimEmriId: y.uretimEmriId, eksiden: true,
      });
      pay(cevirmePayi, null, eksik);
    } else if (eksik > 0n) await eksikGirdiReddi(db, y, c.malzemeId, c.kaynakStatuId, eksik, c.tasinan !== true);
  }
  if (plan.giris !== null) {
    const malzemeId = plan.giris.malzemeId ?? y.malzemeId;
    // Parça taşınan malzemenin kartıyla ilerler (4706): çok harcanan yan malzeme (vida, burç) parçayı kendi kartına çekmez.
    const hedef = await girisKarti(db, y, [cevirmePayi, tasinanPayi].find((m) => m.size > 0) ?? sarfPayi);
    if (hedef.not !== null && await operatorUyarisiAcik(db, 'parca-baska-kart')) y.uyarilar?.add(`Parça ${hedef.not.charAt(0).toLocaleUpperCase('tr')}${hedef.not.slice(1)} kartına girdi; yeni kartı ve malzemeyi teslim alın.`);
    const partiId = await uretimPartisi(db, { malzemeId, uretimEmriId: y.uretimEmriId, refakatPartisiId: hedef.id, kisiId: y.kisiId });
    const statuId = plan.giris.statuId ?? null;
    giren = await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId, miktar: bindenMetin(plan.giris.miktar), kisiId: y.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: y.konumId, hedefStatuId: statuId,
      hedefKaliteDurumu: kalite, girisKaynagi: 'uretim', uretimEmriId: y.uretimEmriId, aciklama: hedef.not === null ? y.aciklama : `${y.aciklama} · ${hedef.not}`.slice(0, 200),
    }));
    await bakiyeDegistir(db, { malzemeId, konumId: y.konumId, partiId, statuId, kaliteDurumu: kalite, fark: plan.giris.miktar });
    // Statüye giren ürün ve ara adımın çıktı kartı (3320 a), statüye çevrilen parça gibi emre ayrılır: sonraki adım onu kendi rezervesinden
    // alır, ara parça başka emre ya da sevke gitmez.
    if (araGiris(plan.giris)) await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: plan.giris.miktar });
  }
  return giren;
}

// Ara adımın girişi: statüye giren parça ya da ara adımın çıktı kartı. Son adımda giriş emrin ürünüdür (malzemeId null), ayrılmaz.
const araGiris = (g: NonNullable<UretimAdimPlani['giris']>): boolean => (g.statuId ?? null) !== null || g.malzemeId !== null;

// 4620 D7b (KURGU 19; Risk D7b koşul 1-4): sarf edilen parti başka bir üretim lotunun (alt parça, YM) ise o lot sayımın lotuna
// (montaj lotu) tüketimle bağlanır; bağ sarf hareketiyle aynı işlemde yazılır, satır başına tek hareket. Lotun kendi partisi, lotsuz
// parti ve lotsuz sayım bağ yazmaz. Kartsız sayımın lotu D7a'nın seçtiğidir (en eski + iz dahil).
async function tuketimSoyu(db: Db, y: UretimYazimi, partiId: number | null, miktar: bigint, sarfId: number): Promise<void> {
  if (partiId === null || y.kart?.id == null) return;
  const altId = y.kart.id;
  const ustId = (await sorgular.partiLotlari(db, [partiId])).get(partiId);
  if (ustId === undefined || ustId === altId) return;
  if ((await sorgular.refakatPartisiBul(db, altId))?.uretimLotNo == null) return;
  await sorgular.tuketimSoyuYaz(db, { ustId, altId, miktar: bindenMetin(miktar), kisiId: y.kisiId, hareketId: sarfId });
}

type Cevirme = { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null };
async function netCevrilen(db: Db, emirler: readonly number[], c: Cevirme): Promise<bigint> {
  let net = 0n;
  for (const uretimEmriId of emirler) {
    for (const x of await sorgular.emrinNetCevirmeleri(db, { uretimEmriId, malzemeId: c.malzemeId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId })) net += binde(x.miktar);
  }
  return net;
}
// 5152: üst emirden gelen parçanın stokta bulunmayan kadarı sağlam sayımda düşülmemiştir (mirastaKabulEdilen). Geri alınan hurdanın parçası
// onundur: girdisi tamamlanır, ürün girişine dokunulmaz. donen: geri alınan hurdanın kart başına istediği.
async function saglamiTamamla(db: Db, y: UretimYazimi, plan: UretimAdimPlani, d: MirasDuzeltmesi, donen: ReadonlyMap<number, bigint>): Promise<void> {
  const eksigi = async (k: MirasKalemi, emirler: readonly number[], cekilen: bigint): Promise<bigint> => {
    const { gereken, fazla } = await mirasHesabi(db, y, k, emirler, d);
    const gelen = donen.get(k.malzemeId) ?? 0n;
    return mirasGeriPayi(gelen < fazla ? gelen : fazla, gereken, cekilen);
  };
  const sarflar: UretimAdimPlani['sarflar'] = [];
  for (const s of plan.sarflar) {
    if (s.miras === undefined) continue;
    const cekilen = cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId));
    const miktar = await eksigi({ ...s, hedefStatuId: null }, [y.uretimEmriId], cekilen);
    if (miktar > 0n) sarflar.push({ ...s, miktar });
  }
  const c = plan.cevirme;
  const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
  const cevrilecek = c?.miras === undefined ? 0n
    : await eksigi({ ...c, statuId: c.kaynakStatuId }, emirler, await netCevrilen(db, emirler, c));
  if (sarflar.length > 0 || cevrilecek > 0n) await uretimAdiminiYaz(db, y, { sarflar, cevirme: cevrilecek > 0n ? { ...c!, miktar: cevrilecek } : null, giris: null });
}

// Adımın hâlindeki parçayı geldiği hâle çevirir; istasyonda duran kadar. azalis verilirse yola çıkmış parça denetlenir (4883). Döner: çevrilen.
async function cevirmeyiGeriAl(db: Db, y: UretimYazimi, c: Cevirme & { miktar: bigint }, azalis: (Azalis & { istenen: bigint }) | null): Promise<bigint> {
  const q = y.kalite ?? 'serbest';
  const kollar = await emrinBirlesmisKollari(db, y.uretimEmriId);
  const duran = async (): Promise<GirdiKaynagi[]> => (await sorgular.uretimGirdiKaynaklari(db, c.malzemeId, c.hedefStatuId, y.konumId, y.uretimEmriId, false, true, kollar)).filter((k) => k.konumId === y.konumId);
  // 4883: gönderim ile geri alma aynı satırları kilitler; miktar kilitten sonra okunur. Kaynak statünün partisiz satırı (emrinAcikEksiPayi) da
  // aynı sırada kilitlenir: sonra tek başına kilitlense satırları kimlik sırasıyla alan başka işlemle kilitlenme olurdu.
  await sorgular.bakiyeleriKilitle(db, [
    ...(await duran()).flatMap((k) => [c.hedefStatuId, c.kaynakStatuId].map((statuId) => ({ malzemeId: c.malzemeId, konumId: y.konumId, partiId: k.partiId, statuId, kaliteDurumu: k.kaliteDurumu }))),
    { malzemeId: c.malzemeId, konumId: y.konumId, partiId: null, statuId: c.kaynakStatuId, kaliteDurumu: 'serbest' },
  ]);
  const satirlar = await duran();
  const kendi = azalis === null ? null : await ayrilanParcaDenetimi(db, y, { ...c, miktar: azalis.istenen }, azalis, satirlar, kollar);
  const eksiPayi = await emrinAcikEksiPayi(db, y, c);
  const istasyonda = geriAlmaAdaylari(kendi === null ? satirlar : [...satirlar].sort((a, b) => Number(kendi.partiler.has(b.partiId)) - Number(kendi.partiler.has(a.partiId))), y.kart).sort((a, b) => Number(b.kaliteDurumu === q) - Number(a.kaliteDurumu === q));
  let eksiKalan = eksiPayi;
  const sinirlar = kendi === null ? [] : await geriCevirmePaylari(db, { malzemeId: c.malzemeId, konumId: y.konumId, statuId: c.hedefStatuId }, y.uretimEmriId, istasyonda);
  // Okutulan kartın lotundaki kendi parçası, sayımın kalitesindeki başka lottan öndedir.
  const kartinki = (k: GirdiKaynagi): number => Number((y.kart?.once ?? y.kart?.partiler ?? []).includes(k.partiId ?? 0));
  const paylar = { sira: [...istasyonda].sort((a, b) => kartinki(b) - kartinki(a)), sinirlar };
  const donenler = eksiOnceGeriCevir(istasyonda, kendi !== null && kendi.pay < c.miktar ? kendi.pay : c.miktar, eksiPayi, paylar);
  if (y.kart?.yalniz === true && donenler.reduce((t, a) => t + a.miktar, 0n) < c.miktar) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
  for (const a of donenler) {
    // 1214 O-1: parça ileri çevrilmeden önceki kalitesine döner; lotsuz eksiden çevrilen serbest eksiyi kapatır.
    const ileri = await sorgular.emrinStatuCevirmeleri(db, {
      uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, konumId: y.konumId, partiId: a.partiId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId, hedefKalite: a.kaliteDurumu,
    });
    const kaliteler = geriCevirmeKaliteleri(ileri.ileri.map((h) => ({ miktar: binde(h.miktar), kaynakKalite: h.kaynakKalite })), binde(ileri.geriCevrilen), a.miktar, a.kaliteDurumu);
    for (const k of kaliteler) {
      await statuTasi(db, y.kisiId, {
        malzemeId: c.malzemeId, partiId: a.partiId, kaynakKonumId: y.konumId, hedefKonumId: y.konumId, kaynakStatuId: c.hedefStatuId, hedefStatuId: c.kaynakStatuId,
        kaynakKalite: a.kaliteDurumu, hedefKalite: k.kalite, miktar: k.miktar, aciklama: y.aciklama, uretimEmriId: y.uretimEmriId,
      });
    }
    // 4492: eksiyi kapatan pay serbeste stok getirmez; ileri çevirmede de serbest ayrılan eksiden artmamıştı. Statülüde rezerveDegistir
    // eksiyi zaten kırpar.
    const eksiden = a.partiId === null ? (a.miktar < eksiKalan ? a.miktar : eksiKalan) : 0n;
    eksiKalan -= eksiden;
    if (eksiden > 0n && c.kaynakStatuId === null) await rezerveDegistir(db, { malzemeId: c.malzemeId, statuId: null, uretimEmriId: y.uretimEmriId, fark: -eksiden });
  }
  return donenler.reduce((t, a) => t + a.miktar, 0n);
}
// İşe katılmamış kolların kararlarının (hurda, bekleyen rework) adımda istediği ve gerçek stoktan çektiği. Karar bekleyenin payı da istenir:
// kararı gelince elle verilenden düşer, dönen parçayı almaz.
async function kararlarinPayi(db: Db, y: UretimYazimi, { bekleyen, borclar }: KararBorclari, s: { malzemeId: number; statuId: number; miktar: bigint }, adet: bigint): Promise<{ cikan: bigint; cekilen: bigint }> {
  const birim = await birimi(db, y.uretimEmriId);
  let cikan = kalanSarfi(s.miktar, { onceki: bekleyen, adet }), cekilen = 0n;
  for (const { sayim, saglam, hurda } of borclar) {
    if (sayim.isEmriId === null || birim.includes(sayim.uretimEmriId)) continue;
    cikan += kalanSarfi(s.miktar, { onceki: saglam + hurda, adet });
    const cikislar = [...(await sorgular.geriAlinmamisSarflar(db, sayim.uretimEmriId, s.malzemeId)).filter((h) => h.isEmriId === sayim.isEmriId),
      ...await sorgular.geriAlinmamisHurdaCikislari(db, sayim.uretimEmriId, sayim.isEmriId, s.malzemeId, sorgular.HURDA_ACIKLAMASI)];
    cekilen += cikisToplami(cikislar.filter((h) => h.statuId === s.statuId));
  }
  return { cikan, cekilen };
}
// Azalış artışın tersidir: önce ürün girişi geri alınır (teslim edilen kilitlidir), sonra statü geri çevrilir (istasyonda kalan kadar),
// en son sarflar en yenisinden geri alınır.
// 4235: havuz hesabı olan taşınanda yalnız mahsup edilmemiş pay geri verilir (havuzGeriPayi); mahsup edilen pay için hareket yazılmamıştır.
// Döner: girdilerin kart başına geri gelen miktarı.
async function uretimAdiminiGeriAl(db: Db, y: UretimYazimi, plan: UretimAdimPlani, z: ElleZinciri | null = null, azalis: Azalis | null = null, kararlar: KararBorclari = { adet: 0n, bekleyen: 0n, borclar: [] }, kabuller: KararKabulleri = kararsiz): Promise<Map<number, bigint>> {
  const gelenler = new Map<number, bigint>();
  if (plan.giris !== null) {
    const malzemeId = plan.giris.malzemeId ?? y.malzemeId;
    const statuId = plan.giris.statuId ?? null;
    const p = sayimAzalisPlani(plan.giris.miktar, statuId, geriAlmaAdaylari(await sorgular.istasyondakiEmirBakiyeleri(db, y.konumId, malzemeId, y.uretimEmriId), y.kart), [], y.kalite);
    if (p === null) {
      if (y.kart?.yalniz === true) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
      const edilen = await sorgular.konumdanTeslimEdilen(db, y.konumId, y.uretimEmriId);
      throw dogrulama(`${bindenMetin(binde(edilen))} adet teslim edildi; sayı bunun altına düşürülemez.`, 'saglamAdet');
    }
    for (const x of p.geriAlinacaklar) await uretimGirisiniDus(db, y.kisiId, { malzemeId, konumId: y.konumId, uretimEmriId: y.uretimEmriId, ...x, aciklama: y.aciklama });
    if (araGiris(plan.giris)) await rezerveDegistir(db, { malzemeId, statuId, uretimEmriId: y.uretimEmriId, fark: -plan.giris.miktar });
  }
  const tam = plan.cevirme;
  const mahsup = planMahsubu(db, y, plan, z, 'geri');
  // 5152: üst emirden gelen parçanın stokta bulunmadığı için düşülmemiş kadarı geri de gelmez.
  const parca = y.parcaninAdimi;
  const d: MirasDuzeltmesi = {
    opNo: plan.sayim?.opNo ?? 0, isEmriId: parca === undefined ? y.isEmriId ?? null : parca.uretimEmriId === y.uretimEmriId ? parca.isEmriId : null, saglam: plan.sayim?.onceki ?? 0n, azalan: plan.sayim?.adet ?? 0n,
  };
  // Kararların payı araya girince kalan sayımın yuvarlaması bir binde oynar: artan kırıntı da döner.
  const geriPayi = (istenen: bigint, cekilen: bigint, { gereken, fazla }: { gereken: bigint; fazla: bigint }): bigint => {
    const geri = mirasGeriPayi(istenen, cekilen, gereken, fazla);
    return kabuller.kullanilan.size > 0 && cekilen - gereken === geri + 1n ? geri + 1n : geri;
  };
  const cevirmeTabani = async (t: NonNullable<UretimAdimPlani['cevirme']>): Promise<bigint> => {
    if (t.miras !== undefined) return 0n;
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    return enAzGeriPayi(t.miktar, await netCevrilen(db, emirler, t), kalanSarfi(t.miktar, { onceki: (await kalanSayilan(db, emirler, d)).saglam, adet: d.azalan }));
  };
  const c = tam === null ? null : { ...tam, miktar: tam.miktar - await mahsup({ malzemeId: tam.malzemeId, statuId: tam.kaynakStatuId, miktar: tam.miktar, tasinan: true, enCok: tam.miktar - await cevirmeTabani(tam) }) };
  if (c?.miras !== undefined && c.miktar > 0n) {
    const emirler = [y.uretimEmriId, ...await emrinBirlesmisKollari(db, y.uretimEmriId)];
    const hesap = await mirasHesabi(db, y, { ...c, statuId: c.kaynakStatuId }, emirler, d, kabuller);
    c.miktar = geriPayi(c.miktar, await netCevrilen(db, emirler, c), hesap);
  }
  const kalanIstegi = async (miktar: bigint): Promise<bigint> => {
    const { saglam, hurda } = await kalanSayilan(db, [y.uretimEmriId], d);
    return kalanSarfi(miktar, { onceki: saglam + hurda, adet: d.azalan });
  };
  let donen = 0n;
  if (c !== null && c.miktar > 0n) {
    donen = await cevirmeyiGeriAl(db, y, c, azalis === null ? null : { ...azalis, istenen: tam!.miktar });
    if (z?.malzemeId === c.malzemeId) donen += await otekiSayiminEksisiniGeriAl(db, y, zincirinYeri(z, c.kaynakStatuId, await kalanIstegi(tam!.miktar)), c.miktar - donen);
    if (donen > 0n) gelenler.set(c.malzemeId, donen);
  }
  if (c !== null && c.miras === undefined && z === null && y.isEmriId != null) {
    const yer = { malzemeId: c.malzemeId, havuz: c.kaynakStatuId, hedef: c.hedefStatuId, aile: await birimi(db, y.uretimEmriId), gereken: await kalanIstegi(tam!.miktar) };
    gelenler.set(c.malzemeId, donen + await bosaCikaniGeriAl(db, y, yer, y.isEmriId, tam!.miktar - donen));
  }
  const istekler: DalGeriIstegi[] = [];
  for (const s of plan.sarflar) {
    const enAz = s.miras !== undefined || plan.sayim === undefined ? 0n
      : enAzGeriPayi(s.miktar, cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId && h.isEmriId === y.isEmriId)), kalanSarfi(s.miktar, plan.sayim));
    const geri = s.miktar - await mahsup({ ...s, enCok: s.miktar - enAz });
    if (plan.sayim?.dalli === true) {
      const gereken = kalanSarfi(s.miktar, plan.sayim);
      if (s.miras === undefined || geri <= 0n) { istekler.push({ malzemeId: s.malzemeId, statuId: s.statuId, miktar: geri, gereken }); continue; }
      const cekilen = cikisToplami((await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, s.malzemeId)).filter((h) => h.statuId === s.statuId));
      const hesap = await mirasHesabi(db, y, { ...s, hedefStatuId: null }, [y.uretimEmriId], d, kabuller);
      istekler.push({
        malzemeId: s.malzemeId, statuId: s.statuId, miktar: geri, gereken: gereken > hesap.gereken ? gereken : hesap.gereken, enCok: geriPayi(geri, cekilen, hesap),
      });
      continue;
    }
    if (geri <= 0n) continue;
    const alinan = await sarfiGeriAl(db, y, s.malzemeId, geri);
    if (s.tasinan === true && z?.malzemeId === s.malzemeId) await otekiSayiminEksisiniGeriAl(db, y, zincirinYeri(z, s.statuId, await kalanIstegi(s.miktar)), geri - alinan);
  }
  for (const [malzemeId, geri] of await dalParcalariniGeriAl(db, y, istekler, (m) => sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, m), 'uretime_sarf')) gelenler.set(malzemeId, (gelenler.get(malzemeId) ?? 0n) + geri);
  // Elle verilen dallı işte: geri alınan boşa çıkardıysa, gerçek stoktan çekilenin havuzu aşanı döner. Hatalının kararı da aynı havuzdandır.
  const sayim = plan.sayim;
  if (sayim?.dalli === true && y.isEmriId != null && parca === undefined) for (const s of plan.sarflar) {
    if (s.tasinan !== true || s.miras !== undefined || s.statuId === null) continue;
    const asan = await havuzdaAsan(db, y.uretimEmriId, y.malzemeId, { uretimEmriId: y.uretimEmriId, opNo: sayim.opNo, saglam: sayim.onceki }, s.malzemeId, s.statuId, await kararlarinPayi(db, y, kararlar, { ...s, statuId: s.statuId }, sayim.adet));
    const kalan = s.miktar - (gelenler.get(s.malzemeId) ?? 0n);
    if (asan === null || asan <= 5n || kalan <= 0n) continue;
    const yer: GeriYeri = { malzemeId: s.malzemeId, havuz: s.statuId, hedef: 'tuketim', aile: await birimi(db, y.uretimEmriId), gereken: 0n, asan: () => Promise.resolve(asan) };
    gelenler.set(s.malzemeId, (gelenler.get(s.malzemeId) ?? 0n) + await bosaCikaniGeriAl(db, y, yer, y.isEmriId, kalan));
  }
  await mirasFazlasiniKapat(db, y, plan, d, kabuller);
  return gelenler;
}

// 4883: sağlam sayı, adımdan geçip istasyondan ayrılmış parçanın altına indirilemez (son adımın "teslim edildi" kuralı ara adımda da). Stoğa hiç
// yansımamış sayım engel olmaz. Döner: emrin bu istasyonda duran payı (geri çevirme onu aşmaz) ve payı olan partiler (önce onlardan).
interface Azalis { adet: bigint; kalan: bigint; durdurmaz: boolean }
async function ayrilanParcaDenetimi(
  db: Db, y: UretimYazimi, c: { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null; miktar: bigint }, azalis: Azalis,
  duran: readonly GirdiKaynagi[], kollar: readonly number[],
): Promise<{ pay: bigint; partiler: Set<number | null> }> {
  const paylar = await sorgular.statudekiEmirPaylari(db, { malzemeId: c.malzemeId, konumId: y.konumId, statuId: c.hedefStatuId });
  const emirler = [y.uretimEmriId, ...kollar];
  const yer = {
    emirler, paylar: [...await paylaraBol(db, paylar.map((p) => ({ uretimEmriId: p.uretimEmriId, net: p.miktar })))].map(([uretimEmriId, miktar]) => ({ uretimEmriId, miktar })),
    duran: duran.reduce((t, k) => t + (binde(k.serbest) > 0n ? binde(k.serbest) : 0n), 0n),
  };
  const s = ayrilanSiniri({
    ...yer,
    cevrilen: (await sorgular.emrinNetCevirmeleri(db, { uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId }))
      .map((x) => ({ burada: x.konumId === y.konumId, miktar: binde(x.miktar) })),
    istenen: c.miktar, azalis,
  });
  if (s !== null) {
    const opNo = y.isEmriId == null ? null : (await isEmriOzeti(db, y.isEmriId))?.opNo ?? null;
    if (!azalis.durdurmaz) throw dogrulama(ayrilanEngeli(opNo, s), 'saglamAdet');
    y.uyarilar?.add(ayrilanUyarisi(opNo, s));
  }
  return { pay: konumdakiPay(yer), partiler: new Set(paylar.filter((p) => emirler.includes(p.uretimEmriId)).flatMap((p) => p.partiler)) };
}

// 4492: emrin bu istasyonda kaynak statüden adım statüsüne onaylı eksiyle çevirdiği ve kaynak statüde hâlâ açık eksi olan pay. Kaynak
// statünün partisiz satırı okumadan önce kilitlenir (Risk U3): aynı yerde iki eşzamanlı düzeltme (başka emirden de) aynı eksiyi iki kez kapatmaz.
async function emrinAcikEksiPayi(db: Db, y: UretimYazimi, c: { malzemeId: number; kaynakStatuId: number | null; hedefStatuId: number | null }): Promise<bigint> {
  const acik = await lotsuzAcik(db, c.malzemeId, { konumId: y.konumId, statuId: c.kaynakStatuId, kaliteDurumu: 'serbest' }, await bolunmeAilesi(db, y.uretimEmriId));
  if (acik <= 0n) return 0n;
  const net = binde(await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: y.uretimEmriId, malzemeId: c.malzemeId, konumId: y.konumId, kaynakStatuId: c.kaynakStatuId, hedefStatuId: c.hedefStatuId }));
  return net < acik ? net : acik;
}

// Statüdeki malzeme statüye geçiren emre ayrılır (rezerve). Ayrılan konumdan bağımsızdır; yalnız açık emrinki sayılır: emir kapanınca
// ya da iptal edilince ayrılanı kendiliğinden kalkar.
export async function acikRezerveler(db: Db, malzemeId: number, statuId: number | null): Promise<Map<number, bigint>> {
  const satirlar = (await sorgular.rezerveler(db, [malzemeId])).filter((r) => r.statuId === statuId);
  const durumlar = await emirDurumlari(db, satirlar.map((r) => r.uretimEmriId));
  const acik = satirlar.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  return new Map(acik.map((r) => [r.uretimEmriId, binde(r.miktar)]));
}
// Emrin statüdeki henüz sayılmamış parçası (yoldaki dahil): sayım ayrılandan düşer. Red ve karar bekleyen parça sayılmaz.
async function kalanAyrilan(db: Db, malzemeId: number, statuId: number, uretimEmriId: number): Promise<bigint> {
  const m = (await acikRezerveler(db, malzemeId, statuId)).get(uretimEmriId);
  if (m === undefined) return 0n;
  return (await kullanilabilirRezervler(db, [{ malzemeId, statuId, uretimEmriId, miktar: bindenMetin(m) }])).reduce((t, r) => t + binde(r.miktar), 0n);
}
// Emrin bu statüden (null: serbest stoktan) kullanabileceği: toplamdan başka açık emirlere ayrılan düşülür. Emir verilmezse bütün ayrılan
// düşülür.
export async function kullanilabilirStatu(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, istenen: bigint): Promise<bigint> {
  const toplam = binde(await sorgular.statuToplami(db, malzemeId, statuId));
  const digerleri = [...await acikRezerveler(db, malzemeId, statuId)].filter(([emir]) => emir !== uretimEmriId);
  const sinir = rezerveSiniri(toplam, digerleri.reduce((t, [, m]) => t + m, 0n), istenen);
  if (sinir >= istenen || digerleri.length === 0) return sinir;
  if (statuId === null) {
    // 5031: sevkiyat alanı statüsüz toplama girmez; işin orada duran parçası ayrılanında kalırsa öteki işlerin hakkından düşerdi.
    const alanda = await sorgular.sevkiyatAlanindakiler(db, malzemeId, digerleri.map(([emir]) => emir));
    return rezerveSiniri(toplam, digerleri.reduce((t, [emir, m]) => { const a = binde(alanda.get(emir) ?? '0'); return t + (a < m ? m - a : 0n); }, 0n), istenen);
  }
  // Başka emirlerin kullanılamayan parçası yalnız sınır yetmediğinde okunur (4823).
  const kalan = await kullanilabilirRezervler(db, digerleri.map(([emir, m]) => ({ malzemeId, statuId, uretimEmriId: emir, miktar: bindenMetin(m) })));
  return rezerveSiniri(toplam, kalan.reduce((t, r) => t + binde(r.miktar), 0n), istenen);
}
// 5059: işin hakkı kendi payından (taban) az olmaz: hâlin toplamı başka işin eksisi kadar azdır, o eksi bu işe ayrılmış ve gerçekten duran parçayı
// elinden almaz. Taban yalnız sınır yetmediğinde okunur.
async function emrinHakki(db: Db, malzemeId: number, statuId: number, uretimEmriId: number, istenen: bigint, taban: () => Promise<bigint>): Promise<bigint> {
  const sinir = await kullanilabilirStatu(db, malzemeId, statuId, uretimEmriId, istenen);
  if (sinir >= istenen) return sinir;
  const pay = await taban();
  const hak = pay < istenen ? pay : istenen;
  return hak > sinir ? hak : sinir;
}
// Rezerve, kaldırılmadıkça o emrindir: başka emre kullanım, teslim ya da emirsiz çıkış yalnız ayrılmamış kısımdan olur. Yer değiştiren
// teslim (emirsiz) ayrılanı bozmaz; ayrılan konumdan bağımsızdır.
// 4822: yerDegistirir (gönderme, çekme): emrin teslim almadan saydığı parça hem toplamdan hem ayrılandan düşmüştür ama kaynakta durur. Emir,
// sepetin o satırda gösterdiği payı kadar onu taşıyabilir; satırdaki öteki emirlerin payı yine korunur. Kapanmış emrin sınırı gönderilen satırdadır (4979).
// Sarfta sınır değişmez. İki sınır ayrı iştir: emrinHakki başka işin eksisi yüzünden kesilen payı geri verir (5059), yerdekiPayiniAsmasin satırda
// başka işe ayrılmış parçayı korur (5051). payiOkundu: çağıran satırdaki payı kendisi sınırlar (5051).
// alinan: satırı kişinin değil işlemin seçtiği çıkış; o satırda başka işin artanı korunur (4985).
// İşlenmiş parçayı bir işin adıyla çıkaran çağrı kaynağını yazmadan derlenmez: kaynaksız çağrıda artan denetimi atlanırdı.
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: null, uretimEmriId: number | null, miktar: bigint): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: null, miktar: bigint): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, miktar: bigint, g: { yerDegistirir: KaynakSatiri; payiOkundu?: true } | { alinan: KaynakSatiri }): Promise<void>;
export async function rezerveyiAsmasin(db: Db, malzemeId: number, statuId: number | null, uretimEmriId: number | null, miktar: bigint, g: { yerDegistirir?: KaynakSatiri; payiOkundu?: true; alinan?: KaynakSatiri } = {}): Promise<void> {
  // Denetim #35: aynı malzemenin iki eşzamanlı düşümü ayrılmamış miktarı birlikte okuyup ayrılanı yiyemez; ikinci, ilk işlem bitince okur.
  await sorgular.rezerveKilidi(db, malzemeId);
  const kapali = g.yerDegistirir ? await kapaliIsSiniri(db, malzemeId, statuId, uretimEmriId, g.yerDegistirir) : null;
  if (kapali !== null) {
    if (miktar > kapali.pay) throw dogrulama(kapaliIsIletisi(kapali.durum, kapali.pay), 'miktar');
    return;
  }
  const satir = g.yerDegistirir ?? g.alinan;
  if (satir && statuId !== null && uretimEmriId !== null) {
    const { konumId, partiId, kalite } = satir;
    await artaniAsmasin(db, { malzemeId, statuId, konumId, partiId, kaliteDurumu: kalite }, uretimEmriId, miktar);
  }
  // Başka emre ayrılan yoksa sınır stok yeterliliğidir (onaylı eksi düşüm dahil), rezerve değil.
  if (![...(await acikRezerveler(db, malzemeId, statuId))].some(([emir, m]) => emir !== uretimEmriId && m > 0n)) return;
  const yer = g.yerDegistirir;
  const kullanilabilir = yer && statuId !== null && uretimEmriId !== null
    ? await emrinHakki(db, malzemeId, statuId, uretimEmriId, miktar, async () => {
      const pay = await emrinSatirPayi(db, malzemeId, statuId, uretimEmriId, yer);
      if (pay >= miktar || yer.partiId !== null || yer.kalite !== 'serbest') return pay;
      const ortulu = await emrinOrtuluPayi(db, { malzemeId, konumId: yer.konumId, statuId }, uretimEmriId);
      return ortulu > pay ? ortulu : pay;
    }) : await kullanilabilirStatu(db, malzemeId, statuId, uretimEmriId, miktar);
  const kendiParcasiMi = async (): Promise<boolean> => yer?.kalite === 'serbest' && statuId !== null && uretimEmriId !== null
    && miktar <= await biraktigiPay(db, { malzemeId, statuId, konumId: yer.konumId, partiId: yer.partiId }, uretimEmriId);
  if (kullanilabilir < miktar && !await kendiParcasiMi()) {
    const hal = statuId === null ? 'Serbest stokta' : 'Bu statüde';
    throw dogrulama(`${hal} ${uretimEmriId === null ? 'emirlere' : 'başka emirlere'} ayrılmamış ${bindenMetin(kullanilabilir)} var; fazlası rezerveli; rezerveyi Stok Merkezi'nde müdür kaldırır.`, 'miktar');
  }
  if (g.payiOkundu !== true && g.yerDegistirir?.kalite === 'serbest' && statuId !== null && uretimEmriId !== null) {
    await yerdekiPayiniAsmasin(db, { malzemeId, statuId, uretimEmriId, miktar, konumId: g.yerDegistirir.konumId, partiId: g.yerDegistirir.partiId }, kendiParcasiMi);
  }
}
export async function rezerveDegistir(db: Db, d: { malzemeId: number; statuId: number | null; uretimEmriId: number | null | undefined; fark: bigint }): Promise<void> {
  if (d.uretimEmriId === undefined || d.uretimEmriId === null || d.fark === 0n) return;
  const r = { malzemeId: d.malzemeId, statuId: d.statuId, uretimEmriId: d.uretimEmriId, miktar: bindenMetin(d.fark < 0n ? -d.fark : d.fark) };
  if (d.fark <= 0n) { await sorgular.rezerveAzalt(db, r); return; }
  await sorgular.rezerveArtir(db, r);
  if (d.statuId === null) return;
  // 4275 D2c: elle girişin eksisi ayrılanı sıfırın altına indiremez (kısıt); statüye sonra giren (geç sayım, geri çevirme) önce eksiyi
  // kapatır. Emir o statüden onaylı eksiyle çektiyse ayrılan statünün toplamını aşan kadar (bu artıştan çok değil) ayrılmaz; yoksa eksi
  // kapandığında emrin zincirinde olmayan miktar kalırdı.
  const e = await sorgular.eksiliStatuAyrilani(db, d.malzemeId, d.statuId, d.uretimEmriId);
  if (e === null) return;
  const toplam = binde(e.toplam);
  const fazla = binde(e.ayrilan) - (toplam > 0n ? toplam : 0n);
  const kes = fazla < d.fark ? fazla : d.fark;
  if (kes > 0n) await sorgular.rezerveAzalt(db, { ...r, miktar: bindenMetin(kes) });
}

// ---- Emir açılışında ve mal kabulde serbest stoktan ayırma (kullanıcı kararı 2026-10-15) ----------------------------------------
// Emrin bekleyeni verilen.ts hamBekleyenler'dedir. Yalnız açılışta "Stoktan rezerve et" denen açık emir bekler.
// Kabulde bekleyen, malzemenin ayırma kilidi alındıktan sonra okunur: aynı anda iki kabul aynı işe iki kez ayırmasın.
async function serbesttenAyir(db: Db, kisiId: number, uretimEmriId: number, malzemeId: number, istenen: bigint, neden: string, fis?: RezerveFisi): Promise<bigint> {
  await sorgular.rezerveKilidi(db, malzemeId);
  const bos = await kullanilabilirStatu(db, malzemeId, null, null, istenen);
  const miktar = bos < istenen ? bos : istenen;
  if (miktar <= 0n) return 0n;
  const belgeNo = fis === undefined ? null : await fis.no();
  await sorgular.rezerveArtir(db, { malzemeId, statuId: null, uretimEmriId, miktar: bindenMetin(miktar) });
  await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId: null, uretimEmriId, tur: 'ayir', miktar: bindenMetin(miktar), neden, kisiId, belgeNo });
  fis?.satirlar.push({ uretimEmriId, malzemeId, miktar: bindenMetin(miktar) });
  return miktar;
}
// 4638 (karar 4638 a, madde 6): mal kabulün emre ayırması Rezerve fişidir. Numara ilk ayırmada bir kez alınır; ayırma yoksa numara
// harcanmaz. Fiş stok miktarını değiştirmez, Logo'ya gitmez (3179 a'nın özü).
export interface RezerveFisi { no: () => Promise<string>; satirlar: { uretimEmriId: number; malzemeId: number; miktar: string }[] }
export function rezerveFisiAc(db: Db): RezerveFisi {
  let no: Promise<string> | null = null;
  return { satirlar: [], no: () => (no ??= numaraAl(db, 'stok.rezerve-fisi-no', { varMi: (x) => sorgular.rezerveFisNoVarMi(db, x) })) };
}
async function emreRezerveEt(db: Db, kisiId: number, uretimEmriId: number): Promise<void> {
  // Kilitler malzeme sırasıyla alınır: iki işlem aynı malzemeleri ters sırada kilitleyip birbirini beklemez.
  // Emir bu işlemde açıldı, başkası henüz görmez: bekleyeni kilitten önce okunabilir.
  for (const [malzemeId, l] of [...await hamBekleyenler(db, [uretimEmriId])].sort(([a], [b]) => a - b)) {
    await serbesttenAyir(db, kisiId, uretimEmriId, malzemeId, l.get(uretimEmriId) ?? 0n, 'Emir açılışı');
  }
}
// Bekleyen emirler sırası: önce talepte seçilen emir, sonra öncelik (1 acil), termin (boş en sonda), açılış (kimlik sırası). Hariç: talepte
// rezerve işareti kaldırılan emir bu sıraya girmez (4680); açılıştaki isteği durur, sonraki kabulde yine bekler.
export async function bekleyenEmirler(db: Db, malzemeId: number, onde: ReadonlySet<number> = new Set(), haric: ReadonlySet<number> = new Set()): Promise<{ uretimEmriId: number; emirNo: string; bekleyen: bigint }[]> {
  const adaylar: { uretimEmriId: number; emirNo: string; bekleyen: bigint; oncelik: number; teslim: string | null }[] = [];
  // Talepte seçilen emir, açılışta rezerve istemese de bu malzemeyi bekler: alım onun için yapıldı.
  const ozetler = await uretimEmriOzetleri(db, [...await sorgular.rezerveIsteyenEmirler(db), ...onde].filter((id) => !haric.has(id)));
  const acik = [...ozetler.values()].filter((e) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(e.durum));
  const bekleyenler = (await hamBekleyenler(db, acik.map((e) => e.id), malzemeId)).get(malzemeId);
  for (const e of acik) {
    const bekleyen = bekleyenler?.get(e.id);
    if (bekleyen !== undefined) adaylar.push({ uretimEmriId: e.id, emirNo: e.emirNo, bekleyen, oncelik: e.oncelik, teslim: e.teslim });
  }
  return adaylar.sort((a, b) => Number(onde.has(b.uretimEmriId)) - Number(onde.has(a.uretimEmriId)) || a.oncelik - b.oncelik
    || (a.teslim ?? '9999-12-31').localeCompare(b.teslim ?? '9999-12-31') || a.uretimEmriId - b.uretimEmriId);
}
export async function bekleyenlereDagit(db: Db, kisiId: number, malzemeIdler: readonly number[], secim: RezerveSecimi = rezerveSecimi([]), fis?: RezerveFisi): Promise<void> {
  const malzemeler = [...new Set(malzemeIdler)].sort((a, b) => a - b);
  // Sayım ve dağıtma önce emri, sonra malzemenin ayırma kilidini alır; ayırma satırı da emri yabancı anahtarla kilitler. Bekleyen emirler bütün
  // malzemeler için baştan kilitlenir, yoksa ikisi birbirini beklerdi. Bekleyenler kilitten sonra yeniden okunur.
  const bekleyenler: number[] = [];
  for (const malzemeId of malzemeler) bekleyenler.push(...(await bekleyenEmirler(db, malzemeId, secim.onde.get(malzemeId), secim.haric.get(malzemeId))).map((e) => e.uretimEmriId));
  await ustleriyleStoktanOnceKilitle(db, [...new Set(bekleyenler)]);
  for (const malzemeId of malzemeler) {
    await sorgular.rezerveKilidi(db, malzemeId);
    for (const e of await bekleyenEmirler(db, malzemeId, secim.onde.get(malzemeId), secim.haric.get(malzemeId))) {
      if ((await serbesttenAyir(db, kisiId, e.uretimEmriId, malzemeId, e.bekleyen, 'Mal kabul', fis)) < e.bekleyen) break;
    }
  }
}
// 4309 D2 (Risk r1): kesilen alt parça emrinin çıktısı önce beslediği emre ayrılır; o emir açılışta rezerve istemese de. Yalnız onun
// bekleyeni kadar ve yalnız bu girişin miktarı kadar ayrılır (3977 b: depodaki başka serbest parça kendiliğinden seçilmez); fazlası
// serbest kalır. Üretimden giriş öteki bekleyen emirlere dağıtılmaz (bugünkü gibi).
async function bolunmeAltlari(db: Db, emirId: number): Promise<Set<number>> {
  const aile = await bolunmeAileleri(db, [emirId], true);
  const altlar = new Set([emirId]);
  // Aile kimlik sırasıyla gelir ve bölünen her zaman bölündüğünden sonra açılmıştır.
  for (const u of aile) if (u.ustId !== null && altlar.has(u.ustId)) altlar.add(u.id);
  return altlar;
}
async function besledigiEmreAyir(db: Db, kisiId: number, besledigiEmirId: number | null, malzemeId: number, giris: bigint): Promise<void> {
  if (besledigiEmirId === null || giris <= 0n) return;
  await sorgular.rezerveKilidi(db, malzemeId);
  // 5028: beslenen emir bölünmüşse ihtiyaç kolunda ya da partilerindedir; önce kendisine, sonra onlara eksiği kadar.
  const hedefler = await bolunmeAltlari(db, besledigiEmirId);
  let kalan = giris;
  for (const e of (await bekleyenEmirler(db, malzemeId, hedefler)).filter((x) => hedefler.has(x.uretimEmriId)).sort((x, y) => Number(y.uretimEmriId === besledigiEmirId) - Number(x.uretimEmriId === besledigiEmirId))) {
    if (kalan <= 0n) return;
    kalan -= await serbesttenAyir(db, kisiId, e.uretimEmriId, malzemeId, kalan < e.bekleyen ? kalan : e.bekleyen, 'Alt parça emri');
  }
}
// Emir açıldı olayı (sunucu/kablolama.ts bağlar).
export async function emirAcildiYansit(db: Db, olay: { uretimEmriId: number; kisiId: number; stoktanRezerve: boolean }): Promise<void> {
  // Emrin sarf, üretimden giriş ve fire fişi emirle birlikte boş açılır (294 c).
  await sorgular.emirFisleriniAc(db, olay.uretimEmriId);
  if (!olay.stoktanRezerve) return;
  await sorgular.emirRezerveIstegiYaz(db, olay.uretimEmriId, olay.kisiId);
  await emreRezerveEt(db, olay.kisiId, olay.uretimEmriId);
}


export async function rezerveListesi(db: Db, malzemeId: number): Promise<RezervelerCevabi> {
  const satirlar = await sorgular.rezerveler(db, [malzemeId]);
  const durumlar = await emirDurumlari(db, satirlar.map((r) => r.uretimEmriId));
  const acik = satirlar.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  const nolar = await emirNolari(db, acik.map((r) => r.uretimEmriId));
  return { rezerveler: acik.map((r) => ({ statuId: r.statuId, uretimEmriId: r.uretimEmriId, emirNo: nolar.get(r.uretimEmriId) ?? null, miktar: r.miktar })) };
}

// 2547 a (B-2482-12): statüde durup açık hiçbir emre ayrılmamış stok. Rezervesi kaldırılan ya da emri kapanan statülü malzeme buradadır;
// sahipsizini aynı ürün ve OP'nin herhangi bir emri kullanır, bitmiş işten artanı başka iş yalnız onayla alır (4985). Plan bunu emir zincirinde görmez; sahte eksik olmasın diye ayrı okunur.
export async function sahipsizStatuluStoklar(db: Db): Promise<SahipsizStatuluCevabi> {
  const stoklar = await sorgular.statuluStoklar(db);
  if (stoklar.length === 0) return { satirlar: [] };
  const rezerveler = (await sorgular.rezerveler(db, [...new Set(stoklar.map((s) => s.malzemeId))])).flatMap((r) => (r.statuId === null ? [] : [{ ...r, statuId: r.statuId }]));
  const durumlar = await emirDurumlari(db, [...new Set(rezerveler.map((r) => r.uretimEmriId))]);
  const sahipsizler = sahipsizStatuluHesapla(
    stoklar.map((s) => ({ ...s, miktar: binde(s.miktar) })),
    rezerveler.map((r) => ({ malzemeId: r.malzemeId, statuId: r.statuId, miktar: binde(r.miktar), emirDurumu: durumlar.get(r.uretimEmriId) ?? null })),
  );
  const malzemeler = [...new Set(sahipsizler.map((s) => s.malzemeId))];
  const kartlar = await malzemeOzetleri(db, malzemeler);
  const izler = new Map((await sorgular.statuSonHareketleri(db, malzemeler)).map((h) => [`${String(h.malzemeId)}:${String(h.statuId)}`, h]));
  const nolar = await emirNolari(db, [...new Set([...izler.values()].flatMap((h) => (h.kaynakEmirId === null ? [] : [h.kaynakEmirId])))]);
  return {
    satirlar: sahipsizler.map((s) => {
      const iz = izler.get(`${String(s.malzemeId)}:${String(s.statuId)}`);
      const kaynakEmirId = iz?.kaynakEmirId ?? null;
      return {
        malzemeId: s.malzemeId, malzemeKod: kartlar.get(s.malzemeId)?.kod ?? null, malzemeAd: kartlar.get(s.malzemeId)?.ad ?? null, statuId: s.statuId,
        kaliteDurumu: s.kaliteDurumu, miktar: bindenMetin(s.miktar), ayrilan: bindenMetin(s.ayrilan), sahipsiz: bindenMetin(s.sahipsiz), konumlar: s.konumlar,
        kaynakEmirId, kaynakEmirNo: kaynakEmirId === null ? null : nolar.get(kaynakEmirId) ?? null, sonHareket: iz?.sonHareket ?? null,
      };
    }),
  };
}

// Elle ayırma: emir açık olmalı ve statü o emrin rotasındaki bir adımın statüsü olmalı; ayrılan, statüde kimseye ayrılmamış kadar olabilir.
export async function rezerveEt(db: Db, kisiId: number, g: RezerveEtKomutu): Promise<RezervelerCevabi> {
  const malzemeId = Number(g.malzemeId), statuId = Number(g.statuId), uretimEmriId = Number(g.uretimEmriId);
  const miktar = binde(g.miktar);
  const emir = await uretimEmriOzeti(db, uretimEmriId);
  if (!emir || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) throw dogrulama('Açık üretim emri bulunamadı.', 'uretimEmriId');
  // 4391 (Durdur): üst kayıtta ayrılan malzeme hiçbir iş tarafından tüketilmez; görünmeyen ya da partilerle çift ayrılmış rezerv kalırdı.
  if (emir.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const urun = emir.malzemeNo;
  const oplar = urun === null || adimStatusu === null ? [] : (await adimliEmirAyrintisi(db, uretimEmriId)).isEmirleri.map((i) => i.opNo);
  let rotada = false;
  for (const opNo of oplar) if ((await adimStatusu!(db, { malzemeNo: urun!, opNo, uretimEmriId })) === statuId) { rotada = true; break; }
  if (!rotada) throw dogrulama('Bu statü bu emrin rotasında yok; statü ürün ve OP\'ye aittir.', 'statuId');
  await korumali(async () => {
    await sorgular.rezerveKilidi(db, malzemeId);
    const bos = await kullanilabilirStatu(db, malzemeId, statuId, null, miktar);
    if (bos < miktar) throw dogrulama(`Statüde ayrılmamış ${bindenMetin(bos)} var; daha fazlası ayrılamaz.`, 'miktar');
    await artandanAyrilmasin(db, malzemeId, statuId, miktar, (istenen) => kullanilabilirStatu(db, malzemeId, statuId, null, istenen));
    await sorgular.rezerveArtir(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(miktar) });
    await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId, uretimEmriId, tur: 'ayir', miktar: bindenMetin(miktar), neden: null, kisiId });
  });
  return rezerveListesi(db, malzemeId);
}

// Kaldırılan malzeme statüsünü korur; aynı ürün + OP'nin başka emri kullanabilir.
export async function rezerveKaldir(db: Db, kisiId: number, g: RezerveKaldirKomutu): Promise<RezervelerCevabi> {
  const malzemeId = Number(g.malzemeId), statuId = g.statuId === null ? null : Number(g.statuId), uretimEmriId = Number(g.uretimEmriId);
  await korumali(async () => {
    await sorgular.rezerveKilidi(db, malzemeId);
    const mevcut = (await acikRezerveler(db, malzemeId, statuId)).get(uretimEmriId) ?? 0n;
    if (mevcut <= 0n) throw bulunamadi('Bu emre ayrılmış malzeme yok.');
    const miktar = g.miktar === undefined ? mevcut : binde(g.miktar);
    if (miktar > mevcut) throw dogrulama(`Bu emre ayrılan ${bindenMetin(mevcut)}; daha fazlası kaldırılamaz.`, 'miktar');
    await sorgular.rezerveAzalt(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(miktar) });
    await sorgular.rezerveKaydiYaz(db, { malzemeId, statuId, uretimEmriId, tur: 'kaldir', miktar: bindenMetin(miktar), neden: g.neden, kisiId });
  });
  return rezerveListesi(db, malzemeId);
}

// Statü değişimi, istenirse konum değişimiyle birlikte (önceki adımın çıktısı başka istasyondan alınır). Emir kimliği hareketi emre
// bağlar: Akış Süresi statüde kalışı emrin hareketlerinden okur (tedarikçi partisi emre ait değildir).
export async function statuTasi(db: Db, kisiId: number, d: {
  malzemeId: number; partiId: number | null; kaynakKonumId: number; hedefKonumId: number; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKalite?: KaliteDurumu; hedefKalite?: KaliteDurumu; miktar: bigint; aciklama: string; uretimEmriId?: number;
  // Çevrilen parça emrin orada olmayan parçasıdır: satırda başka işin parçası durduğu için bakiye yetse de eksidir.
  // false: kendi parçasıdır, satır başka işin eksisi yüzünden eksiye inse de eksi sayılmaz. Verilmezse satırın bakiyesi söyler.
  eksiden?: boolean;
}): Promise<number> {
  const kq = d.kaynakKalite ?? 'serbest', hq = d.hedefKalite ?? 'serbest';
  const kaynak = { malzemeId: d.malzemeId, konumId: d.kaynakKonumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq };
  await siraliKilitle(db, kaynak, { malzemeId: d.malzemeId, konumId: d.hedefKonumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq });
  const eksik = await kilitliEksik(db, kaynak, d.miktar);
  const id = await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId: d.partiId, partiSecimi: d.partiId === null ? null : 'kisi',
    kaynakKonumId: d.kaynakKonumId, hedefKonumId: d.hedefKonumId, kaynakStatuId: d.kaynakStatuId, hedefStatuId: d.hedefStatuId,
    kaynakKaliteDurumu: kq, hedefKaliteDurumu: hq, onayliEksi: d.eksiden ?? eksik > 0n, uretimEmriId: d.uretimEmriId ?? null, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.kaynakKonumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq, fark: -d.miktar });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.hedefKonumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq, fark: d.miktar, ilkGiris: new Date().toISOString() });
  if (d.kaynakStatuId !== d.hedefStatuId) {
    await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.kaynakStatuId, uretimEmriId: d.uretimEmriId, fark: -d.miktar });
    await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.hedefStatuId, uretimEmriId: d.uretimEmriId, fark: d.miktar });
  }
  return id;
}

// Emrin sarfı en yenisinden bütün hareket olarak geri alınır; fazlası aynı yerden yeniden sarf edilir. Geri alınacak sarf yoksa bulunan kadarı.
async function sarfiGeriAl(db: Db, y: UretimYazimi, malzemeId: number, miktar: bigint): Promise<bigint> {
  const sarflar = await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, malzemeId);
  await eksiOnceCikislariGeriAl(db, y, malzemeId, sarflar, miktar, 'uretime_sarf');
  const toplam = cikisToplami(sarflar);
  return toplam < miktar ? toplam : miktar;
}
const cikisToplami = (l: readonly { miktar: string }[]): bigint => l.reduce((t, x) => t + binde(x.miktar), 0n);
// 5106: elle verilenden karşılanan sayım stoktan bir şey çekmemiştir. Fazlası sağlam yazılıp hurdası geri alınan (ya da tersi) işte geri alınanın
// kendi hareketi yoktur; stoğa dönecek pay, fazlanın yazdığı açık eksidedir. Ürünü adımdan ayrılmış çevirme yerinde kalır.
// gereken: kalan sayımın istediği; gerçek stoktan çekilenin yalnız onu aşanı döner.
// asan: zinciri kurulamayan adımda bu aşım bütün emirlerin ortak havuzundan okunur; elle verileni öteki parti kullanmış olabilir.
interface GeriYeri extends EksiYeri { gereken: bigint; asan?: () => Promise<bigint | null> }
interface EksiYeri { malzemeId: number; havuz: number | null; hedef: number | 'tuketim' | null | undefined; aile: readonly number[] }
const zincirinYeri = (z: ElleZinciri | null, havuz: number | null | undefined, gereken: bigint): GeriYeri | null =>
  (z === null || havuz === undefined ? null : { malzemeId: z.malzemeId, havuz, hedef: z.adimlar.find((a) => a.opNo === z.opNo)?.hedef, aile: z.birim, gereken });
// Döner: geri gelen parça.
async function otekiSayiminEksisiniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri | null, miktar: bigint): Promise<bigint> {
  if (yer === null) return 0n;
  const kalan = await acikEksiyiGeriAl(db, y, yer, miktar);
  const cekilenden = await fazlaCekileniGeriAl(db, y, yer, kalan);
  if (kalan >= miktar || typeof yer.hedef !== 'number') return cekilenden;
  // Eksiye çevrilen geri gelince satır artıya geçtiyse o kadarı duran parçadır; eksiyi kapatan kadarı parça getirmez.
  const { bakiye } = await sorgular.lotsuzSatirNetleri(db, { malzemeId: yer.malzemeId, konumId: y.konumId, statuId: yer.havuz, kaliteDurumu: 'serbest', aile: yer.aile });
  const duran = binde(bakiye) - cekilenden, eksiden = miktar - kalan;
  return cekilenden + (duran <= 0n ? 0n : duran < eksiden ? duran : eksiden);
}
// Döner: açık eksisi olmayan kalan.
async function acikEksiyiGeriAl(db: Db, y: UretimYazimi, yer: EksiYeri, miktar: bigint): Promise<bigint> {
  if (miktar <= 0n) return 0n;
  const { malzemeId, havuz, hedef } = yer;
  let kalan = miktar;
  for (const e of (await sorgular.emirlerinAcikEksileri(db, { emirler: [y.uretimEmriId], malzemeId, statuId: havuz, teslimId: null })).reverse()) {
    if (e.cikis === null) continue;
    if (kalan <= 0n) return 0n;
    const al = binde(e.miktar) < kalan ? binde(e.miktar) : kalan;
    const { hareketId, neden, isEmriId, aciklama } = e.cikis;
    await cikislariGeriAl(db, { ...y, isEmriId, aciklama: aciklama ?? y.aciklama }, malzemeId, [{ id: hareketId, miktar: e.miktar, konumId: e.konumId, partiId: null, statuId: havuz, kaliteDurumu: 'serbest', onayliEksi: true }], al, neden);
    kalan -= al;
  }
  if (kalan > 0n && typeof hedef === 'number' && hedef !== havuz) kalan -= await eksiCevirmesiniGeriAl(db, y, { ...yer, hedef }, kalan);
  return kalan;
}
async function eksiCevirmesiniGeriAl(db: Db, y: UretimYazimi, { malzemeId, havuz, hedef, aile }: EksiYeri & { hedef: number }, kalan: bigint): Promise<bigint> {
  const { konumId } = y;
  await siraliKilitle(db, ...[havuz, hedef].map((statuId) => ({ malzemeId, konumId, partiId: null, statuId, kaliteDurumu: 'serbest' as const })));
  const n = await sorgular.lotsuzSatirNetleri(db, { malzemeId, konumId, statuId: hedef, kaliteDurumu: 'serbest', aile });
  const eksi = await sorgular.emrinEksiCevirmesi(db, { uretimEmriId: y.uretimEmriId, malzemeId, konumId, kaynakStatuId: havuz, hedefStatuId: hedef });
  const al = [kalan, binde(eksi), binde(n.bakiye), binde(n.kendi)].reduce((a, b) => (b < a ? b : a));
  if (al <= 0n) return 0n;
  await statuTasi(db, y.kisiId, { malzemeId, partiId: null, kaynakKonumId: konumId, hedefKonumId: konumId, kaynakStatuId: hedef, hedefStatuId: havuz, miktar: al, aciklama: y.aciklama, uretimEmriId: y.uretimEmriId });
  // Serbest ayrılan, eksiden çevrilirken artmamıştı (4492).
  if (havuz === null) await rezerveDegistir(db, { malzemeId, statuId: null, uretimEmriId: y.uretimEmriId, fark: -al });
  return al;
}
// 5174: geri alınan sayımın elle verileni boşa çıkınca onu öteki sayım kullanır; o sayımın bunun yerine gerçek stoktan çektiği geri verilir.
async function fazlaCekileniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri, istenen: bigint): Promise<bigint> {
  if (istenen <= 0n) return 0n;
  const { malzemeId, havuz, hedef } = yer;
  const asan = y.isEmriId == null ? istenen : await istegiAsan(db, y.uretimEmriId, y.isEmriId, yer);
  const kalan = asan < istenen ? asan : istenen;
  if (kalan <= 0n) return 0n;
  if (typeof hedef === 'number' && hedef !== havuz) {
    const c = { malzemeId, kaynakStatuId: havuz, hedefStatuId: hedef };
    const net = await netCevrilen(db, [y.uretimEmriId], c);
    if (net > 0n) return cevirmeyiGeriAl(db, y, { ...c, miktar: net < kalan ? net : kalan }, null);
  }
  const sarflar = (await sorgular.geriAlinmamisSarflar(db, y.uretimEmriId, malzemeId)).filter((h) => h.statuId === havuz && h.isEmriId === y.isEmriId);
  // Bölünen çıkışın yeniden yazılan kalanı kendi türünün açıklamasını taşır; sonraki geri alma çıkışı o açıklamayla bulur.
  const yeri = y.aciklama.slice(y.aciklama.indexOf(' · emir '));
  await eksiOnceCikislariGeriAl(db, { ...y, aciklama: `${SAYIM_ACIKLAMASI}${yeri}` }, malzemeId, sarflar, kalan, 'uretime_sarf');
  const donen = cikisToplami(sarflar);
  if (donen >= kalan || y.isEmriId == null) return donen < kalan ? donen : kalan;
  const hurdalar = (await sorgular.geriAlinmamisHurdaCikislari(db, y.uretimEmriId, y.isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI)).filter((h) => h.statuId === havuz);
  await eksiOnceCikislariGeriAl(db, { ...y, aciklama: `${sorgular.HURDA_ACIKLAMASI}${yeri}` }, malzemeId, hurdalar, kalan - donen, 'fire');
  const hepsi = donen + cikisToplami(hurdalar);
  return hepsi < kalan ? hepsi : kalan;
}
// Adımın stoktan çektiğinin, sayılanın istediğinden elle verilen düşülünce kalanı aşan kısmı.
async function istegiAsan(db: Db, uretimEmriId: number, isEmriId: number, { malzemeId, havuz, hedef, gereken, asan }: GeriYeri): Promise<bigint> {
  const ortak = asan === undefined ? null : await asan();
  if (ortak !== null) return ortak;
  const hurda = cikisToplami(await sorgular.geriAlinmamisHurdaCikislari(db, uretimEmriId, isEmriId, malzemeId, sorgular.HURDA_ACIKLAMASI));
  const saglam = typeof hedef === 'number' ? await netCevrilen(db, [uretimEmriId], { malzemeId, kaynakStatuId: havuz, hedefStatuId: hedef })
    : cikisToplami((await sorgular.geriAlinmamisSarflar(db, uretimEmriId, malzemeId)).filter((h) => h.statuId === havuz && h.isEmriId === isEmriId));
  return hurda + saglam - (gereken - await tasinanMahsubuOku(db, uretimEmriId, malzemeId, gereken, 0n));
}
// Elle payı zinciri kurulamayan adımda (tasinanMahsubu) geri alınan sayım elle verileni boşa çıkarmışsa, kalan sayımın isteğini aşan çekiş döner.
async function bosaCikaniGeriAl(db: Db, y: UretimYazimi, yer: GeriYeri, isEmriId: number, bosaCikan: bigint): Promise<bigint> {
  if (bosaCikan <= 0n) return 0n;
  const fazla = await istegiAsan(db, y.uretimEmriId, isEmriId, yer);
  return otekiSayiminEksisiniGeriAl(db, y, yer, fazla < bosaCikan ? fazla : bosaCikan);
}
// 5055: dalların parçası aynı karttan olabilir; her kalem önce kendi hâlindeki çıkıştan geri alınır. Kendi hâlinde yetmeyen miktar, aynı adımın
// öteki hâldeki çıkışından yalnız kalan sayımın gerektirdiğini aşan kadar tamamlanır: hâli sonradan değişen ya da karışmış yazılmış çıkış
// bütünüyle geri alınabilir, eksik düşülmüş dal ise ötekinin parçasını almaz (5019).
interface DalGeriIstegi { malzemeId: number; statuId: number | null; miktar: bigint; gereken: bigint; enCok?: bigint }
async function dalParcalariniGeriAl(
  db: Db, y: UretimYazimi, istekler: readonly DalGeriIstegi[], oku: (malzemeId: number) => Promise<sorgular.GeriAlinacakCikis[]>, neden: 'uretime_sarf' | 'fire',
): Promise<Map<number, bigint>> {
  const gelenler = new Map<number, bigint>();
  for (const malzemeId of new Set(istekler.map((i) => i.malzemeId))) {
    const kalemler = istekler.filter((i) => i.malzemeId === malzemeId);
    let eksik = 0n, gelen = 0n;
    for (const i of kalemler) {
      if (i.miktar <= 0n) continue;
      const kendi = (await oku(malzemeId)).filter((h) => h.statuId === i.statuId);
      const duran = kendi.reduce((t, h) => t + binde(h.miktar), 0n);
      const istenen = i.enCok ?? i.miktar;
      const geri = istenen < duran ? istenen : duran;
      eksik += i.miktar - geri;
      gelen += geri;
      if (geri > 0n) await eksiOnceCikislariGeriAl(db, y, malzemeId, kendi, geri, neden);
    }
    if (gelen > 0n) gelenler.set(malzemeId, gelen);
    if (eksik === 0n) continue;
    const adimin = (await oku(malzemeId)).filter((h) => h.isEmriId === y.isEmriId);
    for (const f of fazlaCikislar(adimin, kalemler, eksik)) await eksiOnceCikislariGeriAl(db, y, malzemeId, adimin.filter((h) => h.statuId === f.statuId), f.miktar, neden);
  }
  return gelenler;
}
// 4492: emrin onaylı eksi çıkışı, yerinde emrin eksisi hâlâ açıkken önce geri alınır (açık eksi kadar; satırdaki başka işin parçası
// onu örtmez); kalan bugünkü sırayla. Yerin partisiz satırı okumadan önce kilitlenir (Risk U3).
async function eksiOnceCikislariGeriAl(
  db: Db, y: UretimYazimi, malzemeId: number, cikislar: sorgular.GeriAlinacakCikis[], miktar: bigint, cikisNedeni: 'uretime_sarf' | 'fire',
): Promise<void> {
  const acik = new Map<string, bigint>();
  let aile: Awaited<ReturnType<typeof bolunmeAilesi>> | null = null;
  for (const h of cikislar) {
    const yer = eksiYeri(h.konumId, h.statuId);
    if (!h.onayliEksi || h.partiId !== null || acik.has(yer)) continue;
    acik.set(yer, await lotsuzAcik(db, malzemeId, { konumId: h.konumId, statuId: h.statuId, kaliteDurumu: 'serbest' }, aile ??= await bolunmeAilesi(db, y.uretimEmriId)));
  }
  // Risk U4: eksi adımında bölünen çıkışın yeniden yazılan kalanı son adımda (bugünkü sıranın arkasında) geri alınabilir kalır.
  const adimlar = eksiOnceGeriAlimi(cikislar, acik, miktar);
  const yeniler: sorgular.GeriAlinacakCikis[] = [];
  for (const [i, a] of adimlar.entries()) {
    yeniler.push(...await cikislariGeriAl(db, y, malzemeId, i === adimlar.length - 1 ? [...a.cikislar, ...yeniler] : a.cikislar, a.miktar, cikisNedeni));
  }
}
export async function cikislariGeriAl(
  db: Db, y: UretimYazimi, malzemeId: number, cikislar: sorgular.GeriAlinacakCikis[], miktar: bigint, cikisNedeni: 'uretime_sarf' | 'fire',
): Promise<sorgular.GeriAlinacakCikis[]> {
  const yeniler: sorgular.GeriAlinacakCikis[] = [];
  let kalan = miktar;
  for (const h of cikislar) {
    if (kalan <= 0n) break;
    const m = binde(h.miktar);
    const q = h.kaliteDurumu;
    await siraliKilitle(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q });
    const geriAlmaId = await sorgular.hareketYaz(db, hareket({
      tur: 'geri_alma', malzemeId, miktar: h.miktar, kisiId: y.kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'kisi',
      hedefKonumId: h.konumId, hedefStatuId: h.statuId, hedefKaliteDurumu: q, uretimEmriId: y.uretimEmriId, geriAlinanId: h.id, aciklama: y.aciklama,
    }));
    const soy = await sorgular.tuketimSoyuGeriAl(db, { sarfId: h.id, geriAlmaId, kisiId: y.kisiId });
    await bakiyeDegistir(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q, fark: m });
    await rezerveDegistir(db, { malzemeId, statuId: h.statuId, uretimEmriId: y.uretimEmriId, fark: m });
    let kalanCikis: number | null = null;
    const istisna = h.partiId === null && await sorgular.istisnaDusumuMu(db, h.id);
    if (m > kalan) {
      kalanCikis = await sorgular.hareketYaz(db, hareket({
        tur: 'cikis', malzemeId, miktar: bindenMetin(m - kalan), kisiId: y.kisiId, partiId: h.partiId, partiSecimi: h.partiId === null ? null : 'en_eski',
        kaynakKonumId: h.konumId, kaynakStatuId: h.statuId, kaynakKaliteDurumu: q, cikisNedeni, uretimEmriId: y.uretimEmriId, isEmriId: y.isEmriId ?? null, aciklama: y.aciklama,
        // 4492: onaylı eksi çıkışın kalanı da onaylı eksidir; işaret düşerse sonraki düzeltme açık eksiyi göremez.
        onayliEksi: istisna || h.onayliEksi,
      }));
      await bakiyeDegistir(db, { malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: q, fark: -(m - kalan) });
      await rezerveDegistir(db, { malzemeId, statuId: h.statuId, uretimEmriId: y.uretimEmriId, fark: -(m - kalan) });
      // D7b: yeniden yazılan kalan aynı tüketim bağını sürdürür.
      if (soy !== null) await sorgular.tuketimSoyuYaz(db, { ...soy, miktar: bindenMetin(m - kalan), kisiId: y.kisiId, hareketId: kalanCikis });
    }
    // Lotsuz düşümün istisna kartı bağı kalan çıkışa geçer; tamamı geri alındıysa bağ düşer.
    if (istisna) await sorgular.istisnaDusumuTasi(db, h.id, kalanCikis);
    if (kalanCikis !== null) yeniler.push({ ...h, id: kalanCikis, miktar: bindenMetin(m - kalan), onayliEksi: istisna || h.onayliEksi });
    kalan -= m;
  }
  return yeniler;
}

// K5 (kart #1413, kullanıcı kararı "İptal, yolda uyarı"): emir bitince ya da iptal olunca açık malzeme istekleri iptal olur. Hazırlık
// listesindeki istek listeye bırakılır (liste kapanınca düşer). Yoldaki teslim kendiliğinden kapanmaz: uyarı yazılır, alan ya da gönderen karar verir.
async function emirKapandi(db: Db, uretimEmriId: number, kisiId: number, neden: string): Promise<void> {
  for (const r of await sorgular.emrinRezerveleriniSil(db, uretimEmriId)) {
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId, tur: 'kaldir', miktar: r.miktar, neden, kisiId });
  }
  await emrinIstekleriniKapat(db, uretimEmriId, kisiId);
  await isinArtanIstekleriniKapat(db, uretimEmriId);
}
async function emrinIstekleriniKapat(db: Db, uretimEmriId: number, kisiId: number): Promise<void> {
  // Kilitten sonra yeniden okunur: o arada kapanan listenin isteği artık listede değildir, açık kalmasın (4927).
  await sorgular.emrinAcikIstekleri(db, uretimEmriId);
  for (const i of await sorgular.emrinAcikIstekleri(db, uretimEmriId, false)) {
    // 4620 D2: hazırlanan isteğin lotu doğmuştur; istek lotun iadesiyle kapanır (D4), burada iptal lotu sahipsiz bırakır.
    if (istekListeEngeli(i) !== null || i.durum === 'hazirlandi') continue;
    await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.iptal, durum: 'iptal', karsilanan: null, kapatanKisiId: kisiId });
  }
  await sorgular.emrinYoldakiTeslimlerineYaz(db, uretimEmriId, 'Emir kapandı: teslimi alın ya da iptal edin');
}
// 5219: bölünen işin artık istemediği parça, ailenin onayla fazla gönderdiğinin eksisini kapatır. Ayrılanı kalktıktan sonradır.
export async function emirBittiYansit(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<void> {
  await emirKapandi(db, olay.uretimEmriId, olay.kisiId, EMIR_BITTI_NEDENI);
  await isBitinceAileninEksisiniKapat(db, olay.kisiId, olay.uretimEmriId);
}
// 5098: emrin son bitişinde kalkan ayırması, açık işlere ayrılmamış serbest stok kadar geri gelir. Emir kilidi çağırandadır, ayırma kilitleri
// malzeme sırasıyla alınır; başka işin ayrılanına dokunulmaz.
export async function ayirmayiGeriVer(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<'yok' | 'tam' | 'eksik'> {
  const kalkan = await sorgular.sonBitisteKalkanAyrilan(db, olay.uretimEmriId, EMIR_BITTI_NEDENI, BITIS_GERI_ALINDI_NEDENI);
  for (const m of new Set(kalkan.map((x) => x.malzemeId))) await sorgular.rezerveKilidi(db, m);
  let eksik = false;
  for (const x of kalkan) {
    const istenen = binde(x.miktar);
    const bos = await kullanilabilirStatu(db, x.malzemeId, x.statuId, null, istenen);
    const miktar = bos <= 0n ? 0n : bos < istenen ? bos : istenen;
    const kayit = { malzemeId: x.malzemeId, statuId: x.statuId, uretimEmriId: olay.uretimEmriId, kisiId: olay.kisiId };
    await sorgular.rezerveKaydiYaz(db, { ...kayit, tur: 'ayir', miktar: x.miktar, neden: BITIS_GERI_ALINDI_NEDENI });
    if (miktar > 0n) await sorgular.rezerveArtir(db, { malzemeId: x.malzemeId, statuId: x.statuId, uretimEmriId: olay.uretimEmriId, miktar: bindenMetin(miktar) });
    if (miktar === istenen) continue;
    eksik = true;
    await sorgular.rezerveKaydiYaz(db, { ...kayit, tur: 'kaldir', miktar: bindenMetin(istenen - miktar), neden: BOSTA_KALMADI_NEDENI });
  }
  return kalkan.length === 0 ? 'yok' : eksik ? 'eksik' : 'tam';
}
export async function emirIptalYansit(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<void> {
  // 4641 D2 (Risk D2 soru 1): kol iptal olunca kullanılmamış ayrılanı açık üst emre döner (parça üstün işidir); serbest kalsa üstün sonraki
  // sayımı eksik çıkar ya da parça başka emre kayardı. Üst kapalıysa (ya da emir kol değilse) bugünkü gibi bırakılır.
  const ustId = (await uretimEmriOzeti(db, olay.uretimEmriId))?.ustEmirId ?? null;
  if (ustId !== null) await elleHamGeriVer(db, { uretimEmriId: olay.uretimEmriId, hedefEmirId: ustId, kisiId: olay.kisiId });
  const ust = ustId === null ? null : await uretimEmriOzeti(db, ustId);
  if (ust !== null && !ust.arsiv && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(ust.durum)) {
    // 4940: kapanış ayrılandan önce: gönderme de önce bakiyeyi, sonra ayrılanı kilitler.
    await kolDonunceEksiyiKapat(db, olay.kisiId, ust.id);
    await ayrilaniTasi(db, olay.uretimEmriId, ust.id, olay.kisiId, 'Kol iptal');
  }
  await emirKapandi(db, olay.uretimEmriId, olay.kisiId, 'Emir iptal edildi');
  await sorgular.emrinAcikRefakatPartileriniKapat(db, olay.uretimEmriId, olay.kisiId);
}
// 4641 D2 (Risk D2 kod): Hatalı -1 kolu iptal yazar (emir iptal olayı yok); bölmede kola geçen ayrılan üste döner.
export async function kolGeriAlindiYansit(db: Db, olay: { uretimEmriId: number; hedefEmirId: number; kisiId: number }): Promise<void> {
  await elleHamGeriVer(db, olay);
  await kolDonunceEksiyiKapat(db, olay.kisiId, olay.hedefEmirId);
  await ayrilaniTasi(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId, 'Kol iptal');
}
// Birleşen partinin ayrılanı üretimin sürdüğü üst emre geçer: malzeme başka emre kaymaz. Kaynağın bekleme isteği ve refakat kartları da hedefe geçer.
// 4673: elle üst emrine dönen partinin açık isteği iptaldeki gibi düşer (istekleriKapat).
export async function emirBirlestiYansit(db: Db, olay: { uretimEmriId: number; hedefEmirId: number; kisiId: number; istekleriKapat?: boolean }): Promise<void> {
  await refakatKartlariniBirlestir(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId);
  const bekliyordu = (await sorgular.rezerveIsteyenEmirler(db)).includes(olay.uretimEmriId);
  if (bekliyordu) await sorgular.emirRezerveIstegiYaz(db, olay.hedefEmirId, olay.kisiId);
  await elleHamBirlestir(db, olay);
  await kolDonunceEksiyiKapat(db, olay.kisiId, olay.hedefEmirId);
  await ayrilaniTasi(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId, 'Parti birleşti');
  if (olay.istekleriKapat === true) await emrinIstekleriniKapat(db, olay.uretimEmriId, olay.kisiId);
}
// Emrin bütün ayrılanı başka emre geçer (kaldır ve ayır kaydı çifti, neden "<ön ek>: <kaynak> -> <hedef>").
async function ayrilaniTasi(db: Db, kaynakId: number, hedefId: number, kisiId: number, onEk: string): Promise<void> {
  const satirlar = await sorgular.emrinRezerveleriniSil(db, kaynakId);
  if (satirlar.length === 0) return;
  const nolar = await emirNolari(db, [kaynakId, hedefId]);
  const neden = `${onEk}: ${nolar.get(kaynakId) ?? kaynakId} -> ${nolar.get(hedefId) ?? hedefId}`;
  for (const r of satirlar) {
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: kaynakId, tur: 'kaldir', miktar: r.miktar, neden, kisiId });
    await sorgular.rezerveArtir(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: hedefId, miktar: r.miktar });
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: hedefId, tur: 'ayir', miktar: r.miktar, neden, kisiId });
  }
}
// 4641 D2: bölmede (planlamanın bölmesi ve hatalı parça kolu) kola giden parça üst emrin bölünmeden önceki adımlarından geçmiştir ve üste
// ayrılıdır. Kolun ilk adımının sayımda düşeceği payı (adimGirdiPayi, sayımla aynı plan) üstün ayrılanından kola geçer; üstte daha azı varsa
// o kadarı (toplam korunur, Risk D2 koşul 1). Kilit malzeme başına artan sırayla, satır kilitten sonra okunur (Risk D2 koşul 2, d1).
// Devir yalnız buradadır: hatalı parçanın -W payı (D7c2) partiyi taşır, ayrılana dokunmaz (Risk D2 koşul 3).
export async function emirBolunduYansit(db: Db, olay: { uretimEmriId: number; kolEmirId: number; adet: number; kisiId: number; ayrildigiIsEmriId?: number }): Promise<void> {
  await elleHamPaylastir(db, { uretimEmriId: olay.uretimEmriId, bolunenler: [{ emirId: olay.kolEmirId, adet: olay.adet }], kisiId: olay.kisiId });
  const ilk = (await uretimEmriOzeti(db, olay.kolEmirId))?.siradakiIsEmriId ?? null;
  if (ilk === null) return;
  type Kalem = { malzemeId: number; statuId: number | null; miktar: bigint };
  const payi = async (uretimEmriId: number, isEmriId: number, adet: number): Promise<Map<string, Kalem>> => {
    const pay: Kalem[] = await adimGirdiPayi(db, uretimEmriId, isEmriId, adet) ?? [];
    // 4743: ilk adım parçayı hâlini değiştirmeden geçiriyorsa sayımda düşmez; parça kolun sonraki adımının girdisidir, ayrılanı yine kola geçer.
    const gecen = await degismeyenParca(db, { uretimEmriId, isEmriId }, BigInt(adet) * 1000n);
    if (gecen !== null) pay.push(gecen);
    // Planda aynı malzeme ve statü hem girdi hem taşınan olabilir; sayım ikisini mahsupla tek düşer: pay en büyüğüdür (reworkPayiTasi ile aynı).
    const kalemler = new Map<string, Kalem>();
    for (const k of pay) {
      const anahtar = `${String(k.malzemeId)}|${String(k.statuId)}`;
      if (k.miktar > 0n && (kalemler.get(anahtar)?.miktar ?? 0n) < k.miktar) kalemler.set(anahtar, k);
    }
    return kalemler;
  };
  let kalemler = await payi(olay.kolEmirId, ilk, await adimdakiAdet(db, ilk, olay.adet));
  // 5225: önceki adımı bilmeyen kardeş kolun payı, parçanın ayrıldığı adımdan okunur. Kesirli birimde yuvarlama ayrılana yazılır, üstte kalan
  // parçanın payı eksilmez: ikisinin birlikte payından kalanınki düşer.
  const adim = kalemler.size === 0 && olay.ayrildigiIsEmriId !== undefined ? await isEmriOzeti(db, olay.ayrildigiIsEmriId) : null;
  if (adim !== null) {
    const kalan = await adimdakiPay(db, adim.id, olay.uretimEmriId);
    const kalaninki = await payi(adim.uretimEmriId, adim.id, kalan);
    kalemler = new Map([...await payi(adim.uretimEmriId, adim.id, kalan + await adimdakiPay(db, adim.id, olay.kolEmirId))]
      .map(([anahtar, k]) => [anahtar, { ...k, miktar: k.miktar - (kalaninki.get(anahtar)?.miktar ?? 0n) }]));
  }
  if (kalemler.size === 0) return;
  for (const m of [...new Set([...kalemler.values()].map((k) => k.malzemeId))].sort((a, b) => a - b)) await sorgular.rezerveKilidi(db, m);
  const nolar = await emirNolari(db, [olay.uretimEmriId, olay.kolEmirId]);
  const neden = `Kola ayrıldı: ${nolar.get(olay.uretimEmriId) ?? olay.uretimEmriId} -> ${nolar.get(olay.kolEmirId) ?? olay.kolEmirId}`;
  for (const k of kalemler.values()) await ayrilaniDevret(db, { ...k, kaynakId: olay.uretimEmriId, hedefId: olay.kolEmirId, neden, kisiId: olay.kisiId });
}
// Kaynak emirde o kadar yoksa olan geçer; geçen döner. Sıraya sokan kilit çağırandadır.
export async function ayrilaniDevret(
  db: Db, d: { malzemeId: number; statuId: number | null; miktar: bigint; kaynakId: number; hedefId: number; neden: string; kisiId: number },
): Promise<bigint> {
  const anahtar = { malzemeId: d.malzemeId, statuId: d.statuId };
  const alinan = await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: d.kaynakId, miktar: bindenMetin(d.miktar) });
  if (binde(alinan) <= 0n) return 0n;
  const kayit = { ...anahtar, miktar: alinan, neden: d.neden, kisiId: d.kisiId };
  await sorgular.rezerveKaydiYaz(db, { ...kayit, uretimEmriId: d.kaynakId, tur: 'kaldir' });
  await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: d.hedefId, miktar: alinan });
  await sorgular.rezerveKaydiYaz(db, { ...kayit, uretimEmriId: d.hedefId, tur: 'ayir' });
  return binde(alinan);
}
async function ustPayiKilidi(db: Db, uretimEmriId: number, ustEmirler: readonly number[]): Promise<void> {
  for (const id of [...new Set(ustEmirler)].sort((x, y) => x - y)) if (id !== uretimEmriId) await islemKilidiAl(db, 'stok.ust-payi', id);
}
// 4756: bölme parça üretilmeden yapıldıysa devredecek ayrılan yoktur; sonradan üretilenin hepsi üst emre ayrılır ve kol onu kullanamazdı. Eksik
// pay, kol parçayı kullanırken ya da gönderirken üstten geçer. Üretim sayılırken bölüştürülmez: parçayı önce hangisinin alacağı o an belli değildir.
// Geçen, kolun adedine düşenden kolda ayrılı olan ve kolun tükettiği çıkarılarak bulunur; üstün kendi adedinin payı kola geçmez (Risk K1).
// Çağıran üst emirleri kolu kilitlemeden önce paylaşımlı kilitlemiştir (ustleriPaylas, Risk K2). Aynı üstün kolları ve aynı kolun iki işi
// ustPayiKilidi ile, bakiyeden önce sıraya girer. Malzemenin ayrılan kilidi burada alınmaz: gönderme onu bakiyeden sonra alır, sayım burada
// alsaydı ikisi birbirini beklerdi. Geçiş ayrılanların toplamını değiştirmediği için öteki emirlerin sınırı etkilenmez.
export async function ustPayiniGecir(
  db: Db, g: { uretimEmriId: number; isEmriId: number | null; kisiId: number; ayrildigiEmirId?: number },
  kalemler: readonly { malzemeId: number; statuId: number | null; miktar: bigint }[],
): Promise<void> {
  if (g.isEmriId === null || kalemler.length === 0) return;
  const parti = g.ayrildigiEmirId ?? g.uretimEmriId;
  const { ustEmirler } = await tasinanEkKonumlari(db, parti, g.isEmriId, null);
  // İşe katılan parti ayrılanını da ona bırakmıştır: kararı sonradan verilen hatalının parçası katıldığı işin adına durur (5206).
  const katildigi = [...(await emirlerinKatildigi(db, (await parcayiBirakanEmirler(db, g.uretimEmriId)).filter((id) => id !== g.uretimEmriId))).values()].map((k) => k.emirId);
  const partininUstleri = [...new Set([...ustEmirler, ...katildigi])].filter((id) => id !== parti && id !== g.uretimEmriId);
  // Öncülü yazılmamış rotada elle verilenin payını kolun eksiği gösterir: ayrılan partiden geçseydi pay partide kalır, kalan sayımı eksiye yazılırdı (5091).
  if (partininUstleri.length === 0 && (parti === g.uretimEmriId || (await adimBilgisi(db, g.isEmriId))?.onculOpNolari == null)) return;
  const ustler = parti === g.uretimEmriId ? partininUstleri : [parti, ...partininUstleri];
  const kol = await uretimEmriOzeti(db, g.uretimEmriId);
  if (kol === null) return;
  await ustPayiKilidi(db, g.uretimEmriId, ustler);
  const hak = await adimGirdiPayi(db, parti, g.isEmriId, await adimdakiPay(db, g.isEmriId, g.uretimEmriId)) ?? [];
  const nolar = await emirNolari(db, [g.uretimEmriId, ...ustler]);
  const no = (id: number): string | number => nolar.get(id) ?? id;
  for (const k of [...kalemler].sort((a, b) => a.malzemeId - b.malzemeId)) {
    const ayrili = (await acikRezerveler(db, k.malzemeId, k.statuId)).get(g.uretimEmriId) ?? 0n;
    const payi = hak.filter((x) => x.malzemeId === k.malzemeId && x.statuId === k.statuId).reduce((t, x) => (x.miktar > t ? x.miktar : t), 0n);
    const sinir = payi - binde(await sorgular.emrinStatudenTukettigi(db, g.uretimEmriId, k.malzemeId, k.statuId));
    let eksik = (k.miktar < sinir ? k.miktar : sinir) - ayrili;
    for (const ust of ustler) {
      if (eksik <= 0n) break;
      eksik -= await ayrilaniDevret(db, { ...k, miktar: eksik, kaynakId: ust, hedefId: g.uretimEmriId, neden: `Kola ayrıldı: ${no(ust)} -> ${no(g.uretimEmriId)}`, kisiId: g.kisiId });
    }
  }
}

// Aynı konumda statü dönüşümü (statuDegistir'in transaction içi hâli; konum ve miktar çağıranda denetlenmiştir).
export async function statuCevir(db: Db, kisiId: number, d: {
  malzemeId: number; konumId: number; partiId: number; kaynakStatuId: number | null; hedefStatuId: number | null; kaynakKalite?: KaliteDurumu; hedefKalite?: KaliteDurumu;
  miktar: bigint; aciklama: string; uretimEmriId: number;
}): Promise<void> {
  const kq = d.kaynakKalite ?? 'serbest', hq = d.hedefKalite ?? 'serbest';
  await siraliKilitle(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq }, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq });
  await sorgular.hareketYaz(db, hareket({
    tur: 'transfer', malzemeId: d.malzemeId, miktar: bindenMetin(d.miktar), kisiId, partiId: d.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId, hedefKonumId: d.konumId,
    kaynakStatuId: d.kaynakStatuId, hedefStatuId: d.hedefStatuId, kaynakKaliteDurumu: kq, hedefKaliteDurumu: hq, uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.kaynakStatuId, kaliteDurumu: kq, fark: -d.miktar });
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: d.partiId, statuId: d.hedefStatuId, kaliteDurumu: hq, fark: d.miktar, ilkGiris: new Date().toISOString() });
  await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.kaynakStatuId, uretimEmriId: d.uretimEmriId, fark: -d.miktar });
  await rezerveDegistir(db, { malzemeId: d.malzemeId, statuId: d.hedefStatuId, uretimEmriId: d.uretimEmriId, fark: d.miktar });
}

// Sayım azalışı üretim girişinden düşülür: en son girişler bütün olarak geri alınır, fazlası yeniden girilir. Böylece emrin girilen
// üretimi (tamamlamadaki "girilen") ve hareket defteri tutarlı kalır; çıkış nedeni uydurulmaz.
// Giriş hareketi parti ve statüyle seçilir; düşüş bakiyenin bugünkü kalite durumundan yazılır (kalite kararı girişten sonra değişmiş olabilir).
async function uretimGirisiniDus(db: Db, kisiId: number, d: { malzemeId: number; konumId: number; uretimEmriId: number; partiId: number; statuId: number | null; kaliteDurumu?: KaliteDurumu; miktar: bigint; aciklama: string }): Promise<void> {
  const q = d.kaliteDurumu ?? 'serbest';
  const secilen: { id: number; miktar: string; partiId: number; ust: boolean }[] = [];
  let toplam = 0n;
  for (const h of await sorgular.geriAlinmamisUretimGirisleri(db, d.konumId, d.partiId, d.statuId)) {
    if (toplam >= d.miktar) break;
    secilen.push(h);
    toplam += binde(h.miktar);
  }
  if (toplam < d.miktar) throw dogrulama('Bu istasyonda düşülecek üretim girişi yok; sayıyı stok sorumlusu düzeltsin.', 'saglamAdet');
  // Son girişin fazlası yeniden girilir: lotun kendi girişinde bugünkü partisine, bölünmüş lotun üst lot girişinde üst lotun partisine (kalanı oradadır).
  const fazla = toplam - d.miktar;
  const son = secilen.at(-1);
  const fazlaPartisi = son?.ust === true ? son.partiId : d.partiId;
  if (son?.ust === true) await siraliKilitle(db, ...[d.partiId, ...new Set(secilen.map((h) => h.partiId))].map((partiId) => ({ malzemeId: d.malzemeId, konumId: d.konumId, partiId, statuId: d.statuId, kaliteDurumu: q })));
  if (fazla > 0n) {
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: d.malzemeId, miktar: bindenMetin(fazla), kisiId, partiId: fazlaPartisi, partiSecimi: 'giris', hedefKonumId: d.konumId,
      hedefStatuId: d.statuId, hedefKaliteDurumu: q, girisKaynagi: 'uretim', uretimEmriId: d.uretimEmriId, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: fazlaPartisi, statuId: d.statuId, kaliteDurumu: q, fark: fazla });
  }
  for (const h of secilen) {
    // 4694 b: giriş lotun eski numarasındaysa parça önce oraya döner; geri alma girişin partisine yazılır, eski numarada stok kalmaz.
    const tasinan = h === son && h.ust ? binde(h.miktar) - fazla : binde(h.miktar);
    if (h.partiId !== d.partiId) await lotaDevret(db, kisiId, { ...d, statuId: d.statuId, kalite: q, kaynakParti: d.partiId, hedefParti: h.partiId, miktar: bindenMetin(tasinan), aciklama: d.aciklama });
    await sorgular.hareketYaz(db, hareket({
      tur: 'geri_alma', malzemeId: d.malzemeId, miktar: h.miktar, kisiId, partiId: h.partiId, partiSecimi: 'kisi', kaynakKonumId: d.konumId,
      kaynakStatuId: d.statuId, kaynakKaliteDurumu: q, uretimEmriId: d.uretimEmriId, geriAlinanId: h.id, aciklama: d.aciklama,
    }));
    await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId: d.konumId, partiId: h.partiId, statuId: d.statuId, kaliteDurumu: q, fark: -binde(h.miktar) });
  }
}

// Emrin bu istasyondan teslim edilen miktarı (yoldaki ve alınan); istasyonun konumu yoksa sıfır değil null: hiç teslim olmamıştır.
export async function istasyondanTeslimEdilen(db: Db, g: { uretimEmriId: number; istasyonId: number }): Promise<string | null> {
  const konumId = await sorgular.istasyonKonumu(db, g.istasyonId);
  return konumId === null ? null : bindenMetin(binde(await sorgular.konumdanTeslimEdilen(db, konumId, g.uretimEmriId)));
}
