import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type {
  GeometriAnalizCevabi, GeometriDosyaTuru, GeometriDurumu, GeometriHamCevabi, GeometriModelListeCevabi, GeometriModelSatiri, GeometriMontajCevabi, GeometriOzellikCevabi, GeometriSaglikCevabi,
  GeometriIsoGrubu, GeometriTanimaDurumu, GeometriKalibrasyonCevabi, GeometriSureCevabi, GeometriTalasliAdim, HamStokFormu, GeometriYuzeyAdimi, GeometriYuzeyCevabi, GeometriYuzeyKaydetGovdesi,
} from '#paylasilan/sozlesme/geometri.ts';
import { GEOMETRI_TEMEL_OZELLIK_TURLERI } from '#paylasilan/sozlesme/geometri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { alinanRevizyonDosyasi, kayitlaraBagliTaslakBelgeler, kayitlaraBagliYayindakiBelgeler, taslagiGorur, yayinlayabilenler } from '../belge-merkezi/disari.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { hammaddeKaliteleri, hammaddeStokOlculeri, kesmeKatsayisi, makineIsMiliGucu, malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  bicimDenetimi, bilesenListesi, cepSayimi, serbestYuzeyYuzdesi, EN_COK_DENEME, TANIMA_SURUMU, tanimaDurumu, temelOzellikler, yuzListesiAyni, disTablosuOku, donelEksen, DOSYA_EN_BUYUK_BAYT, enAzHam, enYakinKart, formGerekleri, HAM_KESME_VARSAYILAN_MM, hamGeregi, hataMetniKisalt, hataSonrasiDurum, ILETILER, islemAnahtari, MOTOR, ozellikGruplari, saglikDegerlendir, STOK_FORMLARI,
  baglamaSayisi, ozellikSayimi, parcaTipi, kalibrasyonHesapla, kalibreAralik, kalibreOrta, delikDk, ONSEL_ILETILERI, onselDegerleri, onselSatirlari, onselSiniri, onselSure, ortalamaCidarMm, VARSAYILAN_TASARIM, KALIBRASYON_ESIGI, malzemeBasinaModel, KALIBRASYON_ILETILERI, kienzleKc, rotaToplamlari, stokEslestir, SURE_HM_MM, SURE_ISO, SURE_TEZGAH_GUCU_KW, sureTahmini, TUR_BASINA_EN_COK_IS, YUZ_MOTORU, IMZA_SURUMU, IMZA_TUR_BASINA, sekilImzasi, benzerlik, benzerlikNedenleri, YUZEY_ILETILERI, yuzeyAlanlari, yuzeyKaydiDenetle, yuzleriEslestir,
} from './kurallar.ts';
import type { CepSayimi, SekilImzasi, GeometriTipi, KalibrasyonCifti, OzellikSayimi, KalibrasyonSonucu, OnselDegerleri, OnselElle, OnselSatiri, ToleransSinifi, YuzeyIsaretGirdisi, YuzeyRa } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { GeometriSureci } from './surec.ts';

const DOSYA_TURLERI: readonly GeometriDosyaTuru[] = ['step', 'iges'];
const geometriTuruMu = (t: string): t is GeometriDosyaTuru => (DOSYA_TURLERI as readonly string[]).includes(t);

interface Model {
  malzemeNo: number;
  belgeId: number;
  belgeAdi: string;
  revizyonId: number;
  harf: string;
  // 2138-2: gösterilen revizyon kodu; harf merkezin iç sırasıdır, gösterilmez.
  revKodu: string | null;
  ozet: string;
  dosyaTuru: GeometriDosyaTuru;
  kapak: boolean;
}

// Malzeme kartına bağlı, yayındaki STEP/IGES modeller. Aynı belge iki karta bağlıysa iki satırdır (iş ve analiz revizyon başına tektir).
async function modeller(db: Db): Promise<Model[]> {
  const sonuc: Model[] = [];
  for (const [malzemeNo, belgeler] of await kayitlaraBagliYayindakiBelgeler(db, 'malzemeler', DOSYA_TURLERI)) {
    for (const b of belgeler) {
      if (!geometriTuruMu(b.dosyaTuru)) continue;
      sonuc.push({ malzemeNo, belgeId: b.id, belgeAdi: b.ad, revizyonId: b.revizyonId, harf: b.harf, revKodu: b.revKodu, ozet: b.ozet, dosyaTuru: b.dosyaTuru, kapak: b.kapak });
    }
  }
  return sonuc;
}

async function model(db: Db, revizyonId: number): Promise<Model> {
  const m = (await modeller(db)).find((x) => x.revizyonId === revizyonId);
  if (m === undefined) throw bulunamadi(ILETILER.modelYok);
  return m;
}

const durumu = (is: sorgular.IsSatiri | undefined | null): GeometriDurumu => is?.durum ?? 'yok';
const kucuk = (s: string): string => s.toLocaleLowerCase('tr-TR');

// Malzeme kartına bağlı, hiç yayınlanmamış STEP/IGES modeller (3028 b). Ölçülmez; yalnız listede "Taslak" satırıdır.
async function taslakModeller(db: Db): Promise<Omit<Model, 'ozet' | 'kapak'>[]> {
  const sonuc: Omit<Model, 'ozet' | 'kapak'>[] = [];
  for (const [malzemeNo, belgeler] of await kayitlaraBagliTaslakBelgeler(db, 'malzemeler', DOSYA_TURLERI)) {
    for (const b of belgeler) {
      if (!geometriTuruMu(b.dosyaTuru)) continue;
      sonuc.push({ malzemeNo, belgeId: b.id, belgeAdi: b.ad, revizyonId: b.revizyonId, harf: b.harf, revKodu: b.revKodu, dosyaTuru: b.dosyaTuru });
    }
  }
  return sonuc;
}

// Taslak satırlar yalnız yazana ve yayıncıya döner (1885 b); durum süzgecinde yer almazlar, listenin başındadırlar.
export async function modelListesi(
  db: Db, kullanici: Kullanici, s: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined; durum?: GeometriDurumu | undefined },
): Promise<GeometriModelListeCevabi> {
  const liste = await modeller(db);
  const taslaklar = s.durum === undefined && taslagiGorur(kullanici) ? await taslakModeller(db) : [];
  const malzemeler = await malzemeOzetleri(db, [...liste, ...taslaklar].map((m) => m.malzemeNo));
  const isler = new Map((await sorgular.isler(db, [...new Set(liste.map((m) => m.revizyonId))])).map((i) => [i.revizyonId, i]));
  const ara = s.ara ? kucuk(s.ara) : null;
  const satirlar: GeometriModelSatiri[] = [];
  for (const m of liste) {
    const mz = malzemeler.get(m.malzemeNo);
    if (mz === undefined) continue;
    const is = isler.get(m.revizyonId);
    const satir: GeometriModelSatiri = {
      malzemeNo: m.malzemeNo, malzemeKodu: mz.kod, malzemeAdi: mz.ad, belgeId: m.belgeId, belgeAdi: m.belgeAdi, revizyonId: m.revizyonId,
      harf: m.harf, revKodu: m.revKodu, dosyaTuru: m.dosyaTuru, durum: durumu(is), hataMetni: is?.hataMetni ?? null, yayinda: true,
    };
    if (s.durum !== undefined && satir.durum !== s.durum) continue;
    if (ara !== null && ![satir.malzemeKodu, satir.malzemeAdi ?? '', satir.belgeAdi].some((x) => kucuk(x).includes(ara))) continue;
    satirlar.push(satir);
  }
  const sira = (a: GeometriModelSatiri, b: GeometriModelSatiri): number => a.malzemeKodu.localeCompare(b.malzemeKodu, 'tr') || a.revizyonId - b.revizyonId;
  satirlar.sort(sira);
  const taslakSatirlar: GeometriModelSatiri[] = [];
  for (const m of taslaklar) {
    const mz = malzemeler.get(m.malzemeNo);
    if (mz === undefined) continue;
    const satir: GeometriModelSatiri = {
      malzemeNo: m.malzemeNo, malzemeKodu: mz.kod, malzemeAdi: mz.ad, belgeId: m.belgeId, belgeAdi: m.belgeAdi, revizyonId: m.revizyonId,
      harf: m.harf, revKodu: m.revKodu, dosyaTuru: m.dosyaTuru, durum: 'yok', hataMetni: null, yayinda: false,
    };
    if (ara !== null && ![satir.malzemeKodu, satir.malzemeAdi ?? '', satir.belgeAdi].some((x) => kucuk(x).includes(ara))) continue;
    taslakSatirlar.push(satir);
  }
  satirlar.unshift(...taslakSatirlar.sort(sira));
  const sayfa = await sayfaliListe(s, { say: () => Promise.resolve(satirlar.length), satirlar: (d) => Promise.resolve(satirlar.slice(d.atla, d.atla + d.sinir)) });
  if (islemVarMi(kullanici, 'belge-merkezi.yayinla') || !sayfa.satirlar.some((x) => x.yayinda === false)) return sayfa;
  return { ...sayfa, yayinlayanlar: await yayinlayabilenler(db) };
}

