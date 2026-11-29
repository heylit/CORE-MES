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
  Vardiya tanımları `vardiya/disari.ts` `vardiyaTanimlari`; blok `oee.oku` ister (yeni işlem yok). Cevaptaki `gun` toplantı günüdür.
- Dilime girmeyen: yarım kalan işler ve şu an duran tezgah blokları, hazırlık şablonu, Yeni toplantı menüsünde şablon listesi, listede şablon süzgeci.
