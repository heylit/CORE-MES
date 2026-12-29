import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { haberTarihi, MUAYENE_BELGE_ADLARI, muayeneTanimiTam, type TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import type {
  EmrinMuayeneleriCevabi, MuayeneAyrintisi, MuayeneKarari, MuayeneKararBelgesiGovdesi, MuayeneKarariCevabi, MuayeneRandevusu, MuayeneSatiri, MuayeneYapilanSatiri,
} from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimSatiri } from '../../dosya/disari.ts';
import { hurdaNedenleriniListele, SABIT_HURDA_KODLARI } from '../../durus-nedenleri/disari.ts';
import { isMerkeziIzinliMi, istasyonlar, kisininIzinliIsMerkezleri } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { hazirlikTamamlandiBildir, isEmirleriDegistiBildir } from '../emir-olaylari.ts';
import { hataliKaydet, hataliKaydiIptal } from '../hatali-parca.ts';
import { adimHedefleri, BELGE_SINIRI, belgeTutamagi, muayeneBekleyeniOku } from '../is-emri-servis.ts';
import { muayeneGoreviniAc } from '../is-olayi-bildirimi.ts';
import { muayeneninFasonu } from '../kontrol-adimi.ts';
import { acikEmirIhlali, adetOnculleri, BASLAMAMIS_EMIR, EMIR_YOK, IS_EMRI_YOK, ISTASYONSUZ_ADIM, UST_KAYIT_ISLEM, uyarilariBirlestir } from '../kurallar.ts';
import { muayeneKarariyla } from '../muayene-kapsami.ts';
import { bitisiGeriAl, emirSayim, kapsaminda, kararliMuayeneleriBitir, kayitAniyla, planBaslangiclari, sayimKanaliyla, smartesDenetimsiz } from '../servis.ts';
import * as s from '../sorgular.ts';
import type { IsEmriSatiri, UstEmirSatiri } from '../sorgular.ts';
import { firmadaGeriAl, firmadakiFason, firmadaKarariIsle, firmadaRetYaz } from './firmada.ts';
import { firmaMuayeneHesabi, firmaMuayeneHesaplari } from './hesap.ts';
import {
  BELGE_KARARI_YOK, BELGE_KARARLI, GERI_EMIR_BITTI, geriSonrakiBasladi, KARAR_GERI_ALINMIS, KARAR_YERI_YOK, KARAR_YOK, kararIhlali, MUAYENE_ADIMI_DEGIL,
  RANDEVU_DEGISTI, RANDEVU_GECMISTE, RANDEVU_YOK,
} from './kurallar.ts';
import { firmadaRetIsle } from './ret-cozucusu.ts';
import * as q from './sorgular.ts';

// 5526: kaynağında muayenenin Kalite Merkezi'nden yürüyen işi: liste, randevu, karar, kararın belgeleri ve yanlış kararın geri alınması.
// Kararın yetkisi bugünkü muayene onayınınkidir; kişi yalnız iş merkezine açık istasyonun muayenesini görür ve yazar.
type TanimliAdim = IsEmriSatiri & { muayene: TamMuayeneTanimi };
type Denetim = (satirlar: readonly DenetimSecimi[]) => void;
interface Baglam { emir: UstEmirSatiri; hepsi: IsEmriSatiri[]; adim: TanimliAdim }

const bugun = (): string => tesisGunu(Date.now());
const belgeKaydi = (isEmriId: number, kararNo: number): string => `muayene:${String(isEmriId)}:${String(kararNo)}`;
const yetkiAra = (k: Kullanici): void => { if (!islemVarMi(k, 'kalite-merkezi.onayla')) throw yetkiYok(); };

