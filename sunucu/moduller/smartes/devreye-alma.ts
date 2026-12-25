import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { bellekteSirala, sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  DevreyeAdimi, DevreyeKayitlariCevabi, DevreyeListeCevabi, DevreyeListeSorgusu, DevreyeOnizlemesi, DevreyeSayimCevabi, DevreyeSecimi,
  DevreyeGeriAlGovdesi, DevreyeGeriAlmaOnizlemesi, devreyeYazGovdesi,
} from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { z } from 'zod';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { bildirimGonder, kararMetni } from '../bildirim/disari.ts';
import { kisiAdlari, kisininRolleri } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  devreyeEmirleri, devreyeEmriKilitle, devreyeFarkGeriAl, devreyeFarkGeriAlmaHesabi, devreyeFarkYaz, devreyeStogu, devreyeStogunuGeriAl, devreyeStoguYaz, devreyeStokGeriAlmaHesabi, isEmriPlanBilgileri, kopmaZinciri, type DevreyeEmriKaydi, type DevreyeSatirSecimi,
} from '../uretim-emirleri/disari.ts';
import { type EmirFarklari, emirFarklari, esitlenecekler, gecmisToplami, yazilabilir } from './devreye-alma-farklari.ts';
import { bitmisSecimi, CORE_FAZLA, farkSecimi, girdiSecimi, onSecimi, satirMetni, TABAN_YOK, yetmeyenIletisi } from './devreye-alma-kurallar.ts';
import { sayimlariYaz } from './servis.ts';
import { dogrudanKaynaklari } from './sorgular.ts';
import {
  acikSayimlar, type BekleyenIstek, bekleyenIstek, devreyeAlmaYaz, devreyeGeriAlmaYaz, devreyeIstegiKapat, devreyeIstegiYaz, type DevreyeKaydiHam, devreyeKayitlari, type DevreyeSatiri,
  dusulmeyenGirdiler, emrinDurumSatirlari, girmeyenBitmisler, kapananBitmis, kapananGirdiler, sonRet,
} from './sorgular/devreye-alma/sorgular.ts';

// 4760: SmartES'te ilerlemiş emrin CORE'a eşitlenmesi: önizleme, onaylanan satırların yazımı ve takılı sayımların yeniden denenmesi. SmartES'e
// istek atılmaz, SmartES'e hiçbir şey yazılmaz.
export const DEVREYE_YALNIZ_YONETICI = 'Devreye almayı yalnız yönetici yapar.';
export const DEVREYE_EMIR_YOK = 'Emir devreye alınamaz: SmartES’ten alınmış, açık bir emir olmalı.';
export const DEVREYE_FARK_GECERSIZ = 'Seçilen sayım farkı bu emirde yazılamaz; sayfayı yenileyin.';
export const DEVREYE_SECIM_GECERSIZ = 'Seçim okunamadı: aynı satır iki kez geçiyor.';
export const DEVREYE_DEGISTI = 'Liste değişti, yeniden bakın. Hiçbir şey yazılmadı.';
export const DEVREYE_BOS = 'Yazılacak satır seçilmedi.';
export const DEVREYE_HAMMADDE_SEC = 'Hammadde için “düş” ya da “düşme” seçin.';
export const DEVREYE_BITMIS_SEC = 'Bitmiş parça için “gir” ya da “girme” seçin.';
export const DEVREYE_GERI_ALINAMAZ = 'Devreye alma geri alınamaz: emir açık değil (bitmiş, iptal, arşivde ya da partilere dağıtılmış).';
export const DEVREYE_GERI_ALINACAK_YOK = 'Bu emirde geri alınacak devreye alma yok.';
export const DEVREYE_SON_DEGIL = 'Yalnız emrin son devreye alması geri alınır; sayfayı yenileyin.';
export const DEVREYE_SAYIM_ONAYI = 'Dönecek malzeme devreye almadan sonra sayılmış; “rafta olduğunu biliyorum” kutusunu işaretleyin.';
export const DEVREYE_ONAY_GEREKLI = 'Devreye alma ikinci kişinin onayına bağlı; hazırladığınızı onaya gönderin.';
export const DEVREYE_ONAY_KAPALI = 'İkinci kişi onayı kapalı; onaya göndermeden yazabilirsiniz.';
export const DEVREYE_ISTEK_VAR = 'Bu emirde onay bekleyen devreye alma var; önce o onaylanmalı, reddedilmeli ya da geri çekilmeli.';
export const DEVREYE_ISTEK_ESKI = 'Hazırlandığından beri değişti; hiçbir şey yazılmadı. Hazırlayan geri çekip yeniden hazırlasın ya da isteği reddedin.';
export const DEVREYE_ISTEK_KAPANDI = 'Bu istek artık beklemiyor; sayfayı yenileyin.';
export const DEVREYE_KENDI_ISTEGI = 'Kendi hazırladığınız devreye almayı onaylayamaz ya da reddedemezsiniz; geri çekebilirsiniz.';
export const DEVREYE_BASKASININ_ISTEGI = 'Yalnız hazırlayan geri çeker; onaylamıyorsanız nedenini yazıp reddedin.';
export const REZERVE_BILINMIYOR = 'Bu kayıt, emre ayrılandan ne düştüğü yazılmadan önce yapılmış; emre ayrılan miktar geri gelmez, gerekirse elle ayırın.';

