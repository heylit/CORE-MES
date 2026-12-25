# Güvenlik denetimi: smartes (kart #778)

Uçlar: `GET /smartes/menu-sayaclari` (oturum; sayfayı göremeyene boş), `GET /smartes/durum`, `/eslemeler`, `/is-emri-durumlari`, `/duruslar`,
`/alarmlar`, `/giden` (`sayfa.smartes`), `POST /smartes/eslemeler/ata` ve `/kaldir` (`smartes.esleme-yaz`, yalnız yönetici). İşler kişisiz
(ADR 0010 karar 7); başka modüle yazmaz.

| Yüzey | Kural | Test |
|---|---|---|
| Ortam değişkeni | yalnız `TMIV2_SMARTES_*`; kurum içi adres; kimlik ve sorgu taşımaz | `SME-1`, `SME-2` |
| SOAP isteği | yönlendirme izlenmez; süre 30 sn (liste 60 sn); metot ve parametre adı denetlenir, değer kaçırılır | `SME-3`, `SME-8` |
| XML cevabı | DTD ve tanımsız varlık reddedilir (XXE yok); gövde en çok 32 MiB | `SME-5`, `SME-6` |
| Hata metni | adres taşımaz; SmartES iletisi kırpılır; ekranda React kaçırarak basar | `SME-10`, `SME-11 (ret)` |
| Kapalı bağlantı | anahtar kapalı ya da adres yok: istek ve yazma yok | `SME-16` |
| MES verisi | tek silme `WorkOrdersDelete`, yalnız kapatma turunda, kişi isteği ve üretim denetimiyle (5099, ADR 0013 ek); öteki akışlarda silme yok; iş emri açma/güncelleme, pasif/bitti (işaret yok, 346 a) | `SME-15` |
| Eşleme uçları | yazma yalnız `smartes.esleme-yaz`; kod 1-50, türde tekil; sürüm | `SME-17` |
| Okuma uçları | `sayfa.smartes` | `SME-18` |
| Devreye alma önizlemesi (`GET /smartes/devreye-alma`, `.../:uretimEmriId`) | `ayarlar.yaz` ve yönetici rolü; salt okunur işlemde, SmartES'e istek yok; fark seçimi sunucuda sınırlanır | `devreye-alma.test.ts` yetki ve fark testleri |
| Devreye almayı yazma ve sayımı yeniden deneme (`POST .../yaz`, `.../sayimlari-dene`), izi (`GET .../kayitlar`) | yazma ve deneme `ayarlar.yaz` ve yönetici rolü; emir kilitlenir, liste kilit altında yeniden hesaplanıp özetle karşılaştırılır; kayıt değiştirilemez ve silinemez; izi üretim emrini okuyan görür | `devreye-alma.test.ts` "kabul 7", "kabul 10", göç testi |
| Devreye almayı geri alma (`GET .../:uretimEmriId/geri-alma`, `POST .../geri-al`) | `ayarlar.yaz` ve yönetici rolü; emir kilitlenir, yalnız adı verilen son kayıt geri alınır, denetim kaydına gerekçeyle düşer; tekrar isteği ikinci kez yazmaz | `devreye-alma.test.ts` T31, T48 |
| İkinci kişi onayı (`POST .../onaya-gonder`, `.../istekler/:istekId/onayla`, `/reddet`, `/geri-cek`) | `ayarlar.yaz` ve yönetici rolü; hazırlayan kendi isteğini onaylayamaz ve reddedemez, yalnız hazırlayan geri çeker (ayar sonradan kapansa da; kısıt veritabanında da var); onayda emir kilitlenir, satırlar yeniden hesaplanıp istektekiyle ve onaylayanın gördüğüyle karşılaştırılır | `devreye-alma.test.ts` T38, T39, T46, T52, T53 |
| Hazırlık ve canlı deneme (`GET /smartes/hazirlik`, `.../kontrol`) | `saglik.ayrinti-oku` (yalnız yönetici); yazma metodu çağrılmaz, MES verisi değişmez; ileti adres taşımaz | `SME-H2`, uç testleri |

## Sonradan eklenen akışlar (kalite/ambar okuması, tanım gönderimi)

Yeni uç, yetki işlemi, rol ya da sayfa yok; iki iş (`smartes-okuma-red|ambar|kalite`, `smartes-tanim-gonderimi`) kişisiz koşar.

| Yüzey | Kural | Test |
|---|---|---|
| Çift anahtar | her akış kendi anahtarı (`smartes.kalite-ambar-okumasi`, `smartes.tanim-gonderimi`, varsayılan kapalı) VE `smartes.baglanti` VE `TMIV2_SMARTES_ADRESI` olmadan istek ve yazma yok | `SME-20`, `SME-21` |
| MES verisi | `RejectStatusSetIsErp`, `WarehouseStatusSetIsErp`, `QualityControlStatusSetIsErp`, `SetErpOkRed` ve silme metotları hiçbir akışta çağrılmaz (346 a: işaretleme işi kaldırıldı); metot adı istek öncesi `yasakMetotMu` ile denetlenir, bozulursa tur istek atmadan düşer | `SME-20 yasak metot kuralı`, `SME-20 ... çağrılmaz` |
| Tanım gönderimi | yalnız SmartES'te kodu olmayan kayda `CreateUpdate` gider (önce liste okunur); var olan kodun adı ezilmez; liste okunamazsa gönderim yok | `SME-21` |
| Çift gönderim | niyet ayrı turda kalıcı yazılır; yazan süreçte taze, başka süreçte belirsiz; sonucu bilinmeyen istek yinelenmez (`yinele: false`) | `SME-21 ... yinelenmez` |
| Okunan veri | yalnız `smartes_*` tablolarında, SmartES kimliğiyle tekil, ham satır `jsonb`; stok ve kalite modülüne yazılmaz | `SME-20` |
| Hata metni | adres taşımaz; SmartES iletisi kırpılır | `SME-20 ağ hatasında ...` |

## Yazılamayan sayımın üretim emrinde görünmesi ve bildirimi (4761)

Yeni uç, yetki işlemi, rol ya da sayfa yok; bir iş (`smartes-yazilamayan-bildirimi`) kişisiz koşar, SmartES'e istek atmaz.

| Yüzey | Kural | Test |
|---|---|---|
| Neden metni | `GET /smartes/emir-durumlari` yazılamama nedeninin tam metnini emri okuyan herkese verir; önceden yalnız `sayfa.smartes` görürdü. `hata` sütununa yalnız uygulama iletisi ya da `kisitIhlali`'nin sabit metni yazılır, tablo ve kısıt adı taşımaz | `kabul 1, 2` |
| Kişi | eşlenmemiş kullanıcının yalnız SmartES kodu gider, adı gitmez | `kabul 1, 2` |
| Emir süzgeci | `/smartes/adet-onaylari?emir=` listenin kendi yetkisiyle (`sayfa.smartes`) okunur | `emir süzgeci` |
| Bildirim | alıcı `smartes.adet-onayla` taşıyanlar; metin emir no, adet, OP ve kısa neden taşır | `kabul 4` |