async function baglamOku(db: Db, kullanici: Kullanici, isEmriId: number, kilitle: boolean): Promise<Baglam> {
  yetkiAra(kullanici);
  const ilk = await s.isEmriBul(db, isEmriId);
  if (ilk === null) throw bulunamadi(IS_EMRI_YOK);
  if (kilitle && ilk.muayene?.yer === 'firmada') await firmadaRetIsle(db, kullanici, { islem: 'kilitle' });
  if (kilitle) await s.emirleriUstleriyleKilitle(db, [ilk.uretimEmriId]);
  const emir = await s.ustEmirBul(db, ilk.uretimEmriId, kilitle);
  if (emir === null) throw bulunamadi(EMIR_YOK);
  const hepsi = await s.isEmirleriGetir(db, [emir.id]);
  const adim = hepsi.find((i) => i.id === isEmriId);
  if (adim === undefined || !muayeneTanimiTam(adim.muayene)) throw cakisma(MUAYENE_ADIMI_DEGIL);
  if (adim.istasyonId !== null) await kapsaminda(db, kullanici.id, adim.istasyonId);
  return { emir, hepsi, adim: { ...adim, muayene: adim.muayene } };
}
async function yazmaBaglami(db: Db, kullanici: Kullanici, isEmriId: number): Promise<Baglam> {
  const b = await baglamOku(db, kullanici, isEmriId, true);
  if (b.emir.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const kapali = acikEmirIhlali(b.emir.durum, b.emir.arsiv);
  if (kapali !== null) throw cakisma(kapali);
  return b;
}

const siradakiKararNo = (kararlar: readonly q.MuayeneKararKaydi[]): number => Math.max(0, ...kararlar.map((k) => k.kararNo)) + 1;
const gecerli = (kararlar: readonly q.MuayeneKararKaydi[]): q.MuayeneKararKaydi[] => kararlar.filter((k) => k.geriNeden === null);
const grupla = <T extends { isEmriId: number }>(satirlar: readonly T[]): Map<number, T[]> => {
  const m = new Map<number, T[]>();
  for (const x of satirlar) m.set(x.isEmriId, [...(m.get(x.isEmriId) ?? []), x]);
  return m;
};

async function satirlariKur(db: Db, adimlar: readonly { emir: UstEmirSatiri; hepsi: readonly IsEmriSatiri[]; adim: TanimliAdim }[]): Promise<MuayeneSatiri[]> {
  if (adimlar.length === 0) return [];
  const idler = adimlar.map((a) => a.adim.id);
  const emirIdleri = [...new Set(adimlar.map((a) => a.emir.id))];
  const yerler = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.ad]));
  const hedefler = await adimHedefleri(db, emirIdleri, (i) => i.muayene !== null);
  const firmadakiler = adimlar.flatMap(({ hepsi, adim }) => {
    const fason = adim.muayene.yer === 'firmada' ? muayeneninFasonu(hepsi, adim) : undefined;
    return fason === undefined ? [] : [{ muayene: adim, fason, fasonId: fason.id }];
  });
  const fasonlar = new Map(firmadakiler.map((f) => [f.muayene.id, f.fason]));
  const hesaplar = await firmaMuayeneHesaplari(db, firmadakiler);
  const firmalar = await firmaAdlari(db, firmadakiler.flatMap((f) => (f.fason.fasonFirmaId === null ? [] : [f.fason.fasonFirmaId])));
  const planlar = await planBaslangiclari(db, idler);
  const kararlar = grupla(gecerli(await q.kararlar(db, idler)));
  const randevular = grupla(await q.randevular(db, idler));
  const bekletilen = new Set((await s.aktifBekletmeler(db, emirIdleri)).map((b) => b.uretimEmriId));
  const yazanlar = await kisiAdlari(db, [...randevular.values()].flatMap((r) => r.map((x) => x.kisiId)));
  const sonuc: MuayeneSatiri[] = [];
  for (const { emir, hepsi, adim } of adimlar) {
    const k = kararlar.get(adim.id) ?? [];
    const son = randevular.get(adim.id)?.at(-1);
    const plan = planlar.get(adim.id);
    const planlanan = plan === undefined || adim.durum === 'tamam' ? null : tesisGunu(Date.parse(plan));
    const kabul = k.reduce((t, x) => t + x.saglam, 0), red = k.reduce((t, x) => t + x.red, 0), toplam = hedefler.get(adim.id) ?? emir.adet;
    const fason = fasonlar.get(adim.id);
    const bekleyen = fason !== undefined ? hesaplar.get(adim.id)!.bekleyen : adim.durum === 'tamam' ? 0 : await muayeneBekleyeniOku(db, emir, hepsi, adim);
    // Firmadaki muayene ilk kararla biter; firmaya gidecek parça varken karar beklemeyi sürdürür.
    const bitti = adim.durum === 'tamam' && (fason === undefined || (bekleyen === 0 && (fason.durum === 'tamam' || kabul + red >= toplam)));
    const yer = fason !== undefined ? (fason.fasonFirmaId === null ? null : firmalar.get(fason.fasonFirmaId)) : adim.istasyonId === null ? null : yerler.get(adim.istasyonId);
    sonuc.push({
      isEmriId: adim.id, uretimEmriId: emir.id, emirNo: emir.emirNo, opNo: adim.opNo, parcaNo: emir.parcaNo, parcaAd: emir.parcaAd,
      yer: adim.muayene.yer, yerAdi: yer ?? null, yapan: adim.muayene.yapan, istenen: adim.muayene.belgeler,
      toplam, bekleyen, kabul, red, kararSayisi: k.length,
      bitti, bekletildi: bekletilen.has(emir.id), planlanan, haberTarihi: haberTarihi(planlanan, adim.muayene.haberGun),
      randevu: son?.hal === 'acik' ? randevuCevir(son, yazanlar) : null,
    });
  }
  return sonuc;
}
const randevuCevir = (r: q.RandevuKaydi, yazanlar: ReadonlyMap<number, string>): MuayeneRandevusu => ({
  sira: r.sira, hal: r.hal, cagri: r.cagri, an: r.an, gelecek: r.gelecek, aciklama: r.aciklama, yazan: yazanlar.get(r.kisiId) ?? null, zaman: r.zaman,
});

