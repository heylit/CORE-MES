import { uc } from '#cekirdek/uc.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { logoAnlikDurumuCevabi, logoKartAnlikCevabi, logoSecimListeleriCevabi, logoSecimListeleriSorgusu } from '#paylasilan/sozlesme/logo-ek.ts';
import { logoKartParametresi } from '#paylasilan/sozlesme/logo.ts';
import { ortamKoprusu } from './baglanti.ts';
import { anlikAcik, kartAnlikOku } from './malzeme-anlik/servis.ts';
import { secimListeleri } from './secim-listeleri/okuma.ts';

// 4172-2 ve 4172-7 uçları; hepsi yalnız okuma. Var olan işlemlerle (yeni rol x işlem yok).
// Seçim listeleri sipariş ve satın alma formlarını görebilene; anlık birim ve stok, kartın "Logo'da" stok parçasını görebilene (3201 a).
const SECIM_OKUMA = { biri: ['sayfa.logo', 'satin-alma.oku', 'satin-alma.yaz', 'siparisler.oku', 'siparisler.yaz'] } as const;
const KART_OKUMA = { biri: ['sayfa.malzemeler'] } as const;
const KART_STOK = { biri: ['sayfa.stok', ...STOK_ISLEMLERI] } as const;

export const sozlukAnlikUclari = [
  uc({
    yontem: 'GET',
    yol: '/logo/secim-listeleri',
    yetki: SECIM_OKUMA,
    sorgu: logoSecimListeleriSorgusu,
    cevap: logoSecimListeleriCevabi,
    isle: ({ db, sorgu }) => secimListeleri(db, sorgu.tarih ?? null, new Date()),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/malzeme-anlik/durum',
    yetki: KART_OKUMA,
    cevap: logoAnlikDurumuCevabi,
    isle: async ({ db }) => ({ acik: await anlikAcik(db) }),
  }),
  // Köprü 60 sn bekleyebilir: transaction dışında.
  uc({
    yontem: 'GET',
    yol: '/logo/malzeme-karti/:kod/anlik',
    yetki: KART_STOK,
    txDisi: true,
    parametre: logoKartParametresi,
    cevap: logoKartAnlikCevabi,
    isle: ({ db, parametre }) => kartAnlikOku({ tx: (f) => f(db) }, ortamKoprusu, parametre.kod),
  }),
];
