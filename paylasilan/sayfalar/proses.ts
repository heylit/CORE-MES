import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

export const PROSES_SAYFALARI = [
  { yol: '/proses', islem: 'sayfa.proses', baslik: 'Proses', simge: 'next', grup: 'Üretim', sira: 45 },
] as const satisfies readonly SayfaTanimi[];

// 3923: pano girişte; parça dosyası menüde yok, pano satırından açılır (kullanıcı 01.12); PFMEA yedi adımlı kendi sayfasında (3923-2); NC/CAM program kütüphanesi ve onayıyla kendi sayfasında (3923-5); ön rota (eBOM taslağı) rotadan önce gelir (3958).
export const PROSES_IKINCI_MENU = {
  kok: '/proses',
  baslik: 'Proses',
  simge: 'next',
  gruplar: [
    { maddeler: [
      { anahtar: 'pano', baslik: 'Proses panosu', yol: '/proses', simge: 'grid', islem: 'proses.oku' },
      { anahtar: 'on-rota', baslik: 'Ön rota', yol: '/proses/on-rota', simge: 'box', islem: 'proses.oku' },
      // 4406 (CAPP K2): atölyenin doldurduğu özellikten operasyon kuralları; öneri ön rota formuna gelir.
      { anahtar: 'operasyon-kurallari', baslik: 'Operasyon kuralları', yol: '/proses/operasyon-kurallari', simge: 'bolt', islem: 'proses.oku' },
      // 4409 (CAPP K5): atölyenin kaynağıyla yazdığı kesme hızı ve ilerleme.
      { anahtar: 'kesme-degerleri', baslik: 'Kesme değerleri', yol: '/proses/kesme-degerleri', simge: 'gauge', islem: 'proses.oku' },
      { anahtar: 'pfmea', baslik: 'PFMEA', yol: '/proses/pfmea', simge: 'alert', islem: 'proses.oku' },
      // 4181 b: kontrol planı PFMEA'dan çıkar, PFMEA'nın yanında; ekran ve kaydı Kalite Merkezi'nde, görmek onun okumasını da ister (sayfa söyler).
      { anahtar: 'kontrol-plani', baslik: 'Kontrol planı', yol: '/proses/kontrol-plani', simge: 'clipboard-check', islem: 'proses.oku' },
      { anahtar: 'nc', baslik: 'NC/CAM', yol: '/proses/nc', simge: 'list', islem: 'proses.oku' },
      // 3957: parça SOP'si; malzeme kartının Üretim sekmesinden de açılır.
      { anahtar: 'sop', baslik: "Parça SOP'si", yol: '/proses/sop', simge: 'book', islem: 'proses.oku' },
      // 4099: şartname ve talimat kütüphaneleri (verisi rota modülünde) Reçete ve Rota'dan buraya alındı.
      { anahtar: 'sartnameler', baslik: 'Şartname ve talimatlar', yol: '/proses/sartnameler', simge: 'clipboard-check', islem: 'proses.oku' },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
