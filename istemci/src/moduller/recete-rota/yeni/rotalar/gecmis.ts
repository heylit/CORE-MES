import type { Adim } from './kurallar.ts';
import type { Bekleyen } from './bekleyen.ts';

// Geri alma geçmişi ürün başınadır; tablodan birden çok ürüne birden yazılan değişiklik aynı işlem numarasını taşır ve hepsinde birlikte döner.
export interface GecmisKaydi { islem: number; urunler: readonly string[]; adimlar: Adim[]; bekleyen: Bekleyen }
export interface Gecmis { u: GecmisKaydi[]; r: GecmisKaydi[] }
export type Gecmisler = Map<string, Gecmis>;
export const GECMIS_SINIRI = 50;
type Yigin = 'u' | 'r';

// Bir üründe düşen işlem ötekilerde de düşer; yoksa ortak değişiklik yarısı geri alınır ya da yinelenir. Yığında daha dipte kalanlar da ona bağlıdır.
function dusur(g: Gecmisler, yigin: Yigin, islemler: readonly number[]): void {
  const kuyruk = [...islemler];
  for (let islem = kuyruk.pop(); islem !== undefined; islem = kuyruk.pop()) {
    for (const [id, x] of g) {
      const i = x[yigin].findIndex((k) => k.islem === islem);
      if (i < 0) continue;
      kuyruk.push(...x[yigin].slice(0, i + 1).map((k) => k.islem));
      g.set(id, { ...x, [yigin]: x[yigin].slice(i + 1) });
    }
  }
}

export function islemYaz(g: Gecmisler, islem: number, onceler: readonly { id: string; adimlar: Adim[]; bekleyen: Bekleyen }[]): void {
  const urunler = onceler.map((x) => x.id);
  dusur(g, 'r', onceler.flatMap((x) => g.get(x.id)?.r.map((k) => k.islem) ?? []));
  for (const { id, adimlar, bekleyen } of onceler) g.set(id, { u: [...(g.get(id)?.u ?? []), { islem, urunler, adimlar, bekleyen }], r: [] });
  dusur(g, 'u', onceler.flatMap((x) => g.get(x.id)!.u.slice(0, -GECMIS_SINIRI).map((k) => k.islem)));
}

// Geçmişi silinen ürünle (sürüm çakışması) birlikte yapılan değişiklik ötekilerde geri alınabilir ama yarım yinelenmez.
export function gecmisiSil(g: Gecmisler, id: string): void {
  const x = g.get(id);
  if (!x) return;
  g.delete(id);
  dusur(g, 'r', x.r.map((k) => k.islem));
}

// Sıradaki geri alma (ya da yineleme) hangi ürünleri döndürür. `once`: o üründe bu değişiklikten sonra yapılan iş var, önce o dönmeli.
// `yok`: üründe kayıt kalmamış (çakışmada silinmiş). Yapılacak iş yoksa null.
export function siradaki(g: Gecmisler, id: string, yon: 'geri' | 'ileri'): { islem: number; donen: string[]; once: string[]; yok: string[] } | null {
  const yigin: Yigin = yon === 'geri' ? 'u' : 'r';
  const son = g.get(id)?.[yigin].at(-1);
  if (!son) return null;
  const s = { islem: son.islem, donen: [] as string[], once: [] as string[], yok: [] as string[] };
  for (const u of son.urunler) {
    const l = g.get(u)?.[yigin] ?? [];
    if (l.at(-1)?.islem === son.islem) s.donen.push(u);
    else if (l.some((k) => k.islem === son.islem)) s.once.push(u);
    else s.yok.push(u);
  }
  return s;
}

// Tabloda geri alma ürün seçmez: en son yapılan iş önce döner, en son geri alınan önce yinelenir.
export function siradakiUrun(g: Gecmisler, urunler: readonly string[], yon: 'geri' | 'ileri'): string | null {
  const l = urunler.flatMap((id) => { const k = g.get(id)?.[yon === 'geri' ? 'u' : 'r'].at(-1); return k ? [{ id, islem: k.islem }] : []; });
  l.sort((a, b) => (yon === 'geri' ? b.islem - a.islem : a.islem - b.islem));
  return l[0]?.id ?? null;
}
