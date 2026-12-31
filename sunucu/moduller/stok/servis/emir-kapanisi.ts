// Emir tamamlama, bitiş, iptal, bölünme, birleşme ve üst pay.
import type { Db } from '#cekirdek/db.ts';
import { lotSecimi, lotuGeriVer, partiPaylariniAyir } from './bolunen-lot.ts';
import { ailedeEksileriKapat } from './kardes-kapanisi.ts';
import {
  bagimliKayit,
  bulunamadi,
  cakisma,
  dogrulama,
  gecersiz,
  yetkiYok,
} from '#cekirdek/hata.ts';
import { type Kullanici, islemVarMi } from '#cekirdek/yetki.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { kapsamDisiysaReddet, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { KatalogMalzemeOzeti } from '#paylasilan/sozlesme/malzemeler.ts';
import { ACIK_EMIR_DURUMLARI, type BolmeLotGrubu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  EmirTamamlaKomutu,
  EmirTamamlamaCevabi,
  HareketCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { istasyonGetir, kisininIzinliIsMerkezleri } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  type BolmeLotSecimi,
  adimdakiAdet,
  adimdakiPay,
  bilesenIkameleri,
  bolunmeAilesi,
  emirMalzemeIhtiyaci,
  emirNolari,
  emirOzeti,
  emirlerinIsEmriIdleri,
  emirlerinKatildigi,
  isEmriOzeti,
  kapanisSonuclari,
  parcayiBirakanEmirler,
  uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import {
  BITIS_GERI_ALINDI_NEDENI,
  BOSTA_KALMADI_NEDENI,
  EMIR_BITTI_NEDENI,
  ISTEK_GECIS_KAYNAKLARI,
  binde,
  bindenMetin,
  cikisOnerisi,
  ihtiyacToplami,
  istekListeEngeli,
  kalanSarf,
  onuMalzemesiz,
  sarfKapanisEngeli,
  stoklanirMi,
  tamamlamaEngeli,
} from '../kurallar.ts';
import { girmeyenBitmis } from '../devreye-girmeyen.ts';
import type { PayNedeni } from '../pay-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { sahibininEmirleri } from './musteri-mali.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { isBitinceAileninEksisiniKapat, kolDonunceEksiyiKapat } from './eksi-kapat.ts';
import { elleHamBirlestir, elleHamGeriVer, elleHamPaylastir } from './elle-payi.ts';
import { uretimGirisi } from './giris.ts';
import { sktBugun } from './ortak.ts';
import { refakatKartlariniBirlestir } from './refakat.ts';
import { isinArtanIstekleriniKapat } from './artan-istegi.ts';
import { hurdayiKardestenDus, kardesinHurdasiniGeriVer, takasiKilitle } from './hurda-takasi.ts';
import { adimBilgileri, adimBilgisi, adimGirdiPayi } from './adim-plani.ts';
import { adimdaKalanlar, artanAyrilan, stoktanGelecek } from './miras.ts';
import { bitisGeriAlinincaPay, isKapanincaPay, isPayiniDevret } from './pay.ts';
import { acikRezerveler, ayrilabilirHam, kullanilabilirStatu } from './rezerve.ts';
import { bosLotuKapat } from './uretim-lotu.ts';
import { degismeyenParca, tasinanEkKonumlari } from './uretim-hazirligi.ts';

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
  db: Db, ihtiyac: Map<number, bigint>, verilen: Map<number, bigint>, ozet: Map<number, KatalogMalzemeOzeti>, onbellek?: TamamlamaOnbellegi, uretimEmriId: number | null = null,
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
      const isaret = await oneriIsaretleri(db, b, [uretimEmriId]);
      const o2 = cikisOnerisi(b.map((x) => ({ ...isaret(x, uretimEmriId), bakiyeId: x.id, konumId: x.konumId, konumKod: x.konumKod, konumTur: x.konumTur, partiId: x.partiId, partiEtiketi: null, miktar: x.miktar, ilkGiris: x.ilkGiris, sonKullanma: x.sonKullanma })), bindenMetin(kalan), sktBugun());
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

// 5285: fazla sayımlar aynı yerin eksisine yazılır: bir partinin geri aldığı parça ötekinin eksisini kapatır, ötekinin geri aldığı da payı dolmuş
// partiye ayrılı kalırdı. Azaltan işin payını aşan ayrılanı, aynı işten bölünmüş ve parçası eksik kalan işe geçer. Hammadde ve satın alınan parça
// bütün işin ihtiyacına göre ayrılır, burada geçmez (geriDonenAyirmayiSinirla). Kalite ve rework adımında sayılan parça kolunundur, geçmez.
// Partiler sıraya üst işin kilidiyle girer: çağıran sayıyı azaltmadan önce almıştır.
export async function artanPayiGecir(db: Db, g: { uretimEmriId: number; isEmriId: number | null; kisiId: number }): Promise<void> {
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
    let fazla = artanAyrilan(azaltan, ayrilanlar);
    for (const a of isler) {
      const eksik = a.gereken - ayrili(a.emirId);
      // Binde beşe kadar eksik yuvarlamadır.
      if (a === azaltan || eksik <= 5n || fazla <= 0n) continue;
      fazla -= await ayrilaniDevret(db, { malzemeId: k.malzemeId, statuId: k.statuId, miktar: fazla < eksik ? fazla : eksik, kaynakId: azaltan.emirId, hedefId: a.emirId, neden: 'Fazla sayımdan dönen parçanın payı', payNedeni: 'kardes', kisiId: g.kisiId });
    }
  }
}

