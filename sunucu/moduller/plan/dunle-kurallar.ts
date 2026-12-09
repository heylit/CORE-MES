import type { CanliGecmisSatiri, CanliHamYer } from './sorgular.ts';

// 4236 K4, saf. Onaylı plan yalnız canlıya almada değişir; değişen ya da kalkan her satırın önceki hâli geçmişe, o andaki zamanla yazılır
// (plan_canli_gecmisi). Bir işin seçilen andaki yeri: andan sonraki ilk geçmiş satırı (o andan önce yazılmışsa); yoksa bugünkü satır (o
// andan önce yazılmışsa). İkisi de o andan sonra yazılmışsa iş o anda planda değildi.

const ms = (iso: string): number => Date.parse(iso);

export function andakiYer(gecmis: readonly CanliGecmisSatiri[], simdiki: CanliHamYer | null, an: number): CanliHamYer | null {
  const ilk = gecmis.find((g) => ms(g.zaman) > an);
  if (ilk) return ms(ilk.yer.yazma) <= an ? ilk.yer : null;
  return simdiki !== null && ms(simdiki.yazma) <= an ? simdiki : null;
}

const ayniYer = (a: CanliHamYer | null, b: CanliHamYer | null): boolean =>
  a === b || (a !== null && b !== null && a.makineId === b.makineId && a.kisiId === b.kisiId && ms(a.baslangic) === ms(b.baslangic) && ms(a.bitis) === ms(b.bitis));

// Her canlıya almanın (kapanma anı, veritabanı metniyle) yerini değiştirdiği işler. Geçmiş satırı o canlıya almadan önceki yerdir; sonraki
// yer aynı anda yazılan satırdır (sonraki geçmiş satırı ya da bugünkü satır; yerinde güncellemede o satır); öyle satır yoksa iş plandan kalkmıştır. Yalnız saat ve kaynak
// karşılaştırılır (kilit ve sıra gibi işaretler yer değildir). Önünde aynı anda kalkan satırı olmayan yer, o anda plana giren iştir.
export function canliyaAlmaEtkisi(gecmis: readonly CanliGecmisSatiri[], simdiki: ReadonlyMap<number, CanliHamYer>): Map<string, Set<number>> {
  const isler = new Map<number, CanliGecmisSatiri[]>();
  for (const g of gecmis) isler.set(g.isEmriId, [...(isler.get(g.isEmriId) ?? []), g]);
  const etki = new Map<string, Set<number>>();
  for (const [id, l] of isler) {
    l.forEach((g, i) => {
      const sonraki = l[i + 1]?.yer ?? simdiki.get(id) ?? null;
      // Yerinde güncellemede satır kalır, yazma anı değişmez; silmede aynı anda yeniden yazılmadıysa iş plandan kalkmıştır.
      const sonra = g.islem === 'degisme' || (sonraki !== null && ms(sonraki.yazma) === ms(g.zaman)) ? sonraki : null;
      if (ayniYer(g.yer, sonra)) return;
      etki.set(g.zaman, (etki.get(g.zaman) ?? new Set()).add(id));
    });
  }
  const ekle = (zaman: string, id: number) => { etki.set(zaman, (etki.get(zaman) ?? new Set()).add(id)); };
  for (const id of new Set([...isler.keys(), ...simdiki.keys()])) {
    const l = isler.get(id) ?? [];
    const kalkanlar = new Set(l.map((g) => ms(g.zaman)));
    const yerler = [...l.map((g) => g.yer), ...(simdiki.has(id) ? [simdiki.get(id)!] : [])];
    for (const y of yerler) if (!kalkanlar.has(ms(y.yazma))) ekle(y.yazma, id);
  }
  return etki;
}
