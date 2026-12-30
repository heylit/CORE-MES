import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { HUCRE_TURLERI, TOPLAM_TURLERI, type HucreTuru, type TelafiKipi, type ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { UretimGirisiKontrolGirdisi, UretimGirisiSecimi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { elleAsimIletisi, ELLE_HURDA_NEDENI, elleDuzeltmeIhlali, elleZamanlari } from './elle-hareket-kurallar.ts';
import { duzeltmeHazirla, duzeltmeUygula, duzeltmeYaz, elleGirdiDenetle, elleHareketYaz, girenAsimlari, ilkParcaBekliyor, netDenetle } from './elle-hareket.ts';
import { hurdaTabaniniKoru } from './hurda-tabani.ts';
import { hammaddeOnceSorusu } from './hammadde-once.ts';
import { acikFasonSaglami, adimaGiren, emirdenGiren, fasonaGidenleKoru, fasonBaglami, fasonOzeti, fasonTamamla, kararBeklerkenDenetle, oncekiAdim } from './is-emri-servis.ts';
import { katilacakKollar } from './katilacak-kollar.ts';
import {
  adimTuketimi, bizdeMuayeneMi, BIRLESME_BEKLENIYOR, BIRLESME_GELMEDI, fasonAcigi, fasonMu, IS_EMRI_YOK, KAPANIS_KILITLI, karantinaGkkFasonu, kolBekleyenFason, kontrolAdimiMi, UST_KAYIT_ISLEM,
} from './kurallar.ts';
import { elleEngelIzleri, elleEngelleriyle } from './kural-gecisi.ts';
import * as servis from './servis.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import * as s from './sorgular.ts';
import { hareketEkle } from './sorgular/elle-hareket/sorgular.ts';
import { adiminAsilSayimlari, adimlarinEmirleri, emirleriSiraylaKilitle, smartesBagliAdimIdleri } from './sorgular/uretim-girisi/sorgular.ts';
import { fasonArtir, gideniAzalt, type FasonBaglari, type FasonDegisimi } from './toplam-fason.ts';
import {
  acikKalacak, adimYolu, azalisiDagit, beklemedenBiter, beklenenKollar, bitirEksik, bitirFirmada, donusKilitleri, enAzToplam, FASON_KAPATMA_YETKISI, fasonArdiKapali, fasondanDonen, hataliKolVar,
  ilkParcaBekleyecek, katilacakBilgisi, katilincaArtar, TOPLAM_ACIK_BIRAKILDI, TOPLAM_BITIR_ACIK_CALISMA, TOPLAM_BITIR_ACIK_DEGIL, TOPLAM_BITIR_SMARTES, TOPLAM_BITIR_YETKI, type KatilacakKol, oncekiArtmali, tasinanPaylar, TOPLAM_DEGISIKLIK_YOK, TOPLAM_DEGISTI, TOPLAM_DONEN_AZALMAZ, TOPLAM_GIDEN_FASONSUZ, TOPLAM_ILK_PARCA, TOPLAM_KAPANIS_FARKLI, TOPLAM_NEDEN, TOPLAM_TELAFI_ILK_PARCA, TOPLAM_TELAFI_NEDEN, TOPLAM_URETEN, toplamKilidi, type AdimYolu, type ToplamEngeli,
} from './toplam-kurallar.ts';
import { adimBagi, fasonunYolu } from './uretim-girisi-okumasi.ts';

// 4770 D2: tablonun hücresinde yazılan doğru toplam. Fark, artışta elle girişin, azalışta düzeltmenin yolundan yazılır; bütün emirler tek
// işlemdedir. Emir içinde önce azalışlar sondan başa, sonra artışlar rota sırasıyla yazılır: sonraki operasyon yerini önce bırakır, önceki
// parçasını önce verir. Sonraki operasyon ve fason denetimi emir başına bir kez, bütün yazmaların net sonucuyla koşar.
export const TERMINAL_URETIM_YOK = 'Bitmiş operasyonu yeniden açmak için terminalde üretim yetkisi gerekir.';

type Girdi = Omit<UretimGirisiKontrolGirdisi, 'operasyonlar'>;
type Adim = Awaited<ReturnType<typeof s.isEmirleriGetir>>[number];
// Operasyon no'suna göre hücrenin kilit nedeni; yazılabilende null.
type Kilitler = ReadonlyMap<number, string | null>;
// fason: yalnız fason operasyonunda dolu; yazması kendi yolundandır. telafi: operasyonu SmartES sayar, fark telafi olarak yazılır.
// bitir: kişinin bitirme kararı; true bitirir, false adedi tamamlansa da açık bırakır, null karar yok.
interface Degisen { bitir: boolean | null; telafi: { kip: TelafiKipi | null; emirBitti: boolean } | null; adim: Adim; fark: Record<ToplamTuru, number>; simdi: Record<ToplamTuru, number>; yolu: AdimYolu; kapanisFarkli: boolean; fason: FasonDegisimi | null }
export interface DusulenKayit { isEmriId: number; tur: HucreTuru; kisiId: number; zaman: string; refakatPartisiId: number | null; eski: number; yeni: number }
export interface ToplamSonucu { emirIdleri: number[]; engeller: ToplamEngeli[]; uyarilar: string[]; dusulen: DusulenKayit[]; yenidenAcilan: number[]; bitirilen: number[]; bekleyen: BekleyenOperasyon[]; yazilan: number }
// Gelenin hepsi yazılmış, hatalı parçanın katılması beklendiği için kendiliğinden bitmeyen operasyon. bitirilebilir: kişi beklemeden bitirebilir.
export interface BekleyenOperasyon { isEmriId: number; opNo: number; adet: number; metin: string; bitirilebilir: boolean }
// Azaltılamayan kaydın iletide okunan adı (kişi, zaman, lot).
export type KayitAdi = (k: DusulenKayit) => Promise<string>;
// SmartES'in saydığı operasyonda değişen toplam: SmartES'e göre farkın defteri SmartES modülündedir, çağıran verir. Yazılamıyorsa hata atar.
export interface TelafiIstegi { isEmriId: number; fark: Record<ToplamTuru, number>; kip: TelafiKipi | null; neden: string; kisiId: number; emirBitti: boolean }
export interface ToplamBaglari extends FasonBaglari { kayitAdi: KayitAdi; telafiYaz: (g: TelafiIstegi) => Promise<void> }

// Önce bütün üst emirler (üstlerinin üstü dahil), sonra emirler, kimlik sırasıyla: adımı bitiren ve açan komutlar da üstü önce kilitler.
export async function toplamEmirleriniKilitle(db: Db, isEmriIdleri: readonly number[]): Promise<{ yerler: Awaited<ReturnType<typeof adimlarinEmirleri>>; emirIdleri: number[] }> {
  const yerler = await adimlarinEmirleri(db, isEmriIdleri);
  if (yerler.length !== isEmriIdleri.length) throw bulunamadi(IS_EMRI_YOK);
  const emirIdleri = [...new Set(yerler.map((y) => y.emirId))].sort((a, b) => a - b);
  await s.emirleriUstleriyleKilitle(db, yerler.flatMap((y) => (y.ustEmirId === null ? [] : [y.ustEmirId])));
  await emirleriSiraylaKilitle(db, emirIdleri);
  return { yerler, emirIdleri };
}

export async function toplamlariYaz(db: Db, kullanici: Kullanici, g: UretimGirisiKontrolGirdisi, bag: ToplamBaglari): Promise<ToplamSonucu> {
  const { yerler, emirIdleri } = await toplamEmirleriniKilitle(db, g.operasyonlar.map((o) => o.isEmriId));
  const sonuc: ToplamSonucu = { emirIdleri, engeller: [], uyarilar: [], dusulen: [], yenidenAcilan: [], bitirilen: [], bekleyen: [], yazilan: 0 };
  for (const emirId of emirIdleri) {
    const istenen = g.operasyonlar.filter((o) => yerler.some((y) => y.isEmriId === o.isEmriId && y.emirId === emirId));
    const { emirNo, degisen, kilitler } = await degisenler(db, kullanici, emirId, istenen);
    await emriYaz(db, kullanici, { id: emirId, no: emirNo }, degisen, kilitler, g, bag, sonuc);
  }
  if (sonuc.yazilan + sonuc.bitirilen.length === 0) throw dogrulama(TOPLAM_DEGISIKLIK_YOK, 'operasyonlar');
  return sonuc;
}

async function degisenler(db: Db, kullanici: Kullanici, emirId: number, istenen: UretimGirisiKontrolGirdisi['operasyonlar']): Promise<{ emirNo: string; degisen: Degisen[]; kilitler: Kilitler }> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || e.malzemeNo === null || e.arsiv || !['planli', 'basladi', 'bitti'].includes(e.durum)) throw cakisma('Kapalı emrin toplamı değiştirilmez.');
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  if ((await s.kapanisBul(db, emirId))?.durum === 'tamam') throw cakisma(KAPANIS_KILITLI);
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const smartesli = await smartesBagliAdimIdleri(db, [emirId]);
  const kilitli = (a: Adim): string | null => toplamKilidi({
    fason: fasonMu(a), kontrol: kontrolAdimiMi(a), muayene: bizdeMuayeneMi(a), istasyonId: a.istasyonId, bag: adimBagi(hepsi, a), kol: e.birlesmeOpNo !== null,
    bitmis: a.durum === 'tamam',
  });
  const kilitler: Kilitler = new Map(hepsi.map((a) => [a.opNo, kilitli(a) ?? (a.durum === 'tamam' && !smartesli.has(a.id) && !islemVarMi(kullanici, 'terminal.uret') ? TERMINAL_URETIM_YOK : null)]));
  const sayac = new Map((await s.adimSayaclariGetir(db, istenen.map((o) => o.isEmriId))).map((x) => [x.isEmriId, x]));
  const hareketler = await s.fasonHareketleriGetir(db, istenen.map((o) => o.isEmriId));
  const donus = new Map<number, ReturnType<typeof donusKilitleri>>();
  for (const a of hepsi) if (fasonMu(a) && istenen.some((o) => o.isEmriId === a.id)) donus.set(a.id, donusKilitleri(await fasonunYolu(db, e.kontrolModeli, hepsi, a)));
  const degisen = istenen.map((o): Degisen => {
    const adim = hepsi.find((a) => a.id === o.isEmriId)!;
    if (adim.durum === 'iptal') throw cakisma('İptal edilmiş operasyonun toplamı değiştirilmez.');
    const kilit = kilitli(adim);
    if (kilit !== null) throw cakisma(`OP ${String(adim.opNo)}: ${kilit}`);
    const bitir = o.bitir ?? null;
    if (fasonMu(adim)) return { bitir, telafi: null, adim, fark: { saglam: 0, hurda: 0 }, simdi: { saglam: 0, hurda: 0 }, yolu: 'acik', kapanisFarkli: false, fason: fasonDegisimi(emirId, adim, o, hareketler.filter((h) => h.isEmriId === adim.id), donus.get(adim.id)!) };
    if (o.giden !== undefined) throw cakisma(`OP ${String(adim.opNo)}: ${TOPLAM_GIDEN_FASONSUZ}`);
    const x = sayac.get(adim.id);
    const bitmis = adim.durum === 'tamam';
    const gorunen = { saglam: bitmis ? adim.saglamAdet : x?.saglam ?? null, hurda: x?.hurda ?? null };
    const simdi = { saglam: gorunen.saglam ?? 0, hurda: gorunen.hurda ?? 0 };
    const fark = { saglam: 0, hurda: 0 };
    for (const tur of TOPLAM_TURLERI) {
      const t = o[tur];
      if (t === undefined) continue;
      if (t.eski !== gorunen[tur]) throw cakisma(TOPLAM_DEGISTI, { degisen: { isEmriId: adim.id } });
      fark[tur] = t.yeni - simdi[tur];
    }
    const telafi = smartesli.has(adim.id) ? { kip: o.telafi ?? null, emirBitti: e.durum === 'bitti' } : null;
    if (telafi !== null && bitir === true) throw cakisma(`OP ${String(adim.opNo)}: ${TOPLAM_BITIR_SMARTES}`);
    return { bitir, telafi, adim, fark, simdi, yolu: telafi !== null ? (bitmis ? 'duzeltme' : 'acik') : adimYolu(bitmis, fark), kapanisFarkli: bitmis && (x?.saglam ?? 0) !== (adim.saglamAdet ?? 0), fason: null };
  }).filter((d) => degisenHucreler(d) > 0 || d.bitir === true).sort((a, b) => a.adim.sira - b.adim.sira);
  return { emirNo: e.emirNo, degisen, kilitler };
}
const degisenHucreler = (d: Degisen): number => (d.fason === null ? TOPLAM_TURLERI.filter((t) => d.fark[t] !== 0) : HUCRE_TURLERI.filter((t) => d.fason!.fark[t] !== 0)).length;

