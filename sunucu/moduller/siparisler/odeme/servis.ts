import type { Db } from '#cekirdek/db.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { OdemeSecenegiEkleVerisi, OdemeSecenegiGuncelleVerisi, OdemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { izleriEkle } from '../../kisiler/disari.ts';
import { ODEME_SECENEGI_ADI_VAR, ODEME_SECENEGI_YOK, YONTEM_VADELI_OLMAZ } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4341: ödeme seçenekleri; listeyi teklif ve sipariş formu okur, yalnız yönetici (ayarlar.yaz) yazar.
const KISITLAR = {
  siparisler_odeme_secenegi_ad_tek: { ileti: ODEME_SECENEGI_ADI_VAR, alan: 'ad' },
  siparisler_odeme_secenegi_vadeli_cesit: { ileti: YONTEM_VADELI_OLMAZ, alan: 'vadeli' },
} as const;

export async function odemeSecenekleri(db: Db): Promise<OdemeSecenekleriCevabi> {
  return { secenekler: await izleriEkle(db, await sorgular.odemeSecenekleri(db), await sorgular.odemeSecenegiIzleri(db)) };
}

export async function odemeSecenegiEkle(db: Db, kullanici: Kullanici, g: OdemeSecenegiEkleVerisi): Promise<OdemeSecenekleriCevabi> {
  await kisitKorumali(KISITLAR, () => sorgular.odemeSecenegiEkle(db, g, kullanici.id));
  return odemeSecenekleri(db);
}

export async function odemeSecenegiGuncelle(
  db: Db, kullanici: Kullanici, id: number, g: OdemeSecenegiGuncelleVerisi,
): Promise<OdemeSecenekleriCevabi> {
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.odemeSecenegiGuncelle(db, id, g, g.surum, kullanici.id),
    varMi: () => sorgular.odemeSecenegiVarMi(db, id),
    bulunamadiIletisi: ODEME_SECENEGI_YOK,
  }));
  return odemeSecenekleri(db);
}
