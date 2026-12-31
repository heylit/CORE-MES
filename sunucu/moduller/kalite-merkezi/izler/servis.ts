import type { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import type { KmIzSatiri, KmIzSuzgecleriCevabi, kmIzlerSorgusu } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import { kisiAdlari, kisiBayrakliMi } from '../../kisiler/disari.ts';
import { izGovdesiniOku } from '../kurallar.ts';
import * as sorgular from './sorgular.ts';

export async function izler(db: Db, kullanici: Kullanici, sorgu: z.output<typeof kmIzlerSorgusu>): Promise<SayfaliListe<KmIzSatiri>> {
  const s: sorgular.IzSuzgeci = {
    yonetici: await kisiBayrakliMi(db, kullanici.id), kisi: sorgu.kisi ?? null, koleksiyon: sorgu.koleksiyon ?? null, kimlik: sorgu.kimlik ?? null,
    baslangic: sorgu.baslangic ?? null, bitis: sorgu.bitis ?? null, desen: sorgu.ara === undefined ? null : icindeDeseni(sorgu.ara),
  };
  return sayfaliListe(sorgu, {
    say: () => sorgular.izSay(db, s),
    satirlar: async (dilim) => (await sorgular.izler(db, s, dilim)).map((x) => ({ id: x.id, zaman: x.zaman, kayitVar: x.kayitVar, ...izGovdesiniOku(x.govde) })),
  });
}

// Kişi ve kayıt türü seçenekleri de satırlarla aynı görünürlüktedir.
export async function izSuzgecleri(db: Db, kullanici: Kullanici): Promise<KmIzSuzgecleriCevabi> {
  const yonetici = await kisiBayrakliMi(db, kullanici.id);
  const adlar = await kisiAdlari(db, await sorgular.izKisileri(db, yonetici));
  return {
    kisiler: [...adlar].map(([id, ad]) => ({ id, ad })).sort((a, b) => turkceKarsilastir(a.ad, b.ad)),
    koleksiyonlar: await sorgular.izKoleksiyonlari(db, yonetici),
  };
}