async function analizCevabi(db: Db, m: Model): Promise<GeometriAnalizCevabi> {
  const is = await sorgular.is(db, m.revizyonId);
  const a = await sorgular.analiz(db, m.revizyonId);
  const yuzSatirlari = a === null ? [] : await sorgular.yuzOzeti(db, m.revizyonId);
  return {
    revizyonId: m.revizyonId, belgeId: m.belgeId, dosyaTuru: m.dosyaTuru, durum: durumu(is),
    is: is === null ? null : {
      durum: is.durum, denemeSayisi: is.denemeSayisi, hataMetni: is.hataMetni, olusturma: is.olusturma, baslama: is.baslama, bitis: is.bitis, surum: is.surum,
    },
    analiz: a === null || a.ozet !== m.ozet ? null : {
      motor: a.motor, kutu: { x: a.kutuX, y: a.kutuY, z: a.kutuZ },
      obb: { a: a.obbA, b: a.obbB, c: a.obbC, cap: a.capMm, yon: [0, 1, 2].map((i) => a.obbYon.slice(i * 3, i * 3 + 3)) },
      hacimMm3: a.hacimMm3, alanMm2: a.alanMm2, govdeSayisi: a.govdeSayisi, kapali: a.kapali, ucgenSayisi: a.ucgenSayisi,
      hesapSuresiMs: a.hesapSuresiMs, hesapZamani: a.hesapZamani,
      yuzler: yuzSatirlari.length === 0 ? null : {
        motor: yuzSatirlari[0]!.motor,
        toplam: yuzSatirlari.reduce((t, y) => t + y.sayi, 0),
        sayilar: Object.fromEntries(yuzSatirlari.map((y) => [y.tur, y.sayi])),
      },
    },
  };
}

// Bağlantıdaki revizyon listede yoksa (yeni revizyon yayınlandı) aynı belgenin listedeki revizyonu. Belge kimliği kuyruğun kaydındandır;
// belge arşivdeyse ya da bağı kalktıysa null.
export async function guncelRevizyon(db: Db, revizyonId: number): Promise<{ revizyonId: number | null }> {
  const liste = await modeller(db);
  if (liste.some((m) => m.revizyonId === revizyonId)) return { revizyonId };
  const is = await sorgular.is(db, revizyonId);
  const guncel = is === null ? undefined : liste.find((m) => m.belgeId === is.belgeId);
  return { revizyonId: guncel?.revizyonId ?? null };
}

export async function analizOku(db: Db, revizyonId: number): Promise<GeometriAnalizCevabi> {
  return analizCevabi(db, await model(db, revizyonId));
}

// Tanınan özellikler (kart 2044). Analiz yoksa ya da başka içeriğe aitse, ya da yüzler okunamadıysa ozellikler null; yüzler var ama
// özellik yoksa boş liste. Yalnız öneridir.
export async function ozellikOku(db: Db, revizyonId: number): Promise<GeometriOzellikCevabi> {
  return ozellikCevabi(db, await model(db, revizyonId));
}

async function ozellikCevabi(db: Db, m: Model): Promise<GeometriOzellikCevabi> {
  const revizyonId = m.revizyonId;
  const a = await sorgular.analiz(db, revizyonId);
  if (a === null || a.ozet !== m.ozet || (await sorgular.yuzOzeti(db, revizyonId)).length === 0) return { revizyonId, motor: null, tanima: null, ozellikler: null, gruplar: null };
  const ozellikler = (await sorgular.ozellikler(db, revizyonId)).map(({ motor: _m, ...o }) => o);
  // 3281-1: gruplar her okumada hesaplanır; diş tablosu sistem ayarından (boşsa yerleşik).
  const tablo = disTablosuOku(await sistemAyariOku(db, 'geometri.dis-matkap-tablosu'));
  return { revizyonId, motor: YUZ_MOTORU, tanima: tanimaDurumu(a, (await sorgular.is(db, revizyonId))?.durum === 'hata'), ozellikler, gruplar: ozellikGruplari(ozellikler, tablo) };
}

// Montaj ağacı ve bileşen listesi (kart 2109, M1). Bileşen listesi kayıttan her okumada hesaplanır (saf kural); yalnız öneridir.
export async function montajOku(db: Db, revizyonId: number): Promise<GeometriMontajCevabi> {
  const m = await model(db, revizyonId);
  const bos = { revizyonId, oneri: true as const, motor: null, montaj: null, dugumler: null, bilesenler: null };
  const a = await sorgular.analiz(db, revizyonId);
  if (a === null || a.ozet !== m.ozet) return { ...bos, neden: 'analiz-yok' };
  const t = await sorgular.montaj(db, revizyonId);
  if (t === null) return { ...bos, neden: 'montaj-yok' };
  return {
    revizyonId, oneri: true, motor: t.motor, montaj: t.dugumler.some((d) => d.tur === 'montaj'),
    dugumler: t.dugumler, bilesenler: bilesenListesi(t.dugumler), neden: null,
  };
}

// Dosya sağlık raporu (kart 2143): ölçüm kayıttan, değerlendirme her okumada saf kuraldan. Analiz başka içeriğe aitse 'analiz-yok';
// B-rep okunmadıysa (eski analiz ya da okunamayan dosya) 'saglik-yok'. Yalnız uyarıdır.
export async function saglikOku(db: Db, revizyonId: number): Promise<GeometriSaglikCevabi> {
  const m = await model(db, revizyonId);
  const bos = {
    revizyonId, oneri: true as const, motor: null, durum: null, acikKenarSayisi: null, acikSinirSayisi: null, gecersizYuzSayisi: null, sekilGecerli: null,
    enBuyukToleransMm: null, kucukKenarSayisi: null, dosyaBirimi: null, kapali: null, bulgular: [], hesapZamani: null,
  };
  const a = await sorgular.analiz(db, revizyonId);
  if (a === null || a.ozet !== m.ozet) return { ...bos, neden: 'analiz-yok' };
  const s = await sorgular.saglik(db, revizyonId);
  if (s === null) return { ...bos, kapali: a.kapali, neden: 'saglik-yok' };
  const { motor, hesapZamani, ...olcum } = s;
  const { durum, bulgular } = saglikDegerlendir(olcum, { kapali: a.kapali, enBuyukOlcuMm: a.obbA });
  return { revizyonId, oneri: true, motor, durum, ...olcum, kapali: a.kapali, bulgular, hesapZamani, neden: null };
}

// Pay sorgudan, yoksa sistem ayarından; ikisi de yoksa 0 ve kaynak 'yok' (ekran söyler). Stok listesi aktif hammadde kartları (1469 a).
// 3321-1: dönme ekseni yüzlerden (yüz özeti yoksa eski kural), kesme payı sorgudan ya da 3 mm; form başına en az ölçü ve en yakın kart.
// Malzemeler sihirbazı ve CNC Kurulum aynı sonucu kullanır (tek hesap).
export async function hamOnerisi(
  db: Db, revizyonId: number, sorgu: { payMm?: number | undefined; kalite?: string | undefined; kesmeMm?: number | undefined },
): Promise<GeometriHamCevabi> {
  return hamCevabi(db, await model(db, revizyonId), sorgu);
}

// Kalibrasyon bütün parçalarda döner: stok listesi bir kez okunur (onYuk).
async function hamCevabi(
  db: Db, m: Model, sorgu: { payMm?: number | undefined; kalite?: string | undefined; kesmeMm?: number | undefined },
  onYuk?: { stokListesi: Awaited<ReturnType<typeof hammaddeStokOlculeri>> },
): Promise<GeometriHamCevabi> {
  const revizyonId = m.revizyonId;
  const ayar = sorgu.payMm === undefined ? await sistemAyariOku(db, 'geometri.ham-payi-mm') : null;
  const payMm = sorgu.payMm ?? ayar ?? 0;
  const payKaynagi = sorgu.payMm !== undefined ? 'istek' : ayar !== null ? 'ayar' : 'yok';
  const kesmeMm = sorgu.kesmeMm ?? HAM_KESME_VARSAYILAN_MM;
  const c = await analizCevabi(db, m);
  const bos: Omit<GeometriHamCevabi, 'neden'> = { revizyonId, payMm, payKaynagi, kesmeMm, enAz: null, oneriler: [], kaliteler: [], donel: null, formlar: [], rotaMalzemesi: null };
  if (c.analiz === null) return { ...bos, neden: 'analiz-yok' };
  const enAz = enAzHam(c.analiz.obb, payMm);
  const donel = donelEksen(c.analiz.obb, await sorgular.yuzler(db, revizyonId));
  const g = hamGeregi(c.analiz.obb, payMm, kesmeMm, donel);
  const liste = onYuk?.stokListesi ?? await hammaddeStokOlculeri(db, STOK_FORMLARI);
  const kaliteler = [...new Set(liste.flatMap((k) => (k.kalite === null ? [] : [k.kalite])))].sort((x, y) => x.localeCompare(y, 'tr'));
  const adaylar = sorgu.kalite === undefined ? liste : liste.filter((k) => k.kalite === sorgu.kalite);
  const oneriler = stokEslestir(g, adaylar);
  const formlar = formGerekleri(g).map((f) => ({
    ...f, enYakinKart: oneriler.some((o) => o.form === f.form) ? null : enYakinKart(g, f, adaylar),
  }));
  const neden = oneriler.length > 0 ? null : adaylar.length === 0 ? 'stok-listesi-yok' : 'sigan-yok';
  return { ...bos, enAz, oneriler, kaliteler, donel, formlar, neden };
}

