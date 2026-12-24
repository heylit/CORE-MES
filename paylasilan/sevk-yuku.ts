// Araç yükü. Ağırlığı ya da paleti yazılmamış iş 0 sayılıp gizlenmez: bilinen kısım toplanır, bilinmeyen kalem ayrıca sayılır.
// Sunucunun rota hesabı ve ekran aynı kuralı buradan okur.
import type { DurakPaleti } from './sozlesme/sevkiyat.ts';

// Rotadaki bir uğrama: işin alındığı ya da bırakıldığı yer.
export interface YukUgramasi {
  tur: 'teslimat' | 'alim' | 'aktarma'; alis: boolean; noktaId: number | string | null;
  kilogram: number | null; palet: number | null; durakPaleti?: DurakPaleti | null | undefined;
}
export interface Yuk { kilogram: number; palet: number; bilinmeyenKilogram: number; bilinmeyenPalet: number }
export const BOS_YUK: Yuk = { kilogram: 0, palet: 0, bilinmeyenKilogram: 0, bilinmeyenPalet: 0 };

// Durağa bir kez girilen palet sayısı yalnız girildiği kalemlerin hepsi aynı duraktayken geçerlidir: sayı ilkine yazılır, ötekiler 0 sayılır.
// Biri ayrılmışsa toplamın ne kadarının kimde olduğu bilinmez; hepsi bilinmeyen olur.
export const durakPaletiGecerli = (durak: readonly Pick<YukUgramasi, 'durakPaleti'>[], girilen: DurakPaleti): boolean =>
  durak.filter((u) => u.durakPaleti?.grup === girilen.grup).length === girilen.kalem;
export function durakPaletleri(durak: readonly Pick<YukUgramasi, 'palet' | 'durakPaleti'>[]): (number | null)[] {
  const yazilan = new Set<string>();
  return durak.map((u) => {
    if (!u.durakPaleti) return u.palet;
    if (!durakPaletiGecerli(durak, u.durakPaleti)) return null;
    if (yazilan.has(u.durakPaleti.grup)) return 0;
    yazilan.add(u.durakPaleti.grup);
    return u.durakPaleti.toplam;
  });
}

// Seferin uğramalarının paleti: ardışık, aynı yönde ve aynı noktadaki uğramalar tek duraktır.
export function ugramaPaletleri(sefer: readonly YukUgramasi[]): (number | null)[] {
  const sonuc: (number | null)[] = [];
  let bas = 0;
  for (let i = 1; i <= sefer.length; i++) {
    const onceki = sefer[i - 1]!, u = sefer[i];
    if (u !== undefined && u.noktaId !== null && u.noktaId === onceki.noktaId && u.alis === onceki.alis) continue;
    sonuc.push(...durakPaletleri(sefer.slice(bas, i)));
    bas = i;
  }
  return sonuc;
}

const ekle = (y: Yuk, kilogram: number | null, palet: number | null, kat: 1 | -1): Yuk => ({
  kilogram: y.kilogram + kat * (kilogram ?? 0), palet: y.palet + kat * (palet ?? 0),
  // Yanlış dizilmiş al-bırakta (bırakış alıştan önce) sayı eksiye inmez.
  bilinmeyenKilogram: Math.max(0, y.bilinmeyenKilogram + (kilogram === null ? kat : 0)), bilinmeyenPalet: Math.max(0, y.bilinmeyenPalet + (palet === null ? kat : 0)),
});

// Teslimatlar fabrikada yüklenir; alış ucu ekler, teslimat ve al-bırak bırakışı düşürür, alım fabrikada boşaltılır.
// cikista: fabrikadan ayrılırken; sonra: her uğramadan sonra (uğramalarla hizalı).
export function seferYuku(sefer: readonly YukUgramasi[]): { cikista: Yuk; sonra: Yuk[] } {
  const paletler = ugramaPaletleri(sefer);
  let yuk = BOS_YUK;
  sefer.forEach((u, i) => { if (u.tur === 'teslimat') yuk = ekle(yuk, u.kilogram, paletler[i]!, 1); });
  const cikista = yuk;
  const sonra = sefer.map((u, i) => { if (u.alis || u.tur !== 'alim') yuk = ekle(yuk, u.kilogram, paletler[i]!, u.alis ? 1 : -1); return yuk; });
  return { cikista, sonra };
}

// Aracın en dolu anı ile yükü bilinmeyen kalemleri. Bilinmeyen kalem taşındığı ana bakılmadan bir kez sayılır.
export function aracYuku(seferler: readonly (readonly YukUgramasi[])[]): Yuk {
  let kilogram = 0, palet = 0, bilinmeyenKilogram = 0, bilinmeyenPalet = 0;
  for (const sefer of seferler) {
    const { cikista, sonra } = seferYuku(sefer), paletler = ugramaPaletleri(sefer);
    for (const y of [cikista, ...sonra]) { kilogram = Math.max(kilogram, y.kilogram); palet = Math.max(palet, y.palet); }
    sefer.forEach((u, i) => {
      // Al-bırak işi iki kez uğrar; bırakışında sayılmaz.
      if (u.tur === 'aktarma' && !u.alis) return;
      if (u.kilogram === null) bilinmeyenKilogram++;
      if (paletler[i] === null) bilinmeyenPalet++;
    });
  }
  return { kilogram, palet, bilinmeyenKilogram, bilinmeyenPalet };
}