function fasonDegisimi(
  emirId: number, adim: Adim, o: UretimGirisiKontrolGirdisi['operasyonlar'][number], hareketler: readonly s.FasonHareketiSatiri[], kilit: ReturnType<typeof donusKilitleri>,
): FasonDegisimi {
  const x = hareketler.length === 0 ? null : fasonOzeti(hareketler);
  const gorunen: Record<HucreTuru, number | null> = { giden: x?.gonderilen ?? null, saglam: x?.donenSaglam ?? null, hurda: x?.donenHurda ?? null };
  const fark = { giden: 0, saglam: 0, hurda: 0 };
  for (const tur of HUCRE_TURLERI) {
    const t = o[tur];
    if (t === undefined) continue;
    if (t.eski !== gorunen[tur]) throw cakisma(TOPLAM_DEGISTI, { degisen: { isEmriId: adim.id } });
    fark[tur] = t.yeni - (gorunen[tur] ?? 0);
    // Bitirirken görülen toplamların hepsi gelir; değişmeyen hücrenin kilidi sorulmaz.
    if (tur !== 'giden' && fark[tur] !== 0 && kilit[tur] !== null) throw cakisma(`OP ${String(adim.opNo)}: ${kilit[tur]}`);
    if (tur !== 'giden' && fark[tur] < 0) throw cakisma(`OP ${String(adim.opNo)}: ${TOPLAM_DONEN_AZALMAZ}`);
  }
  return { emirId, isEmriId: adim.id, opNo: adim.opNo, fark, siparisSatirId: o.siparisSatirId ?? null, malzemeler: o.malzemeler, hedefKonumId: o.hedefKonumId ?? null, firma: o.firmaId === undefined ? null : { firmaId: o.firmaId, fasonIsaretle: o.fasonIsaretle === true }, firmasiz: o.firmasiz === true };
}

