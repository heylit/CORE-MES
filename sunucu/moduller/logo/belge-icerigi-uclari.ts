import type { Islem } from '#paylasilan/islemler.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { uc } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import {
  logoBelgeIcerigiCevabi, logoBelgeIcerigiDurumuCevabi, logoBelgeIcerigiParametresi, type LogoBelgeIcerikTuru,
} from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { FIYAT_GOREN_ISLEMLER as SATIN_ALMA_FIYAT_GOREN_ISLEMLER } from '../satin-alma/disari.ts';
import { ortamKoprusu } from './baglanti.ts';
import { belgeIcerigiAcik } from './belge-icerigi.ts';
import { logodanBelgeIcerigi } from './isler.ts';

// 4172-6: belge içeriğini o belgeyi görebilen okur (yeni yetki yok). Talep, sipariş ve teklif belge aramasındaki tür yetkisiyle; irsaliye ve
// fatura Logo irsaliyelerini görme yetkisiyle.
const ALIS: readonly Islem[] = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'];
const SATIS: readonly Islem[] = ['siparisler.oku', 'siparisler.yaz'];
const ICERIK_YETKISI: Readonly<Record<LogoBelgeIcerikTuru, readonly Islem[]>> = {
  talep: ALIS, 'satin-alma-siparisi': ALIS, 'satis-siparisi': SATIS, teklif: SATIS, irsaliye: ['logo.irsaliye-oku'], fatura: ['logo.irsaliye-oku'],
};
const ICERIK_OKUMA = { biri: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla', 'siparisler.oku', 'siparisler.yaz', 'logo.irsaliye-oku'] } as const;

// Tutar belge aramasındaki gibi: satışta siparisler.fiyat-oku, alışta satın almanın fiyat gören işlemleri; talepte tutar yok. İrsaliye ve
// faturada alış ya da satış olduğu Logo türünden bilinmediği için (TRCODE ölçülmedi) iki tarafın fiyat yetkisi birlikte gerekir.
function fiyatGorunur(k: Parameters<typeof islemVarMi>[0], tur: LogoBelgeIcerikTuru): boolean {
  const satis = islemVarMi(k, 'siparisler.fiyat-oku');
  const alis = SATIN_ALMA_FIYAT_GOREN_ISLEMLER.some((i) => islemVarMi(k, i));
  if (tur === 'talep') return false;
  if (tur === 'satis-siparisi' || tur === 'teklif') return satis;
  if (tur === 'satin-alma-siparisi') return alis;
  return satis && alis;
}

export const belgeIcerigiUclari = [
  uc({
    yontem: 'GET',
    yol: '/logo/belge-icerigi-durumu',
    yetki: ICERIK_OKUMA,
    cevap: logoBelgeIcerigiDurumuCevabi,
    isle: async ({ db }) => ({ acik: (await belgeIcerigiAcik(db)) && ortamKoprusu !== null }),
  }),
  uc({
    yontem: 'GET',
    yol: '/logo/belge-icerigi/:tur/:ref',
    yetki: ICERIK_OKUMA,
    txDisi: true,
    parametre: logoBelgeIcerigiParametresi,
    cevap: logoBelgeIcerigiCevabi,
    isle: ({ db, kullanici, parametre }) => {
      if (kullanici === null || !ICERIK_YETKISI[parametre.tur].some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return logodanBelgeIcerigi({ tx: (f) => f(db) }, parametre.tur, parametre.ref, fiyatGorunur(kullanici, parametre.tur));
    },
  }),
];