// Kalite Merkezi'nin giriş kontrolü listesine girer; yetkiyi o uç denetler.
export async function acikMuayeneListesi(db: Db, kisiId: number): Promise<MuayeneSatiri[]> {
  const acik = await q.acikMuayeneler(db);
  return acik.length === 0 ? [] : (await satirlariKur(db, await gorulenAdimlar(db, kisiId, acik))).filter((x) => !x.bitti);
}
async function gorulenAdimlar(db: Db, kisiId: number, kimler: readonly { id: number; uretimEmriId: number }[]): Promise<Baglam[]> {
  const emirIdleri = [...new Set(kimler.map((k) => k.uretimEmriId))];
  const emirler = new Map((await s.ustEmirlerBul(db, emirIdleri)).map((e) => [e.id, e]));
  const butun = await s.isEmirleriGetir(db, emirIdleri);
  const izinli = await kisininIzinliIsMerkezleri(db, kisiId);
  const merkezler = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.isMerkeziId]));
  return kimler.flatMap(({ id, uretimEmriId }): Baglam[] => {
    const emir = emirler.get(uretimEmriId);
    const hepsi = butun.filter((i) => i.uretimEmriId === uretimEmriId);
    const adim = hepsi.find((i) => i.id === id);
    if (emir === undefined || adim === undefined || !muayeneTanimiTam(adim.muayene)) return [];
    const merkez = adim.istasyonId === null ? undefined : merkezler.get(adim.istasyonId);
    return merkez !== undefined && !isMerkeziIzinliMi(izinli, merkez) ? [] : [{ emir, hepsi, adim: { ...adim, muayene: adim.muayene } }];
  });
}

