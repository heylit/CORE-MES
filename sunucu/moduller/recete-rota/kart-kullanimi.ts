import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { RECETE_ROTA_OKUMA_ISLEMLERI } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4359: silinemeyen kartı reçetesinde (adım çıktısı ya da giren malzeme) kullanan ürünler. Ürünün kendi bağları ve statüleri
// kapsanmaz; onlar "diğer kayıtlar" sayısında kalır.
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const k = await s.kartReceteKullanimi(db, kartNo);
  if (k.adet === 0) return { kullanim: [], kapsananIzler: [] };
  const ozet = await malzemeOzetleri(db, k.urunler);
  return {
    kullanim: [{
      tur: 'ürün reçetesi', adet: k.adet, okumaIslemleri: RECETE_ROTA_OKUMA_ISLEMLERI,
      ornekler: k.urunler.map((id) => ({ etiket: ozet.get(id)?.kod ?? `#${String(id)}`, yol: `/recete-rota/schema?urun=${String(id)}` })),
    }],
    kapsananIzler: ['Adım bağı (çıktı)', 'Giren statüsü (giren)'],
  };
}
