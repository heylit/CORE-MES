import type { Db } from '#cekirdek/db.ts';
import { adimGecmisleri, type AdimGecmisi, type GecmisNeti, onFarklari, sonSayilanAdim } from './devreye-alma-kurallar.ts';
import { fasonMu, kontrolAdimiMi } from './kurallar.ts';
import * as s from './sorgular.ts';
import * as g from './sorgular/gecmis-giris/sorgular.ts';

// 4760: devreye almanın üretim emri tarafı. Adımları ve stoğa yansımamış geçmişi bu modül bilir; miktar, parti ve konumu stok hesaplar
// (stok bu modülü okuduğu için çözücü kablolamada bağlanır). Yazma yoktur.

export interface DevreyeEmri { id: number; no: string; smartesNo: string | null; acilma: string; malzemeNo: number | null; adet: number }
export interface DevreyeAdimKaydi { id: number; opNo: number; ad: string; fason: boolean; sayilir: boolean }
export interface DevreyeEmriKaydi { emir: DevreyeEmri; adimlar: DevreyeAdimKaydi[]; gecmis: Map<number, GecmisNeti> }

// Stoğun hesaplayacağı işler. girdi: girdisi düşülmemiş adet; on: öncülün parçasından bu adımın önünde kalan (eksi: fazla).
export interface DevreyeStokIstegi {
  uretimEmriId: number; acilma: string;
  girdiler: { isEmriId: number; istasyonId: number | null; adet: number }[];
  onler: {
    isEmriId: number; oncekiOpNo: number; fason: boolean; istasyonId: number | null; fark: number; gidisler: { id: number; net: number }[];
    // Fason önünün fazlası dönmüş parça olabilir: sonraki adımın önündeki parça da aranır.
    sonrakiIsEmriId: number | null;
  }[];
}
export interface DevreyeStokKaynagi { konumId: number; konum: string; partiId: number | null; lotNo: string | null; miktar: string; eldeki: string }
export interface DevreyeStokGirdisi {
  isEmriId: number; malzemeId: number; kod: string | null; ad: string | null; birim: string | null; adet: number; ihtiyac: string; verilen: string; miktar: string;
  kaynaklar: DevreyeStokKaynagi[]; eksik: string | null; sonSayim: string | null; acilisGirisi: string | null; engel: string | null;
}
export interface DevreyeStokOnu {
  isEmriId: number; oncekiOpNo: number; fason: boolean; malzemeId: number | null; kod: string | null; ad: string | null; birim: string | null; statuAd: string | null;
  yon: 'eksik' | 'fazla'; adet: number | null; miktar: string | null; olmali: number | null; var: number | null; konum: string | null;
  kaynaklar: DevreyeStokKaynagi[]; yetmeyen: string | null; uyarilar: string[]; engel: string | null;
}
// neden: ürün stok izlemiyorsa; o zaman satır yoktur.
export interface DevreyeStokHesabi { neden: string | null; girdiler: DevreyeStokGirdisi[]; onler: DevreyeStokOnu[] }
export type DevreyeStokCozucusu = (db: Db, g: DevreyeStokIstegi) => Promise<DevreyeStokHesabi>;
let stokCozucusu: DevreyeStokCozucusu | null = null;
export function devreyeStokCozucusuKaydet(c: DevreyeStokCozucusu | null): void { stokCozucusu = c; }

// Açık SmartES emirleri, adımları ve stoğa yansımamış geçmişleri. idler verilmezse bütün açık emirler; partilere dağıtılmış emir gelmez.
export async function devreyeEmirleri(db: Db, idler: readonly number[] | null = null): Promise<DevreyeEmriKaydi[]> {
  const emirler = await s.devreyeEmirleri(db, idler);
  if (emirler.length === 0) return [];
  const adimlar = (await s.isEmirleriGetir(db, emirler.map((e) => e.id))).sort((a, b) => a.sira - b.sira);
  const netler = await g.gecmisNetleri(db, adimlar.map((a) => a.id));
  return emirler.map((emir) => {
    const kendi = adimlar.filter((a) => a.uretimEmriId === emir.id);
    return {
      emir, adimlar: kendi.map((a) => ({ id: a.id, opNo: a.opNo, ad: a.ad, fason: fasonMu(a), sayilir: !fasonMu(a) && !kontrolAdimiMi(a) })),
      gecmis: new Map(kendi.flatMap((a) => { const n = netler.get(a.id); return n === undefined ? [] : [[a.id, n] as const]; })),
    };
  });
}

// Emrin stok önizlemesi. secilen: hesaba katılan sayım farkları (iş emri -> adet); onlar da geçmiş adet gibi yazılacaktır.
export async function devreyeStogu(db: Db, k: DevreyeEmriKaydi, secilen: ReadonlyMap<number, number>): Promise<DevreyeStokHesabi & { bitmis: { isEmriId: number; adet: number } | null }> {
  const adimlar = (await s.isEmirleriGetir(db, [k.emir.id])).sort((a, b) => a.sira - b.sira);
  const netler = new Map<number, GecmisNeti>(adimlar.map((a) => {
    const n = k.gecmis.get(a.id) ?? { saglam: 0, hurda: 0 };
    return [a.id, { ...n, saglam: n.saglam + (secilen.get(a.id) ?? 0) }];
  }));
  const gecmis: Map<number, AdimGecmisi> = adimGecmisleri(adimlar, netler);
  const farklar = onFarklari(adimlar, gecmis);
  const hareketler = await s.fasonHareketleriGetir(db, adimlar.filter((a) => fasonMu(a)).map((a) => a.id));
  const son = sonSayilanAdim(adimlar);
  const bitmisAdet = son === undefined || fasonMu(son) ? 0 : gecmis.get(son.id)?.cikan ?? 0;
  const hesap = stokCozucusu === null ? { neden: null, girdiler: [], onler: [] } : await stokCozucusu(db, {
    uretimEmriId: k.emir.id, acilma: k.emir.acilma,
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
