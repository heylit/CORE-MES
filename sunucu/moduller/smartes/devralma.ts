import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { ozetliKilitAl } from '#cekirdek/kilit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DevralmaAdedi, DevralmaOnizlemesi, SmartesSayimSecimi, YonetimKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { istasyonlar, makineler, uretimKaynaklari } from '../istasyonlar/disari.ts';
import { kisiAdlari, kisininRolleri } from '../kisiler/disari.ts';
import { adimSaglamVeRedleri, devralinanSmartesAdimlari, type DevralmaKaydi, devralmaOku, kopmaIzleri, yonetimiDevral, yonetimIzi } from '../uretim-emirleri/disari.ts';
import { ADET_YOK, ISTASYON_YOK, OKUMA_KAPALI, ortakPay } from './devralma-kurallar.ts';
import { GECMIS_OKUNUYOR, sayimFarki, SAYIM_ESKI, TABAN_YOK } from './devreye-alma-kurallar.ts';
import { AYNA_AYARI, SAYIM_AKTARIMI_AYARI } from './kurallar.ts';
import { alimGrubuKilidi, aynaOkumaDurumu } from './sorgular.ts';
import { emrinGruplari, kapanacaklar, type KapanacakOzeti, kuyruguKapat, kuyruguKilitle, okunanAdetler } from './sorgular/devralma/sorgular.ts';
import { bekleyenIstek, devreyeAynasi, devreyeBekleyenleri, devreyeIstegiKapat, yazilanSayimDuzeltmeleri } from './sorgular/devreye-alma/sorgular.ts';
import { tabanYaz } from './sorgular/satir-guncelleme/sorgular.ts';
import { telafiNetleri } from './sorgular/telafi/sorgular.ts';
import { satirDurumlari } from './satir-guncelleme.ts';
import { kapananiTelafidenDus } from './telafi-dus.ts';

// 4850: SmartES'ten gelen emri CORE'a devralma ve devralınan emirde SmartES'ten üretim girişini durdurma ya da alma. SmartES'e hiçbir şey yazılmaz.
export const DEVRALMA_YALNIZ_YONETICI = "Emri CORE'a yalnız yönetici devralır.";
export const DEVRALMA_EMIR_YOK = "Emir devralınamaz: SmartES'ten gelmiş, açık bir emir olmalı.";
export const ZATEN_DEVRALINDI = "Bu emir CORE'a zaten devralınmış; sayfayı yenileyin.";
export const DEVRALINMADI = "Bu emir CORE'a devralınmamış; sayfayı yenileyin.";
export const SAYIM_AYNI = "SmartES'ten üretim girişi zaten bu seçimde.";
export const DEVRALMA_DEGISTI = 'Liste değişti, yeniden bakın. Hiçbir şey yazılmadı.';
const ISTEK_NOTU = "Emir CORE'a devralındı.";

export async function yoneticiDenetle(db: Db, k: Kullanici): Promise<void> {
  if (!(await kisininRolleri(db, k.id)).some((r) => r.yonetici)) throw yetkiYok(DEVRALMA_YALNIZ_YONETICI);
}

