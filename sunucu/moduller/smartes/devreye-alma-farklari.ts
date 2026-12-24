import type { Db } from '#cekirdek/db.ts';
import type { DevreyeDurumu, DevreyeListeSatiri } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { devralinanSayimlari, devreyeEmirleri, kisininYonettikleri, type DevreyeEmriKaydi } from '../uretim-emirleri/disari.ts';
import { adimFarklari, type AdimFarki } from './adim-farki.ts';
import { TABAN_YOK } from './devreye-alma-kurallar.ts';
import { bekleyenIstekler, kapananGirdiler, sonDevreyeAlmalar } from './sorgular/devreye-alma/sorgular.ts';

// 4760: emirlerin SmartES farkı ve devreye alma bekleyip beklemediği. Liste ve üretim emri tablosundaki hücre aynı ölçütü okur.
export interface EmirFarklari { tabansiz: boolean; adimlar: Map<number, AdimFarki> }

// Emirlerin adım farkları; sorgu sayısı emir sayısıyla büyümez.
export async function emirFarklari(db: Db, emirler: readonly DevreyeEmriKaydi[]): Promise<Map<number, EmirFarklari>> {
  const farklar = await adimFarklari(db, emirler.map((e) => e.adimlar.map((a) => a.id)));
  const idler = emirler.map((e) => e.emir.id);
  const [coreda, kisinin] = [await devralinanSayimlari(db, idler), await kisininYonettikleri(db, idler)];
  return new Map(emirler.map((e) => {
    // 4850: CORE'a devralınan emirde adet kişinin kararıdır; SmartES ile kalan fark yeniden önerilmez.
    if (kisinin.has(e.emir.id)) return [e.emir.id, { tabansiz: false, adimlar: new Map(e.adimlar.map((a) => [a.id, { ...farklar.get(a.id)!, fark: null, engel: null }])) }];
    // CORE yönetiminde açılan emirde terminal de sayar: CORE'un önde olması beklenen hâldir, engel değildir.
    const onde = (a: AdimFarki): AdimFarki => (coreda.has(e.emir.id) && a.fark !== null && a.fark < 0 ? { ...a, fark: null, engel: null } : a);
    const adimlar = new Map(e.adimlar.map((a) => [a.id, onde(farklar.get(a.id)!)]));
    return [e.emir.id, { tabansiz: [...adimlar.values()].some((a) => a.tabansiz), adimlar }];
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
