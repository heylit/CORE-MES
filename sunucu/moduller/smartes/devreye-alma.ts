import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DevreyeAdimi, DevreyeListeCevabi, DevreyeListeSatiri, DevreyeOnizlemesi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { kisininRolleri } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { adimSaglamlari, devreyeEmirleri, devreyeStogu, type DevreyeEmriKaydi } from '../uretim-emirleri/disari.ts';
import { farkSecimi, sayimFarki, TABAN_YOK } from './devreye-alma-kurallar.ts';
import { type DevreyeAynaSatiri, devreyeAynasi, devreyeBekleyenleri } from './sorgular/devreye-alma/sorgular.ts';

// 4760: SmartES'te ilerlemiş emrin CORE'a eşitlenmesi; önizleme. Yalnız CORE'daki izleri okur: SmartES'e istek atmaz, hiçbir şey yazmaz.
export const DEVREYE_YALNIZ_YONETICI = 'Devreye almayı yalnız yönetici yapar.';
export const DEVREYE_EMIR_YOK = 'Emir devreye alınamaz: SmartES’ten alınmış, açık bir emir olmalı.';
export const DEVREYE_FARK_GECERSIZ = 'Seçilen sayım farkı bu emirde yazılamaz; sayfayı yenileyin.';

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
  return new Map(emirler.map((e) => [e.emir.id, {
    tabansiz: e.adimlar.some((a) => ayna.get(a.id)?.tabanli === false),
    adimlar: new Map(e.adimlar.map((a) => {
      const x = ayna.get(a.id);
      const b = bekleyenler.get(a.id) ?? { bekleyen: 0, reddedilen: 0 };
      const ortak = { smartes: x?.uretilen ?? null, core: core.get(a.id) ?? 0, ...b };
      return [a.id, { ...ortak, ...sayimFarki({ ...ortak, gecmisBitti: x?.gecmisBitti ?? false, gecmisHata: x?.gecmisHata ?? null, sayimGuncel: x?.sayimGuncel ?? false }) }];
    })),
  }]));
}

const yazilabilir = (a: AdimFarki | undefined): number => (a === undefined || a.engel !== null || a.fark === null || a.fark <= 0 ? 0 : a.fark);

// Eşitlenecek şeyi olan emirler: yazılabilir ya da engelli sayım farkı, ya da girdisi düşülmemiş geçmiş adedi olan. Stok planı kurulmaz.
export async function devreyeListesi(db: Db, k: Kullanici, g: { sayfa: number; sayfaBoyu?: number | undefined; ara?: string | undefined }): Promise<DevreyeListeCevabi> {
  await yoneticiDenetle(db, k);
  const ara = g.ara === undefined || g.ara === '' ? null : g.ara.toLocaleUpperCase('tr');
  const emirler = (await devreyeEmirleri(db)).filter((e) => ara === null || [e.emir.no, e.emir.smartesNo ?? ''].some((x) => x.toLocaleUpperCase('tr').includes(ara)));
  const farklar = await emirFarklari(db, emirler);
  const satirlar = emirler.flatMap((e): (Omit<DevreyeListeSatiri, 'urunKod' | 'urunAd'> & { malzemeNo: number | null })[] => {
    const f = farklar.get(e.emir.id)!;
    const adimlar = [...f.adimlar.values()];
    const fark = adimlar.reduce((n, a) => n + yazilabilir(a), 0);
    const gecmis = Math.max(0, ...[...e.gecmis.values()].map((x) => x.saglam + x.hurda));
    const engel = f.tabansiz ? TABAN_YOK : adimlar.find((a) => a.engel !== null)?.engel ?? null;
    if (fark === 0 && gecmis === 0 && engel === null) return [];
    return [{ uretimEmriId: e.emir.id, emirNo: e.emir.no, smartesNo: e.emir.smartesNo, malzemeNo: e.emir.malzemeNo, fark, gecmis, engel }];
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

export async function devreyeOnizlemesi(db: Db, k: Kullanici, uretimEmriId: number, farklar: string | undefined): Promise<DevreyeOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = (await devreyeEmirleri(db, [uretimEmriId]))[0];
  if (kayit === undefined) throw bulunamadi(DEVREYE_EMIR_YOK);
  const f = (await emirFarklari(db, [kayit])).get(uretimEmriId)!;
  const secilen = secilenFarklar(f, farklar);
  const urun = kayit.emir.malzemeNo === null ? undefined : (await malzemeOzetleri(db, [kayit.emir.malzemeNo])).get(kayit.emir.malzemeNo);
  const adimlar: DevreyeAdimi[] = kayit.adimlar.map((a) => ({ isEmriId: a.id, opNo: a.opNo, ad: a.ad, ...f.adimlar.get(a.id)!, secilen: secilen.get(a.id) ?? 0 }));
  const ortak = {
    uretimEmriId, emirNo: kayit.emir.no, smartesNo: kayit.emir.smartesNo, urunKod: urun?.kod ?? null, urunAd: urun?.ad ?? null, adet: kayit.emir.adet, adimlar,
  };
  // Tabanı yazılmamış emirde geçmiş adet eksiktir: eksik veriyle stok hesaplanmaz.
  if (f.tabansiz) return { ...ortak, engel: TABAN_YOK, girdiler: [], araParcalar: [], bitmis: null };
  const h = await devreyeStogu(db, kayit, secilen);
  const adim = (id: number) => { const a = kayit.adimlar.find((x) => x.id === id)!; return { opNo: a.opNo, adimAd: a.ad }; };
  return {
    ...ortak, engel: h.neden,
    girdiler: h.girdiler.map((x) => ({ ...x, ...adim(x.isEmriId) })), araParcalar: h.onler.map((x) => ({ ...x, ...adim(x.isEmriId) })),
    bitmis: h.bitmis === null || kayit.emir.malzemeNo === null ? null
      : { ...h.bitmis, ...adim(h.bitmis.isEmriId), malzemeId: kayit.emir.malzemeNo, kod: urun?.kod ?? null, ad: urun?.ad ?? null, birim: urun?.birim ?? null },
  };
}
