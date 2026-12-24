import { uc } from '#cekirdek/uc.ts';
import {
  belgeDenetimiAktarCevabi, belgeDenetimiDurumGovdesi, belgeDenetimiDuzenleGovdesi, belgeDenetimiEkleGovdesi, belgeDenetimiParametresi, belgeDenetimleriCevabi,
} from '#paylasilan/sozlesme/belge-denetimleri.ts';
import { belgeDenetimiDurumu, belgeDenetimiDuzenle, belgeDenetimiEkle, belgeDenetimleri, belgeDenetimleriniAktar } from './servis.ts';

const YAZMA = 'denetim-hazirlik.yaz';
const YOL = '/denetim-hazirlik/belge-denetimleri';

export const belgeDenetimiUclari = [
  uc({ yontem: 'GET', yol: YOL, yetki: { biri: ['denetim-hazirlik.oku', YAZMA] }, cevap: belgeDenetimleriCevabi, isle: ({ db }) => belgeDenetimleri(db) }),
  uc({
    yontem: 'POST', yol: YOL, yetki: YAZMA, tekrarKorumali: true, govde: belgeDenetimiEkleGovdesi, cevap: belgeDenetimleriCevabi,
    isle: ({ db, kullanici, govde }) => belgeDenetimiEkle(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/duzenle`, yetki: YAZMA, parametre: belgeDenetimiParametresi, govde: belgeDenetimiDuzenleGovdesi, cevap: belgeDenetimleriCevabi,
    isle: ({ db, parametre, govde }) => belgeDenetimiDuzenle(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/:id/durum`, yetki: YAZMA, parametre: belgeDenetimiParametresi, govde: belgeDenetimiDurumGovdesi, cevap: belgeDenetimleriCevabi,
    isle: ({ db, parametre, govde }) => belgeDenetimiDurumu(db, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: `${YOL}/aktar`, yetki: YAZMA, cevap: belgeDenetimiAktarCevabi,
    isle: ({ db, kullanici }) => belgeDenetimleriniAktar(db, kullanici),
  }),
];
