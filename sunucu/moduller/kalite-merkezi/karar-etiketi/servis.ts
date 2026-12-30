import type { Db } from '#cekirdek/db.ts';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { islemdeKalitesiDegisenler } from '../../stok/disari.ts';
import { girisinSatirlari, kararinEtiketleri } from './kurallar.ts';

// 5678: kararın cevabına, aynı işlemde durumu değişen parçanın etiketleri eklenir; kararın kendi yazdığı etiket önde kalır. Basılacak yoksa
// alan yoktur.
export async function etiketleriyle<T extends { etiketler?: KararEtiketi[] | undefined }>(db: Db, karar: Promise<T>): Promise<T> {
  const cevap = await karar;
  const etiketler = kararinEtiketleri(await islemdeKalitesiDegisenler(db), cevap.etiketler);
  return etiketler.length === 0 ? cevap : { ...cevap, etiketler };
}

// Giriş kontrolünün ve kararının cevabı: kullanıma açılan kısmın etiketi.
export async function girisEtiketiyle<T extends { etiketler?: KararEtiketi[] | undefined }>(db: Db, karar: Promise<T>): Promise<T> {
  const cevap = await karar;
  const etiketler = kararinEtiketleri(girisinSatirlari(await islemdeKalitesiDegisenler(db)));
  return etiketler.length === 0 ? cevap : { ...cevap, etiketler };
}
