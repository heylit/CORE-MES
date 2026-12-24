# HTTPS (kart #1278)

Telefonun bağlandığı kapı (4101, sunucunun arayüz kapısı; `TMIV2_ARAYUZ_PORT` ile değişir) HTTPS ile sunulunca Android Chrome TMI'yi uygulama olarak kurar ve service worker çalışır (kart #1269).
Şirket dışından iç uygulamaya erişim VPN ile olur (2026-10-14 kullanıcı kararı): telefon VPN'e bağlanınca iç ağdaki gibi aynı adres ve aynı
sertifikayla girer. İç uygulama internete açılmaz. Portal ve Mesaj'ın dış kullanımı ayrı dış sunucudan olur (ADR 0021).
VPN'in kurulumu bilgi işlemindir. Canlıda bu yol varsayılandır (2275-1 a); canlıya özgü kural ve ayarlar `kurulum/canli.md`'de.

## Nasıl çalışır

- İki ortam değişkeni birlikte verilir; ikisi de yoksa uygulama bugünkü gibi düz HTTP sunar:
  - `TMIV2_HTTPS_SERTIFIKA`: sunucu sertifikası, PEM biçiminde (`.crt` / `.pem`), mutlak yol. Ara sertifika varsa aynı dosyada, sunucu sertifikasının altında durur.
  - `TMIV2_HTTPS_ANAHTAR`: sertifikanın gizli anahtarı, PEM biçiminde, parolasız, mutlak yol. Yalnız servis hesabı okuyabilsin.
- `npm run baslat` açılışta ikisini denetler. Yalnız biri verilmişse, dosya yoksa, okunamıyorsa ya da sertifika ile anahtar birbirine
  ait değilse sunucu Türkçe iletiyle açılmaz. Kod: `istemci/src/ortak/pwa/https.ts`.
  `npm run gelistir:istemci` `.env` okumaz; orada değişkenler süreç ortamından verilirse aynı denetim çalışır.
- HTTPS açıkken 4101 yalnız HTTPS konuşur; `http://` adresi çalışmaz, telefonlar `https://<sunucu-adı-ya-da-ip>:4101` ile girer.
  4100 (sunucu) HTTP kalır; telefonlar ona bağlanmaz, `/api` istekleri 4101 üzerinden gider.

## Telefonların 4101'e ulaşması (kart #1280)

- `npm run baslat` 4101'i varsayılan olarak yalnız bu makinede açar (`localhost`); telefon ulaşamaz.
- Telefonların yerel ağdan bağlanması için `.env`'e `TMIV2_ONIZLEME_ADRESI` yazılır: `0.0.0.0` bütün ağ arayüzleri, belirli bir IP
  (ör. `10.0.9.88`) yalnız o arayüz. IP olmayan değerde sunucu Türkçe iletiyle açılmaz. Kod: `istemci/src/ortak/pwa/dinleme.ts`.
  Değişkenin adı eskiden 4101'i ayrı süreç (`vite preview`) açtığı içindir; artık arayüz kapısını etkiler, API kapısı (4100) bu makinede kalır.
  `npm run gelistir:istemci` bu makinede kalır.
- HTTPS değişkenleriyle birlikte telefonlar `https://<sunucu-adı-ya-da-ip>:4101` ile girer.
- Sunucu bilgisayarında Windows güvenlik duvarı 4101'e gelen TCP bağlantısına izin vermelidir. Kuralı yönetici yetkisiyle bilgi işlem ekler;
  yalnız 4101 açılır, 4100 açılmaz. Ağ "Ortak (Public)" sayılan yerde (ör. evde) kural yoksa telefon bağlanamaz.
- İç uygulama internete açılmaz: erişimi kurum güvenlik duvarı ve VPN belirler. Dış sunucu için ADR 0021.
- `.env` varsa değişkenler oraya yazılır (`.env.ornek`); yoksa süreç ortamından okunur.
- Arkon (`/arkon-mes/`) aynı kapıdan aynı içerik ilkesiyle (CSP) sunulmaya devam eder.

## Genel sertifikayla (asıl yol; kullanıcı kararı 23.12.2026)

Sertifika, şirketin kendi internet alan adındaki bir ad için herkesçe güvenilen bir sertifika otoritesinden alınır. Telefon, tablet ve bilgisayar
ona zaten güvenir: hiçbir cihaza kök sertifika yüklenmez, Android'de "Yükle" bu yüzden kapalı kalmaz. Kurum CA'sı yolunun (2280-1) yerine geçer.
Aşağıda `mes.sirket.example` yer tutucudur; gerçek ad depoya yazılmaz. Ad herkese açık sertifika kayıtlarında görünür: müşteri, ürün ya da
sunucu bilgisi taşımaz.

