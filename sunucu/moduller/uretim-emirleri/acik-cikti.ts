import type { Db } from '#cekirdek/db.ts';
import { emirlerinAdimAdetleri, firmadaHatalilar } from './is-emri-servis.ts';
import { ciktiFasonu, kontrolAdimiMi } from './kurallar.ts';
import * as s from './sorgular.ts';
import { hataliKolKararlari } from './sorgular/kapanis/sorgular.ts';

// Açık emirlerin ürün çıktısı (4498 D1). 5221: çıktısı fasondan dönecek emirde kalan üretim sayımından değil fason hareketinden okunur:
// dönüşte sayım yazılmaz, dönen parça stokta serbest olur ve sayımdan bakılırsa iki kez sayılırdı.
export interface FasonCiktisi {
  // Son adım fasonsa o adım; hatalı parçanın kolu ana emrin fasonuna katılacaksa null (dönüşü kolda yazılmaz).
  isEmriId: number | null;
  // Son adımın işleyeceği adet: önceki adımların kaybı düşük, katılacak kollar içinde.
  hedef: number;
  // Çıktı olmayacak adet: firmada ya da dönüşte hurda, firmadan gelmeyen.
  kayip: number;
  donenSaglam: number;
  // Hedefi oluşturan emirler: kendisi, katılacak ve katılmış kolları. Stoktaki parçaları bu kimliklerle bulunur.
  uyeler: number[];
  // Partilere dağıtılmış ana emrin ağacı: ana emirde üretilip partinin fasona göndereceği parça ana emrin adıyla durur. Dağıtılmamışsa null.
  dagitim: { kok: number; uyeler: s.DagitimUyesi[] } | null;
  // Dönenden hatalı ayrılıp kola geçen; hedeften de düşmüştür.
  kolaAyrilan: number;
}
export interface AcikEmirArzi extends s.AcikEmirCiktisi { fason: FasonCiktisi | null }

export async function acikEmirCiktilari(db: Db, malzemeNolar: readonly number[]): Promise<AcikEmirArzi[]> {
  const satirlar = await s.acikEmirCiktilariGetir(db, malzemeNolar);
  if (satirlar.length === 0) return [];
  const idler = satirlar.map((x) => x.emirId);
  const ust = new Map((await s.katilacakKollariGetir(db, idler)).map((k) => [k.id, k.ustEmirId]));
  const kok = (id: number): number => { let k = id; while (ust.has(k)) k = ust.get(k)!; return k; };
  const kokler = [...new Set(idler.map(kok))];
  const adimlar = new Map<number, s.CiktiAdimi[]>();
  for (const a of await s.ciktiAdimlariGetir(db, [...idler, ...kokler])) adimlar.set(a.emirId, [...adimlar.get(a.emirId) ?? [], a]);
  const fasonu = (id: number): s.CiktiAdimi | null => ciktiFasonu(adimlar.get(id) ?? []);
  const kolda = new Set(idler.filter((id) => ust.has(id)));
  const hatali = new Set((await hataliKolKararlari(db, [...ust.keys()])).map((k) => k.kolId));
  const kokSatiri = new Map(satirlar.map((x) => [x.emirId, x]));
  // Kolun parçası üst emrin hedefinde sayılır mı: yolundaki hiçbir kol hatalı değilse. Hatalı kol katılana kadar hedefe girmez.
  const usttekiHedefte = (id: number): boolean => { if (!kokSatiri.has(kok(id))) return false; for (let k = id; ust.has(k); k = ust.get(k)!) if (hatali.has(k)) return false; return true; };

  const fasonlular = satirlar.filter((x) => fasonu(kok(x.emirId)) !== null && !(kolda.has(x.emirId) && usttekiHedefte(x.emirId)));
  const uyeler = new Map(fasonlular.map((x) => [x.emirId, [x.emirId]]));
  for (const x of satirlar) if (kolda.has(x.emirId) && usttekiHedefte(x.emirId)) uyeler.get(kok(x.emirId))?.push(x.emirId);
  const katilmis = await s.birlesmisKollar(db, [...uyeler.values()].flat());
  for (const l of uyeler.values()) l.push(...katilmis.filter((k) => l.includes(k.emirId)).map((k) => k.kolId));
  const olcum = await fasonCiktilari(db, fasonlular, fasonu, adimlar, uyeler);
  return satirlar.flatMap((x): AcikEmirArzi[] => {
    const k = kok(x.emirId);
    const fason = olcum.get(x.emirId);
    if (fason !== undefined) return [{ ...x, fason }];
    if (fasonu(k) !== null) return [];
    // Kendi son adımı fason olan kolun dönüş günü bilinmez; parça ana emrin içerideki son adımında çıkar, günü oradan okunur.
    const kokunki = kolda.has(x.emirId) && fasonu(x.emirId) !== null ? kokSatiri.get(k) : undefined;
    return [{ ...x, fason: null, ...(kokunki === undefined ? {} : { teslim: kokunki.teslim, sonIsEmriId: kokunki.sonIsEmriId }) }];
  });
}