export async function yapilanMuayeneler(db: Db, kullanici: Kullanici, a: { baslangic: string; bitis: string }): Promise<MuayeneYapilanSatiri[]> {
  yetkiAra(kullanici);
  const kararlar = await q.gununKararlari(db, new Date(tesisGunBasi(a.baslangic)).toISOString(), new Date(tesisGunBasi(a.bitis) + 86_400_000).toISOString());
  const adimlar = new Map((await gorulenAdimlar(db, kullanici.id, await q.adimlarinEmirleri(db, [...new Set(kararlar.map((k) => k.isEmriId))]))).map((b) => [b.adim.id, b]));
  const kisiler = await yazanAdlari(db, kararlar);
  return kararlar.flatMap((k) => {
    const b = adimlar.get(k.isEmriId);
    return b === undefined ? [] : [{
      ...kararCevir(k, kisiler), isEmriId: k.isEmriId, uretimEmriId: b.emir.id, emirNo: b.emir.emirNo, opNo: b.adim.opNo, parcaNo: b.emir.parcaNo, parcaAd: b.emir.parcaAd, yer: b.adim.muayene.yer,
    }];
  });
}
const yazanAdlari = (db: Db, kararlar: readonly q.MuayeneKararKaydi[]): Promise<Map<number, string>> =>
  kisiAdlari(db, kararlar.flatMap((k) => (k.geriKisiId === null ? [k.kisiId] : [k.kisiId, k.geriKisiId])));
const kararCevir = (k: q.MuayeneKararKaydi, kisiler: ReadonlyMap<number, string>): Omit<MuayeneAyrintisi['kararlar'][number], 'belgeler'> => ({
  kararNo: k.kararNo, kabul: k.saglam, red: k.red, muayeneEden: k.muayeneEden, kurulus: k.kurulus, muayeneTarihi: k.muayeneTarihi, aciklama: k.aciklama,
  yazan: kisiler.get(k.kisiId) ?? null, zaman: k.zaman,
  geriAlma: k.geriNeden === null || k.geriZaman === null ? null : { neden: k.geriNeden, yazan: k.geriKisiId === null ? null : (kisiler.get(k.geriKisiId) ?? null), zaman: k.geriZaman },
});

const kararSatirlari = async (db: Db, kararlar: readonly q.MuayeneKararKaydi[]): Promise<MuayeneAyrintisi['kararlar']> => {
  const kisiler = await yazanAdlari(db, kararlar);
  const satirlar: MuayeneAyrintisi['kararlar'] = [];
  for (const k of kararlar) satirlar.push({ ...kararCevir(k, kisiler), belgeler: await belgeTutamagi.bagliDosyalar(db, belgeKaydi(k.isEmriId, k.kararNo)) });
  return satirlar;
};
// Emri okuyanın gördüğü kararlar: yetkiyi uç denetler, iş merkezine kapalı istasyonun muayenesi gelmez.
export async function emrinMuayeneleri(db: Db, kullanici: Kullanici, emirId: number): Promise<EmrinMuayeneleriCevabi> {
  const adimlar = (await s.isEmirleriGetir(db, [emirId])).filter((i) => i.durum !== 'iptal' && muayeneTanimiTam(i.muayene));
  if (adimlar.length === 0) return { muayeneler: [] };
  const satirlar = await satirlariKur(db, await gorulenAdimlar(db, kullanici.id, adimlar));
  const kararlar = grupla(await q.kararlar(db, satirlar.map((x) => x.isEmriId)));
  const muayeneler: EmrinMuayeneleriCevabi['muayeneler'] = [];
  for (const satir of satirlar) muayeneler.push({ satir, kararlar: await kararSatirlari(db, kararlar.get(satir.isEmriId) ?? []) });
  return { muayeneler };
}
export async function emrinMuayeneBelgesi(db: Db, kullanici: Kullanici, a: { id: number; isEmriId: number; kararNo: number; ozet: string }) {
  const gorulen = await gorulenAdimlar(db, kullanici.id, [{ id: a.isEmriId, uretimEmriId: a.id }]);
  const yazilmis = gorulen.length > 0 && (await q.kararlar(db, [a.isEmriId])).some((k) => k.kararNo === a.kararNo);
  const akis = yazilmis ? await belgeTutamagi.dosyaAkisi(db, belgeKaydi(a.isEmriId, a.kararNo), a.ozet) : null;
  if (akis === null) throw bulunamadi('Belge bulunamadı.');
  return akis;
}