// Talaştan kaba süre (kart 3278; 1195 c): yalnız ekranda gösterilen kalibresiz aralık; rotaya ve plana yazılmaz. Ham, ham önerisinin
// ilk (en az talaşlı) stok kartıdır; yoksa döndürülmüş kutu + pay. Parça hacmi ağ hacmidir (kapalı ağda; yaklaşık). Delikler özellik
// tanımasından; tanıma yoksa delik kalemi yazılmaz ve ozellikOkundu false döner.
// 3278 D: süre kartının rota karşılaştırması. Talaşlı adımları rota verir (yalnız okuma, rotaya yazılmaz); bağı kablolama.ts kurar
// (ADR 0006 madde 6). Çözücü malzemenin yürürlükteki rotasındaki talaşlı adımları verir; rota yoksa null. Yetki denetlemez.
// 3321-2: adımın makinesi (kaynak makineyse) ve bileşen kartları; süre kartı tezgâh gücünü ve varsayılan malzemeyi bunlardan bulur.
export type TalasliRotaAdimi = GeometriTalasliAdim & { makineId: number | null; makineKod: string | null; islemTuru: string | null; hammaddeNolari: number[] };
export type TalasliAdimCozucusu = (db: Db, malzemeNo: number) => Promise<TalasliRotaAdimi[] | null>;
let talasliAdimlar: TalasliAdimCozucusu | null = null;
// Önceki çözücüyü döner (test kurup geri koyar).
export function talasliAdimCozucusuKaydet(cozucu: TalasliAdimCozucusu | null): TalasliAdimCozucusu | null {
  const onceki = talasliAdimlar;
  talasliAdimlar = cozucu;
  return onceki;
}

async function talasliRotaOku(db: Db, malzemeNo: number): Promise<TalasliRotaAdimi[] | null | 'bagli-degil'> {
  return talasliAdimlar === null ? 'bagli-degil' : talasliAdimlar(db, malzemeNo);
}

function sureRotasi(adimlar: TalasliRotaAdimi[] | null | 'bagli-degil'): GeometriSureCevabi['rota'] {
  const bos = { adimlar: [], islemToplamDk: null, olcumToplamDk: null, eksik: false };
  if (adimlar === 'bagli-degil') return { durum: 'rota-bagli-degil', ...bos };
  if (adimlar === null) return { durum: 'rota-yok', ...bos };
  const yalin = adimlar.map(({ opNo, ad, islemDk, olcumOrtancaDk, olcumAdedi }) => ({ opNo, ad, islemDk, olcumOrtancaDk, olcumAdedi }));
  return { durum: 'bagli', ...rotaToplamlari(yalin) };
}

// 3321-2: varsayılan malzeme ilk talaşlı adımın (sıra düzeninde) ilk aktif hammadde girdisidir; tezgâh gücü ilk talaşlı adımın makinesinin
// demirbaş kartından (makine yoksa ya da kartta güç yoksa sıradaki adıma bakılmaz: tahmin parçanın ana tezgâhıdır, VARSAYIM).
async function rotaMalzemesi(db: Db, adimlar: TalasliRotaAdimi[] | null | 'bagli-degil'): Promise<GeometriHamCevabi['rotaMalzemesi']> {
  if (adimlar === 'bagli-degil' || adimlar === null) return null;
  const kartlar = new Map((await hammaddeKaliteleri(db, [...new Set(adimlar.flatMap((a) => a.hammaddeNolari))])).map((k) => [k.no, k]));
  for (const a of adimlar) {
    const k = a.hammaddeNolari.map((no) => kartlar.get(no)).find((x) => x !== undefined);
    if (k === undefined) continue;
    const sinif = k.aile !== null && k.sinif !== null ? `${k.aile}/${k.sinif}` : null;
    return { malzemeNo: k.no, kod: k.kod, kalite: k.kalite, aile: k.aile, sinif, kaliteKodu: k.kaliteKodu, opNo: a.opNo };
  }
  return null;
}

async function tezgahGucu(db: Db, adimlar: TalasliRotaAdimi[] | null | 'bagli-degil'): Promise<GeometriSureCevabi['tezgah']> {
  const ilk = adimlar === 'bagli-degil' || adimlar === null ? undefined : adimlar[0];
  const guc = ilk?.makineId == null ? null : await makineIsMiliGucu(db, ilk.makineId);
  return guc === null
    ? { gucKw: SURE_TEZGAH_GUCU_KW, kaynak: 'varsayilan', makineKod: ilk?.makineKod ?? null }
    : { gucKw: guc, kaynak: 'demirbas', makineKod: ilk?.makineKod ?? null };
}

// Ham önerisi ucu (3D Atölyesi Ham kartı): hamOnerisi ve rotadan varsayılan malzeme. Sihirbaz ve CNC Kurulum rotayı okumaz.
export async function hamOnerisiRotayla(
  db: Db, revizyonId: number, sorgu: { payMm?: number | undefined; kalite?: string | undefined; kesmeMm?: number | undefined },
): Promise<GeometriHamCevabi> {
  const ham = await hamOnerisi(db, revizyonId, sorgu);
  if (ham.neden === 'analiz-yok') return ham;
  return { ...ham, rotaMalzemesi: await rotaMalzemesi(db, await talasliRotaOku(db, (await model(db, revizyonId)).malzemeNo)) };
}

type SureSorgusu = { payMm?: number | undefined; kalite?: string | undefined; kesmeMm?: number | undefined; iso?: GeometriIsoGrubu | undefined; sinif?: string | undefined; form?: HamStokFormu | undefined };
type KalibresizSure = Omit<GeometriSureCevabi, 'kalibre' | 'kalibrasyon'> & { ozellikSayisi: number };