async function yoneticiDenetle(db: Db, k: Kullanici): Promise<void> {
  if (!(await kisininRolleri(db, k.id)).some((r) => r.yonetici)) throw yetkiYok(DEVREYE_YALNIZ_YONETICI);
}

export async function devreyeListesi(db: Db, k: Kullanici, g: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined } & Pick<DevreyeListeSorgusu, 'sirala' | 'yon'>): Promise<DevreyeListeCevabi> {
  await yoneticiDenetle(db, k);
  const ara = g.ara === undefined || g.ara === '' ? null : g.ara.toLocaleUpperCase('tr');
  const emirler = (await devreyeEmirleri(db)).filter((e) => ara === null || [e.emir.no, e.emir.smartesNo ?? ''].some((x) => x.toLocaleUpperCase('tr').includes(ara)));
  const satirlar = bellekteSirala(await esitlenecekler(db, emirler), g, {
    emir: (x) => x.emirNo, smartes: (x) => x.smartesNo, fark: (x) => x.fark, gecmis: (x) => x.gecmis, durum: (x) => (x.onayBekliyor ? 2 : x.engel !== null ? 3 : x.kalan ? 1 : 0),
  });
  const c = await sayfaliListe(g, { say: async () => satirlar.length, satirlar: async (d) => satirlar.slice(d.atla, d.atla + d.sinir) });
  const urunler = await malzemeOzetleri(db, c.satirlar.flatMap((x) => (x.malzemeNo === null ? [] : [x.malzemeNo])));
  return { ...c, satirlar: c.satirlar.map(({ malzemeNo, ...x }) => ({ ...x, urunKod: urunler.get(malzemeNo ?? 0)?.kod ?? null, urunAd: urunler.get(malzemeNo ?? 0)?.ad ?? null })) };
}

// Hesaba katılan farklar: verilmezse yazılabilir olanların tamamı. Kişinin yazdığı adet farkı aşamaz: SmartES'in saymadığı parça üretilmiş
// sayılmaz.
function secilenFarklar(f: EmirFarklari, metin: string | undefined): Map<number, number> {
  if (metin === undefined) return new Map([...f.adimlar].flatMap(([id, a]) => (yazilabilir(a) > 0 ? [[id, yazilabilir(a)] as const] : [])));
  const secim = farkSecimi(metin);
  if (secim === null || [...secim].some(([id, adet]) => adet > yazilabilir(f.adimlar.get(id)))) throw dogrulama(DEVREYE_FARK_GECERSIZ, 'farklar');
  return secim;
}

type YazGovdesi = z.output<typeof devreyeYazGovdesi>;
type StokHesabi = Awaited<ReturnType<typeof devreyeStogu>>;
interface Hesap { kayit: DevreyeEmriKaydi; adimlar: DevreyeAdimi[]; farklar: Map<number, number>; engel: string | null; stok: StokHesabi | null; ozet: string }

// Özet yalnız yazılacak olanı taşır: ad, tarih ve eldeki stok değişirse öneri geçerli kalır; adet, miktar ya da kaynak değişirse kalmaz.
function ozetle(h: Omit<Hesap, 'ozet' | 'kayit' | 'farklar'>): string {
  const s = h.stok;
  return createHash('sha256').update(JSON.stringify([
    h.engel, h.adimlar.map((a) => [a.isEmriId, a.smartes, a.core, a.bekleyen, a.secilen, a.engel]),
    s?.girdiler.map((x) => [x.isEmriId, x.malzemeId, x.onerilen, x.adet, x.miktar, x.eksik, x.engel, x.kaynaklar.map((k) => [k.konumId, k.partiId, k.miktar])]) ?? [],
    s?.onler.map((x) => [x.isEmriId, x.oncekiOpNo, x.malzemeId, x.statuId, x.istasyonId, x.yon, x.onerilen, x.adet, x.miktar, x.yetmeyen, x.engel, x.kaynaklar.map((k) => [k.konumId, k.partiId, k.miktar])]) ?? [],
    s === null || s.bitmis === null ? null : [s.bitmis.isEmriId, s.bitmis.onerilen, s.bitmis.adet, s.bitmis.konumId, s.bitmis.istasyonId, s.bitmis.engel],
  ])).digest('hex');
}

