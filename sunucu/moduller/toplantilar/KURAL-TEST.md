# Kural - test eşlemesi (toplantilar)

| Kural | Tanım | Test |
|---|---|---|
| TOP-1 | Toplantı tek günlüktür (tesis saati); en çok 24 saat veritabanı kısıtı | kurallar.test.ts "TOP-1"; toplantilar.test.ts "toplantı tek günlüktür" (açma ve değiştirme) |
| TOP-2 | Yalnız planlanan toplantı değişir, iptal edilir, yapıldı işaretlenir | kurallar.test.ts "TOP-2, TOP-3"; toplantilar.test.ts "yapıldı ...", "iptal ..." |
| TOP-3 | "Yapıldı" başlangıçtan sonra; sonra karar ve aksiyon yazılır | kurallar.test.ts "TOP-2, TOP-3"; toplantilar.test.ts "yapıldı başlamadan işaretlenmez" |
| TOP-4 | İptal edilen toplantıya karar ve aksiyon yazılmaz | toplantilar.test.ts "iptal nedenle olur" |
| TOP-5 | Aksiyon açıkken, görevi yokken göreve çevrilir (3842-1 b: projesiz toplantıda projesiz görev); eşzamanlı iki çevirmeden biri geçer | kurallar.test.ts "TOP-5"; toplantilar.test.ts "projeli toplantının aksiyonu ... eşzamanlı", "projesiz toplantının aksiyonu" |
| TOP-6 | Düzenleyen ve katılımcı kendi toplantısını, `toplantilar.oku` hepsini görür; başkası 403; yazmada da (`toplantilar.yaz` göremediğine yazamaz) | kurallar.test.ts "TOP-6"; toplantilar.test.ts "açılan toplantıyı katılımcı görür", "toplantilar.yaz göremediği toplantıya yazamaz", "değişiklik ..." (çıkarılan kişi 403), "takvim ..." |
| TOP-7 | Konu bağı tek sütundur | kurallar.test.ts "TOP-7" |
| TOP-8, TOP-9 | E-posta zaman aralığı tesis saatiyle; saat değişince önceki aralık yazılır | kurallar.test.ts "TOP-8, TOP-9" |
| TOP-10 | Davet eklenene, değişiklik kalana, iptal çıkana; yapan almaz | kurallar.test.ts "TOP-10"; toplantilar.test.ts "açılan toplantıyı ...", "değişiklik ..." |
| TOP-11 | Görev planı bugünden son tarihe | kurallar.test.ts "TOP-11"; toplantilar.test.ts "projeli toplantının aksiyonu" |
| TOP-12 | Not, karar ve aksiyon gündemde olan maddeye ya da Genel'e (null) bağlanır | kurallar.test.ts "TOP-12"; toplantilar.test.ts "tutanak notu", "karar ve aksiyon gündem maddesine bağlanır" |
| TOP-13 | Not toplantı kapanana kadar yazılır; yalnız yazanı değiştirir ve siler | kurallar.test.ts "TOP-13"; toplantilar.test.ts "tutanak notu" |
| TOP-14 | Girdiler ucu GIRDI_OKUMA_ISLEMLERI'nden birini ister; girdi bloğu kaynağın okuma işlemini ister; kapanış görüntüsü okuyana göre süzülür, yalnız eklenir | kurallar.test.ts "TOP-14"; toplantilar.test.ts "girdiler", "önceki aksiyonlar" (işlemsiz katılımcı 403); uc-yetkisi.test.ts |
| TOP-15 | Girdi değerleri: veri yoksa null; OEE eşiği %65/%75 | kurallar.test.ts "TOP-15"; toplantilar.test.ts "girdiler" (sayım yok) |
| TOP-16 | Devir-teslimde devreden vardiya: başlangıca en yakın bitiş (en çok 2 saat), gece vardiyası ertesi gün biter, pasif sayılmaz, yoksa null | kurallar.test.ts "TOP-16"; toplantilar.test.ts "devir-teslim" |
| TOP-17 | Yarım iş çalışan adım; sıradaki iş emrin açık ilk adımı bekliyorsa; görünmeyen ve istasyonsuz adım gelmez | kurallar.test.ts "TOP-17"; toplantilar.test.ts "devir-teslim" |
| TOP-18 | Devreye almada projenin hazırlık görevleri: iptal gelmez, açık önce plan bitişine göre, geciken kötü, özet biten/toplam, 12 satırdan artan "+N görev daha"; konu proje değilse uydurulmaz; okuyan yalnız görebildiği görevi görür, kapanış görüntüsünde de (3905 a) | kurallar.test.ts "TOP-18", "TOP-18 (3905 a)"; toplantilar.test.ts "devreye alma"; istemci toplantilar.test.tsx "devreye alma şablonu" |
| TOP-19 | Üretilebilirlik GG RFQ blokları: özet (no, ayrı Konu ve Durum satırı, müşteri, müşteri RFQ no, en çok 12 kalem ve "+N kalem daha", miktar binlik nokta ve ondalık virgülle), dosyalar (tür ekran adıyla, klasörü görmeyene yetkisiz), ön teknik (engel kötü, risk uyarı, öneri) ve Go/No-Go; okuma işlemlerden biriyle; konu RFQ değilse uydurulmaz; RFQ okuyana göre, görüntüde saklanmaz, kapanmışta canlı; RFQ okuyamayan bağlayamaz | kurallar.test.ts "TOP-19"; toplantilar.test.ts "üretilebilirlik GG"; istemci toplantilar.test.tsx "devreye alma şablonu" |
| TOP-20 | RFQ sayfasından toplantı: kimlikle tek RFQ okunur (yalnız RFQ konusunda), iptal RFQ ne aranır ne bağlanır, rfqToplantilari okuyana göre ve yeniden eskiye; form RFQ ile açılınca şablon ve konu dolu | toplantilar.test.ts "RFQ sayfasından toplantı (3904-3)"; istemci toplantilar.test.tsx "RFQ sayfasından açılan form" |
| Bildirim (3842 a) | Aksiyon sorumlusuna görev bildirimi, bitince kapanır; kapanışta tutanak özeti; yarın ve gecikmiş aksiyona birer kez hatırlatma | toplantilar.test.ts "kapanış katılımcılara tutanak özeti", "hatırlatma" |
| Yetki | Okuma oturum (süzme serviste), bütün yazma `toplantilar.yaz`; göreve çevirme ayrıca `projeler.gorev-yaz` | uc-yetkisi.test.ts; toplantilar.test.ts "göreve çevirme projeler.gorev-yaz da ister" |