async function sureHesapla(
  db: Db, m: Model, sorgu: SureSorgusu,
  onYuk: { adimlar: TalasliRotaAdimi[] | null | 'bagli-degil'; stokListesi?: Awaited<ReturnType<typeof hammaddeStokOlculeri>>; katsayilar?: OnselDegerleri; tasarim?: Tasarim | null },
): Promise<KalibresizSure> {
  const revizyonId = m.revizyonId;
  const katsayi = kesmeKatsayisi(sorgu.sinif ?? null);
  const iso = sorgu.iso ?? katsayi?.iso ?? 'P';
  const isoKaynagi = sorgu.iso !== undefined ? 'istek' as const : katsayi !== null ? 'sinif' as const : 'varsayilan' as const;
  // Elle seçilen grup sınıfınkinden başkaysa sınıfın kc'si kullanılmaz (kullanıcı malzemenin davranışını değiştirdi).
  const kienzle = katsayi !== null && katsayi.kc1 !== null && katsayi.mc !== null && katsayi.iso === iso ? { kc1: katsayi.kc1, mc: katsayi.mc } : null;
  const kc = kienzle === null
    ? { degerNmm2: SURE_ISO[iso].kc, kc1: null, mc: null, hmMm: null, kaynak: 'iso' as const }
    : { degerNmm2: kienzleKc(kienzle.kc1, kienzle.mc), kc1: kienzle.kc1, mc: kienzle.mc, hmMm: SURE_HM_MM, kaynak: 'kienzle' as const };
  const ham = await hamCevabi(db, m, sorgu, onYuk.stokListesi === undefined ? undefined : { stokListesi: onYuk.stokListesi });
  const adimlar = onYuk.adimlar;
  const tezgah = await tezgahGucu(db, adimlar);
  const bos = {
    revizyonId, oneri: true as const, iso, isoKaynagi, sinif: katsayi === null ? null : sorgu.sinif ?? null,
    sinifIso: katsayi?.iso ?? null, kc, tezgah, hamFormu: null,
    payMm: ham.payMm, payKaynagi: ham.payKaynagi, hamKaynagi: null, hamKodu: null, hamHacimMm3: null, parcaHacimMm3: null, talasMm3: null,
    kalemler: [], altDk: null, ortaDk: null, ustDk: null, ozellikOkundu: false, rota: sureRotasi(adimlar), ozellikSayisi: 0, onsel: null,
  };
  const a = (await analizCevabi(db, m)).analiz;
  if (a === null || ham.enAz === null) return { ...bos, neden: 'analiz-yok' };
  const stok = ham.oneriler.find((o) => o.form === sorgu.form) ?? ham.oneriler[0];
  const hamHacimMm3 = stok?.hamHacimMm3 ?? ham.enAz.a * ham.enAz.b * ham.enAz.c;
  const hamBilgisi = { hamKaynagi: stok === undefined ? 'kutu' as const : 'stok' as const, hamKodu: stok?.kod ?? null, hamFormu: stok?.form ?? null, hamHacimMm3 };
  if (a.hacimMm3 === null) return { ...bos, ...hamBilgisi, neden: 'hacim-yok' };
  const okunan = (await ozellikCevabi(db, m)).ozellikler;
  const oz = okunan === null ? null : temelOzellikler(okunan);
  const delikler = oz === null ? null : oz.flatMap((o) =>
    o.tur === 'delik' && o.capMm !== null && o.derinlikMm !== null ? [{ capMm: o.capMm, derinlikMm: o.derinlikMm }] : []);
  const t = sureTahmini({ iso, hamHacimMm3, parcaHacimMm3: a.hacimMm3, alanMm2: a.alanMm2, delikler, kc: kc.degerNmm2, gucKw: tezgah.gucKw });
  const parca = { ...hamBilgisi, parcaHacimMm3: a.hacimMm3, ozellikOkundu: oz !== null, ozellikSayisi: oz?.length ?? 0 };
  if (t === null) return { ...bos, ...parca, neden: 'talas-yok' };
  // 3363: başlangıç katsayıları. Tip dönel eksenden, plaka levha formunun uygunluğundan; ağırlık parça hacmi x yoğunluk (stok kartında
  // yoksa ISO grubunun tipik yoğunluğu: yalnız tutma bandı için).
  const tasarim = onYuk.tasarim === undefined ? await sorgular.sureTasarimi(db, revizyonId) : onYuk.tasarim;
  const katsayilar = onYuk.katsayilar ?? onselDegerleri(onselSatirlari(await elleKatsayilar(db)));
  const tip = parcaTipi(ham);
  const cidarMm = ortalamaCidarMm(a.hacimMm3, a.alanMm2);
  const baglama = baglamaSayisi(tip, (oz ?? []).flatMap((o) => (o.eksen === null ? [] : [o.eksen])));
  const yogunluk = stok?.yogunluk ?? ISO_YOGUNLUK[iso];
  const agirlikKg = (a.hacimMm3 * yogunluk) / 1e6;
  const ra = tasarim?.ra ?? VARSAYILAN_TASARIM.ra, tolerans = tasarim?.tolerans ?? VARSAYILAN_TASARIM.tolerans;
  const os = onselSure({
    sinif: katsayi === null ? null : sorgu.sinif ?? null, kalemler: t.kalemler, ra, tolerans, tip, cidarMm, baglama, agirlikKg,
    delikler: (delikler ?? []).filter((d) => d.capMm > 0 && d.derinlikMm > 0).map((d) => ({ dk: delikDk(iso, d), ld: d.derinlikMm / d.capMm })),
  }, katsayilar);
  const onsel = {
    ...os, tasarim: { ra, tolerans, kayitli: tasarim !== null }, tip, cidarMm: cidarMm === null ? null : dk4(cidarMm), baglama, agirlikKg: dk4(agirlikKg),
  };
  return { ...bos, ...parca, talasMm3: t.talasMm3, kalemler: t.kalemler, altDk: t.altDk, ortaDk: t.ortaDk, ustDk: t.ustDk, neden: null, onsel };
}

export async function sureTahminiOku(db: Db, revizyonId: number, sorgu: SureSorgusu): Promise<GeometriSureCevabi> {
  const m = await model(db, revizyonId);
  const adimlar = await talasliRotaOku(db, m.malzemeNo);
  const { ozellikSayisi, ...h } = await sureHesapla(db, m, sorgu, { adimlar });
  if (h.ortaDk === null || h.altDk === null || h.ustDk === null || h.onsel === null) return { ...h, kalibre: false, kalibrasyon: null };
  const s = (await kalibrasyonVerisi(db)).sonuc;
  const c = { ...bilesenleri(h.kalemler, ozellikSayisi), tahminDk: h.onsel.ortaDk, gruplar: kalibrasyonGrubu(h.iso, h.isoKaynagi !== 'varsayilan', adimlar, h.onsel.tip) };
  const kalibrasyon = kalibreAralik(s, c);
  return { ...h, kalibre: kalibrasyon !== null, kalibrasyon };
}

// ---------------- Süre kalibrasyonu (3321-3; S1 a: okumada hesaplanır, tablo yok) ----------------

const dk4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const olasi = (k: { altDk: number; ustDk: number } | undefined): number => (k === undefined ? 0 : Math.sqrt(k.altDk * k.ustDk));
function bilesenleri(kalemler: GeometriSureCevabi['kalemler'], ozellikSayisi: number): Pick<KalibrasyonCifti, 'kabaDk' | 'finisDk' | 'delikDk' | 'ozellikSayisi'> {
  const k = (ad: string) => kalemler.find((x) => x.kalem === ad);
  return { kabaDk: olasi(k('kaba')), finisDk: olasi(k('finis')), delikDk: olasi(k('delik')), ozellikSayisi };
}
// Malzeme grubu ISO grubudur (sınıftan ya da elle seçilen); varsayılan P bilinmeyen sayılır. Tezgâh ve işlem ilk talaşlı adımdan.
function kalibrasyonGrubu(iso: GeometriIsoGrubu, isoBilinir: boolean, adimlar: TalasliRotaAdimi[] | null | 'bagli-degil', tip: GeometriTipi): KalibrasyonCifti['gruplar'] {
  const ilk = Array.isArray(adimlar) ? adimlar[0] : undefined;
  return { malzeme: isoBilinir ? iso : null, tezgah: ilk?.makineKod ?? null, islem: ilk?.islemTuru ?? null, geometri: tip };
}

type KalibrasyonParcasi = KalibrasyonCifti & { kod: string; ad: string | null; revizyonId: number; disaridaNedeni: string | null };
interface KalibrasyonVerisi { parcalar: KalibrasyonParcasi[]; olcumuEksik: number; sonuc: KalibrasyonSonucu }

// Her malzemenin tek modeli (kapak, yoksa en son yayına giren; malzemeGeometrisi kuralı). Tahmin parçanın varsayılan malzemesi (rotadaki
// hammadde) ve ilk ham önerisiyle kalibresiz olası süredir; ölçüm bütün talaşlı adımların son 5 ölçüm ortancası toplamıdır.
async function kalibrasyonHesabi(db: Db): Promise<KalibrasyonVerisi> {
  const secili = malzemeBasinaModel(await modeller(db));
  const disarida = new Map((await sorgular.kalibrasyonDisaridalar(db)).map((d) => [d.malzemeNo, d.neden]));
  const ozetler = await malzemeOzetleri(db, [...secili.keys()]);
  let stokListesi: Awaited<ReturnType<typeof hammaddeStokOlculeri>> | undefined;
  const parcalar: KalibrasyonParcasi[] = [];
  let olcumuEksik = 0;
  const katsayilar = onselDegerleri(onselSatirlari(await elleKatsayilar(db)));
  const tasarimlar = await sorgular.sureTasarimlari(db);
  for (const m of secili.values()) {
    const mz = ozetler.get(m.malzemeNo);
    const adimlar = await talasliRotaOku(db, m.malzemeNo);
    if (mz === undefined || !Array.isArray(adimlar) || adimlar.length === 0) continue;
    if (adimlar.some((a) => a.olcumOrtancaDk === null)) { olcumuEksik += 1; continue; }
    const olcumDk = adimlar.reduce((t, a) => t + (a.olcumOrtancaDk ?? 0), 0);
    const rm = await rotaMalzemesi(db, adimlar);
    stokListesi ??= await hammaddeStokOlculeri(db, STOK_FORMLARI);
    const h = await sureHesapla(db, m, { kalite: rm?.kalite ?? undefined, sinif: rm?.sinif ?? undefined }, {
      adimlar, stokListesi, katsayilar, tasarim: tasarimlar.get(m.revizyonId) ?? null,
    });
    if (h.onsel === null || !(olcumDk > 0)) continue;
    parcalar.push({
      malzemeNo: m.malzemeNo, kod: mz.kod, ad: mz.ad, revizyonId: m.revizyonId, tahminDk: h.onsel.ortaDk, olcumDk: dk4(olcumDk),
      disarida: disarida.has(m.malzemeNo), disaridaNedeni: disarida.get(m.malzemeNo) ?? null,
      gruplar: kalibrasyonGrubu(h.iso, h.isoKaynagi !== 'varsayilan', adimlar, h.onsel.tip), ...bilesenleri(h.kalemler, h.ozellikSayisi),
    });
  }
  parcalar.sort((a, b) => a.kod.localeCompare(b.kod, 'tr') || a.malzemeNo - b.malzemeNo);
  return { parcalar, olcumuEksik, sonuc: kalibrasyonHesapla(parcalar) };
}