async function emriYaz(
  db: Db, kullanici: Kullanici, emir: { id: number; no: string }, degisen: readonly Degisen[], kilitler: Kilitler, g: Girdi, bag: ToplamBaglari, sonuc: ToplamSonucu,
): Promise<void> {
  if (degisen.length === 0) return;
  const emirId = emir.id;
  const farklar = degisen.flatMap((d) => TOPLAM_TURLERI.map((t) => d.fark[t]));
  if ((farklar.some((f) => f < 0) || degisen.some((d) => (d.fason?.fark.giden ?? 0) < 0)) && (g.neden === null || g.neden === '')) throw dogrulama(TOPLAM_NEDEN, 'neden');
  if (degisen.some((d) => d.telafi !== null) && (g.neden === null || g.neden === '')) throw dogrulama(TOPLAM_TELAFI_NEDEN, 'neden');
  if (farklar.some((f) => f > 0) && g.operatorId === null) throw dogrulama(TOPLAM_URETEN, 'operatorId');
  if (degisen.some((d) => d.fark.hurda > 0) && g.hurdaNedeniId === null) throw dogrulama(ELLE_HURDA_NEDENI, 'hurdaNedeniId');
  const adiyla = <T>(adim: Adim, is: () => Promise<T>): Promise<T> => operasyonAdiyla(db, emirId, adim, kilitler, is);
  const once = await girenAsimlari(db, emirId, await s.isEmirleriGetir(db, [emirId]));
  // SmartES'e göre fark, sayım yazılmadan önceki toplamdan hesaplanır.
  for (const d of degisen) if (d.telafi !== null) await adiyla(d.adim, () => bag.telafiYaz({ isEmriId: d.adim.id, fark: d.fark, kip: d.telafi!.kip, neden: g.neden!, kisiId: kullanici.id, emirBitti: d.telafi!.emirBitti }));
  await hurdaTabaniniKoru(db, emirId, () => fasonaGidenleKoru(db, emirId, async () => {
    const dusen: DusulenKayit[] = [];
    for (const d of [...degisen].reverse()) {
      const f = d.fason;
      if (f !== null) {
        if (f.fark.giden < 0) {
          const r = await adiyla(d.adim, () => gideniAzalt(db, kullanici, f, g.neden!, bag));
          sonuc.dusulen.push(...r.dusulen.map((k) => ({ ...k, isEmriId: f.isEmriId, tur: 'giden' as const, refakatPartisiId: null })));
          sonuc.uyarilar.push(...r.uyarilar.map((u) => `OP ${String(f.opNo)}: ${u}`));
        }
        continue;
      }
      for (const tur of TOPLAM_TURLERI) {
        if (d.fark[tur] < 0) for (const k of await azalt(db, kullanici, emirId, d, tur, g.neden!, bag.kayitAdi)) dusen.push(k);
      }
    }
    sonuc.dusulen.push(...dusen);
    // Bitmiş operasyonların hepsi yazmadan önce açılır: emir, son yazılan operasyonla bir kez biter.
    for (const d of degisen) if (d.yolu === 'yeniden-ac') await adiyla(d.adim, () => yenidenAc(db, kullanici, emirId, d, sonuc));
    for (const d of degisen) {
      // Her operasyondan önce okunur: öncekinin bitişi birleşmeyi buraya kaydırmış olabilir.
      const kollar = (await katilacakKollar(db, [emirId])).get(emirId)?.get(d.adim.opNo) ?? [];
      const bitis: Bitis = { kollar, kendiliginden: d.bitir === null && !hataliKolVar(kollar) };
      const f = d.fason;
      if (f !== null) {
        if (HUCRE_TURLERI.some((t) => f.fark[t] > 0)) {
          const r = await adiyla(d.adim, () => fasonArtir(db, kullanici, { ...f, fark: { ...f.fark, giden: Math.max(0, f.fark.giden) } }, g.tarih, bag, bitis.kendiliginden));
          sonuc.uyarilar.push(...r.uyarilar.map((u) => (u.startsWith('OP ') ? u : `OP ${String(f.opNo)}: ${u}`)));
          if (r.acikKaldi !== null) sonuc.uyarilar.push(acikKalacak(f.opNo, beklenenle(r.acikKaldi, kollar)));
        }
        if (!bitis.kendiliginden) await bitisiSonuclandir(db, kullanici, emir, d, kollar, g, sonuc, adiyla);
        continue;
      }
      const artan = { saglam: Math.max(0, d.fark.saglam), hurda: Math.max(0, d.fark.hurda) };
      if (artan.saglam > 0 && await ilkParcaBekliyor(db, emirId, d.adim)) sonuc.uyarilar.push(ilkParcaBekleyecek(d.adim.opNo, artan.saglam));
      const bundanDusen = dusen.filter((k) => k.isEmriId === d.adim.id).map((k) => ({ refakatPartisiId: k.refakatPartisiId, adet: k.eski - k.yeni }));
      for (const tur of TOPLAM_TURLERI) {
        const { paylar, kalan } = tasinanPaylar(bundanDusen, artan[tur]);
        if (paylar.length > 0) await adiyla(d.adim, () => tasi(db, kullanici, emirId, d, tur, paylar, g, sonuc));
        artan[tur] = kalan;
      }
      if (artan.saglam + artan.hurda > 0) await adiyla(d.adim, () => (d.telafi !== null ? telafiEkle(db, kullanici, emirId, d, artan, g, sonuc) : ekle(db, kullanici, emirId, d, artan, g, sonuc, bitis)));
      if (!bitis.kendiliginden && d.telafi === null) await bitisiSonuclandir(db, kullanici, emir, d, kollar, g, sonuc, adiyla);
    }
  }));
  await netDenetle(db, emirId, degisen.map((d) => d.adim.id), once);
  sonuc.yazilan += degisen.reduce((n, d) => n + degisenHucreler(d), 0);
}

