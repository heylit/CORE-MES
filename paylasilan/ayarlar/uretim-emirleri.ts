import type { AyarTanimi } from '../ayar-tanimi.ts';

// 4275 (kart madde 6): elle üretim girişinde engel başına iki kip; varsayılan Uyarıyla geç (kullanıcı 08.12: "varsayılan durdur olmasın serbest olsun").
const ELLE_KIPLERI = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'uyar', etiket: 'Uyarıyla geç' }];
const ELLE_GIRISI_EKRANI = 'Arkon › Ayarlar › Üretim › Elle üretim girişi';
const TERMINAL_KURALLARI_EKRANI = 'Arkon › Ayarlar › Üretim › Üretim Terminali';
const UYARILAR_EKRANI = 'Arkon › Ayarlar › Üretim › Operatöre gösterilen uyarılar';
// 4273 (karar 07.12 madde 1): satır etkisi Durdurur / Gerekçeyle geç / Uyarır; saklanan değerler 4213 kipleriyle aynıdır.
const GECIS_KIPLERI = [{ deger: 'durdur', etiket: 'Durdurur' }, { deger: 'sor', etiket: 'Gerekçeyle geç' }, { deger: 'gec', etiket: 'Uyarır' }];
// 4697 (kullanıcı 22.12): önceki adımın parçası eksikken geçiş; Direkt geç operatöre uyarı göstermez, geçiş izi ikisinde de yazılır.
const ONCEKI_ADIM_KIPLERI = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'uyar', etiket: 'Uyarıyla geç' }, { deger: 'direkt', etiket: 'Direkt geç' }];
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
  // yönetici değiştirir (4273 madde 4); Sistem Ayarları salt okunur. Kartsız başlatma 4706'dan beri Uyarır kurulumludur: kart isteğe bağlı. 4273: 4271 alışma anahtarı kalktı, yerini yedi satır aldı (aşağıda);
  // hazırlık maddelerinin etkisi (CNC dahil) madde tablosundadır.
  'uretim-emirleri.terminal-kartsiz-baslatma': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: malzemesi istasyonda görünmeyen işi kartsız başlatma',
    aciklama: 'Malzemesi istasyonda olan iş kart okutmadan başlar; bu satır malzemesi istasyonda görünmeyen iş içindir; önceki adımdan gelecek parça kendi satırındadır. Durdurur: malzeme kartı okutulmadan başlamaz; yalnız kartsız başlatma yetkisi olan kişi gerekçeyle başlatır ya da telefondan izin verir. Gerekçeyle geç: operatör gerekçe yazarak başlatır. Uyarır: iş başlar. Geçiş, kişi ve an iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4697 (kullanıcı 22.12): bağımlı ya da örtülü sonraki adım, önceki adımın parçası eksikken başlar mı. İki neden ayrı satırdır; ikisi de
  // kurulumda uyarıyla geçer (kullanıcı 22.12; hatalı satırı 4694-1 a "Başlasın").
  'uretim-emirleri.onceki-hatali-gecisi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ONCEKI_ADIM_KIPLERI,
    baslik: 'Önceki adımda hatalı ya da rework\'te parça var',
    aciklama: 'Durdur: bağımlı adım, ayrılan parça geri katılana kadar başlamaz. Uyarıyla geç: yalnız sağlam parçalarla başlar, operatör bekleyen adedi görür. Direkt geç: aynı şekilde, uyarısız başlar. Her geçiş "Geçilen kurallar"a yazılır; örtülü adım her seçenekte başlar.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.onceki-teslim-gecisi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ONCEKI_ADIM_KIPLERI,
    baslik: 'Önceki adımın parçası teslim alınmadı',
    aciklama: 'Durdur: parça teslim alınmadan iş başlamaz, malzeme etiketi istenir. Uyarıyla geç: etiketsiz başlar, operatör uyarıyı görür. Direkt geç: etiketsiz ve uyarısız başlar. Her geçiş "Geçilen kurallar"a yazılır; eksiye düşen stok teslim alınınca kapanır. İlk operasyonun hammaddesi bu ayara girmez.',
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
    aciklama: 'Durdurur: Üretim\'in verdiği yer dışında iş başlamaz ve sürmez. Gerekçeyle geç: operatör gerekçe yazarak başlatır. Uyarır: sorulmadan başlar. Geçiş, kişi, an ve atama iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4213-3 (karar 4213 madde 1 ve 2; kullanıcı 07.12 "alışma süresince engellerle yavaşlatmak istemiyorum"): terminalin kendi sorduğu
  // üç engel. Sunucu yalnız hedef aşımının Durdurur'unu denetler; gerekçeyi terminal sorar. 4695 b (kullanıcı 22.12): hedef dolunca fazla
  // sağlam gerekçeyle girilir.
  'uretim-emirleri.terminal-hedef-asimi': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'sor',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: hedefi aşan sağlam sayım',
    aciklama: 'Hedef adımın adedidir. Hedefe varınca terminal işi bitirmeye yönlendirir. Durdurur: fazla sağlam girilmez, terminal dışından (toplu giriş, bağlı sistem) gelen fazla sayım da reddedilir. Gerekçeyle geç: operatör fazlayı gerekçe yazarak girer; gerekçe, kişi ve an iş geçmişinde kalır. Uyarır: fazla sayım sorulmadan yazılır ve uyarı döner. Önceki adımdan gelenden fazla sayım bu satırla reddedilmez, uyarı verir. SmartES ve Kayıtlar sayfasından elle giriş kendi satırlarına bağlıdır. Malzeme istasyonda yoksa "Malzeme istasyonda yok" satırı geçerlidir.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4514 b (kullanıcı 15.12 "ayarlara ekle, üretim hazırlık, varsayılan uyarı olsun"): adıma girenden fazla sayılan sağlamın stoğa
  // girişi. Sayım adımda her kipte tam kalır; yalnız stoğa yansıyan sınırlanır. Kural uretim-emirleri kurallar.ts stokYansimasi.
  'uretim-emirleri.fazla-sayim-stogu': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: [{ deger: 'gec', etiket: 'Uyarır' }, { deger: 'sinirla', etiket: 'Stoğa girişi sınırlar' }],
    baslik: 'Üretim: önceki adımdan gelenden fazla sağlam sayım',
    aciklama: 'Uyarır: fazla sayılan parça da stoğa girer, sayımda uyarı görünür. Stoğa girişi sınırlar: sayım adımda tam kalır (sayaç, OEE, takım ömrü), stoğa yalnız önceki adımdan gelen kadarı girer; fark uyarıyla görünür ve önceki adımın sayımı düzeltilince stoğa girer. Bölünmüş emrin ilk adımında sınır emir adedidir. Terminal ve elle giriş için aynıdır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-eksik-bitirme': {
    modul: 'uretim-emirleri',
    tur: 'secim',
    varsayilan: 'gec',
    secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: hedefe ulaşmadan bitirme',
    aciklama: 'Durdurur: hedef adede ulaşmadan iş terminalden bitirilmez. Gerekçeyle geç: "Hedefe ulaşılmadı" penceresi gerekçe ister. Uyarır: sorulmadan biter. Sonraki operasyon burada sayılandan çok parça aldıysa her kipte önce eksik adet sorulur. Eksik adet her kipte sonraki adımda eksik olarak görünür.',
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
  // 4366 a: veri bozmaz (sayım ve kayıt kaybı yok, kalite riski): varsayılan Uyarır.
  'uretim-emirleri.terminal-bekleme-bitmedi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: önceki adımın beklemesi bitmeden başlatma',
    aciklama: 'Rotada adımdan sonra bekleme (kuruma, soğuma) varsa ardıl adım bekleme bitmeden başlatılırken. Durdurur: bekleme bitmeden başlamaz. Gerekçeyle geç: gerekçe yazılır. Uyarır: başlar. Geçiş, kişi ve an iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4471 D2 (karar 14.12 "a Risk cizgisiyle"): kayıt eksiği yok (bekletme işareti durur); kurulum bugünkü Durdurur.
  'uretim-emirleri.terminal-emir-beklemede': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'durdur', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: emir beklemede',
    aciklama: 'Bekletilmiş emirde adım başlatma, ayar, devam ya da devralma. Durdurur: bekletme kaldırılmadan başlamaz. Gerekçeyle geç: gerekçe yazılır. Uyarır: başlar, bekletme işareti kalır. Kalite kararı bekleyen emir her etkide durur. Geçiş, kişi ve an iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4471 D3 (karar 14.12 "a Risk cizgisiyle"): iş kutusu Kalite Merkezi ilk parça bekleyenleri; kurulum bugünkü Durdurur.
  'uretim-emirleri.terminal-ilk-parca-bitirme': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'durdur', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: ilk parça kararı beklerken bitirme',
    aciklama: 'İlk parça kararı bekleyen parça varken adımı bitirme. Durdurur: karar gelmeden bitmez. Uyarır: adım biter, bekleyen parça Kalite Merkezi\'nde karar bekler; onaylanınca sonraki adıma geçer, reddedilirse red olur. Geçiş, kişi ve an iş geçmişinde kalır. Elle girişin satırı ayrıdır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4623 B (Risk k4; 08.12 engel varsayılanı Uyarıyla geç): veri bozmaz, sahip CORE'a önce kaydedendir.
  'uretim-emirleri.terminal-smartes-calisiyor': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: iş SmartES\'te çalışıyor',
    aciklama: 'SmartES işin bu makinede çalıştığını bildiriyor ama CORE\'a henüz yazılmadı (örneğin SmartES kişisi eşlenmedi). Durdurur: terminalden başlamaz; SmartES hareketi yazılınca iş çalışıyor görünür. Gerekçeyle geç: gerekçe yazılır. Uyarır: başlar; SmartES\'in başlatması "iki yerde başlatıldı" olarak kalır. Geçiş, kişi ve an iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4693 D2 (kullanıcı kartı 22.12 madde 1 a): kurulum Gerekçeyle geç.
  'uretim-emirleri.terminal-emir-makinesi-disi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'sor', secenekler: GECIS_KIPLERI,
    baslik: 'Üretim Terminali: makine emirde seçili değil',
    aciklama: 'Operatör işi, üretim emrinde o adım için seçilmemiş bir makinede başlatır ya da sürdürür. Emirde seçili makineler: adımın makinesi, aday makineleri ve planda bölünmüş payların makineleri. Durdurur: iş o makinede başlamaz. Gerekçeyle geç: operatör gerekçe yazarak başlatır. Uyarır: sorulmadan başlar. Emirde makine seçilmemişse sorulmaz; Üretim\'in verdiği makine kendi satırına bağlıdır. SmartES ve elle girişte sorulmaz. Geçiş, kişi ve an iş geçmişinde kalır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4620 D5c2 (karar madde 3 a, KURGU T8; 08.12 engel varsayılanı Uyarıyla geç): hurda sayımı veriyi bozmaz, iz kalır.
  'uretim-emirleri.terminal-lotta-hurda': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: üretim lotunda hurda sayımı',
    aciklama: 'Üretim lotunda hatalı parça -H lotuyla ayrılır, hurda ve rework kararını kalite verir. Durdurur: lotlu işte hurda sayılmaz. Uyarır: hurda yazılır, geçiş listeye yazılır. Hurda geri alma her etkide serbesttir.',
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
  // 4390 (kullanıcı 11.12 "a"): Gerekçeyle geç yoktur; sayımda gerekçe penceresi açılmaz, eksik sayım anında bilinir. Kurulumda Uyarır
  // (kullanıcı 11.12 "durdurmasın varsayılan ayar uyarsın"; 3340'ın Durdurur'u satırdan seçilir); alışma ön ayarı bu satıra dokunmaz. SmartES ve tezgâhtan gelen sayım her etkide durur (operatör uyarıyı görmez).
  'uretim-emirleri.terminal-malzeme-yok': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: IKI_ETKI,
    baslik: 'Üretim Terminali: malzeme istasyonda yok',
    aciklama: 'Sayımda girdi (hammadde ya da önceki adımın parçası) istasyonda yetmezse. Durdurur: sayım yazılmaz. Uyarır: sayım yazılır, eksik girdi istasyonda eksiye düşer ve stok iş kutusunda düzeltilecek satır olur; operatör uyarıyı görür, geçiş listeye yazılır. SmartES ve tezgâhtan gelen sayım her etkide durur.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.terminal-otomatik-malzeme-istegi': {
    modul: 'uretim-emirleri',
    tur: 'boolean',
    varsayilan: true,
    baslik: 'Üretim Terminali: başlatırken eksik malzeme için otomatik istek',
    aciklama: 'Açıkken iş başlatılırken istasyonda olmayan her girdi için depoya malzeme isteği açılır. Kapalıyken istek açılmaz; iş yine uyarıyla başlar, eksik malzeme uyarıda kalır ve gerekirse "Malzeme iste" ile elle istenir. Malzeme istasyona gelmeden sayım "Malzeme istasyonda yok" satırına göre durur ya da eksiye düşer.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4275 (kart madde 6; karar 07.12 SM3 "c" ilk parça ve SmartES makinesi dahil): Üretim akışından elle üretim girişinin engelleri.
  // Terminal satırlarından bağımsızdır. Malzeme yok (Risk e4) ayarsızdır: 4213-4 gelene kadar bugünkü kuralla çalışır.
  'uretim-emirleri.elle-engel-ilk-parca': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: ilk parça kararı bekleniyor',
    aciklama: `Durdur: ilk parça kararı gelmeden adım elle girişle bitmez (sayım yazılır, adım açık kalır). Uyarıyla geç: adım biter, sağlam adet karar beklemeye devam eder; Kalite reddederse parçalar sonraki adıma geçmiş olur.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-makine-dolu': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: makine o saatte dolu',
    aciklama: `Durdur: girişin saat aralığı makinenin kayıtlı başka çalışmasıyla kesişirse giriş yazılmaz. Uyarıyla geç: sayım yazılır, makine kullanımı yazılmaz (makine süresi ve OEE iki kez sayılmaz).`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-istasyon-dolu': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: istasyon o saatte dolu',
    aciklama: `Durdur: makinesiz girişin saat aralığı istasyonun kayıtlı başka çalışmasıyla kesişirse giriş yazılmaz. Uyarıyla geç: sayım yazılır, istasyon kullanımı yazılmaz.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-yetkinlik': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: üretenin istasyon ya da makine yetkinliği yok',
    aciklama: `Durdur: üreten kişinin istasyon ya da makine yetkinliği yoksa giriş yazılmaz. Uyarıyla geç: giriş yazılır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // Kullanıcı 08.12: üretenin istasyon kapsamı da ayarlıdır. Girişi yapanın kendi kapsamı (elle giriş yetkisi) geçilmez.
  'uretim-emirleri.elle-engel-kapsam': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: üreten istasyonun kapsamı dışında',
    aciklama: `Durdur: üreten kişinin iş merkezi kapsamı dışındaki istasyona giriş yazılmaz. Uyarıyla geç: giriş yazılır. Girişi yapanın kendi kapsamı her kipte aranır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-smartes-makinesi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: makine SmartES\'ten üretiyor',
    aciklama: `Durdur: üretimi SmartES'ten aktarılan makineye elle giriş yazılmaz. Uyarıyla geç: giriş yazılır; aynı üretim SmartES'ten de gelirse iki kez sayılır. Makinede elle giriş kapalıysa her kipte yazılmaz.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-hazirlik': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: hazırlık eksik',
    aciklama: `Durdur: başlatmayı durduran hazırlık maddesi eksikse adım elle girişle başlamaz. Uyarıyla geç: başlar. Hazırlık'ta elle "eksik" işaretlenen madde her kipte durdurur; çizimin kendi ayarı vardır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // Kullanıcı 08.12: terminalde kilitli çizim elle girişte kendi ayarıyla geçilir (terminal kilidi değişmez).
  'uretim-emirleri.elle-engel-cizim': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: çizim revizyonu eksik',
    aciklama: `Durdur: çizim revizyonu onaylanmadan adım elle girişle başlamaz. Uyarıyla geç: başlar; üretim yanlış revizyonla yapılmış olabilir.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-malzeme-yok': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: malzeme ya da önceki adımın parçası istasyonda yok',
    aciklama: `Durdur: girdi (hammadde ya da önceki adımın parçası) istasyonda yoksa elle giriş yazılmaz. Uyarıyla geç: giriş yazılır, eksik girdi istasyonda eksiye düşer ve stokta eksi bakiye olarak görünür; hangi partiden geldiği sonradan elle bağlanır (o zamana kadar parti izi boştur).`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-atama-disi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: iş başka kişiye ya da makineye atanmış',
    aciklama: `Durdur: Üretim'in verdiği yer dışında giriş yazılmaz. Uyarıyla geç: giriş yazılır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  'uretim-emirleri.elle-engel-makine-ayrimi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: makine bu saatte başka işe ayrılmış',
    aciklama: `Durdur: planda makine başka işe ayrılmışken giriş yazılmaz. Uyarıyla geç: giriş yazılır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // 4560 (karar 17.12 madde 3): Üretim akışının fason satırında gidiş, önceki adımın sayılanını aşabilir; aşan kadar parça istasyonda eksiye düşer.
  'uretim-emirleri.elle-engel-fason-gidis-asimi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: önceki adımda sayılmamış parça fasona gidiyor',
    aciklama: `Durdur: fasona en çok önceki adımın sağlam sayılanı gider. Uyarıyla geç: gidiş onayla yazılır; istasyonda olmayan parça orada eksiye düşer, firmaya tam adet gider. Önceki adım sonradan sayılınca eksi kapanır.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // 4668 D2 (kullanıcı 21.12): Üretim akışı düzeltme noktasıdır; önceki adım başlamadan da fasona gidiş onayla yazılır.
  'uretim-emirleri.elle-engel-fason-sira': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: önceki adım başlamadan fasona gidiş',
    aciklama: `Durdur: önceki adım başlamadan fasona gidiş yazılmaz. Uyarıyla geç: gidiş onayla yazılır ve geçiş defterine girer. Okut, Depo işleri ve sevkiyatta kural değişmez.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // 4924 D3 (kullanıcı 24.12): üretim saati hammaddenin mal kabulünden önceyse giriş onayla yazılır.
  'uretim-emirleri.elle-engel-hammadde-once': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'uyar', secenekler: ELLE_KIPLERI,
    baslik: 'Elle üretim girişi: üretim, hammadde girişinden önce',
    aciklama: `Durdur: üretim zamanı emrin hammaddesinin mal kabulünden önceyse giriş yazılmaz. Uyarıyla geç: giriş onayla yazılır ve geçiş defterine girer. Açılış stoğunun giriş zamanı bilinmediği için sorulmaz.`,
    degistirenEkran: ELLE_GIRISI_EKRANI,
  },
  // 4471 (kullanıcı 14.12): Üretim Hazırlık'tan gönderirken eksik bilgi. Kurulumda Uyarır; hangi türde gerektiğini Hazırlık şablonu söyler.
  // İstasyon ve rota girdisi bu satırlardan bağımsız her etkide durdurur (#1257, #1372).
  'uretim-emirleri.gonderme-adim': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: operasyon adımı yok',
    aciklama: 'Pakette hiç operasyon adımı yoksa. Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.gonderme-bilgi': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: iş emri bilgisi eksik',
    aciklama: 'No, parça adı, revizyon, operasyon ya da hedef adet boşsa. Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.gonderme-resim': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: teknik resim yok',
    aciklama: 'Ana teknik resim seçilmemişse (şablonda satırı yoksa yalnız talaşlı işte aranır). Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.gonderme-plan': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: kontrol planı ya da numune planı yok',
    aciklama: 'Kontrol ya da numune planı eksikse (şablonda satırı yoksa yalnız kalite işinde aranır). Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.gonderme-liste': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: toplama, montaj ya da boya listesi eksik',
    aciklama: 'Depo, montaj ya da boya işinin listesi eksikse. Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  'uretim-emirleri.gonderme-seri': {
    modul: 'uretim-emirleri', tur: 'secim', varsayilan: 'gec', secenekler: GECIS_KIPLERI,
    baslik: 'Gönderirken: seri numarası şablonu eksik',
    aciklama: 'Markalama işinde seri numarası şablonunda {SEQ} yoksa. Durdurur: iş gönderilmez. Gerekçeyle geç: gerekçe yayın geçmişine yazılır. Uyarır: iş gider, eksik madde yayın geçmişine yazılır.',
    degistirenEkran: TERMINAL_KURALLARI_EKRANI,
  },
  // 4672 (karar 21.12 madde 3 a): operatöre dönen bilgi uyarıları; kurulum OPERATOR_UYARISI_KURULUMU ile aynı (test denetler).
  'uretim-emirleri.uyari-girdi-teslim': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Girdi istasyona teslim edilmedi',
    aciklama: 'Başlatmada ve sağlam sayımda, adımın girdisi depoda ya da başka yerde dururken. Kapalıyken söylenmez; "Malzeme istasyonda yok" satırının etkisi değişmez. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-girdi-stokta-yok': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Girdi stokta yok',
    aciklama: 'Başlatmada ve sağlam sayımda, adımın girdisi hiçbir yerde serbest değilken. Kapalıyken söylenmez; "Malzeme istasyonda yok" satırının etkisi değişmez. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-parca-teslim': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Önceki adımın parçası teslim edilmedi',
    aciklama: 'Önceki adımın parçası bu istasyona teslim edilmeden başlatma ya da sayım yapılınca. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-rotada-girdi-yok': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Rotada girdi tanımlı değil',
    aciklama: 'Adımlı ürün emrinde ilk adımda girdi tanımlı değilken başlatılınca; sayım stoktan malzeme düşmez. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-istasyonda-red': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: İstasyonda red ya da karar bekleyen parça',
    aciklama: 'İstasyonda adımın parçasından red ya da kalite kararı bekleyen varken her komutta. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-girenden-fazla': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Sayılan önceki adımdan gelenden fazla',
    aciklama: 'Adımda sayılan önceki adımdan gelenden ya da bölünmüş emrin adedinden fazla olunca. İlk adımın hedef aşımı "Hedefi aşan sağlam sayım" satırına bağlıdır. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-parca-baska-kart': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Parça başka karta girdi',
    aciklama: 'Sağlam sayılan parça ürünün statülü kartına girince (yeni kartı teslim alın). Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-baslatma-malzeme-eksik': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: true,
    baslik: 'Operatöre uyarı: Malzeme eksikken iş başladı',
    aciklama: 'Başlatmada girdi eksikse; açılan malzeme isteğinin numarası söylenir. Kapalıyken istek yine açılır. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-sira-disi-baslatma': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: true,
    baslik: 'Operatöre uyarı: Önceki adım bitmeden başlatıldı',
    aciklama: 'Sıradaki adım önceki adım bitmeden ya da devir adedi gelmeden başlatılınca. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-eksi-bakiye': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: true,
    baslik: 'Operatöre uyarı: Adım ya da emir eksi bakiyeyle bitti',
    aciklama: 'Adım sonraki adımın saydığından az kapanınca ya da emir eksi bakiyeyle bitince. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-sayim-bekliyor': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: true,
    baslik: 'Operatöre uyarı: İş başlamadan gelen sayım bekliyor',
    aciklama: 'Terminal iş başlamadan sayım gönderince; sayım iş başlayınca yazılır. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-uygunsuz-malzeme': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: true,
    baslik: 'Operatöre uyarı: İstasyonda işin uygunsuz malzemesi',
    aciklama: 'Kart okutulmadan yapılan sayım sağlam lottan düşerken, işe verilmiş ama reddedilmiş ya da kararı beklenen bir lot da istasyonda duruyorsa. Parça ondan işlendiyse kartı okutulur. Açıkken terminal ve elle giriş cevabında görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
  'uretim-emirleri.uyari-tezgah-okuma-yok': {
    modul: 'uretim-emirleri', tur: 'boolean', varsayilan: false,
    baslik: 'Operatöre uyarı: Tezgâhtan okuma yok',
    aciklama: 'Tezgâhın okuması kesilince terminalde "Okuma yok, sayım terminalden sürer" şeridi. Kapalıyken şerit çizilmez; sayım yine terminalden sürer, okuma gelince tezgâh şeridi kendiliğinden döner. Kesinti Tezgâh bağlantısı ekranında her zaman görünür.',
    degistirenEkran: UYARILAR_EKRANI,
  },
} as const satisfies Record<string, AyarTanimi>;
