import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { EMIR_AYRINTISI_OKUMA_ISLEMLERI } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4359: silinemeyen kartı kullanan üretim emirleri. Emrin ürünü, iş emri düğümü ve iş emri bileşeni aynı emirde birleşir; üç izin
// hepsi bu sayının içindedir (iş emri her zaman bir üretim emrine bağlıdır).
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const k = await s.kartEmirKullanimi(db, kartNo);
  if (k.adet === 0) return { kullanim: [], kapsananIzler: [] };
  return {
    kullanim: [{
      tur: 'üretim emri', adet: k.adet, okumaIslemleri: EMIR_AYRINTISI_OKUMA_ISLEMLERI,
      ornekler: k.ornekler.map((o) => ({ etiket: o.emirNo, yol: `/uretim-emirleri/${String(o.id)}` })),
    }],
    kapsananIzler: ['Üretim emri', 'İş emri (düğüm)', 'İş emri bileşeni'],
  };
}