// kendiliginden: gelenin hepsi yazılınca operasyon biter. Katılacak hatalı parça varken ya da kişi karar verdiyse bitmez.
interface Bitis { kollar: readonly KatilacakKol[]; kendiliginden: boolean }
const beklenenle = (neden: string, kollar: readonly KatilacakKol[]): string => (kollar.length > 0 && (neden === BIRLESME_GELMEDI || neden === BIRLESME_BEKLENIYOR) ? `${neden} ${beklenenKollar(kollar)}` : neden);

// Adedi yazılan ama kendiliğinden bitmeyen operasyon: kişi bitirmek istediyse terminaldeki Bitir'in (fasonda kapatmanın) yolu koşar, istemediyse
// neden açık kaldığı söylenir. Kayıt, üretenin değil girişi yapan kişinin yetkisi ve adıyla yazılır.
async function bitisiSonuclandir(
  db: Db, kullanici: Kullanici, emir: { id: number; no: string }, d: Degisen, kollar: readonly KatilacakKol[], g: Girdi, sonuc: ToplamSonucu,
  adiyla: <T>(adim: Adim, is: () => Promise<T>) => Promise<T>,
): Promise<void> {
  const { opNo, id } = d.adim;
  const { durum, giren, islenen, disarida } = await yazilanDurumu(db, emir.id, d);
  const tam = durum === 'calisiyor' && giren > 0 && islenen === giren && disarida === 0;
  if (tam && hataliKolVar(kollar)) {
    sonuc.bekleyen.push({ isEmriId: id, opNo, adet: kollar.reduce((n, k) => n + k.adet, 0), metin: katilacakBilgisi(kollar, emir.no), bitirilebilir: beklemedenBiter(kollar) });
  }
  if (d.bitir !== true) {
    if (tam || (durum === 'calisiyor' && d.yolu === 'yeniden-ac')) sonuc.uyarilar.push(acikKalacak(opNo, kollar.length === 0 ? TOPLAM_ACIK_BIRAKILDI : katilacakBilgisi(kollar, emir.no)));
    return;
  }
  await adiyla(d.adim, async () => {
    if (!islemVarMi(kullanici, d.fason !== null ? 'uretim-emirleri.fason' : 'terminal.uret')) throw yetkiYok(d.fason !== null ? `OP ${String(opNo)}: ${FASON_KAPATMA_YETKISI}` : TOPLAM_BITIR_YETKI);
    if (durum !== 'calisiyor') throw cakisma(TOPLAM_BITIR_ACIK_DEGIL);
    if (!tam) throw cakisma(disarida > 0 ? bitirFirmada(disarida) : bitirEksik(giren, islenen));
    // Bitirme açık çalışmayı da kapatır; tezgâhtaki kişinin işi masadan kapatılmaz.
    if (d.fason === null && await s.adimdaAcikCalismaVarMi(db, id)) throw cakisma(TOPLAM_BITIR_ACIK_CALISMA);
    const an = await bitisAni(db, emir.id, g.tarih);
    const r = await kayitNoktasi(db, async () => {
      if (d.fason === null) return (await servis.kayitAniyla(db, an, () => servis.emirBitir(db, kullanici.id, emir.id, undefined, null, undefined, id))).uyari;
      await fasonTamamla(db, kullanici, emir.id, id);
      return null;
    });
    if (r.tamam) {
      if (r.deger !== null) sonuc.uyarilar.push(`OP ${String(opNo)}: ${r.deger}`);
      sonuc.bitirilen.push(id);
    } else if (r.hata.message === BIRLESME_GELMEDI && degisenHucreler(d) > 0) {
      // Birleşme ileri kayamıyor (son operasyon): yazılan adet kalır, operasyon parçayı bekler.
      sonuc.uyarilar.push(acikKalacak(opNo, beklenenle(BIRLESME_GELMEDI, kollar)));
    } else throw r.hata;
  });
}
async function yazilanDurumu(db: Db, emirId: number, d: Degisen): Promise<{ durum: Adim['durum']; giren: number; islenen: number; disarida: number }> {
  if (d.fason !== null) {
    const { durum: f, isEmri } = await fasonBaglami(db, emirId, d.adim.id);
    return { durum: isEmri.durum, giren: f.gonderilebilir, islenen: f.gonderilen, disarida: Math.max(0, fasonAcigi(f)) };
  }
  const { giren, islenen, durum } = await gelenDurumu(db, emirId, d.adim.id);
  return { durum, giren, islenen, disarida: 0 };
}
// Geçmiş güne yazılan adedin operasyonu o gün biter; emrin sonraki kaydından önceye düşmez. Gün verilmemişse kayıt anı.
async function bitisAni(db: Db, emirId: number, tarih: string | null): Promise<string | undefined> {
  if (tarih === null) return undefined;
  const z = elleZamanlari(Date.parse(await s.anAl(db)), null, tarih);
  if ('ileti' in z) throw dogrulama(z.ileti, 'tarih');
  const son = await s.emrinSonAni(db, emirId);
  return new Date(Math.max(z.sayim, son === null ? 0 : Date.parse(son))).toISOString();
}

