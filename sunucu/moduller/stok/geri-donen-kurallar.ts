import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bindenMetin } from './kurallar.ts';

// 5488: elle geri alınan çıkışla stoğa kullanılabilir dönen malzeme (saf hesap). Miktarlar stok biriminde, binde tam sayıdır.

// cikisZamani: lottan geri alınan ilk çıkışın zamanı; sonra verilmiş karar çıkan malzemeyi görmemiştir.
export interface GeriDonen {
  partiId: number; lotNo: string; birim: string; cikisZamani: string;
  konumId: number; statuId: number | null; kalite: 'serbest' | 'sartli'; miktar: bigint; uretimEmriId: number | null;
  // Ayrılmış hatalı parça, kararıyla lotuna döndü (5504).
  kararli?: true;
  // O karar şartlı kabul: parça uygunsuzluktan önce şartlı sayılır, kayıt kapanınca şartlı döner.
  sartliKabul?: true;
}
// Lot için kişiye söylenen; serbest: malzeme kullanılabilir hâlde girdi.
export interface GeriDonenNotu { metin: string; serbest: boolean }
export type DonenLot = Pick<GeriDonen, 'partiId' | 'lotNo' | 'birim' | 'cikisZamani'>;
export interface YazilanHareket {
  partiId: number | null; hedefPartiId: number | null; kaynakKonumId: number | null; hedefKonumId: number | null; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKaliteDurumu: KaliteDurumu | null; hedefKaliteDurumu: KaliteDurumu | null; miktar: bigint; uretimEmriId: number | null;
}
export interface LotSatiri { partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: bigint; yolda: bigint }

const enAz = (...l: readonly bigint[]): bigint => l.reduce((a, b) => (a < b ? a : b));
const hali = (partiId: number | null, statuId: number | null, kalite: KaliteDurumu): string => [partiId, statuId, kalite].join('|');

// Düzeltmede dönenin bir kısmı aynı işlemde yeniden çıkar; yalnız farkı dönmüştür. Eksiyi kapatan ve yoldaki teslime ayrılan miktar alınamaz.
export function netDonenler(yazilan: readonly YazilanHareket[], satirlar: readonly LotSatiri[], lotlar: readonly DonenLot[]): GeriDonen[] {
  const fark = new Map<string, bigint>(), eldeki = satirlar.map((s) => ({ ...s, miktar: s.miktar - s.yolda }));
  const donen: { h: YazilanHareket; partiId: number; konumId: number; kalite: KaliteDurumu }[] = [];
  for (const h of yazilan) {
    if ((h.kaynakKonumId === null) === (h.hedefKonumId === null)) continue;
    const partiId = h.hedefPartiId ?? h.partiId, girdi = h.hedefKonumId !== null, kalite = (girdi ? h.hedefKaliteDurumu : h.kaynakKaliteDurumu) ?? 'serbest';
    const anahtar = hali(partiId, girdi ? h.hedefStatuId : h.kaynakStatuId, kalite);
    fark.set(anahtar, (fark.get(anahtar) ?? 0n) + (girdi ? h.miktar : -h.miktar));
    if (h.hedefKonumId !== null && partiId !== null) donen.push({ h, partiId, konumId: h.hedefKonumId, kalite });
  }
  return donen.flatMap(({ h, partiId, konumId, kalite }) => {
    const lot = lotlar.find((l) => l.partiId === partiId), anahtar = hali(partiId, h.hedefStatuId, kalite), kalan = fark.get(anahtar) ?? 0n;
    const satir = eldeki.find((s) => s.partiId === partiId && s.konumId === konumId && s.statuId === h.hedefStatuId && s.kalite === kalite);
    if (lot === undefined || satir === undefined || (kalite !== 'serbest' && kalite !== 'sartli')) return [];
    const miktar = enAz(kalan, h.miktar, satir.miktar);
    if (miktar <= 0n) return [];
    fark.set(anahtar, kalan - miktar);
    satir.miktar -= miktar;
    return [{ partiId, lotNo: lot.lotNo, birim: lot.birim, cikisZamani: lot.cikisZamani, konumId, statuId: h.hedefStatuId, kalite, miktar, uretimEmriId: h.uretimEmriId }];
  });
}

const sayi = (m: bigint): string => bindenMetin(m).replace('.', ',');
export const gelisi = (l: readonly GeriDonen[]): string => (l.some((d) => d.kararli === true) ? 'kararı verilen' : 'geri gelen');
export const donenMetni = (l: readonly GeriDonen[]): string => `${sayi(l.reduce((t, d) => t + d.miktar, 0n))} ${l[0]?.birim ?? ''}`.trim();
export const girdigiHal = (l: readonly GeriDonen[]): string => (l.every((d) => d.kalite === 'sartli') ? 'şartlı' : 'serbest');

// Uygunsuzluğu olmayan lotun bir kısmı reddedilmiş ya da kararını bekliyor: o karar dönen miktarı kapsamaz.
export function kararliLotaDondu(donenler: readonly GeriDonen[], satirlar: readonly LotSatiri[]): string | null {
  const [lot] = donenler;
  if (lot === undefined || !satirlar.some((s) => s.partiId === lot.partiId && (s.kalite === 'red' || s.kalite === 'karar_bekliyor'))) return null;
  return `Lot ${lot.lotNo}: reddedilmiş ya da kararını bekleyen parçası var. Geri gelen ${donenMetni(donenler)} ${girdigiHal(donenler)} girdi; kullanmadan önce kalite kontrol etsin.`;
}