1. **İç DNS:** kurumun DNS sunucusunda yalnız `mes.sirket.example` için ayrı bir bölge açılır; adı boş A kaydı CORE sunucusunun iç IP'sini gösterir.
   Bütün `sirket.example` içeride açılmaz (web sitesi ve e-posta içeriden çözülmez olur). İnternet DNS'ine A kaydı girilmez, güvenlik duvarında
   yönlendirme açılmaz.
2. **Sertifika:** ücretli bir otoriteden, tek ad için (`mes.sirket.example`) alınır. İstek ve gizli anahtar CORE sunucusunda OpenSSL ile üretilir;
   anahtar sunucudan çıkmaz, otoriteye yalnız istek dosyası (`.csr`) gider:
   ```powershell
   $openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
   New-Item -ItemType Directory -Force D:\TMIV2-SERTIFIKA\yeni | Out-Null; Set-Location D:\TMIV2-SERTIFIKA\yeni
   & $openssl req -newkey rsa:2048 -nodes -keyout mes-key.pem -out mes.csr -subj "/CN=mes.sirket.example" -addext "subjectAltName=DNS:mes.sirket.example"
   ```
   Otorite alan adının şirkete ait olduğunu DNS kaydıyla (TXT ya da CNAME) doğrular; kaydı alan adını yöneten kişi ekler. Bu yöntemde sunucunun
   internetten görünmesi gerekmez.
3. **Dosyalar:** sertifika ile ara sertifikanın birlikte durduğu dosya (zincir) ve parolasız gizli anahtar, PEM olarak sunucuda yeni bir klasöre
   konur; klasörü yalnız servis hesabı ve yöneticiler okur. Ara sertifikası olmayan dosya kullanılmaz: bazı telefonlar uyarı verir.
   ```
   TMIV2_HTTPS_SERTIFIKA=D:\TMIV2-SERTIFIKA\genel\mes-chain.pem
   TMIV2_HTTPS_ANAHTAR=D:\TMIV2-SERTIFIKA\genel\mes-key.pem
   ```
   Sertifika yalnız açılışta okunur: uygulama yeniden başlatılır.
4. **Yenileme elledir** (kullanıcı kararı 24.12.2026). 15 Mart 2027'den sonra verilen sertifika en çok 100 gün geçerlidir: yılda en az dört kez
   yenilenir. Yıllık satın almak bunu değiştirmez, ödenen süre içinde sertifika yeniden verilir. Bitişten 30 gün önce Güvenlik Merkezi > Durum >
   Sunucu durumu kartı uyarır; yenileyecek kişi ve yedeği belirlenir, tarihler takvime yazılır. Her yenilemede:
   1. 2. adımdaki komutla yeni anahtar ve istek üretilir, otoriteden sertifika yeniden istenir, istenirse DNS doğrulaması yinelenir.
   2. Gelen sertifika ile ara sertifika tek dosyada (`mes-chain.pem`, sunucu sertifikası üstte) birleştirilir.
   3. Kullanılan klasörün kopyası alınır, iki dosya mesai dışında aynı yollara konur, uygulama yeniden başlatılır.
   4. Başka bir bilgisayardan ve bir telefondan adres açılır; kartta yeni bitiş tarihi görülür. Açılmazsa kopya geri konur.

   Süre geçerse herkes tarayıcı uyarısı görür, telefondaki uygulama açılmayabilir. Yük büyürse DNS doğrulamasıyla kendiliğinden yenileyen ayrı bir
   bilgisayara geçilir; CORE sunucusu bunun için de internete çıkmaz.

### Eski adresten geçiş

- Sunucu aynı anda tek sertifika sunar: geçişten sonra eski ad uyarı verir ve yenisine yönlenmez. Yeni adres önceden duyurulur.
- Tarayıcı yeni adı ayrı site sayar: herkes bir kez yeniden giriş yapar; telefon ve tabletlerde eski kısayol silinip uygulama yeni adresten eklenir;
  ortak cihaz kaydı ve cihaz bildirimi izni yeniden verilir; eski adreste kalan kaydedilmemiş taslaklar taşınmaz.
