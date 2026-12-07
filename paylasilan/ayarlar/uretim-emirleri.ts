import type { AyarTanimi } from '../ayar-tanimi.ts';

const TERMINAL_KURALLARI_EKRANI = 'Arkon › Ayarlar › Üretim › Üretim Terminali';
const GECIS_KIPLERI = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }, { deger: 'gec', etiket: 'Direkt geç' }];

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
  // 4271 (karar 07.12 madde 1 ve 2): alışma kipi. Açıkken veri bozmayan engeller (kapsam dışı, yetkinlik, makine seçilmemiş, duruşta sayım,
  // muayene belgesi, ortak cihazda kişi kartı) sorulmadan geçilir, her geçiş iz bırakır. Stok, lot ve kalite kaydını bozan engeller durur.
  'uretim-emirleri.terminal-alisma-kipi': {
    modul: 'uretim-emirleri',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Üretim Terminali: alışma kipi',
    aciklama: 'Açıkken şu engeller işi durdurmaz, her geçiş kişi ve anla "Alışma kipinde geçilenler" listesine yazılır: istasyon kapsamı dışı, yetkinlik yok, makine seçilmemiş (SmartES makinesi olan istasyonda değil), duruşta sayım, muayene belgesi eksik, ortak cihazda kişi kartı. Stok, lot ve kalite kaydını bozan engeller (ilk parça, önceki adım, fason, çizim eksik vb.) yine durdurur. Alışma bitince kapatın.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-kartsiz-baslatma': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'durdur',
    secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }],
    baslik: 'Üretim Terminali: refakat kartı okutmadan başlatma',
    aciklama: 'Durdur: kart okutulmadan iş başlamaz; yalnız kartsız başlatma yetkisi olan kişi gerekçeyle başlatır ya da telefondan izin verir. Sorarak geç: operatör de gerekçe yazarak başlatır; gerekçe, kişi ve an kart listesinde "Gerekçeli" olarak kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4213-2 (karar 4213 madde 1 ve 5, teyit kartı 06.12 a; Direkt geç kullanıcının ek isteği): sunucunun denetlediği üç engel. Sorarak geç'te
  // operatör gerekçe yazar; Direkt geç'te sorulmadan geçer. Her geçiş iş geçmişine kişi, an ve aşılan engelle yazılır. Varsayılan Direkt geç
  // (kullanıcı 06.12): ayar satırı olmayan her kurulumda, canlı dahil, güncellemeyle bu engeller gerekçesiz aşılır; Durdur seçilebilir.
  'uretim-emirleri.terminal-makine-ayrimi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: makine bu saatte başka işe ayrılmış',
    aciklama: 'Durdur: planda o makine başka işe ayrılmışken iş o makinede başlamaz ve sürmez. Sorarak geç: operatör gerekçe yazarak başlatır. Direkt geç: sorulmadan başlar. Geçiş, kişi, an ve ayrım iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-atama-disi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: iş başka kişiye ya da makineye atanmış',
    aciklama: 'Durdur: Üretim Hazırlık\'ın verdiği yer dışında iş başlamaz ve sürmez. Sorarak geç: operatör gerekçe yazarak başlatır. Direkt geç: sorulmadan başlar. Geçiş, kişi, an ve atama iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-cnc-kurulumu': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: CNC kurulumu eksik',
    aciklama: 'Yalnız CNC kurulumu eksikken. Durdur: iş başlamaz (müdür emirde muaf tutabilir). Sorarak geç: operatör gerekçe yazarak başlatır. Direkt geç: sorulmadan başlar. Çizim, yayın ve elle "hazır değil" işareti hiçbir kipte geçilmez. Geçiş iş geçmişinde kalır.',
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
    aciklama: 'Durdur: hedefe varınca sağlam +1 kapanır. Sorarak geç: hedef aşılırken operatöre bir kez sorulur. Direkt geç: sayım sorulmadan sürer, fazla adet sayıma girer. Malzeme istasyona gelmeden sayım kuralı her kipte geçerlidir.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-eksik-bitirme': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: hedefe ulaşmadan bitirme',
    aciklama: 'Durdur: hedef adede ulaşmadan iş terminalden bitirilmez. Sorarak geç: "Hedefe ulaşılmadı" penceresi "Yine de bitir" ister. Direkt geç: sorulmadan biter. Eksik adet her kipte sonraki adımda eksik olarak görünür.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-talimat-eksigi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: zorunlu talimat maddesi işaretlenmemiş',
    aciklama: 'Durdur: zorunlu "Başlamadan önce" maddeleri işaretlenmeden iş başlamaz, "Bitince" maddeleri işaretlenmeden bitmez. Sorarak geç: eksik maddeler gösterilir, "Yine de" ile geçilir. Direkt geç: sorulmadan geçer. Geçilen maddeler her kipte adımın geçmişine yazılır.',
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
