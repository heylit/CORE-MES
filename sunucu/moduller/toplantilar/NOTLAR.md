# Notlar (toplantilar)

- Katılımcı ekranı `/profil/toplantilarim` (Profilim altı): `sayfa.profil` her roldedir, rol matrisi değişmez. Bildirim yolu kayıtlı
  bir sayfanın altında olmalıdır (`araclar/bildirim-yollari.test.ts`); ayrı `sayfa.toplantilarim` her role yetki göçü isterdi.
- Okuma uçları `oturum`; süzme serviste (`goruntulerMi`). Başkasının toplantısı 403 (sahiplik `kendi`).
- Takvimde geçmiş günde "Yapıldı" işaretlenmemiş toplantı gecikmiş görünür: sonuç yazılmasını hatırlatır.
- Göreve çevirme aksiyonun sürümünü artırır; projelerdeki tekil dizin (iptal dışı) ikinci açık görevi ayrıca reddeder.
- Kişi seçici `/kisiler/secim-ara` ucunu kullanır (`kisiler.oku` ya da istasyon işlemleri); rol dağılımında `toplantilar.yaz` alan role bu da gerekir.
- Bildirim başlığı serbest metindir (uygulama içi); e-posta konusu ve gövdesi yalnız sabit alanlardan kurulur (bildirim kurallar `toplantiAlanlari`).

## 3842 a dilim 1 (şablonlu canlı tutanak)
- Şablon kodda (`paylasilan/sozlesme/toplanti-sabitleri.ts` SABLON_TANIMLARI); dilim 1 yalnız `uretim-gg`. Göç kısıtı devir-teslim ve hazırlık kodlarını da kabul eder.
- Girdiler `GET /toplantilar/:id/girdiler`: açık toplantıda canlı (dün = toplantı gününden önceki tesis günü), kapanmışta `toplantilar_girdi_goruntusu`.
  Uç 'oturum' değildir (ADR 0007 madde 4 listesi değişmez): GIRDI_OKUMA_ISLEMLERI'nden biri gerekir (sayfa.toplantilar, toplantilar.oku, toplantilar.yaz, oee.oku, kalite-merkezi.oku); işlemsiz katılımcı toplantıyı görür, girdileri görmez (istemci paneli gizler).
  Görüntü kapatanın yetkisiyle alınır; okurken TOP-14 yeniden süzer. Kapanışta her blok kendi kayıt noktasında okunur; okunamayan blok "okunamadi" saklanır, kapanış durmaz.
- Kalite Merkezi üst kattadır (ADR 0006): açık uygunsuzluk sayısı `kaliteOzetiCozucusuKaydet` ile kablolamadan gelir; bağlı değilse blok "okunamadi".
- Hatırlatma işi saatte bir (`isler.ts`); iz `hatirlatma_oncesi`, `hatirlatma_gecikti`. Aksiyon bitince ya da iptal edilince üç aksiyon bildirimi kapanır.
- "Yapıldı işaretle" şablonlu toplantıda "Tutanağı kapat" adını alır; şablonsuz toplantıda eski akış aynıdır.
- Dilime girmeyen: termin riski ve plan/gerçek blokları, hazırlık şablonu (dilim 3), Yeni toplantı menüsünde şablon listesi (formda Şablon seçimi var), listede şablon süzgeci (satırda şablon adı var), projesiz aksiyon 3842-1 b ile ayrı dilimde (aşağıda).
- 3842-1 b: projesiz toplantının aksiyonu da "Göreve çevir" ile proje görevi olur; görevin projesi boştur (projeler göçü 20261129061500). Sorumlu Görevlerim'de "Toplantı görevi" olarak görür.


