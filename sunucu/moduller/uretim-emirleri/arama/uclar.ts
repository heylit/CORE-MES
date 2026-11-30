import { uc } from '#cekirdek/uc.ts';
import { kayitAramaCevapSemasi, kayitAramaSorguSemasi } from '#paylasilan/ikinci-menu.ts';
import { KAYIT_ARAMA_EN_COK_SONUC } from '#paylasilan/sayfa-tanimi.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ISTASYON_ARAMASI, emirKayitAra } from './kaynak.ts';

// Emir kaynağının eski ucu (kart #1221): genel arama artık çekirdekten (`kayitAramaKaynaklari`) sorar; uç, aynı aramayı doğrudan
// isteyenler için kalır.
export const aramaUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/ara',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, ISTASYON_ARAMASI] },
    sorgu: kayitAramaSorguSemasi,
    cevap: kayitAramaCevapSemasi,
    isle: async ({ db, sorgu, kullanici }) => ({ sonuclar: await emirKayitAra(db, kullanici, sorgu.q, KAYIT_ARAMA_EN_COK_SONUC) }),
  }),
];
