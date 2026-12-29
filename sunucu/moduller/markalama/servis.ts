import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { cm1Coz } from '#paylasilan/etiket-kodu.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { MODEL_BICIMLERI } from '#paylasilan/sozlesme/markalama.ts';
import type {
  MarkalamaModeli, MarkalamaModelleriCevabi, BirimAyrintisi, BirimDurumu, BirimlerCevabi, DogrulaGovdesi, DurumGovdesi, YenidenYazildiGovdesi, EmirAraCevabi, EmirOzetiCevabi, EmirSecimi, IsTanimiCevabi,
  MarkalaCevabi, MarkalaGovdesi, MarkalamaBirimi, SeriSiniri, MarkalamaTanimi, IstasyonOperasyonlariCevabi, OnizlemeCevabi, OperasyonlarCevabi, TanimAktiflikGovdesi, TanimEkleGovdesi,
  TanimEmirleriCevabi, TanimKaydetGovdesi, TanimlarCevabi, MarkalananMalzeme, MarkalananMalzemeSorgusuCikti, MarkalananMalzemelerCevabi,
} from '#paylasilan/sozlesme/markalama.ts';
import { bellekteSirala } from '#cekirdek/liste.ts';
import { VARSAYILAN_SAYFA_BOYU, AZAMI_SAYFA_BOYU } from '#paylasilan/liste.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { BelgeKapisi } from '#paylasilan/yururluk-kapisi.ts';
import { kaydaBagliBelgeler, malzemeninGorunurDosyasi, malzemeninGorunurRevizyonlari, taslagiGorur } from '../belge-merkezi/disari.ts';
import { hurdaNedeniGetir } from '../durus-nedenleri/disari.ts';
import { istasyonGetir, istasyonlar as istasyonListesi, makineler as makineListesi, operasyonTipleri } from '../istasyonlar/disari.ts';
import { izleriEkle, kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../malzemeler/disari.ts';
import { acikEmirler, emirAdimlari, emirNolari, gizliAdimlar, isEmriOperasyonKimlikleri, markalamaHurdasi, operasyonGirisi, parcaRevizyonuMetni, uretimEmriOzeti, uretimEmriOzetleri, type OperasyonGirisi } from '../uretim-emirleri/disari.ts';
import {
  alanHatasi, baslangicHatasi, durumGecisi, emreOzelRevizyonHatasi, kapsamAnahtari, normalHatasi, olcuHatasi, revizyonAnahtari,
  sablonCakismasi, sablonHatasi, seriAlaniVarMi, seriNoUret, seriUzunlukHatasi, tanimSec, aralikKesintiliMi, sevkSuzgecindenGecer, DONEM_GUNLERI, adetMetni,
  asimNotu, hataliNedeniHatasi, tanimAdimi, numaraDegistiHatasi, seriAsimi, seriSiniri, sonrakiSeri, yenidenYazimHatasi,
} from './kurallar.ts';
import type { SablonAdayi, TanimSecimi } from './kurallar.ts';
import * as s from './sorgular.ts';
import { tanimSurumFarki } from './yururluk-kurallari.ts';

const TANIM_YOK = 'Markalama tanımı bulunamadı.';
export const BIRIM_YOK = 'Seri no bulunamadı.';
const BIRIM_LISTE_SINIRI = 500;

// Tanım rota operasyonuna bağlıdır (3250 b). Rota aynı kattadır, markalama onu ithal edemez (ADR 0006): yürürlükteki revizyonun
// operasyonlarını (bugünkü numara, numara defterindeki kayıtlı numara) rota verir, bağı sunucu/kablolama.ts kurar. Bağ yoksa tanım
// yazıldığı numarayla gösterilir; yazma bağsız geçmez (operasyonu bilinmeyen tanım sessizce eski anahtarla yazılmasın). Yetki denetlemez.
export interface MarkalamaOperasyonu { malzemeId: number; operasyonId: number; opNo: number; kayitliOpNo: number; ad?: string }
export type OperasyonCozucusu = (db: Db, malzemeIdleri: readonly number[]) => Promise<readonly MarkalamaOperasyonu[]>;
let operasyonlar: OperasyonCozucusu | null = null;
// Önceki çözücüyü döner (test kurup geri koyar).
export function operasyonCozucusuKaydet(cozucu: OperasyonCozucusu | null): OperasyonCozucusu | null {
  const onceki = operasyonlar;
  operasyonlar = cozucu;
  return onceki;
}
const yururlukteOperasyonlar = async (db: Db, malzemeIdleri: readonly number[]): Promise<readonly MarkalamaOperasyonu[]> =>
  operasyonlar === null || malzemeIdleri.length === 0 ? [] : operasyonlar(db, malzemeIdleri);
export const OPERASYON_BAGI_YOK = 'Markalama: rota operasyon çözücüsü bağlanmadı (sunucu/kablolama.ts).';
function yazmaCozucusu(): OperasyonCozucusu {
  if (operasyonlar === null) throw new Error(OPERASYON_BAGI_YOK);
  return operasyonlar;
}

// ECO kapısı (3998-6; 4952): var olan tanımın yeni sürümü Değişiklik Yönetimi'ne sorulur; o modül kablolamada bağlar.
let ecoKapisi: BelgeKapisi<Db> | null = null;
// Önceki kapıyı geri koyan işlev döner (test kurup kaldırır).
export function markalamaEcoKapisiKaydet(k: BelgeKapisi<Db> | null): () => void {
  const onceki = ecoKapisi;
  ecoKapisi = k;
  return () => { ecoKapisi = onceki; };
}
// Yazılan sürümü dondurur ve kapıya sorar; tanım satırını yazım kilitlediği için aynı sürüm iki kez sorulmaz.
async function surumuYururlugeAl(db: Db, kisiId: number, t: s.TanimSatiri, emirsizOnay: boolean | undefined): Promise<void> {
  await s.tanimSurumuYaz(db, t.id);
  if (ecoKapisi === null) return;
  const [yeni, eski] = await s.sonTanimSurumleri(db, t.id);
  const surumAdi = (x: { opNo: number; surum: number }): string => `OP ${String(x.opNo)} sürüm ${String(x.surum)}`;
  await ecoKapisi(db, {
    tur: 'markalama-tanimi', malzemeId: t.malzemeId, revizyonId: t.id, surum: yeni!.surum, inenIdler: [t.id], etiket: surumAdi(yeni!), eskiEtiket: eski === undefined ? null : surumAdi(eski),
    kisiId, emirsizOnay: emirsizOnay === true, degisenler: () => Promise.resolve(eski === undefined ? [] : tanimSurumFarki(eski.icerik, yeni!.icerik)),
  });
}

async function tanimlariKur(db: Db, satirlar: s.TanimSatiri[]): Promise<MarkalamaTanimi[]> {
  const alanlar = await s.alanlariOku(db, satirlar.map((t) => t.id));
  const emirler = await emirNolari(db, [...new Set(satirlar.flatMap((t) => (t.uretimEmriId === null ? [] : [t.uretimEmriId])))]);
  const malzemeler = await malzemeOzetleri(db, satirlar.map((t) => t.malzemeId));
  // Tanım operasyona bağlıdır; gösterilen numara rotanın bugünkü numarasıdır (3250 b), rotada olmayan operasyonda yazıldığı numara.
  const guncel = new Map((await yururlukteOperasyonlar(db, [...new Set(satirlar.map((t) => t.malzemeId))])).map((o): [number, number] => [o.operasyonId, o.opNo]));
  return satirlar.map((t) => ({
    id: t.id, malzemeId: t.malzemeId, malzemeKodu: malzemeler.get(t.malzemeId)?.kod ?? null, opNo: (t.operasyonId === null ? undefined : guncel.get(t.operasyonId)) ?? t.opNo,
    uretimEmriId: t.uretimEmriId, emirNo: t.uretimEmriId === null ? null : emirler.get(t.uretimEmriId) ?? null, cizimRevizyonKodu: t.cizimRevizyonKodu,
    seriSablonu: t.seriSablonu, sayacKapsami: t.sayacKapsami, baslangicSirasi: t.baslangicSirasi, dogrulama: t.dogrulama, aktif: t.aktif,
    model: t.modelBelgeId === null || t.modelRevizyon === null ? null : { belgeId: t.modelBelgeId, revizyon: t.modelRevizyon },
    alanlar: alanlar.get(t.id) ?? [], surum: t.surum, degismeZamani: t.degismeZamani,
  }));
}

async function varOlanTanim(db: Db, id: number): Promise<s.TanimSatiri> {
  const t = await s.tanimOku(db, id);
  if (t === null) throw bulunamadi(TANIM_YOK);
  return t;
}

export async function tanimlar(db: Db, malzemeId: number | null): Promise<TanimlarCevabi> {
  const satirlar = await tanimlariKur(db, await s.tanimlariOku(db, malzemeId));
  return { tanimlar: await izleriEkle(db, satirlar, await s.tanimIzleri(db, satirlar.map((t) => t.id))) };
}

export async function tanimGetir(db: Db, id: number): Promise<MarkalamaTanimi> {
  const [t] = await tanimlariKur(db, [await varOlanTanim(db, id)]);
  if (t === undefined) throw bulunamadi(TANIM_YOK);
  return t;
}

function tanimYazimi(g: TanimKaydetGovdesi | TanimEkleGovdesi): s.TanimYazimi {
  const sablon = sablonHatasi(g.seriSablonu, g.sayacKapsami);
  if (sablon !== null) throw dogrulama(sablon, 'seriSablonu');
  const alan = alanHatasi(g.alanlar);
  if (alan !== null) throw dogrulama(alan, 'alanlar');
  const normal = normalHatasi(g.alanlar);
  if (normal !== null) throw dogrulama(normal.ileti, normal.alan);
  const olcu = olcuHatasi(g.alanlar);
  if (olcu !== null) throw dogrulama(olcu.ileti, olcu.alan);
  return {
    seriSablonu: g.seriSablonu, sayacKapsami: g.sayacKapsami, baslangicSirasi: g.baslangicSirasi, dogrulama: g.dogrulama,
    modelBelgeId: g.model?.belgeId ?? null, modelRevizyon: g.model?.revizyon ?? null,
  };
}

// MRK-12: 3B model, tanımın malzemesine bağlı çizim belgesidir (yabancı anahtar Aşama 2'de). Revizyon harfi denetlenmez:
// merkez yalnız yayındaki revizyonu dışa veriyor, ekran taslak revizyonu da seçebiliyor.
async function modelDenetle(db: Db, malzemeId: number, model: TanimEkleGovdesi['model']): Promise<void> {
  if (model === null) return;
  const bagli = await kaydaBagliBelgeler(db, 'malzemeler', malzemeId);
  if (!bagli.some((b) => b.id === model.belgeId)) throw dogrulama('3B model bu malzemeye bağlı bir çizim belgesi değil.', 'model');
}

// MRK-11: kayıtta en uzun açık emrin numarasıyla denenir; emir sonradan uzarsa markalamadaki denetim yakalar.
async function seriUzunluguDenetle(db: Db, malzemeId: number, g: TanimKaydetGovdesi | TanimEkleGovdesi): Promise<void> {
  const malzeme = await malzemeOzeti(db, malzemeId);
  if (malzeme === null) return;
  const emir = (await acikEmirler(db)).filter((e) => e.malzemeNo === malzemeId).reduce((en, e) => (e.emirNo.length > en.length ? e.emirNo : en), '');
  const seriNo = seriNoUret(g.seriSablonu, { parca: malzeme.kod, emir, gun: tesisGunu(Date.now()) }, g.baslangicSirasi);
  const hata = seriUzunlukHatasi(seriNo);
  if (hata !== null) throw dogrulama(hata, 'seriSablonu');
}

// MRK-2: kural kurallar.ts sablonCakismasi'nda. Pasif tanım da sayılır: verdiği numaralar duruyor.
async function ayniSablonDenetle(db: Db, malzemeId: number, yeni: SablonAdayi): Promise<void> {
  const c = sablonCakismasi(await s.tanimlariOku(db, malzemeId), yeni);
  if (c === null) return;
  throw dogrulama(c.tur === 'baska-operasyon'
    ? `Bu malzemede bu seri şablonuyla tanım var (op ${c.onceki.opNo}); onu düzenleyin.`
    : `Aynı şablonlu tanımlar aynı sayacı kullanır (op ${c.onceki.opNo} tanımının sayacı: ${c.onceki.sayacKapsami}); sayacı aynı yapın.`, 'seriSablonu');
}

// MRK-15 (3788): emre özel tanım açık, aynı malzemenin emrine açılır; revizyonu emrin sabitlenmiş revizyonudur. Emirsiz tanımın
// revizyonu yazıldığı gibidir (gösterim kuralıyla, "Rev C" -> "C"); boşsa bütün revizyonlarda geçer.
async function tanimAnahtari(db: Db, g: TanimEkleGovdesi): Promise<s.TanimAnahtari> {
  const yazilan = parcaRevizyonuMetni(g.cizimRevizyonKodu);
  if (g.uretimEmriId === null) return { uretimEmriId: null, cizimRevizyonKodu: yazilan };
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (emir === null) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  if (emir.malzemeNo !== g.malzemeId) throw dogrulama('Bu emir tanımın malzemesi için açılmamış.', 'uretimEmriId');
  if (!(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) throw dogrulama('Emir açık değil; emre özel tanım yazılmaz.', 'uretimEmriId');
  const emrinki = parcaRevizyonuMetni(emir.parcaRevizyonKodu);
  const hata = emreOzelRevizyonHatasi(yazilan, emrinki);
  if (hata !== null) throw dogrulama(hata, 'cizimRevizyonKodu');
  return { uretimEmriId: emir.id, cizimRevizyonKodu: emrinki };
}

export async function tanimEkle(db: Db, kullanici: Kullanici, g: TanimEkleGovdesi): Promise<MarkalamaTanimi> {
  const yazim = tanimYazimi(g);
  // MRK-08: tanım var olan malzemeye açılır (rota adımı bağı Aşama 2'de yabancı anahtarla gelir).
  if ((await malzemeOzeti(db, g.malzemeId)) === null) throw dogrulama('Malzeme bulunamadı.', 'malzemeId');
  const o = (await yazmaCozucusu()(db, [g.malzemeId])).find((x) => x.opNo === g.opNo);
  const operasyon = o ? { id: o.operasyonId, kayitliOpNo: o.kayitliOpNo } : null;
  await ayniSablonDenetle(db, g.malzemeId, {
    id: null, opNo: operasyon?.kayitliOpNo ?? g.opNo, operasyonId: operasyon?.id ?? null, seriSablonu: g.seriSablonu, sayacKapsami: g.sayacKapsami,
  });
  await modelDenetle(db, g.malzemeId, g.model);
  await seriUzunluguDenetle(db, g.malzemeId, g);
  const anahtar = await tanimAnahtari(db, g);
  const ADIM_TANIMLI = anahtar.uretimEmriId !== null ? 'Bu emir ve operasyon için markalama tanımı zaten var.'
    : anahtar.cizimRevizyonKodu !== null ? `Bu operasyonun ${anahtar.cizimRevizyonKodu} revizyonu için markalama tanımı zaten var.`
      : 'Bu rota adımının revizyonsuz markalama tanımı zaten var.';
  const id = await kisitKorumali(
    { markalama_tanimi_anahtar_tekil: ADIM_TANIMLI },
    () => s.tanimEkle(db, g.malzemeId, g.opNo, operasyon, anahtar, yazim, kullanici.id),
  );
  if (id === null) throw cakisma(ADIM_TANIMLI);
  await s.alanlariYaz(db, id, g.alanlar);
  await s.tanimSurumuYaz(db, id);
  return tanimGetir(db, id);
}

// MRK-09: başlangıç sırası her yeni sayacın ilk numarasıdır. Malzeme ve yıl kapsamında bugünkü sayaç zaten başlamışsa
// değişiklik sessizce yok sayılmasın: ileri alınırsa sayaç oraya taşınır, geri alınırsa reddedilir. Emir kapsamında sayaç
// emir başınadır; yeni değer bundan sonra açılan emirlerde geçer.
async function baslangiciUygula(db: Db, malzemeId: number, g: TanimKaydetGovdesi): Promise<void> {
  if (g.sayacKapsami === 'emir') return;
  const anahtar = kapsamAnahtari(g.sayacKapsami, 0, tesisGunu(Date.now()));
  const son = await s.sonSira(db, malzemeId, anahtar);
  const hata = baslangicHatasi(g.baslangicSirasi, son);
  if (hata !== null) throw dogrulama(hata, 'baslangicSirasi');
  if (son !== null) await s.sayaciIlerlet(db, malzemeId, anahtar, g.baslangicSirasi - 1);
}

export async function tanimKaydet(db: Db, kullanici: Kullanici, id: number, g: TanimKaydetGovdesi): Promise<MarkalamaTanimi> {
  const yazim = tanimYazimi(g);
  const eski = await varOlanTanim(db, id);
  // Değişmeyen model yeniden denetlenmez: belge bağı sonradan kalkmış tanımın başka alanı kaydedilebilsin.
  if (g.model !== null && (g.model.belgeId !== eski.modelBelgeId || g.model.revizyon !== eski.modelRevizyon)) {
    await modelDenetle(db, eski.malzemeId, g.model);
  }
  if (g.seriSablonu !== eski.seriSablonu || g.sayacKapsami !== eski.sayacKapsami) {
    await ayniSablonDenetle(db, eski.malzemeId, { id, opNo: eski.opNo, operasyonId: eski.operasyonId, seriSablonu: g.seriSablonu, sayacKapsami: g.sayacKapsami });
  }
  await seriUzunluguDenetle(db, eski.malzemeId, g);
  if (g.baslangicSirasi !== eski.baslangicSirasi) await baslangiciUygula(db, eski.malzemeId, g);
  await surumluGuncelle({
    guncelle: () => s.tanimGuncelle(db, id, { ...yazim, surum: g.surum }, kullanici.id),
    varMi: () => s.tanimVarMi(db, id),
    bulunamadiIletisi: TANIM_YOK,
  });
  await s.alanlariYaz(db, id, g.alanlar);
  await surumuYururlugeAl(db, kullanici.id, eski, g.emirsizOnay);
  return tanimGetir(db, id);
}

export async function tanimAktiflik(db: Db, kullanici: Kullanici, id: number, g: TanimAktiflikGovdesi): Promise<MarkalamaTanimi> {
  const eski = await varOlanTanim(db, id);
  await surumluGuncelle({
    guncelle: () => s.tanimAktiflikYaz(db, id, g.aktif, g.surum, kullanici.id),
    varMi: () => s.tanimVarMi(db, id),
    bulunamadiIletisi: TANIM_YOK,
  });
  await surumuYururlugeAl(db, kullanici.id, eski, g.emirsizOnay);
  return tanimGetir(db, id);
}

interface SeriKaynagi { parca: string; emirNo: string }

// Emirsiz önizlemede emir no bilinmez; boş bırakılırsa numara gerçeğe benzer ama yanlış görünür, yer tutucu yazılır.
const EMIR_YER_TUTUCUSU = '{EMIR}';

async function seriKaynagi(db: Db, t: s.TanimSatiri, emirId: number | null): Promise<SeriKaynagi> {
  const malzeme = await malzemeOzeti(db, t.malzemeId);
  if (malzeme === null) throw gecersiz('Tanımın malzemesi bulunamadı.');
  if (emirId === null) return { parca: malzeme.kod, emirNo: EMIR_YER_TUTUCUSU };
  const emir = await uretimEmriOzeti(db, emirId);
  if (emir === null) throw bulunamadi('Üretim emri bulunamadı.');
  // MRK-07: seri yalnız açık emirde ve tanımın malzemesinin emrinde verilir.
  if (emir.malzemeNo !== t.malzemeId) throw gecersiz('Bu emir tanımın malzemesi için açılmamış.');
  if (!(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) throw gecersiz('Emir açık değil; seri verilmez.');
  // MRK-16 (3788): emre özel tanım yalnız kendi emrinde, revizyonlu tanım yalnız o revizyonla sabitlenmiş emirde seri verir.
  if (t.uretimEmriId !== null && t.uretimEmriId !== emir.id) throw gecersiz('Bu tanım başka bir emre özel; seri verilmez.');
  if (t.cizimRevizyonKodu !== null && revizyonAnahtari(t.cizimRevizyonKodu) !== revizyonAnahtari(parcaRevizyonuMetni(emir.parcaRevizyonKodu))) {
    throw gecersiz(`Bu tanım teknik resim ${t.cizimRevizyonKodu} revizyonu için; emrin revizyonu farklı, seri verilmez.`);
  }
  return { parca: malzeme.kod, emirNo: emir.emirNo };
}

export async function tanimEmirleri(db: Db, tanimId: number): Promise<TanimEmirleriCevabi> {
  const t = await varOlanTanim(db, tanimId);
  const emirler = (await acikEmirler(db)).filter((e) => e.malzemeNo === t.malzemeId);
  return { emirler: emirler.map((e) => ({ id: e.id, emirNo: e.emirNo, adet: e.adet, durum: e.durum })) };
}

const EMIR_ARAMA_SINIRI = 20;

async function emirSecimleri(db: Db, emirler: readonly { id: number; emirNo: string; malzemeNo: number; adet: number; durum: string }[]): Promise<EmirSecimi[]> {
  const malzemeler = await malzemeOzetleri(db, [...new Set(emirler.map((e) => e.malzemeNo))]);
  const sonuc: EmirSecimi[] = [];
  for (const e of emirler) {
    const ozet = await uretimEmriOzeti(db, e.id);
    sonuc.push({
      id: e.id, emirNo: e.emirNo, malzemeId: e.malzemeNo, malzemeKodu: malzemeler.get(e.malzemeNo)?.kod ?? null, adet: e.adet, durum: e.durum,
      cizimRevizyonKodu: parcaRevizyonuMetni(ozet?.parcaRevizyonKodu ?? null),
    });
  }
  return sonuc;
}

// Açık emirler emir no ya da parça no parçasıyla; malzemesi olmayan (rotasız) emir markalanmaz, listelenmez.
// Terminalde okutulan kod da aranır: emir kodu (UE:12) ve emrini karekodunda taşıyan kâğıtlar (malzeme kartı, malzeme etiketi: CM1/RP:4/UE:12/...).
// Elle yazılan kart adı emir numarası ve sırasıdır (<emir no>-P1). Emri yazmayan RP: ve TS: kodu buradan çözülmez (ADR 0006); metin olarak aranır.
function okutulanEmir(metin: string): number | string {
  const k = kodTuru(metin);
  if (k.tur === 'uretim-emri' && k.bicim === 'kimlik') return Number(k.deger);
  const ue = cm1Coz(metin)?.alanlar.find((a) => a.anahtar === 'UE')?.deger;
  if (ue !== undefined && /^\d{1,9}$/.test(ue)) return Number(ue);
  if (k.tur === 'uretim-emri') return k.deger;
  const etiket = /^(.+)-P\d+$/i.exec(metin.trim());
  return etiket === null ? metin : etiket[1]!;
}

export async function emirAra(db: Db, metin: string): Promise<EmirAraCevabi> {
  const okutulan = okutulanEmir(metin);
  if (typeof okutulan === 'number') {
    const emir = await uretimEmriOzeti(db, okutulan);
    if (emir === null || emir.malzemeNo === null || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) return { emirler: [] };
    return { emirler: await emirSecimleri(db, [{ id: emir.id, emirNo: emir.emirNo, malzemeNo: emir.malzemeNo, adet: emir.adet, durum: emir.durum }]) };
  }
  const aranan = okutulan.toLocaleUpperCase('tr');
  const bulunan = (await acikEmirler(db))
    .flatMap((e) => (e.malzemeNo == null ? [] : [{ ...e, malzemeNo: e.malzemeNo }]))
    .filter((e) => e.emirNo.toLocaleUpperCase('tr').includes(aranan) || e.parcaNo.toLocaleUpperCase('tr').includes(aranan))
    .sort((a, b) => Number(b.emirNo.toLocaleUpperCase('tr') === aranan) - Number(a.emirNo.toLocaleUpperCase('tr') === aranan))
    .slice(0, EMIR_ARAMA_SINIRI);
  return { emirler: await emirSecimleri(db, bulunan) };
}

async function acikEmirSecimi(db: Db, emirId: number): Promise<EmirSecimi> {
  const emir = await uretimEmriOzeti(db, emirId);
  if (emir === null) throw bulunamadi('Üretim emri bulunamadı.');
  if (emir.malzemeNo === null) throw gecersiz('Bu emrin malzeme kartı yok; markalanmaz.');
  const [secim] = await emirSecimleri(db, [{ id: emir.id, emirNo: emir.emirNo, malzemeNo: emir.malzemeNo, adet: emir.adet, durum: emir.durum }]);
  if (secim === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  return secim;
}

// Emrin adımları sırasıyla; istasyonu markalama tipinde olan adım işaretlidir (ekran varsayılan olarak yalnız onları gösterir).
export async function emirOperasyonlari(db: Db, emirId: number): Promise<OperasyonlarCevabi> {
  if ((await uretimEmriOzeti(db, emirId)) === null) throw bulunamadi('Üretim emri bulunamadı.');
  // 5453: kalite kararı bekleyen rework ve tekrar adımı seçilemez.
  const gizli = await gizliAdimlar(db, [emirId]);
  const adimlar = (await emirAdimlari(db, [emirId])).filter((a) => !gizli.has(a.isEmriId));
  const istasyon = new Map((await istasyonListesi(db, { pasiflerDahil: true })).map((i) => [i.id, i]));
  return {
    operasyonlar: adimlar.map((a) => {
      const i = a.istasyonId === null ? undefined : istasyon.get(a.istasyonId);
      return { opNo: a.opNo, ad: a.ad, istasyonKodu: i?.kod ?? null, markalama: i === undefined ? null : i.tip === 'markalama' };
    }),
  };
}

// 4072: markalama istasyonuna giden operasyonlar, tanımı olmasa da Markalama ekranına gelir. Adım istasyona, o istasyonun
// makinesine ya da kaynağı boşsa varsayılan istasyonu markalama olan operasyon tipine bağlıysa sayılır (kişi ve fason adımı
// sayılmaz). Rota aynı kattadır (ADR 0006): adımları rota verir, bağı kablolama/markalama.ts kurar; bağ yoksa liste boştur.
export interface KaynakAdimi extends MarkalamaOperasyonu { istasyonId: number | null; makineId: number | null; operasyonTipiId: number }
export type KaynakAdimCozucusu = (
  db: Db, k: { istasyonIdleri: readonly number[]; makineIdleri: readonly number[]; operasyonTipiIdleri: readonly number[] },
) => Promise<readonly KaynakAdimi[]>;
let kaynakAdimlari: KaynakAdimCozucusu | null = null;
export function kaynakAdimCozucusuKaydet(cozucu: KaynakAdimCozucusu | null): KaynakAdimCozucusu | null {
  const onceki = kaynakAdimlari;
  kaynakAdimlari = cozucu;
  return onceki;
}

export async function istasyonOperasyonlari(db: Db): Promise<IstasyonOperasyonlariCevabi> {
  const istasyonlar = (await istasyonListesi(db, { pasiflerDahil: false })).filter((i) => i.tip === 'markalama');
  if (kaynakAdimlari === null || istasyonlar.length === 0) return { operasyonlar: [] };
  const kod = new Map(istasyonlar.map((i): [number, string] => [i.id, i.kod]));
  const makineIstasyonu = new Map((await makineListesi(db, { pasiflerDahil: false }))
    .flatMap((m): [number, number][] => (m.istasyonId !== null && kod.has(m.istasyonId) ? [[m.id, m.istasyonId]] : [])));
  const tipIstasyonu = new Map((await operasyonTipleri(db))
    .flatMap((t): [number, number][] => (t.varsayilanIstasyonId !== null && kod.has(t.varsayilanIstasyonId) ? [[t.id, t.varsayilanIstasyonId]] : [])));
  const adimlar = await kaynakAdimlari(db, { istasyonIdleri: [...kod.keys()], makineIdleri: [...makineIstasyonu.keys()], operasyonTipiIdleri: [...tipIstasyonu.keys()] });
  const malzemeIdleri = [...new Set(adimlar.map((a) => a.malzemeId))];
  const malzemeler = await malzemeOzetleri(db, malzemeIdleri);
  const tanimlar = malzemeIdleri.length === 0 ? [] : await s.tanimlariOku(db, null);
  const operasyonlar = adimlar.map((a) => {
    const istasyonId = a.istasyonId ?? (a.makineId === null ? undefined : makineIstasyonu.get(a.makineId)) ?? tipIstasyonu.get(a.operasyonTipiId) ?? null;
    // Operasyonu bilinmeyen eski tanım kayıtlı numarasıyla eşlenir (tanimlariKur ile aynı kural).
    const bagli = tanimlar.filter((t) => t.malzemeId === a.malzemeId && (t.operasyonId === null ? t.opNo === a.kayitliOpNo : t.operasyonId === a.operasyonId));
    const son = bagli.filter((t) => t.aktif).at(-1) ?? bagli.at(-1);
    return {
      malzemeId: a.malzemeId, malzemeKodu: malzemeler.get(a.malzemeId)?.kod ?? null, opNo: a.opNo, ad: a.ad ?? `Op ${String(a.opNo)}`,
      istasyonKodu: istasyonId === null ? null : kod.get(istasyonId) ?? null, tanimSayisi: bagli.length, tanimId: son?.id ?? null,
    };
  });
  return { operasyonlar };
}

// Emirsiz tanım: malzemenin yürürlükteki rotası. Rota istasyonu buradan okunmaz; markalama işareti boştur.
export async function malzemeOperasyonlari(db: Db, malzemeId: number): Promise<OperasyonlarCevabi> {
  const ops = await yururlukteOperasyonlar(db, [malzemeId]);
  return { operasyonlar: ops.map((o) => ({ opNo: o.opNo, ad: o.ad ?? `Op ${o.opNo}`, istasyonKodu: null, markalama: null })) };
}

// Çizim uçları markalama sayfasına açılmaz; görevli yalnız işaretlediği parçanın modelini buradan görür. Tanımı olmayan malzemenin modeli
// yeni tanım yazanındır: yalnız sayfayı gören rol bütün malzemelerin modellerini gezemez.
async function modelKapsami(db: Db, kullanici: Kullanici, malzemeId: number): Promise<void> {
  if (!islemVarMi(kullanici, 'markalama.tanim-yaz') && (await s.tanimlariOku(db, malzemeId)).length === 0) throw yetkiYok('Bu malzemenin markalama tanımı yok.');
}
export async function modeller(db: Db, kullanici: Kullanici, malzemeId: number): Promise<MarkalamaModelleriCevabi> {
  await modelKapsami(db, kullanici, malzemeId);
  const l = await malzemeninGorunurRevizyonlari(db, kullanici, malzemeId, MODEL_BICIMLERI);
  return { modeller: l.map(({ dosyaTuru, ...m }): MarkalamaModeli => ({ ...m, bicim: dosyaTuru as MarkalamaModeli['bicim'] })), taslakGorur: taslagiGorur(kullanici) };
}
export async function modelDosyasi(db: Db, kullanici: Kullanici, g: { malzemeId: number; belgeId: number; revizyonId: number }): Promise<IkiliCevap> {
  await modelKapsami(db, kullanici, g.malzemeId);
  return malzemeninGorunurDosyasi(db, kullanici, g.malzemeId, MODEL_BICIMLERI, g.belgeId, g.revizyonId);
}

// İşin tanımı (MRK-14): emir ve operasyon için. Terminal ve markalama terminali bununla okur; seçimi sunucu yapar.
// Operasyon numarası bugünkü rotadan okunur: tanım operasyon kimliğiyle bağlıysa numara değişse de aynı adımdadır.
// Hedef ya numaradır ya da bir tanımın kendi adımı (seri verilirken).
// Tanımın bugünkü operasyon numarası.
const opNumarasi = (t: s.TanimSatiri, guncel: ReadonlyMap<number, number>): number =>
  (t.operasyonId === null ? undefined : guncel.get(t.operasyonId)) ?? t.opNo;
const guncelNumaralar = async (db: Db, malzemeId: number): Promise<ReadonlyMap<number, number>> =>
  new Map((await yururlukteOperasyonlar(db, [malzemeId])).map((o): [number, number] => [o.operasyonId, o.opNo]));

// Emrin iptal edilmemiş operasyonları, kalıcı kimliğiyle.
async function emrinOperasyonlari(db: Db, emirId: number): Promise<{ isEmriId: number; opNo: number; operasyonId: number | null }[]> {
  const adimlar = (await emirAdimlari(db, [emirId])).filter((a) => a.durum !== 'iptal');
  const kimlikler = await isEmriOperasyonKimlikleri(db, adimlar.map((a) => a.isEmriId));
  return adimlar.map((a) => ({ isEmriId: a.isEmriId, opNo: a.opNo, operasyonId: kimlikler.get(a.isEmriId) ?? null }));
}

// Emrin bir operasyonunda seri durumu. Sayım tanım değil operasyon başınadır: iş ortasında emre özel tanım açılırsa verilenler sıfırlanmaz;
// aynı emrin öteki markalama operasyonu karışmaz.
async function operasyonSiniri(db: Db, t: s.TanimSatiri, emir: { id: number; adet: number }): Promise<{ giris: OperasyonGirisi | null; sinir: SeriSiniri }> {
  const guncel = await guncelNumaralar(db, t.malzemeId);
  const opNo = opNumarasi(t, guncel);
  const tanimIdleri = (await s.tanimlariOku(db, t.malzemeId)).filter((x) => opNumarasi(x, guncel) === opNo).map((x) => x.id);
  const adim = tanimAdimi(await emrinOperasyonlari(db, emir.id), { opNo, operasyonId: t.operasyonId });
  const giris = adim === null ? null : await operasyonGirisi(db, emir.id, adim.isEmriId);
  const { verilen, iyi } = await s.verilenSeriler(db, emir.id, tanimIdleri);
  return {
    giris,
    sinir: seriSiniri({ hedef: giris?.hedef ?? emir.adet, giren: giris?.giren ?? null, ilkAdim: giris?.ilkAdim ?? true, onayBekleyen: giris?.onayBekleyen ?? 0, verilen, iyi }),
  };
}

// Emrin hurdasına bağlı birimler, yazıldığı iş emriyle; aynı parçanın öteki numarası bağlandığı birimi taşır. İş emri bağı tutulmadan önce
// hatalı markalanan birim tanımının operasyonundan bulunur. Emre yazılmamış birim gelmez.
export interface BagliHurda { birimId: number; seriNo: string; tanimId: number; isEmriId: number; ayniBirimId: number | null }
export async function bagliHurdalar(db: Db, uretimEmriId: number): Promise<BagliHurda[]> {
  const birimler = await s.hurdaBirimleri(db, uretimEmriId);
  const eskiler = birimler.filter((b) => b.eskiHatali);
  const yeri = new Map<number, number>();
  if (eskiler.length > 0) {
    const adimlar = await emrinOperasyonlari(db, uretimEmriId);
    for (const malzemeId of new Set(eskiler.map((b) => b.malzemeId))) {
      const guncel = await guncelNumaralar(db, malzemeId);
      for (const t of await s.tanimlariOku(db, malzemeId)) {
        const adim = tanimAdimi(adimlar, { opNo: opNumarasi(t, guncel), operasyonId: t.operasyonId });
        if (adim !== null) yeri.set(t.id, adim.isEmriId);
      }
    }
  }
  return birimler.flatMap((b) => {
    const isEmriId = b.isEmriId ?? (b.eskiHatali ? yeri.get(b.tanimId) : undefined);
    return isEmriId === undefined ? [] : [{ birimId: b.id, seriNo: b.seriNo, tanimId: b.tanimId, isEmriId, ayniBirimId: b.ayniBirimId }];
  });
}

// Üretim emirleri sayım düzeltmesinde operasyonun hurdasını, ona bağlı parçaların altına indirmez.
export async function hataliMarkaHurdalari(db: Db, uretimEmriId: number): Promise<{ opNo: number; adet: number; seriler: string[] }[]> {
  const bagli = await bagliHurdalar(db, uretimEmriId);
  if (bagli.length === 0) return [];
  return (await emrinOperasyonlari(db, uretimEmriId)).flatMap((a) => {
    const burada = bagli.filter((b) => b.isEmriId === a.isEmriId);
    return burada.length === 0 ? [] : [{ opNo: a.opNo, adet: burada.filter((b) => b.ayniBirimId === null).length, seriler: burada.map((b) => b.seriNo) }];
  });
}

async function emirdekiSecim(db: Db, emir: EmirSecimi, hedef: number | s.TanimSatiri): Promise<TanimSecimi> {
  const satirlar = await s.tanimlariOku(db, emir.malzemeId);
  const guncel = await guncelNumaralar(db, emir.malzemeId);
  const no = (t: s.TanimSatiri) => opNumarasi(t, guncel);
  const opNo = typeof hedef === 'number' ? hedef : no(hedef);
  return tanimSec(satirlar.filter((t) => no(t) === opNo), emir.id, emir.cizimRevizyonKodu);
}

export async function isTanimi(db: Db, emirId: number, opNo: number): Promise<IsTanimiCevabi> {
  const emir = await acikEmirSecimi(db, emirId);
  const secim = await emirdekiSecim(db, emir, opNo);
  if (secim.durum !== 'bulundu') return { durum: secim.durum, tanim: null, emir };
  return { durum: 'bulundu', tanim: await tanimGetir(db, secim.id), emir };
}

// MRK-16 (3788): seri yalnız emrin o operasyonu için seçilen tanımdan verilir; emre özel ya da revizyonlu tanım varken genel tanımla
// seri alınamaz (ekranı atlayan istek de).
async function seciliTanimDenetle(db: Db, t: s.TanimSatiri, emirId: number): Promise<EmirSecimi> {
  const emir = await acikEmirSecimi(db, emirId);
  const secim = await emirdekiSecim(db, emir, t);
  if (secim.durum !== 'bulundu' || secim.id !== t.id) throw gecersiz('Bu emirde bu operasyon için başka bir markalama tanımı geçerli; seri verilmez.');
  return emir;
}

// Sıradaki numaralar sayacı tüketmez; gün sunucunun tesis günüdür.
export async function onizleme(db: Db, tanimId: number, emirId: number | null): Promise<OnizlemeCevabi> {
  const t = await varOlanTanim(db, tanimId);
  const k = await seriKaynagi(db, t, emirId);
  const gun = tesisGunu(Date.now());
  // Emir kapsamında emirsiz önizleme, yeni açılacak bir emrin ilk numaralarıdır.
  const yeniEmir = emirId === null && t.sayacKapsami === 'emir';
  const son = yeniEmir ? null : await s.sonSira(db, t.malzemeId, kapsamAnahtari(t.sayacKapsami, emirId ?? 0, gun));
  const ilk = son === null ? t.baslangicSirasi : son + 1;
  return { numaralar: [0, 1, 2].map((i) => seriNoUret(t.seriSablonu, { parca: k.parca, emir: k.emirNo, gun }, ilk + i)) };
}

export async function markala(db: Db, kullanici: Kullanici, g: MarkalaGovdesi): Promise<MarkalaCevabi> {
  const nedenHatasi = hataliNedeniHatasi(g.sonuc, g.hurdaNedeniId);
  if (nedenHatasi !== null) throw dogrulama(nedenHatasi, 'hurdaNedeniId');
  const yazimHatasi = yenidenYazimHatasi(g.sonuc, g.yenidenYazim);
  if (yazimHatasi !== null) throw dogrulama(yazimHatasi, 'yenidenYazim');
  const t = await varOlanTanim(db, g.tanimId);
  if (!t.aktif) throw gecersiz('Bu markalama tanımı pasif; seri verilmez.');
  const alanlar = (await s.alanlariOku(db, [t.id])).get(t.id) ?? [];
  if (!seriAlaniVarMi(alanlar)) throw gecersiz('Bu tanımda seri no taşıyan marka yok; seri verilmez.');
  const k = await seriKaynagi(db, t, g.uretimEmriId);
  const emir = await seciliTanimDenetle(db, t, g.uretimEmriId);
  // MRK-12, 2036 a: seri yalnız markalama istasyonunda verilir; istasyon zorunlu, kayıtlı, aktif ve tipi markalama (yabancı anahtar Aşama 2'de).
  // Seri alma yetkisi rol düzeyindedir (2030); hangi tezgâhta verildiğini bu kural sınırlar.
  if (g.istasyonId === null) throw dogrulama('Markalama istasyonu seçin; seri yalnız markalama istasyonunda verilir.', 'istasyonId');
  const istasyon = await istasyonGetir(db, g.istasyonId);
  if (istasyon === null) throw dogrulama('İstasyon bulunamadı.', 'istasyonId');
  if (!istasyon.aktif) throw dogrulama('İstasyon pasif; seri verilmez.', 'istasyonId');
  if (istasyon.tip !== 'markalama') throw dogrulama('Bu istasyon markalama istasyonu değil; seri verilmez.', 'istasyonId');
  const gun = tesisGunu(Date.now());
  const sira = await s.sayaciArtir(db, t.malzemeId, kapsamAnahtari(t.sayacKapsami, g.uretimEmriId, gun), t.baslangicSirasi);
  const seriNo = seriNoUret(t.seriSablonu, { parca: k.parca, emir: k.emirNo, gun }, sira);
  // Yeniden yazım sürerken başka istasyon numara almış ya da gün değişmiş olabilir; parçadaki numara kayıttakinden ayrılmasın.
  const numaraHatasi = g.yenidenYazim === null ? null : numaraDegistiHatasi(g.yenidenYazim.seriNo, seriNo);
  if (numaraHatasi !== null) throw cakisma(numaraHatasi);
  // Sayaç satırı kilitlendikten sonra okunur: iki istasyon son parçaya aynı anda numara alamaz. Ret bütün işlemi geri alır, sayaç ilerlemez.
  const { giris, sinir } = await operasyonSiniri(db, t, emir);
  const asim = seriAsimi(sinir, g.sonuc);
  if (asim !== null && g.asimGerekcesi === null) throw cakisma(asim, { seriAsimi: sinir });
  const uzunluk = seriUzunlukHatasi(seriNo);
  if (uzunluk !== null) throw gecersiz(uzunluk);
  const iyi = g.sonuc === 'iyi';
  const birim = await kisitKorumali(
    { markalama_birimi_seri_tekil: 'Bu seri no daha önce verilmiş; şablonu ya da başlangıç sırasını denetleyin.' },
    () => s.birimEkle(db, {
      seriNo, tanimId: t.id, malzemeId: t.malzemeId, uretimEmriId: g.uretimEmriId, istasyonId: g.istasyonId, sira,
      durum: iyi ? 'saglam' : 'hurda', hurdaIsEmriId: iyi ? null : giris?.isEmriId ?? null,
    }, kullanici.id),
  );
  await s.olayYaz(db, birim.id, iyi ? 'markalandi' : 'hatali_markalama', kullanici.id, { aciklama: asim === null || g.asimGerekcesi === null ? null : asimNotu(sinir, g.asimGerekcesi) });
  if (g.yenidenYazim !== null) await s.olayYaz(db, birim.id, 'yeniden_yazildi', kullanici.id, { aciklama: g.yenidenYazim.neden });
  const verilen = sinir.verilen + 1;
  if (g.hurdaNedeniId === null) return { ...birim, uyari: null, verilen };
  // Hurda emrin sayımıdır (telafi ve stok oradan okur); ikinci bir hurda hesabı tutulmaz.
  if (giris === null) throw cakisma('Bu emirde bu operasyon yok; hatalı markalama emrin hurdasına yazılamaz, numara verilmedi.');
  const { uyari } = await markalamaHurdasi(db, kullanici.id, {
    uretimEmriId: g.uretimEmriId, isEmriId: giris.isEmriId, hurdaNedeniId: g.hurdaNedeniId, refakatPartisiId: g.refakatPartisiId,
  });
  await s.olayYaz(db, birim.id, 'hurda', kullanici.id, { hurdaNedeniId: g.hurdaNedeniId });
  return { ...birim, uyari, verilen };
}

// MRK-06: okutulan numara bu tanımda markalanmış olmalı; hurda birim doğrulanmaz. Yinelenen okutma kaydı değiştirmez.
export async function dogrula(db: Db, kullanici: Kullanici, g: DogrulaGovdesi): Promise<MarkalamaBirimi> {
  const birim = await s.seridenBirimOku(db, g.seriNo, true);
  if (birim === null || birim.tanimId !== g.tanimId) throw bulunamadi('Bu numara bu işte markalanmamış.');
  if (birim.durum === 'hurda') throw gecersiz('Hurdaya ayrılmış birim doğrulanmaz.');
  if (birim.dogrulamaZamani !== null) return birim;
  const yeni = await s.birimDogrulandi(db, birim.id);
  if (yeni === null) throw bulunamadi(BIRIM_YOK);
  await s.olayYaz(db, birim.id, 'dogrulandi', kullanici.id);
  return yeni;
}

// MRK-23: numarası verilmiş parçanın markası yeniden yazıldı. Durum ve sayım değişmez; red, rework ve hurda kendi yollarından yürür.
export async function yenidenYazildi(db: Db, kullanici: Kullanici, id: number, g: YenidenYazildiGovdesi): Promise<MarkalamaBirimi> {
  const birim = await s.birimOku(db, id, true);
  if (birim === null) throw bulunamadi(BIRIM_YOK);
  if (birim.surum !== g.surum) throw eskiSurum();
  if (birim.durum !== 'saglam') throw gecersizGecis(birim.durum);
  const yeni = await s.birimYenidenYazildi(db, id);
  if (yeni === null) throw bulunamadi(BIRIM_YOK);
  await s.olayYaz(db, id, 'yeniden_yazildi', kullanici.id, { aciklama: g.neden });
  return yeni;
}

export const gecersizGecis = (durum: BirimDurumu) => cakisma(`Birim "${durumAdi(durum)}" durumundayken bu kayıt girilemez.`);

export async function durumDegistir(db: Db, kullanici: Kullanici, id: number, g: DurumGovdesi): Promise<MarkalamaBirimi> {
  const birim = await s.birimOku(db, id, true);
  if (birim === null) throw bulunamadi(BIRIM_YOK);
  if (birim.surum !== g.surum) throw eskiSurum();
  const hedef = durumGecisi(birim.durum, g.komut);
  if (hedef === null) throw gecersizGecis(birim.durum);
  const yeni = await s.birimDurumuYaz(db, id, hedef);
  if (yeni === null) throw bulunamadi(BIRIM_YOK);
  await s.olayYaz(db, id, g.komut, kullanici.id, { aciklama: g.aciklama });
  return yeni;
}

const DURUM_ADLARI: Readonly<Record<BirimDurumu, string>> = { saglam: 'sağlam', red: 'red', rework: 'rework', hurda: 'hurda' };
const durumAdi = (d: BirimDurumu): string => DURUM_ADLARI[d];

export async function birimGetir(db: Db, id: number): Promise<BirimAyrintisi> {
  const birim = await s.birimOku(db, id);
  if (birim === null) throw bulunamadi(BIRIM_YOK);
  const emir = await uretimEmriOzeti(db, birim.uretimEmriId);
  const olaylar = await s.olaylariOku(db, id);
  const kisiler = await kisiAdlari(db, olaylar.map((o) => o.kisiId));
  const nedenIdleri = [...new Set(olaylar.flatMap((o) => (o.hurdaNedeniId === null ? [] : [o.hurdaNedeniId])))];
  const nedenler = new Map<number, string>();
  for (const nid of nedenIdleri) {
    const n = await hurdaNedeniGetir(db, nid);
    if (n !== null) nedenler.set(nid, `${n.kod} · ${n.ad}`);
  }
  const hurda = birim.durum !== 'hurda' ? null : (await s.hurdaBirimleri(db, birim.uretimEmriId)).find((b) => b.id === id) ?? null;
  const bagli = hurda === null ? undefined : (await bagliHurdalar(db, birim.uretimEmriId)).find((b) => b.birimId === id);
  const hurdaOpNo = bagli === undefined ? null : (await emirAdimlari(db, [birim.uretimEmriId])).find((a) => a.isEmriId === bagli.isEmriId)?.opNo ?? null;
  const ayni = bagli?.ayniBirimId == null ? null : await s.birimOku(db, bagli.ayniBirimId);
  return {
    ...birim, emirNo: emir?.emirNo ?? null,
    hurda: hurda === null || (bagli === undefined && hurda.yazilmamaNedeni === null) ? null : { opNo: hurdaOpNo, ayniSeriNo: ayni?.seriNo ?? null, yazilmamaNedeni: hurda.yazilmamaNedeni },
    olaylar: olaylar.map((o) => ({
      ...o, kisiAd: kisiler.get(o.kisiId) ?? null, hurdaNedeni: o.hurdaNedeniId === null ? null : nedenler.get(o.hurdaNedeniId) ?? null,
    })),
  };
}

export async function birimler(
  db: Db, q: { seriNo?: string | undefined; emirId?: number | undefined; tanimId?: number | undefined; durum?: BirimDurumu | undefined },
): Promise<BirimlerCevabi> {
  const satirlar = await s.birimleriOku(
    db, { seriNo: q.seriNo ?? null, emirId: q.emirId ?? null, tanimId: q.tanimId ?? null, durum: q.durum ?? null }, BIRIM_LISTE_SINIRI,
  );
  const emirler = [...new Set(satirlar.map((b) => b.uretimEmriId))];
  const [ozetler, lotlar] = [await uretimEmriOzetleri(db, emirler), await lotlariOku(db, emirler)];
  const izler = new Map((await s.birimIzleri(db, satirlar.map((b) => b.id))).map((x) => [x.birimId, x]));
  const kisiler = await kisiAdlari(db, [...new Set([...izler.values()].map((x) => x.kisiId))]);
  return {
    birimler: satirlar.map((b) => ({
      ...b, revizyon: parcaRevizyonuMetni(ozetler.get(b.uretimEmriId)?.parcaRevizyonKodu ?? null), uretimLotlari: [...lotlar.get(b.uretimEmriId)?.uretim ?? []],
      markalayan: kisiler.get(izler.get(b.id)?.kisiId ?? 0) ?? null, aciklama: izler.get(b.id)?.aciklama ?? null,
    })),
  };
}

// Olmayan emrin özeti sıfırlarla dönmez: sıfır "hiç markalanmadı" demektir, emrin yokluğu bulunamadıdır.
export async function emirOzeti(db: Db, emirId: number, tanimId: number | null): Promise<EmirOzetiCevabi> {
  const emir = await uretimEmriOzeti(db, emirId);
  if (emir === null) throw bulunamadi('Üretim emri bulunamadı.');
  const satirlar = await s.emirSayilari(db, emirId, tanimId);
  const sayilar = { saglam: 0, red: 0, rework: 0, hurda: 0 };
  let dogrulanan = 0;
  for (const r of satirlar) { sayilar[r.durum] = r.adet; dogrulanan += r.dogrulanan; }
  const sinir = tanimId === null ? null : (await operasyonSiniri(db, await varOlanTanim(db, tanimId), { id: emirId, adet: emir.adet })).sinir;
  return { uretimEmriId: emirId, sayilar, dogrulanan, sinir };
}

const DURUM_ACIKLAMASI: Readonly<Record<BirimDurumu, string>> = { saglam: 'Sağlam', red: 'Red', rework: 'Rework', hurda: 'Hurda' };

export async function seriKayitAra(db: Db, q: string, sinir: number): Promise<KayitAramaSonucu[]> {
  const birimler = await s.seriKayitAra(db, q, sinir);
  const nolar = await emirNolari(db, [...new Set(birimler.map((b) => b.uretimEmriId))]);
  return birimler.map((b) => ({
    anahtar: String(b.id),
    baslik: b.seriNo,
    aciklama: [nolar.get(b.uretimEmriId), DURUM_ACIKLAMASI[b.durum]].filter((x) => x !== undefined).join(' · '),
    yol: `/markalama/izleme?seri=${encodeURIComponent(b.seriNo)}`,
  }));
}

// 4527: emrin üretim ve hammadde lotları stoktadır; stok üst kattadır (ADR 0006), bağı kablolama.ts kurar. Bağ yoksa lot listesi boştur.
export interface EmirLotu { malzemeId: number; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; miktar: string }
export interface EmirLotlari { uretim: readonly string[]; hammadde: readonly EmirLotu[] }
export type EmirLotCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<ReadonlyMap<number, EmirLotlari>>;
let emirLotlari: EmirLotCozucusu | null = null;
// Önceki çözücüyü döner (test kurup geri koyar).
export function emirLotCozucusuKaydet(cozucu: EmirLotCozucusu | null): EmirLotCozucusu | null {
  const onceki = emirLotlari;
  emirLotlari = cozucu;
  return onceki;
}

// 4527: emrin sevkleri sevkiyattadır (üst kat); bağı kablolama.ts kurar. Bağ yoksa hiçbir emir sevk edilmemiş görünür.
export interface EmirSevki { isId: number | null; kalemId: number; tarih: string; durum: 'havuzda' | 'planlandi' | 'yolda' | 'tamamlandi'; adet: string | null; firmaAdi: string | null; bizimArac?: boolean }
export type EmirSevkCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<ReadonlyMap<number, readonly EmirSevki[]>>;
let emirSevkleri: EmirSevkCozucusu | null = null;
export function emirSevkCozucusuKaydet(cozucu: EmirSevkCozucusu | null): EmirSevkCozucusu | null {
  const onceki = emirSevkleri;
  emirSevkleri = cozucu;
  return onceki;
}
const sevkleriOku = async (db: Db, emirIdleri: readonly number[]): Promise<ReadonlyMap<number, readonly EmirSevki[]>> =>
  emirSevkleri === null || emirIdleri.length === 0 ? new Map() : emirSevkleri(db, emirIdleri);

const lotlariOku = async (db: Db, emirIdleri: readonly number[]): Promise<ReadonlyMap<number, EmirLotlari>> =>
  emirLotlari === null || emirIdleri.length === 0 ? new Map() : emirLotlari(db, emirIdleri);

// Emirden sevk edilen ürün adedi; hangi serinin gittiği tutulmaz. Sevk yoksa ya da adedi bilinmiyorsa boş.
export async function emrinSevkAdedi(db: Db, emirId: number): Promise<string | null> {
  const adetler = ((await sevkleriOku(db, [emirId])).get(emirId) ?? []).flatMap((x) => (x.durum === 'tamamlandi' && x.adet !== null ? [Number(x.adet)] : []));
  return adetler.length === 0 ? null : adetMetni(String(adetler.reduce((n, a) => n + a, 0)));
}

// 4527: markalanan malzemeler. Bir dönemde markalanan grup sayısı emir sayısı kadardır; süzgeç ve sayfa bellekte, sınırın üstü kesilir.
const GRUP_SINIRI = 2000;
export async function markalananMalzemeler(db: Db, q: MarkalananMalzemeSorgusuCikti, islemler: readonly string[]): Promise<MarkalananMalzemelerCevabi> {
  const metin = q.metin ?? null;
  const gun = DONEM_GUNLERI[q.donem];
  const tum = await s.markalamaGruplari(db, { gun, seri: null }, GRUP_SINIRI + 1);
  const toplamSinirli = tum.length > GRUP_SINIRI;
  const gruplar = tum.slice(0, GRUP_SINIRI);
  let secili = gruplar;
  let nolar = await emirNolari(db, gruplar.map((g) => g.uretimEmriId));
  if (metin !== null) {
    const aranan = metin.toLocaleUpperCase('tr');
    // Seri araması en yeni grup sınırına bağlı değildir: şikâyette eski parçanın serisi aranır.
    const seriyle = await s.markalamaGruplari(db, { gun, seri: metin }, GRUP_SINIRI);
    const anahtar = (g: { uretimEmriId: number; tanimId: number }): string => `${String(g.uretimEmriId)}-${String(g.tanimId)}`;
    const birlesik = new Map(seriyle.map((g) => [anahtar(g), g]));
    for (const g of gruplar) if ((nolar.get(g.uretimEmriId) ?? '').toLocaleUpperCase('tr').includes(aranan)) birlesik.set(anahtar(g), g);
    secili = [...birlesik.values()].sort((a, b) => (a.sonZaman < b.sonZaman ? 1 : a.sonZaman > b.sonZaman ? -1 : 0));
    nolar = await emirNolari(db, secili.map((g) => g.uretimEmriId));
  }
  // Sevk süzgeci bütün gruplara bakar; süzgeçsizde sevk yalnız sayfadaki emirler için okunur.
  const sevkTumu = q.sevk === 'hepsi' ? null : await sevkleriOku(db, secili.map((g) => g.uretimEmriId));
  if (sevkTumu !== null) secili = secili.filter((g) => sevkSuzgecindenGecer(q.sevk, sevkTumu.get(g.uretimEmriId)?.length ?? 0));
  const sirali = bellekteSirala(secili, q, { emir: (g) => nolar.get(g.uretimEmriId) ?? null, seri: (g) => g.ilkSeri, adet: (g) => g.saglam });
  const sayfaBoyu = Math.min(q.sayfaBoyu ?? VARSAYILAN_SAYFA_BOYU, AZAMI_SAYFA_BOYU);
  const sonSayfa = Math.max(1, Math.ceil(secili.length / sayfaBoyu));
  const sayfa = Math.min(q.sayfa, sonSayfa);
  const sayfadaki = sirali.slice((sayfa - 1) * sayfaBoyu, sayfa * sayfaBoyu);
  const emirler = [...new Set(sayfadaki.map((g) => g.uretimEmriId))];
  const sevkler = sevkTumu ?? await sevkleriOku(db, emirler);
  const lotlar = await lotlariOku(db, emirler);
  const malzemeler = await malzemeOzetleri(db, [...sayfadaki.map((g) => g.malzemeId), ...[...lotlar.values()].flatMap((l) => l.hammadde).map((l) => l.malzemeId)]);
  const ozetler = await uretimEmriOzetleri(db, emirler);
  const sablonlar = new Map((await s.tanimlariOku(db, null)).map((t) => [t.id, t.seriSablonu]));
  const izler = new Map((await s.grupIzleri(db, emirler)).map((x) => [`${String(x.uretimEmriId)}-${String(x.tanimId)}`, x]));
  const kisiler = await kisiAdlari(db, [...new Set([...izler.values()].flatMap((x) => x.kisiler))]);
  // Müşteri adı sevkiyatı okuyabilene; süzgeç sunucudadır, istemci gizlemez.
  const firmaGorunur = islemler.includes('sevkiyat.oku');
  const satirlar = sayfadaki.map((g): MarkalananMalzeme => {
    const iz = izler.get(`${String(g.uretimEmriId)}-${String(g.tanimId)}`);
    return {
    uretimEmriId: g.uretimEmriId, emirNo: nolar.get(g.uretimEmriId) ?? null, tanimId: g.tanimId, malzemeId: g.malzemeId,
    malzemeKod: malzemeler.get(g.malzemeId)?.kod ?? null, malzemeAd: malzemeler.get(g.malzemeId)?.ad ?? null,
    revizyon: parcaRevizyonuMetni(ozetler.get(g.uretimEmriId)?.parcaRevizyonKodu ?? null), uretimLotlari: [...lotlar.get(g.uretimEmriId)?.uretim ?? []],
    sonrakiSeri: sonrakiSeri(sablonlar.get(g.tanimId) ?? '', {
      parca: malzemeler.get(g.malzemeId)?.kod ?? '', emir: nolar.get(g.uretimEmriId) ?? '', gun: tesisGunu(Date.parse(g.sonZaman)),
    }, g.sonSira, g.sonSeri),
    yapanlar: (iz?.kisiler ?? []).flatMap((k) => kisiler.get(k) ?? []), aciklamalar: iz?.aciklamalar ?? [],
    ilkSeri: g.ilkSeri, sonSeri: g.sonSeri, kesintili: aralikKesintiliMi(g.ilkSira, g.sonSira, g.adet),
    sayilar: { saglam: g.saglam, red: g.red, rework: g.rework, hurda: g.hurda }, ilkZaman: g.ilkZaman, sonZaman: g.sonZaman,
    lotlar: (lotlar.get(g.uretimEmriId)?.hammadde ?? []).map((l) => ({
      lotNo: l.lotNo, malzemeKod: malzemeler.get(l.malzemeId)?.kod ?? null, tedarikciPartiNo: l.tedarikciPartiNo, dokumNo: l.dokumNo, miktar: l.miktar,
    })),
    sevkler: (sevkler.get(g.uretimEmriId) ?? []).map((x) => ({
      isId: x.isId, kalemId: x.kalemId, tarih: x.tarih, durum: x.durum, adet: adetMetni(x.adet), firmaAdi: firmaGorunur ? x.firmaAdi : null, ...(x.bizimArac === true ? { bizimArac: true } : {}),
    })),
    };
  });
  return { satirlar, toplam: secili.length, sayfa, sayfaBoyu, ...(toplamSinirli ? { toplamSinirli } : {}) };
}
