import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { TOPLAM_TURLERI, type ToplamTuru } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import type { UretimGirisiKontrolGirdisi } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { ELLE_HURDA_NEDENI, elleDuzeltmeIhlali } from './elle-hareket-kurallar.ts';
import { duzeltmeHazirla, duzeltmeUygula, duzeltmeYaz, elleGirdiDenetle, elleHareketYaz, girenAsimlari, ilkParcaBekliyor, netDenetle } from './elle-hareket.ts';
import { dogrudanAltPartiler, fasonaGidenleKoru } from './is-emri-servis.ts';
import { fasonMu, IS_EMRI_YOK, KAPANIS_KILITLI, kontrolAdimiMi, UST_KAYIT_ISLEM } from './kurallar.ts';
import * as servis from './servis.ts';
import * as s from './sorgular.ts';
import { hareketEkle } from './sorgular/elle-hareket/sorgular.ts';
import { adiminAsilSayimlari, adimlarinEmirleri, emirleriSiraylaKilitle, smartesBagliAdimIdleri } from './sorgular/uretim-girisi/sorgular.ts';
import {
  acikKalacak, adimYolu, azalisiDagit, enAzToplam, ilkParcaBekleyecek, oncekiArtmali, tasinanPaylar, TOPLAM_DEGISIKLIK_YOK, TOPLAM_DEGISTI, TOPLAM_ILK_PARCA, TOPLAM_KAPANIS_FARKLI, TOPLAM_NEDEN, TOPLAM_URETEN, toplamKilidi, type AdimYolu, type ToplamEngeli,
} from './toplam-kurallar.ts';
import { adimBagi } from './uretim-girisi-okumasi.ts';

// 4770 D2: tablonun hücresinde yazılan doğru toplam. Fark, artışta elle girişin, azalışta düzeltmenin yolundan yazılır; bütün emirler tek
// işlemdedir. Emir içinde önce azalışlar sondan başa, sonra artışlar rota sırasıyla yazılır: sonraki operasyon yerini önce bırakır, önceki
// parçasını önce verir. Sonraki operasyon ve fason denetimi emir başına bir kez, bütün yazmaların net sonucuyla koşar.
export const TERMINAL_URETIM_YOK = 'Bitmiş operasyonu yeniden açmak için terminalde üretim yetkisi gerekir.';

type Girdi = Omit<UretimGirisiKontrolGirdisi, 'operasyonlar'>;
type Adim = Awaited<ReturnType<typeof s.isEmirleriGetir>>[number];
// Operasyon no'suna göre hücrenin kilit nedeni; yazılabilende null.
type Kilitler = ReadonlyMap<number, string | null>;
interface Degisen { adim: Adim; fark: Record<ToplamTuru, number>; simdi: Record<ToplamTuru, number>; yolu: AdimYolu; kapanisFarkli: boolean }
export interface DusulenKayit { isEmriId: number; tur: ToplamTuru; kisiId: number; zaman: string; refakatPartisiId: number | null; eski: number; yeni: number }
export interface ToplamSonucu { emirIdleri: number[]; engeller: ToplamEngeli[]; uyarilar: string[]; dusulen: DusulenKayit[]; yenidenAcilan: number[]; yazilan: number }
// Azaltılamayan kaydın iletide okunan adı (kişi, zaman, lot).
export type KayitAdi = (k: DusulenKayit) => Promise<string>;

// Önce bütün üst emirler, sonra emirler, kimlik sırasıyla: adımı bitiren ve açan komutlar da üstü önce kilitler.
export async function toplamEmirleriniKilitle(db: Db, isEmriIdleri: readonly number[]): Promise<{ yerler: Awaited<ReturnType<typeof adimlarinEmirleri>>; emirIdleri: number[] }> {
  const yerler = await adimlarinEmirleri(db, isEmriIdleri);
  if (yerler.length !== isEmriIdleri.length) throw bulunamadi(IS_EMRI_YOK);
  const emirIdleri = [...new Set(yerler.map((y) => y.emirId))].sort((a, b) => a - b);
  await emirleriSiraylaKilitle(db, yerler.flatMap((y) => (y.ustEmirId === null ? [] : [y.ustEmirId])));
  await emirleriSiraylaKilitle(db, emirIdleri);
  return { yerler, emirIdleri };
}

