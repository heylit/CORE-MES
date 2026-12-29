// Mal kabul ve kalite kararı: kararı sonradan verilmiş lot düzeltmede yerini yeni lota bırakmaz; elle yazılan fason dönüşü firmadaki kaliteyle girer.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { birimli } from './eksi-kalite.ts';
import { KALITE_DURUMU_ADI, kaliteyeDagit } from './fason.ts';
import { binde } from './ortak.ts';

export interface EskiKabulSatiri {
  malzemeId: number; malzemeAdi: string; birim: string | null; miktar: string; konumId: number | null; partiId: number | null; lotNo: string | null;
  tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  // Lottan girişten sonra karar almış ve serbest bırakılmamış miktar; lota bugüne kadar giren toplam.
  kararAlan: bigint; lotaGiren: bigint;
  // Fasondan kendi lotuna dönen satır: kabulü kalkınca parça lottan çıkmaz, kararıyla firmaya döner (geriVerilecekler).
  kendiLotu: boolean;
  // Satın alma ya da "diğer" kabulünün stok satırı: yeniden girilince giriş kontrolüne kendisi gider (yeniden-giris.ts).
  kendiligindenKontrole: boolean;
}
interface PartiBilgisi { tedarikciPartiNo?: string | null | undefined; dokumNo?: string | null | undefined; sertifikaNo?: string | null | undefined }
export interface DogruKabulSatiri { malzemeId: number; miktar: string; konumId: number | null; partiId: number | null; parti: PartiBilgisi | null }

export interface KabulKaliteEngeli { ileti: string; alan: string }
const YENIDEN_GIRIN = "belgeyi iptal edip doğrusuyla yeniden girin; reddi yeni lotta Kalite Merkezi'nde yeniden verin.";
const kararliLot = (e: EskiKabulSatiri): string => `${e.malzemeAdi}: ${e.lotNo ?? 'bu'} lotundan ${birimli(e.kararAlan, e.birim)} reddedildi, karar bekliyor ya da şartlı kabul edildi`;

// Doğru satır (sıra no) → eski satır (sıra no), yalnız kararı olan lotlarda. Gövdede eski satırın kimliği yoktur: aynı kartın satırları sırayla
// eşlenir, bu yüzden kararı olan kartta satır sayısı değişmez.
// Kabulün tamamı kalkıyorsa (iptal, 0, başka kart) lot boşalır: kararı alan parça da o kabulle gelmemiştir.
export function kararliSatirEslemesi(eski: readonly EskiKabulSatiri[], dogru: readonly DogruKabulSatiri[]): { esleme: Map<number, number>; bosalanlar: number[] } | { engel: KabulKaliteEngeli } {
  const esleme = new Map<number, number>();
  const kalan = new Map<number, bigint>();
  const no = <T extends { malzemeId: number }>(l: readonly T[], m: number): number[] => l.flatMap((x, i) => (x.malzemeId === m ? [i] : []));
  for (const m of new Set(eski.filter((e) => e.kararAlan > 0n).map((e) => e.malzemeId))) {
    const eskiler = no(eski, m), dogrular = no(dogru, m);
    const kararli = eski[eskiler.find((i) => eski[i]!.kararAlan > 0n)!]!;
    if (dogrular.length > 0 && dogrular.length !== eskiler.length) return { engel: { ileti: `${kararliLot(kararli)}; bu malzemenin satırı eklenemez ya da silinemez. Gelmeyen satırın miktarını 0 yazın.`, alan: 'satirlar' } };
    for (const [sira, i] of eskiler.entries()) {
      const e = eski[i]!, d = dogrular[sira];
      if (e.kararAlan <= 0n || e.partiId === null) continue;
      if (!e.kendiLotu) kalan.set(e.partiId, (kalan.get(e.partiId) ?? e.lotaGiren) - binde(e.miktar) + binde(d === undefined ? '0' : dogru[d]!.miktar));
      if (d === undefined) continue;
      const y = dogru[d]!, alan = `satirlar.${String(d)}`;
      if (y.partiId !== null && y.partiId !== e.partiId) return { engel: { ileti: `${kararliLot(e)}; satır başka lota yazılamaz.`, alan: `${alan}.partiId` } };
      const farkli = (['tedarikciPartiNo', 'dokumNo', 'sertifikaNo'] as const).find((k) => (y.parti?.[k] ?? '') !== '' && y.parti?.[k] !== e[k]);
      if (farkli !== undefined) return { engel: { ileti: `${kararliLot(e)}; lotun parti, döküm ve sertifika numarası değişmez. Yanlışsa ${YENIDEN_GIRIN}`, alan: `${alan}.parti` } };
      if (y.konumId !== null && y.konumId !== e.konumId && binde(y.miktar) !== 0n) return { engel: { ileti: `${kararliLot(e)}; kabul yeri bu belgede değişmez. Parçayı Stok Merkezi'nden taşıyın.`, alan: `${alan}.konumId` } };
      esleme.set(d, i);
    }
  }
  for (const [partiId, lotta] of kalan) {
    if (lotta <= 0n) continue;
    const i = eski.findIndex((e) => e.partiId === partiId), e = eski[i]!, d = [...esleme].find(([, x]) => x === i)?.[0];
    const belgeden = [...esleme].some(([y, x]) => eski[x]!.partiId === partiId && binde(dogru[y]!.miktar) > 0n);
    const yol = belgeden ? `Doğrusu buysa ${YENIDEN_GIRIN}` : 'Lota giren öbür kabulü önce düzeltin.';
    if (lotta < e.kararAlan) return { engel: { ileti: `${kararliLot(e)}; lotta ${birimli(lotta, e.birim)} kalamaz. ${yol}`, alan: d === undefined ? 'satirlar' : `satirlar.${String(d)}.miktar` } };
  }
  const bosalanlar = [...kalan].flatMap(([partiId, lotta]) => (lotta <= 0n ? [partiId] : []));
  return { esleme: new Map([...esleme].filter(([, i]) => !bosalanlar.includes(eski[i]!.partiId!))), bosalanlar };
}
export const kararliLotUyarisi = (e: EskiKabulSatiri): string => `${kararliLot(e)}. Düzeltme aynı lota yazıldı, karar değişmedi.`;