export async function hesapla(db: Db, kayit: DevralmaKaydi, acilis: Date) {
  const idler = kayit.adimlar.map((a) => a.id);
  const ayna = new Map((await devreyeAynasi(db, idler)).map((x) => [x.isEmriId, x]));
  const okunan = await okunanAdetler(db, idler, acilis);
  const terminalde = await devreyeBekleyenleri(db, idler);
  const kapanan = await kapanacaklar(db, idler, acilis);
  const okumaAcik = await sistemAyariOku(db, AYNA_AYARI) && await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI);
  const saglamlar = await adimSaglamVeRedleri(db, idler);
  const duzeltme = await yazilanSayimDuzeltmeleri(db, idler);
  const telafiler = await telafiNetleri(db, idler);
  const tabansiz = [...ayna.values()].some((x) => !x.tabanli);
  const adimlar = kayit.adimlar.map((a) => {
    const x = ayna.get(a.id);
    const smartes = x?.uretilen == null ? null : Math.max(x.uretilen, okunan.get(a.id) ?? 0);
    const kendi = kapanan.find((k) => k.isEmriId === a.id);
    const t = telafiler.get(a.id);
    // Kapanan sayımın telafiyle karşılanan kısmı CORE'da zaten vardır (kapananiTelafidenDus); fark ondan sonrakidir.
    const karsilanan = t === undefined ? 0 : ortakPay(kendi?.sayim ?? 0, t.beklenen.saglam);
    // Yazılamamış adet farkın içindedir: devralınca kapanır, ayrıca yazılmaz. smartes son okunan adettir, ondan sonra gelen sayım yoktur.
    const f = sayimFarki({
      smartes, core: saglamlar.get(a.id)?.saglam ?? 0, dusen: (saglamlar.get(a.id)?.red ?? 0) + (duzeltme.get(a.id) ?? 0),
      telafi: (t?.net.saglam ?? 0) - karsilanan, bekleyen: 0, sonradan: { enAz: 0, enCok: 0 }, terminalde: terminalde.get(a.id)?.terminalde ?? 0,
      gecmisBitti: x?.gecmisBitti ?? false, gecmisHata: x?.gecmisHata ?? null, sayimGuncel: x?.sayimGuncel ?? false,
    });
    const farkli = f.fark !== null && f.fark !== 0;
    const engel = !a.bagli ? null : smartes === null ? ADET_YOK : !farkli ? null
      : !okumaAcik ? OKUMA_KAPALI : tabansiz ? TABAN_YOK : f.engel ?? (a.istasyonId === null ? ISTASYON_YOK : null);
    return {
      isEmriId: a.id, opNo: a.opNo, ad: a.ad, smartes, core: a.saglam, fark: f.fark, bekleyen: kendi?.sayim ?? 0, fire: kendi?.fire ?? 0,
      eklenecek: engel === null && f.fark !== null && f.fark > 0 ? f.fark : 0, engel,
      telafi: t === undefined ? 0 : t.beklenen.saglam - karsilanan + t.beklenen.hurda - ortakPay(kendi?.hurda ?? 0, t.beklenen.hurda),
    };
  });
  const istek = await bekleyenIstek(db, kayit.emir.id);
  // Özet yalnız kararı değiştireni taşır: SmartES sayarken artan adet, adede dokunmayan seçimi geçersiz kılmaz.
  const ozetle = (...ek: unknown[]): string => createHash('sha256').update(JSON.stringify([
    kayit.emir.devralindi, kayit.emir.sayim, kayit.adimlar.filter((a) => a.smartes).map((a) => [a.id, a.acikMakineler]), istek?.id ?? null, ...ek,
  ])).digest('hex');
  // Adet okunuyor ama açılış ya da geçmiş sayım tamamlanmadıysa SmartES adedi kesin değildir.
  const okumaEngeli = !okumaAcik ? OKUMA_KAPALI : tabansiz ? TABAN_YOK
    : [...ayna.values()].some((x) => !x.gecmisBitti) ? [...ayna.values()].find((x) => x.gecmisHata !== null)?.gecmisHata ?? GECMIS_OKUNUYOR : [...ayna.values()].some((x) => !x.sayimGuncel) ? SAYIM_ESKI : null;
  return {
    adimlar, istek, kapanan, okumaEngeli, ozetler: { kalsin: ozetle(), getir: ozetle(adimlar.map((a) => [a.isEmriId, a.eklenecek, a.engel])) },
  };
}

// Açık adımların terminalden üretim girilemeyen yerleri: etkin kaynağı yalnız SmartES olan makine, makinesiz adımda istasyon.
async function terminalsizYerler(db: Db, kayit: DevralmaKaydi, makineKodlari: ReadonlyMap<number, string>): Promise<string[]> {
  if (!(await sistemAyariOku(db, SAYIM_AKTARIMI_AYARI))) return [];
  const acik = kayit.adimlar.flatMap((a) => (a.sayilir && a.istasyonId !== null && (a.durum === 'bekliyor' || a.durum === 'calisiyor') ? [{ ...a, istasyonId: a.istasyonId }] : []));
  if (acik.length === 0) return [];
  const kaynaklar = await uretimKaynaklari(db, [...new Set(acik.map((a) => a.istasyonId))]);
  const istasyonKodlari = new Map((await istasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, i.kod]));
  return [...new Set(acik.flatMap((a) => (a.makineler.length === 0 ? [null] : a.makineler)
    .filter((m) => kaynaklar.etkin(a.istasyonId, m).kaynak === 'smartes').map((m) => (m === null ? istasyonKodlari.get(a.istasyonId) : makineKodlari.get(m)) ?? '')))].filter((x) => x !== '');
}