async function hesapla(db: Db, kayit: DevreyeEmriKaydi, secim: DevreyeSecimi): Promise<Hesap> {
  const f = (await emirFarklari(db, [kayit])).get(kayit.emir.id)!;
  const farklar = secilenFarklar(f, secim.farklar);
  const girdiler = girdiSecimi(secim.girdiler ?? '');
  const onler = onSecimi(secim.onler ?? '');
  if (girdiler === null || onler === null) throw dogrulama(DEVREYE_SECIM_GECERSIZ, girdiler === null ? 'girdiler' : 'onler');
  const adimlar: DevreyeAdimi[] = kayit.adimlar.map((a) => ({ isEmriId: a.id, opNo: a.opNo, ad: a.ad, ...f.adimlar.get(a.id)!, secilen: farklar.get(a.id) ?? 0 }));
  // Tabanı yazılmamış emirde geçmiş adet eksiktir: eksik veriyle stok hesaplanmaz.
  let stok: StokHesabi | null = null;
  if (!f.tabansiz) {
    const kapanan = new Map((await kapananGirdiler(db, kayit.adimlar.map((a) => a.id))).map((x) => [`${String(x.isEmriId)}:${String(x.malzemeId)}`, x.adet]));
    const zincir = await kopmaZinciri(db, kayit.emir.id);
    const oncekiDusulmeyen = new Map<string, number>();
    for (const x of await dusulmeyenGirdiler(db, [...zincir.adimlar.keys()])) {
      const anahtar = `${String(zincir.adimlar.get(x.isEmriId)!)}:${String(x.malzemeId)}`;
      oncekiDusulmeyen.set(anahtar, (oncekiDusulmeyen.get(anahtar) ?? 0) + x.adet);
    }
    const oncekiGirmeyen = [...(await girmeyenBitmisler(db, zincir.emirler)).values()].reduce((n, x) => n + x, 0);
    stok = await devreyeStogu(db, kayit, {
      farklar, kapanan, oncekiDusulmeyen, girdiler, onler, kapananBitmis: await kapananBitmis(db, kayit.emir.id) + oncekiGirmeyen, bitmis: bitmisSecimi(secim.bitmis ?? ''),
    } satisfies DevreyeSatirSecimi & { farklar: Map<number, number> });
  }
  const ortak = { adimlar, engel: f.tabansiz ? TABAN_YOK : stok?.neden ?? null, stok };
  return { ...ortak, kayit, farklar, ozet: ozetle(ortak) };
}

export async function devreyeOnizlemesi(db: Db, k: Kullanici, uretimEmriId: number, secim: DevreyeSecimi): Promise<DevreyeOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = (await devreyeEmirleri(db, [uretimEmriId]))[0];
  if (kayit === undefined) throw bulunamadi(DEVREYE_EMIR_YOK);
  const istek = await bekleyenIstek(db, uretimEmriId);
  const istekli = istek === null ? null : await istekHesabi(db, kayit, istek);
  const { adimlar, engel, stok: h, ozet } = istekli?.h ?? await hesapla(db, kayit, secim);
  const ret = istek === null ? await sonRet(db, uretimEmriId) : null;
  const kisiler = await kisiAdlari(db, [...(istek === null ? [] : [istek.hazirlayanId]), ...(ret === null ? [] : [ret.kisiId])]);
  const urun = kayit.emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [kayit.emir.malzemeNo])).get(kayit.emir.malzemeNo);
  const adim = (id: number) => { const a = kayit.adimlar.find((x) => x.id === id)!; return { opNo: a.opNo, adimAd: a.ad }; };
  return {
    uretimEmriId, emirNo: kayit.emir.no, smartesNo: kayit.emir.smartesNo, urunKod: urun?.kod ?? null, urunAd: urun?.ad ?? null, adet: kayit.emir.adet, adimlar, engel, ozet,
    girdiler: h?.girdiler.map((x) => ({ ...x, ...adim(x.isEmriId) })) ?? [], araParcalar: h?.onler.map((x) => ({ ...x, ...adim(x.isEmriId) })) ?? [],
    bitmis: h === null || h.bitmis === null ? null
      : { ...h.bitmis, ...adim(h.bitmis.isEmriId), kod: urun?.kod ?? null, ad: urun?.ad ?? null, birim: urun?.birim ?? null },
    ikinciOnay: await ikinciOnayGerekli(db),
    istek: istek === null ? null : {
      id: istek.id, zaman: istek.zaman, hazirlayanAd: kisiler.get(istek.hazirlayanId) ?? null, benim: istek.hazirlayanId === k.id, gerekce: istek.gerekce,
      hammadde: istek.hammadde, bitmisKarari: istek.bitmisKarari, engel: istekli!.engel,
    },
    sonRet: ret === null ? null : { zaman: ret.zaman, kisiAd: kisiler.get(ret.kisiId) ?? null, neden: ret.neden },
  };
}

