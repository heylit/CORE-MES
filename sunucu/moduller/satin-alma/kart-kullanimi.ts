import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimi, MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { SATIN_ALMA_OKUMA_ISLEMLERI } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4359: silinemeyen kartı kullanan satın alma talepleri (kalemine uygulanmış) ve siparişleri (kart kopyası). Örnek talebi açar;
// sipariş örneği talebin sipariş bölümünü açar. Kapsanan izler bu iki kaydınkidir; kopyanın ayrıntısındaki olası iz "diğer"e girmez.
export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const k = await s.kartSatinAlmaKullanimi(db, kartNo);
  const kullanim: MalzemeKartiKullanimi[] = [];
  const kapsananIzler: string[] = [];
  if (k.talepAdet > 0) {
    kullanim.push({ tur: 'satın alma talebi', adet: k.talepAdet, okumaIslemleri: SATIN_ALMA_OKUMA_ISLEMLERI, ornekler: k.talepler.map((o) => ({ etiket: o.no, yol: `/satin-alma/talepler?talep=${o.talepId}` })) });
    kapsananIzler.push('Talep kalemi');
  }
  if (k.siparisAdet > 0) {
    kullanim.push({ tur: 'satın alma siparişi', adet: k.siparisAdet, okumaIslemleri: SATIN_ALMA_OKUMA_ISLEMLERI, ornekler: k.siparisler.map((o) => ({ etiket: o.no, yol: `/satin-alma/talepler?talep=${o.talepId}&bolum=order` })) });
    kapsananIzler.push('Sipariş kart kopyası');
  }
  return { kullanim, kapsananIzler };
}