async function fasonCiktilari(
  db: Db, satirlar: readonly s.AcikEmirCiktisi[], fasonu: (id: number) => s.CiktiAdimi | null, adimlar: ReadonlyMap<number, readonly s.CiktiAdimi[]>,
  uyeleri: ReadonlyMap<number, number[]>,
): Promise<Map<number, FasonCiktisi>> {
  if (satirlar.length === 0) return new Map();
  const adetler = new Map(satirlar.map((x) => [x.emirId, x.adet]));
  const hedefler = await emirlerinAdimAdetleri(db, adetler, await s.isEmirleriGetir(db, [...adetler.keys()]));
  const sonlar = new Map(satirlar.flatMap((x) => { const a = fasonu(x.emirId) ?? adimlar.get(x.emirId)?.[0]; return a === undefined ? [] : [[x.emirId, a] as const]; }));
  const sonIdler = [...sonlar.values()].map((a) => a.isEmriId);
  const hareketler = await s.fasonHareketleriGetir(db, sonIdler);
  const sayaclar = new Map((await s.adimSayaclariGetir(db, sonIdler)).map((x) => [x.isEmriId, x]));
  const kontroller = new Map([...sonlar].map(([id, a]) => [id, (adimlar.get(id) ?? []).filter((k) => k.sira > a.sira && kontrolAdimiMi(k)).map((k) => k.isEmriId)]));
  const firmada = await firmadaHatalilar(db, [...kontroller.values()].flat());
  const dagitimlar = new Map((await s.dagitimAgaclariGetir(db, [...adetler.keys()])).map(({ emirId, ...d }) => [emirId, d]));
  return new Map(satirlar.map((x): [number, FasonCiktisi] => {
    const dagitim = dagitimlar.get(x.emirId) ?? null;
    const a = sonlar.get(x.emirId);
    const hedef = a === undefined ? x.adet : hedefler.get(x.emirId)?.get(a.sira) ?? x.adet;
    const uyeler = uyeleri.get(x.emirId) ?? [x.emirId];
    const sayac = a === undefined ? undefined : sayaclar.get(a.isEmriId);
    if (a?.fason !== true) return [x.emirId, { isEmriId: null, hedef, kayip: (sayac?.hurda ?? 0) + (sayac?.red ?? 0), donenSaglam: 0, kolaAyrilan: 0, uyeler, dagitim }];
    const donus = hareketler.filter((h) => h.isEmriId === a.isEmriId && h.yon === 'donus');
    return [x.emirId, {
      isEmriId: a.isEmriId, hedef, uyeler, dagitim, donenSaglam: donus.reduce((t, h) => t + h.adet, 0),
      kayip: donus.reduce((t, h) => t + (h.hurdaAdet ?? 0), 0) + (kontroller.get(x.emirId) ?? []).reduce((t, id) => t + (firmada.get(id) ?? 0), 0),
      kolaAyrilan: sayac === undefined ? 0 : sayac.hatali - sayac.hataliEmirde,
    }];
  }));
}