// Elle girişin ve bitiş geri almanın ret iletileri tek operasyon içindir; burada birkaç operasyon birden yazılır, ileti hangisi olduğunu söyler.
// Gelen aşıldıysa çare önceki operasyonun toplamıdır; o da tablodan yazılabiliyorsa ikisi aynı kayıtta yazılır.
async function operasyonAdiyla<T>(db: Db, emirId: number, adim: Adim, kilitler: Kilitler, is: () => Promise<T>): Promise<T> {
  try { return await is(); } catch (hata) {
    if (!(hata instanceof UygulamaHatasi) || (hata.kod !== 'CAKISMA' && hata.kod !== 'DOGRULAMA')) throw hata;
    const onceki = (hata.ayrinti as { artmasiGerekenOp?: number } | undefined)?.artmasiGerekenOp;
    const kollar = (await katilacakKollar(db, [emirId])).get(emirId)?.get(adim.opNo) ?? [];
    const ek = onceki === undefined ? '' : ` ${await asimCaresi(db, emirId, adim, onceki, kilitler, kollar)}`;
    // Parçanın döneceği yer kendiliğinden bulunamadı: pencere yeri sorar.
    // Farkın SmartES'e girilip girilmeyeceği seçilmemiş: pencere sorar.
    const ayrinti = hata.alan === 'telafi' ? { secim: { tur: 'telafi', isEmriId: adim.id } satisfies UretimGirisiSecimi } : hata.alan === 'hedefKonumId' ? { secim: { tur: 'yer', isEmriId: adim.id } satisfies UretimGirisiSecimi } : hata.ayrinti;
    throw new UygulamaHatasi(hata.kod, `OP ${String(adim.opNo)}: ${beklenenle(hata.message, kollar)}${ek}`, { ...(hata.alan === undefined ? {} : { alan: hata.alan === 'bitis' ? 'tarih' : hata.alan }), ayrinti, neden: hata });
  }
}
// Katılacak parça varsa bu adet onunla artar. Bitmiş önceki operasyonun toplamı o zaman çare değildir.
async function asimCaresi(db: Db, emirId: number, adim: Adim, onceki: number, kilitler: Kilitler, kollar: readonly KatilacakKol[]): Promise<string> {
  const oncekiBitti = (await s.isEmirleriGetir(db, [emirId])).find((a) => a.opNo === onceki)?.durum === 'tamam';
  const oncekinden = kollar.length > 0 && oncekiBitti ? null : await fasonArdi(db, emirId, adim, onceki) ?? oncekiArtmali(onceki, kilitler.get(onceki) ?? null);
  return [kollar.length === 0 ? null : katilincaArtar(kollar), oncekinden].filter((x) => x !== null).join(' ');
}
// Önceki operasyon kapanmamış fasonsa eksik olan onun toplamı değil, kapanışı ya da kalite kararıdır.
async function fasonArdi(db: Db, emirId: number, adim: Adim, oncekiOp: number): Promise<string | null> {
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const f = hepsi.find((a) => a.opNo === oncekiOp);
  if (f === undefined || !fasonMu(f) || f.durum === 'tamam' || fasonMu(adim)) return null;
  const hareketler = await s.fasonHareketleriGetir(db, [f.id]);
  const model = await s.kontrolModeliGetir(db, emirId);
  if (!karantinaGkkFasonu(model, hepsi, f)) {
    return kolBekleyenFason(hepsi, f, await s.ayrilanHataliKollar(db, [emirId])) ? fasondanDonen(f.opNo, acikFasonSaglami(model, hepsi, f, hareketler)) : fasonArdiKapali(f.opNo, false);
  }
  return fasonOzeti(hareketler).donenSaglam > (f.gkkKabulAdet ?? 0) ? fasonArdiKapali(f.opNo, true) : null;
}

