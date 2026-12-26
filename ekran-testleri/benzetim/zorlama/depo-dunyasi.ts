import { DEPO_ISLEMLERI } from './depo-islemleri.ts';
import { cagirici, hammaddeAl } from './dunya.ts';
import { durumOku } from './durum.ts';
import { ISLEMLER } from './islemler.ts';
import type { Islem } from './islemler.ts';
import type { KopyaVt } from './kopya.ts';
import { ortamAc } from './kosucu.ts';
import type { Sinanan } from './kosucu.ts';

// Küçük lotlar: tek istek birden çok gözden toplanır ve iki istek aynı lotun üstüne düşer.
const KUCUK_LOTLAR = [2, 3, 5] as const;
const ILK_LOT = 11;
// Teslimin iki ucu ile hammaddeyi harcayan üretim: istenen mal yoldayken iş başlar, sayılır ve biter.
const URETIM: ReadonlySet<string> = new Set([
  'baslat', 'say-saglam', 'say-geri', 'hurda-say', 'bitir', 'teslim-gonder', 'teslim-al', 'teslim-reddet', 'teslim-geri-cek', 'emir-bol', 'emir-iptal', 'refakat-ac',
]);

// Üretim fabrikasının işleri başlamamış hâli, rafında küçük lotlarla.
export async function depoDunyasiAc(s: Sinanan, kopya: KopyaVt): Promise<Sinanan> {
  const o = await ortamAc(s, kopya, 'depo_kaynagi');
  let tamam = false;
  try {
    await hammaddeAl(cagirici(o.istemci), (await durumOku(o.vt)).hammaddeNo, KUCUK_LOTLAR, ILK_LOT);
    tamam = true;
  } finally { await o.kapat(tamam ? true : undefined); }
  return { ...s, dunya: o.veritabani };
}

export const depoDizisiIslemleri = (): readonly Islem[] => [...DEPO_ISLEMLERI, ...ISLEMLER.filter((x) => URETIM.has(x.ad))];
