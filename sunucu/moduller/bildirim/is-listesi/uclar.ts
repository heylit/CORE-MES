import { uc } from '#cekirdek/uc.ts';
import { tumunuOkunduCevabi } from '#paylasilan/sozlesme/bildirim.ts';
import { bekleyenIslerCevabi, bekleyenSayacCevabi, bilgiListeCevabi, bilgiListeSorgusu } from '#paylasilan/sozlesme/bildirim-is.ts';
import { bekleyenIsler, bekleyenSayaci, bilgileriOku, bilgiListesi } from './servis.ts';

// 4875 a: kişinin kendi bekleyen işleri ve bilgileri; kişi oturumdan gelir, adres ve gövde seçemez.
export const isListesiUclari = [
  uc({ yontem: 'GET', yol: '/bildirimler/bekleyen', yetki: 'oturum', sahiplik: 'kendi', cevap: bekleyenIslerCevabi, isle: ({ db, kullanici }) => bekleyenIsler(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/bildirimler/bekleyen/sayac', yetki: 'oturum', sahiplik: 'kendi', cevap: bekleyenSayacCevabi, isle: ({ db, kullanici }) => bekleyenSayaci(db, kullanici) }),
  uc({
    yontem: 'GET', yol: '/bildirimler/bilgi', yetki: 'oturum', sahiplik: 'kendi', sorgu: bilgiListeSorgusu, cevap: bilgiListeCevabi,
    isle: ({ db, kullanici, sorgu }) => bilgiListesi(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'POST', yol: '/bildirimler/bilgi/tumunu-okundu', yetki: 'oturum', sahiplik: 'kendi', cevap: tumunuOkunduCevabi,
    isle: ({ db, kullanici }) => bilgileriOku(db, kullanici),
  }),
];