type Cevaplar = Pick<YazGovdesi, 'hammadde' | 'bitmisKarari'>;
// Hesabın yazılacak satırları; girmeyen bitmiş parça ve düşülmeyen hammadde de karara bağlandığı için satırdır.
function yazilacaklar(h: Hesap, cevap: Cevaplar) {
  const girdiler = (h.stok?.girdiler ?? []).filter((x) => x.engel === null && x.adet > 0);
  const onler = (h.stok?.onler ?? []).filter((x) => x.engel === null && x.adet !== null && x.adet > 0);
  const bitmis = h.stok?.bitmis != null && h.stok.bitmis.engel === null && h.stok.bitmis.adet > 0 ? h.stok.bitmis : null;
  const farklar = new Map([...h.farklar].filter(([, adet]) => adet > 0));
  const giren = cevap.bitmisKarari === 'gir' ? bitmis : null;
  const satirlar: DevreyeSatiri[] = [
    ...[...farklar].map(([isEmriId, adet]) => ({ tur: 'fark' as const, isEmriId, malzemeId: null, oncekiOpNo: null, adet, onerilen: h.adimlar.find((a) => a.isEmriId === isEmriId)!.fark, miktar: null, konumId: null })),
    ...girdiler.map((x) => ({ tur: 'girdi' as const, isEmriId: x.isEmriId, malzemeId: x.malzemeId, oncekiOpNo: null, adet: x.adet, onerilen: x.onerilen, miktar: x.miktar, konumId: null })),
    ...onler.map((x) => ({ tur: x.yon, isEmriId: x.isEmriId, malzemeId: x.malzemeId, oncekiOpNo: x.oncekiOpNo, adet: x.adet!, onerilen: x.onerilen, miktar: x.miktar, konumId: null })),
    ...(bitmis === null ? [] : [{ tur: 'bitmis' as const, isEmriId: bitmis.isEmriId, malzemeId: bitmis.malzemeId, oncekiOpNo: null, adet: bitmis.adet, onerilen: bitmis.onerilen, miktar: bitmis.miktar, konumId: giren?.konumId ?? null }]),
  ];
  return { farklar, girdiler, onler, bitmis, giren, dusulen: cevap.hammadde === 'dus' ? girdiler : [], satirlar };
}
type Yazilacaklar = ReturnType<typeof yazilacaklar>;

// Yazılamayacak seçimi reddeder: boş, cevaplanmamış ya da stokta karşılığı olmayan.
function yazilabilirligiDenetle({ kayit }: Hesap, y: Yazilacaklar, cevap: Cevaplar): void {
  if (y.satirlar.length === 0) throw dogrulama(DEVREYE_BOS);
  if (y.girdiler.length > 0 && cevap.hammadde === null) throw dogrulama(DEVREYE_HAMMADDE_SEC, 'hammadde');
  if (y.bitmis !== null && cevap.bitmisKarari === null) throw dogrulama(DEVREYE_BITMIS_SEC, 'bitmisKarari');
  const op = new Map(kayit.adimlar.map((a) => [a.id, a.opNo]));
  for (const x of y.dusulen) if (x.eksik !== null) throw cakisma(yetmeyenIletisi({ opNo: op.get(x.isEmriId)!, ad: x.kod ?? x.ad ?? 'hammadde', eksik: x.eksik, birim: x.birim }));
  for (const x of y.onler) if (x.yetmeyen !== null) throw cakisma(yetmeyenIletisi({ opNo: op.get(x.isEmriId)!, ad: x.statuAd ?? x.kod ?? x.ad ?? 'ara parça', eksik: x.yetmeyen, birim: x.birim }));
}

