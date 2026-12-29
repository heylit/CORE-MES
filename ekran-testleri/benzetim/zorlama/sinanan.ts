import { readFileSync } from 'node:fs';
import { HESAP_DOSYASI } from '../../yollar.ts';
import { dunyaKur } from './dunya.ts';
import { istemciAc } from './istemci.ts';
import { kopyaVtAc } from './kopya.ts';
import type { KopyaVt } from './kopya.ts';
import type { Sinanan } from './kosucu.ts';
import { sunucuAc } from './sunucu.ts';

type Ortamlar = Record<string, string | undefined>;

export function parolaOku(dosya: string = HESAP_DOSYASI): string {
  const p = (JSON.parse(readFileSync(dosya, 'utf8')) as { parola?: unknown }).parola;
  if (typeof p !== 'string' || p === '') throw new Error(`${dosya} içinde parola yok; önce npm run ekran:hazirla`);
  return p;
}

// Fabrika sınanan sürümün kendi uçlarıyla, o sürümün göçüyle kurulmuş örnek veritabanının kopyasına bir kez kurulur.
export async function sinananHazirla(a: { kok: string; hazir: string; parola: string; ad: string; env?: Ortamlar; acikAkis?: true }): Promise<Sinanan & { birak(): Promise<void> }> {
  const env = a.env ?? process.env;
  const kopya: KopyaVt = await kopyaVtAc(env);
  try {
    const dunya = await kopya.ac(a.hazir, `dunya_${a.ad}`);
    const sunucu = await sunucuAc({ kok: a.kok, veritabani: dunya, env });
    const istemci = istemciAc(sunucu.adres, a.parola);
    try {
      await dunyaKur(istemci, a);
    } finally {
      istemci.kapat();
      await sunucu.kapat();
    }
    return {
      kok: a.kok, dunya, parola: a.parola,
      async birak() { await kopya.sil(dunya); await kopya.kapat(); },
    };
  } catch (hata) {
    await kopya.kapat();
    throw hata;
  }
}
