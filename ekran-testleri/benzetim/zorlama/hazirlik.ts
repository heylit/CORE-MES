// Deneyin kaydını rastgele hazırlık bırakır; bırakmayan tohumda deney hiç koşmamış olur. Bırakan ilk tohuma kadar sıradaki denenir.
export const HAZIRLIK_DENEMESI = 8;
// 2, 3, 4 ve 5'in katı: tohumun kalanından seçilen işlem kümesi ve kip sonraki denemede de aynı kalır.
const TOHUM_ARASI = 60;

// `hazirlikEksik` yalnız deneyin kendisi başlamadan biten koşudadır; bozuk kayıt ya da reddedilen geri alma hazırlık eksiği değildir, yeni tohum onu gizlerdi.
export interface HazirlikliSonuc { denenmedi: string | null; hazirlikEksik: boolean }

export function hazirlikEksik(s: HazirlikliSonuc, neden: string): void {
  s.denenmedi = neden;
  s.hazirlikEksik = true;
}

export async function hazirlananaKadar<T extends HazirlikliSonuc>(tohum: number, sonMs: number, kos: (tohum: number) => Promise<T>): Promise<T> {
  const nedenler: string[] = [];
  for (let i = 0; ; i += 1) {
    const s = await kos(tohum + i * TOHUM_ARASI);
    if (!s.hazirlikEksik) return s;
    nedenler.push(s.denenmedi ?? '');
    if (i + 1 >= HAZIRLIK_DENEMESI || Date.now() > sonMs) return { ...s, denenmedi: `${String(i + 1)} tohumda hazırlık bulunamadı: ${[...new Set(nedenler)].join(' | ')}` };
  }
}
