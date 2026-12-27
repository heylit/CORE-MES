import { test, type TestContext } from 'node:test';

type Kaydet = (ad: string, is: (b: TestContext) => Promise<void> | void) => unknown;

// Süre sınırına yaklaşan grubu ayrı veritabanlarına böler: describe `sayi` kez kurulur, her bölüm denemeleri sırayla paylaşır.
export const bolumunTesti = (bolum: number, sayi: number, kaydet: Kaydet = test): Kaydet => {
  let sira = 0;
  return (ad, is) => { if (sira++ % sayi === bolum) return kaydet(ad, is); };
};
