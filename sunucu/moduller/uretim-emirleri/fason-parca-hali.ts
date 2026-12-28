import type { Db } from '#cekirdek/db.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { adimOnculleri, fasondaAdet, fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { fasonOzeti } from './is-emri-servis.ts';
import * as s from './sorgular.ts';
import { mirasOnculleri } from './stok-zinciri-kurallar.ts';

type Adim = s.IsEmriSatiri;

// 5455: fason adımlarına giden parçanın hâli; fason olmayan ya da iptal edilmiş iş emri haritada yoktur. Sorgu sayısı adım sayısıyla artmaz.
// depoda: gidişi yazılmış ama depodan çıkmamış adet (sevkiyat bilir); firmada sayılmaz.
export async function fasonParcaHalleri(db: Db, isEmriIdleri: readonly number[], depoda: ReadonlyMap<number, number> = new Map()): Promise<Map<number, FasonParcaHali>> {
  const idler = [...new Set(isEmriIdleri)];
  if (idler.length === 0) return new Map();
  const kokler = await s.adimKokleri(db, idler);
  const ilk = await s.isEmirleriBul(db, idler);
  // Dallı rotada bölünen işin birleşme adımına, üst emirde yapılmış dalın parçası da gelir.
  const dallilar = ilk.filter((i) => i.onculler !== null);
  const zincir = dallilar.length === 0 ? [] : await s.zincirAdimlariGetir(db, [...new Set(dallilar.map((i) => i.uretimEmriId))]);
  const ustten = dallilar.flatMap((i) => mirasOnculleri(zincir.filter((z) => z.kokEmirId === i.uretimEmriId), i.id).map((oncul) => ({ id: i.id, oncul })));
  const emirIdleri = [...new Set([...ilk.map((i) => i.uretimEmriId), ...kokler.map((k) => k.kokEmirId), ...ustten.map((u) => u.oncul.uretimEmriId)])];
  const kabuller = await s.kabulEdilenKaliteAdimlari(db, emirIdleri);
  const adimlar = await s.isEmirleriGetir(db, [...new Set([...emirIdleri, ...kabuller.map((k) => k.hataliEmirId)])]);
  const adim = new Map(adimlar.map((a) => [a.id, a]));
  // Kabul edilmiş hatalı kaydın kalite adımından parça geçmez; parça hatalı adımdan çıkmıştır.
  const hatali = new Map(kabuller.map((k) => [k.kaliteIsEmriId, k.hataliIsEmriId]));
  const emrin = (a: Adim): Adim[] => adimlar.filter((x) => x.uretimEmriId === a.uretimEmriId);
  // Kontrol adımı ile iptal edilen adım parçayı işlemez; parça ondan öncekinden çıkar.
  const isleyen = (o: Adim, gorulen: Set<number>): Adim[] => {
    const p = adim.get(hatali.get(o.id) ?? o.id) ?? o;
    if (gorulen.has(p.id)) return [];
    gorulen.add(p.id);
    return kontrolAdimiMi(p) || p.durum === 'iptal' ? verenler(p, gorulen) : [p];
  };
  const verenler = (a: Adim, gorulen: Set<number>): Adim[] => adimOnculleri(emrin(a), a).flatMap((o) => isleyen(o.adim, gorulen));
  const ustEmir = new Map((await s.ustEmirlerBul(db, [...new Set(ilk.map((i) => i.uretimEmriId))])).map((e) => [e.id, e]));
  const hareketler = await s.fasonHareketleriGetir(db, idler);
  return new Map(ilk.flatMap((i) => {
    const a = adim.get(i.id);
    if (a === undefined || !fasonMu(a) || a.durum === 'iptal') return [];
    // Bölünen işin ilk adımı, parçasını üst emirde bölünen adımın öncüllerinden alır.
    const gorulen = new Set<number>();
    const bul = (id: number): Adim[] => { const x = adim.get(id); return x === undefined ? [] : [x]; };
    const gecilen = [
      ...[a.id, ...kokler.filter((k) => k.isEmriId === a.id).map((k) => k.kokIsEmriId)].flatMap(bul).flatMap((x) => verenler(x, gorulen)),
      ...ustten.filter((u) => u.id === a.id).flatMap((u) => bul(u.oncul.isEmriId)).flatMap((x) => isleyen(x, gorulen)),
    ];
    const gectigi = [...new Map(gecilen.map((x) => [`${String(x.opNo)}:${x.ad}`, { opNo: x.opNo, ad: x.ad }])).values()].toSorted((x, y) => x.opNo - y.opNo);
    const o = fasonOzeti(hareketler.filter((h) => h.isEmriId === a.id));
    const firmada = Math.max(0, fasondaAdet({ gonderilen: o.gonderilen, donen: o.donenSaglam, hurda: o.donenHurda }, depoda.get(a.id) ?? 0));
    const gitti = o.gonderilen - (depoda.get(a.id) ?? 0) > 0;
    const durum = a.durum === 'tamam' ? 'dondu' as const : ustEmir.get(a.uretimEmriId)?.ustKayit === true ? null : !gitti ? 'gidecek' as const : firmada > 0 ? 'firmada' as const : 'dondu' as const;
    return [[a.id, {
      adim: { opNo: a.opNo, ad: a.ad }, gectigi, cikti: durum === 'firmada' || durum === 'dondu' || (gecilen.length > 0 && gecilen.every((x) => x.durum === 'tamam')), durum, adet: durum === 'firmada' ? firmada : null,
    }] as const];
  }));
}
