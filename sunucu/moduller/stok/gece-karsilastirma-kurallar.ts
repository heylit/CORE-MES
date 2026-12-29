import type { IsStokNedeni } from '#paylasilan/sozlesme/stok.ts';
import type { AileAdimi, AileEmri, AileHatalisi } from '../uretim-emirleri/disari.ts';
import { adetMiktari, oranliAdet, type UretimAdimPlani } from './kurallar.ts';

// 5202: iş ailesinin sayımlarının gerektirdiği net stok hareketi ile aileye yazılmış net hareket. Miktarlar binde tam sayıdır.
export interface StokYeri { malzemeId: number; statuId: number | null }
export interface AdimToplami { saglam: bigint; hurda: bigint }
interface GelenParca { malzemeId: number; miktar: string; bolen?: number; statuler: readonly (number | null)[]; oran?: Parameters<typeof oranliAdet>[1] }
// birim: yerden geçen bir adedin miktarı; yuvarlama payının üst sınırı.
export interface GerekenHareket extends StokYeri { net: bigint; birim: bigint; kesirli: boolean }
export interface YazilanHareket extends StokYeri { net: bigint; elle: bigint }
export interface AileFarki extends StokYeri { gereken: bigint; yazilan: bigint; fark: bigint }

// Adımın aslı: parçanın hangi rota adımının işi sayıldığı. sayilan false ise sağlamı parçanın hâlini değiştirmez (kalite ve rework adımı), hurdası
// yine aslınındır. Partinin kopya adımının kaydı üst emirdeki aynı numaralı adımdadır; o adım parti açılırken vardı ve bölünen yerden sonradır.
// Partiye elle eklenen adım aynı numarayı almış olabilir, kopya değildir.
export interface AdimAsli { opNo: number; sayilan: boolean }
export function adimAsillari(d: { emirler: readonly Pick<AileEmri, 'id' | 'ustId' | 'bolunmeSira'>[]; adimlar: readonly AileAdimi[]; hatalilar: readonly AileHatalisi[] }): Map<number, AdimAsli> {
  const adimlar = new Map(d.adimlar.map((a) => [a.id, a])), emirler = new Map(d.emirler.map((e) => [e.id, e]));
  const ilkAdim = new Map<number, number>();
  for (const a of d.adimlar) ilkAdim.set(a.emirId, Math.min(a.id, ilkAdim.get(a.emirId) ?? a.id));
  const kayit = new Map<number, { rol: 'kalite' | 'rework' | 'tekrar'; h: AileHatalisi }>();
  for (const h of d.hatalilar) {
    kayit.set(h.kaliteId, { rol: 'kalite', h });
    if (h.reworkId !== null) kayit.set(h.reworkId, { rol: 'rework', h });
    if (h.tekrarId !== null) kayit.set(h.tekrarId, { rol: 'tekrar', h });
  }
  const kaydi = (a: AileAdimi): { rol: 'kalite' | 'rework' | 'tekrar'; h: AileHatalisi } | undefined => {
    const kendi = kayit.get(a.id);
    if (kendi !== undefined || a.tur === 'rota' || a.tur === 'tamir') return kendi;
    for (let e = emirler.get(a.emirId); e !== undefined && e.ustId !== null; e = emirler.get(e.ustId)) {
      const { id, ustId, bolunmeSira } = e;
      const y = d.adimlar.find((x) => x.emirId === ustId && x.opNo === a.opNo && x.tur === a.tur && x.id < (ilkAdim.get(id) ?? 0) && x.sira >= (bolunmeSira ?? 0));
      if (y === undefined) return undefined;
      const k = kayit.get(y.id);
      if (k !== undefined) return k;
    }
    return undefined;
  };
  const asil = (id: number, derinlik: number): AdimAsli | null => {
    const a = adimlar.get(id);
    if (a === undefined || derinlik > 50) return null;
    const k = kaydi(a);
    if (k === undefined) return { opNo: a.opNo, sayilan: true };
    const kok = asil(k.h.isEmriId, derinlik + 1);
    if (kok === null) return null;
    // Rework adımının tekrarı da reworktür.
    const kabul = k.rol === 'kalite' && (k.h.karar === 'kabul' || k.h.karar === 'sartli_kabul');
    return { opNo: kok.opNo, sayilan: kok.sayilan && (k.rol === 'tekrar' || kabul) };
  };
  return new Map(d.adimlar.flatMap((a) => { const x = asil(a.id, 0); return x === null ? [] : [[a.id, x] as const]; }));
}
export function adimToplamlari(adimlar: readonly AileAdimi[], asillar: ReadonlyMap<number, AdimAsli>): Map<number, AdimToplami> | null {
  const toplamlar = new Map<number, AdimToplami>();
  for (const a of adimlar) {
    if (a.saglam === 0 && a.hurda === 0) continue;
    const y = asillar.get(a.id);
    if (y === undefined) return null;
    const t = toplamlar.get(y.opNo) ?? { saglam: 0n, hurda: 0n };
    toplamlar.set(y.opNo, { saglam: t.saglam + (y.sayilan ? BigInt(a.saglam) * 1000n : 0n), hurda: t.hurda + BigInt(a.hurda) * 1000n });
  }
  return toplamlar;
}