- Sistem Ayarları'ndaki "Uygulama adresi" yeni ada çevrilir. Kart okuyucu gibi CORE'a kendisi gönderen cihazın adresi değiştirilir.
- `TMIV2_DIS_BEKCI_VEKIL` yalnız özel IP ya da tek parçalı ad kabul eder; yeni ad yazılırsa dış bekçi hata verip durur. Satır boş bırakılır
  (sunucu yine yoklanır, HTTPS kapısı yoklanmaz).
- Geri dönüş: `.env`'deki iki satır eski dosyalara çevrilir, uygulama yeniden başlatılır. Eski sertifika dosyaları ve DNS kaydı, yeni sertifika
  bir kez yenilenene kadar saklanır.

## Telefona kök sertifika yükleme (yalnız deneme sertifikası)

Canlıda gerekmez. Yalnız aşağıdaki deneme sertifikasıyla ya da genel sertifikaya geçmemiş kurulumda, sertifikayı imzalayan KÖK sertifika
(`.crt`/`.cer`; sunucu sertifikası ya da anahtar değil) her telefona bir kez yüklenir. Menü adları üreticiye ve sürüme göre değişir (doğrulanmadı).

- Android: dosyayı telefona alın (e-posta, USB). Ayarlar > Güvenlik ve gizlilik > Diğer güvenlik ayarları > Şifreleme ve kimlik bilgileri >
  Sertifika yükle > CA sertifikası. Uyarıyı onaylayıp dosyayı seçin. Chrome kullanıcının yüklediği CA'ya güvenir.
- iPhone: dosyayı Safari ya da e-postayla açın; "Profil indirildi" çıkar. Ayarlar > Genel > VPN ve Cihaz Yönetimi > profili seçip Yükle.
  Sonra Ayarlar > Genel > Hakkında > Sertifika Güven Ayarları > kökü bulup "tam güven"i açın. Bu ikinci adım atlanırsa Safari uyarı verir.

Sonra telefonda `https://<sunucu>:4101` açılır; adres çubuğunda uyarı olmamalı. Uygulama olarak eklemek: Android Chrome menüsü > Ana ekrana ekle
(ya da Uygulamayı yükle); iPhone Safari > Paylaş > Ana Ekrana Ekle.

## Kendi bilgisayarında deneme (geçici sertifika)

Yeni paket gerekmez; Windows'ta Git ile gelen OpenSSL kullanılır (`C:\Program Files\Git\usr\bin\openssl.exe`). Bu sertifikalar yalnız
denemedir; canlıda genel sertifika kullanılır. Dosyaları depo DIŞINDA bir klasörde üretin; anahtar depoya girmez.

PowerShell'de, `192.168.1.10` yerine bilgisayarın yerel IP'sini yazın (`ipconfig`):

```powershell
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
New-Item -ItemType Directory -Force D:\TMIV2-SERTIFIKA | Out-Null; Set-Location D:\TMIV2-SERTIFIKA
# 1. Deneme kök sertifikası (telefona bu yüklenir)
& $openssl req -x509 -newkey rsa:2048 -nodes -keyout deneme-ca.key -out deneme-ca.crt -days 365 -subj "/CN=TMI Deneme CA"
# 2. Sunucu anahtarı ve isteği
& $openssl req -newkey rsa:2048 -nodes -keyout tmi.key -out tmi.csr -subj "/CN=TMI CORE"
# 3. Kökle imzala; telefonun yazacağı IP ve ad burada
Set-Content ek.txt "subjectAltName=IP:192.168.1.10,IP:127.0.0.1,DNS:localhost`nextendedKeyUsage=serverAuth`nbasicConstraints=CA:FALSE"
& $openssl x509 -req -in tmi.csr -CA deneme-ca.crt -CAkey deneme-ca.key -CAcreateserial -out tmi.crt -days 365 -extfile ek.txt
```

Sonra `.env`'e `TMIV2_HTTPS_SERTIFIKA=D:\TMIV2-SERTIFIKA\tmi.crt` ve `TMIV2_HTTPS_ANAHTAR=D:\TMIV2-SERTIFIKA\tmi.key` yazıp
`npm.cmd run baslat`. Telefona `deneme-ca.crt` yüklenir (yukarıdaki adımlar). Windows güvenlik duvarı 4101'e gelen bağlantıya izin vermeli
(yönetici yetkisi gerekir).
Denemeden sonra iki satırı `.env`'den silin, telefondan deneme kökünü kaldırın ve `deneme-ca.key`'i silin: bu anahtarla herhangi bir
siteye sahte sertifika imzalanabilir.
