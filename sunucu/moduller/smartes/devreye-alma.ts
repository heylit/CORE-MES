import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  DevreyeAdimi, DevreyeKayitlariCevabi, DevreyeListeCevabi, DevreyeListeSatiri, DevreyeOnizlemesi, DevreyeSayimCevabi, DevreyeSecimi, devreyeYazGovdesi,
} from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import type { z } from 'zod';
import { kisiAdlari, kisininRolleri } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import {
  adimSaglamlari, devreyeEmirleri, devreyeEmriKilitle, devreyeFarkYaz, devreyeStoguYaz, devreyeStogu, isEmriPlanBilgileri, type DevreyeEmriKaydi, type DevreyeSatirSecimi,
} from '../uretim-emirleri/disari.ts';
import { farkSecimi, girdiSecimi, onSecimi, sayimFarki, TABAN_YOK, yetmeyenIletisi } from './devreye-alma-kurallar.ts';
import { sayimlariYaz } from './servis.ts';
import { dogrudanKaynaklari } from './sorgular.ts';
import {
  acikSayimlar, type DevreyeAynaSatiri, devreyeAlmaYaz, devreyeAynasi, devreyeBekleyenleri, devreyeKayitlari, type DevreyeSatiri, emrinDurumSatirlari, kapananGirdiler, sonDevreyeAlmalar,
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

async function yoneticiDenetle(db: Db, k: Kullanici): Promise<void> {
  if (!(await kisininRolleri(db, k.id)).some((r) => r.yonetici)) throw yetkiYok(DEVREYE_YALNIZ_YONETICI);
}

interface AdimFarki { smartes: number | null; core: number; bekleyen: number; reddedilen: number; fark: number | null; engel: string | null }
interface EmirFarklari { tabansiz: boolean; adimlar: Map<number, AdimFarki> }

// Emirlerin adım farkları; sorgu sayısı emir sayısıyla büyümez.
async function emirFarklari(db: Db, emirler: readonly DevreyeEmriKaydi[]): Promise<Map<number, EmirFarklari>> {
  const idler = emirler.flatMap((e) => e.adimlar.map((a) => a.id));
  const ayna = new Map<number, DevreyeAynaSatiri>((await devreyeAynasi(db, idler)).map((x) => [x.isEmriId, x]));
  const core = await adimSaglamlari(db, idler);
  const bekleyenler = await devreyeBekleyenleri(db, idler);
  return new Map(emirler.map((e) => {
    const tabansiz = e.adimlar.some((a) => ayna.get(a.id)?.tabanli === false);
    return [e.emir.id, { tabansiz, adimlar: new Map(e.adimlar.map((a) => {
      const x = ayna.get(a.id);
      const b = bekleyenler.get(a.id) ?? { bekleyen: 0, reddedilen: 0 };
      const ortak = { smartes: x?.uretilen ?? null, core: core.get(a.id) ?? 0, ...b };
      const f = sayimFarki({ ...ortak, gecmisBitti: x?.gecmisBitti ?? false, gecmisHata: x?.gecmisHata ?? null, sayimGuncel: x?.sayimGuncel ?? false });
      // Açılıştan önceki adedi SmartES alımı yazacaktır; fark şimdi yazılırsa aynı adet iki kez sayılır.
      return [a.id, { ...ortak, ...f, engel: tabansiz && f.fark !== null && f.fark !== 0 ? TABAN_YOK : f.engel }];
    })) }];
  }));
}

const gecmisToplami = (e: DevreyeEmriKaydi): number => [...e.gecmis.values()].reduce((n, x) => n + x.saglam + x.hurda, 0);
const yazilabilir = (a: AdimFarki | undefined): number => (a === undefined || a.engel !== null || a.fark === null || a.fark <= 0 ? 0 : a.fark);

// Eşitlenecek şeyi olan emirler: yazılabilir ya da engelli sayım farkı, ya da girdisi düşülmemiş geçmiş adedi olan. Stok planı kurulmaz.
export async function devreyeListesi(db: Db, k: Kullanici, g: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined }): Promise<DevreyeListeCevabi> {
  await yoneticiDenetle(db, k);
  const ara = g.ara === undefined || g.ara === '' ? null : g.ara.toLocaleUpperCase('tr');
  const emirler = (await devreyeEmirleri(db)).filter((e) => ara === null || [e.emir.no, e.emir.smartesNo ?? ''].some((x) => x.toLocaleUpperCase('tr').includes(ara)));
  const farklar = await emirFarklari(db, emirler);
  const almalar = await sonDevreyeAlmalar(db, emirler.map((e) => e.emir.id));
  const kapananlar = new Map<number, number>();
  for (const x of await kapananGirdiler(db, emirler.flatMap((e) => (almalar.has(e.emir.id) ? e.adimlar.map((a) => a.id) : [])))) kapananlar.set(x.isEmriId, Math.max(kapananlar.get(x.isEmriId) ?? 0, x.adet));
  const satirlar = emirler.flatMap((e): (Omit<DevreyeListeSatiri, 'urunKod' | 'urunAd'> & { malzemeNo: number | null })[] => {
    const f = farklar.get(e.emir.id)!;
    const adimlar = [...f.adimlar.values()];
    const fark = adimlar.reduce((n, a) => n + yazilabilir(a), 0);
    // Devreye alınmış emir, önerisi eksik bırakıldıysa ya da geçmiş adedi sonradan değiştiyse yeniden listelenir.
    const alma = almalar.get(e.emir.id);
    const kalan = alma !== undefined && (alma.kalan || alma.gecmisAdet !== gecmisToplami(e));
    const enCok = (sayilar: number[]): number => Math.max(0, ...sayilar);
    const gecmis = alma === undefined || kalan ? enCok([enCok([...e.gecmis.values()].map((x) => x.saglam + x.hurda)) - enCok(e.adimlar.map((a) => kapananlar.get(a.id) ?? 0))]) : 0;
    const engel = f.tabansiz ? TABAN_YOK : adimlar.find((a) => a.engel !== null)?.engel ?? null;
    if (fark === 0 && gecmis === 0 && !kalan && engel === null) return [];
    return [{ uretimEmriId: e.emir.id, emirNo: e.emir.no, smartesNo: e.emir.smartesNo, malzemeNo: e.emir.malzemeNo, fark, gecmis, kalan, engel }];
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
    stok = await devreyeStogu(db, kayit, { farklar, kapanan, girdiler, onler } satisfies DevreyeSatirSecimi & { farklar: Map<number, number> });
  }
  const ortak = { adimlar, engel: f.tabansiz ? TABAN_YOK : stok?.neden ?? null, stok };
  return { ...ortak, kayit, farklar, ozet: ozetle(ortak) };
}

export async function devreyeOnizlemesi(db: Db, k: Kullanici, uretimEmriId: number, secim: DevreyeSecimi): Promise<DevreyeOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = (await devreyeEmirleri(db, [uretimEmriId]))[0];
  if (kayit === undefined) throw bulunamadi(DEVREYE_EMIR_YOK);
  const { adimlar, engel, stok: h, ozet } = await hesapla(db, kayit, secim);
  const urun = kayit.emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [kayit.emir.malzemeNo])).get(kayit.emir.malzemeNo);
  const adim = (id: number) => { const a = kayit.adimlar.find((x) => x.id === id)!; return { opNo: a.opNo, adimAd: a.ad }; };
  return {
    uretimEmriId, emirNo: kayit.emir.no, smartesNo: kayit.emir.smartesNo, urunKod: urun?.kod ?? null, urunAd: urun?.ad ?? null, adet: kayit.emir.adet, adimlar, engel, ozet,
    girdiler: h?.girdiler.map((x) => ({ ...x, ...adim(x.isEmriId) })) ?? [], araParcalar: h?.onler.map((x) => ({ ...x, ...adim(x.isEmriId) })) ?? [],
    bitmis: h === null || h.bitmis === null || kayit.emir.malzemeNo === null ? null
      : { ...h.bitmis, ...adim(h.bitmis.isEmriId), malzemeId: kayit.emir.malzemeNo, kod: urun?.kod ?? null, ad: urun?.ad ?? null, birim: urun?.birim ?? null },
  };
}

