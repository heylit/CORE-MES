import type { Db } from '#cekirdek/db.ts';
import type { FasonParcaHali } from '#paylasilan/sozlesme/fason-parca-hali.ts';
import { adimOnculleri, fasondaAdet, fasonMu, fasonParcaDurumu, grupla, kontrolAdimiMi } from './kurallar.ts';
import { fasonGonderimleri, fasonOzeti } from './is-emri-servis.ts';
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
  const emrinAdimlari = grupla(adimlar, (x) => x.uretimEmriId);
  const emrin = (a: Adim): Adim[] => emrinAdimlari.get(a.uretimEmriId) ?? [];
  // Kontrol adımı ile iptal edilen adım parçayı işlemez; parça ondan öncekinden çıkar.
  const isleyen = (o: Adim, gorulen: Set<number>): Adim[] => {
    const p = adim.get(hatali.get(o.id) ?? o.id) ?? o;
    if (gorulen.has(p.id)) return [];
    gorulen.add(p.id);
    return kontrolAdimiMi(p) || p.durum === 'iptal' ? verenler(p, gorulen) : [p];
  };
  const verenler = (a: Adim, gorulen: Set<number>): Adim[] => adimOnculleri(emrin(a), a).flatMap((o) => isleyen(o.adim, gorulen));
  const ustEmir = new Map((await s.ustEmirlerBul(db, [...new Set(ilk.map((i) => i.uretimEmriId))])).map((e) => [e.id, e]));
  const hareketler = grupla(await s.fasonHareketleriGetir(db, idler), (h) => h.isEmriId);
  // Firmada parça kalmamış ama adım bitmemişse içeride gönderilmeyi bekleyen olabilir; gidiş kaydıyla aynı hesaptan okunur.
  const firmadaki = (id: number) => {
    const o = fasonOzeti(hareketler.get(id) ?? []);
    const icerde = depoda.get(id) ?? 0;
    return { ...o, cikan: o.gonderilen - icerde, firmada: fasondaAdet({ gonderilen: o.gonderilen, donen: o.donenSaglam, hurda: o.donenHurda }, icerde) };
  };
  const gonderimler = await fasonGonderimleri(db, ilk.flatMap((i) => {
    const e = ustEmir.get(i.uretimEmriId), f = firmadaki(i.id);
    return e === undefined || e.ustKayit || !fasonMu(i) || i.durum === 'tamam' || i.durum === 'iptal' || f.cikan <= 0 || f.firmada > 0 ? [] : [{ isEmriId: i.id, uretimEmriId: e.id, adet: e.adet }];
  }));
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
    const f = firmadaki(a.id), g = gonderimler.get(a.id);
    const onceki = gecilen.every((x) => x.durum === 'tamam');
    const durum = fasonParcaDurumu({
      tamam: a.durum === 'tamam', ustKayit: ustEmir.get(a.uretimEmriId)?.ustKayit === true, cikan: f.cikan, firmada: f.firmada, donen: f.donenSaglam, hurda: f.donenHurda,
      gidecekVar: !onceki || (g !== undefined && g.gonderilebilir > f.cikan),
    });
    return [[a.id, {
      adim: { opNo: a.opNo, ad: a.ad }, gectigi, cikti: (durum !== null && durum !== 'gidecek') || (gecilen.length > 0 && onceki), durum, adet: durum === 'firmada' ? f.firmada : null,
    }] as const];
  }));
}
