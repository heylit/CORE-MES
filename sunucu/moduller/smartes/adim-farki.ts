import type { Db } from '#cekirdek/db.ts';
import { adimSaglamVeRedleri } from '../uretim-emirleri/disari.ts';
import { sayimFarki, sonrakiAralik, TABAN_YOK, type FarkGirdisi } from './devreye-alma-kurallar.ts';
import { aynadanSonrakiSayimlar, devreyeAynasi, devreyeBekleyenleri, yazilanSayimDuzeltmeleri, type DevreyeAynaSatiri } from './sorgular/devreye-alma/sorgular.ts';
import { telafiNetleri } from './sorgular/telafi/sorgular.ts';

// SmartES ile CORE arasındaki sağlam farkı; devreye alma, Üretim girişi tablosu ve telafi aynı hesabı okur. tabansiz: emrin bir adımında
// açılıştan önceki adet henüz yazılmamış.
export interface AdimFarki { smartes: number | null; core: number; dusen: number; telafi: number; bekleyen: number; sonradan: FarkGirdisi['sonradan']; reddedilen: number; terminalde: number; fark: number | null; engel: string | null; tabansiz: boolean }

// emirler: emir başına adım kimlikleri. Sorgu sayısı emir sayısıyla büyümez.
export async function adimFarklari(db: Db, emirler: readonly (readonly number[])[]): Promise<Map<number, AdimFarki>> {
  const idler = emirler.flat();
  const ayna = new Map<number, DevreyeAynaSatiri>((await devreyeAynasi(db, idler)).map((x) => [x.isEmriId, x]));
  const core = await adimSaglamVeRedleri(db, idler);
  const duzeltme = await yazilanSayimDuzeltmeleri(db, idler);
  const bekleyenler = await devreyeBekleyenleri(db, idler);
  const sonrakiler = await aynadanSonrakiSayimlar(db, idler);
  const telafiler = await telafiNetleri(db, idler);
  return new Map(emirler.flatMap((adimlar) => {
    const tabansiz = adimlar.some((id) => ayna.get(id)?.tabanli === false);
    return adimlar.map((id): [number, AdimFarki] => {
      const x = ayna.get(id);
      const b = bekleyenler.get(id) ?? { bekleyen: 0, reddedilen: 0, terminalde: 0 };
      const ortak = { smartes: x?.uretilen ?? null, core: core.get(id)?.saglam ?? 0, dusen: (core.get(id)?.red ?? 0) + (duzeltme.get(id) ?? 0), telafi: telafiler.get(id)?.net.saglam ?? 0, ...b, sonradan: sonrakiAralik(sonrakiler.get(id) ?? []) };
      const f = sayimFarki({ ...ortak, gecmisBitti: x?.gecmisBitti ?? false, gecmisHata: x?.gecmisHata ?? null, sayimGuncel: x?.sayimGuncel ?? false });
      // Açılıştan önceki adedi SmartES alımı yazacaktır; fark şimdi yazılırsa aynı adet iki kez sayılır.
      return [id, { ...ortak, ...f, engel: tabansiz && f.fark !== null && f.fark !== 0 ? TABAN_YOK : f.engel, tabansiz }];
    });
  }));
}

// Kişinin görmesi gereken fark: SmartES'in saydığı, CORE'da ve kuyrukta olmayan adet. Reddedilen sayım kişinin kararıdır, fark değildir;
// okuma bitmeden fark söylenmez.
export async function smartesFarklari(db: Db, emirler: readonly (readonly number[])[]): Promise<Map<number, { smartes: number; fark: number }>> {
  return new Map([...await adimFarklari(db, emirler)].flatMap(([id, x]) => {
    const fark = (x.fark ?? 0) - x.reddedilen;
    return x.engel !== null || x.smartes === null || fark <= 0 ? [] : [[id, { smartes: x.smartes, fark }] as const];
  }));
}