export interface DevreyeYazimi { id: number; emirNo: string; satirSayisi: number }
async function hesabiYaz(db: Db, h: Hesap, y: Yazilacaklar, g: Cevaplar & { kisiId: number; gerekce: string }): Promise<DevreyeYazimi> {
  const { kayit } = h;
  const uretimEmriId = kayit.emir.id;
  // Yazılmayan sayım farkı burada sayılmaz: liste onu her açılışta kendisi hesaplar.
  const kalan = (h.stok?.girdiler ?? []).some((x) => x.engel === null && x.adet < x.onerilen)
    || (h.stok?.onler ?? []).some((x) => x.engel === null && x.onerilen !== null && (x.adet ?? 0) < x.onerilen)
    || (h.stok?.bitmis != null && h.stok.bitmis.engel === null && h.stok.bitmis.adet < h.stok.bitmis.onerilen);
  const id = await devreyeAlmaYaz(db, {
    uretimEmriId, kisiId: g.kisiId, gerekce: g.gerekce, hammadde: y.girdiler.length > 0 ? g.hammadde : null, bitmisKarari: y.bitmis === null ? null : g.bitmisKarari, kalan,
    gecmisAdet: gecmisToplami(kayit) + [...y.farklar.values()].reduce((n, x) => n + x, 0), satirlar: y.satirlar,
  });
  await devreyeFarkYaz(db, { uretimEmriId, kisiId: g.kisiId, farklar: y.farklar });
  await devreyeStoguYaz(db, { uretimEmriId, devreyeAlmaId: id, kisiId: g.kisiId, girdiler: y.dusulen, onler: y.onler, bitmis: y.giren });
  return { id, emirNo: kayit.emir.no, satirSayisi: y.satirlar.length };
}

// Emir kilitlenir ve kişinin gördüğü önizleme yeniden hesaplanır: ikinci yazan ilkinin yazdığını görür, arada sayı ya da stok değiştiyse
// reddedilir. Bekleyen istek varken emre ikinci bir yazma ya da istek açılmaz.
async function gorulenHesap(db: Db, uretimEmriId: number, g: YazGovdesi): Promise<{ h: Hesap; y: Yazilacaklar }> {
  const kayit = await devreyeEmriKilitle(db, uretimEmriId);
  if (kayit === null) throw cakisma(DEVREYE_EMIR_YOK);
  if ((await bekleyenIstek(db, uretimEmriId)) !== null) throw cakisma(DEVREYE_ISTEK_VAR);
  const h = await hesapla(db, kayit, g).catch((hata: unknown) => {
    // Önizlemede geçen seçim artık öneriyi aşıyorsa sebep arada yazılandır: seçim hatası değil, değişen liste.
    if (hata instanceof UygulamaHatasi && hata.kod === 'DOGRULAMA') throw cakisma(DEVREYE_DEGISTI);
    throw hata;
  });
  if (h.ozet !== g.ozet) throw cakisma(DEVREYE_DEGISTI);
  const y = yazilacaklar(h, g);
  yazilabilirligiDenetle(h, y, g);
  return { h, y };
}
const ikinciOnayGerekli = async (db: Db): Promise<boolean> => (await sistemAyariOku(db, 'smartes.devreye-dort-goz')) === true;

export async function devreyeYaz(db: Db, k: Kullanici, uretimEmriId: number, g: YazGovdesi): Promise<DevreyeYazimi> {
  await yoneticiDenetle(db, k);
  const { h, y } = await gorulenHesap(db, uretimEmriId, g);
  if (await ikinciOnayGerekli(db)) throw cakisma(DEVREYE_ONAY_GEREKLI);
  return hesabiYaz(db, h, y, { ...g, kisiId: k.id });
}

// ---- İkinci kişi onayı --------------------------------------------------------------------------------------------------------------
// Yazılacakların parmak izi, hazırlandığı andaki son devreye almayla: arada o geri alınırsa aynı satırlar başka bir şeyi yazar.
const yazilacakOzeti = async (db: Db, uretimEmriId: number, y: Yazilacaklar): Promise<string> => createHash('sha256').update(satirMetni((await sonAlma(db, uretimEmriId))?.id ?? null, y.satirlar)).digest('hex');

