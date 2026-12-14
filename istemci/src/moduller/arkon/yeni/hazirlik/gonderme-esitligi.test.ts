import { describe, expect, it } from 'vitest';
import type { GondermeMaddesi } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { ESITLIK_AYARLARI, ESITLIK_BEKLENEN, ESITLIK_PAKETLERI, ESITLIK_TESISI } from './gonderme-esitligi-fikstur.ts';
import { paketDenetimi } from './kurallar.ts';
import type { Pkg, Plant } from './tipler.ts';

// 4471 T15 (ekran tarafı): Hazırlık ekranı ortak fikstürde beklenen kararı verir; sunucu tarafı sunucu/moduller/arkon/gonderme-esitligi.test.ts.
// Plan maddesi ekranda iki satırdır (kontrol planı, numune planı); karar madde başınadır.
const sirali = (l: readonly GondermeMaddesi[]) => [...new Set(l)].sort();

describe('4471 T15 ekran gönderme kararı ortak fikstürle', () => {
  for (const [pAd, p] of ESITLIK_PAKETLERI) {
    for (const [aAd, e] of ESITLIK_AYARLARI) {
      it(`${pAd} · ${aAd}`, () => {
        const v = paketDenetimi(p as unknown as Pkg, ESITLIK_TESISI as unknown as Plant, e).filter((x) => x.madde !== undefined && !x.ok);
        const al = (f: (x: (typeof v)[number]) => boolean) => sirali(v.filter(f).map((x) => x.madde!));
        expect({ durdur: al((x) => !x.soft && !x.asilir), sor: al((x) => !x.soft && x.asilir === true), gec: al((x) => x.soft === true && x.etki === 'gec') })
          .toEqual(ESITLIK_BEKLENEN[`${pAd} · ${aAd}`]);
      });
    }
  }
});
