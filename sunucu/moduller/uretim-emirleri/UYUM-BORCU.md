# Uyum borcu (uretim-emirleri) - bağlamada kapanacak

| No | Borç | Ekrana dokunur | Kapanış |
|---|---|---|---|
| UE-B1 | `kaynak_rota_revizyonu_id` yabancı anahtarsız (rota tablosu; yön kuralı) | Hayır | Bağlamada FK göçü |
| UE-B2 | KAPANDI (15.10.2026): `GET /uretim-emirleri` emri gören işlemlerle, `sayfa.stok` ve `sayfa.atolye` ile; `/bitenler` emri gören işlemlerle; `/:id` zaten `biri`; `/terminal/isler` artık yok. Ana sayfa özeti oturumla kalır, sayıları yetkiye göre süzülür | Hayır | Kapandı |
| UE-B3 | KAPANDI (borç değerlendirmesi 17.10.2026, yapılmış): stok tamamlama (`stok/uclar.ts` `/stok/uretim-emirleri/:id/tamamla`, `istemci/src/moduller/uretim-emirleri/StokTamamlama.tsx`), plan önizleme (`plan/uclar.ts` `/plan/onizle`) ve bölme/birleştirme (`istemci/src/moduller/recete-rota/emir-komutlari.ts`) var. EK işleri bölündü (kullanıcı kararı 2026-10-09, "Bolerek"): uretim-emirleri `emirMalzemeIhtiyaci` (brüt) verir, yazıldı. Stok: "Tamamla ve stokta" (bitmiş emrin sağlam adedini stoğa alır, bileşenleri düşer; iki adımlı) ve "Eksikleri teslim al". Plan: emir önizlemesi, öne al, plan sırasına dön, dondurmayı kaldır, partiyi böl ve birleştir. Yan ürün rotadan okunur (`kaynakRotaRevizyonId`) | Hayır | Stok ve plan konularında |
| UE-B4 | Arkon iş emri düzeyinde ayrı uç istemez; emir düzeyindeki komutlar sıradaki iş emrine yazar. Arıza bildirimi bugünkü "durdur + duruş nedeni"dir | Hayır | Arkon bağlamasında |
| UE-B5 | Bağımlılık (akışlı, bağımsız) sunucuda uygulanıyor (kart 639): adımı verilen komutla akışlı ve bağımsız adım paralel çalışır. Arkon terminali adımı göndermediği için sıralı kalır (636 a) | Evet | 639e, 639f (Arkon) |
| UE-B6 | KAPANDI (borç değerlendirmesi 17.10.2026, yapılmış): fason hareketi stoka kablolamayla yansıyor (`sunucu/kablolama.ts` `bag('fason hareketi -> stok', uretimEmirleri.fasonHareketiDinle, stok.fasonHareketiYansit)`). Fason gidiş/dönüş stoka hareket yazmaz (K-080 stokta yok) | Hayır | Stok fason konumu gelince |
| UE-B7 | Parti bölme ve birleştirme stok tarafı: bölmeden önce üst emre verilmiş sarf üstte kalır (üstün ihtiyacı alt partileri de sayar); birleşen (iptal) partiye verilmiş sarf ve iptal edilen alt partinin önceki adımlardaki malzemesi stokta kendiliğinden düşmez | Hayır | Stok konusunda (emir tamamlama) |
| UE-B8 | KAPANDI (denetim #31, #2014; 283 a; 647 a ile sınır uyarıya döndü, iz `asimlar`): adımın sağlamı adıma girenle sınırlı (önceki adımın sağlamı + birleşen kolların çıkışı − bu adımda ayrılan; `adimaGiren`); birleşme adımı iki taraftan gelenle sınırlı (is-emri.test.ts "ek adım ve akışlı birleşme"). Kollardaki hurda ana emrin ayrıntısında ayrı satırdır (`kolHurdasi`), ana emrin hurdasına karışmaz | - | Kapandı |
| UE-B9 | KAPANDI (borç değerlendirmesi 17.10.2026, yapılmış): parti kolu ekranı Reçete ve Rota'da (`istemci/src/moduller/recete-rota/emir-komutlari.ts` "kolN/kolM verilirse kol ayrılma adımından ... katılma adımına"); plan ve Arkon ekran istekleri `BASKA-MODUL-ISTEKLERI.md`'de kalıyor. Parti kolu ekranı yok: ek adım, birleşme planı ve bölmedeki yeni alanlar yalnız uçta; plan ekranı (P-PB1-2) ve Arkon (A-PB1-3) istekleri `BASKA-MODUL-ISTEKLERI.md`'de | Evet | Plan ve Arkon bağlamasında |
| UE-B10 | `uretim_sayimi.refakat_partisi_id` yabancı anahtarsız (parti stokundur, kart #125). Bu modül partiyi doğrulamaz (stok bu modülü okur, tersi döngü olur); sayım olayını dinleyen stok Dal 4'te (#126) reddeder, ret sayımı geri alır. Arkon sayımı partiyi henüz göndermez | Hayır | Aşama 2 (yabancı anahtar), #126, Arkon sayımı |
| UE-B11 | Paralel adım (639) uçları ekransız: adım uçları ve `asimlar` yalnız sunucuda; terminal ekranı 639e/f'de. `kurallar.ts` `adimGirdiAsimiIhlali` ve `ADIM_GIRDI_ASIMI` artık servisten çağrılmıyor (sınır 647 a ile uyarı); kendi testi (`kurallar.test.ts`) kilit dışında olduğu için kaldırılmadı | Evet | 639e, 639f; temizlik ayrı kartla |
| UE-B12 | Çok dallı emirde (1248 a) parti bölme, planlı birleşme, ileri adım bölmesi, `siradakiIsEmri` (terminalin varsayılan adımı) ve `fasonBeklemesi` sıra ile çalışır, dalı bilmez. Kol yalnız kopyalanan adımlar arasındaki öncülleri taşır. Dal çarpanı (1257) ve ara adım malzemesi (1258) yok | Hayır | 1257, 1258 ve bağlamada |
| UE-B12 | Onaylı kapanış (K1): dış maddeler (ölçüm, izlenebilirlik, fason, stok, sevkiyat, NCR) çözücü bağlanana kadar `bilinmiyor`; kapanış ekranı ve etiket K7'de; rol satırları K2'de. Kapanış okumaları açık kapanışları bellekte süzer (VARSAYIM: yüzlerle sınırlı) | Evet (K7) | K2, K3, K4, K7 |
| UE-B13 | Başlatma kısmı KAPANDI (3870): eksik uyaran hazırlık maddeleri (rota, malzeme, takım ömrü, makine ve diğerleri) iş emri başlatılırken başlatma cevabının uyarılarına tek satır olarak girer (`hazirlikUyarilari`, `baslatmaDenetimi`; terminal gösterir, başlatma durmaz; engel varsa uyarı gelmez). Kalan: Plan Keşfet > Hazırlık bunları okumaz (2062). Malzeme maddesi miktar değil serbest stok varlığına bakar | Evet (plan) | 2062 |
| UE-B14 | Dış işlem emri (2428 p1): parti ve konum stok kimliğidir, yabancı anahtarsız (stok üst kat). Parti belgesinin elle açma ucu, gidişi, mal kabulde dönüşü ve tamamlamada partiye girişi stoktadır (p3); Fason talebi ve Dış operasyonlar listesi satın almadadır (p2); ekranlar p4. Bu modülde uç: ayrıntı, emrin fason adımına elle açma, parti belgesinin iptali | Evet (p4) | 2428 p2, p3, p4 |
| UE-B15 | Bekletme (3050 a) SmartES'e yansımaz: beklemedeki emrin başlamamış iş emirleri SmartES'e gönderilmemeli, çalışanlar gitmeli. Bugün SmartES bağlantısı kapalı (1492 a); bağlantı açılmadan önce `smartes` iş emri seçimi `aktifBekletmeler` (disari.ts üzerinden) okumalı. Plan ve kapasite işareti ikinci dilimde (3042'den sonra) | Hayır | SmartES açılmadan önce; plan dilimi 3042 üstüne |
| UE-B16 | Adım Durumu fotoğraf kanıtı (3249-2 a, Risk K4): konum dahil EXIF yalnız istemcide tuvale yeniden çizilerek silinir (`foto-hazirla.ts`); sunucu bağlarken türü ve boyutu içerikten denetler ama EXIF'i doğrulamaz. Terminalden gelen fotoğraf bu yoldan geçmez | Hayır | Sunucuda EXIF temizliği ortak dosya katmanına (çekirdek isteği) |
| UE-B17 | Ek madde (Üretim Hazırlık) Adım Durumu'ndan işaretlenince `arkon_hazirlik_maddesi_olayi` yalnız kişiyi ve zamanı tutar, kaynağı (Adım Durumu / Üretim Hazırlık) tutmaz; Adım Durumu satırı "Üretim Hazırlık'tan" ayrımı yapamaz | Hayır | Arkon tablosuna kaynak sütunu (ayrı kart, Arkon sahibi) |
| UE-B18 | Liste maddesinin kontrol ayarı (`emir_adimi.kontrol`) sözleşmeden geçmezse madde onay sayılır ve kanıt istenmez (3249-2 Risk N2). CHECK yalnız `tur`'a bakar; bugün yazım yalnız şemadan geçer, elle ya da göçle bozuk ayar girerse ölçüm maddesi kanıtsız işaretlenir | Hayır | Bozuk ayarda günlük uyarısı ya da kanıtı reddetme (ayrı kart) |

## Ekranı olmayan uçlar (kullanıcı kararı 139 a, 23.10.2026) - bağlamada kapanacak
- KAPANDI (881 a, 27.10.2026; ölçüm `origin/main` db65d16, istemci ve Arkon aramasında şablon dizgileri dahil): bu uçlar kalır, işlerini başka yol yapar.
  `POST /uretim-emirleri/:id/{katil, duraklat, katilim/duraklat, katilim/ayril}` ve `GET /uretim-emirleri/:id/katilimlar`: Arkon aynı komutları
  `disari.ts` ile verir (`arkon/servis.ts` katılım yolu). `POST /adimli-emirler/:id/{ek-adim, ek-adim-kaldir}`: ek adım Reçete ve Rota'da bölmeyle girer
  (`emir-bol` `ekAdimlar`). `GET .../is-emirleri/:isEmriId/sure-ozeti`: rota sunucusu `isEmriSureOzeti` ile okur. `POST .../fason-tamamla` aslında
  çağrılıyor (Satın Alma dış operasyonlar, `DisOperasyonlar.tsx`).
- KAPANDI (2060 a, 03.11.2026; 882 c'nin yerine geçer): `GET /adimli-emirler/:id/hazirlik` ve `POST /adimli-emirler/:id/hazirlik-muafiyeti` emir
  ayrıntısındaki hazırlık matrisine bağlandı (`istemci/.../uretim-emirleri/HazirlikListesi.tsx`); muafiyet yalnız `uretim-emirleri.hazirlik-muaf` olana
  görünür. Üretim Terminali'ndeki gösterim ayrı adımdır (2060 terminal kısmı).

## Bilgi (borç değil)

Kurgu, karar ve sınır kayıtları; kapanacak iş değildir (borç denetimi, kart 2049).

### Ekranı olmayan uçlar (kullanıcı kararı 139 a, 23.10.2026) - bağlamada kapanacak

- Kaldırıldı (238 H3, 266 a): `POST /uretim-emirleri`, `/:id/{iptal, baslat, bitir, sayim, devam, durdur, sayim-ayarla}`. Terminal bu komutları Arkon üzerinden `disari.ts` ile yapar. `POST /uretim-emirleri/:id/{ayar, makine-devral}` de istemcide ve Arkon web'de çağrılmıyor (DOĞRULANDI, `istemci/src` ve `arkon/web/src` araması, 23.10.2026); kaldırma kararı sorulmadı.

### 3272 (sipariş onayında proje ve emir) - bağlamada kapanacak

- Kokpit Gelenler satırı (siparişten gelen emir, "Rota bekliyor" ve bekleme yaşı) 3282 ile gelir; bu teslimde yok.
- Reçete ve Rota emir listesinde "Rota bekliyor" rozeti ve rota sayfasında "bekleyen emir" şeridi 3273-2'den sonra.
- Satın alma talebi bağlı dokunulmamış emirde iptal ve kalemden çözme uyarısı (3272-3 a "talep varsa uyarı") yok; talep kilitlemez.

### 3437-3b-3b (bileşen ikamesi) - bağlamada kapanacak

- Satın alma emir bileşenini ikame eder (alternatifli sipariş): Aşama 2 yetki matrisinde bu bağ yazılmalı (komutun yetkisi satın almanın kaydetme işlemidir, üretim emri işlemi istenmez).
- Emir malzeme listesinde ve sipariş takibinde ikame notu ("Alternatif: <kod> (istenen <kod>)") arayüz bakışına bırakıldı; bu teslimde ekran yok.
- Elle stok çıkışı emri kilitlemez: ikameyle aynı anda istenen karttan elle sarf olursa ikisi de yazılır (bileşen dışı kartla sarf bugün de serbest).