export async function toplamlariYaz(db: Db, kullanici: Kullanici, g: UretimGirisiKontrolGirdisi, kayitAdi: KayitAdi): Promise<ToplamSonucu> {
  const { yerler, emirIdleri } = await toplamEmirleriniKilitle(db, g.operasyonlar.map((o) => o.isEmriId));
  const sonuc: ToplamSonucu = { emirIdleri, engeller: [], uyarilar: [], dusulen: [], yenidenAcilan: [], yazilan: 0 };
  for (const emirId of emirIdleri) {
    const istenen = g.operasyonlar.filter((o) => yerler.some((y) => y.isEmriId === o.isEmriId && y.emirId === emirId));
    const { degisen, kilitler } = await degisenler(db, kullanici, emirId, istenen);
    await emriYaz(db, kullanici, emirId, degisen, kilitler, g, kayitAdi, sonuc);
  }
  if (sonuc.yazilan === 0) throw dogrulama(TOPLAM_DEGISIKLIK_YOK, 'operasyonlar');
  return sonuc;
}

async function degisenler(db: Db, kullanici: Kullanici, emirId: number, istenen: UretimGirisiKontrolGirdisi['operasyonlar']): Promise<{ degisen: Degisen[]; kilitler: Kilitler }> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null || e.malzemeNo === null || e.arsiv || !['planli', 'basladi', 'bitti'].includes(e.durum)) throw cakisma('Kapalı emrin toplamı değiştirilmez.');
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  if ((await s.kapanisBul(db, emirId))?.durum === 'tamam') throw cakisma(KAPANIS_KILITLI);
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const smartesli = await smartesBagliAdimIdleri(db, [emirId]);
  const birlesen = new Set(dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId).map((p) => p.birlesmeOpNo));
  const kilitli = (a: Adim): string | null => toplamKilidi({
    fason: fasonMu(a), smartes: smartesli.has(a.id), kontrol: kontrolAdimiMi(a), istasyonId: a.istasyonId, bag: adimBagi(hepsi, a), kol: e.birlesmeOpNo !== null, birlesme: birlesen.has(a.opNo),
  });
  const kilitler: Kilitler = new Map(hepsi.map((a) => [a.opNo, kilitli(a) ?? (a.durum === 'tamam' && !islemVarMi(kullanici, 'terminal.uret') ? TERMINAL_URETIM_YOK : null)]));
  const sayac = new Map((await s.adimSayaclariGetir(db, istenen.map((o) => o.isEmriId))).map((x) => [x.isEmriId, x]));
  const degisen = istenen.map((o): Degisen => {
    const adim = hepsi.find((a) => a.id === o.isEmriId)!;
    if (adim.durum === 'iptal') throw cakisma('İptal edilmiş operasyonun toplamı değiştirilmez.');
    const kilit = kilitli(adim);
    if (kilit !== null) throw cakisma(`OP ${String(adim.opNo)}: ${kilit}`);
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
    return { adim, fark, simdi, yolu: adimYolu(bitmis, fark), kapanisFarkli: bitmis && (x?.saglam ?? 0) !== (adim.saglamAdet ?? 0) };
  }).filter((d) => d.fark.saglam !== 0 || d.fark.hurda !== 0).sort((a, b) => a.adim.sira - b.adim.sira);
  return { degisen, kilitler };
}

