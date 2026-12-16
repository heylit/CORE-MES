import { uc } from '#cekirdek/uc.ts';
import {
  belgeSablonlariCevabi, belgeSablonuDegistirGovdesi, belgeSablonuEkGovdesi, belgeSablonuEkParametresi, belgeSablonuParametresi, postaDenemeCevabi,
  postaHesabiParametresi, postaHesabimCevabi, postaHesaplariCevabi, postaParolasiGovdesi,
} from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import {
  belgeSablonlari, belgeSablonuEkiEkle, belgeSablonuEkiSil, belgeSablonuYaz, hesapDenemesi, hesapKaydet, hesapSilKomutu, postaHesabim, postaHesaplari,
} from './servis.ts';
import { HESAP_ISLEMLERI } from './kurallar.ts';

const HESAP = { biri: HESAP_ISLEMLERI };

// Belge e-postası (4425): kişinin kendi hesabı satın almada ya da satışta (4519 a) yazan kişiye (belgeyi gönderen odur, md 8; yeni 'oturum' ucu açılmaz),
// kayıt her zaman oturum kişisinindir; hesap listesi ve belge şablonları e-posta kanalını yöneten işlemle. Parola gövdesi denetim
// kaydına gizli girer; hiçbir cevapta parola yoktur.
export const belgeEpostaUclari = [
  uc({ yontem: 'GET', yol: '/bildirimler/posta-hesabim', yetki: HESAP, cevap: postaHesabimCevabi, isle: ({ db, kullanici }) => postaHesabim(db, kullanici) }),
  uc({
    yontem: 'POST', yol: '/bildirimler/posta-hesabim/kaydet', yetki: HESAP, govde: postaParolasiGovdesi, cevap: postaHesabimCevabi,
    isle: async ({ db, kullanici, govde }) => { await hesapKaydet(db, kullanici, kullanici.id, govde.parola); return postaHesabim(db, kullanici); },
  }),
  uc({
    yontem: 'POST', yol: '/bildirimler/posta-hesabim/sil', yetki: HESAP, cevap: postaHesabimCevabi,
    isle: async ({ db, kullanici }) => { await hesapSilKomutu(db, kullanici.id); return postaHesabim(db, kullanici); },
  }),
  uc({ yontem: 'POST', yol: '/bildirimler/posta-hesabim/dene', yetki: HESAP, cevap: postaDenemeCevabi, isle: ({ db, kullanici }) => hesapDenemesi(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/bildirimler/eposta/hesaplar', yetki: 'bildirim.eposta-yonet', cevap: postaHesaplariCevabi, isle: ({ db }) => postaHesaplari(db) }),
  // Yönetici kişi adına parola girer ya da hesabı siler; parolayı göremez, o hesapla gönderemez (gönderim hep oturum kişisinin hesabıyla).
  uc({
    yontem: 'POST', yol: '/bildirimler/eposta/hesaplar/:kisiId/parola', yetki: 'bildirim.eposta-yonet', parametre: postaHesabiParametresi,
    govde: postaParolasiGovdesi, cevap: postaHesaplariCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => { await hesapKaydet(db, kullanici, parametre.kisiId, govde.parola); return postaHesaplari(db); },
  }),
  uc({
    yontem: 'POST', yol: '/bildirimler/eposta/hesaplar/:kisiId/sil', yetki: 'bildirim.eposta-yonet', parametre: postaHesabiParametresi, cevap: postaHesaplariCevabi,
    isle: async ({ db, parametre }) => { await hesapSilKomutu(db, parametre.kisiId); return postaHesaplari(db); },
  }),
  uc({ yontem: 'GET', yol: '/bildirimler/eposta/belge-sablonlari', yetki: 'bildirim.eposta-yonet', cevap: belgeSablonlariCevabi, isle: ({ db }) => belgeSablonlari(db) }),
  uc({
    yontem: 'POST', yol: '/bildirimler/eposta/belge-sablonlari/:tur/degistir', yetki: 'bildirim.eposta-yonet', parametre: belgeSablonuParametresi,
    govde: belgeSablonuDegistirGovdesi, cevap: belgeSablonlariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => belgeSablonuYaz(db, kullanici, parametre.tur, govde),
  }),
  uc({
    yontem: 'POST', yol: '/bildirimler/eposta/belge-sablonlari/:tur/ekler/ekle', yetki: 'bildirim.eposta-yonet', parametre: belgeSablonuParametresi,
    govde: belgeSablonuEkGovdesi, cevap: belgeSablonlariCevabi,
    isle: ({ db, kullanici, parametre, govde }) => belgeSablonuEkiEkle(db, kullanici, parametre.tur, govde),
  }),
  uc({
    yontem: 'POST', yol: '/bildirimler/eposta/belge-sablonlari/:tur/ekler/:ozet/sil', yetki: 'bildirim.eposta-yonet', parametre: belgeSablonuEkParametresi,
    cevap: belgeSablonlariCevabi, isle: ({ db, parametre }) => belgeSablonuEkiSil(db, parametre.tur, parametre.ozet),
  }),
];