// İsteğin güncel sayılarla hesabı. engel: istek şu hâliyle onaylanamaz; o zaman da ekran emrin durumunu gösterebilsin diye hesap döner.
async function istekHesabi(db: Db, kayit: DevreyeEmriKaydi, istek: BekleyenIstek): Promise<{ h: Hesap; y: Yazilacaklar; engel: string | null }> {
  const secili = await hesapla(db, kayit, istek).catch((hata: unknown) => {
    if (hata instanceof UygulamaHatasi && hata.kod === 'DOGRULAMA') return null;
    throw hata;
  });
  const h = secili ?? await hesapla(db, kayit, {});
  const y = yazilacaklar(h, istek);
  if (secili !== null && h.engel === null && (await yazilacakOzeti(db, kayit.emir.id, y)) === istek.satirOzeti) return { h, y, engel: null };
  // SmartES okuması sürerken fark kısa süre hesaplanamaz; bu, isteğin eskidiği anlamına gelmez.
  const secilenler = farkSecimi(istek.farklar) ?? new Map<number, number>();
  const okuma = h.adimlar.find((a) => (secilenler.get(a.isEmriId) ?? 0) > 0 && a.engel !== null && a.engel !== CORE_FAZLA)?.engel;
  return { h, y, engel: h.engel ?? okuma ?? DEVREYE_ISTEK_ESKI };
}

export async function devreyeIstegiGonder(db: Db, k: Kullanici, uretimEmriId: number, g: YazGovdesi): Promise<DevreyeYazimi> {
  await yoneticiDenetle(db, k);
  const { h, y } = await gorulenHesap(db, uretimEmriId, g);
  if (!(await ikinciOnayGerekli(db))) throw cakisma(DEVREYE_ONAY_KAPALI);
  const id = await devreyeIstegiYaz(db, { ...g, uretimEmriId, kisiId: k.id, satirOzeti: await yazilacakOzeti(db, uretimEmriId, y) });
  return { id, emirNo: h.kayit.emir.no, satirSayisi: y.satirlar.length };
}

// 5046: isteğin sonucu hazırlayana; geri çekme karar değildir.
async function istekSonucunuBildir(db: Db, k: Kullanici, uretimEmriId: number, istek: Pick<BekleyenIstek, 'id' | 'hazirlayanId'>, sonuc: 'onaylandi' | 'reddedildi', neden: string | null): Promise<void> {
  const no = (await devreyeEmirleri(db, [uretimEmriId]))[0]?.emir.no ?? null;
  await bildirimGonder(db, {
    tur: `smartes.devreye-${sonuc}`, kayitNo: no, baslik: `Devreye alma isteğin ${sonuc === 'onaylandi' ? 'onaylandı' : 'reddedildi'}${no === null ? '' : `: ${no}`}`,
    metin: kararMetni(null, neden), yol: `/smartes/devreye-alma/${uretimEmriId}`, kaynakKimlik: String(istek.id), kisiler: [istek.hazirlayanId], haric: k.id,
  });
}

// İstek açıldığı kurala bağlıdır: ayar sonradan kapansa da hazırlayan kendi isteğini onaylayamaz.
export async function devreyeIstegiOnayla(db: Db, k: Kullanici, uretimEmriId: number, istekId: number, g: { ozet: string }): Promise<DevreyeYazimi & { hazirlayanId: number }> {
  await yoneticiDenetle(db, k);
  const kayit = await devreyeEmriKilitle(db, uretimEmriId);
  if (kayit === null) throw cakisma(DEVREYE_EMIR_YOK);
  const istek = await bekleyenIstek(db, uretimEmriId, true);
  if (istek === null || istek.id !== istekId) throw cakisma(DEVREYE_ISTEK_KAPANDI);
  if (istek.hazirlayanId === k.id) throw yetkiYok(DEVREYE_KENDI_ISTEGI);
  const { h, y, engel } = await istekHesabi(db, kayit, istek);
  if (engel !== null) throw cakisma(engel);
  if (h.ozet !== g.ozet) throw cakisma(DEVREYE_DEGISTI);
  yazilabilirligiDenetle(h, y, istek);
  const r = await hesabiYaz(db, h, y, { ...istek, kisiId: k.id });
  await devreyeIstegiKapat(db, { id: istekId, durum: 'onaylandi', kisiId: k.id, not: null, devreyeAlmaId: r.id });
  await istekSonucunuBildir(db, k, uretimEmriId, istek, 'onaylandi', null);
  return { ...r, hazirlayanId: istek.hazirlayanId };
}