async function azalt(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, tur: ToplamTuru, neden: string, kayitAdi: KayitAdi): Promise<DusulenKayit[]> {
  const sayimlar = await adiminAsilSayimlari(db, d.adim.id, tur);
  const { yazilacak, eksik, engel } = azalisiDagit(
    sayimlar.map((x) => ({ sayimId: x.sayimId, etkin: x.etkin, engel: elleDuzeltmeIhlali(x, { durum: 'basladi', arsiv: false }, d.telafi !== null) })), -d.fark[tur]);
  if (eksik > 0) throw cakisma(enAzToplam(d.adim.opNo, tur, d.simdi[tur] + d.fark[tur] + eksik, engel));
  const sonuc: DusulenKayit[] = [];
  for (const y of yazilacak) {
    const x = sayimlar.find((k) => k.sayimId === y.sayimId)!;
    const kayit: DusulenKayit = { isEmriId: d.adim.id, tur, kisiId: x.kisiId, zaman: x.zaman, refakatPartisiId: x.refakatPartisiId, eski: y.eski, yeni: y.yeni };
    const b = await duzeltmeHazirla(db, kullanici, emirId, y.sayimId, d.telafi !== null);
    try {
      await telafiKapsami(db, d, () => duzeltmeUygula(db, kullanici, emirId, b, { adet: y.yeni, hurdaNedeniId: null, neden }, { yalnizKendiLotu: true, telafi: d.telafi !== null }));
    } catch (hata) {
      // Stok bu kaydın parçasını geri vermiyorsa (sevk edilmiş, tüketilmiş) başka kayda geçilmez: hangi lotun azalacağını kişi görür.
      if (hata instanceof UygulamaHatasi && (hata.kod === 'CAKISMA' || hata.kod === 'DOGRULAMA')) throw cakisma(`OP ${String(d.adim.opNo)}: ${await kayitAdi(kayit)} azaltılamadı. ${hata.message}`);
      throw hata;
    }
    sonuc.push(kayit);
  }
  return sonuc;
}