// K5 (kart #1413, kullanıcı kararı "İptal, yolda uyarı"): emir bitince ya da iptal olunca açık malzeme istekleri iptal olur. Hazırlık
// listesindeki istek listeye bırakılır (liste kapanınca düşer). Yoldaki teslim kendiliğinden kapanmaz: uyarı yazılır, alan ya da gönderen karar verir.
async function emirKapandi(db: Db, uretimEmriId: number, kisiId: number, neden: string): Promise<void> {
  for (const r of await sorgular.emrinRezerveleriniSil(db, uretimEmriId)) {
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId, tur: 'kaldir', miktar: r.miktar, neden, kisiId });
  }
  await isKapanincaPay(db, uretimEmriId, kisiId);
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
  await takasiKilitle(db, olay.uretimEmriId);
  await emirKapandi(db, olay.uretimEmriId, olay.kisiId, EMIR_BITTI_NEDENI);
  await isBitinceAileninEksisiniKapat(db, olay.kisiId, olay.uretimEmriId);
  await hurdayiKardestenDus(db, olay.kisiId, olay.uretimEmriId);
  await bosLotuKapat(db, olay.kisiId, olay.uretimEmriId);
}
// 5098: emrin son bitişinde kalkan ayırması, açık işlere ayrılmamış serbest stok kadar geri gelir. Emir kilidi çağırandadır, ayırma kilitleri
// malzeme sırasıyla alınır; başka işin ayrılanına dokunulmaz.
export async function ayirmayiGeriVer(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<'yok' | 'tam' | 'eksik'> {
  await bitisGeriAlinincaPay(db, olay.uretimEmriId, olay.kisiId);
  await kardesinHurdasiniGeriVer(db, olay.kisiId, olay.uretimEmriId);
  const kalkan = await sorgular.sonBitisteKalkanAyrilan(db, olay.uretimEmriId, EMIR_BITTI_NEDENI, BITIS_GERI_ALINDI_NEDENI);
  for (const m of new Set(kalkan.map((x) => x.malzemeId))) await sorgular.rezerveKilidi(db, m);
  let eksik = false;
  for (const x of kalkan) {
    const istenen = binde(x.miktar);
    // Kart bu arada başka müşteriye yazılmış olabilir.
    const verilebilir = (await sahibininEmirleri(db, x.malzemeId, [olay.uretimEmriId], true)).has(olay.uretimEmriId);
    const bos = !verilebilir ? 0n : x.statuId === null ? await ayrilabilirHam(db, x.malzemeId, olay.uretimEmriId, istenen) : await kullanilabilirStatu(db, x.malzemeId, x.statuId, null, istenen, { icin: olay.uretimEmriId });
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
  await takasiKilitle(db, olay.uretimEmriId);
  // 4641 D2 (Risk D2 soru 1): kol iptal olunca kullanılmamış ayrılanı açık üst emre döner (parça üstün işidir); serbest kalsa üstün sonraki
  // sayımı eksik çıkar ya da parça başka emre kayardı. Üst kapalıysa (ya da emir kol değilse) bugünkü gibi bırakılır.
  const ustId = (await uretimEmriOzeti(db, olay.uretimEmriId))?.ustEmirId ?? null;
  if (ustId !== null) await elleHamGeriVer(db, { uretimEmriId: olay.uretimEmriId, hedefEmirId: ustId, kisiId: olay.kisiId });
  const ust = ustId === null ? null : await uretimEmriOzeti(db, ustId);
  if (ust !== null && !ust.arsiv && (ACIK_EMIR_DURUMLARI as readonly string[]).includes(ust.durum)) {
    // 4940: kapanış ayrılandan önce: gönderme de önce bakiyeyi, sonra ayrılanı kilitler.
    await kolDonunceEksiyiKapat(db, olay.kisiId, ust.id);
    await ayrilaniTasi(db, olay.uretimEmriId, ust.id, olay.kisiId, 'Kol iptal', 'kol-iptal');
    await lotuGeriVer(db, { partiId: olay.uretimEmriId, kisiId: olay.kisiId });
  }
  await emirKapandi(db, olay.uretimEmriId, olay.kisiId, 'Emir iptal edildi');
  await hurdayiKardestenDus(db, olay.kisiId, olay.uretimEmriId);
  // İptal edilen parti artık beklenmez: kardeşin onun parçasını bekleyen eksisi şimdi kapanır.
  if (ustId !== null) await ailedeEksileriKapat(db, olay.kisiId, [ustId]);
  await sorgular.emrinAcikRefakatPartileriniKapat(db, olay.uretimEmriId, olay.kisiId);
}
// 4641 D2 (Risk D2 kod): Hatalı -1 kolu iptal yazar (emir iptal olayı yok); bölmede kola geçen ayrılan üste döner.
export async function kolGeriAlindiYansit(db: Db, olay: { uretimEmriId: number; hedefEmirId: number; kisiId: number }): Promise<void> {
  await elleHamGeriVer(db, olay);
  await kolDonunceEksiyiKapat(db, olay.kisiId, olay.hedefEmirId);
  await ayrilaniTasi(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId, 'Kol iptal', 'kol-iptal');
  await lotuGeriVer(db, { partiId: olay.uretimEmriId, kisiId: olay.kisiId, hedefEmirId: olay.hedefEmirId });
}
// Birleşen partinin ayrılanı üretimin sürdüğü üst emre geçer: malzeme başka emre kaymaz. Kaynağın bekleme isteği ve refakat kartları da hedefe geçer.
// 4673: elle üst emrine dönen partinin açık isteği iptaldeki gibi düşer (istekleriKapat).
export async function emirBirlestiYansit(db: Db, olay: { uretimEmriId: number; hedefEmirId: number; kisiId: number; istekleriKapat?: boolean }): Promise<void> {
  await refakatKartlariniBirlestir(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId);
  const bekliyordu = (await sorgular.rezerveIsteyenEmirler(db)).includes(olay.uretimEmriId);
  if (bekliyordu) await sorgular.emirRezerveIstegiYaz(db, olay.hedefEmirId, olay.kisiId);
  await elleHamBirlestir(db, olay);
  await kolDonunceEksiyiKapat(db, olay.kisiId, olay.hedefEmirId);
  await ayrilaniTasi(db, olay.uretimEmriId, olay.hedefEmirId, olay.kisiId, 'Parti birleşti', 'birles');
  if (olay.istekleriKapat === true) {
    await emrinIstekleriniKapat(db, olay.uretimEmriId, olay.kisiId);
    await lotuGeriVer(db, { partiId: olay.uretimEmriId, kisiId: olay.kisiId, hedefEmirId: olay.hedefEmirId });
  }
  // Tekrar işlenen parça işe döndü: bekleyen pay varsa partilerindir.
  await partiPaylariniAyir(db, { uretimEmriId: olay.hedefEmirId, kisiId: olay.kisiId });
  await ailedeEksileriKapat(db, olay.kisiId, [olay.hedefEmirId]);
}
// Emrin bütün ayrılanı başka emre geçer (kaldır ve ayır kaydı çifti, neden "<ön ek>: <kaynak> -> <hedef>").
async function ayrilaniTasi(db: Db, kaynakId: number, hedefId: number, kisiId: number, onEk: string, payNedeni: PayNedeni): Promise<void> {
  const satirlar = await sorgular.emrinRezerveleriniSil(db, kaynakId);
  if (satirlar.length === 0) return;
  const nolar = await emirNolari(db, [kaynakId, hedefId]);
  const neden = `${onEk}: ${nolar.get(kaynakId) ?? kaynakId} -> ${nolar.get(hedefId) ?? hedefId}`;
  for (const r of satirlar) {
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: kaynakId, tur: 'kaldir', miktar: r.miktar, neden, kisiId });
    await sorgular.rezerveArtir(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: hedefId, miktar: r.miktar });
    await sorgular.rezerveKaydiYaz(db, { malzemeId: r.malzemeId, statuId: r.statuId, uretimEmriId: hedefId, tur: 'ayir', miktar: r.miktar, neden, kisiId });
    await isPayiniDevret(db, { malzemeId: r.malzemeId, statuId: r.statuId, kaynakId, hedefId, miktar: binde(r.miktar), neden: payNedeni, kisiId });
  }
}
// 4641 D2: bölmede (planlamanın bölmesi ve hatalı parça kolu) kola giden parça üst emrin bölünmeden önceki adımlarından geçmiştir ve üste
// ayrılıdır. Kolun ilk adımının sayımda düşeceği payı (adimGirdiPayi, sayımla aynı plan) üstün ayrılanından kola geçer; üstte daha azı varsa
// o kadarı (toplam korunur, Risk D2 koşul 1). Kilit malzeme başına artan sırayla, satır kilitten sonra okunur (Risk D2 koşul 2, d1).
// Devir yalnız buradadır: hatalı parçanın -W payı (D7c2) partiyi taşır, ayrılana dokunmaz (Risk D2 koşul 3).
type BolunduOlayi = { uretimEmriId: number; kolEmirId: number; adet: number; kisiId: number; ayrildigiIsEmriId?: number; hatali?: true; lotlar?: readonly BolmeLotSecimi[]; oneriAl?: (g: BolmeLotGrubu[]) => void };
export async function emirBolunduYansit(db: Db, olay: BolunduOlayi): Promise<void> {
  await kolunAyrilani(db, olay);
  // Hatalı parça payını kendi lotuyla (-H, kararda -W) alır.
  if (olay.hatali !== true) await partiPaylariniAyir(db, { uretimEmriId: olay.uretimEmriId, kisiId: olay.kisiId, bolme: true, yeniler: [olay.kolEmirId], ...lotSecimi(olay) });
}
async function kolunAyrilani(db: Db, olay: BolunduOlayi): Promise<void> {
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
  // 5470: kol malzemesiz adımdan başlıyorsa payı, malzemesinin yazılı olduğu adımdan okunur.
  const malzemeli = kalemler.size === 0 ? await malzemesininAdimi(db, olay.kolEmirId) : null;
  if (malzemeli !== null) kalemler = await payi(olay.kolEmirId, malzemeli, await adimdakiAdet(db, malzemeli, olay.adet));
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
  for (const k of kalemler.values()) await ayrilaniDevret(db, { ...k, kaynakId: olay.uretimEmriId, hedefId: olay.kolEmirId, neden, payNedeni: olay.hatali === true ? 'hatali' : 'bol', kisiId: olay.kisiId });
}
// Önünde yalnız malzemesiz adım olan, malzemesi yazılı ilk adım; böyle adım yoksa null.
async function malzemesininAdimi(db: Db, uretimEmriId: number): Promise<number | null> {
  const bilgiler = await adimBilgileri(db, (await emirlerinIsEmriIdleri(db, [uretimEmriId])).get(uretimEmriId) ?? []);
  return [...bilgiler].filter(([, b]) => b.girdiler.length > 0 && onuMalzemesiz(b)).sort(([, a], [, b]) => a.opNo - b.opNo)[0]?.[0] ?? null;
}
// Kaynak emirde o kadar yoksa olan geçer; geçen döner. Sıraya sokan kilit çağırandadır.
export async function ayrilaniDevret(
  db: Db, d: { malzemeId: number; miktar: bigint; kaynakId: number; hedefId: number; neden: string; kisiId: number } & ({ statuId: null; payNedeni?: undefined } | { statuId: number | null; payNedeni: PayNedeni }),
): Promise<bigint> {
  const anahtar = { malzemeId: d.malzemeId, statuId: d.statuId };
  const alinan = await sorgular.rezerveAzalt(db, { ...anahtar, uretimEmriId: d.kaynakId, miktar: bindenMetin(d.miktar) });
  if (binde(alinan) <= 0n) return 0n;
  const kayit = { ...anahtar, miktar: alinan, neden: d.neden, kisiId: d.kisiId };
  await sorgular.rezerveKaydiYaz(db, { ...kayit, uretimEmriId: d.kaynakId, tur: 'kaldir' });
  await sorgular.rezerveArtir(db, { ...anahtar, uretimEmriId: d.hedefId, miktar: alinan });
  await sorgular.rezerveKaydiYaz(db, { ...kayit, uretimEmriId: d.hedefId, tur: 'ayir' });
  if (d.payNedeni !== undefined) await isPayiniDevret(db, { ...anahtar, kaynakId: d.kaynakId, hedefId: d.hedefId, miktar: binde(alinan), neden: d.payNedeni, kisiId: d.kisiId });
  return binde(alinan);
}
// 5739: öncülü yazılmamış rotada kararı verilen parçanın stoktan gelecek kadarı, ayıran işin ayrılanından geçer; elle verilenin payı işte kalır (5091).
async function elleliPayiGecir(db: Db, g: { uretimEmriId: number; parti: number; kisiId: number }, kalemler: readonly { malzemeId: number; statuId: number | null; miktar: bigint }[]): Promise<void> {
  await ustPayiKilidi(db, g.uretimEmriId, [g.parti]);
  const nolar = await emirNolari(db, [g.uretimEmriId, g.parti]);
  for (const k of [...kalemler].sort((a, b) => a.malzemeId - b.malzemeId)) {
    const stoktan = await stoktanGelecek(db, { kol: g.uretimEmriId, parti: g.parti }, k.malzemeId, k.statuId);
    if (stoktan === null) continue;
    const miktar = (stoktan < k.miktar ? stoktan : k.miktar) - ((await acikRezerveler(db, k.malzemeId, k.statuId)).get(g.uretimEmriId) ?? 0n);
    if (miktar <= 0n) continue;
    const neden = `Kola ayrıldı: ${nolar.get(g.parti) ?? g.parti} -> ${nolar.get(g.uretimEmriId) ?? g.uretimEmriId}`;
    await ayrilaniDevret(db, { ...k, miktar, kaynakId: g.parti, hedefId: g.uretimEmriId, neden, payNedeni: 'ustten', kisiId: g.kisiId });
  }
}
export async function ustPayiKilidi(db: Db, uretimEmriId: number, ustEmirler: readonly number[]): Promise<void> {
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
  if (partininUstleri.length === 0 && (parti === g.uretimEmriId || (await adimBilgisi(db, g.isEmriId))?.onculOpNolari == null)) {
    if (parti !== g.uretimEmriId) await elleliPayiGecir(db, { ...g, parti }, kalemler);
    return;
  }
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
      eksik -= await ayrilaniDevret(db, { ...k, miktar: eksik, kaynakId: ust, hedefId: g.uretimEmriId, neden: `Kola ayrıldı: ${no(ust)} -> ${no(g.uretimEmriId)}`, payNedeni: 'ustten', kisiId: g.kisiId });
    }
  }
}