const YENIDEN_KARAR = "Kalite Merkezi'nde yeniden karar verin";
// baskaSatirVar: aynı düzeltmede yazılan satır başka karta geçmiş olabilir; giriş kontrolüne yalnız aynı kart kendiliğinden gider.
export const bosalanLotUyarisi = (e: EskiKabulSatiri, baskaSatirVar: boolean): string => `${kararliLot(e)}. Kabul kalkınca bu parça da stoktan çıktı; ${!e.kendiligindenKontrole ? `yeniden girilen kabulde ${YENIDEN_KARAR}.`
  : `aynı kartla yeniden girerken irsaliye ya da parti no yazın, Kalite'ye kendiliğinden düşer.${baskaSatirVar ? ` Başka kartla girildiyse ${YENIDEN_KARAR}.` : ''}`}`;
export const uretimdekiLotUyarisi = (e: EskiKabulSatiri): string => `${kararliLot(e)}. Lot üretime girdiği için bu parça kabulle birlikte stoktan çıkmadı; kararı değişmedi.`;
export const REDDIN_CIKISI_VAR = (e: EskiKabulSatiri): string => `${kararliLot(e)} ve bir bölümü stoktan çıktı; kabulü kaldırılamaz. Önce bu parçanın çıkışını Stok Merkezi'nde geri alın.`;

// Gönderimi kayıtlı olmayan fason dönüşü. null: firmadakinin hepsi serbest, satır bugünkü yoldan yazılır. Kapıya gelen mal geri çevrilmez:
// firmadakinden fazlası serbest sayılır ve eksi onayı ister.
export function elleDonusPaylari(satirlar: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[], miktar: bigint): { kaliteDurumu: KaliteDurumu; miktar: bigint }[] | null {
  if (satirlar.every((s) => s.kaliteDurumu === 'serbest' || binde(s.miktar) <= 0n)) return null;
  const tam = kaliteyeDagit(satirlar, miktar);
  if (tam !== null) return tam;
  const kusurlu = satirlar.filter((s) => s.kaliteDurumu !== 'serbest' && binde(s.miktar) > 0n);
  const toplam = kusurlu.reduce((t, s) => t + binde(s.miktar), 0n);
  return [...kaliteyeDagit(kusurlu, toplam)!, { kaliteDurumu: 'serbest', miktar: miktar - toplam }];
}
export const ELLE_DONUS_ETIKETE_BAKIN = 'Dönen parçanın etiketine bakın; sağlamsa Kalite Merkezi\'nde serbest bırakılır.';

// Kendi lotuna dönen parçanın kabulü kalkarken geri giden. Girişin tersi, parçayı girdiği kalitede arar; o arada karar almış parça ise
// bugünkü kalitesindedir ve onunla firmaya döner.
export const kendiLotunaDonduMu = (s: { malzemeId: number; partiId: number | null; fasonCikisHareketId: number | null; fasonMalzemeId: number | null; fasonPartiId: number | null }): boolean =>
  s.fasonCikisHareketId !== null && s.fasonMalzemeId === s.malzemeId && s.fasonPartiId === s.partiId;