// SmartES emrinin kapısı yalnız telafi yazılırken ve yalnız telafinin yazdığı tablolarda açılır.
const telafiKapsami = <T>(db: Db, d: Degisen, is: () => Promise<T>): Promise<T> => (d.telafi === null ? is() : smartesYazariyla(db, is, 'telafi'));

// Operasyonu SmartES yürütür: telafi onu başlatmaz, bitirmez; bitmişse kapanış adedi sağlamla yürür. Lotu terminal sayımındaki kural seçer.
async function telafiEkle(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, artan: Record<ToplamTuru, number>, g: Girdi, sonuc: ToplamSonucu): Promise<void> {
  const asim = await gelenAsimi(db, emirId, d.adim.id, artan.saglam + artan.hurda);
  if (asim !== null) throw cakisma(asim.ileti, asim.oncekiOp === null ? undefined : { artmasiGerekenOp: asim.oncekiOp });
  for (const tur of TOPLAM_TURLERI) {
    if (artan[tur] <= 0) continue;
    const lot = await servis.sayiminLotu(db, emirId, d.adim.istasyonId!, g.operatorId!, null, d.adim.id);
    const { paylar, uyari } = await servis.lotPaylari(db, { uretimEmriId: emirId, isEmriId: d.adim.id, tur, fark: artan[tur] }, lot);
    for (const u of [lot.uyari, uyari]) if (u !== null) sonuc.uyarilar.push(`OP ${String(d.adim.opNo)}: ${u}`);
    await tasi(db, kullanici, emirId, d, tur, paylar, g, sonuc);
  }
}
// Eklenecek adet operasyonun gelenini aşıyorsa elle girişin iletisi.
async function gelenAsimi(db: Db, emirId: number, isEmriId: number, eklenen: number): Promise<{ ileti: string; oncekiOp: number | null } | null> {
  const { giren, islenen, oncekiOp } = await gelenDurumu(db, emirId, isEmriId);
  return islenen + eklenen > giren ? { ileti: elleAsimIletisi(giren, islenen, oncekiOp), oncekiOp } : null;
}
async function gelenDurumu(db: Db, emirId: number, isEmriId: number): Promise<{ giren: number; islenen: number; oncekiOp: number | null; durum: Adim['durum'] }> {
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((a) => a.id === isEmriId)!;
  const e = (await s.ustEmirBul(db, emirId))!;
  return {
    giren: (await adimaGiren(db, emirId, hepsi, adim)) ?? await emirdenGiren(db, e, hepsi, adim),
    islenen: adimTuketimi((await s.adimSayaclariGetir(db, [isEmriId]))[0]), oncekiOp: oncekiAdim(hepsi, adim)?.opNo ?? null, durum: adim.durum,
  };
}
// SmartES'in yeni sayımı operasyonun gelenini ne kadar aşar (aşmıyorsa 0). Yetki denetlemez.
export async function adimGelenAsimi(db: Db, emirId: number, isEmriId: number, eklenen: number): Promise<number> {
  const { giren, islenen } = await gelenDurumu(db, emirId, isEmriId);
  return Math.max(0, islenen + eklenen - giren);
}

async function yenidenAc(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, sonuc: ToplamSonucu): Promise<void> {
  // Bitişi geri alan ucun yetkisi: servis kapsamı denetler, işlemi denetlemez.
  if (!islemVarMi(kullanici, 'terminal.uret')) throw yetkiYok(TERMINAL_URETIM_YOK);
  if (d.kapanisFarkli) throw cakisma(TOPLAM_KAPANIS_FARKLI);
  const { uyari } = await servis.bitisiGeriAl(db, kullanici.id, emirId, d.adim.id);
  if (uyari !== null) sonuc.uyarilar.push(uyari);
  sonuc.yenidenAcilan.push(d.adim.id);
}