## 3842 a dilim 2 (vardiya devir-teslim, kart 3857)
- Şablon `devir-teslim` (Vardiya Devir-Teslim, 10 dk, tür üretim); göç yok: şablon kısıtı bu kodu dilim 1 göçünden beri kabul eder.
- Girdiler: önceki açık aksiyonlar (aynı şablon), devreden vardiyanın duruşları, kalite. Devreden vardiya TOP-16: toplantı başlangıcına
  en yakın vardiya bitişi, en çok 2 saat uzakta; bulunamazsa blok "Devreden vardiya bulunamadı" der, aralık uydurulmaz.
  Vardiya tanımları `vardiya/disari.ts` `gunlerinVardiyaTanimlari` (vardiya başladığı günün düzeniyle; 4888); blok `oee.oku` ister (yeni işlem yok). Cevaptaki `gun` toplantı günüdür.
- Dilime girmeyen: yarım kalan işler ve şu an duran tezgah blokları, hazırlık şablonu (dilim 3, 3863), Yeni toplantı menüsünde şablon listesi, listede şablon süzgeci.

## 3842 a dilim 3 (kart 3863)
- Yeni bloklar (hepsi `oee.oku`, görünür istasyonlar OEE listesinden): "Şu an duran tezgahlar" (`uretim-emirleri` `acikDuruslar`: durdur
  olayından sonra olay ya da bitiş yoksa duruş sürüyor), "Yarım kalan işler" ve "Sıradaki işler" (`acikIsEmirleri`, TOP-17).
  Canlıda o anki hal; kapanışta görüntüye o anki hal yazılır.
