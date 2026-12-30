import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { bildirimKapat } from '../bildirim/disari.ts';
import { adimBittiBildir, emirBittiBildir } from './emir-olaylari.ts';
import { stokUzlastir } from './sayim-olayi.ts';
import { kaynaktaMuayeneKaynagi } from './is-olayi-bildirimi.ts';
import { fasonBaglami, fasonDonenSaglami, gkkFasonuBul, karantinaGkkKarariniIsle, kolSonuysaKatil, kymTipiId, muayeneAdimiOku, muayeneBelgeKapisi, muayeneBelgeleri, muayeneKarariniYaz, siradakiIstasyonuYaz, ustuOnceKilitle } from './is-emri-servis.ts';
import { EMIR_YOK, IS_EMRI_YOK, MUAYENE_ADET_YOK, MUAYENE_GONDERILEN_ASIMI, MUAYENE_ONAYLI, OTOMATIK_MUAYENE, adetOnculleri, canliGidisler, fasonMu, muayeneBekleyenAsimi, muayeneBekleyenDegisti, muayeneOnayAdetIhlali, muayeneOnaySonucu, otomatikGkkMi, siradakiIsEmri } from './kurallar.ts';
import { firmaMuayeneHesabi, firmaMuayeneHesaplari } from './kaynakta-muayene/hesap.ts';
import { ESKI_UCTAN_DEGIL } from './kaynakta-muayene/kurallar.ts';
import * as s from './sorgular.ts';
import { ustKaydiKapat } from './ust-kayit.ts';
import type { IsEmriSatiri } from './sorgular.ts';

// 3809: otomatik kontrol adımları (fason arkasındaki GKK ve kaynağında muayene) terminalden değil Kalite Merkezi'nin kararıyla yürür.
// Adım istasyonsuz olabilir: sayım satırı yazılmaz (sayım istasyon ister), sağlam adım bitince yazılır. Parçanın stoğu
// stok modülünün kararıyla değişir; burada stoğa yansıyan olay yayınlanmaz.

// Adım biter (bitince: adımın kendi kuralı, emrin ilerlemesinden önce): emrin sıradaki adımına geçilir, sıradaki yoksa kol üstüne katılır ya da emir biter.
export async function kontrolAdiminiBitir(
  db: Db, kisiId: number, emirId: number, adim: IsEmriSatiri, saglam: number, an: string, bitince?: () => Promise<void>,
): Promise<void> {
  await s.isEmriBitir(db, adim.id, saglam, an);
  if (bitince !== undefined) await bitince();
  // 4514 b: kontrol adımının sayımı yoktur; ardılın gireni kapanış sağlamıdır, sınırlı ardıl uzlaşır.
  await stokUzlastir(db, { uretimEmriId: emirId, kisiId, istasyonId: null }, adim.sira);
  await adimBittiBildir(db, { isEmriId: adim.id, uretimEmriId: emirId, kisiId });
  const guncel = await s.isEmirleriGetir(db, [emirId]);
  if (siradakiIsEmri(guncel) !== null) {
    await siradakiIstasyonuYaz(db, emirId);
    return;
  }
  const e = await s.ustEmirBul(db, emirId);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (await kolSonuysaKatil(db, e, kisiId)) return;
  const son = [...guncel].sort((a, b) => b.sira - a.sira)[0];
  const saglamAdet = son?.id === adim.id ? saglam : (son?.saglamAdet ?? 0);
  if (e.durum === 'basladi') await s.bitisiYaz(db, emirId, saglamAdet, an);
  else await s.fasonlaBitir(db, emirId, saglamAdet, an);
  await emirBittiBildir(db, { uretimEmriId: emirId, saglamAdet, kisiId });
  await ustKaydiKapat(db, emirId);
}

