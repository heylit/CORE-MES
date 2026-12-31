import type { Db } from '#cekirdek/db.ts';
import type { BakiyeSatiri, KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { emirDurumlari, emirMalzemeleri, emirNolari } from '../../uretim-emirleri/disari.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { binde, bindenMetin, cikisOnerisi, RAFA_HEDEF_TURLERI, type HamDeposu, type KapaliEksi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam, EksiSatiri, YoldakiHam } from '../sorgular.ts';
import { emirleriyle } from './kol-emri.ts';
import { lotsuzEksiler, type LotsuzEksi } from './lotsuz-eksi.ts';
import { emirNoDe, emirNoHaritasi, sktBugun } from './ortak.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { depoIstasyonlari } from './rafa.ts';
import { ayrilmamisHam } from './rezerve.ts';
import { statuler } from './adim-plani.ts';

// 5812: bitmiş ya da iptal edilmiş işlerin eksileri, işin adıyla. Yalnız okur: hangi işin eksisi olduğunu lotsuzEksiler, kapatan yolu 5060'ın kuralı
// söyler (depo, işin istasyondaki eksisi kadar ham maddeyi iş adına gönderir); burada stok kuralı yazılmaz.
const DEPO_TURLERI: ReadonlySet<string> = new Set<KonumTuru>(['kabul', ...RAFA_HEDEF_TURLERI]);
const yerNo = (y: { malzemeId: number; konumId: number; statuId: number | null }): string => [y.malzemeId, y.konumId, y.statuId].join(':');
const artan = (x: bigint): bigint => (x > 0n ? x : 0n);
const lotsuzMu = (s: Pick<EksiSatiri, 'partiId' | 'kaliteDurumu'>): boolean => s.partiId === null && s.kaliteDurumu === 'serbest';
type Kapali = { satir: EksiSatiri; uretimEmriId: number; durum: 'bitti' | 'iptal'; eksi: bigint };

async function kapalilar(db: Db, satirlar: readonly EksiSatiri[]): Promise<Kapali[]> {
  const yerler = new Map(satirlar.filter(lotsuzMu).map((s) => [yerNo(s), s]));
  const eksiler = (await lotsuzEksiler(db, [...new Set([...yerler.values()].map((s) => s.malzemeId))], { halsiz: true })).filter((x) => yerler.has(yerNo(x)));
  const durumlar = await emirDurumlari(db, [...new Set(eksiler.flatMap((x) => [...x.eksiler.keys()]))]);
  return eksiler.flatMap((x) => [...x.eksiler].flatMap(([uretimEmriId, eksi]): Kapali[] => {
    const durum = durumlar.get(uretimEmriId);
    return durum === 'bitti' || durum === 'iptal' ? [{ satir: yerler.get(yerNo(x))!, uretimEmriId, durum, eksi }] : [];
  })).sort((a, b) => a.uretimEmriId - b.uretimEmriId || a.satir.id - b.satir.id);
}

// Döner: eksi satırlar, satırın kapanmış işlerce açıklanan eksisi ve ilk `sinir` işin ayrıntısı. yollu: eksiyi kapatacak malzeme de okunur; menü
// sayacı yalnız saydığından okumaz.
export async function kapaliIslerinEksileri(db: Db, g: { sinir: number; yollu: boolean }): Promise<{ satirlar: EksiSatiri[]; aciklanan: Map<number, bigint>; eksiler: KapaliEksi[]; toplam: number }> {
  const satirlar = await sorgular.eksiSatirlari(db);
  const hepsi = satirlar.length === 0 ? [] : await kapalilar(db, satirlar);
  const aciklanan = new Map<number, bigint>();
  for (const k of hepsi) aciklanan.set(k.satir.id, (aciklanan.get(k.satir.id) ?? 0n) + k.eksi);
  const l = hepsi.slice(0, g.sinir);
  if (l.length === 0) return { satirlar, aciklanan, eksiler: [], toplam: 0 };
  const emirler = [...new Set(l.map((k) => k.uretimEmriId))];
  const malzemeler = [...new Set(l.map((k) => k.satir.malzemeId))];
  const nolar = await emirNolari(db, emirler);
  const urunler = await emirMalzemeleri(db, emirler);
  const kartlar = await malzemeOzetleri(db, malzemeler);
  const adlar = await istasyonAdlari(db, l.flatMap((k) => k.satir.istasyonId ?? []));
  const depolar = await depoIstasyonlari(db);
  const oplar = l.some((k) => k.satir.statuId !== null) ? new Map((await statuler(db)).statuler.map((s) => [s.id, /-o(\d+)$/.exec(s.kaynakAdim)?.[1]])) : new Map<number, string>();
  // Ham madde üretim istasyonunda eksiyse iş adına gönderilerek kapanır; depoda, firmada ya da işin kendi ürününde bu yol yoktur.
  const turu = ({ satir: s, uretimEmriId }: Kapali): KapaliEksi['tur'] => (s.statuId !== null ? 'parca'
    : s.konumTur === 'istasyon' && s.istasyonId !== null && !depolar.includes(s.istasyonId) && urunler.get(uretimEmriId)?.malzemeNo !== s.malzemeId ? 'ham' : 'diger');
  const hamlar = l.filter((k) => turu(k) === 'ham');
  const yoldakiler = await sorgular.yoldakiHamlar(db, [...new Set(hamlar.map((k) => k.satir.malzemeId))]);
  const yoldaki = (k: Kapali): bigint => yoldakiler.reduce((t, y) => (y.uretimEmriId === k.uretimEmriId && y.malzemeId === k.satir.malzemeId && y.hedefKonumId === k.satir.konumId ? t + binde(y.miktar) : t), 0n);
  // Alınınca eksiyi kapatmaz; bu iş için yola çıktıysa ikinci gönderim rafı iki kez düşürür.
  const issizYolda = ({ satir: s }: Kapali): bigint => yoldakiler.reduce((t, y) => (y.uretimEmriId === null && y.partiId !== null && y.malzemeId === s.malzemeId && y.hedefKonumId === s.konumId ? t + binde(y.miktar) : t), 0n);
  const acik = hamlar.map((k) => ({ ...k, kalan: artan(k.eksi - yoldaki(k)) })).filter((k) => k.kalan > 0n);
  const yollar = g.yollu ? await kapatanMalzeme(db, acik, yoldakiler, depolar) : null;
  return {
    satirlar, aciklanan, toplam: hepsi.length,
    eksiler: l.map((k): KapaliEksi => {
      const { satir: s, uretimEmriId, durum, eksi } = k, yol = yollar?.get(`${String(uretimEmriId)}:${String(s.id)}`), op = s.statuId === null ? undefined : oplar.get(s.statuId);
      return {
        uretimEmriId, emirNo: nolar.get(uretimEmriId) ?? `#${String(uretimEmriId)}`, durum, malzemeId: s.malzemeId, malzeme: kartlar.get(s.malzemeId)?.ad ?? kartlar.get(s.malzemeId)?.kod ?? null, birim: kartlar.get(s.malzemeId)?.birim ?? null,
        konumId: s.konumId, yer: (s.istasyonId === null ? undefined : adlar.get(s.istasyonId)) ?? s.konumKod, istasyonId: s.istasyonId, statuId: s.statuId, tur: turu(k), opNo: op === undefined ? null : Number(op), eksi,
        yolda: turu(k) === 'ham' ? yoldaki(k) : 0n, issizYolda: turu(k) === 'ham' ? issizYolda(k) : 0n, iade: yol?.iade ?? 0n, depo: yol?.depo ?? null,
      };
    }),
  };
}

type Acik = Kapali & { kalan: bigint };
// Eksiyi kapatacak malzeme: istasyona iş yazılmadan gelmiş lot (önce depoya döner) ve depodaki lotlar. Bütün malzemeler birlikte okunur.
async function kapatanMalzeme(db: Db, acik: readonly Acik[], yoldakiler: readonly YoldakiHam[], depolar: readonly number[]): Promise<Map<string, { iade: bigint; depo: HamDeposu }>> {
  const malzemeler = [...new Set(acik.map((k) => k.satir.malzemeId))];
  if (malzemeler.length === 0) return new Map();
  const cikan = (x: BakiyeHam): bigint => yoldakiler.reduce((t, y) => (y.malzemeId === x.malzemeId && y.kaynakKonumId === x.konumId && y.partiId === x.partiId && y.kaliteDurumu === x.kaliteDurumu ? t + binde(y.miktar) : t), 0n);
  const depoKonumlari = new Set(depolar.length === 0 ? [] : (await sorgular.istasyonKonumlari(db, depolar)).map((k) => k.konumId));
  const satirlar = (await emirleriyle(db, await sorgular.malzemelerinBakiyeleri(db, malzemeler))).filter((x) => x.statuId === null)
    .map((x) => ({ ...x, serbest: artan(binde(x.miktar) - cikan(x)) })).filter((x) => x.serbest > 0n);
  const istasyonlar = new Set(acik.map((k) => k.satir.konumId));
  const sahipsiz = new Map<string, bigint>();
  for (const x of satirlar.filter((y) => istasyonlar.has(y.konumId) && y.partiId !== null && y.uretimEmriId === null && y.kaliteDurumu === 'serbest')) {
    const netler = await sorgular.yerdekiEmirNetleri(db, { ...x, kaliteDurumu: 'serbest' });
    const kalan = artan(x.serbest - netler.reduce((t, n) => t + artan(binde(n.net)), 0n));
    sahipsiz.set(yerNo(x), (sahipsiz.get(yerNo(x)) ?? 0n) + kalan);
  }
  const depoda = satirlar.filter((x) => DEPO_TURLERI.has(x.konumTur) || depoKonumlari.has(x.konumId));
  const lotlar = depoda.filter((x) => x.partiId !== null && x.uretimEmriId === null && x.kaliteDurumu === 'serbest');
  const lotEmirleri = await sorgular.hammaddeLotEmirleri(db, lotlar.flatMap((x) => x.partiId ?? []));
  const isaret = await oneriIsaretleri(db, lotlar, acik.map((k) => k.uretimEmriId));
  const sonuc = new Map<string, { iade: bigint; depo: HamDeposu }>();
  for (const k of acik) {
    const { malzemeId } = k.satir, no = yerNo(k.satir);
    const burada = sahipsiz.get(no) ?? 0n;
    const iade = burada < k.kalan ? burada : k.kalan;
    sahipsiz.set(no, burada - iade);
    sonuc.set(`${String(k.uretimEmriId)}:${String(k.satir.id)}`, { iade, depo: await hamDeposu(db, k, depoda.filter((x) => x.malzemeId === malzemeId), {
      uygun: lotlar.filter((x) => x.malzemeId === malzemeId && (lotEmirleri.get(x.partiId!) ?? k.uretimEmriId) === k.uretimEmriId).map((x) => ({ ...x, ...isaret(x, k.uretimEmriId), bakiyeId: x.id, miktar: bindenMetin(x.serbest), partiEtiketi: null,
        // Depo istasyonu da depodur; çıkış önerisi istasyondaki malzemeyi önermez.
        konumTur: depoKonumlari.has(x.konumId) ? 'depo_zemini' : x.konumTur })),
      gerek: k.kalan - iade,
    }) });
  }
  return sonuc;
}
type DepoLotu = BakiyeHam & { bakiyeId: number; partiEtiketi: string | null; onerilmez?: true };
async function hamDeposu(db: Db, k: Acik, depoda: readonly (BakiyeHam & { serbest: bigint })[], g: { uygun: readonly DepoLotu[]; gerek: bigint }): Promise<HamDeposu> {
  const bos = (hal: HamDeposu['hal']): HamDeposu => ({ hal, gonderilir: 0n, ayrildi: false, lot: null });
  const o = cikisOnerisi(g.uygun, bindenMetin(g.gerek > 0n ? g.gerek : k.kalan), sktBugun());
  const ilk = o.oneriler[0];
  if (ilk === undefined) {
    const varMi = (kalite: KaliteDurumu, lotlu: boolean): boolean => depoda.some((x) => x.kaliteDurumu === kalite && (x.partiId !== null) === lotlu);
    return bos(varMi('serbest', true) ? 'verilemez' : varMi('karar_bekliyor', true) ? 'karar' : varMi('sartli', true) ? 'sartli' : varMi('serbest', false) ? 'lotsuz' : 'yok');
  }
  const mevcut = binde(o.mevcut), lot = g.uygun.find((x) => x.bakiyeId === ilk.bakiyeId)!;
  const hak = await ayrilmamisHam(db, { malzemeId: k.satir.malzemeId, uretimEmriId: k.uretimEmriId, istenen: k.kalan, sahipli: lot.sahipFirmaId !== null });
  if (hak <= 0n) return bos('ayrili');
  return { hal: 'var', gonderilir: hak < mevcut ? hak : mevcut, ayrildi: hak < mevcut, lot: { konumId: lot.konumId, konumKod: lot.konumKod, partiId: lot.partiId! } };
}

// Malzeme kartının eksi satırları: eksi hangi işlerin. Açık iş de yazılır; işi bilinmeyen eksi yazılmaz.
export async function eksilerinIsleri(db: Db, malzemeId: number, satirlar: readonly BakiyeHam[]): Promise<(x: BakiyeHam) => Pick<BakiyeSatiri, 'eksiIsler'>> {
  const eksiler = satirlar.filter((x) => binde(x.miktar) < 0n && lotsuzMu(x));
  if (eksiler.length === 0) return () => ({});
  const yerler = new Map<string, LotsuzEksi>((await lotsuzEksiler(db, [malzemeId], { halsiz: true })).map((x) => [yerNo(x), x]));
  const emirler = eksiler.flatMap((x) => [...(yerler.get(yerNo(x))?.eksiler.keys() ?? [])]);
  const durumlar = await emirDurumlari(db, emirler), nolar = await emirNoHaritasi(db, emirler);
  return (x) => {
    const l = eksiler.includes(x) ? [...(yerler.get(yerNo(x))?.eksiler ?? [])] : [];
    return l.length === 0 ? {} : { eksiIsler: l.sort(([a], [b]) => a - b).map(([id, m]) => {
      const durum = durumlar.get(id);
      return { uretimEmriId: id, emirNo: emirNoDe(nolar, id) ?? `#${String(id)}`, durum: durum === 'bitti' || durum === 'iptal' ? durum : 'acik', miktar: bindenMetin(m) };
    }) };
  };
}