const baslamamislar = (kayit: DevralmaKaydi): number[] => kayit.adimlar.filter((a) => a.durum === 'bekliyor').map((a) => a.id);
export const hareketSayisi = (kapanan: readonly KapanacakOzeti[], kalanlar: readonly number[]): number =>
  kapanan.reduce((n, x) => (x.isEmriId !== null && kalanlar.includes(x.isEmriId) ? n : n + x.hareket), 0);
export const acilisAni = async (db: Db): Promise<Date> => (await aynaOkumaDurumu(db)).acilisAni ?? new Date();

export async function devralmaOnizle(db: Db, k: Kullanici, uretimEmriId: number): Promise<DevralmaOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = await devralmaOku(db, uretimEmriId, false);
  if (kayit === null || !kayit.emir.smartesten || !kayit.emir.acik) throw bulunamadi(DEVRALMA_EMIR_YOK);
  const h = await hesapla(db, kayit, await acilisAni(db));
  const kodlar = new Map((await makineler(db, { pasiflerDahil: true })).map((m) => [m.id, m.kod]));
  const son = kayit.emir.devralindi ? (await yonetimIzi(db, uretimEmriId))[0] : undefined;
  return {
    uretimEmriId, emirNo: kayit.emir.no, devralindi: kayit.emir.devralindi, sayim: kayit.emir.sayim,
    son: son === undefined ? null : { zaman: son.zaman, kisiAd: (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null },
    adimlar: h.adimlar, duracaklar: kayit.adimlar.filter((a) => a.smartes).map((a) => ({ opNo: a.opNo, makineler: a.acikMakineler.flatMap((m) => kodlar.get(m) ?? []) })),
    terminalsiz: await terminalsizYerler(db, kayit, kodlar),
    yazilamayan: h.kapanan.reduce((n, x) => n + x.sayimSatiri, 0), hareket: { durdur: hareketSayisi(h.kapanan, []), al: hareketSayisi(h.kapanan, baslamamislar(kayit)) }, bekleyenIstek: h.istek !== null, ozetler: h.ozetler,
  };
}

// Emir artık SmartES'in elinde değildir: onay bekleyen devreye alma isteği ve kapanacak sayımın telafisi kapanır.
export async function bekleyenleriBirak(db: Db, k: Kullanici, h: Pick<Awaited<ReturnType<typeof hesapla>>, 'istek' | 'kapanan'>, not: string): Promise<void> {
  if (h.istek !== null) {
    const kendi = h.istek.hazirlayanId === k.id;
    await devreyeIstegiKapat(db, { id: h.istek.id, durum: kendi ? 'geri_cekildi' : 'reddedildi', kisiId: k.id, not: kendi ? null : not, devreyeAlmaId: null });
  }
  for (const x of h.kapanan) {
    if (x.isEmriId === null) continue;
    await kapananiTelafidenDus(db, x.isEmriId, 'saglam', x.sayim);
    await kapananiTelafidenDus(db, x.isEmriId, 'hurda', x.hurda);
  }
}