// Fason GKK kararı stoğu kilitlemeden önce emri kilitler: dönüş ve tamamlama yolları da önce emri, sonra stoğu kilitler (kilit sırası tek).
export async function fasonEmriniKilitle(db: Db, fasonIsEmriId: number): Promise<void> {
  const fason = await s.isEmriBul(db, fasonIsEmriId);
  if (fason === null) throw bulunamadi(IS_EMRI_YOK);
  await ustuOnceKilitle(db, fason.uretimEmriId);
  await s.ustleriPaylas(db, fason.uretimEmriId);
  await s.ustEmirBul(db, fason.uretimEmriId, true);
}
// Tek belgede birden çok fason işi: emirler ve bütün üstleri tek artan sırada, baştan aynı güçte kilitlenir. İş iş kilitlenseydi kol kendi
// sırasında üstünü de alır, üstünden büyük kimlikli başka işi olan belgeyle ters düşerdi.
export async function fasonEmirleriniKilitle(db: Db, fasonIsEmriIdleri: readonly number[]): Promise<void> {
  const emirler = new Set<number>();
  for (const id of new Set(fasonIsEmriIdleri)) {
    for (let e = (await s.isEmriBul(db, id))?.uretimEmriId ?? null; e !== null && !emirler.has(e); e = (await s.ustEmirBul(db, e))?.ustEmirId ?? null) emirler.add(e);
  }
  for (const id of [...emirler].sort((a, b) => a - b)) await s.ustEmirBul(db, id, true);
}

// Fason GKK kararı (stok yazdıktan sonra, aynı işlemde): ilk karar adımı başlatır. Fason adımı tamamsa ve karar bekleyen kalmadıysa adım
// biter; sağlamı adımın bütün serbest ve şartlı kararıdır (stok defterinden). Fason adımının arkasında otomatik GKK adımı yoksa (3809 öncesi emir) yazılacak bir şey yoktur.
export async function fasonGkkKarariniIsle(
  db: Db, kisiId: number, fasonIsEmriId: number, g: { saglamToplam: number; bekleyen: number },
): Promise<{ adimId: number | null; kapandi: boolean; acikKaldi: string | null }> {
  // 4477: 'karantina' emirde GKK adımı yoktur; karar fason adımının kabulünü yazar ve adımı son kararla bitirir.
  const k = await karantinaGkkKarariniIsle(db, kisiId, fasonIsEmriId, g);
  if (k.islendi) return { adimId: null, kapandi: k.kapandi, acikKaldi: k.acikKaldi };
  const fason = await s.isEmriBul(db, fasonIsEmriId);
  if (fason === null) throw bulunamadi(IS_EMRI_YOK);
  const emirId = fason.uretimEmriId;
  await ustuOnceKilitle(db, emirId);
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  let adim: IsEmriSatiri | undefined;
  // 4298: rotadaki dış GKK adımı da aranır; gkkFasonuBul tipi (GKK) ve tek fason öncülü denetler.
  for (const a of hepsi.filter((i) => (otomatikGkkMi(i) || i.kontrolDisi) && i.durum !== 'tamam')) {
    if ((await gkkFasonuBul(db, hepsi, a))?.id === fasonIsEmriId) { adim = a; break; }
  }
  if (adim === undefined) return { adimId: null, kapandi: false, acikKaldi: null };
  const an = await s.anAl(db);
  if (adim.durum === 'bekliyor') await s.isEmriBaslat(db, adim.id, an);
  const guncelFason = hepsi.find((i) => i.id === fasonIsEmriId);
  if (g.bekleyen > 0 || guncelFason?.durum !== 'tamam') return { adimId: adim.id, kapandi: false, acikKaldi: null };
  await kontrolAdiminiBitir(db, kisiId, emirId, adim, g.saglamToplam, an);
  return { adimId: adim.id, kapandi: true, acikKaldi: null };
}