// Bütün parçaları dolaşmak her süre okumasında pahalıdır: sonuç 60 saniye bellekte tutulur (tek sunucu). "Dışarıda bırak" ve "geri al"
// işareti transaction içinde yazar; önbellek commit'ten önce temizlenir. Commit'e kadar başlayan bir okuma eski sonucu önbelleğe koymasın
// diye yazmadan sonraki 5 saniye içinde başlamış hesap önbellekte güvenilmez (commit bu sürede biter, VARSAYIM). Ölçüm ya da model
// değişince en çok 60 saniye eski kalır.
const KALIBRASYON_ONBELLEK_MS = 60_000;
const KALIBRASYON_YAZMA_PAYI_MS = 5_000;
let onbellek: { zaman: number; veri: Promise<KalibrasyonVerisi> } | null = null;
let sonYazma = Number.NEGATIVE_INFINITY;
export function kalibrasyonOnbellegiTemizle(): void { onbellek = null; sonYazma = Date.now(); }
// Yalnız test: önbelleği yazma payı olmadan boşaltır (bırakma sonrası temizliğin ölçülebilmesi için).
export function kalibrasyonOnbellegiSifirla(): void { onbellek = null; sonYazma = Number.NEGATIVE_INFINITY; }
function kalibrasyonVerisi(db: Db): Promise<KalibrasyonVerisi> {
  const simdi = Date.now();
  if (onbellek !== null && simdi - onbellek.zaman < KALIBRASYON_ONBELLEK_MS && onbellek.zaman > sonYazma + KALIBRASYON_YAZMA_PAYI_MS) return onbellek.veri;
  const veri = kalibrasyonHesabi(db);
  onbellek = { zaman: simdi, veri };
  veri.catch(() => { if (onbellek?.veri === veri) onbellek = null; });
  return veri;
}

export async function kalibrasyonOku(db: Db): Promise<GeometriKalibrasyonCevabi> {
  return kalibrasyonCevabi(await kalibrasyonVerisi(db));
}

function kalibrasyonCevabi({ parcalar, olcumuEksik, sonuc: s }: KalibrasyonVerisi): GeometriKalibrasyonCevabi {
  return {
    asama: s.asama, esikler: { ...KALIBRASYON_ESIGI }, n: s.n, disarida: s.disarida, olcumuEksik, carpan: s.carpan, hataYuzde: s.hataYuzde,
    kalibresizHataYuzde: s.kalibresizHataYuzde, aralik: s.aralik, regresyon: s.regresyon, gruplar: s.gruplar,
    parcalar: parcalar.map((p) => {
      const k = kalibreOrta(s, p);
      return {
        malzemeNo: p.malzemeNo, kod: p.kod, ad: p.ad, revizyonId: p.revizyonId, tahminDk: p.tahminDk, olcumDk: p.olcumDk,
        kalibreDk: k === null ? null : dk4(k), gruplar: { ...p.gruplar }, disarida: p.disarida, disaridaNedeni: p.disaridaNedeni,
      };
    }),
  };
}

// Yalnız işaret yazılır; ölçüm ve model değişmez. Malzeme kartı yoksa yabancı anahtar reddeder (kartın varlığı denetlenir).
export async function kalibrasyondanCikar(db: Db, kullanici: Kullanici, malzemeNo: number, neden: string | null): Promise<GeometriKalibrasyonCevabi> {
  if (!(await malzemeOzetleri(db, [malzemeNo])).has(malzemeNo)) throw bulunamadi(KALIBRASYON_ILETILERI.malzemeYok);
  await sorgular.kalibrasyonDisaridaYaz(db, malzemeNo, neden, kullanici.id);
  kalibrasyonOnbellegiTemizle();
  // Yazan transaction kendi yazısını görür; sonuç önbelleğe konmaz (geri dönerse başkasına sızmasın).
  return kalibrasyonCevabi(await kalibrasyonHesabi(db));
}

export async function kalibrasyonaGeriAl(db: Db, malzemeNo: number): Promise<GeometriKalibrasyonCevabi> {
  await sorgular.kalibrasyonDisaridaSil(db, malzemeNo);
  kalibrasyonOnbellegiTemizle();
  // Yazan transaction kendi yazısını görür; sonuç önbelleğe konmaz (geri dönerse başkasına sızmasın).
  return kalibrasyonCevabi(await kalibrasyonHesabi(db));
}

// ---------------- Başlangıç katsayıları (3363) ----------------
// Tipik yoğunluk (g/cm³), yalnız tutma süresinin ağırlık bandı için; stok kartında kalitenin yoğunluğu varsa o kullanılır.
const ISO_YOGUNLUK: Readonly<Record<GeometriIsoGrubu, number>> = { P: 7.85, M: 7.9, K: 7.2, N: 2.7, S: 4.5, H: 7.85 };
interface Tasarim { ra: YuzeyRa; tolerans: ToleransSinifi }

async function elleKatsayilar(db: Db): Promise<Map<string, OnselElle>> {
  const satirlar = await sorgular.sureKatsayilari(db);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((s) => s.kisiId))]);
  return new Map(satirlar.map((s) => [s.anahtar, { deger: s.deger, not: s.not, kisi: adlar.get(s.kisiId) ?? null, zaman: s.zaman }]));
}

type KatsayiSatiri = OnselSatiri & { iso: GeometriIsoGrubu | null };
export async function sureKatsayilariOku(db: Db): Promise<{ katsayilar: KatsayiSatiri[] }> {
  return {
    katsayilar: onselSatirlari(await elleKatsayilar(db)).map((s) => ({
      ...s, iso: s.tur === 'malzeme' ? kesmeKatsayisi(s.anahtar.split('.').slice(2).join('.'))?.iso ?? null : null,
    })),
  };
}

// Elle değer yerleşiğin yerine geçer; aynı anahtara yeniden yazmak değeri, notu ve kişiyi günceller. Bütün parçaların tahmini değişir.
// Satırın bütün değerleri tek komuttadır (uç transaction'ı): biri reddedilirse hiçbiri yazılmaz.
export async function sureKatsayisiYaz(
  db: Db, kullanici: Kullanici, g: { degerler: { anahtar: string; deger: number }[]; not: string | null },
): Promise<{ katsayilar: KatsayiSatiri[] }> {
  for (const d of g.degerler) {
    const sinir = onselSiniri(d.anahtar);
    if (sinir === null) throw dogrulama(ONSEL_ILETILERI.anahtarYok, d.anahtar);
    if (d.deger < sinir.en || d.deger > sinir.cok) throw dogrulama(ONSEL_ILETILERI.sinirDisi(sinir.en, sinir.cok), d.anahtar);
  }
  for (const d of g.degerler) await sorgular.sureKatsayisiYaz(db, d.anahtar, d.deger, g.not, kullanici.id);
  kalibrasyonOnbellegiTemizle();
  return sureKatsayilariOku(db);
}

export async function sureKatsayisiYerlesigeDon(db: Db, anahtarlar: string[]): Promise<{ katsayilar: KatsayiSatiri[] }> {
  for (const a of anahtarlar) if (onselSiniri(a) === null) throw dogrulama(ONSEL_ILETILERI.anahtarYok, a);
  for (const a of anahtarlar) await sorgular.sureKatsayisiSil(db, a);
  kalibrasyonOnbellegiTemizle();
  return sureKatsayilariOku(db);
}

// Parçanın yüzey ve tolerans seçimi revizyona yazılır (yeni revizyonda varsayılana döner).
export async function sureTasarimiYaz(db: Db, kullanici: Kullanici, revizyonId: number, t: Tasarim): Promise<void> {
  await model(db, revizyonId);
  await sorgular.sureTasarimiYaz(db, revizyonId, t.ra, t.tolerans, kullanici.id);
  kalibrasyonOnbellegiTemizle();
}

// Malzemenin yayındaki 3B modeli, analizi ve ham önerisi: başka modül (CNC Kurulum ham ekranı) `disari.ts` ile okur (1703 a).
// Malzemeye bağlı birden çok yayındaki model varsa kartta kapak seçilen model esastır (GEO-2 a); kapak yoksa en son yayına giren
// (en büyük revizyon kimliği). modelSayisi birden büyükse okuyan ekran hangi modelin alındığını söyler.
// Model yoksa null; model var ama analiz henüz yoksa analiz null ve öneri 'analiz-yok' nedeniyle boştur. Yetki denetlemez.
export interface MalzemeGeometrisi {
  malzemeNo: number;
  belgeAdi: string;
  harf: string;
  revKodu: string | null;
  kapak: boolean;
  modelSayisi: number;
  analiz: GeometriAnalizCevabi;
  ham: GeometriHamCevabi;
}