// Ailenin sayımından stoğu hesaplanamayan işler; kayıttan görülür.
export function aileEngeli(d: { kokId: number; emirler: readonly Pick<AileEmri, 'id' | 'malzemeNo' | 'parcaKolu'>[]; adimlar: readonly AileAdimi[]; hareketler: readonly { fasonRed: boolean }[] }): 'malzemesiz' | 'alt-parca' | 'carpanli' | 'sinirli-sayim' | 'fason-red' | null {
  if (d.emirler.find((e) => e.id === d.kokId)?.malzemeNo == null) return 'malzemesiz';
  if (d.adimlar.some((a) => a.altParca)) return 'alt-parca';
  if (d.emirler.some((e) => e.parcaKolu)) return 'carpanli';
  if (d.adimlar.some((a) => a.sinirli)) return 'sinirli-sayim';
  // Dönüş adedi reddedileni de sayar, stok onu ürüne çevirmez; kaçının reddedildiği hareketten adede çevrilemez.
  return d.hareketler.some((h) => h.fasonRed) ? 'fason-red' : null;
}
// Planı kökün adımı verir; kökten silinmişse kopyası. İşe sonradan eklenen adım da rotadadır, hatalı parçanın adımları değildir.
export function aileRotasi(kokId: number, adimlar: readonly AileAdimi[], asillar: ReadonlyMap<number, AdimAsli>): { rota: AileAdimi[]; onculler: Map<number, number[] | null> } {
  const rotaAdimlari = adimlar.filter((a) => (a.tur === 'rota' || a.tur === 'ek') && asillar.get(a.id)?.opNo === a.opNo && !a.kontrolDisi).sort((a, b) => Number(b.emirId === kokId) - Number(a.emirId === kokId) || a.sira - b.sira);
  const rota = [...new Map(rotaAdimlari.map((a) => [a.opNo, a] as const).reverse()).values()].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
  // Bütün parçası hatalı ayrılan işte sonraki adımın öncülü tekrar adımıdır; parça rotada aslından gelir.
  const onculler = new Map(rota.map((a) => [a.opNo, a.onculler === null ? null : [...new Set(a.onculler.flatMap((id) => asillar.get(id)?.opNo ?? []))].sort((x, y) => x - y)]));
  return { rota, onculler };
}

// x'e pay eklenir, işareti değişmeden sıfırda durur.
const sifirdan = (x: bigint, pay: bigint): bigint => (x < 0n ? (x + pay < 0n ? (pay > 0n ? x + pay : x) : 0n) : pay < 0n ? (x + pay > 0n ? x + pay : 0n) : x);
const mutlak = (x: bigint): bigint => (x < 0n ? -x : x);
const anahtar = (y: StokYeri): string => `${String(y.malzemeId)}|${String(y.statuId)}`;

// Sayımın ve fason dönüşünün stoğa yazdığı hareketlerin açıklama başlığı. Başka bir yoldan gelen, parçanın hâlini değiştiren hareketin
// gerektirdiği bilinmez: iş hesaplanmaz. Yeni bir yol eklenirse boş fark değil "hesaplanmadı" çıkar.
export const TANINAN_HAREKETLER: ReadonlySet<string> = new Set(['Üretim sayımı', 'Hurda sayımı', 'Fason dönüşü', 'Elle verilen stoğa alındı']);
// Hesabın dayandığı kabul bozuksa nedeni: tanınmayan hareket; sayılmadan geçilen adım (rota iş açıkken değişmiştir); rotanın bilmediği malzeme.
export function hesapEngeli(d: { aciklamalar: readonly string[]; malzemeler: ReadonlySet<number>; adimlar: readonly { opNo: number; onculler: readonly number[] }[]; toplamlar: ReadonlyMap<number, AdimToplami>; yazilan: readonly (StokYeri & { net: bigint })[] }): IsStokNedeni | null {
  if (d.aciklamalar.some((a) => !TANINAN_HAREKETLER.has(a))) return 'taninmayan-hareket';
  const sayilan = (op: number): AdimToplami => d.toplamlar.get(op) ?? { saglam: 0n, hurda: 0n };
  if (d.adimlar.some((a) => sayilan(a.opNo).saglam + sayilan(a.opNo).hurda > 0n && a.onculler.some((o) => sayilan(o).saglam === 0n))) return 'atlanan-adim';
  return d.yazilan.some((y) => y.net !== 0n && !d.malzemeler.has(y.malzemeId)) ? 'malzeme-degisti' : null;
}

