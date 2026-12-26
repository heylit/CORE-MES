import { ISLEMLER } from './islemler.ts';
import type { Islem } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import { ortamAc } from './kosucu.ts';
import type { Sinanan } from './kosucu.ts';
import { PLAN_ISLEMLERI } from './plan-islemleri.ts';

// Üretim fabrikasının kendisi: işleri canlı planda ve terminalde. Kopyadır çünkü dünya koşu sonunda silinir.
export async function planDunyasiAc(s: Sinanan, kopya: KopyaVt): Promise<Sinanan> {
  const o = await ortamAc(s, kopya, 'plan_kaynagi');
  await o.kapat(true);
  return { ...s, dunya: o.veritabani };
}

// Plan yalnız atölye ilerlerken sınanır: yarısı üretimin işlemleridir. Kural susturan işlemler alınmaz.
export const planDizisiIslemleri = (): readonly Islem[] => [...PLAN_ISLEMLERI, ...ISLEMLER.filter((x) => x.susturur === undefined)];
