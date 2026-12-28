# ADR 0013 — Sunucudan kurum içi SmartES (MES) servisine SOAP isteği

Durum: kabul (1492 a, 01.11.2026; önce öneri: kart #778, kullanıcı kararları 1a, 2a, 3b, 12.10.2026). Kod `smartes` modülündedir, bağlantı varsayılan kapalıdır; bağlantıyı açmak kullanıcı isteyince yapılır.

## Bağlam

Kırmızı çizgi "telemetri ve dış servis çağrısı yok" diyor; tek istisna Logo iç köprüsüdür (ADR 0011). Atölyedeki makine gerçekleşenleri
(sağlam, red, duruş, alarm) SmartFactory MES'tedir ve yalnız kurum içindeki ASMX/SOAP servisiyle alınır. Kullanıcı kararları:
1a TMI sunucusu SmartES'e doğrudan bağlanır (ara köprü yok); 2a SmartES kod eşlemesi smartes modülünün kendi tablosunda; 3b okuma ve
yazma (iş emri gönderimi, IsErp işareti) tek anahtarla birlikte açılır.

## Karar

1. **Kurum içi SmartES ayrı tutulur.** Sunucunun kurum içindeki SmartES servisine SOAP isteği "dış servis çağrısı" sayılmaz. İnternete
   çıkan her çağrı, telemetri ve CDN yasağı aynen sürer.
2. **Kurum içi adres açılışta denetlenir.** ADR 0011 karar 2'deki kural aynen: özel ya da yerel IP, ya da noktasız tek parçalı sunucu adı.
   Adreste kullanıcı, parola, sorgu ve `#` olmaz; yönlendirme izlenmez (`sunucu/cekirdek/kurum-ici.ts` `kurumIciMi`; `smartes/ayar.ts`, `istemci.ts`).
3. **SmartES ile tek modül konuşur.** `sunucu/moduller/smartes/istemci.ts` dışında hiçbir dosya SmartES'e istek atmaz. Başka modüllerin verisi
   yalnız `disari.ts` ile okunur (uretim-emirleri, istasyonlar, malzemeler, durus-nedenleri); smartes başka modüle yazmaz.
4. **Adres yalnız ortam değişkenindedir** (`TMIV2_SMARTES_ADRESI`, isteğe bağlı `TMIV2_SMARTES_AD_ALANI`). Depoya, karta, teste, günlüğe ve hata
   metnine girmez; istasyon ve makine kodları yalnız eşleme tablosundadır (canlı veri). Hata metinleri sabittir, adres taşımaz.
5. **Bağlantı varsayılan kapalıdır.** İstek ancak Sistem Ayarları'ndaki "SmartES bağlantısı" anahtarı (`smartes.baglanti`, varsayılan kapalı)
   açık VE adres tanımlıyken çıkar. Tek anahtar okuma, işaretleme ve gönderimi birlikte açar (karar 3b). Kapalıyken işler koşar, istek atmaz,
   yazmaz; neden sağlık ayrıntısında görünür.
6. **MES'teki üretim verisi silinmez, değiştirilmez.** Yazılan yalnız: TMI'ye okunmuş ve bitmiş kaydın "ERP'ye aktarıldı" işareti (IsErpOK,
   IsErpRED), TMI iş emrinin SmartES'te açılması ve güncellenmesi, plandan düşen emrin pasif ya da bitti yapılması. Silme metodu çağrılmaz
   (tek istisna: "Ek: kişinin isteğiyle pasife alma ve silme").
7. **İş zamanlanmış iş kalıbıyla koşar** (ADR 0010). Yeni paket yok: Node'un `fetch`'i ve el yazımı, DTD ve tanımsız varlık reddeden XML okuyucu.
   İşler transaction dışı koşar (ADR 0010, "Ek: transaction dışı iş"); istek beklenirken transaction tutulmaz.
8. **Okuma tekrarı zararsızdır.** Her kayıt SmartES kimliğiyle bir kez yazılır (UPSERT); okuma penceresi 15 dakika geriden başlar; hata
   pencereyi ilerletmez. İşaret, TMI yazması bittikten sonraki turda gider; düşerse kayıt yine okunur ve tekillikle atlanır.

## Sonuçlar

- Gerçek SmartES'e geçiş: ortam değişkenini vermek, eşlemeleri girmek, anahtarı açmak. Önce yapılacaklar `kurulum/smartes.md`'dedir.
- Alan adları ve bazı metot parametreleri canlı WSDL'den doğrulanmadı; tek yerde (`kurallar.ts` `ALANLAR`, `*Parametreleri`) toplandı, ham satır saklanır.

## Vazgeçilenler

- **Ayrı .NET servisi (brief'teki yol):** ikinci çalışma zamanı ve kurulum; kullanıcı kararı 1a doğrudan bağlantı.
- **SOAP/XML paketi:** yeni bağımlılık onay ister; gereken alt küme (zarf, skaler sonuç, diffgram tablosu, Fault) küçük.
- **Okuma ve yazmaya ayrı anahtar:** kullanıcı kararı 3b tek anahtar.

## Doğrulanmadı

- Liste metotlarının satır alan adları (VARSAYIM: UPPER_SNAKE; aday adlar `ALANLAR`'da).
- `SetErpOkRed` metodu ve parametre adları; `WorkOrdersStatusList` süzgeç parametreleri (VARSAYIM, brief'ten).
- Logo ile SmartES arasındaki eski doğrudan bağlantının IsErp işaretini kullanıp kullanmadığı (BİLMİYORUM; kullanıyorsa iki taraf aynı kaydı
  "aktarıldı" sayar, biri kaçırır). Bu yüzden anahtar geçiş gününe kadar kapalı kalır.

## Ek: SmartES kaydının üretim emrine ve stoğa işlenmesi (13.11.2026, kart 3173 b, 3193 a; 08.12.2026, kart 4277)

Kullanıcının yazılı onayıyla (13.11.2026) karar 3'teki "smartes başka modüle yazmaz" cümlesine tek istisna eklenir: SmartES'ten okunan
adet, fire ve duruş üretim emrine ve stoğa işlenebilir; adet ve fire için onay ayarla seçilir (kart 4277).

- **Sayım yazımı ayara bağlıdır (08.12.2026, kart 4277; 3173 b ve 3193 a'nın yerini alır).** "SmartES: sayım yazımı" Doğrudan iken
  (varsayılan) okunan sağlam adet ve eşlenmiş fire onay beklemeden, okuma turunda sahibi modülün komutuyla üretim emrine ve stoğa
  yazılır; kişi SmartES kullanıcı eşlemesinden gelir, eşlenmemişse yazılmaz, bekler. Yazılamayan adet kaybolmaz, her turda yeniden
  denenir; aynı satırın "bitir" hareketi sayım yazılana kadar bekler. Adet azalınca fark düzeltme olarak yazılır; değer sıfıra iner ya
  da düşüş önceki toplamın yarısını aşarsa (sayaç sıfırlanması) yazılmaz, "Onay bekliyor"a düşer. Onayla iken bugünkü onay yolu
  geçerlidir: satır smartes modülünün kendi tablosunda "onay bekliyor" olur, `smartes.adet-onayla` işlemiyle onaylanır (3193 a: müdür
  ve planlama rolleri; yönetici her zaman). Reddedilen satır CORE'a yazılmaz. Kip değişince eski kuyruk kendiliğinden yazılmaz.
- **Yazan sahibi modüldür.** smartes başka modülün tablosuna SQL yazmaz; yazılan (onaylanan ya da doğrudan) satır sahibi modülün `disari.ts` komutuyla (üretim
  emri sayımı, fire, duruş) aynı transaction'da işlenir. Stok etkisi terminal sayımıyla aynı yoldan doğar; ikinci stok yolu yoktur.
- **Bir kez ve izli.** Her işlenen kayıt SmartES satır kimliğini ve kaynağını ("SmartES") taşır; aynı satır ikinci kez işlenmez. SmartES'te
  sonradan değişen adet yeni bir onay satırı olarak gelir.
- **MES'e dokunulmaz.** Karar 6 aynen sürer: onay ve red SmartES'te hiçbir şeyi değiştirmez.

## Ek: proje kodu ve proje açma (17.12.2026, kart 4584 a)

Kullanıcının yazılı onayıyla karar 6'daki yazılanlar listesine proje eklenir. "SmartES: proje gönderimi" anahtarı (`smartes.proje-gonderimi`,
varsayılan kapalı) açıkken projesi olan üretim emrinin iş emri CORE proje koduyla gider (`WorkOrdersCreateUpdate1`, `ProjectCode`; belge md. 39
not 2); projesiz emir eski metotla, eski alanlarla gider. Kod SmartES'te yoksa (`ProjectList`, büyük/küçük harf duyarsız) proje önce
`ProjectCreateUpdate` ile açılır (kod, adın ilk 50 karakteri, aktif); proje açılana kadar o emrin iş emri bekler. Açma tanım gönderiminin
niyet kalkanıyla gider: sonucu bilinmeyen açma yinelenmez. Var olan SmartES projesi güncellenmez, pasife alınmaz, silinmez. Geri alma:
anahtar kapatılır, açılmış proje SmartES'te elle pasife alınır.

## Ek: kişinin isteğiyle pasife alma ve silme (25.12.2026, kart 5099 a)

Kullanıcının yazılı onayıyla karar 6'daki "Silme metodu çağrılmaz" cümlesine tek istisna eklenir: CORE'un kendisinin SmartES'te açtığı,
üretimi olmayan iş emri kişinin isteğiyle silinebilir (`WorkOrdersDelete`). Üretim verisi yine silinmez, değiştirilmez.

- **Hiçbir iş kendiliğinden silmez.** İstek üretim emrindeki SmartES menüsünden gelir; silme `ayarlar.yaz` ister, gerekçesi zorunludur.
  Pasife alma `uretim-emirleri.emir-ac` ister. İkisi de denetim kaydına yazılır.
- **Silmeden hemen önce SmartES yeniden okunur.** Kayıt tek ve CORE'un açtığı kayıt olmalı; üretilen ve hatalı adet 0 olmalı; çalışma,
  duruş ya da CORE'a okunmuş hareket bulunmamalı. Biri tutmazsa ya da okunamazsa silinmez, nedeni yazılır.
- **Önce pasif, sonra sil.** Kayıt pasife alınır, pasif olduğu okunur, denetim yinelenir, sonra silinir. Aradaki sürede tezgahta iş başlamasın diye.
- **Silme yinelenmez.** Sonucu bilinmeyen silme yeniden gönderilmez; SmartES listesi okunarak sonuç öğrenilir.
- **Silinmeyenler:** elle eşlenen (geçmişte eşlenmiş dahil) kayıt ve 60 günden eski kayıt; bunlar pasife alınabilir.
- **Bağlı kalan kural:** bağlantı anahtarı kapalıyken istek çıkmaz (karar 5); okuma ve tanım işlerinde silme metodu yasağı sürer.

Geri alma: pasife alınan ya da silinen iş üretim emrinden yeniden Gönder ile açılır. Silinen kaydın SmartES kimliği geri gelmez.
Doğrulanmadı: `WorkOrdersDelete` yalnız taklit sunucuda denendi; ilk gerçek deneme `kurulum/smartes.md`'deki deneme emriyle yapılır.

## Ek: beklemedeki emrin işi (28.12.2026, kart 5410 a)

Kullanıcının onayıyla karar 6'daki yazılanlar listesine bekletme eklenir: CORE'da beklemede olan üretim emrinin SmartES'e gönderilmiş ama
başlamamış işi orada pasife alınabilir ve bekletme kalkınca yeniden açılır. Beklemedeki emrin başlamamış adımı ayardan bağımsız olarak gönderilmez.

- **Ayrı anahtar, varsayılan kapalı** (`smartes.bekletme-yansitma`). Açıldığı anda beklemede olan bütün emirlere uygulanır. Kapatılınca yeni iş
  pasife alınmaz; CORE'un bekletme için pasife aldığı iş bekletme kalkınca yine açılır.
- **Yalnız pasiflik değişir.** Kayıt SmartES'teki o anki değerleriyle geri yazılır, sonuç yeniden okunarak doğrulanır.
- **Yalnız CORE'un kapattığı açılır.** Bekletme için kapatılan iş `smartes_bekletme` tablosunda izlenir. Önceden pasif olan, kişinin pasife
  aldığı, elle eşlenen ve SmartES'ten alınan iş değişmez.
- **Süren çalışma durdurulmaz.** Çağrıdan hemen önce SmartES'ten okunur; çalışma sürüyorsa ya da okunamazsa iş pasife alınmaz.
- **Eski değerle açılmaz.** Beklerken adedi, stoğu, operasyonu ya da istasyonu değişen iş elle kipte gönderilince, otomatik kipte kendiliğinden
  yeni değeriyle açılır.

Geri alma: anahtar kapatılır, bekleyen emirler devam ettirilir. Doğrulanmadı: SmartES'in pasif işi yeniden açtığı yalnız taklit sunucuda denendi;
anahtar açılmadan önce `kurulum/smartes.md`'deki deneme yapılır.
