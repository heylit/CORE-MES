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
      { anahtar: 'pfmea', baslik: 'PFMEA', yol: '/proses/pfmea', simge: 'alert', islem: 'proses.oku' },
      // 4181 b: kontrol planı PFMEA'dan çıkar, PFMEA'nın yanında; ekran ve kaydı Kalite Merkezi'nde, görmek onun okumasını da ister (sayfa söyler).
      { anahtar: 'kontrol-plani', baslik: 'Kontrol planı', yol: '/proses/kontrol-plani', simge: 'clipboard-check', islem: 'proses.oku' },
      { anahtar: 'nc', baslik: 'NC/CAM', yol: '/proses/nc', simge: 'list', islem: 'proses.oku' },
      // 3957: parça SOP'si; malzeme kartının Üretim sekmesinden de açılır.
      { anahtar: 'sop', baslik: "Parça SOP'si", yol: '/proses/sop', simge: 'book', islem: 'proses.oku' },
    ] },
    // 4967: atölyenin kütüphaneleri tek maddededir; ayrı maddeyken parça sayfaları şeride sığmıyordu. Operasyon kuralları (4406) ön rotaya öneri
    // verir, kesme değerleri (4409) takım önerisine; şartname ve talimatların (4099) verisi rota modülündedir.
    { baslik: 'Tanımlar', maddeler: [
      { anahtar: 'tanimlar', baslik: 'Tanımlar', yol: '/proses/tanimlar', simge: 'layers', islem: 'proses.oku', bolumler: [
        { anahtar: 'kurallar', baslik: 'Operasyon kuralları', yol: '/proses/tanimlar', simge: 'bolt' },
        { anahtar: 'kesme', baslik: 'Kesme değerleri', yol: '/proses/tanimlar/kesme-degerleri', simge: 'gauge' },
        { anahtar: 'sartnameler', baslik: 'Şartname ve talimatlar', yol: '/proses/tanimlar/sartnameler', simge: 'clipboard-check' },
      ] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