export async function malzemeGeometrisi(
  db: Db, malzemeNo: number, sorgu: { payMm?: number | undefined; kalite?: string | undefined } = {},
): Promise<MalzemeGeometrisi | null> {
  const liste = (await modeller(db)).filter((x) => x.malzemeNo === malzemeNo)
    .sort((a, b) => Number(b.kapak) - Number(a.kapak) || b.revizyonId - a.revizyonId);
  const m = liste[0];
  if (m === undefined) return null;
  return {
    malzemeNo, belgeAdi: m.belgeAdi, harf: m.harf, revKodu: m.revKodu, kapak: m.kapak, modelSayisi: liste.length,
    analiz: await analizCevabi(db, m), ham: await hamCevabi(db, m, sorgu),
  };
}

// ---------------- Yüzey işaretleri (kart 2144) ----------------

// İşlem listesi rotadandır (2140-3). Rota geometriyi okur (ham önerisi), geometri rotayı ithal edemez (ADR 0006); adımları rota verir,
// bağı sunucu/kablolama.ts kurar. Çözücü malzemenin yürürlükteki rota revizyonundaki yüzey işlemi adımlarını verir; rota yoksa null.
// Yetki denetlemez.
export type YuzeyAdimlariCozucusu = (db: Db, malzemeNo: number) => Promise<GeometriYuzeyAdimi[] | null>;
let yuzeyAdimlari: YuzeyAdimlariCozucusu | null = null;
// Önceki çözücüyü döner (test kurup geri koyar).
export function yuzeyAdimlariCozucusuKaydet(cozucu: YuzeyAdimlariCozucusu | null): YuzeyAdimlariCozucusu | null {
  const onceki = yuzeyAdimlari;
  yuzeyAdimlari = cozucu;
  return onceki;
}

async function rotaAdimlari(db: Db, malzemeNo: number): Promise<GeometriYuzeyCevabi['rota']> {
  if (yuzeyAdimlari === null) return { durum: 'rota-bagli-degil', adimlar: [] };
  const adimlar = await yuzeyAdimlari(db, malzemeNo);
  return adimlar === null ? { durum: 'rota-yok', adimlar: [] } : { durum: 'bagli', adimlar };
}

const rotaAnahtarlari = (r: GeometriYuzeyCevabi['rota']): Set<string> =>
  new Set(r.adimlar.map((a) => islemAnahtari({ tur: 'rota', opNo: a.opNo, sartnameId: a.sartname.id })));

// Kayıt yoksa aynı belgenin önceki işaretli revizyonundan eşleşen yüzlere öneri (2140-4 a); öneri kaydedilmez, kaydedilince onaylanana kadar
// oneri işaretiyle kalır. Yüzler revizyonun B-rep okumasındandır; yüzleri okunmamış analiz 'yuz-yok'.
export async function yuzeyOku(db: Db, revizyonId: number): Promise<GeometriYuzeyCevabi> {
  const m = await model(db, revizyonId);
  const rota = await rotaAdimlari(db, m.malzemeNo);
  const bos: GeometriYuzeyCevabi = {
    revizyonId, oneri: true, neden: null, yuzler: [], rota, isaretler: [], alanlar: [], isaretsizMm2: 0, toplamMm2: 0,
    surum: null, guncelleyen: null, guncelleme: null, tasima: null,
  };
  const a = await sorgular.analiz(db, revizyonId);
  if (a === null || a.ozet !== m.ozet) return { ...bos, neden: 'analiz-yok' };
  const yuzler = await sorgular.yuzler(db, revizyonId);
  if (yuzler.length === 0) return { ...bos, neden: 'yuz-yok' };
  const siralar = new Set(yuzler.map((y) => y.sira));
  const baslik = await sorgular.yuzeyBasligi(db, revizyonId);
  let isaretler: YuzeyIsaretGirdisi[] = [];
  let tasima: GeometriYuzeyCevabi['tasima'] = null;
  if (baslik !== null) {
    isaretler = (await sorgular.yuzeyIsaretleri(db, revizyonId)).filter((x) => siralar.has(x.yuzSira));
  } else {
    const kaynak = await sorgular.oncekiIsaretliRevizyon(db, m.belgeId, revizyonId);
    if (kaynak !== null) {
      const eski = await sorgular.yuzeyIsaretleri(db, kaynak);
      const isaretli = new Set(eski.map((x) => x.yuzSira));
      const eslesme = yuzleriEslestir((await sorgular.yuzler(db, kaynak)).filter((y) => isaretli.has(y.sira)), yuzler);
      isaretler = eski.flatMap((x) => {
        const yeni = eslesme.get(x.yuzSira);
        return yeni === undefined ? [] : [{ yuzSira: yeni, islem: x.islem, oneri: true }];
      }).sort((p, q) => p.yuzSira - q.yuzSira);
      tasima = { kaynakRevizyonId: kaynak, eslesen: isaretler.length, eslesmeyen: eski.length - isaretler.length };
    }
  }
  const anahtarlar = rotaAnahtarlari(rota);
  const ad = baslik === null ? null : (await kisiAdlari(db, [baslik.guncelleyenKisiId])).get(baslik.guncelleyenKisiId) ?? null;
  return {
    ...bos,
    yuzler: yuzler.map((y) => ({ sira: y.sira, tur: y.tur, ters: y.ters, alanMm2: y.alanMm2 })),
    isaretler: isaretler.map((x) => ({ ...x, rotadaVar: x.islem.tur === 'maske' || anahtarlar.has(islemAnahtari(x.islem)) })),
    ...yuzeyAlanlari(yuzler, isaretler),
    surum: baslik?.surum ?? null,
    guncelleyen: baslik === null ? null : { id: baslik.guncelleyenKisiId, ad },
    guncelleme: baslik?.guncelleme ?? null,
    tasima,
  };
}

// Bütün işaretler tek komutla, sürüm koşuluyla yazılır; kişi ve zaman sunucudandır.
export async function yuzeyKaydet(db: Db, kullanici: Kullanici, revizyonId: number, govde: GeometriYuzeyKaydetGovdesi): Promise<GeometriYuzeyCevabi> {
  const m = await model(db, revizyonId);
  const a = await sorgular.analiz(db, revizyonId);
  if (a === null || a.ozet !== m.ozet) throw gecersiz(YUZEY_ILETILERI.analizYok);
  const yuzler = await sorgular.yuzler(db, revizyonId);
  if (yuzler.length === 0) throw gecersiz(YUZEY_ILETILERI.yuzYok);
  const baslik = await sorgular.yuzeyBasligi(db, revizyonId, true);
  if (baslik === null ? govde.surum !== null : govde.surum !== baslik.surum) throw eskiSurum();
  const kayitli = baslik === null ? [] : await sorgular.yuzeyIsaretleri(db, revizyonId);
  const hata = yuzeyKaydiDenetle(new Set(yuzler.map((y) => y.sira)), rotaAnahtarlari(await rotaAdimlari(db, m.malzemeNo)), kayitli, govde.isaretler);
  if (hata !== null) throw dogrulama(hata, 'isaretler');
  if ((await sorgular.yuzeyYaz(db, revizyonId, govde.surum, kullanici.id, govde.isaretler)) === null) throw eskiSurum();
  return yuzeyOku(db, revizyonId);
}

// İş yoksa (tarama yakalamadı) açılır; varsa sürüm koşuluyla yeniden kuyruğa girer. Süren iş de yeniden kuyruğa alınabilir:
// süreç sonucu dönünce 'bitti' yazar, yeni tur aynı içeriği yeniden hesaplar (zarar yok).
export async function yenidenHesapla(db: Db, revizyonId: number, surum: number | null): Promise<GeometriAnalizCevabi> {
  const m = await model(db, revizyonId);
  const var_ = await sorgular.is(db, revizyonId);
  if (var_ === null) {
    if (surum !== null) throw eskiSurum();
    const eklenen = await sorgular.kuyrugaEkle(db, [m]);
    if (eklenen === 0) throw eskiSurum();
  } else {
    if (surum === null) throw eskiSurum();
    if ((await sorgular.yenidenKuyruga(db, revizyonId, surum)) === null) throw eskiSurum();
  }
  return analizCevabi(db, m);
}

