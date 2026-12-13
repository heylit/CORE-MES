import { uc } from '#cekirdek/uc.ts';
import { belgeSablonlariCevabi, postaHesabimCevabi, postaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { belgeSablonlari, postaHesabim, postaHesaplari } from './servis.ts';

// Belge e-postası (4425): kişinin kendi hesabı satın almada yazan kişiye (belgeyi gönderen odur, md 8; yeni 'oturum' ucu açılmaz),
// kayıt her zaman oturum kişisinindir; hesap listesi ve belge şablonları e-posta kanalını yöneten işlemle.
export const belgeEpostaUclari = [
  uc({ yontem: 'GET', yol: '/bildirimler/posta-hesabim', yetki: 'satin-alma.yaz', cevap: postaHesabimCevabi, isle: ({ db, kullanici }) => postaHesabim(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/bildirimler/eposta/hesaplar', yetki: 'bildirim.eposta-yonet', cevap: postaHesaplariCevabi, isle: ({ db }) => postaHesaplari(db) }),
  uc({ yontem: 'GET', yol: '/bildirimler/eposta/belge-sablonlari', yetki: 'bildirim.eposta-yonet', cevap: belgeSablonlariCevabi, isle: ({ db }) => belgeSablonlari(db) }),
];
