import { uc } from '#cekirdek/uc.ts';
import {
  disKaynakAyrintisi, disKaynakBilgiGovdesi, disKaynakEkleGovdesi, disKaynakEtkiGovdesi, disKaynakIdParametresi, disKaynakKaldirGovdesi, disKaynakKontrolGovdesi, disKaynaklarCevabi,
} from '#paylasilan/sozlesme/dis-kaynak.ts';
import * as servis from './servis.ts';

// 4886 D4b. Mevzuatı formları okuyan herkes, müşteri şartnamesini `gorulenTurler` kuralındaki kişi görür (5357); kaydı ve kontrolü prosedür hazırlayan yazar.
const OKU = 'belge-merkezi.yonetim-oku';
const YAZ = 'belge-merkezi.yonetim-yaz';

export const disKaynakUclari = [
  uc({
    yontem: 'GET',
    yol: '/dis-kaynaklar',
    yetki: OKU,
    cevap: disKaynaklarCevabi,
    isle: ({ db, kullanici }) => servis.kaynakListesi(db, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/dis-kaynaklar/:id',
    yetki: OKU,
    parametre: disKaynakIdParametresi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, parametre }) => servis.kaynakAyrintisi(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-kaynaklar',
    yetki: YAZ,
    tekrarKorumali: true,
    govde: disKaynakEkleGovdesi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, govde }) => servis.kaynakEkle(db, kullanici, govde.bilgi),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-kaynaklar/:id/bilgi',
    yetki: YAZ,
    parametre: disKaynakIdParametresi,
    govde: disKaynakBilgiGovdesi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.bilgiKaydet(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-kaynaklar/:id/kontrol',
    yetki: YAZ,
    tekrarKorumali: true,
    parametre: disKaynakIdParametresi,
    govde: disKaynakKontrolGovdesi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.kontrolYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-kaynaklar/:id/etki',
    yetki: YAZ,
    parametre: disKaynakIdParametresi,
    govde: disKaynakEtkiGovdesi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.etkiYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-kaynaklar/:id/kaldir',
    yetki: YAZ,
    parametre: disKaynakIdParametresi,
    govde: disKaynakKaldirGovdesi,
    cevap: disKaynakAyrintisi,
    isle: ({ db, kullanici, parametre, govde }) => servis.kaynakKaldir(db, kullanici, parametre.id, govde),
  }),
];