// 4825: fason adımının dönüş hesabı açık mı: adım bitmemiş ya da arkasındaki GKK adımı kararı bekliyor. Kapanmış hesaba sonradan serbest kalan
// parça eklenmez.
export async function fasonKarariAcikMi(db: Db, fasonIsEmriId: number): Promise<boolean> {
  const fason = await s.isEmriBul(db, fasonIsEmriId);
  if (fason === null) return false;
  if (fason.durum !== 'tamam') return true;
  const hepsi = await s.isEmirleriGetir(db, [fason.uretimEmriId]);
  for (const a of hepsi.filter((i) => (otomatikGkkMi(i) || i.kontrolDisi) && i.durum !== 'tamam')) {
    if ((await gkkFasonuBul(db, hepsi, a))?.id === fasonIsEmriId) return true;
  }
  return false;
}
// 4825: GKK'sız dönüşte sağlam, dönenden red bölüm (serbest kalanı düşülmüş) çıkarılarak yazılır; red dönüş yoksa alan boştur.
export async function fasonSaglaminiYaz(db: Db, fasonIsEmriId: number, red: number): Promise<void> {
  await s.gkkKabulAdediYaz(db, fasonIsEmriId, Math.max(0, await fasonDonenSaglami(db, fasonIsEmriId) - red));
}

// Muayenenin fasonu: otomatik muayenede önceki son fason (3708), rotadaki dış muayenede tek öncülü (4298 r1: o öncül fasondur).
export function muayeneninFasonu(emrin: readonly IsEmriSatiri[], m: IsEmriSatiri): IsEmriSatiri | undefined {
  if (m.kontrolDisi) {
    const o = adetOnculleri(emrin, m);
    return o.length === 1 && fasonMu(o[0]!) ? o[0] : undefined;
  }
  return emrin.filter((i) => i.sira < m.sira && fasonMu(i)).sort((a, b) => b.sira - a.sira)[0];
}

// Kaynağında muayene onayı (Kalite Merkezi): zorunlu belgeler yüklenmiş olmalı; sağlam ve red, muayene bekleyen adedin içindedir. İlk onay
// adımı bitirir; parça kısım kısım gönderildikçe sonraki onaylar sağlama eklenir (5529). Her onayda 3708 kuralı yürür: sonraki adım
// fasonsa aktarım yazılır, değilse dönüş mal kabulde muayenenin sağlamıyla sınırlanır.
export async function kaynaktaMuayeneOnayla(
  db: Db, kullanici: Kullanici, muayeneIsEmriId: number, g: { saglam: number; red: number; bekleyen?: number | undefined },
): Promise<{ uretimEmriId: number; fasonIsEmriId: number }> {
  if (!islemVarMi(kullanici, 'kalite-merkezi.onayla')) throw yetkiYok();
  const ilk = await s.isEmriBul(db, muayeneIsEmriId);
  if (ilk === null) throw bulunamadi(IS_EMRI_YOK);
  const emirId = ilk.uretimEmriId;
  // Emir satırı kilitlenir: eşzamanlı iki onay sırayla okunur, ikincisi kalan adedi görür.
  await ustuOnceKilitle(db, emirId);
  if ((await s.ustEmirBul(db, emirId, true)) === null) throw bulunamadi(EMIR_YOK);
  const hepsi = await s.isEmirleriGetir(db, [emirId]);
  const adim = hepsi.find((i) => i.id === muayeneIsEmriId);
  if (adim === undefined || !(await muayeneAdimiOku(db, adim))) throw cakisma('Bu adım kaynağında muayene adımı değil.');
  if (adim.muayene !== null) throw cakisma(ESKI_UCTAN_DEGIL);
  const fason = muayeneninFasonu(hepsi, adim);
  if (fason === undefined) throw cakisma('Muayenenin fason adımı bulunamadı.');
  const { durum } = await fasonBaglami(db, emirId, fason.id);
  const onayli = adim.durum === 'tamam';
  const redToplami = (await s.muayeneRedleri(db, [adim.id])).get(adim.id) ?? 0;
  const { bekleyen } = await firmaMuayeneHesabi(db, adim, fason.id);
  if (onayli && bekleyen === 0) throw cakisma(MUAYENE_ONAYLI);
  // Aynı parçayı iki kişi onaylarsa toplam aşılmadan iki kez yazılırdı: onay, ekranda görülen bekleyenle verilir.
  if (g.bekleyen !== undefined && g.bekleyen !== bekleyen) throw cakisma(muayeneBekleyenDegisti(bekleyen));
  const ihlal = muayeneOnayAdetIhlali(durum.gonderilen, g.saglam, g.red);
  if (onayli && ihlal !== MUAYENE_ADET_YOK && g.saglam + g.red > bekleyen) throw dogrulama(muayeneBekleyenAsimi(bekleyen), 'saglam');
  if (ihlal !== null) throw ihlal === MUAYENE_ADET_YOK || ihlal === MUAYENE_GONDERILEN_ASIMI ? dogrulama(ihlal, 'saglam') : cakisma(ihlal);
  await muayeneBelgeKapisi(db, adim, { kisiId: kullanici.id, eylem: 'onay' });
  const an = await s.anAl(db);
  await s.muayeneOnayiYaz(db, { isEmriId: adim.id, saglam: g.saglam, red: g.red, kisiId: kullanici.id, an });
  const karariYaz = (): Promise<void> => muayeneKarariniYaz(db, kullanici.id, emirId, adim, g.saglam, g.red);
  if (onayli) {
    await s.muayeneSaglaminaEkle(db, adim.id, g.saglam);
    await karariYaz();
    // Ardılın gireni muayenenin sağlamıdır; artınca sınırlı ardıl uzlaşır (kontrolAdiminiBitir ile aynı).
    await stokUzlastir(db, { uretimEmriId: emirId, kisiId: kullanici.id, istasyonId: null }, adim.sira);
  } else {
    if (adim.durum === 'bekliyor') await s.isEmriBaslat(db, adim.id, an);
    await kontrolAdiminiBitir(db, kullanici.id, emirId, adim, g.saglam, an, karariYaz);
  }
  // Muayene edilmemiş parça kaldıysa görev açık kalır. Kapanan görevin sonucu bütün onaylarındır: sonuncusu tek başına hepsini anlatmaz.
  if (bekleyen - g.saglam - g.red <= 0) {
    const saglamToplami = (onayli ? adim.saglamAdet ?? 0 : 0) + g.saglam;
    await bildirimKapat(db, {
      tur: 'uretim-emirleri.kaynakta-muayene-bekliyor', kaynakKimlik: kaynaktaMuayeneKaynagi(adim.id),
      karar: { sonuc: muayeneOnaySonucu(saglamToplami, redToplami + g.red), kisiId: kullanici.id },
    });
  }
  return { uretimEmriId: emirId, fasonIsEmriId: fason.id };
}

