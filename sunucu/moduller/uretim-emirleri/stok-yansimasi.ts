import type { Db } from '#cekirdek/db.ts';
import type { IsEmriSatiri } from './sorgular.ts';
import * as sorgular from './sorgular.ts';
import { adimOnculleri, fasonMu, kontrolAdimiMi, stokSiniriUyarisi, stokYansimasi } from './kurallar.ts';
import { acikFasonSaglami, adimaGiren, emirdenGiren } from './is-emri-servis.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';

// 4514 b: "Stoğa girişi sınırlar" ayarında adıma girenden fazla sayılan sağlam stoğa yansımaz; sayım (sayaç, OEE, takım ömrü) tam kalır.
// Uyarır'da (varsayılan) ve sınıra hiç girmemiş emirde hesap yapılmaz: stok bugünkü gibi sayım farkını alır. Hesap emir kilidi altında,
// sayımla aynı işlemdedir.
export const FAZLA_SAYIM_STOGU = 'uretim-emirleri.fazla-sayim-stogu';

export interface AdimYansimasi { isEmriId: number; sira: number; opNo: number; istasyonId: number | null; once: number; girmis: number; fark: number; sayilan: number; yaz: number | null }

interface Durum {
  sinirla: boolean;
  emir: { id: number; adet: number };
  bolunmus: boolean;
  hepsi: readonly IsEmriSatiri[];
  sayilan: Map<number, number>;
  hurda: Map<number, number>;
  yansiyan: Map<number, number>;
}

async function durumOku(db: Db, emirId: number): Promise<Durum | null> {
  const sinirla = (await sistemAyariOku(db, FAZLA_SAYIM_STOGU)) === 'sinirla';
  const hepsi = await sorgular.isEmirleriGetir(db, [emirId]);
  const yansiyan = await sorgular.stogaYansiyanlariGetir(db, hepsi.map((i) => i.id));
  if (!sinirla && yansiyan.size === 0) return null;
  const emir = await sorgular.emirBul(db, emirId);
  if (emir === null) return null;
  const sayac = await sorgular.adimSayaclariGetir(db, hepsi.map((i) => i.id));
  return {
    sinirla, emir: { id: emir.id, adet: emir.adet }, bolunmus: await sorgular.bolunmusMu(db, emirId), hepsi, yansiyan,
    sayilan: new Map(sayac.map((x) => [x.isEmriId, x.saglam + x.kararBekliyor + x.red])),
    hurda: new Map(sayac.map((x) => [x.isEmriId, x.hurda])),
  };
}

// Adıma girenin stoğa yansımış kısmı: öncülün katkısı sayılanı ile yansıyanının küçüğüdür. Öncülsüz adımda (ilk adım, bağımsız adım,
// dal başı) bölünmüş emirde emir adedi, bağımsız adımda ve dal başında emir adedi (adimGirisi ile aynı), bölünmemiş emrin ilk adımında
// sınır yok (null): fazlası hammaddeden gerçekten yapılmıştır, terminalin hedef aşımı ayarı onu tutar.
async function stokGireni(db: Db, d: Durum, adim: IsEmriSatiri): Promise<number | null> {
  const onculsuz = adim.bagimlilik === 'bagimsiz' || (adim.onculler !== null && adimOnculleri(d.hepsi, adim).length === 0);
  if (onculsuz) return d.hepsi.some((i) => i.sira < adim.sira) || d.bolunmus ? emirdenGiren(db, d.emir, d.hepsi, adim) : null;
  // Sayımsız öncül (fason, kontrol adımı): bitmişse kapanış sağlamı, bitmemiş fasonda kapanışa yazılacak sağlam, bitmemiş kontrolde 0.
  const donen = new Map<number, number>();
  const fasonlar = d.hepsi.filter((o) => o.sira < adim.sira && fasonMu(o) && o.durum !== 'tamam');
  const model = fasonlar.length === 0 ? null : await sorgular.kontrolModeliGetir(db, d.emir.id);
  for (const o of fasonlar) donen.set(o.id, acikFasonSaglami(model, d.hepsi, o, await sorgular.fasonHareketleriGetir(db, [o.id])));
  const temel = (o: IsEmriSatiri): number => (fasonMu(o) || kontrolAdimiMi(o)
    ? (o.durum === 'tamam' ? (o.saglamAdet ?? 0) : (donen.get(o.id) ?? 0))
    : (d.sayilan.get(o.id) ?? 0));
  const deger = (o: IsEmriSatiri): number => Math.min(temel(o), d.yansiyan.get(o.id) ?? Number.POSITIVE_INFINITY);
  const giren = await adimaGiren(db, d.emir.id, d.hepsi, adim, deger);
  if (giren === null) return d.bolunmus ? emirdenGiren(db, d.emir, d.hepsi, adim) : null;
  return Math.max(0, giren);
}