// Parçanın kabul yerinden bakınca hâli: başka kalitede olan kalitesiyle, girdiği kalitede karantinaya taşınmış olan 'karantinada' ile anılır.
export type DonenHal = KaliteDurumu | 'karantinada';
export interface DonenHareketi { id: number; miktar: string; kaynak: DonenHal | null; hedef: DonenHal | null }
// Bu girişle gelip girdiği hâlden çıkmış parça, bugünkü hâline göre. Hareketin ucu depo dışındaysa (firma, stoktan çıkış) null'dur: girişten önce
// kusurlu duran, firmada karar alan ve sonradan kararıyla giren parça bu girişin değildir. Bir hâlden çıkan önce eskiden sayılır.
export function giristenSonraCevrilen(hareketler: readonly DonenHareketi[], giris: number, girdigi: KaliteDurumu): Map<DonenHal, bigint> {
  const eski = new Map<DonenHal, bigint>(), yeni = new Map<DonenHal, bigint>();
  const ekle = (m: Map<DonenHal, bigint>, k: DonenHal, x: bigint) => m.set(k, (m.get(k) ?? 0n) + x);
  const al = (m: Map<DonenHal, bigint>, k: DonenHal, enCok: bigint): bigint => {
    const olan = m.get(k) ?? 0n, x = olan < enCok ? olan : enCok;
    ekle(m, k, -x);
    return x;
  };
  for (const h of [...hareketler].sort((a, b) => a.id - b.id)) {
    if (h.kaynak === h.hedef) continue;
    const m = binde(h.miktar);
    let buGiristen = 0n;
    if (h.kaynak === girdigi) buGiristen = h.id > giris ? m : 0n;
    else if (h.kaynak !== null) buGiristen = al(yeni, h.kaynak, m - al(eski, h.kaynak, m));
    if (h.hedef === null || h.hedef === girdigi) continue;
    ekle(yeni, h.hedef, buGiristen);
    ekle(eski, h.hedef, m - buGiristen);
  }
  return yeni;
}

// yolda: satırın yoldaki teslime ayrılmış bölümü; miktarın içindedir.
export interface DonusYeri { konumId: number; kaliteDurumu: KaliteDurumu; miktar: string; yolda: string }
export interface GeriVerilen { konumId: number; kaliteDurumu: KaliteDurumu; miktar: bigint }
// Kabul yerinde eksik kalan kadarı, en sıkı kaliteden başlayarak. Yetmeyen kısım için girişin tersi eksi onayını sorar.
export function geriVerilecekler(yerler: readonly DonusYeri[], g: { konumId: number; kalite: KaliteDurumu; miktar: bigint }, cevrilen: ReadonlyMap<DonenHal, bigint>, yoldakiDahil = false): GeriVerilen[] {
  const olan = (y: DonusYeri): bigint => binde(y.miktar) - (yoldakiDahil ? 0n : binde(y.yolda));
  const eldeki = yerler.filter((y) => y.konumId === g.konumId && y.kaliteDurumu === g.kalite).reduce((t, y) => t + olan(y), 0n);
  let eksik = g.miktar - (eldeki > 0n ? eldeki : 0n);
  const sonuc: GeriVerilen[] = [];
  for (const k of ['red', 'karar_bekliyor', 'sartli', 'serbest'] as const) {
    let kalan = cevrilen.get(k === g.kalite ? 'karantinada' : k) ?? 0n;
    for (const y of yerler.filter((x) => x.kaliteDurumu === k && !(k === g.kalite && x.konumId === g.konumId))) {
      const miktar = [eksik, kalan, olan(y)].reduce((a, b) => (a < b ? a : b));
      if (miktar <= 0n) continue;
      sonuc.push({ konumId: y.konumId, kaliteDurumu: k, miktar });
      eksik -= miktar;
      kalan -= miktar;
    }
  }
  return sonuc;
}
const KALITE_SIKILIGI: Record<KaliteDurumu, number> = { red: 0, karar_bekliyor: 1, sartli: 2, serbest: 3 };
// Düzeltilen satır girdiği kaliteyle yazılır: artan adet firmadaki kusurludan gelirse o parça depoya sağlam girerdi.
export const firmadaKarariOlanVar = (firmada: readonly { kaliteDurumu: KaliteDurumu; miktar: string }[], girdigi: KaliteDurumu): boolean =>
  firmada.some((s) => binde(s.miktar) > 0n && KALITE_SIKILIGI[s.kaliteDurumu] < KALITE_SIKILIGI[girdigi]);
export const ARTIRMA_YERINE_YENIDEN_KABUL = (malzeme: string): string => `${malzeme}: firmada kalite kararı verilmiş parça var, adet bu belgede artırılamaz. Belgeyi iptal edip doğru adetle yeniden kabul edin; parça kararıyla girer.`;
export const firmayaDonduUyarisi = (malzeme: string, birim: string | null, l: readonly GeriVerilen[]): string =>
  `${malzeme}: ${[...new Set(l.map((x) => x.kaliteDurumu))].map((k) => `${birimli(l.filter((x) => x.kaliteDurumu === k).reduce((t, x) => t + x.miktar, 0n), birim)} ${KALITE_DURUMU_ADI[k]}`).join(', ')} olarak firmaya döndü; yeniden kabulde aynı durumla girer.`;