interface Istek { tur: 'devral' | 'sayim'; sayim: SmartesSayimSecimi; adet: DevralmaAdedi | null; gerekce: string; ozet: string }
// Kilit sırası: SmartES grubu, okunan satırlar ve kuyruk, üst kayıt, emir. Sayım yazan her yol kuyruk satırını ya da emri beklediği için
// kilitten sonraki hesap son hâldir; kişinin gördüğü önizlemeden farklıysa hiçbir şey yazılmaz.
async function uygula(db: Db, k: Kullanici, uretimEmriId: number, g: Istek, saat: () => Date): Promise<{ emirNo: string }> {
  await yoneticiDenetle(db, k);
  const onceki = await devralmaOku(db, uretimEmriId, false);
  if (onceki === null || !onceki.emir.smartesten) throw cakisma(DEVRALMA_EMIR_YOK);
  const idler = onceki.adimlar.map((a) => a.id);
  for (const grup of await emrinGruplari(db, idler)) await ozetliKilitAl(db, alimGrubuKilidi(grup));
  await kuyruguKilitle(db, idler);
  const kayit = await devralmaOku(db, uretimEmriId, true);
  if (kayit === null || !kayit.emir.acik) throw cakisma(DEVRALMA_EMIR_YOK);
  if (kayit.emir.devralindi !== (g.tur === 'sayim')) throw cakisma(g.tur === 'sayim' ? DEVRALINMADI : ZATEN_DEVRALINDI);
  if (g.sayim === kayit.emir.sayim) throw dogrulama(SAYIM_AYNI, 'sayim');
  const acilis = await acilisAni(db);
  const h = await hesapla(db, kayit, acilis);
  if (h.ozetler[g.adet === 'getir' ? 'getir' : 'kalsin'] !== g.ozet) throw cakisma(DEVRALMA_DEGISTI);
  await bekleyenleriBirak(db, k, h, ISTEK_NOTU);
  const zaman = saat();
  // SmartES sayımı sürerken CORE'da başlamamış adımın yazılamamış başlatması kapanmaz; kapansa sonraki sayımlar açık olmayan adıma düşerdi.
  const hareketiKalanlar = g.sayim === 'al' ? baslamamislar(kayit) : [];
  await kuyruguKapat(db, idler, { acilis, zaman, hareketiKalanlar });
  const bagli = new Set(kayit.adimlar.filter((a) => a.bagli).map((a) => a.id));
  await yonetimiDevral(db, kayit, {
    tur: g.tur, sayim: g.sayim, adet: g.adet, gerekce: g.gerekce, kisiId: k.id,
    // Durdurulmuşken başlamış SmartES kaydı yeniden açılınca da yazılmaz.
    sinir: g.tur === 'sayim' && g.sayim === 'al' ? zaman : null, zaman,
    kapananSayim: h.kapanan.reduce((n, x) => n + x.sayimSatiri, 0), kapananHareket: hareketSayisi(h.kapanan, hareketiKalanlar),
    adimlar: h.adimlar.filter((a) => bagli.has(a.isEmriId)).map((a) => ({
      isEmriId: a.isEmriId, smartesAdet: a.smartes, coreAdet: a.core, eklenen: g.adet === 'getir' ? a.eklenecek : 0, kapanan: a.bekleyen, kapananFire: a.fire,
      kalmaNedeni: g.adet === 'getir' ? a.engel : null,
    })),
  });
  // SmartES satırına sonradan gidecek adet, bu andaki emir adedinden hesaplanır.
  if (g.tur === 'devral') await tabanYaz(db, await devralinanSmartesAdimlari(db, uretimEmriId));
  return { emirNo: kayit.emir.no };
}
export const devral = (db: Db, k: Kullanici, uretimEmriId: number, g: { sayim: SmartesSayimSecimi; adet: DevralmaAdedi; gerekce: string; ozet: string }, saat = () => new Date()): Promise<{ emirNo: string }> =>
  uygula(db, k, uretimEmriId, { ...g, tur: 'devral' }, saat);
export const sayimiDegistir = (db: Db, k: Kullanici, uretimEmriId: number, g: { sayim: SmartesSayimSecimi; gerekce: string; ozet: string }, saat = () => new Date()): Promise<{ emirNo: string }> =>
  uygula(db, k, uretimEmriId, { ...g, tur: 'sayim', adet: null }, saat);

// Emri okuyan görür: kim, ne zaman, neden; adım adetleriyle.
export async function yonetimKayitlari(db: Db, uretimEmriId: number): Promise<YonetimKayitlariCevabi> {
  const kayitlar = await yonetimIzi(db, uretimEmriId);
  const kopmalar = await kopmaIzleri(db, uretimEmriId);
  if (kayitlar.length + kopmalar.length === 0) return { kayitlar: [], kopmalar: [], satirlar: [] };
  const kisiler = await kisiAdlari(db, [...new Set([...kayitlar, ...kopmalar].map((x) => x.kisiId))]);
  return { satirlar: await satirDurumlari(db, uretimEmriId), kopmalar: kopmalar.map(({ kisiId, ...x }) => ({ ...x, kisiAd: kisiler.get(kisiId) ?? null })), kayitlar: kayitlar.map(({ kisiId, adimlar, ...x }) => ({ ...x, kisiAd: kisiler.get(kisiId) ?? null, adimlar: adimlar.map(({ isEmriId: _, ...a }) => a) })) };
}
