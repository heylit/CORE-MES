import type { Db } from '#cekirdek/db.ts';
import type { DevreyeDurumu, DevreyeListeSatiri } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { adimSaglamlari, devreyeEmirleri, type DevreyeEmriKaydi } from '../uretim-emirleri/disari.ts';
import { sayimFarki, TABAN_YOK } from './devreye-alma-kurallar.ts';
import { bekleyenIstekler, type DevreyeAynaSatiri, devreyeAynasi, devreyeBekleyenleri, kapananGirdiler, sonDevreyeAlmalar } from './sorgular/devreye-alma/sorgular.ts';

// 4760: emirlerin SmartES farkı ve devreye alma bekleyip beklemediği. Liste ve üretim emri tablosundaki hücre aynı ölçütü okur.
export interface AdimFarki { smartes: number | null; core: number; bekleyen: number; reddedilen: number; fark: number | null; engel: string | null }
export interface EmirFarklari { tabansiz: boolean; adimlar: Map<number, AdimFarki> }

// Emirlerin adım farkları; sorgu sayısı emir sayısıyla büyümez.
export async function emirFarklari(db: Db, emirler: readonly DevreyeEmriKaydi[]): Promise<Map<number, EmirFarklari>> {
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

// Son sayılan adımdan (ardında fason yoksa) çıkmış geçmiş adet.
const bitmisGecmisi = (e: DevreyeEmriKaydi): number => {
  const son = e.adimlar.findLast((a) => a.sayilir || a.fason);
  return son === undefined || son.fason ? 0 : e.gecmis.get(son.id)?.saglam ?? 0;
};
export const gecmisToplami = (e: DevreyeEmriKaydi): number => [...e.gecmis.values()].reduce((n, x) => n + x.saglam + x.hurda, 0);
export const yazilabilir = (a: AdimFarki | undefined): number => (a === undefined || a.engel !== null || a.fark === null || a.fark <= 0 ? 0 : a.fark);

export type EsitlenecekEmir = Omit<DevreyeListeSatiri, 'urunKod' | 'urunAd'> & { malzemeNo: number | null };
// Eşitlenecek şeyi olan emirler: yazılabilir ya da engelli sayım farkı, girdisi düşülmemiş geçmiş adedi ya da onay bekleyen isteği olan. Stok
// planı kurulmaz.
export async function esitlenecekler(db: Db, emirler: readonly DevreyeEmriKaydi[]): Promise<EsitlenecekEmir[]> {
  const farklar = await emirFarklari(db, emirler);
  const almalar = await sonDevreyeAlmalar(db, emirler.map((e) => e.emir.id));
  const istekler = await bekleyenIstekler(db, emirler.map((e) => e.emir.id));
  const kapananlar = new Map<number, number>();
  for (const x of await kapananGirdiler(db, emirler.flatMap((e) => (almalar.has(e.emir.id) ? e.adimlar.map((a) => a.id) : [])))) kapananlar.set(x.isEmriId, Math.max(kapananlar.get(x.isEmriId) ?? 0, x.adet));
  return emirler.flatMap((e): EsitlenecekEmir[] => {
    const f = farklar.get(e.emir.id)!;
    const adimlar = [...f.adimlar.values()];
    const fark = adimlar.reduce((n, a) => n + yazilabilir(a), 0);
    // Devreye alınmış emir, önerisi eksik bırakıldıysa, geçmiş adedi sonradan değiştiyse ya da bitmiş parçası hiç sorulmadıysa yeniden listelenir.
    const alma = almalar.get(e.emir.id);
    const kalan = alma !== undefined && (alma.kalan || alma.gecmisAdet !== gecmisToplami(e) || (!alma.bitmisSoruldu && bitmisGecmisi(e) > 0));
    const enCok = (sayilar: number[]): number => Math.max(0, ...sayilar);
    const gecmis = alma === undefined || kalan ? enCok([enCok([...e.gecmis.values()].map((x) => x.saglam + x.hurda)) - enCok(e.adimlar.map((a) => kapananlar.get(a.id) ?? 0))]) : 0;
    const engel = f.tabansiz ? TABAN_YOK : adimlar.find((a) => a.engel !== null)?.engel ?? null;
    const onayBekliyor = istekler.has(e.emir.id);
    if (fark === 0 && gecmis === 0 && !kalan && engel === null && !onayBekliyor) return [];
    return [{ uretimEmriId: e.emir.id, emirNo: e.emir.no, smartesNo: e.emir.smartesNo, malzemeNo: e.emir.malzemeNo, fark, gecmis, kalan, onayBekliyor, engel }];
  });
}

// Emrin SmartES hücresi; listede olmayan emrin durumu yoktur.
export async function devreyeDurumlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, DevreyeDurumu>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await esitlenecekler(db, await devreyeEmirleri(db, emirIdleri))).map((x) => [x.uretimEmriId, x.onayBekliyor ? 'onay-bekliyor' : 'bekliyor']));
}