// Reddetmek ve geri çekmek emri kilitlemez ve emir kapanmış olsa da yapılır; hiçbir sayım ve stok yazılmaz.
export async function devreyeIstegiBirak(db: Db, k: Kullanici, uretimEmriId: number, istekId: number, neden: string | null): Promise<{ id: number; hazirlayanId: number }> {
  await yoneticiDenetle(db, k);
  const istek = await bekleyenIstek(db, uretimEmriId, true);
  if (istek === null || istek.id !== istekId) throw cakisma(DEVREYE_ISTEK_KAPANDI);
  if ((istek.hazirlayanId === k.id) !== (neden === null)) throw yetkiYok(neden === null ? DEVREYE_BASKASININ_ISTEGI : DEVREYE_KENDI_ISTEGI);
  await devreyeIstegiKapat(db, { id: istekId, durum: neden === null ? 'geri_cekildi' : 'reddedildi', kisiId: k.id, not: neden, devreyeAlmaId: null });
  if (neden !== null) await istekSonucunuBildir(db, k, uretimEmriId, istek, 'reddedildi', neden);
  return { id: istekId, hazirlayanId: istek.hazirlayanId };
}

// ---- Geri alma ---------------------------------------------------------------------------------------------------------------------
const farklariOf = (a: DevreyeKaydiHam): Map<number, number> => new Map(a.satirlar.flatMap((x) => (x.tur === 'fark' ? [[x.isEmriId, x.adet] as const] : [])));
const sonAlma = async (db: Db, uretimEmriId: number): Promise<DevreyeKaydiHam | undefined> => (await devreyeKayitlari(db, uretimEmriId)).find((x) => x.geriAlma === null);

// Geri alma penceresi: ne durdurur, neye dikkat edilir. Hiçbir şey yazmaz.
export async function devreyeGeriAlmaOnizle(db: Db, k: Kullanici, uretimEmriId: number): Promise<DevreyeGeriAlmaOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = (await devreyeEmirleri(db, [uretimEmriId]))[0];
  if (kayit === undefined) throw cakisma(DEVREYE_GERI_ALINAMAZ);
  const alma = await sonAlma(db, uretimEmriId);
  if (alma === undefined) throw bulunamadi(DEVREYE_GERI_ALINACAK_YOK);
  const fark = await devreyeFarkGeriAlmaHesabi(db, { uretimEmriId, farklar: farklariOf(alma) });
  const stok = await devreyeStokGeriAlmaHesabi(db, { devreyeAlmaId: alma.id, almaZamani: alma.zaman });
  return {
    devreyeAlmaId: alma.id, emirNo: kayit.emir.no, engeller: [...fark.engeller, ...stok.engeller], uyarilar: [...stok.uyarilar, ...(stok.rezerveBilinmiyor ? [REZERVE_BILINMIYOR] : []), ...fark.uyarilar], sayilanlar: stok.sayilanlar,
  };
}

// Emrin son devreye almasının yazdığı her şey tek işlemde geri alınır; biri geri alınamazsa hiçbiri yazılmaz. Alma kaydı durur, karara
// bağladığı adetler yeniden önerilir.
export async function devreyeGeriAl(db: Db, k: Kullanici, uretimEmriId: number, g: DevreyeGeriAlGovdesi): Promise<{ id: number; emirNo: string }> {
  await yoneticiDenetle(db, k);
  const kayit = await devreyeEmriKilitle(db, uretimEmriId);
  if (kayit === null) throw cakisma(DEVREYE_GERI_ALINAMAZ);
  const alma = await sonAlma(db, uretimEmriId);
  if (alma === undefined || alma.id !== g.devreyeAlmaId) throw cakisma(DEVREYE_SON_DEGIL);
  const farklar = farklariOf(alma);
  const { engeller } = await devreyeFarkGeriAlmaHesabi(db, { uretimEmriId, farklar });
  if (engeller[0] !== undefined) throw cakisma(engeller[0]);
  const { sayilanlar } = await devreyeStokGeriAlmaHesabi(db, { devreyeAlmaId: alma.id, almaZamani: alma.zaman });
  if (sayilanlar.length > 0 && !g.sayimOnayi) throw dogrulama(DEVREYE_SAYIM_ONAYI, 'sayimOnayi');
  await devreyeGeriAlmaYaz(db, { devreyeAlmaId: alma.id, kisiId: k.id, gerekce: g.gerekce });
  await devreyeFarkGeriAl(db, { uretimEmriId, kisiId: k.id, farklar });
  await devreyeStogunuGeriAl(db, { devreyeAlmaId: alma.id, uretimEmriId, almaZamani: alma.zaman, kisiId: k.id, aciklama: `Devreye alma geri alındı · emir ${kayit.emir.no}` });
  return { id: alma.id, emirNo: kayit.emir.no };
}

