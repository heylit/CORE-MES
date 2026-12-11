import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';

// Benzer parçadan ön rota (4405). İskelet: kart doğrulanır, imza henüz hesaplanmadığı için aday listesi boş döner;
// geometri imzası ve rota eşlemesi sonraki dilimlerde bağlanır.
export async function benzerParcalar(db: Db, kullanici: Kullanici, malzemeNo: number): Promise<BenzerParcalarCevabi> {
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  return {
    durum: 'imza-bekliyor',
    rotaGorunur: islemVarMi(kullanici, 'recete-rota.oku'),
    kaynak: { malzeme: { id: kart.id, kod: kart.kod, ad: kart.ad }, olcu: null },
    adaylar: [],
  };
}