export async function muayeneAyrintisi(db: Db, kullanici: Kullanici, isEmriId: number): Promise<MuayeneAyrintisi> {
  const b = await baglamOku(db, kullanici, isEmriId, false);
  const [satir] = await satirlariKur(db, [b]);
  if (satir === undefined) throw bulunamadi(IS_EMRI_YOK);
  const kararlar = await q.kararlar(db, [isEmriId]);
  const randevular = await q.randevular(db, [isEmriId]);
  const randevuYazanlari = await kisiAdlari(db, randevular.map((r) => r.kisiId));
  const kararNo = siradakiKararNo(kararlar);
  return {
    satir, kararNo, belgeler: await belgeTutamagi.bagliDosyalar(db, belgeKaydi(isEmriId, kararNo)), kararlar: await kararSatirlari(db, kararlar),
    randevular: randevular.map((r) => randevuCevir(r, randevuYazanlari)),
    nedenler: (await hurdaNedenleriniListele(db, { yalnizAktif: true })).filter((n) => !SABIT_HURDA_KODLARI.includes(n.kod)).map((n) => ({ kod: n.kod, ad: n.ad })),
  };
}

const bekleyeniOku = async (db: Db, { emir, hepsi, adim }: Baglam): Promise<number> => (adim.muayene.yer === 'firmada'
  ? (await firmaMuayeneHesabi(db, adim, firmadakiFason(hepsi, adim).id)).bekleyen : muayeneBekleyeniOku(db, emir, hepsi, adim));
// Bizdeki biten adım yeni karar almaz; firmadaki, parçası bitene kadar alır.
const kararYeriYokMu = async (db: Db, b: Baglam): Promise<boolean> =>
  b.adim.durum === 'iptal' || (b.adim.durum === 'tamam' && (b.adim.muayene.yer === 'bizde' || (await satirlariKur(db, [b]))[0]?.bitti === true));