async function emriYaz(db: Db, kullanici: Kullanici, emirId: number, degisen: readonly Degisen[], kilitler: Kilitler, g: Girdi, kayitAdi: KayitAdi, sonuc: ToplamSonucu): Promise<void> {
  if (degisen.length === 0) return;
  const farklar = degisen.flatMap((d) => TOPLAM_TURLERI.map((t) => d.fark[t]));
  if (farklar.some((f) => f < 0) && (g.neden === null || g.neden === '')) throw dogrulama(TOPLAM_NEDEN, 'neden');
  if (farklar.some((f) => f > 0) && g.operatorId === null) throw dogrulama(TOPLAM_URETEN, 'operatorId');
  if (degisen.some((d) => d.fark.hurda > 0) && g.hurdaNedeniId === null) throw dogrulama(ELLE_HURDA_NEDENI, 'hurdaNedeniId');
  const once = await girenAsimlari(db, emirId, await s.isEmirleriGetir(db, [emirId]));
  await fasonaGidenleKoru(db, emirId, async () => {
    const dusen: DusulenKayit[] = [];
    for (const d of [...degisen].reverse()) {
      for (const tur of TOPLAM_TURLERI) {
        if (d.fark[tur] < 0) for (const k of await azalt(db, kullanici, emirId, d, tur, g.neden!, kayitAdi)) dusen.push(k);
      }
    }
    sonuc.dusulen.push(...dusen);
    // Bitmiş operasyonların hepsi yazmadan önce açılır: emir, son yazılan operasyonla bir kez biter.
    for (const d of degisen) if (d.yolu === 'yeniden-ac') await operasyonAdiyla(d.adim.opNo, kilitler, () => yenidenAc(db, kullanici, emirId, d, sonuc));
    for (const d of degisen) {
      const artan = { saglam: Math.max(0, d.fark.saglam), hurda: Math.max(0, d.fark.hurda) };
      if (artan.saglam > 0 && await ilkParcaBekliyor(db, emirId, d.adim)) sonuc.uyarilar.push(ilkParcaBekleyecek(d.adim.opNo, artan.saglam));
      const bundanDusen = dusen.filter((k) => k.isEmriId === d.adim.id).map((k) => ({ refakatPartisiId: k.refakatPartisiId, adet: k.eski - k.yeni }));
      for (const tur of TOPLAM_TURLERI) {
        const { paylar, kalan } = tasinanPaylar(bundanDusen, artan[tur]);
        if (paylar.length > 0) await operasyonAdiyla(d.adim.opNo, kilitler, () => tasi(db, kullanici, emirId, d, tur, paylar, g, sonuc));
        artan[tur] = kalan;
      }
      if (artan.saglam + artan.hurda > 0) await operasyonAdiyla(d.adim.opNo, kilitler, () => ekle(db, kullanici, emirId, d, artan, g, sonuc));
    }
  });
  await netDenetle(db, emirId, degisen.map((d) => d.adim.id), once);
  sonuc.yazilan += farklar.filter((f) => f !== 0).length;
}

// Elle girişin ve bitiş geri almanın ret iletileri tek operasyon içindir; burada birkaç operasyon birden yazılır, ileti hangisi olduğunu söyler.
// Gelen aşıldıysa çare önceki operasyonun toplamıdır; o da tablodan yazılabiliyorsa ikisi aynı kayıtta yazılır.
async function operasyonAdiyla<T>(opNo: number, kilitler: Kilitler, is: () => Promise<T>): Promise<T> {
  try { return await is(); } catch (hata) {
    if (!(hata instanceof UygulamaHatasi) || (hata.kod !== 'CAKISMA' && hata.kod !== 'DOGRULAMA')) throw hata;
    const onceki = (hata.ayrinti as { artmasiGerekenOp?: number } | undefined)?.artmasiGerekenOp;
    const ileti = `OP ${String(opNo)}: ${hata.message}${onceki === undefined ? '' : ` ${oncekiArtmali(onceki, kilitler.get(onceki) ?? null)}`}`;
    throw new UygulamaHatasi(hata.kod, ileti, { ...(hata.alan === undefined ? {} : { alan: hata.alan === 'bitis' ? 'tarih' : hata.alan }), ayrinti: hata.ayrinti, neden: hata });
  }
}

