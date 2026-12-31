import type { AdimMatrisiCevabi, AdimStatusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';

type MatrisEmri = AdimMatrisiCevabi['emirler'][number];

// 4626: Üretim Emirleri listesinde "Adım durumu" sütunu. Emrin ilk bitmemiş adımı ve statüsü (elle yazılan sistemin önündedir, Adım
// Durumu matrisiyle aynı); bütün adımlar bittiyse ya da iptalse adım yok. Sayı biten / toplam (iptal toplamdan düşer).
export interface AdimOzeti { is: Pick<MatrisEmri['adimlar'][number], 'opNo' | 'dal'> | null; opNo: number | null; ad: string | null; statu: AdimStatusu | null; elle: boolean; biten: number; toplam: number }

const KAPALI: ReadonlySet<AdimStatusu> = new Set(['bitti', 'iptal']);

export function adimOzeti(e: MatrisEmri): AdimOzeti {
  const statu = (a: MatrisEmri['adimlar'][number]): AdimStatusu => a.elle?.statu ?? a.sistemStatusu;
  const gecerli = e.adimlar.filter((a) => statu(a) !== 'iptal');
  const sirada = gecerli.find((a) => !KAPALI.has(statu(a))) ?? null;
  return {
    is: sirada, opNo: sirada?.opNo ?? null, ad: sirada?.ad ?? null, statu: sirada === null ? null : statu(sirada), elle: sirada?.elle != null,
    biten: gecerli.filter((a) => statu(a) === 'bitti').length, toplam: gecerli.length,
  };
}
