import type { Db } from '#cekirdek/db.ts';

// Başlatma denetiminde her denetçi ve hazırlık maddesi başlatılan emrin tanımını (adımları, düğümleri, zinciri) kendisi okur; aynı satırlar
// başlatma başına onlarca kez sorulurdu. Kapsam açıkken buraya kayıtlı okumalar bir kez yapılır, en dıştaki kapsam bitince bellek düşer.
// Yalnız başlatılan emrin satırı saklanır: kilit ondadır. Üst emrin, kolun ve bileşen emrin durumu kilitsizdir, denetim beklerken değişebilir;
// onları soran okuma, kalite kaydına bakan okuma, kilit alan okuma ve denetimin yazdığı tablolar buradan geçmez.
interface Kapsam { uretimEmriId: number; isEmriId: number; bellek: Map<string, Promise<unknown>>; acik: number }
const kapsamlar = new WeakMap<Db, Kapsam>();

export async function denetimKapsaminda<T>(db: Db, adim: { uretimEmriId: number; isEmriId: number }, is: () => Promise<T>): Promise<T> {
  const kapsam = kapsamlar.get(db) ?? { uretimEmriId: adim.uretimEmriId, isEmriId: adim.isEmriId, bellek: new Map<string, Promise<unknown>>(), acik: 0 };
  kapsamlar.set(db, kapsam);
  kapsam.acik += 1;
  try {
    return await is();
  } finally {
    kapsam.acik -= 1;
    if (kapsam.acik === 0) kapsamlar.delete(db);
  }
}

// Her soran kendi kopyasını alır: satırı değiştiren denetçi ötekinin okuduğunu bozmaz.
async function birKez<T>(kapsam: Kapsam, anahtar: string, oku: () => Promise<T>): Promise<T> {
  let soz = kapsam.bellek.get(anahtar) as Promise<T> | undefined;
  if (soz === undefined) {
    const yeni = oku();
    soz = yeni;
    kapsam.bellek.set(anahtar, yeni);
    // Hata saklanmaz: iptal olmuş kayıt noktasında sorulan soru geri dönüldükten sonra yeniden sorulur.
    yeni.catch(() => { if (kapsam.bellek.get(anahtar) === yeni) kapsam.bellek.delete(anahtar); });
  }
  return structuredClone(await soz);
}

// Emre bağlı olmayan tanım tablosu.
export function tanimBirKez<T>(db: Db, ad: string, oku: () => Promise<T>): Promise<T> {
  const kapsam = kapsamlar.get(db);
  return kapsam === undefined ? oku() : birKez(kapsam, ad, oku);
}
export function emirBirKez<T>(db: Db, ad: string, emirIdleri: readonly number[], oku: () => Promise<T>): Promise<T> {
  const kapsam = kapsamlar.get(db);
  return kapsam === undefined || emirIdleri.length !== 1 || emirIdleri[0] !== kapsam.uretimEmriId ? oku() : birKez(kapsam, ad, oku);
}
export function adimBirKez<T>(db: Db, ad: string, isEmriIdleri: readonly number[], oku: () => Promise<T>): Promise<T> {
  const kapsam = kapsamlar.get(db);
  return kapsam === undefined || isEmriIdleri.length !== 1 || isEmriIdleri[0] !== kapsam.isEmriId ? oku() : birKez(kapsam, ad, oku);
}