// Kalite Merkezi'nin Kaynağında muayene listesi: açık emirlerde muayene bekleyen parçası olan adımlar, fason adımı firmaya en az bir kez gitmişse.
export interface KaynaktaMuayeneGorevi {
  muayeneIsEmriId: number; fasonIsEmriId: number; uretimEmriId: number; emirNo: string; parcaNo: string; parcaAd: string; opNo: number;
  firmaId: number | null; gonderilen: number; bekleyen: number; ilkGidis: string; sureSaat: string | null; zorunlu: string[]; eksik: string[]; yuklenen: number;
}
export async function kaynaktaMuayeneGorevleri(db: Db): Promise<KaynaktaMuayeneGorevi[]> {
  const kym = await kymTipiId(db);
  const acik = [...await s.acikKontrolAdimlari(db, OTOMATIK_MUAYENE), ...(kym === null ? [] : await s.acikDisKontrolAdimlari(db, kym))]
    .sort((a, b) => a.uretimEmriId - b.uretimEmriId);
  if (acik.length === 0) return [];
  const emirIdleri = [...new Set(acik.map((a) => a.uretimEmriId))];
  const hepsi = await s.isEmirleriGetir(db, emirIdleri);
  const emirler = new Map((await s.ustEmirlerBul(db, emirIdleri)).map((e) => [e.id, e]));
  const fasonlar = new Map<number, IsEmriSatiri>();
  for (const a of acik) {
    const m = hepsi.find((i) => i.id === a.id);
    // Tanımlı muayene kendi listesindedir (kaynakta-muayene/servis.ts).
    const f = m === undefined || m.muayene !== null ? undefined : muayeneninFasonu(hepsi.filter((i) => i.uretimEmriId === a.uretimEmriId), m);
    if (f !== undefined) fasonlar.set(a.id, f);
  }
  const hareketler = await s.fasonHareketleriGetir(db, [...fasonlar.values()].map((f) => f.id));
  const hesaplar = await firmaMuayeneHesaplari(db, [...fasonlar].map(([id, f]) => ({ muayene: hepsi.find((i) => i.id === id)!, fasonId: f.id })));
  const sonuc: KaynaktaMuayeneGorevi[] = [];
  for (const a of acik) {
    const f = fasonlar.get(a.id);
    const e = emirler.get(a.uretimEmriId);
    const gidisler = f === undefined ? [] : hareketler.filter((h) => h.isEmriId === f.id && h.yon === 'gidis');
    // 4410: ilk gidiş tamamı ters edilmemiş gidiştir; gönderilen net (ters satır eksi).
    const canli = canliGidisler(gidisler).sort((x, y) => x.zaman.localeCompare(y.zaman));
    if (f === undefined || e === undefined || canli.length === 0) continue;
    const m = hepsi.find((i) => i.id === a.id)!;
    const { bekleyen } = hesaplar.get(a.id)!;
    // Fason adımı bitince eski kayıttaki yazılmamış red de kapanmış sayılır.
    if (m.durum === 'tamam' && (bekleyen === 0 || f.durum === 'tamam')) continue;
    const b = await muayeneBelgeleri(db, a.uretimEmriId, a.id);
    sonuc.push({
      muayeneIsEmriId: a.id, fasonIsEmriId: f.id, uretimEmriId: a.uretimEmriId, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, opNo: f.opNo,
      firmaId: f.fasonFirmaId, gonderilen: gidisler.reduce((t, h) => t + h.adet, 0), bekleyen, ilkGidis: canli[0]!.zaman, sureSaat: f.muayeneSuresiSaat,
      zorunlu: b.zorunlu, eksik: b.eksik, yuklenen: b.belgeler.length,
    });
  }
  return sonuc;
}