// Karar tek işlemdir: adım başlar, kabul sağlam sayılır, ret hatalı parça olarak kalite kararına ayrılır, bekleyen kalmadıysa adım biter.
// Stok ya da bitiş kapısı reddederse hiçbiri yazılmaz. Çalışma, katılım ve tezgâh kullanımı yazılmaz: süresi bilinmez, uydurulmaz.
export async function muayeneKarariVer(db: Db, kullanici: Kullanici, isEmriId: number, g: MuayeneKarari): Promise<MuayeneKarariCevabi> {
  const { emir, hepsi, adim } = await yazmaBaglami(db, kullanici, isEmriId);
  if (emir.durum === 'taslak') throw cakisma(BASLAMAMIS_EMIR);
  if (await kararYeriYokMu(db, { emir, hepsi, adim })) throw cakisma(KARAR_YERI_YOK);
  const firmada = adim.muayene.yer === 'firmada';
  if (!firmada && adim.istasyonId === null) throw cakisma(ISTASYONSUZ_ADIM);
  const kararlar = await q.kararlar(db, [isEmriId]);
  const siradaki = siradakiKararNo(kararlar);
  const ihlal = kararIhlali({
    tanim: adim.muayene, bekleyen: await bekleyeniOku(db, { emir, hepsi, adim }), siradaki, bugun: bugun(), g,
    yuklenen: (await belgeTutamagi.bagliDosyalar(db, belgeKaydi(isEmriId, siradaki))).map((d) => d.belgeTuru),
  });
  if (ihlal !== null) throw ihlal.alan === null ? cakisma(ihlal.metin) : dogrulama(ihlal.metin, ihlal.alan);
  const an = await s.anAl(db);
  const kisiId = kullanici.id;
  const uyarilar: (string | null)[] = [];
  if (firmada) await firmadaRetYaz(db, kullanici, hepsi, adim, g);
  const hataliKaydiId = firmada ? null : await muayeneKarariyla(db, isEmriId, () => smartesDenetimsiz(db, () => sayimKanaliyla(db, 'elle', async () => {
    if (adim.durum === 'bekliyor') await muayeneyiBaslat(db, kisiId, emir, hepsi, { id: adim.id, istasyonId: adim.istasyonId! }, an);
    if (g.kabul > 0) {
      uyarilar.push((await kayitAniyla(db, an, () => emirSayim(db, kisiId, emir.id, { tur: 'saglam', adet: g.kabul }, { isEmriId, ilkParca: 'gerekmez' }),
        { adim: isEmriId, kullanimsiz: true, makineId: null })).uyari);
    }
    if (g.red === 0) return null;
    const h = await hataliKaydet(db, kisiId, emir.id, { isEmriId, adet: g.red, hurdaNedeniKodu: g.hurdaNedeniKodu!, aciklama: g.aciklama }, true);
    uyarilar.push(h.uyari);
    return h.kayitId;
  })));
  await q.kararYaz(db, {
    isEmriId, kararNo: siradaki, saglam: g.kabul, red: g.red, muayeneEden: g.muayeneEden, kurulus: g.kurulus, muayeneTarihi: g.muayeneTarihi, aciklama: g.aciklama, hataliKaydiId, kisiId, an,
  });
  if (firmada) await firmadaKarariIsle(db, kisiId, hepsi, adim, g.kabul, an);
  // Muayene randevunun gününde ya da sonrasında yapıldıysa randevu kapanır; erken yapılan kısmi muayene ileriki randevuyu kaldırmaz.
  const son = (await q.randevular(db, [isEmriId])).at(-1);
  if (son?.hal === 'acik' && son.an !== null && tesisGunu(Date.parse(son.an)) <= g.muayeneTarihi) await q.randevuYaz(db, { ...son, sira: son.sira + 1, hal: 'kapandi', aciklama: null, kisiId });
  uyarilar.push((await kararliMuayeneleriBitir(db, kisiId, emir.id))?.uyari ?? null);
  await isEmirleriDegistiBildir(db, { uretimEmriId: emir.id, kisiId });
  return { ayrinti: await muayeneAyrintisi(db, kullanici, isEmriId), uyari: uyarilariBirlestir(...uyarilar) };
}

async function muayeneyiBaslat(db: Db, kisiId: number, emir: UstEmirSatiri, hepsi: readonly IsEmriSatiri[], adim: { id: number; istasyonId: number }, an: string): Promise<void> {
  if (emir.durum === 'planli' && emir.istasyonId !== adim.istasyonId) await s.emirIstasyonunuYaz(db, emir.id, adim.istasyonId);
  await s.isEmriBaslat(db, adim.id, an);
  await s.baslamayiYaz(db, emir.id, an);
  // Başlatma kaydı yazılmaz: başlatma ile bitirme arası işleme süresi diye okunurdu, muayenenin süresi ise bilinmez.
  if (!hepsi.some((i) => i.durum !== 'bekliyor')) await hazirlikTamamlandiBildir(db, { uretimEmriId: emir.id, kisiId });
}

