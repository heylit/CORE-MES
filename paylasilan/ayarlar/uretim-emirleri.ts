import type { AyarTanimi } from '../ayar-tanimi.ts';

const TERMINAL_KURALLARI_EKRANI = 'Arkon › Ayarlar › Üretim › Üretim Terminali';
// 4273 (karar 07.12 madde 1): satır etkisi Durdurur / Gerekçeyle geç / Uyarır; saklanan değerler 4213 kipleriyle aynıdır.
const GECIS_KIPLERI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];
// Gerekçe penceresi olmayan komutlardaki engeller (sayım, muayene onayı, ortak cihaz kişi kartı) yalnız iki etkilidir.
const IKI_ETKI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'gec', etiket: 'Uyarır' }];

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
  // 4213 (karar 1, 3, 4, 6): Üretim Terminali başlatma ve bitirme engelleri. Arkon Ayarlar › Üretim › Terminal kuralları'ndan yalnız
  // yönetici değiştirir (4273 madde 4); Sistem Ayarları salt okunur. 4273: 4271 alışma anahtarı kalktı, yerini yedi satır aldı (aşağıda);
  // hazırlık maddelerinin etkisi (CNC dahil) madde tablosundadır.
  'uretim-emirleri.terminal-kartsiz-baslatma': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'durdur',
    secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }],
    baslik: 'Üretim Terminali: refakat kartı okutmadan başlatma',
    aciklama: 'Durdur: kart okutulmadan iş başlamaz; yalnız kartsız başlatma yetkisi olan kişi gerekçeyle başlatır ya da telefondan izin verir. Sorarak geç: operatör de gerekçe yazarak başlatır; gerekçe, kişi ve an kart listesinde "Gerekçeli" olarak kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4213-2 (karar 4213 madde 1 ve 5, teyit kartı 06.12 a; Direkt geç kullanıcının ek isteği): sunucunun denetlediği engeller. Gerekçeyle
  // geç'te operatör gerekçe yazar; Uyarır'da sorulmadan geçer. Her geçiş iş geçmişine kişi, an ve aşılan engelle yazılır. Varsayılan Uyarır
  // (kullanıcı 06.12): ayar satırı olmayan her kurulumda, canlı dahil, güncellemeyle bu engeller gerekçesiz aşılır; Durdur seçilebilir.
  'uretim-emirleri.terminal-makine-ayrimi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: makine bu saatte başka işe ayrılmış',
    aciklama: 'Durdurur: planda o makine başka işe ayrılmışken iş o makinede başlamaz ve sürmez. Gerekçeyle geç: operatör gerekçe yazarak başlatır. Uyarır: sorulmadan başlar. Geçiş, kişi, an ve ayrım iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-atama-disi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: iş başka kişiye ya da makineye atanmış',
    aciklama: 'Durdurur: Üretim Hazırlık\'ın verdiği yer dışında iş başlamaz ve sürmez. Gerekçeyle geç: operatör gerekçe yazarak başlatır. Uyarır: sorulmadan başlar. Geçiş, kişi, an ve atama iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4213-3 (karar 4213 madde 1 ve 2; kullanıcı 07.12 "alışma süresince engellerle yavaşlatmak istemiyorum"): terminalin kendi sorduğu
  // üç engel. Sunucu bunları denetlemez (hedef aşımı 647 a ile zaten yalnız uyarır); kip yalnız terminalin davranışını seçer.
  'uretim-emirleri.terminal-hedef-asimi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: hedefi aşan sağlam sayım',
    aciklama: 'Durdurur: hedefe varınca sağlam +1 kapanır. Gerekçeyle geç: hedef aşılırken operatör bir kez gerekçe yazar. Uyarır: sayım sorulmadan sürer, fazla adet sayıma girer. Malzeme istasyona gelmeden sayım kuralı her kipte geçerlidir.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-eksik-bitirme': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: hedefe ulaşmadan bitirme',
    aciklama: 'Durdurur: hedef adede ulaşmadan iş terminalden bitirilmez. Gerekçeyle geç: "Hedefe ulaşılmadı" penceresi gerekçe ister. Uyarır: sorulmadan biter. Eksik adet her kipte sonraki adımda eksik olarak görünür.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-talimat-eksigi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: zorunlu talimat maddesi işaretlenmemiş',
    aciklama: 'Durdurur: zorunlu "Başlamadan önce" maddeleri işaretlenmeden iş başlamaz, "Bitince" maddeleri işaretlenmeden bitmez. Gerekçeyle geç: eksik maddeler gösterilir, gerekçeyle geçilir. Uyarır: sorulmadan geçer. Geçilen maddeler her kipte adımın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4273 (karar 07.12 madde 1, 2, 4): 4271 alışma kipinin yedi engeli satır başına. Varsayılan Uyarır (4271 karar madde 1: alışma
  // varsayılan açık); "Kurulum varsayılanları" Durdurur'a döndürür. Her geçiş kişi, an ve kuralla "Geçilen kurallar" listesine yazılır.
  'uretim-emirleri.terminal-kapsam-disi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: istasyon kapsamı dışında',
    aciklama: 'Kişi, kapsamına girmeyen istasyonda iş başlatır, sürdürür ya da işe katılır. Durdurur: iş başlamaz. Gerekçeyle geç: başlatırken gerekçe yazılır. Uyarır: iş başlar, geçiş listeye yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-yetkinlik': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: istasyon yetkinliği yok',
    aciklama: 'Kişinin istasyon için yetkinlik kaydı yok. Durdurur: iş başlamaz. Gerekçeyle geç: başlatırken gerekçe yazılır. Uyarır: iş başlar, geçiş listeye yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-makine-yetkinligi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: makine yetkinliği yok',
    aciklama: 'Kişinin seçilen makine için yetkinlik kaydı yok. Durdurur: iş başlamaz. Gerekçeyle geç: başlatırken gerekçe yazılır. Uyarır: iş başlar, geçiş listeye yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-makine-secilmeli': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: makine seçilmemiş',
    aciklama: 'Makineli istasyonda makine seçmeden başlatma. Durdurur: makine seçilmeden başlamaz. Gerekçeyle geç: gerekçe yazılır. Uyarır: makinesiz başlar. SmartES makinesi olan istasyonda her etkide durur (çift sayım olur).',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-durusta-sayim': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: duruştaki işte sayım',
    aciklama: 'Durdurur: duruştaki işe sayım yazılmaz. Uyarır: sayım yazılır, geçiş listeye yazılır. Başlamamış işte sayım her etkide durur.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-muayene-belgesi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: muayene adımında zorunlu belge eksik',
    aciklama: 'Durdurur: belge eklenmeden muayene onaylanmaz. Uyarır: onaylanır, geçiş listeye yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-kisi-karti': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: ortak cihazda kişi kartı',
    aciklama: 'Durdurur: ortak cihazda başlat, sürdür, bitir, duruş ve hurda kişi kartı ister. Uyarır: kart istenmez, kayıt oturumdaki kişiye yazılır ve geçiş listeye yazılır.',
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