const BEKLEME_METNI: Record<string, string> = {
  'kisi-eslenmedi': 'SmartES kullanıcısı CORE kişisine eşlenmedi.', 'fire-eslenmedi': 'Fire adı eşlenmedi.', 'eksi-fark': 'SmartES sayacı düştü; onay bekliyor.',
  'bag-oncesi': 'SmartES kaydı eşlenmeden önce sayılmış; kişi alınca yazılır.',
  'terminal-isi': 'Aynı parçalar terminalde de sayılmış olabilir; onay bekliyor.',
};
const NEDENSIZ = 'Sırada; kendiliğinden yeniden denenecek.';

// Emrin yazılamamış SmartES sayımları hemen yeniden denenir. Devreye almadan ayrı işlemdir: yazılamayan sayım onu geri çevirmez.
export async function devreyeSayimlariDene(db: Db, k: Kullanici, uretimEmriId: number, zaman: Date): Promise<DevreyeSayimCevabi> {
  await yoneticiDenetle(db, k);
  const kayit = (await devreyeEmirleri(db, [uretimEmriId]))[0];
  if (kayit === undefined) throw bulunamadi(DEVREYE_EMIR_YOK);
  const kaynaklar = await dogrudanKaynaklari(db, await emrinDurumSatirlari(db, kayit.adimlar.map((a) => a.id)));
  const once = await acikSayimlar(db, kaynaklar);
  if (once.length === 0) return { toplam: 0, yazilan: 0, bekleyen: 0, nedenler: [] };
  await sayimlariYaz(db, zaman, { yeniden: true, kaynaklar });
  const denenen = new Set(once.map((x) => x.id));
  const kalan = (await acikSayimlar(db, kaynaklar)).filter((x) => denenen.has(x.id));
  const nedenler = new Map<string, number>();
  for (const x of kalan) {
    const neden = x.hata ?? (x.bekleme === null ? NEDENSIZ : BEKLEME_METNI[x.bekleme] ?? NEDENSIZ);
    nedenler.set(neden, (nedenler.get(neden) ?? 0) + 1);
  }
  return { toplam: once.length, yazilan: once.length - kalan.length, bekleyen: kalan.length, nedenler: [...nedenler].map(([neden, sayi]) => ({ neden, sayi })) };
}

// Emrin devreye alma izi: kim, ne zaman, hangi gerekçeyle, ne yazdı. Emri okuyan görür.
export async function devreyeIzi(db: Db, uretimEmriId: number): Promise<DevreyeKayitlariCevabi> {
  const kayitlar = await devreyeKayitlari(db, uretimEmriId);
  if (kayitlar.length === 0) return { kayitlar: [] };
  const hepsi = kayitlar.flatMap((x) => x.satirlar);
  const adimlar = await isEmriPlanBilgileri(db, [...new Set(hepsi.map((x) => x.isEmriId))]);
  const malzemeler = await malzemeOzetleri(db, [...new Set(hepsi.flatMap((x) => (x.malzemeId === null ? [] : [x.malzemeId])))]);
  const kisiler = await kisiAdlari(db, [...new Set(kayitlar.flatMap((x) => [x.kisiId, ...(x.hazirlayanId === null ? [] : [x.hazirlayanId]), ...(x.geriAlma === null ? [] : [x.geriAlma.kisiId])]))]);
  return { kayitlar: kayitlar.map((x) => ({
    id: x.id, zaman: x.zaman, kisiAd: kisiler.get(x.kisiId) ?? null,
    onayli: x.hazirlayanId !== null, hazirlayanAd: kisiler.get(x.hazirlayanId ?? 0) ?? null, gerekce: x.gerekce, hammadde: x.hammadde, bitmisKarari: x.bitmisKarari,
    geriAlma: x.geriAlma === null ? null : { zaman: x.geriAlma.zaman, kisiAd: kisiler.get(x.geriAlma.kisiId) ?? null, gerekce: x.geriAlma.gerekce },
    satirlar: x.satirlar.map((y) => {
      const m = malzemeler.get(y.malzemeId ?? 0);
      return { tur: y.tur, opNo: adimlar.get(y.isEmriId)!.opNo, oncekiOpNo: y.oncekiOpNo, adet: y.adet, miktar: y.miktar === null ? null : String(Number(y.miktar)), malzeme: m?.kod ?? m?.ad ?? null, birim: m?.birim ?? null };
    }),
  })) };
}
