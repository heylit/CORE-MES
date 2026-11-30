import type { Db } from '#cekirdek/db.ts';
import { ISTASYON_YAZMA_ISLEMLERI } from '#paylasilan/islemler.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import type { KayitAramaSonucu } from '#paylasilan/sayfa-tanimi.ts';
import { tesisAra } from './sorgular.ts';

// Tanım listelerini okuyabilen arar (`uclar.ts` OKUMA ile aynı).
export const OKUMA = { biri: ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI] } as const;
// Kayda doğrudan açılan adres yok; sonuç kaydın bölümünü açar.
const BOLUM = { istasyon: '/istasyonlar/is-merkezleri', makine: '/istasyonlar/makineler' } as const;
const TUR_ADI = { istasyon: 'İstasyon', makine: 'Makine' } as const;

export async function tesisKayitAra(db: Db, q: string, sinir: number): Promise<KayitAramaSonucu[]> {
  return (await tesisAra(db, q, sinir)).map((t) => ({
    anahtar: `${t.tur}-${t.id}`,
    baslik: `${t.kod} ${t.ad}`,
    aciklama: t.aktif ? TUR_ADI[t.tur] : `${TUR_ADI[t.tur]} · pasif`,
    yol: BOLUM[t.tur],
  }));
}

// Genel aramanın (Ctrl K) istasyon ve makine kaynağı: yetki eski uçla aynı; çekirdek `i:` önekini ve sıralamayı bu kaynakla uygular.
export const istasyonAramaKaynagi: KayitAramaKaynagi<Db> = {
  tur: 'istasyon',
  yetki: [...OKUMA.biri],
  ara: (db, istek) => tesisKayitAra(db, istek.q, istek.sinir),
};