// Yanlış karar geri alınır: sağlam aynı lottan düşer, ayrılan parça yerine döner, biten adım yeniden açılır. Parça ilerlediyse, kalite ayrılan
// parçaya karar verdiyse ya da emir bittiyse alınmaz; nedeni söylenir.
export async function muayeneKarariniGeriAl(db: Db, kullanici: Kullanici, isEmriId: number, kararNo: number, neden: string, denetimEki: Denetim): Promise<MuayeneKarariCevabi> {
  const ilk = await baglamOku(db, kullanici, isEmriId, true);
  if (ilk.emir.durum === 'bitti') throw cakisma(GERI_EMIR_BITTI);
  const { emir, hepsi, adim } = await yazmaBaglami(db, kullanici, isEmriId);
  const karar = (await q.kararlar(db, [isEmriId])).find((k) => k.kararNo === kararNo);
  if (karar === undefined) throw bulunamadi(KARAR_YOK);
  if (karar.geriNeden !== null) throw cakisma(KARAR_GERI_ALINMIS);
  const ilerleyen = hepsi.find((i) => i.durum !== 'bekliyor' && adetOnculleri(hepsi, i).some((o) => o.id === isEmriId));
  if (ilerleyen !== undefined) throw cakisma(geriSonrakiBasladi(ilerleyen.opNo));
  const kisiId = kullanici.id;
  if (adim.muayene.yer === 'firmada') {
    await q.geriAlmaYaz(db, { onayId: karar.id, neden, kisiId, an: await s.anAl(db) });
    await firmadaGeriAl(db, kullanici, hepsi, adim, karar, neden);
    await muayeneGoreviniAc(db, firmadakiFason(hepsi, adim).id);
    await isEmirleriDegistiBildir(db, { uretimEmriId: emir.id, kisiId });
    return { ayrinti: await muayeneAyrintisi(db, kullanici, isEmriId), uyari: null };
  }
  const uyari = await muayeneKarariyla(db, isEmriId, () => smartesDenetimsiz(db, () => sayimKanaliyla(db, 'elle', async () => {
    if (adim.durum === 'tamam') await bitisiGeriAl(db, kisiId, emir.id, isEmriId);
    if (karar.hataliKaydiId !== null) await hataliKaydiIptal(db, kisiId, emir.id, karar.hataliKaydiId, denetimEki, true);
    if (karar.saglam === 0) return null;
    const lot = await q.kararinLotu(db, karar);
    return (await kayitAniyla(db, await s.anAl(db), () => emirSayim(db, kisiId, emir.id, { tur: 'saglam', adet: -karar.saglam, ...(lot === null ? {} : { refakatPartisiId: lot }) }, { isEmriId, ilkParca: 'gerekmez' }),
      { adim: isEmriId, kullanimsiz: true, makineId: null })).uyari;
  })));
  await q.geriAlmaYaz(db, { onayId: karar.id, neden, kisiId, an: await s.anAl(db) });
  await isEmirleriDegistiBildir(db, { uretimEmriId: emir.id, kisiId });
  return { ayrinti: await muayeneAyrintisi(db, kullanici, isEmriId), uyari };
}

