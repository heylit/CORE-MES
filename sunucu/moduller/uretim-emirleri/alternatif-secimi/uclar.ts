import { uc } from '#cekirdek/uc.ts';
import {
  emirAlternatifGeriAlGovdesi, emirAlternatifKomutCevabi, emirAlternatifSecGovdesi, emirAlternatifleriCevabi,
} from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { emirParametresi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { alternatifGeriAl, alternatifSec, emirAlternatifleri } from './servis.ts';

// 4280 D4 (M3 a): emirde alternatif malzeme seçimi emri düzenleme işlemidir; okuma da seçim içindir (onay ve koşul ayrıntısı taşır).
export const alternatifSecimiUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/alternatifler',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    cevap: emirAlternatifleriCevabi,
    isle: ({ db, kullanici, parametre }) => emirAlternatifleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/alternatif-sec',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: emirAlternatifSecGovdesi,
    cevap: emirAlternatifKomutCevabi,
    isle: ({ db, kullanici, parametre, govde }) => alternatifSec(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/alternatif-geri-al',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: emirAlternatifGeriAlGovdesi,
    cevap: emirAlternatifKomutCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => alternatifGeriAl(db, kullanici, parametre.id, govde, denetimEki),
  }),
];
