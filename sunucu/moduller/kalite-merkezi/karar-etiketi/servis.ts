import type { Db } from '#cekirdek/db.ts';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import type { KmUygunsuzlukEtiketleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { islemdeKalitesiDegisenler, kararHareketlerininSatirlari } from '../../stok/disari.ts';
import { karantinaDefteri } from '../sorgular.ts';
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

// Uygunsuzluk listesinin etiketleri: kaydın ayırdığı ya da bıraktığı parçanın bugün durduğu satırlar.
export async function uygunsuzlukEtiketleri(db: Db): Promise<KmUygunsuzlukEtiketleriCevabi> {
  const defter = await karantinaDefteri(db);
  const duran = new Map((await kararHareketlerininSatirlari(db, defter.map((d) => d.hareketId))).map((x) => [x.hareketId, x]));
  const kayitlar = new Map<string, KararEtiketi[]>();
  for (const { ncrKimlik, hareketId } of defter) {
    const satir = duran.get(hareketId);
    if (satir !== undefined) kayitlar.set(ncrKimlik, kararinEtiketleri([satir], kayitlar.get(ncrKimlik)));
  }
  return { kayitlar: [...kayitlar].map(([kimlik, etiketler]) => ({ kimlik, etiketler })) };
}
