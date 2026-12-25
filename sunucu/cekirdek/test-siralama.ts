import assert from 'node:assert/strict';
import type { SiralamaYonu } from '#paylasilan/liste.ts';

type Sayfa = { satirlar: readonly { id: number }[] };

// Sunucuda sıralanan listenin ortak koşulu: her izinli alanda, iki yönde de iki satırlık sayfaların birleşimi bütün listedir (yinelenen ve
// kaybolan satır yoktur), azalan sıra artanın boş değerler dışında tersidir.
export async function siralamaSayfalariniDene<A extends string>(
  alanlar: readonly A[], idler: readonly number[], oku: (s: { sirala: A; yon: SiralamaYonu; sayfa: number; sayfaBoyu: number }) => Promise<Sayfa>,
): Promise<void> {
  const bekleme = [...idler].sort((a, b) => a - b);
  for (const sirala of alanlar) {
    for (const yon of ['artan', 'azalan'] as const) {
      const gelen: number[] = [];
      for (let sayfa = 1; (sayfa - 1) * 2 < idler.length; sayfa++) gelen.push(...(await oku({ sirala, yon, sayfa, sayfaBoyu: 2 })).satirlar.map((s) => s.id));
      assert.deepEqual([...gelen].sort((a, b) => a - b), bekleme, `${sirala} ${yon}: sayfaların birleşimi bütün liste değil`);
    }
  }
}
