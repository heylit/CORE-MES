import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { adimGecmisleri, type AdimGecmisi, type GecmisNeti, onFarklari, sonSayilanAdim } from './devreye-alma-kurallar.ts';
import { isEmirleriDegistiBildir } from './emir-olaylari.ts';
import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import * as s from './sorgular.ts';
import * as gg from './sorgular/gecmis-giris/sorgular.ts';

// 4760: devreye almanın üretim emri tarafı. Adımları ve stoğa yansımamış geçmişi bu modül bilir; miktar, parti ve konumu stok hesaplar
// (stok bu modülü okuduğu için çözücü ve yazıcı kablolamada bağlanır).

export interface DevreyeEmri { id: number; no: string; smartesNo: string | null; acilma: string; malzemeNo: number | null; adet: number }
export interface DevreyeAdimKaydi { id: number; opNo: number; ad: string; fason: boolean; sayilir: boolean }
export interface DevreyeEmriKaydi { emir: DevreyeEmri; adimlar: DevreyeAdimKaydi[]; gecmis: Map<number, GecmisNeti> }

// Kişinin seçimi ve önceki devreye almaların karara bağladığı adet. kapanan ve girdiler "iş emri:malzeme", onler "iş emri:önceki OP" ile
// aranır. Seçimde olmayan satır önerilen adediyle hesaplanır; adet 0 satırı çıkarır.
export interface DevreyeGirdiSecimi { adet: number; yer: { konumId: number; partiId: number | null } | null }
export interface DevreyeSatirSecimi { kapanan: ReadonlyMap<string, number>; girdiler: ReadonlyMap<string, DevreyeGirdiSecimi>; onler: ReadonlyMap<string, number> }

// Stoğun hesaplayacağı işler. girdi: girdisi düşülmemiş adet; on: öncülün parçasından bu adımın önünde kalan (eksi: fazla).
export interface DevreyeStokIstegi {
  uretimEmriId: number; acilma: string; secim: DevreyeSatirSecimi;
  girdiler: { isEmriId: number; istasyonId: number | null; adet: number }[];
  onler: {
    isEmriId: number; oncekiOpNo: number; fason: boolean; istasyonId: number | null; fark: number; gidisler: { id: number; net: number }[];
    // Fason önünün fazlası dönmüş parça olabilir: sonraki adımın önündeki parça da aranır.
    sonrakiIsEmriId: number | null;
  }[];
}
export interface DevreyeStokAdayi { konumId: number; konum: string; partiId: number | null; lotNo: string | null; eldeki: string }
export interface DevreyeStokKaynagi extends DevreyeStokAdayi { malzemeId: number; statuId: number | null; miktar: string }
export interface DevreyeStokGirdisi {
  isEmriId: number; malzemeId: number; kod: string | null; ad: string | null; birim: string | null; onerilen: number; adet: number; ihtiyac: string; verilen: string; miktar: string;
  kaynaklar: DevreyeStokKaynagi[]; adaylar: DevreyeStokAdayi[]; eksik: string | null; sonSayim: string | null; acilisGirisi: string | null; engel: string | null;
}
export interface DevreyeStokOnu {
  isEmriId: number; oncekiOpNo: number; fason: boolean; malzemeId: number; statuId: number | null; istasyonId: number | null; kod: string | null; ad: string | null; birim: string | null; statuAd: string | null;
  yon: 'eksik' | 'fazla'; onerilen: number | null; adet: number | null; miktar: string | null; olmali: number | null; var: number | null; konum: string | null;
  kaynaklar: DevreyeStokKaynagi[]; yetmeyen: string | null; uyarilar: string[]; engel: string | null;
}
// neden: ürün stok izlemiyorsa; o zaman satır yoktur.
export interface DevreyeStokHesabi { neden: string | null; girdiler: DevreyeStokGirdisi[]; onler: DevreyeStokOnu[] }
export type DevreyeStokCozucusu = (db: Db, g: DevreyeStokIstegi) => Promise<DevreyeStokHesabi>;
let stokCozucusu: DevreyeStokCozucusu | null = null;
export function devreyeStokCozucusuKaydet(c: DevreyeStokCozucusu | null): void { stokCozucusu = c; }
// Onaylanan satırları stoğa yazar; satırlar aynı işlemde hesaplanmış olmalıdır. Kaynakta istenen kalmadıysa hata verir, eksiye düşmez.
export interface DevreyeStokYazimi { uretimEmriId: number; devreyeAlmaId: number; kisiId: number; girdiler: readonly DevreyeStokGirdisi[]; onler: readonly DevreyeStokOnu[] }
export type DevreyeStokYazicisi = (db: Db, g: DevreyeStokYazimi) => Promise<void>;
let stokYazicisi: DevreyeStokYazicisi | null = null;
export function devreyeStokYazicisiKaydet(c: DevreyeStokYazicisi | null): void { stokYazicisi = c; }
export async function devreyeStoguYaz(db: Db, g: DevreyeStokYazimi): Promise<void> {
  if (g.girdiler.length === 0 && g.onler.length === 0) return;
  if (stokYazicisi === null) throw new Error('Devreye alma stok yazıcısı bağlı değil.');
  await stokYazicisi(db, g);
}