// Fason GKK satırlarının (stok: emir ve OP) üretim bağlamı: fason iş emri, firma ve arkasındaki otomatik GKK adımı (yoksa null: 3809 öncesi emir).
export interface FasonGkkBaglami { fasonIsEmriId: number; emirNo: string; parcaNo: string; parcaAd: string; firmaId: number | null; gkkAdimId: number | null }
export async function fasonGkkBaglamlari(db: Db, ciftler: readonly { uretimEmriId: number; opNo: number }[]): Promise<Map<string, FasonGkkBaglami>> {
  const sonuc = new Map<string, FasonGkkBaglami>();
  const emirIdleri = [...new Set(ciftler.map((c) => c.uretimEmriId))];
  if (emirIdleri.length === 0) return sonuc;
  const hepsi = await s.isEmirleriGetir(db, emirIdleri);
  const emirler = new Map((await s.ustEmirlerBul(db, emirIdleri)).map((e) => [e.id, e]));
  for (const c of ciftler) {
    const emrin = hepsi.filter((i) => i.uretimEmriId === c.uretimEmriId);
    const fason = emrin.find((i) => i.opNo === c.opNo && fasonMu(i));
    const e = emirler.get(c.uretimEmriId);
    if (fason === undefined || e === undefined) continue;
    let gkkAdimId: number | null = null;
    for (const a of emrin.filter((i) => (otomatikGkkMi(i) || i.kontrolDisi) && i.sira > fason.sira)) {
      if ((await gkkFasonuBul(db, emrin, a))?.id === fason.id) { gkkAdimId = a.id; break; }
    }
    sonuc.set(fasonGkkAnahtari(c), { fasonIsEmriId: fason.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, firmaId: fason.fasonFirmaId, gkkAdimId });
  }
  return sonuc;
}
export const fasonGkkAnahtari = (c: { uretimEmriId: number; opNo: number }): string => `${String(c.uretimEmriId)}:${String(c.opNo)}`;
