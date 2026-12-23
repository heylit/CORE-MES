# Deneme kopyası (telefon ve tablet denemesi)

Ayrı bir bilgisayarda, örnek veriyle duran ikinci CORE. Yeni ekranlar canlıya geçmeden gerçek telefon ve tablette burada denenir. Canlı
sunucuya, canlı veritabanına ve dış bağlantılara (Logo, SmartES, e-posta, etiket yazıcısı, tezgâh) bağlanmaz.

## Gereken donanım

- Windows 10 ya da 11 yüklü bir bilgisayar: en az 4 çekirdek, 8 GB bellek (16 GB rahat), SSD'de 30 GB boş yer. Sürekli açık kalması gerekmez.
- Atölye ağına kabloyla ya da Wi-Fi ile bağlı ve IP'si sabit (bilgi işlem ayırır). Telefonlar aynı ağda olmalı.
- Canlı sunucu bu iş için kullanılmaz: iki kurulum aynı kapıları ister ve deneme canlıyı yavaşlatır.

## Tek seferlik kurulum

Aşağıda `C:\CORE-DENEME` kod klasörü, `192.168.1.50` bu bilgisayarın IP'sidir; ikisini kendinize göre yazın. Komutlar PowerShell'dedir.

1. Kurun: Git, Node.js 24, PostgreSQL 18. PostgreSQL kurarken yazdığınız `postgres` parolasını saklayın.
   `C:\Program Files\PostgreSQL\18\data\postgresql.conf` içinde `max_locks_per_transaction = 512` yapıp PostgreSQL servisini yeniden başlatın.
2. Kodu alın:
   ```powershell
   git clone https://github.com/heylit/core-mes.git C:\CORE-DENEME; Set-Location C:\CORE-DENEME; npm.cmd ci
   ```
3. Boş veritabanını kurun; son iki komut iki kullanıcıya birer yeni parola sorar:
   ```powershell
   $psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
   & $psql -U postgres -c "CREATE DATABASE tmiv2_deneme"
   & $psql -1 -U postgres -d tmiv2_deneme -f araclar\vt\kurulum.sql
   & $psql -U postgres -c "\password tmiv2_goc"
   & $psql -U postgres -c "\password tmiv2_uygulama"
   ```
4. Sertifikayı `kurulum/https.md` "Kendi bilgisayarında deneme" bölümündeki komutlarla üretin (oradaki IP yerine bu bilgisayarınkini yazın).
   Kamerayla okutma ve ana ekrana ekleme yalnız HTTPS ile çalışır.
5. `.env.ornek` dosyasını `.env` adıyla kopyalayın. Canlıdaki `.env` KOPYALANMAZ. Şu satırları doldurun, ötekilere dokunmayın
   (`TMIV2_MEDYA_DIZINI`, `TMIV2_YEDEK_DIZINI` ve `TMIV2_GUNCELLEME_DIZINI` canlının klasörünü ya da paylaşımını asla göstermez):
   ```
   TMIV2_ORTAM=test
   TMIV2_DENEME_KOPYASI=1
   TMIV2_PG_HOST=127.0.0.1
   TMIV2_PG_DATABASE=tmiv2_deneme
   TMIV2_PG_PASSWORD=<3. adımda tmiv2_uygulama için yazdığınız>
   TMIV2_PG_GOC_PASSWORD=<3. adımda tmiv2_goc için yazdığınız>
   TMIV2_ONIZLEME_ADRESI=0.0.0.0
   TMIV2_HTTPS_SERTIFIKA=D:\TMIV2-SERTIFIKA\tmi.crt
   TMIV2_HTTPS_ANAHTAR=D:\TMIV2-SERTIFIKA\tmi.key
   ```