- Devir-teslim girdileri: önceki aksiyonlar, devreden vardiyanın duruşları, duran tezgahlar, yarım işler, kalite.
- Şablon `hazirlik-gg` (Üretim Hazırlık Gözden Geçirme, 15 dk): önceki aksiyonlar, sıradaki işler, duran tezgahlar. Göç yok (CHECK'te var).
- Bilgi satırı (`mesaj: true`): "Duruş kaydı yok" gibi satırda değer sütunu çizilmez; eski görüntüde alan yoktur, tire görünür.
- Formda başlangıç değişince bitiş süreyi koruyarak kayar (`bitisiKaydir`).
- Dilime girmeyen: Yeni toplantı menüsünde şablon listesi, listede şablon süzgeci, hazırlık durumunu (CNC, çizim, malzeme) gösteren blok.

## 3904 a dilim 2: Devreye Alma (kart 3904-2)
- Şablon `devreye-alma` (Devreye Alma (Kick-off), tür proje, 60 dk); gündem sipariş ve terminden üretime aktarmaya sekiz madde.
- Blok "Projenin hazırlık görevleri" (`projeler.oku`, `projeler` `projeninHazirlikGorevleri`, TOP-18): konu proje değilse satır
  "Konu proje değil; proje seçilince dolar", veri uydurulmaz. Üretime aktarma Hazırlık ekranında kalır; toplantı eksik maddeye aksiyon açar.
- 3905 a: blok okuyanın görebildiği görevlerdir (`projeninHazirlikGorevleri(db, kullanici, projeId)`). Kapanış görüntüsü kapatanın gördüğü bütün
  satırları görev kimliğiyle saklar; okurken `gorunenGorevIdleri` ile okuyana göre süzülür, özet ve 12 satır sınırı ("+N görev daha") kalandan
  kurulur; kimlik cevapta yoktur. Kapatanın göremediği görev görüntüde yoktur (yönetici kapatırsa hepsi).
- Şablon `konuTuru: 'proje'` taşır: formda şablon seçilince Konu Proje olur.
- Göç 20261129194500: şablon CHECK'i `devreye-alma` ve `uretilebilirlik-gg` (3904-1) ile genişler; satır değişmez.
- Ön izlemedeki ikinci blok (emirlerin hazırlık eksikleri) girmedi: hazırlık görevi zaten emir ve madde başınadır, aynı eksiği iki kez gösterirdi.

## 3904 a dilim 1: Üretilebilirlik Gözden Geçirme (kart 3904-1)
- Şablon `uretilebilirlik-gg` (tür yeni `muhendislik`, 45 dk, konu RFQ); gündem parça ve talepten sonuç önerisine yedi madde. Go/No-Go kararı RFQ'nun kendi sekmesinde verilir; toplantı yalnız okur.
- Konu türü `rfq` (sütun `rfq_id`, `siparisler_rfq`'ya FK). Konu, arama ve bağlama okuyana göre: `siparisler/disari` `rfqKonuOzeti`, `rfqAra`; RFQ'yu okuyamayan bağlayamaz (400 "RFQ bulunamadı", olmayanla aynı cevap), aramada görmez, katıldığı toplantıda konu ayrıntısı null. Değiştirmede konu aynı RFQ kalıyorsa denetlenmez. İptal RFQ aramaya gelmez.
- Bloklar (TOP-19, `siparisler.oku` ya da `siparisler.rfq-degerlendir`): RFQ özeti, RFQ dosyaları (okuyanın Ortak Dosyalar düzeyi; klasörü görmüyorsa yetkisiz), ön teknik ve Go/No-Go. Kaynak `rfqToplantiOzeti(db, kullanici, rfqId)`.
- RFQ başkasına kopyalanmaz (RFQ yazarıyla uzlaşı): kapanış görüntüsü RFQ bloklarının yerine boş işaret saklar, kapanmış toplantıda bu bloklar okuyan için canlı okunur (RFQ'daki sonraki değişiklik görünür).
- Göç 20261130073700: `rfq_id` sütunu, tek konu kısıtı ve tür kısıtı genişler; satır değişmez.


## 3904 a dilim 3: RFQ sayfasından toplantı (kart 3904-3, RFQ yazarı 4001-7 ile)
- `/toplantilar/yeni?rfq=<id>`: yeni toplantı formu üretilebilirlik GG şablonu ve Konu=RFQ ile açılır; RFQ `konu-ara?tur=rfq&id=` ile okuyana göre gelir ve seçilir. Bulunamazsa (okuyamayan, iptal, olmayan) konu boş kalır, formda ileti. Şablonun ön seçimi varsayım (geri alma ucuz).
- `konu-ara` `id` alır, yalnız RFQ konusunda (başka türde 400).
- İptal RFQ konu olarak bağlanamaz (400 "RFQ bulunamadı."), aramada da gelmez.
- `disari.ts` `rfqToplantilari(db, kullanici, rfqId)`: `{ id, baslik, baslangic, durum }[]`, okuyanın görebildikleri (toplantilar.oku hepsini, diğeri düzenlediği ya da katıldığı), başlangıç yeniden eskiye.

## 4057 a: RFQ maddelerinden toplantı, toplantıda formu aç (RFQ yazarı 4064 ile)
- RFQ sayfası "Toplantı planla (n)" ile `/toplantilar/yeni?rfq=<id>&madde=<anahtar>...` açar; form üretilebilirlik GG şablonu, Konu=RFQ ve gündemi seçilen maddelerle dolu açılır (`GET /toplantilar/rfq-maddeleri`, okuyana göre; bilinmeyen ve tekrarlanan düşer). Elle madde eklenir; konu RFQ'dan çıkınca bağ düşer, metin kalır.
- `toplantilar_gundem.rfq_madde` (göç 20261201075656, boş olabilen, yalnız ekleme): anahtar `<tür>:<ad>` (rfq, on-teknik, go-no-go, baslik, kalem; anlamı siparisler/disari'da). Gövdede madde düz metin ya da `{ metin, rfqMadde }`; cevapta `gundem` (metin) aynı, yanında `gundemMaddeleri` (sıra, bağ, RFQ'daki güncel hali, yazabilir).
- `POST /toplantilar/:id/gundem/:sira/rfq-yaz` `{ deger, not }`: aynı işlemde siparisler/disari `rfqMaddeYaz` ve o maddeye tutanak notu ("RFQ'ya yazıldı · <etiket>: <değer adı> · <not>"). Toplantı RFQ sürümünü taşımaz; aynı işlemde okunan sürümle yazılır, arada başkası yazdıysa 409 (RFQ yazarıyla uzlaşı, 4064).
- Varsayım: tutanak kapanınca (Yapıldı) toplantıdan RFQ'ya yazılmaz; kapanmış toplantı sonrası düzeltme RFQ ekranından yapılır. Geri alma ucuz (kural tek satır).
- Varsayım: RFQ'dan madde seçilince şablonun genel gündemi gelmez, gündem yalnız seçilen maddelerdir (ön izleme A). Geri alma ucuz (istemci).
- İlgili kayıt seçici (4142-1): `IlgiliKayitSecici` (istemci toplantilar) tür seçimi ve ortak `KayitSecici`'dir; arama `GET /toplantilar/konu-ara?tur=` (rfq, siparis, uretim-emri, proje, malzeme, firma). Sipariş ve malzeme sahibinin `kayitAramaKaynaklari` ile aranır (siparisler/disari, malzemeler/disari; yalnız okuma). Bu dilimde toplantıda saklanan konu türleri değişmez; sipariş ve malzeme bağı 4142-2'de çoklu ilgili kayıtla gelir.
- Varsayım (4142-1): proje, üretim emri ve firma araması bugünkü gibi kaynak okuma işlemine bakmaz (yalnız toplantilar.yaz); yalnız yeni türler okuma işlemi ister. Geri alma ucuz (servis tek dal).
- Çoklu ilgili kayıt (4142-2, md1 a): `toplantilar_ilgili` (göç `*_toplantilar_ilgili.sql`). Gövdede `konu` ana kayıttır (RFQ, sipariş, üretim emri, proje, malzeme, firma ya da serbest), `ilgililer` öteki kayıtlardır (en çok 9). Cevapta `ilgililer` ana kayıt başta; okuyamadığı RFQ, sipariş ya da malzemede yalnız tür gelir. Eski konu sütunları (`proje_id`, `uretim_emri_id`, `firma_id`, `rfq_id`) ana kayıtla aynı tutulur; girdi blokları, RFQ gündem bağı ve aksiyon görevi onları okur. Sütunların kaldırılması ayrı göç ve ayrı karttır.
- Varsayım (4142-2): okuyanın göremediği öteki kayıt değiştirmede korunur ve listenin sonuna geçer; ana kaydı göremeyen düzenleyen onu değiştiremez: form konu yerine "Kayıt gizli" yazar ve `{ tur: 'gizli' }` gönderir, ana olduğu gibi kalır (Risk 2 R1). Geri alma ucuz (kurallar tek işlev).
- Ana sayfa (4142-3, md2 a): liste ortak ızgaradır (`useIzgaraListesi`, kip kayit); ilgili kayıt sütunu tür simgesi, no (kayda bağlantı) ve ad; okuyamayana "Kayıt gizli". Üstte tür çipleri: o türde ana ya da öteki ilgili kaydı olan toplantılar kalır, "Serbest" ilgili kaydı olmayanlar; çip sayısı yüklü listedendir (son 200). Liste ilgili kayıtları tek sorguda alır, aynı kayıt istekte bir kez okunur. Gruplama yok.
- Varsayım (4142-2): sipariş ana kayıtta tarih siparişin terminidir; iptal sipariş bağlanabilir (genel arama iptali de getirir). Geri alma ucuz.

## 4973: aksiyon ile görevi birlikte kapanır
- Aksiyon toplantılarda, görev projelerdedir; ikisi aynı işlemde yazılır. Görev -> aksiyon yönü `projeler` olayıdır (`toplanti-gorevi-olayi.ts`,
  bağ `sunucu/kablolama/projeler.ts`); aksiyon -> görev yönü `projeler/disari` `toplantiGoreviKapat`.
- Kilit sırası her iki yönde görev, sonra aksiyon: `aksiyonDurumuYaz` önce `toplantiGoreviKilitle` çağırır.
- Görevi önceden bitmiş açık aksiyonları saatlik iş kapatır (göç yok). Tersi, aksiyonu önceden bitmiş ama görevi açık kalmış kayıt, kendiliğinden kapanmaz.