async function hesapla(db: Db, d: Durum, adim: IsEmriSatiri, sayimFarki: number): Promise<AdimYansimasi> {
  const sayilan = d.sayilan.get(adim.id) ?? 0;
  const once = d.yansiyan.get(adim.id) ?? Math.max(0, sayilan - sayimFarki);
  const r = stokYansimasi({ sinirla: d.sinirla, sayilan, girmis: once, giren: await stokGireni(db, d, adim), hurda: d.hurda.get(adim.id) ?? 0 });
  // Yansıyan sayılana eşitse ve sınır kapalıysa sütun boşalır: adım bugünkü yola döner.
  const yaz = !d.sinirla && r.girmis === sayilan ? null : r.girmis;
  return { isEmriId: adim.id, sira: adim.sira, opNo: adim.opNo, istasyonId: adim.istasyonId, once, girmis: r.girmis, fark: r.fark, sayilan, yaz };
}

// Sayımı yapılan adımın yansıması (sayım satırı yazıldıktan sonra); sınır yoksa null (olay bugünkü gibi).
export async function adimYansimasi(db: Db, emirId: number, isEmriId: number, sayimFarki: number): Promise<AdimYansimasi | null> {
  const d = await durumOku(db, emirId);
  const adim = d?.hepsi.find((i) => i.id === isEmriId);
  if (!d || !adim) return null;
  return hesapla(db, d, adim, sayimFarki);
}

export async function yansimaYaz(db: Db, y: AdimYansimasi): Promise<void> {
  await sorgular.stogaYansiyanYaz(db, y.isEmriId, y.yaz);
}

export const yansimaUyarisi = (y: AdimYansimasi): string | null => stokSiniriUyarisi(y.sayilan, y.girmis, y.opNo);

// Bir adımın sayımı değişince sonraki adımlar sırayla yeniden hesaplanır (öncülün yansıyanı onların gireni). Yansıyanı değişen her adım
// için yansit çağrılır (stoğa sayımsız olay); sütun her adımda yazılır.
export async function zinciriUzlastir(
  db: Db, emirId: number, sonraki: number, yansit: (y: AdimYansimasi) => Promise<string | null>,
): Promise<string[]> {
  const d = await durumOku(db, emirId);
  if (!d) return [];
  const uyarilar: string[] = [];
  for (const adim of d.hepsi.filter((i) => i.sira > sonraki)) {
    if ((d.sayilan.get(adim.id) ?? 0) === 0 && !d.yansiyan.has(adim.id)) continue;
    const y = await hesapla(db, d, adim, 0);
    if (y.yaz === (d.yansiyan.get(adim.id) ?? null) && y.fark === 0) continue;
    if (y.fark !== 0) { const u = await yansit(y); if (u) uyarilar.push(u); }
    await yansimaYaz(db, y);
    if (y.yaz === null) d.yansiyan.delete(adim.id); else d.yansiyan.set(adim.id, y.yaz);
  }
  return uyarilar;
}
