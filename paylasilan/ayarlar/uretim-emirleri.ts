import type { AyarTanimi } from '../ayar-tanimi.ts';

const TERMINAL_KURALLARI_EKRANI = 'Arkon › Ayarlar › Üretim › Üretim Terminali';

export const URETIM_EMIRLERI_AYARLARI = {
  'uretim-emirleri.emir-no': {
    modul: 'uretim-emirleri',
    tur: 'numara',
    varsayilan: '{FIRMA}-{PROJE}-{PARCA}-{YY}-{AA}-{SAYAC:3}',
    alanlar: ['FIRMA', 'PROJE', 'PARCA'],
    baslik: 'Üretim emri numarası',
    aciklama: 'Yeni üretim emrinin numarası. Firma kodu projenin firma kodudur (Firma kodları), projesiz emirde varsayılan kod; kalıpta {FIRMA} varsa her firmanın sırası ayrıdır. Boş alan numaradan düşer. Sayaç ay ya da yıl kalıpta varsa o dönemde sıfırlanır. Bölünen emir üst emrin numarasına /1, /2 eklenerek numaralanır; var olan numaralar değişmez.',
  },
  // Kullanıcı kararı 14.10.2026: rotasız emir kapatılmaz, ayara bağlanır; adımları sonradan Reçete ve Rota'da eklenir. Varsayılan
  // kapalı (denetim #27, 224 ve 120 a): emir yürürlükteki revizyondan, onaylı rotayla açılır; rotasız emir bilerek açılan istisnadır.
  'uretim-emirleri.rotasiz-emir': {
    modul: 'uretim-emirleri',
    tur: 'boolean',
    varsayilan: false,
    baslik: 'Rotasız üretim emri',
    aciklama: 'Açıkken üretim emri rota seçmeden, yalnız parça, adet ve istasyonla açılabilir. Kapalıyken emir yalnız Reçete ve Rota\'dan, yürürlükteki revizyondan açılır.',
  },
  // 3272 a: sipariş onaylanınca proje ve her kalem partisi için taslak emir kendiliğinden açılır; varsayılan açık (kullanıcı isteği).
  'uretim-emirleri.siparis-onayinda-ac': {
    modul: 'uretim-emirleri',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Sipariş onayında proje ve emir aç',
    aciklama: 'Açıkken sipariş onaylanınca projesi ve her kalem partisi için taslak üretim emri açılır. Yürürlükte rotası olmayan kalemin emri "Rota bekliyor" diye adımsız açılır, rota yürürlüğe girince dolar. Kapalıyken proje ve emir elle açılır.',
  },
  // 4213 (karar 1, 3, 4, 6): Üretim Terminali başlatma ve bitirme engelleri. Varsayılan bugünkü davranıştır; hiçbir kural kendiliğinden
  // gevşemez. Arkon Ayarlar › Üretim'den yönetici ve üretim müdürü (`uretim-emirleri.terminal-kural`) değiştirir; Sistem Ayarları salt okunur.
  'uretim-emirleri.terminal-kartsiz-baslatma': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'durdur',
    secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }],
    baslik: 'Üretim Terminali: refakat kartı okutmadan başlatma',
    aciklama: 'Durdur: kart okutulmadan iş başlamaz; yalnız kartsız başlatma yetkisi olan kişi gerekçeyle başlatır ya da telefondan izin verir. Sorarak geç: operatör de gerekçe yazarak başlatır; gerekçe, kişi ve an kart listesinde "Gerekçeli" olarak kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-otomatik-malzeme-istegi': {
    modul: 'uretim-emirleri',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Üretim Terminali: başlatırken eksik malzeme için otomatik istek',
    aciklama: 'Açıkken iş başlatılırken istasyonda olmayan her girdi için depoya malzeme isteği açılır. Kapalıyken istek açılmaz; iş yine uyarıyla başlar, eksik malzeme uyarıda kalır ve gerekirse "Malzeme iste" ile elle istenir. Malzeme istasyona gelmeden sayım yazılmaz kuralı değişmez.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
} as const satisfies Record<string, AyarTanimi>;