// Randevu her değişiklikte yeni satırdır. Emir kilidi iki kişiyi sıraya sokar; ikincisi gördüğü satır değiştiği için reddedilir.
async function sonRandevu(db: Db, isEmriId: number, sonSira: number): Promise<q.RandevuKaydi | undefined> {
  const son = (await q.randevular(db, [isEmriId])).at(-1);
  if ((son?.sira ?? 0) !== sonSira) throw cakisma(RANDEVU_DEGISTI);
  return son;
}
export async function randevuVer(db: Db, kullanici: Kullanici, isEmriId: number, g: { sonSira: number; cagri: string; an: string; gelecek: string; aciklama: string | null }): Promise<MuayeneAyrintisi> {
  const b = await yazmaBaglami(db, kullanici, isEmriId);
  const { emir } = b;
  if (await kararYeriYokMu(db, b)) throw cakisma(KARAR_YERI_YOK);
  const son = await sonRandevu(db, isEmriId, g.sonSira);
  // Bugünkü randevu saati geçmiş olsa da yazılır (sonradan kaydedilen randevu); günü geçmiş olan yazılmaz.
  if (tesisGunu(Date.parse(g.an)) < bugun()) throw dogrulama(RANDEVU_GECMISTE, 'an');
  await q.randevuYaz(db, { isEmriId, sira: (son?.sira ?? 0) + 1, hal: 'acik', cagri: g.cagri, an: g.an, gelecek: g.gelecek, aciklama: g.aciklama, kisiId: kullanici.id });
  await isEmirleriDegistiBildir(db, { uretimEmriId: emir.id, kisiId: kullanici.id });
  return muayeneAyrintisi(db, kullanici, isEmriId);
}
export async function randevuIptal(db: Db, kullanici: Kullanici, isEmriId: number, g: { sonSira: number; neden: string }): Promise<MuayeneAyrintisi> {
  const { emir } = await yazmaBaglami(db, kullanici, isEmriId);
  const son = await sonRandevu(db, isEmriId, g.sonSira);
  if (son?.hal !== 'acik') throw cakisma(RANDEVU_YOK);
  await q.randevuYaz(db, { ...son, sira: son.sira + 1, hal: 'iptal', aciklama: g.neden, kisiId: kullanici.id });
  await isEmirleriDegistiBildir(db, { uretimEmriId: emir.id, kisiId: kullanici.id });
  return muayeneAyrintisi(db, kullanici, isEmriId);
}

export async function belgeBagla(db: Db, kullanici: Kullanici, isEmriId: number, kararNo: number, g: MuayeneKararBelgesiGovdesi, denetimEki: Denetim): Promise<MuayeneAyrintisi> {
  const b = await baglamOku(db, kullanici, isEmriId, true);
  const { adim } = b;
  const kararlar = await q.kararlar(db, [isEmriId]);
  const yazilacak = kararNo === siradakiKararNo(kararlar) && !(await kararYeriYokMu(db, b));
  if (!yazilacak && !gecerli(kararlar).some((k) => k.kararNo === kararNo)) throw cakisma(BELGE_KARARI_YOK);
  const adlar = [...new Set([...adim.muayene.belgeler, ...MUAYENE_BELGE_ADLARI])];
  if (!adlar.includes(g.belgeTuru)) throw dogrulama(`Belge türü şunlardan biri olmalı: ${adlar.join(', ')}.`, 'belgeTuru');
  const d = await belgeTutamagi.dosyaBagla(db, kullanici, { ozet: g.ozet, kayit: belgeKaydi(isEmriId, kararNo), ad: g.dosyaAdi, belgeTuru: g.belgeTuru }, BELGE_SINIRI);
  denetimEki([denetimSatiri('bagla', d)]);
  return muayeneAyrintisi(db, kullanici, isEmriId);
}
export async function belgeKaldir(db: Db, kullanici: Kullanici, isEmriId: number, kararNo: number, ozet: string, denetimEki: Denetim): Promise<MuayeneAyrintisi> {
  await baglamOku(db, kullanici, isEmriId, true);
  if (gecerli(await q.kararlar(db, [isEmriId])).some((k) => k.kararNo === kararNo)) throw cakisma(BELGE_KARARLI);
  const kalkan = await belgeTutamagi.bagKaldir(db, belgeKaydi(isEmriId, kararNo), ozet);
  if (kalkan.length === 0) throw bulunamadi('Belge bulunamadı.');
  denetimEki(kalkan.map((d) => denetimSatiri('kaldir', d)));
  return muayeneAyrintisi(db, kullanici, isEmriId);
}
export async function belgeDosyasi(db: Db, kullanici: Kullanici, isEmriId: number, kararNo: number, ozet: string) {
  await baglamOku(db, kullanici, isEmriId, false);
  const akis = await belgeTutamagi.dosyaAkisi(db, belgeKaydi(isEmriId, kararNo), ozet);
  if (akis === null) throw bulunamadi('Belge bulunamadı.');
  return akis;
}