// Açık SmartES emirleri, adımları ve stoğa yansımamış geçmişleri. idler verilmezse bütün açık emirler; partilere dağıtılmış emir gelmez.
export async function devreyeEmirleri(db: Db, idler: readonly number[] | null = null): Promise<DevreyeEmriKaydi[]> {
  const emirler = await s.devreyeEmirleri(db, idler);
  if (emirler.length === 0) return [];
  const adimlar = (await s.isEmirleriGetir(db, emirler.map((e) => e.id))).sort((a, b) => a.sira - b.sira);
  const netler = await gg.gecmisNetleri(db, adimlar.map((a) => a.id));
  return emirler.map((emir) => {
    const kendi = adimlar.filter((a) => a.uretimEmriId === emir.id);
    return {
      emir, adimlar: kendi.map((a) => ({ id: a.id, opNo: a.opNo, ad: a.ad, fason: fasonMu(a), sayilir: !fasonMu(a) && !kontrolAdimiMi(a) })),
      gecmis: new Map(kendi.flatMap((a) => { const n = netler.get(a.id); return n === undefined ? [] : [[a.id, n] as const]; })),
    };
  });
}

// Emir yazma için kilitlenir ve kilitten sonraki hâli okunur; sayım yazan yol da emri kilitlediği için adetler işlem bitene kadar değişmez.
export async function devreyeEmriKilitle(db: Db, id: number): Promise<DevreyeEmriKaydi | null> {
  if ((await s.ustEmirBul(db, id, true)) === null) return null;
  return (await devreyeEmirleri(db, [id]))[0] ?? null;
}

// Sayım farkları kaynağı 'gecmis' olarak yazılır: süre, OEE ve kişi performansı görmez, stok olayı verilmez. Adımın durumu değişmez (bitiş
// SmartES hareketinden gelir); bitmiş adımın kapanış adedi farkla birlikte büyür.
export async function devreyeFarkYaz(db: Db, g: { uretimEmriId: number; kisiId: number; farklar: ReadonlyMap<number, number> }): Promise<void> {
  if (g.farklar.size === 0) return;
  const adimlar = new Map((await s.isEmirleriGetir(db, [g.uretimEmriId])).map((a) => [a.id, a]));
  await smartesYazariyla(db, async () => {
    for (const [isEmriId, adet] of g.farklar) {
      const a = adimlar.get(isEmriId);
      if (a === undefined || a.istasyonId === null) throw cakisma(`OP ${String(a?.opNo ?? '')} adımının istasyonu yok; sayım farkı yazılamaz.`);
      await gg.gecmisSayimEkle(db, { emirId: g.uretimEmriId, isEmriId, kisiId: g.kisiId, istasyonId: a.istasyonId, tur: 'saglam', adet, hurdaNedeniId: null });
      if (a.durum === 'tamam') await s.bitmisSaglamaEkle(db, g.uretimEmriId, isEmriId, adet);
    }
    await gg.emirSurumunuArtir(db, g.uretimEmriId);
  });
  await isEmirleriDegistiBildir(db, { uretimEmriId: g.uretimEmriId, kisiId: g.kisiId });
}

// Emrin stok önizlemesi. farklar: hesaba katılan sayım farkları (iş emri -> adet); onlar da geçmiş adet gibi yazılacaktır.
export async function devreyeStogu(db: Db, k: DevreyeEmriKaydi, secim: DevreyeSatirSecimi & { farklar: ReadonlyMap<number, number> }): Promise<DevreyeStokHesabi & { bitmis: { isEmriId: number; adet: number } | null }> {
  const adimlar = (await s.isEmirleriGetir(db, [k.emir.id])).sort((a, b) => a.sira - b.sira);
  const netler = new Map<number, GecmisNeti>(adimlar.map((a) => {
    const n = k.gecmis.get(a.id) ?? { saglam: 0, hurda: 0 };
    return [a.id, { ...n, saglam: n.saglam + (secim.farklar.get(a.id) ?? 0) }];
  }));
  const gecmis: Map<number, AdimGecmisi> = adimGecmisleri(adimlar, netler);
  const farklar = onFarklari(adimlar, gecmis);
  const hareketler = await s.fasonHareketleriGetir(db, adimlar.filter((a) => fasonMu(a)).map((a) => a.id));
  const son = sonSayilanAdim(adimlar);
  const bitmisAdet = son === undefined || fasonMu(son) ? 0 : gecmis.get(son.id)?.cikan ?? 0;
  const hesap = stokCozucusu === null ? { neden: null, girdiler: [], onler: [] } : await stokCozucusu(db, {
    uretimEmriId: k.emir.id, acilma: k.emir.acilma, secim,
    girdiler: adimlar.filter((a) => !fasonMu(a) && !kontrolAdimiMi(a)).map((a) => ({ isEmriId: a.id, istasyonId: a.istasyonId, adet: gecmis.get(a.id)?.giren ?? 0 })),
    onler: farklar.map((f, i) => ({
      isEmriId: f.adim.id, oncekiOpNo: f.oncul.opNo, fason: fasonMu(f.adim), istasyonId: fasonMu(f.adim) ? f.oncul.istasyonId : f.adim.istasyonId, fark: f.fark,
      sonrakiIsEmriId: fasonMu(f.adim) ? farklar[i + 1]?.adim.id ?? null : null,
      gidisler: hareketler.filter((h) => h.isEmriId === f.adim.id && h.yon === 'gidis' && h.tersHareketId === null)
        .map((h) => ({ id: h.id, net: h.adet + hareketler.filter((t) => t.tersHareketId === h.id).reduce((n, t) => n + t.adet, 0) })),
    })),
  });
  return { ...hesap, bitmis: son === undefined || bitmisAdet <= 0 || hesap.neden !== null ? null : { isEmriId: son.id, adet: bitmisAdet } };
}
