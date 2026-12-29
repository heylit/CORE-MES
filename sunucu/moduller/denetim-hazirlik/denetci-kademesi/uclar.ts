import { uc } from '#cekirdek/uc.ts';
import { denetciKademeleriCevabi, kademeYazGovdesi } from '#paylasilan/sozlesme/denetim-plani.ts';
import { denetciKademeleri, kademeYaz } from './servis.ts';

const YOL = '/denetim-hazirlik/denetci-kademeleri';

export const denetciKademesiUclari = [
  uc({ yontem: 'GET', yol: YOL, yetki: { biri: ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz'] }, cevap: denetciKademeleriCevabi, isle: ({ db }) => denetciKademeleri(db) }),
  uc({
    yontem: 'POST', yol: YOL, yetki: 'denetim-hazirlik.yaz', tekrarKorumali: true, govde: kademeYazGovdesi, cevap: denetciKademeleriCevabi,
    isle: ({ db, kullanici, govde }) => kademeYaz(db, kullanici, govde),
  }),
];