6. Tabloları ve örnek veriyi yükleyin, parolayı okuyun, sonra açın:
   ```powershell
   npm.cmd run goc; npm.cmd run ekran:hazirla
   Get-Content $env:TEMP\tmiv2-ekran\hesaplar.json
   npm.cmd run baslat
   ```
   Bütün örnek kişilerin parolası dosyadaki tek paroladır: `ornek.operator1`, `ornek.depo`, `ornek.kalite`, `ornek.mudur`, `ornek.planlama`,
   `ornek.satinalma`, `ornek.satis`, `ornek.muhasebe`, `ornek.yonetici`.
7. Yönetici PowerShell'de telefonlara yalnız 4101 kapısını açın:
   ```powershell
   New-NetFirewallRule -DisplayName "CORE deneme 4101" -Direction Inbound -Protocol TCP -LocalPort 4101 -RemoteAddress LocalSubnet -Action Allow
   ```

## Telefondan açmak

1. Deneme kök sertifikasını (`deneme-ca.crt`) telefona bir kez yükleyin: `kurulum/https.md` "Telefona kök sertifika yükleme".
2. Telefon atölye ağındayken `https://192.168.1.50:4101` adresini açın, örnek kişilerden biriyle girin.
3. Giriş yaptıktan sonra ekranın üstünde "DENEME" şeridi durmalı (giriş ekranında yoktur). Şerit yoksa deneme yapmayın: ya yanlış adrestesiniz ya da `.env`'de `TMIV2_DENEME_KOPYASI=1` yok.

## Telefon olmadan bakmak

Aynı bilgisayarda, uygulama açıkken ikinci bir PowerShell'de `npm.cmd run cihaz`; tarayıcıda `http://127.0.0.1:4200`. Üç telefon ve
bir tablet yan yana açılır, her birinde başka bir örnek kişi vardır. Klavye, kamera ve iPhone davranışı yalnız gerçek telefonda görülür.

## Örnek veriyi sıfırlamak

Uygulamayı Ctrl+C ile kapatın, sonra:

```powershell
Set-Location C:\CORE-DENEME
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
& $psql -U postgres -c "DROP DATABASE tmiv2_deneme"
& $psql -U postgres -c "CREATE DATABASE tmiv2_deneme"
& $psql -1 -U postgres -d tmiv2_deneme -f araclar\vt\kurulum.sql
npm.cmd run goc; npm.cmd run ekran:hazirla
Get-Content $env:TEMP\tmiv2-ekran\hesaplar.json
npm.cmd run baslat
```

Parola yenilenir. Bu komutlar yalnız deneme bilgisayarında çalıştırılır.

## Yeni sürüme geçirmek

Uygulamayı Ctrl+C ile kapatın, sonra `git pull; npm.cmd ci; npm.cmd run goc; npm.cmd run baslat`. Veri kalır. Göç hata verirse veriyi sıfırlayın.
Henüz birleşmemiş bir işi denemek için `git fetch origin <dal>; git checkout <dal>` ile o dala geçilir; dönüş `git checkout main`.
Dal değiştikten sonra sunucu "Uygulanmış göç dosyası bulunamadı" derse veriyi sıfırlayın.

## Canlıya bağlanmayı ne engeller

`TMIV2_DENEME_KOPYASI=1` varken sunucu, göç ve örnek veri yüklemesi şu durumlarda hiç bağlanmadan durur (`sunucu/cekirdek/deneme-kopyasi.ts`):

- `TMIV2_PG_HOST` bu bilgisayardan başka bir yeri gösteriyorsa,
- `TMIV2_ORTAM=canli` ise,
- Logo, SmartES, tezgâh, etiket yazıcısı, e-posta, Web Push ya da dış köprü değişkeni doluysa.

Canlının veritabanı ayrıca ağdan bağlantı kabul etmez (`kurulum/canli.md` "Canlıya geçmeden"). Denetimin göremediği üç şey insana kalır:

- Canlının yedeği bu bilgisayara yüklenmez; gerçek kişi ve müşteri verisi taşır.
- Canlıya tünel (SSH, port yönlendirme) açılmaz.
- Sistem Ayarları'nda "Heidenhain makineleri" boş bırakılır; adres yazılırsa deneme kopyası gerçek tezgâha bağlanır.
