import * as idariIsler from '../moduller/idari-isler/disari.ts';
import { eskiTutarKapali, eskiTutarKapaliYili, eskiTutarYazimi, yilinPersonelButcesi } from '../moduller/finans/disari.ts';
import * as ik from '../moduller/ik/disari.ts';
import * as vardiya from '../moduller/vardiya/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `ik` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function ikBaglari(): Bag[] {
  return [
    bag('vardiya takvimi -> İK puantaj', ik.puantajTakvimCozucusu, vardiya.calismaTakvimleri),
    bag('vardiya aralıkları -> İK puantaj', ik.puantajAralikCozucusu, vardiya.basladigiGunTakvimleri),
    bag('vardiya tanımları -> İK kişi sayfası', ik.vardiyaTanimCozucusu, vardiya.vardiyaTanimlari),
    bag('vardiya matrisi -> İK kişi sayfası', ik.vardiyaMatrisCozucusu, vardiya.vardiyaMatrisi),
    bag('vardiya iş günleri -> İK izin sayımı', ik.isGunuCozucusu, vardiya.kisilerinIsGunleri),
    bag('finans yıl bütçesi -> İK departman bütçesi', ik.departmanButceKaynagi, () => ({ oku: yilinPersonelButcesi, yazim: eskiTutarYazimi, kapaliYil: eskiTutarKapaliYili, kapali: eskiTutarKapali })),
    bag('açık zimmetler -> İK çıkış uyarısı', ik.acikZimmetCozucusu, idariIsler.kisilerinAcikZimmetleri),
  ];
}
