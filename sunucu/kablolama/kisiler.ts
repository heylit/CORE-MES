import { sistemAyariOku } from '../moduller/ayarlar/disari.ts';
import { roluSecenBelgeSayisi } from '../moduller/belge-merkezi/disari.ts';
import { roluSecenKuralSayisi } from '../moduller/bildirim/disari.ts';
import { defterIzleri } from '../moduller/denetim/disari.ts';
import { roluSecenSablonSayisi } from '../moduller/formlar/disari.ts';
import { kisilerinAcikZimmetleri } from '../moduller/idari-isler/disari.ts';
import { KISI_DUZENLEMESI_SAYILMAYAN, kisiIziOkuyucusuKaydet, kisiZimmetCozucusu, rolKullanimiKaydet } from '../moduller/kisiler/disari.ts';
import type { KisiIziOkuyucusu, RolKullanimSayaci } from '../moduller/kisiler/disari.ts';
import { rolKodlariniCoz } from '#paylasilan/mesai-penceresi.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

const mesaiMuafSayisi = async (db: Db, kod: string): Promise<number> =>
  (rolKodlariniCoz(await sistemAyariOku(db, 'guvenlik.mesai-muaf-roller')).includes(kod) ? 1 : 0);

const yer = (ad: string) => (sayac: RolKullanimSayaci): void => { rolKullanimiKaydet(ad, sayac); };

// `kisiler` modülünün kancalarına bağlananlar: rolü yabancı anahtarsız tutan yerlerin sayacı (4692; sıra ret iletisindeki sıradır) ve
// kişi listesinin açan ve düzenleyeni (5047).
export function kisilerBaglari(): Bag[] {
  return [
    bag('açık zimmetler -> kişiyi pasife alma sorusu', kisiZimmetCozucusu, kisilerinAcikZimmetleri),
    bag('form şablonu rolleri -> rol silme', yer('Form şablonları'), typeof roluSecenSablonSayisi === 'function'
      ? (db: Db, rol: { id: number }) => roluSecenSablonSayisi(db, rol.id) : undefined),
    bag('prosedür ve talimatı gören roller -> rol silme', yer('Prosedür ve talimatlar'), typeof roluSecenBelgeSayisi === 'function'
      ? (db: Db, rol: { id: number }) => roluSecenBelgeSayisi(db, rol.id) : undefined),
    bag('bildirim kuralı alıcıları -> rol silme', yer('Bildirim kuralları'), typeof roluSecenKuralSayisi === 'function'
      ? (db: Db, rol: { id: number }) => roluSecenKuralSayisi(db, rol.id) : undefined),
    bag('mesai dışı muaf roller -> rol silme', yer('Mesai dışı muaf roller'), typeof sistemAyariOku === 'function'
      ? (db: Db, rol: { kod: string }) => mesaiMuafSayisi(db, rol.kod) : undefined),
    bag('değişiklik defteri -> kişi listesinin izi', kisiIziOkuyucusuKaydet, typeof defterIzleri === 'function'
      ? ((db, idler) => defterIzleri(db, 'kisi', idler.map((id) => ({ id })), KISI_DUZENLEMESI_SAYILMAYAN)) satisfies KisiIziOkuyucusu : undefined),
  ];
}