// Kişinin gördüğü önizlemenin tek işlemde yazımı. Emir kilitlenir ve hesap yeniden yapılır: ikinci onaylayan ilkinin yazdığını görür, arada
// sayı ya da stok değiştiyse hiçbir şey yazılmaz.
export async function devreyeYaz(db: Db, k: Kullanici, uretimEmriId: number, g: YazGovdesi): Promise<{ id: number; emirNo: string; satirSayisi: number }> {
  await yoneticiDenetle(db, k);
  const kayit = await devreyeEmriKilitle(db, uretimEmriId);
  if (kayit === null) throw cakisma(DEVREYE_EMIR_YOK);
  const h = await hesapla(db, kayit, g).catch((hata: unknown) => {
    // Önizlemede geçen seçim artık öneriyi aşıyorsa sebep arada yazılandır: seçim hatası değil, değişen liste.
    if (hata instanceof UygulamaHatasi && hata.kod === 'DOGRULAMA') throw cakisma(DEVREYE_DEGISTI);
    throw hata;
  });
  if (h.ozet !== g.ozet) throw cakisma(DEVREYE_DEGISTI);
  const girdiler = (h.stok?.girdiler ?? []).filter((x) => x.engel === null && x.adet > 0);
  const onler = (h.stok?.onler ?? []).filter((x) => x.engel === null && x.adet !== null && x.adet > 0);
  const farklar = new Map([...h.farklar].filter(([, adet]) => adet > 0));
  if (farklar.size + girdiler.length + onler.length === 0) throw dogrulama(DEVREYE_BOS);
  if (girdiler.length > 0 && g.hammadde === null) throw dogrulama(DEVREYE_HAMMADDE_SEC, 'hammadde');
  const dusulen = g.hammadde === 'dus' ? girdiler : [];
  const op = new Map(kayit.adimlar.map((a) => [a.id, a.opNo]));
  for (const x of dusulen) if (x.eksik !== null) throw cakisma(yetmeyenIletisi({ opNo: op.get(x.isEmriId)!, ad: x.kod ?? x.ad ?? 'hammadde', eksik: x.eksik, birim: x.birim }));
  for (const x of onler) if (x.yetmeyen !== null) throw cakisma(yetmeyenIletisi({ opNo: op.get(x.isEmriId)!, ad: x.statuAd ?? x.kod ?? x.ad ?? 'ara parça', eksik: x.yetmeyen, birim: x.birim }));

  const satirlar: DevreyeSatiri[] = [
    ...[...farklar].map(([isEmriId, adet]) => ({ tur: 'fark' as const, isEmriId, malzemeId: null, oncekiOpNo: null, adet, onerilen: h.adimlar.find((a) => a.isEmriId === isEmriId)!.fark, miktar: null })),
    ...girdiler.map((x) => ({ tur: 'girdi' as const, isEmriId: x.isEmriId, malzemeId: x.malzemeId, oncekiOpNo: null, adet: x.adet, onerilen: x.onerilen, miktar: x.miktar })),
    ...onler.map((x) => ({ tur: x.yon, isEmriId: x.isEmriId, malzemeId: x.malzemeId, oncekiOpNo: x.oncekiOpNo, adet: x.adet!, onerilen: x.onerilen, miktar: x.miktar })),
  ];
  // Yazılmayan sayım farkı burada sayılmaz: liste onu her açılışta kendisi hesaplar.
  const kalan = (h.stok?.girdiler ?? []).some((x) => x.engel === null && x.adet < x.onerilen)
    || (h.stok?.onler ?? []).some((x) => x.engel === null && x.onerilen !== null && (x.adet ?? 0) < x.onerilen);
  const id = await devreyeAlmaYaz(db, {
    uretimEmriId, kisiId: k.id, gerekce: g.gerekce, hammadde: girdiler.length > 0 ? g.hammadde : null, kalan,
    gecmisAdet: gecmisToplami(kayit) + [...farklar.values()].reduce((n, x) => n + x, 0), satirlar,
  });
  await devreyeFarkYaz(db, { uretimEmriId, kisiId: k.id, farklar });
  await devreyeStoguYaz(db, { uretimEmriId, devreyeAlmaId: id, kisiId: k.id, girdiler: dusulen, onler });
  return { id, emirNo: kayit.emir.no, satirSayisi: satirlar.length };
}

const BEKLEME_METNI: Record<string, string> = {
  'kisi-eslenmedi': 'SmartES kullanıcısı CORE kişisine eşlenmedi.', 'fire-eslenmedi': 'Fire adı eşlenmedi.', 'eksi-fark': 'SmartES sayacı düştü; onay bekliyor.',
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
  const kisiler = await kisiAdlari(db, [...new Set(kayitlar.map((x) => x.kisiId))]);
  return { kayitlar: kayitlar.map((x) => ({
    id: x.id, zaman: x.zaman, kisiAd: kisiler.get(x.kisiId) ?? null, gerekce: x.gerekce, hammadde: x.hammadde,
    satirlar: x.satirlar.map((y) => {
      const m = malzemeler.get(y.malzemeId ?? 0);
      return { tur: y.tur, opNo: adimlar.get(y.isEmriId)!.opNo, oncekiOpNo: y.oncekiOpNo, adet: y.adet, miktar: y.miktar === null ? null : String(Number(y.miktar)), malzeme: m?.kod ?? m?.ad ?? null, birim: m?.birim ?? null };
    }),
  })) };
}