// Görüntüleyicinin dosyası: listede gösterilen revizyon (geometri.oku); Çizim Merkezi okuma yetkisi ayrıca istenmez.
export async function modelDosyasi(db: Db, revizyonId: number): Promise<IkiliCevap> {
  const m = await model(db, revizyonId);
  const d = await alinanRevizyonDosyasi(db, m.belgeId, m.ozet);
  if (d === null) throw bulunamadi(ILETILER.dosyaYok);
  return d.dosya;
}

export async function kuyrugaTara(db: Db): Promise<number> {
  return sorgular.kuyrugaEkle(db, await modeller(db));
}

async function dosyaOku(db: Db, is: sorgular.IsSatiri): Promise<Uint8Array | string> {
  const d = await alinanRevizyonDosyasi(db, is.belgeId, is.ozet);
  if (d === null) return ILETILER.dosyaYok;
  if (d.dosya.boyut > DOSYA_EN_BUYUK_BAYT) return ILETILER.dosyaBuyuk;
  const parcalar: Buffer[] = [];
  let toplam = 0;
  for await (const p of d.dosya.akis(db)) {
    toplam += p.length;
    if (toplam > DOSYA_EN_BUYUK_BAYT) return ILETILER.dosyaBuyuk;
    parcalar.push(p);
  }
  const veri = new Uint8Array(Buffer.concat(parcalar));
  return bicimDenetimi(is.dosyaTuru, veri) ?? veri;
}

// Zamanlayıcı turu: tara, öksüzleri kapat, sırayla en çok TUR_BASINA_EN_COK_IS işi hesaplat. Dosya kısa transaction'da okunur,
// hesap transaction dışında beklenir (bağlantı tutulmaz), sonuç ayrı transaction'da yazılır.
export async function geometriTuru(vt: Veritabani, surec: GeometriSureci, gunluk: Gunluk): Promise<number> {
  await vt.tx(async (db) => {
    await kuyrugaTara(db);
    for (const o of await sorgular.oksuzIsler(db)) {
      await sorgular.isBitir(db, o.id, hataSonrasiDurum(o.denemeSayisi, false), ILETILER.surecDustu);
    }
  });
  const alinanlar: number[] = [];
  while (alinanlar.length < TUR_BASINA_EN_COK_IS) {
    const alinan = await vt.tx(async (db) => {
      const is = await sorgular.siradakiIsiAl(db, alinanlar);
      if (is === null) return null;
      alinanlar.push(is.id);
      const veri = await dosyaOku(db, is);
      if (typeof veri === 'string') {
        await sorgular.isBitir(db, is.id, 'hata', veri);
        return { is, veri: null };
      }
      return { is, veri };
    });
    if (alinan === null) break;
    if (alinan.veri === null) continue;
    const { is, veri } = alinan;
    const yanit = await surec.hesapla(is.dosyaTuru, veri);
    await vt.tx(async (db) => {
      if (yanit.tamam) {
        await sorgular.analizYaz(db, { revizyonId: is.revizyonId, belgeId: is.belgeId, ozet: is.ozet, motor: MOTOR, olcum: yanit.olcum, sureMs: yanit.sureMs, tanimaSurumu: TANIMA_SURUMU });
        await sorgular.montajYaz(db, is.revizyonId, MOTOR, yanit.montaj);
        await sorgular.yuzlerYaz(db, is.revizyonId, YUZ_MOTORU, yanit.yuzler);
        await sorgular.ozelliklerYaz(db, is.revizyonId, YUZ_MOTORU, yanit.yuzler === null ? null : yanit.ozellikler);
        await sorgular.saglikYaz(db, is.revizyonId, YUZ_MOTORU, yanit.saglik);
        await sorgular.isBitir(db, is.id, 'bitti', null);
      } else {
        if (!yanit.kalici) gunluk.uyar(`Geometri hesabı yarıda kaldı (revizyon ${String(is.revizyonId)}): ${yanit.hata}`);
        await sorgular.isBitir(db, is.id, hataSonrasiDurum(is.denemeSayisi, yanit.kalici), hataMetniKisalt(yanit.hata));
      }
    });
  }
  return alinanlar.length;
}

// Eski sürümle okunmuş modellerin cep ve kanal için yeniden okunması (4408). Yeni model beklemez: yalnız kuyruk boşken, turun kalan
// yerinde ve aynı tek hesap süreciyle. Yalnız cep ve kanal satırları ile tanıma sürümü yazılır; ölçü, yüz, sağlık, montaj ve iş durumu
// değişmez. Okunamayan ya da yüz listesi kayıttakinden ayrılan modelde satır silinmez, yalnız deneme yazılır.
export async function tanimaTuru(vt: Veritabani, surec: GeometriSureci, gunluk: Gunluk, enCok: number): Promise<number> {
  let okunan = 0;
  while (okunan < enCok) {
    const alinan = await vt.tx(async (db) => {
      // Bu tur sürerken yayına giren model de kuyruğa girer ve eski modellerin önüne geçer.
      const liste = await modeller(db);
      await sorgular.kuyrugaEkle(db, liste);
      if (await sorgular.bekleyenIsVarMi(db)) return null;
      const revizyonlar = [...new Set(liste.map((m) => m.revizyonId))];
      const is = await sorgular.tanimaBekleyen(db, revizyonlar, TANIMA_SURUMU, EN_COK_DENEME);
      return is === null ? null : { is, veri: await dosyaOku(db, is) };
    });
    if (alinan === null) break;
    okunan += 1;
    const { is, veri } = alinan;
    const yanit = typeof veri === 'string' ? { tamam: false as const, kalici: true, hata: veri } : await surec.hesapla(is.dosyaTuru, veri);
    await vt.tx(async (db) => {
      if (!(await sorgular.isDegismedi(db, is.id, is.surum))) return;
      const a = await sorgular.analiz(db, is.revizyonId);
      if (a === null || a.ozet !== is.ozet) return;
      if (yanit.tamam && yanit.yuzler !== null && yanit.ozellikler !== null && yuzListesiAyni(await sorgular.yuzler(db, is.revizyonId), yanit.yuzler)) {
        // Delik tanıma da düzeldi (4914): bütün satırlar yenilenir. İmza delik, pah ve radyüs sayısına bakar; sayı değiştiyse eskir.
        const once = await sorgular.ozellikSayilari(db, is.revizyonId);
        await sorgular.ozelliklerYaz(db, is.revizyonId, YUZ_MOTORU, yanit.ozellikler);
        const sonra = await sorgular.ozellikSayilari(db, is.revizyonId);
        if (GEOMETRI_TEMEL_OZELLIK_TURLERI.some((t) => once[t] !== sonra[t])) await sorgular.imzaSil(db, is.revizyonId);
        await sorgular.tanimaSurumuYaz(db, is.revizyonId, TANIMA_SURUMU);
        return;
      }
      const onceki = a.tanimaDenenen === TANIMA_SURUMU ? a.tanimaDeneme : 0;
      await sorgular.tanimaDenemesiYaz(db, is.revizyonId, TANIMA_SURUMU, yanit.tamam || yanit.kalici ? EN_COK_DENEME : onceki + 1);
      gunluk.uyar(`Cep ve kanal için yeniden okunamadı (revizyon ${String(is.revizyonId)}): ${yanit.tamam ? 'yüz listesi kayıttakiyle aynı değil' : yanit.hata}`);
    });
  }
  return okunan;
}

// Zamanlayıcının tek turu: önce kuyruk, kalan yerde eski modeller.
export async function hesapTuru(vt: Veritabani, surec: GeometriSureci, gunluk: Gunluk): Promise<void> {
  const alinan = await geometriTuru(vt, surec, gunluk);
  await tanimaTuru(vt, surec, gunluk, TUR_BASINA_EN_COK_IS - alinan);
}

// Malzemenin yayındaki 3B model revizyonları (3209 a, Risk R2): rota talimat sahnesi kaydında modelin ürüne ait olduğunu denetler.
// Yetki denetlemez; çağıran kendi yazma işlemini ister.
export async function malzemeModelRevizyonlari(db: Db, malzemeNo: number): Promise<number[]> {
  return (await modeller(db)).filter((x) => x.malzemeNo === malzemeNo).map((x) => x.revizyonId);
}

// ---------------- Şekil imzası ve benzer malzemeler (4405, CAPP K1) ----------------