async function azalt(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, tur: ToplamTuru, neden: string, kayitAdi: KayitAdi): Promise<DusulenKayit[]> {
  const sayimlar = await adiminAsilSayimlari(db, d.adim.id, tur);
  const { yazilacak, eksik, engel } = azalisiDagit(
    sayimlar.map((x) => ({ sayimId: x.sayimId, etkin: x.etkin, engel: elleDuzeltmeIhlali(x, { durum: 'basladi', arsiv: false }) })), -d.fark[tur]);
  if (eksik > 0) throw cakisma(enAzToplam(d.adim.opNo, tur, d.simdi[tur] + d.fark[tur] + eksik, engel));
  const sonuc: DusulenKayit[] = [];
  for (const y of yazilacak) {
    const x = sayimlar.find((k) => k.sayimId === y.sayimId)!;
    const kayit: DusulenKayit = { isEmriId: d.adim.id, tur, kisiId: x.kisiId, zaman: x.zaman, refakatPartisiId: x.refakatPartisiId, eski: y.eski, yeni: y.yeni };
    const b = await duzeltmeHazirla(db, kullanici, emirId, y.sayimId);
    try {
      await duzeltmeUygula(db, kullanici, emirId, b, { adet: y.yeni, hurdaNedeniId: null, neden }, true);
    } catch (hata) {
      // Stok bu kaydın parçasını geri vermiyorsa (sevk edilmiş, tüketilmiş) başka kayda geçilmez: hangi lotun azalacağını kişi görür.
      if (hata instanceof UygulamaHatasi && (hata.kod === 'CAKISMA' || hata.kod === 'DOGRULAMA')) throw cakisma(`OP ${String(d.adim.opNo)}: ${await kayitAdi(kayit)} azaltılamadı. ${hata.message}`);
      throw hata;
    }
    sonuc.push(kayit);
  }
  return sonuc;
}

async function yenidenAc(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, sonuc: ToplamSonucu): Promise<void> {
  // Bitişi geri alan ucun yetkisi: servis kapsamı denetler, işlemi denetlemez.
  if (!islemVarMi(kullanici, 'terminal.uret')) throw yetkiYok(TERMINAL_URETIM_YOK);
  if (d.kapanisFarkli) throw cakisma(TOPLAM_KAPANIS_FARKLI);
  const { uyari } = await servis.bitisiGeriAl(db, kullanici.id, emirId, d.adim.id);
  if (uyari !== null) sonuc.uyarilar.push(uyari);
  sonuc.yenidenAcilan.push(d.adim.id);
}

async function ekle(db: Db, kullanici: Kullanici, emirId: number, d: Degisen, artan: Record<ToplamTuru, number>, g: Girdi, sonuc: ToplamSonucu): Promise<void> {
  const r = await elleHareketYaz(db, kullanici, emirId, {
    isEmriId: d.adim.id, baslangic: null, bitis: g.tarih, saglam: artan.saglam, hurda: artan.hurda, hurdaNedeniId: artan.hurda > 0 ? g.hurdaNedeniId : null,
    operatorId: g.operatorId!, makineId: null, not: g.neden, engelOnayi: true,
  }, { bitir: d.yolu === 'yeniden-ac' });
  sonuc.engeller.push(...r.engeller.map((e) => ({ isEmriId: d.adim.id, metin: `OP ${String(d.adim.opNo)}: ${e.metin}` })));
  if (d.yolu === 'yeniden-ac' && r.acikKaldi !== null) sonuc.engeller.push({ isEmriId: d.adim.id, metin: acikKalacak(d.adim.opNo, r.acikKaldi) });
  else if (r.uyari !== null) sonuc.uyarilar.push(`OP ${String(d.adim.opNo)}: ${r.uyari}`);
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
  const { zaman } = await elleGirdiDenetle(db, giris);
  const an = new Date(zaman.sayim).toISOString();
  const kararBekliyor = tur === 'saglam' && await ilkParcaBekliyor(db, emirId, d.adim);
  if (kararBekliyor && d.yolu === 'duzeltme') throw cakisma(TOPLAM_ILK_PARCA);
  const oneCekilen = await s.baslamayiOneCek(db, emirId, d.adim.id, an);
  for (const p of paylar) {
    const satir = { emirId, isEmriId: d.adim.id, istasyonId, kisiId: giris.operatorId, makineId: d.adim.makineId, refakatPartisiId: p.refakatPartisiId };
    const uyari = await duzeltmeYaz(db, satir, tur, p.adet, hurdaNedeniId, an, { kararBekliyor });
    if (uyari !== null) sonuc.uyarilar.push(uyari);
  }
  await hareketEkle(db, {
    uretimEmriId: emirId, isEmriId: d.adim.id, tur: 'uretim', baslangic: null, bitis: null, saglamAdet: giris.saglam, hurdaAdet: giris.hurda, hurdaNedeniId,
    operatorId: giris.operatorId, makineId: d.adim.makineId, neden: g.neden, duzeltilenId: null, girenId: kullanici.id, bitisGun: g.tarih, kayitAni: an, oneCekilen,
  });
}