async function ekle(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, artan: Record<ToplamTuru, number>, g: Girdi, sonuc: ToplamSonucu, bitis: Bitis): Promise<void> {
  const r = await elleHareketYaz(db, kullanici, emirId, {
    isEmriId: d.adim.id, baslangic: null, bitis: g.tarih, saglam: artan.saglam, hurda: artan.hurda, hurdaNedeniId: artan.hurda > 0 ? g.hurdaNedeniId : null,
    operatorId: g.operatorId!, makineId: null, not: g.neden, engelOnayi: true,
  }, !bitis.kendiliginden ? { bitir: false } : d.yolu === 'yeniden-ac' ? { bitir: true } : {});
  sonuc.engeller.push(...r.engeller.map((e) => ({ isEmriId: d.adim.id, metin: `OP ${String(d.adim.opNo)}: ${e.metin}` })));
  if (d.yolu === 'yeniden-ac' && r.acikKaldi !== null) sonuc.engeller.push({ isEmriId: d.adim.id, metin: acikKalacak(d.adim.opNo, beklenenle(r.acikKaldi, bitis.kollar)) });
  else if (r.uyari !== null) sonuc.uyarilar.push(`OP ${String(d.adim.opNo)}: ${r.uyari}${r.acikKaldi === BIRLESME_GELMEDI && bitis.kollar.length > 0 ? ` ${beklenenKollar(bitis.kollar)}` : ''}`);
}

// Operasyonun toplamı artmadan yer değiştiren adet (sağlamdan hurdaya ya da tersi) düzeltme gibi yazılır: bitmiş operasyonda bitiş durur,
// kapanış adedi sağlamla yürür. Lotu düşen kayıtlardan gelir; üreteni ve günü kişi seçer, elle girişin denetiminden geçer.
async function tasi(
  db: Db, kullanici: Kullanici, emirId: number, d: Degisen, tur: ToplamTuru, paylar: readonly { refakatPartisiId: number | null; adet: number }[], g: Girdi, sonuc: ToplamSonucu,
): Promise<void> {
  const istasyonId = d.adim.istasyonId!;
  const adet = paylar.reduce((n, p) => n + p.adet, 0);
  const hurdaNedeniId = tur === 'hurda' ? g.hurdaNedeniId : null;
  const giris = { saglam: tur === 'saglam' ? adet : 0, hurda: tur === 'hurda' ? adet : 0, hurdaNedeniId, operatorId: g.operatorId!, baslangic: null, bitis: g.tarih };
  await servis.kapsaminda(db, kullanici.id, istasyonId);
  if (adet > 0) await kararBeklerkenDenetle(db, emirId, d.adim.id, 'say', adet);
  const { zaman, ureten } = await elleGirdiDenetle(db, giris);
  const an = new Date(zaman.sayim).toISOString();
  const kararBekliyor = tur === 'saglam' && await ilkParcaBekliyor(db, emirId, d.adim);
  if (kararBekliyor && d.yolu === 'duzeltme') throw cakisma(d.telafi !== null ? TOPLAM_TELAFI_ILK_PARCA : TOPLAM_ILK_PARCA);
  // SmartES'in saydığı operasyonun başlangıcı SmartES'ten gelir.
  const oneCekilen = d.telafi !== null ? null : await s.baslamayiOneCek(db, emirId, d.adim.id, an);
  // SmartES telafisi seçilen günde değil, SmartES'in saydığı işte durur: hammadde sorusu yoktur.
  const urunId = d.telafi === null ? (await s.ustEmirBul(db, emirId))!.malzemeNo : null;
  const hammaddeyiSor = urunId === null ? null : await hammaddeOnceSorusu(db, { id: emirId, urunId }, giris);
  for (const p of paylar) {
    const satir = { emirId, isEmriId: d.adim.id, istasyonId, kisiId: giris.operatorId, makineId: d.adim.makineId, refakatPartisiId: p.refakatPartisiId };
    const uyari = await telafiKapsami(db, d, () => duzeltmeYaz(db, satir, tur, p.adet, hurdaNedeniId, an, { kararBekliyor, telafi: d.telafi !== null }));
    if (uyari !== null) sonuc.uyarilar.push(uyari);
  }
  await telafiKapsami(db, d, () => hareketEkle(db, {
    uretimEmriId: emirId, isEmriId: d.adim.id, tur: 'uretim', baslangic: null, bitis: null, saglamAdet: giris.saglam, hurdaAdet: giris.hurda, hurdaNedeniId,
    operatorId: giris.operatorId, makineId: d.adim.makineId, neden: g.neden, duzeltilenId: null, girenId: kullanici.id, bitisGun: g.tarih, kayitAni: an, oneCekilen,
  }));
  if (hammaddeyiSor === null) return;
  // Bağlam yalnız soruyu sarar: düzeltmenin yazması elle girişin öteki geçişlerini almaz.
  const { engeller } = await elleEngelleriyle(db, hammaddeyiSor);
  await elleEngelIzleri(db, engeller, { uretimEmriId: emirId, isEmriId: d.adim.id, girenId: kullanici.id, ureten: ureten.ad });
  sonuc.engeller.push(...engeller.map((e) => ({ isEmriId: d.adim.id, metin: `OP ${String(d.adim.opNo)}: ${e.metin}` })));
}
