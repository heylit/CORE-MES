import type { KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { binde } from './kurallar.ts';
import type { EmrinParcaSatiri } from './sorgular.ts';

// 4877 D3c: sınır dışı ölçümde ayrılacak parçanın stoktaki yeri ve lotlara dağılımı (saf hesap).
const FIRMADA: readonly KonumTuru[] = ['fason', 'yolda'];
const AYRILMAZ: readonly KonumTuru[] = [...FIRMADA, 'sevkiyat', 'hurda'];

// Ölçümle ayrılıp hatalı çıkan parçanın önceki adıma dönüşünü yazan ek; hatalı lotuna geçmeyen parça kararını kaydının adıyla bekler.
export const AYRILAN_DONDU = ' · ölçümle ayrılmıştı';
export const AYRILAN_HATALI = 'Ölçümle ayrılan hatalı parça';
export const ayrilanBekler = (kayitId: number): string => `${AYRILAN_HATALI} kararını bekler (kayıt ${String(kayitId)})`;
export const ayrilanBirakildi = (kayitId: number): string => `${AYRILAN_HATALI}nın kararı verildi (kayıt ${String(kayitId)})`;

const enAz = (...l: bigint[]): bigint => l.reduce((a, b) => (b < a ? b : a));
const arti = (n: bigint): bigint => (n > 0n ? n : 0n);
// Emrin bu satırdan alabileceği: ortak lotta payı ve satırda yola ayrılmamış olan.
const emrinki = (s: EmrinParcaSatiri): bigint =>
  arti(s.emrinPartisi ? binde(s.bakiye) - binde(s.yolda) : enAz(binde(s.net) - binde(s.emrinYoldasi), binde(s.bakiye) - binde(s.yolda)));

// Adet bütün, miktar binde birimdir: küsur çarpanda her adet için ayrı çözmek yerine büyük tabanın miktarından oranlanır, en yakına yuvarlanır.
export const OLCEK_TABANI = 1_000_000n;
export interface ParcaOlcegi { birim: (adet: number) => bigint; adede: (miktar: bigint) => number }
export const parcaOlcegi = (tabanMiktari: bigint): ParcaOlcegi => ({
  birim: (adet) => (tabanMiktari * BigInt(adet) + OLCEK_TABANI / 2n) / OLCEK_TABANI,
  adede: (miktar) => Number((miktar * OLCEK_TABANI + tabanMiktari / 2n) / tabanMiktari),
});

export interface ParcaYerleri { satirlar: { satir: EmrinParcaSatiri; miktar: bigint }[]; yolda: bigint; fasonda: bigint; sevkte: bigint; numunede: bigint }
export function parcaYerleri(satirlar: readonly EmrinParcaSatiri[], sevkEdilen: bigint): ParcaYerleri {
  const y: ParcaYerleri = { satirlar: [], yolda: 0n, fasonda: 0n, sevkte: sevkEdilen, numunede: 0n };
  for (const satir of satirlar) {
    const duran = emrinki(satir);
    if (FIRMADA.includes(satir.konumTur)) { y.fasonda += duran; continue; }
    if (satir.konumTur === 'sevkiyat') { y.sevkte += duran; continue; }
    y.yolda += satir.emrinPartisi ? binde(satir.yolda) : binde(satir.emrinYoldasi);
    if (AYRILMAZ.includes(satir.konumTur)) continue;
    const numunede = enAz(duran, arti(binde(satir.numunede)));
    y.numunede += numunede;
    if (duran > numunede) y.satirlar.push({ satir, miktar: duran - numunede });
  }
  return y;
}

export interface KartIstegi { refakatPartisiId: number | null; adet: number; partiler: readonly number[] }
export interface KartPayi<S = EmrinParcaSatiri> { refakatPartisiId: number | null; adet: number; alinan: { satir: S; miktar: bigint }[] }
// Kart kendi lotlarından alır, sonra hiçbir kartın olmayan satırlardan; başka kartın lotuna dokunmaz. Kartsız sayım önce sahipsiz satırdan alır.
// Adet bütündür, küsur parça ayrılmaz.
export function kartlaraDagit<S extends { partiId: number | null }>(
  kartlar: readonly KartIstegi[], satirlar: readonly { satir: S; miktar: bigint }[], { birim, adede }: ParcaOlcegi, enCok: number,
): KartPayi<S>[] {
  const kalan = satirlar.map((s) => s.miktar);
  let kalanAdet = enCok;
  const sahipli = new Set(kartlar.flatMap((k) => [...k.partiler]));
  return kartlar.map((k) => {
    const sira = (parti: number | null): number => {
      if (parti !== null && k.partiler.includes(parti)) return 0;
      if (parti === null || !sahipli.has(parti)) return 1;
      return k.refakatPartisiId === null ? 2 : -1;
    };
    const adaylar = satirlar.flatMap(({ satir }, i) => (sira(satir.partiId) < 0 ? [] : [{ satir, i, sira: sira(satir.partiId) }])).sort((a, b) => a.sira - b.sira || a.i - b.i);
    const duran = adaylar.reduce((t, a) => t + kalan[a.i]!, 0n);
    const sigan = adede(duran);
    const adet = Math.max(0, Math.min(k.adet, kalanAdet, birim(sigan) > duran ? sigan - 1 : sigan));
    kalanAdet -= adet;
    let istenen = birim(adet);
    const alinan: KartPayi<S>['alinan'] = [];
    for (const a of adaylar) {
      const miktar = enAz(istenen, kalan[a.i]!);
      if (miktar <= 0n) continue;
      kalan[a.i]! -= miktar;
      istenen -= miktar;
      alinan.push({ satir: a.satir, miktar });
    }
    return { refakatPartisiId: k.refakatPartisiId, adet, alinan };
  });
}