// Zamanlayıcı turu (Risk k2): imzası eksik ya da eski en çok IMZA_TUR_BASINA analiz. Her imza kendi kısa transaction'ında yazılır;
// bozuk satır atlanır ve günlüğe düşer, tur sürer. Eşzamanlı iki tur aynı satırı bozmaz (imzaYaz koşullu).
export async function imzaTuru(vt: Veritabani, gunluk: Gunluk): Promise<number> {
  const bekleyenler = await vt.tx((db) => sorgular.imzaBekleyenAnalizler(db, IMZA_SURUMU, IMZA_TUR_BASINA));
  let yazilan = 0;
  for (const revizyonId of bekleyenler) {
    try {
      const yazildi = await vt.tx(async (db) => {
        const a = await sorgular.analiz(db, revizyonId);
        if (a === null) return false;
        const yuzler = await sorgular.yuzler(db, revizyonId);
        const o = await sorgular.ozellikSayilari(db, revizyonId);
        const imza = sekilImzasi({
          obb: { a: a.obbA, b: a.obbB, c: a.obbC, yon: [0, 1, 2].map((i) => a.obbYon.slice(i * 3, i * 3 + 3)) },
          hacimMm3: a.hacimMm3, alanMm2: a.alanMm2, yuzler: yuzler.length === 0 ? null : yuzler,
          ozellikSayisi: { delik: o.delik ?? 0, pah: o.pah ?? 0, radyus: o.radyus ?? 0 },
        });
        if (imza === null) return false;
        await sorgular.imzaYaz(db, revizyonId, IMZA_SURUMU, a.hesapZamani, imza);
        return true;
      });
      if (yazildi) yazilan += 1;
    } catch (e) {
      gunluk.uyar(`Şekil imzası yazılamadı (revizyon ${String(revizyonId)}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return yazilan;
}

export type BenzerDurumu = 'tamam' | 'model-yok' | 'analiz-bekliyor' | 'analiz-hatali' | 'imza-bekliyor';
export interface BenzerOlcu { aMm: number; bMm: number; cMm: number; donel: boolean | null }
export interface BenzerMalzeme {
  malzemeNo: number; revizyonId: number; benzerlik: number; ayniModel: boolean; kaba: boolean; nedenler: string[]; olcu: BenzerOlcu;
}
export interface BenzerMalzemeler { durum: BenzerDurumu; kaynak: { revizyonId: number; olcu: BenzerOlcu } | null; adaylar: BenzerMalzeme[] }

const imzaOlcusu = (i: sorgular.ImzaSatiri): BenzerOlcu => ({ aMm: i.obbA, bMm: i.obbB, cMm: i.obbC, donel: i.kaba ? null : i.donel });
const imzaOf = (i: sorgular.ImzaSatiri): SekilImzasi => ({ donel: i.donel, kaba: i.kaba, vektor: i.vektor });

// Malzemenin seçili modeline (kapak, yoksa son revizyon) en çok benzeyen öbür malzemeler, benzerlik azalan. Aynı dosya (özet) başka kartta
// benzerlik 1 ve "aynı model". Yetki denetlemez: çağıran kendi okuma işlemini ister.
export async function benzerMalzemeler(db: Db, malzemeNo: number, enCok: number): Promise<BenzerMalzemeler> {
  const secili = malzemeBasinaModel(await modeller(db));
  const m = secili.get(malzemeNo);
  if (m === undefined) return { durum: 'model-yok', kaynak: null, adaylar: [] };
  const imzalar = new Map((await sorgular.guncelImzalar(db, IMZA_SURUMU)).map((i) => [i.revizyonId, i]));
  const k = imzalar.get(m.revizyonId);
  if (k === undefined || k.ozet !== m.ozet) {
    const a = await sorgular.analiz(db, m.revizyonId);
    if (a !== null && a.ozet === m.ozet) return { durum: 'imza-bekliyor', kaynak: null, adaylar: [] };
    const is = await sorgular.is(db, m.revizyonId);
    return { durum: is?.durum === 'hata' ? 'analiz-hatali' : 'analiz-bekliyor', kaynak: null, adaylar: [] };
  }
  const kaynakImza = imzaOf(k);
  const adaylar: BenzerMalzeme[] = [];
  for (const [no, model] of secili) {
    if (no === malzemeNo) continue;
    const i = imzalar.get(model.revizyonId);
    if (i === undefined || i.ozet !== model.ozet) continue;
    const ayniModel = i.ozet === k.ozet;
    const aday = imzaOf(i);
    adaylar.push({
      malzemeNo: no, revizyonId: model.revizyonId, benzerlik: ayniModel ? 1 : benzerlik(kaynakImza, aday), ayniModel, kaba: kaynakImza.kaba || aday.kaba,
      nedenler: ayniModel ? ['aynı 3B model dosyası'] : benzerlikNedenleri(kaynakImza, aday), olcu: imzaOlcusu(i),
    });
  }
  adaylar.sort((x, y) => y.benzerlik - x.benzerlik || x.malzemeNo - y.malzemeNo);
  return { durum: 'tamam', kaynak: { revizyonId: m.revizyonId, olcu: imzaOlcusu(k) }, adaylar: adaylar.slice(0, enCok) };
}

// ---------------- Özellik özeti (4406, CAPP K2) ----------------

// Ön rotaya operasyon önerisinin şekil girdisi. Model seçimi malzemeGeometrisi ile aynı (kapak, yoksa son yayına giren). "Tanıma yapıldı"
// ozellikCevabi ile aynı kaynaktan (Risk k1): analiz bu dosyanın ve yüz özeti var. Tanıma yoksa ozellik null (0 adet değil), durum ayrı.
export type OzellikOzetiDurumu = 'tamam' | 'model-yok' | 'analiz-bekliyor' | 'analiz-hatali' | 'ozellik-yok';
// cep (4408) yalnız tanıma güncelse ve modelde düzlem yüz varsa dolu: eski modelde ve bütün yüzleri serbest yazılmış dosyada "cep yok"
// denmez, tanima nedenini söyler (guncel ama null: düzlem yüz yok). serbestYuzeyYuzde kayıtlı yüzlerden
// hesaplanır, yeniden okuma beklemez; IGES'te null.
export interface MalzemeOzellikOzeti {
  durum: OzellikOzetiDurumu; revizyonId: number | null; tip: GeometriTipi | null; ozellik: OzellikSayimi | null;
  tanima: GeometriTanimaDurumu | null; cep: CepSayimi | null; serbestYuzeyYuzde: number | null;
}

export async function malzemeOzellikOzeti(db: Db, malzemeNo: number): Promise<MalzemeOzellikOzeti> {
  const m = malzemeBasinaModel(await modeller(db)).get(malzemeNo);
  const bos = { tip: null, ozellik: null, tanima: null, cep: null, serbestYuzeyYuzde: null };
  if (m === undefined) return { durum: 'model-yok', revizyonId: null, ...bos };
  const a = await sorgular.analiz(db, m.revizyonId);
  if (a === null || a.ozet !== m.ozet) {
    const is = await sorgular.is(db, m.revizyonId);
    return { durum: is?.durum === 'hata' ? 'analiz-hatali' : 'analiz-bekliyor', revizyonId: m.revizyonId, ...bos };
  }
  const tip = parcaTipi(await hamCevabi(db, m, {}));
  const oz = await ozellikCevabi(db, m);
  if (oz.ozellikler === null || oz.gruplar === null) return { ...bos, durum: 'ozellik-yok', revizyonId: m.revizyonId, tip };
  const yuzler = await sorgular.yuzler(db, m.revizyonId);
  return {
    durum: 'tamam', revizyonId: m.revizyonId, tip, ozellik: ozellikSayimi(oz.ozellikler, oz.gruplar), tanima: oz.tanima,
    cep: oz.tanima === 'guncel' && yuzler.some((y) => y.tur === 'duzlem') ? cepSayimi(oz.ozellikler) : null,
    serbestYuzeyYuzde: serbestYuzeyYuzdesi(yuzler, m.dosyaTuru),
  };
}

// Süre önerisi (4407, CAPP K3): malzemenin seçili modelinin (kapak, yoksa son revizyon) talaştan süre tahmini, kalibreyse kalibre aralığı,
// değilse başlangıç katsayılarıyla aralık. Yalnız parça toplamının kontrolüdür; operasyona yazılmaz (1195 c). Model ya da hesap yoksa null.
// Yetki denetlemez; çağıran (proses) geometri.oku ister.
export interface MalzemeSureOzeti { altDk: number; ortaDk: number; ustDk: number; kalibre: boolean; n: number; hataYuzde: number | null }
export async function malzemeSureOzeti(db: Db, malzemeNo: number): Promise<MalzemeSureOzeti | null> {
  const m = malzemeBasinaModel(await modeller(db)).get(malzemeNo);
  if (m === undefined) return null;
  const t = await sureTahminiOku(db, m.revizyonId, {});
  if (t.kalibrasyon !== null) {
    const k = t.kalibrasyon;
    return { altDk: k.altDk, ortaDk: k.ortaDk, ustDk: k.ustDk, kalibre: true, n: k.n, hataYuzde: k.hataYuzde };
  }
  const a = t.onsel ?? (t.altDk === null || t.ortaDk === null || t.ustDk === null ? null : { altDk: t.altDk, ortaDk: t.ortaDk, ustDk: t.ustDk });
  return a === null ? null : { altDk: a.altDk, ortaDk: a.ortaDk, ustDk: a.ustDk, kalibre: false, n: 0, hataYuzde: null };
}
