import { uc } from '#cekirdek/uc.ts';
import {
  KATMAN_YAZAN_ISLEMLER, katmanAcGovdesi, katmanDegistirGovdesi, katmanKaldirGovdesi, katmanlarCevabi, katmanlarParametresi, katmanParametresi,
} from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import * as servis from './servis.ts';

// 4184: katman uçları. Okuma çizimi görenindir; yazma bölüm işlemlerinden biriyle girer, bölümün kendisi serviste denetlenir.
const OKUMA = { biri: ['sayfa.cizimler', 'belge-merkezi.oku'] } as const;
const YAZMA = { biri: KATMAN_YAZAN_ISLEMLER } as const;

export const katmanUclari = [
  uc({
    yontem: 'GET',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/katmanlar',
    yetki: OKUMA,
    parametre: katmanlarParametresi,
    cevap: katmanlarCevabi,
    isle: ({ db, kullanici, parametre }) => servis.katmanlar(db, kullanici, parametre.id, parametre.revizyonId),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/revizyonlar/:revizyonId/katmanlar',
    yetki: YAZMA,
    tekrarKorumali: true,
    parametre: katmanlarParametresi,
    govde: katmanAcGovdesi,
    cevap: katmanlarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.katmanAc(db, kullanici, parametre.id, parametre.revizyonId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/katmanlar/:katmanId/degistir',
    yetki: YAZMA,
    parametre: katmanParametresi,
    govde: katmanDegistirGovdesi,
    cevap: katmanlarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.katmanDegistir(db, kullanici, parametre.id, parametre.katmanId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/cizimler/:id/katmanlar/:katmanId/kaldir',
    yetki: YAZMA,
    parametre: katmanParametresi,
    govde: katmanKaldirGovdesi,
    cevap: katmanlarCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.katmanKaldir(db, kullanici, parametre.id, parametre.katmanId, govde.surum),
  }),
];