export function gerekenleriTopla(d: { urunId: number; adimlar: readonly { opNo: number; toplam: AdimToplami; plan: UretimAdimPlani; gelenler: readonly GelenParca[] }[] }): GerekenHareket[] {
  const yerler = new Map<string, GerekenHareket>();
  const ekle = (malzemeId: number, statuId: number | null, net: bigint, birim: string | undefined): void => {
    const k = anahtar({ malzemeId, statuId }), x = yerler.get(k) ?? { malzemeId, statuId, net: 0n, birim: 0n, kesirli: false };
    const bir = birim === undefined ? 1000n : adetMiktari(1000n, birim);
    yerler.set(k, { ...x, net: x.net + net, birim: bir > x.birim ? bir : x.birim, kesirli: x.kesirli || birim !== undefined });
  };
  for (const { toplam, plan, gelenler } of d.adimlar) {
    for (const s of plan.sarflar) ekle(s.malzemeId, s.statuId, -s.miktar, s.birim);
    if (plan.cevirme !== null) {
      ekle(plan.cevirme.malzemeId, plan.cevirme.kaynakStatuId, -plan.cevirme.miktar, plan.cevirme.birim);
      ekle(plan.cevirme.malzemeId, plan.cevirme.hedefStatuId, plan.cevirme.miktar, plan.cevirme.birim);
    }
    if (plan.giris !== null) ekle(plan.giris.malzemeId ?? d.urunId, plan.giris.statuId ?? null, plan.giris.miktar, undefined);
    if (toplam.hurda !== 0n) for (const p of gelenler) ekle(p.malzemeId, p.statuler[0] ?? null, -adetMiktari(oranliAdet(toplam.hurda, p.oran), p.miktar, p.bolen), p.miktar);
  }
  return [...yerler.values()];
}

// Elle verilen, işin girdisidir ama sayımın hareketi değildir: zincirde o kadar eksik hareket beklenir. Hangi parçanın elle verilenden yapıldığı iş
// sürerken bilinmez; iş kapanınca yalnız hammaddede kalır.
export function aileFarklari(d: { gereken: readonly GerekenHareket[]; yazilan: readonly YazilanHareket[]; sayimlar: number; kapali: boolean }): AileFarki[] {
  const gereken = new Map(d.gereken.map((g) => [anahtar(g), g])), yazilan = new Map(d.yazilan.map((y) => [anahtar(y), y]));
  const elle = new Map<number, bigint>();
  for (const y of d.yazilan) if (y.elle !== 0n) elle.set(y.malzemeId, (elle.get(y.malzemeId) ?? 0n) + y.elle);
  const farklar: AileFarki[] = [];
  for (const k of new Set([...gereken.keys(), ...yazilan.keys()])) {
    const g = gereken.get(k), y = yazilan.get(k), yer = (g ?? y)!;
    const olan = y?.net ?? 0n, beklenen = g?.net ?? 0n, verilen = elle.get(yer.malzemeId) ?? 0n;
    let enAz = beklenen, enCok = beklenen;
    if (verilen > 0n) {
      // Hammaddeden, elle verilen kadarı çekilmez; ara hâlde elle verilenden yapılan parça stokta görünmez, ama hiçbir hâl eksiye düşmez.
      if (yer.statuId === null) { enCok = sifirdan(beklenen, verilen); if (d.kapali) enAz = enCok; } else enAz = sifirdan(beklenen, -verilen);
    }
    const fark = olan < enAz ? olan - enAz : olan > enCok ? olan - enCok : 0n;
    const bir = g?.birim ?? 0n, sinir = bir > 1n ? bir - 1n : 0n, sayimPayi = BigInt(d.sayimlar) * 2n;
    const pay = g?.kesirli === true ? (sayimPayi < sinir ? sayimPayi : sinir) : 0n;
    if (mutlak(fark) > pay) farklar.push({ malzemeId: yer.malzemeId, statuId: yer.statuId, gereken: fark < 0n ? enAz : enCok, yazilan: olan, fark });
  }
  return farklar;
}
