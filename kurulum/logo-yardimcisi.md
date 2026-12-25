# Logo yardımcısı kurulumu (kartlar #207, #210, #777; ADR 0017)

TMI Logo'ya, Logo istemcisiyle aynı bilgisayarda çalışan Logo yardımcısı üzerinden yazar (`araclar/logo-yardimcisi`). Yardımcı yalnız
`127.0.0.1`'i dinler, Logo'ya Logo Objects (COM) ile yazar, Logo veritabanını SQL ile yalnız okur. İstek ancak iki koşul birlikteyken çıkar:
Sistem Ayarları'nda "Logo bağlantısı" ve işin kendi anahtarı (malzeme kartı için "Logo: malzeme kartı gönderimi") açık (hepsi varsayılan
kapalı) VE aşağıdaki iki ortam değişkeni tanımlı. Biri eksikse
kartlar "bekliyor" olarak birikir, hiçbir istek atılmaz, sunucu açılır. Anahtar açık ama değişken yoksa `/saglik/ayrinti`'de
`logo-malzeme-gonderimi` işi "Bekliyor" ve nedenini gösterir (anahtar kapalıyken de). Anahtarı açıp kapatmak denetim kaydına yazılır.

## TMI ortam değişkenleri

| Değişken | İçerik |
|---|---|
| `TMIV2_LOGO_KOPRU_ADRESI` | Yardımcının adresi, yalnız `http://127.0.0.1:<port>` (ya da `localhost`, `[::1]`). Sondaki `/` atılır. |
| `TMIV2_LOGO_KOPRU_ANAHTARI` | Yardımcının ayar dosyasındaki `anahtar`; her istekte `X-Api-Key` başlığıyla gider. |

İkisi birlikte verilir ya da hiçbiri. Biri eksik, adres bozuk ya da başka bilgisayarı gösteriyorsa sunucu açılmaz ve hangi değişkenin hatalı
olduğunu söyler. Değerler `.env` dosyasına (depoya girmez) ya da sunucu servisinin ortamına yazılır; depoya, karta, belgeye girmez.

## Yardımcıyı derleme

Logo bilgisayarında .NET Framework 4.x olmalı (Logo istemcisi de ister). Paket ve internet gerekmez; yönetici yetkisi gerekmez.

```
araclar\logo-yardimcisi\derle.cmd test
```

Çıktı `araclar\logo-yardimcisi\cikti\logo-yardimcisi.exe` (x86) ve `testler.exe`; `test` verilirse sahte Logo testleri koşar
(son satır `# gecen N, kalan 0`). Logo Objects 32-bit olduğu için yardımcı x86 derlenir; 64-bit çalışırsa açılışta uyarı yazar.

## Yardımcının ayar dosyası

`araclar\logo-yardimcisi\ornek.ayar`'ı depo dışına (ör. kullanıcının belgeler klasörü) kopyalayın, yer tutucuları doldurun. Dosya yalnız
o Windows kullanıcısınca okunabilir olmalı; içinde Logo parolası ve SQL bağlantısı vardır, depoya, karta ve mesaja girmez.

| Anahtar | İçerik |
|---|---|
| `port` | 1024-65535; yalnız 127.0.0.1'de dinlenir. TMI'deki adresin portu. |
| `anahtar` | En az 16 karakter; TMI'deki `TMIV2_LOGO_KOPRU_ANAHTARI` ile aynı. |
| `logo_kullanici`, `logo_parola` | Logo Objects `UserLogin` için. |
| `firma_no`, `donem_no` | `CompanyLogin` ve tablo adları (`LG_<firma>_...`, `LG_<firma>_<dönem>_...`) için. |
| `sql_baglanti` | Logo veritabanına salt okunur bağlantı. Yalnız `db_datareader` yetkili ayrı SQL kullanıcısı önerilir. |
| `ambar_no`, `isyeri_no` | İsteğe bağlı, varsayılan 0. |
| `deneme_satici`, `deneme_alici` | İsteğe bağlı, yalnız `--deneme` için test cari kodları. |
| `deneme_hedef_ambar` | İsteğe bağlı, yalnız `--deneme` için ambar fişinin hedef ambar no'su (kaynak `ambar_no`); yoksa ambar fişi denenmez. |
| `siparis_icerigi` | İsteğe bağlı, `acik` ya da `kapali` (varsayılan `kapali`). Açıkken satın alma siparişi içeriği okunur (`GET /api/PurchaseOrder/{no}/content`, kart 2987); fiyat taşıdığı için ayrıca açılır. Kapalıyken uç 404 döner ve Logo'ya sorulmaz. |
| `sistem_veritabani` | İsteğe bağlı (4540). Logo sistem veritabanının adı (kullanıcı listesi `L_CAPIUSER` oradadır). Yazılırsa Logo'dan gelen talepte "talep eden" fişi açan Logo kullanıcısının adıdır; SQL kullanıcısının o veritabanında da okuma yetkisi olmalı. Yazılmazsa talep eden boş kalır ve başka veritabanına sorgu gitmez. Yalnız harf, rakam ve alt çizgi. |
| `teklif_proje_alani` | İsteğe bağlı (4636). Satış teklifi başlığında proje kodunu taşıyan Logo Objects alanının adı; gerçek Logo'da ölçülür (satış teklifi alanları siparişten farklı adlandırılır). Yazılmazsa teklif `projectCode`'u yok sayar (cevapta yankılanmaz, CORE teklifi projesiz gitti sayar) ve `POST /api/SalesOffer/{ref}/project` 501 döner. Büyük harf, rakam, alt çizgi. |
| `deneme_proje` | İsteğe bağlı, yalnız `--deneme` için Logo'da var olan proje kodu; `teklif_proje_alani` ile birlikte yazılırsa deneme teklifine proje kodu yazılır. |

## Çalıştırma

```
cikti\logo-yardimcisi.exe --ayar <ayar dosyası>
```

Ayar yolu `TMIV2_LOGO_YARDIMCI_AYARI` ortam değişkeniyle de verilebilir. Yardımcı kullanıcı süreci olarak çalışır (yönetici gerekmez);
oturum açılınca kendiliğinden başlaması için kullanıcının Görev Zamanlayıcı'sında "oturum açıldığında" görevi tanımlanabilir. Ctrl+C durdurur.

- Logo oturumu ilk istekte açılır ve açık kalır (tek oturum, tek iş parçacığı; istekler sırayla işlenir).
- Bağlantı kurulamazsa 5 dakika yeniden denenmez (Logo lisansı kapanan oturumu birkaç dakika tutar); bu sürede istekler 503 alır ve gönderilmemiş sayılır. 503 gövdesi `{"neden":"baglanamadi","adim","kod","ileti","beklemeSn"}` taşır (kalan bekleme saniye olarak); hata, kullanıcı adı ve parola olmadan, 5 dakikalık pencere başına bir günlük satırı yazar (adım, Logo kodu, metin). TMI bu cevabı "gönderilmedi, bekleme sonrası yeniden denenecek" sayar; 500, 408, 429 ve zaman aşımı "sonucu bilinmiyor" kalır.
- `GET /api/session/check` (salt okunur): Logo oturumunu dener, Logo'ya yazmaz ve veri nesnesi açmaz. Açıksa `{"oturum":"acik","logoSurumu":"..."}`; açılamazsa 503 neden gövdesi (`adim`, `kod`, `ileti`, `beklemeSn`). Bekleme süresindeyken yeniden bağlanmayı denemez (lisans yuvasını zorlamamak için), son hatayı ve kalan süreyi döner; oturum kapalı ve bekleme yoksa bir kez bağlanır. `GET /api/version` yalnız yardımcının ayakta olduğunu gösterir, oturumu göstermez (okumalar SQL'dir). Eski yardımcıda uç yoktur (404); CORE "yardımcı eski, oturum denenemedi" yazar. Gerçek Logo'da denenmedi (doğrulanmadı).
- Yazma sırasında oturum koparsa cevap 500'dür; TMI bunu "sonucu bilinmiyor" sayar ve önce "var mı" ile okur.
- Tarayıcıdan gelen istek (`Origin` başlığı) ve yabancı `Host` reddedilir. Günlüğe istek gövdesi, parola ve anahtar yazılmaz.

## Sürüm ve güncelleme (kart 3314)

Yardımcı derlenirken kaynağının özetini taşır (`derle.cmd` önce `SurumUret.cs` ile `Surum.g.cs` üretir) ve `GET /api/version` ile bildirir:
`{ kaynakOzeti, derlemeZamani }`. TMI açılışta, saatte bir ve "Bağlantıyı dene"de bu özeti paketteki kaynağın özetiyle karşılaştırır;
farklıysa ya da uç yoksa (404, eski exe) Bağlantı izleme ve Hazırlık ekranında "Eski sürüm" uyarısı çıkar. Gönderim durdurulmaz.

Güncelleyici (`araclar/guncelleyici.ts`) paketi kurup yeni sürümü açtıktan sonra yardımcıyı da yeniler; iki değişken tanımlı değilse
yardımcıya dokunmaz ve uyarı kalır:

| Değişken | İçerik |
|---|---|
| `TMIV2_LOGO_YARDIMCI_KURULUM` | Sürüm klasörlerinin ve gösterge dosyasının bulunduğu klasör (mutlak yol), ör. `<kurulum>`. |
| `TMIV2_LOGO_YARDIMCI_BASLAT` | Yardımcıyı açan betiğin mutlak yolu (aşağıdaki örnek): `.cmd`, `.bat` ya da `.ps1`. |

Sıra: kaynak `<kurulum>\logo-yardimcisi-<sürüm>-<özet>` klasörüne kopyalanır, orada `derle.cmd test` koşar (geçmezse eskisi çalışır,
iş biter). Geçerse yeni exe yolu `<kurulum>\logo-yardimcisi-guncel.txt` dosyasına yazılır, eski yardımcıya `POST /api/kapat` gider
(aynı `X-Api-Key`; elindeki isteği bitirir, Logo oturumunu kapatıp çıkar, yönetici yetkisi gerekmez), kapı en çok 30 sn içinde
boşalmazsa yenisi açılmaz (tek Logo oturumu, tek lisans: aynı anda iki yardımcı olmaz). Boşalınca başlatma betiği çalıştırılır ve
yeni yardımcının özeti doğrulanır. Yeni yardımcı 60 sn içinde bu paketin özetini bildirmezse gösterge dosyası önceki exe'ye geri
yazılır, yeni yardımcı kapatılır, betik bir kez daha çalışır ve eski özet doğrulanır; günlükte "eskisine dönüldü" yazar. Gösterge dosyası
önceden yoksa (ilk geçiş) dönülecek exe yoktur; günlük bunu ayrıca söyler ve yardımcı elle başlatılır. Sonuç güncelleyici günlüğüne
"Logo yardımcısı: ..." satırıyla yazılır; paket geri alınmaz. Adres yalnız `http://127.0.0.1:<port>` olabilir; başkası verilirse
güncelleyici yardımcıya dokunmaz.

İlk geçiş bir kez elle yapılır: canlıdaki eski yardımcı `/api/version` ve `/api/kapat` uçlarını bilmez. Güncelleyici onu kapatamaz,
30 sn sonra "kapanmadı" yazar; yeni exe gösterge dosyasında hazır kalır. Bu geçişte: başlatma betiğini aşağıdaki örneğe göre değiştirin,
gösterge dosyasına yeni exe yolunu yazın (güncelleyici yazmışsa olduğu gibi kalır), eski yardımcıyı Görev Zamanlayıcı'dan durdurup
görevi yeniden çalıştırın ve Bağlantı izleme'de "Eski sürüm" uyarısının kalktığını görün. Sonraki güncellemeler kendiliğinden olur.

Açılış yenilemesi (kart 4148): ilk kurulum yenilenmeden de paket yardımcıyı yeniler. Tek önkoşul `.env`'deki iki değişken
(yukarıda) ve gösterge dosyasını okuyan başlatma betiğidir (`.cmd`, `.bat` ya da `.ps1`); `TMIV2_ORTAM`'a bakılmaz. Güncelleyicinin kurduğu
sürüm klasöründen açılan sunucu, Windows'ta her açılışta arka planda `araclar/logo-yardimci-acilis.ts`'yi başlatır: değişkenlerden biri
yoksa "Atlandı: değişken yok" yazar ve hiçbir şeye dokunmaz; yardımcının özeti paketteki özetle aynıysa hiçbir şey yapmaz (yardımcı
kapatılmaz); değilse yukarıdaki 3314 sırasıyla yeniler. Sonuç güncelleme klasöründe `logo-yardimci-yenileme.json`'a (Logo yönetimi ve
Bağlantı izleme'de "Yardımcı yenileme" satırı: zaman, Yenilendi / Atlandı / Eskisine dönüldü / Yenilenemedi ve nedeni) ve
`logo-yardimci-yenileme.log`'a yazılır. Başarısız deneme aynı paket için aynı gün yinelenmez, ertesi günün ilk açılışında denenir.
4110'u taşıyan güncelleyicinin paket sonrası adımı aynı kilidi (`logo-yardimci-yenileme.kilit`) kullanır: ikisinden yalnız biri
yeniler, öteki kilidi bekleyip özetin aynı olduğunu görür. Adımı kapatmak için `TMIV2_LOGO_YARDIMCI_KURULUM` silinir.
Yenileme sırasında Logo bağlantısı kısa süre kesilir (Logo Objects lisansı tekse ve başka uygulama tutuyorsa yardımcı lisansı geri
alamayabilir; yazmalar bekler). Paketleri mesai dışında uygulayın.

Kerelik ilk geçiş (`araclar/logo-yardimci-ilk-gecis.ts`, kart 3432-2) artık kendiliğinden başlamaz (4148 B a); gerekirse sürüm
klasöründen elle koşulur. Betiği ve çalışan exe'yi bulur, aşağıdaki aracın `--uygula`'sını yapar ve yardımcıyı 3314 sırasıyla yeniler;
eski yardımcı kendi ucundan kapanmazsa yalnız 4195'i dinleyen `logo-yardimcisi.exe` süreci durdurulur. Betik `.ps1` ise "bu betikte ayar
elle yapılır" yazıp durur.

Aynı ayar elle de yapılabilir: `logo-yardimci-ayar` aracı (kart 3432). Paketin kurulduğu sürüm klasöründe, yardımcıyı açan kullanıcıyla:

```
npm.cmd run logo-yardimci-ayar -- --betik <kurulum>\logo-yardimcisi-baslat.cmd --env <ilk kurulum>\.env
npm.cmd run logo-yardimci-ayar -- --betik <kurulum>\logo-yardimcisi-baslat.cmd --env <ilk kurulum>\.env --uygula
npm.cmd run logo-yardimci-ayar -- --geri-al --kurulum <kurulum>
```

İlki yalnız ne değişeceğini yazar. `--uygula`: betik ve `.env` yedeklenir (`.yedek-<tarih>`); betikte yalnız exe yolunu taşıyan tek satır
`%LOGO_YARDIMCI_EXE%` olur, betiğin başına gösterge dosyasını yalnız kurulum deseniyle okuyan (aşağıdaki `.cmd` örneği) ve uymazsa önceki sabit exe'ye dönen satırlar eklenir; gösterge
dosyası yoksa bugünkü exe ile yazılır; `.env`'e iki değişken eklenir. Yardımcı durdurulmaz, başlatılmaz; Logo'ya bağlanılmaz. Kurulum klasörü
verilmezse exe yolundan çıkarılır (`<kurulum>\logo-yardimcisi-<sürüm>\cikti\logo-yardimcisi.exe`). Araç şu durumlarda hiçbir dosyaya
dokunmadan durur: exe birden çok satırda ya da tırnaksız, exe yok, yolda İngilizce dışı harf ya da cmd özel karakteri var (cmd yolu
kod sayfasıyla okur), `.env`'de değişken başka değerle var, verilen `.env` sürüm klasöründeki kopya. Ayarlıysa ikinci çalıştırma bir şey
yazmaz. Betikte yardımcının çalışıp çalışmadığına bakan denetim görmezse uyarır. Geri alma yedekleri yerine koyar; gösterge dosyası kalır.
`.env` değişikliği sunucu yeniden başlayınca geçer.
Betik o sırada çalışmıyorken uygulayın: cmd çalışan betiği satır satır diskten okur, araya eklenen satırlar çalışmakta olan betiği kaydırır
(yardımcı açıkken betik çoktan bitmiştir; Görev Zamanlayıcı görevi "Çalışıyor" görünüyorsa bitmesini bekleyin). `.env.yedek-<tarih>` dosyaları
parola ve anahtar taşır: ayar doğrulanınca silin ya da yedeklerle aynı korumalı yere taşıyın.

Güncelleyicinin kendi kodu ilk kurulum klasöründendir (kurulum/guncelleme.md); 4148'den sonra yardımcı için bunun önemi yoktur: yenileme
yeni sürümün açılış adımından koşar. İlk kurulum 4110'u taşıyorsa paket sonrası adım da koşar, kilit tek yenileme sağlar.

Aracı kullanmadan elle: başlatma betiği exe yolunu sabit yazmak yerine gösterge dosyasından okur. Böylece bilgisayar yeniden açılınca da
yeni exe gelir. Gösterge yalnız `<kurulum>\logo-yardimcisi-<ad>\cikti\logo-yardimcisi.exe` desenindeki, var olan dosyayı gösterebilir
(4126); başka her yol yok sayılır ve önceki sabit exe açılır. Böylece gösterge dosyasına yazabilen biri betiğin hesabıyla başka bir
program açtıramaz. Güncelleyici de bu desen dışını yazmaz ve eskisine dönüşte geri koymaz. cmd betiğinde dosya `set /p` ile okunmaz: içerik
`%...%` açılımında komut olarak çalışabilir. Örnekler (`<kurulum>` ve `<önceki exe>` yer tutucudur; mevcut gizli pencere sarmalayıcısı ve
günlük yönlendirmesi olduğu gibi kalır).

`.ps1` betik:

```
$Kurulum = '<kurulum>'
$Exe = '<önceki exe>'
try {
  $Satir = (Get-Content -LiteralPath (Join-Path $Kurulum 'logo-yardimcisi-guncel.txt') -TotalCount 1 -ErrorAction Stop).Trim()
  $Desen = '^' + [regex]::Escape($Kurulum.TrimEnd('\')) + '\\logo-yardimcisi-[0-9A-Za-z.-]+\\cikti\\logo-yardimcisi\.exe$'
  if (($Satir -match $Desen) -and ([IO.Path]::GetFullPath($Satir) -eq $Satir) -and (Test-Path -LiteralPath $Satir -PathType Leaf)) { $Exe = $Satir }
  else { Write-Warning "Gosterge dosyasindaki yol kabul edilmedi: $Satir" }
} catch { Write-Warning "Gosterge dosyasi okunamadi; onceki exe acilir." }
# Kapi doluysa (yardimci calisiyor) ikincisi acilmaz.
if (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4195 -State Listen -ErrorAction SilentlyContinue) { exit 0 }
Start-Process -FilePath $Exe -ArgumentList '--ayar', "`"$Kurulum\gizli\logo-yardimcisi.ayar`"" -WindowStyle Hidden
```

`.cmd` betik (`logo-yardimci-ayar` aracının eklediği satırlar da bunlardır; okuma ve denetim PowerShell'dedir, yollar komut metnine
değil ortam değişkenine girer):

```
@echo off
setlocal
set "LOGO_YARDIMCI_EXE=<önceki exe>"
set "LOGO_YARDIMCI_KURULUM=<kurulum>"
for /f "usebackq delims=" %%E in (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -Command "$k=$env:LOGO_YARDIMCI_KURULUM; $e=$env:LOGO_YARDIMCI_EXE; try { $s=(Get-Content -LiteralPath (Join-Path $k 'logo-yardimcisi-guncel.txt') -TotalCount 1 -ErrorAction Stop).Trim(); $d='^'+[regex]::Escape($k.TrimEnd('\'))+'\\logo-yardimcisi-[0-9A-Za-z.-]+\\cikti\\logo-yardimcisi\.exe$'; if (($s -match $d) -and ([IO.Path]::GetFullPath($s) -eq $s) -and (Test-Path -LiteralPath $s -PathType Leaf)) { $e=$s } } catch {}; $e"`) do set "LOGO_YARDIMCI_EXE=%%E"
if not exist "%LOGO_YARDIMCI_EXE%" (echo Logo yardimcisi exe yok: %LOGO_YARDIMCI_EXE% & exit /b 1)
rem Kapi doluysa (yardimci calisiyor) ikincisi acilmaz.
netstat -ano | findstr /r /c:"127.0.0.1:4195 .*LISTENING" >nul && exit /b 0
start "" /b "%LOGO_YARDIMCI_EXE%" --ayar "<kurulum>\gizli\logo-yardimcisi.ayar" >> "<kurulum>\gunluk\logo-yardimcisi.log" 2>&1
```

Betik `.ps1` olabilir (4111): güncelleyici onu `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <betik>` ile
çalıştırır (PowerShell Windows klasöründen alınır); `.cmd` ve `.bat` `cmd.exe /d /c` ile. Başka uzantı ayar hatasıdır, yardımcıya
dokunulmaz. `.ps1` betiği de aynı üç şeyi yapar: exe yolunu gösterge dosyasından yukarıdaki desen denetimiyle okur (satır CRLF ile biter,
`.Trim()`), 4195 kapısı doluysa ikinci yardımcıyı açmaz, exe'yi `Start-Process` ile ayrık açıp hemen biter. Bekçi aynı betiği çağırmayı
sürdürebilir. Kerelik ilk geçiş ve `logo-yardimci-ayar` aracı yalnız `.cmd`/`.bat` betiği yeniden yazar; `.ps1` betikte "bu betikte ayar elle yapılır" deyip durur, ayar elle yapılır. Açılış yenilemesi `.ps1`'i aynı kabukla çalıştırır.

DOĞRULANMADI (4126): iki örnek Windows'ta koşturulmadı; ilk uygulamada gösterge dosyasına kurulum dışı bir yol yazılıp betiğin önceki
exe'yi açtığı ve uyarıyı yazdığı denenmeli. 3432 aracının ilk sürümüyle `set /p` satırı eklenmiş betikte araç uyarır: betik `--geri-al`
ile geri alınıp araç yeniden uygulanır ya da satırlar elle değiştirilir.

### Klasör izinleri (4126)

Bu adım zorunludur: desen her `logo-yardimcisi-*` klasörünü kabul eder, asıl sınır klasöre kimin yazabildiğidir. Kurulum klasörüne yazabilen
biri yeni bir `logo-yardimcisi-*` klasörü açıp göstergeyi ona çevirebilir. Bilgi işlem, kurulum klasörünü (`<kurulum>`, içindeki `gizli\`,
`gunluk\`, betik ve gösterge dosyası) yalnız yöneticiler, SYSTEM, "TMIV2 Bekci" görevinin hesabı ve yardımcıyı çalıştıran hesap (çoğunlukla
aynısı) yazabilecek biçimde ayarlar; öteki kullanıcılar okuyamaz da (`gizli\` anahtar taşır). Önce bugünkü hal görülür ve yedeklenir, sonra
değiştirilir; sorun çıkarsa yedekten geri konur:

```
icacls "<kurulum>"
icacls "<kurulum>" /save "<yedek klasörü>\tmiv2-izin-yedegi.txt" /T
icacls "<kurulum>" /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "<görev hesabı>:(OI)(CI)M" /T
rem Geri dönüş: icacls "<kurulumun üst klasörü>" /restore "<yedek klasörü>\tmiv2-izin-yedegi.txt"
```

Yedek kurulum klasörünün dışına yazılır (`/restore` yedek dosyasındaki göreli adları verilen üst klasöre uygular; DOĞRULANMADI, ilk kez
deneme klasöründe denenir). `<görev hesabı>` Görev
Zamanlayıcı'da "TMIV2 Bekci" görevinin "Çalıştıran kullanıcı" alanıdır; güncelleyici ya da yardımcı başka hesapla koşuyorsa o da eklenir.
Değişiklikten sonra görev bir kez elle çalıştırılıp yardımcının açıldığı ve günlüğe yazdığı görülür. Canlıdaki bugünkü izinler
BİLMİYORUM (güvenlik denetimi 01.12 B8).

DOĞRULANMADI: güncelleyicinin açtığı ayrık sürecin oturum 0'da güncelleyici ve sunucu yeniden başlarken yaşamaya devam etmesi; ilk
güncellemede Görev Zamanlayıcı geçmişinden ve yardımcı günlüğünden bakılmalı. Olmazsa yardımcı bir sonraki açılışta gösterge dosyasındaki
yeni exe ile gelir.

## Yardımcının kuralları

- Logo tablolarına SQL ile yazılmaz. Sorgular tek yerde (`SqlOkuma.cs` `Sorgular`) ve yalnız `SELECT`'tir; başka her metni reddeden denetim
  ve her sorgunun geri alınan transaction'da koşması ikinci ve üçüncü kalkandır.
- Yazma Logo Objects ile: malzeme, satın alma siparişi, talep fişi, malzeme fişi XML `ImportFromXmlStr` + `Post`; satış teklifi, tekliften satış
  siparişi ve talep karşılama `New()` + `FieldByName`. Güncelleme `Read` + değişiklik + `Post` (XML `UPD` kullanılmaz).
- Her yazmadan sonra kayıt SQL ile okunup doğrulanır; tutmazsa cevap `success: false` ve "Logo'ya yazıldı ama SQL doğrulaması tutmadı" olur.
- İrsaliye ve fatura yazılmaz, yalnız okunur (e-irsaliye ve e-fatura Logo Connect'ten gelir).
- Rehberin tuzak maddeleri kodda ve testte: siparişte `DISCPER` yok (iskonto fiyata yedirilir), `SOURCE_WH`/`DIVISION`, kapatma `ORDER_CLOSED`,
  teklifte `ALTNR` ve `OFFER_REFERENCE` yazılmaz, karşılama yalnız onaylı talep fişine, karşılama kaldırmada önce `MEET_AMNT` 0, birim seti kodla.
- Ölçülmemiş etiket yazılmaz: Açıklama 1 alanı ölçülene kadar istekte gelirse kayıt yazılmadan reddedilir; sabit kıymet (kart türü 4) da öyle.

## Ölçüm (`--olc`)

Yeni bir alan ya da belge türüne yazmadan önce Logo'daki gerçek bir kaydın dökümü alınır; yardımcı yalnız okur, çıktı ekrana yazılır:

```
cikti\logo-yardimcisi.exe --ayar <ayar dosyası> --olc malzeme <malzeme kodu>
cikti\logo-yardimcisi.exe --ayar <ayar dosyası> --olc satin-alma-siparisi <logicalRef>
```

Türler: malzeme, malzeme-fisi, alinan-hizmet, verilen-hizmet, satin-alma-siparisi, talep-fisi, karsilama, satis-siparisi, satis-teklifi.
Çıktıda gerçek veri vardır; depoya ve karta yapıştırılmaz, yalnız etiket adı ve değer türü aktarılır.

## Proje kartı nesne numarası (`proje_nesnesi`)

CORE projeleri Logo'ya proje kartı olarak açılır (3315). Logo Objects'te proje kartının veri türü numarası sabit bilinmez; kurumdaki Logo'da
ölçülür ve ayar dosyasına `proje_nesnesi` olarak yazılır. Yazılmadan proje uçları 501 döner, CORE proje kartında "Logo yardımcısında proje
kartı kurulu değil (proje_nesnesi)" yazar; satış teklifi ve siparişi projesiz gider, öteki proje kodlu belgeler bekler. Doğrulanmamış numara yazılmaz: yanlış numarayla proje açma başka
türde kayıt yazabilir.

1. Logo'da elle açılmış bir proje kartı seçin ve kayıt numarasını (logicalRef) bulun. Yardımcı çalışırken proje araması bunu verir
   (`GET /api/Document/search?type=project&q=<proje kodu>`, cevapta `logicalRef`; SQL okumasıdır, `proje_nesnesi` gerektirmez).
2. Aday nesne numarasıyla ölçün (yalnız `Read`; Logo'ya yazmaz):

   ```
   cikti\logo-yardimcisi.exe --ayar <ayar dosyası> --olc proje <nesne no> <logicalRef>
   ```

   Dökümdeki `CODE` Logo'daki proje koduyla aynıysa numara doğrudur. "Read false" ya da başka bir kod çıkarsa numara proje kartı değildir.
3. Ayar dosyasına `proje_nesnesi=<numara>` satırını yazın ve yardımcıyı yeniden başlatın. CORE en geç 10 dakika içinde projeleri yeniden
   dener: önce "var mı" okunur, Logo'da aynı kodla varsa bağlanır, yoksa açılır.

## Canlı deneme (`--deneme`)

```
cikti\logo-yardimcisi.exe --ayar <ayar dosyası> --deneme
```

Önce Logo'da `TMI-ERP-TEST-001` test malzemesi elle açılır (deneme açmaz, silmez) ve ayara `deneme_satici` (gerekirse `deneme_alici`) yazılır.
Deneme bütün yazma akışlarını uçtan uca dener: malzeme var mı, satın alma siparişi aç, düzenle, satır kapat, onaylı talep fişi, karşılama yaz, oku,
kaldır, sipariş iptal, malzeme fişleri (üretimden giriş, sarf, fire, sayım fazlası, sayım eksiği; `deneme_hedef_ambar` varsa ambar),
satış teklifi ve tekliften satış siparişi. Fiş numaraları `TMI-ERP-` öneklidir; sonunda
yalnız bu koşuda açılan ve numarası SQL'den yeniden okunup önekle başladığı doğrulanan kayıtlar silinir. Gerçek kayıt silinmez. Her satır
`TAMAM` ya da `HATA` yazar; son satır hata sayısıdır.

## Birim seti listesi ve KDV

- İzinli birim seti kodları yardımcının listesinden saatte bir okunur; yönetici `POST /api/logo/birim-setleri/ekle` ile elle de ekler.
  Liste hiç okunmadıysa elle girilen geçerlidir; okunduysa yalnız Logo listesindeki. Listede olmayan birim karşılığıyla kart gönderilmez,
  "Geçersiz karşılık" hatası alır.
- KDV oranı Sistem Ayarları'nda "Logo KDV oranı (%)" ayarıdır, varsayılan 20; kart alış ve satış KDV'si (`vat`, `sellVat`) bu oranla açılır.
- Hizmet kartının oranı ayrı ayardır ("Logo: hizmet KDV oranı (%)"), varsayılan boş; boşken `VAT_PERC` gönderilmez. Her iki oran boşaltılabilir.

## Satın alma (kart #777)

- Sistem Ayarları'nda ayrı anahtar: "Logo: satın alma gönderimi" (`logo.satin-alma-gonderimi`, varsayılan kapalı). İstek ancak bu anahtar,
  "Logo bağlantısı" ve iki ortam değişkeni birlikteyken çıkar. İş (`logo-satin-alma-gonderimi`) satın alma modülünün kuyruk işlevleri gelince açılır.
- Sipariş "siparis_verildi" olunca kendiliğinden gider. Sıra: numarayla bulma (`GET /api/PurchaseOrder/find/{no}`), varsa satırları okunup bağlanır
  (`/{no}/lines`), yeni sipariş açılmaz; yoksa cari denetimi (`GET /api/Arp/find/{kod}`), sonra `POST /api/PurchaseOrder/AddRich`.
- Numara TMI'nin sipariş numarasıdır (SP-yıl-sıra, en çok 16 karakter). Cari kodu finans firma kartındaki "Logo cari kodu"dur; boşsa sipariş gitmez.
- İskonto Logo'da ayrı alan değildir: birim fiyata yedirilir, satır açıklamasına "(isk. %n)" yazılır. Nakliye ve diğer masraf Logo'ya gitmez.
- Yeni siparişin XML'inde (kart 3066) eski satın alma programının Logo'da çalışan gönderimindeki alanlar da gider: `GL_CODE` (cari kodu), satırda `TOTAL_NET`,
  `ORG_QUANTITY`; dövizli siparişte `CURRSEL_TOTAL` 2, satırda `EXCLINE_*`, fişte `EXCHINFO_*`; fişin iskontolu toplamı `TOTAL_DISCOUNTED` brüte eşit (kart 3072,
  iskonto fiyata yedirili olduğu için); dövizli satırda ilk birim fiyatı `ORG_PRICE` döviz birim fiyatı (kart 3072). TL siparişin öteki alanları değişmez. Düzenlemede
  eklenen satıra (Logo Objects) bu alanlar yazılmaz. Gerçek Logo'da denenmedi; deneme ayrı kartla.
- Düzenleme `POST /api/PurchaseOrder/UpdateRich` (Read+Modify+Post); kapatma `POST /{no}/close {lineRefs}`; iptal önce talep karşılamasını kaldırır
  (`DELETE /api/DemandFiche/peg/byOrder/{ref}`), sonra `POST /{no}/cancel` (Logo'da fiş silinmez, iptal görünür).
- Düzenlemede var olan satırın Logo'daki değeri korunur (kart 3007 a): birim ve çevrim katsayıları yalnız birim değiştiyse yazılır (birim harf
  duyarsız karşılaştırılır), ilk termin (`ORG_DUE_DATE`) yalnız yeni satırda yazılır. Logo'daki birim okunamazsa: Logo'da açılmış siparişin
  düzeltmesinde (gövdede `externalOrder: true`, D7) "Logo'ya yazılmadı" reddi döner; CORE'un kendi siparişinde birim eskisi gibi yazılır.
  Satır birimi okuması (`ORFLINE.UOMREF` -> `UNITSETL.CODE`) ölçülmedi (kart 2980 b); D7 anahtarı açılmadan önce ölçülür.
- Onaylı talep Logo talep fişi olur (`POST /api/DemandFiche/AddRich`, onaylı açılır); siparişe bağlanan talep kalemi karşılama olur
  (`POST /api/DemandFiche/peg`, önce `GET peg/byOrder/{ref}` ile okunur). Talep fişini numarayla bulma ucu yok (TMI tarafında): sonucu bilinmeyen gönderim
  kendiliğinden yinelenmez, "Logo'da kontrol edin" hatası görünür.
- Hizmetli talep (4667): satır gövdesinde `lineType` 0 malzeme (yazılmazsa), 4 hizmet; hizmet satırı `ITEM_CODE` + `LINE_TYPE` 4 ile yazılır ve
  kodu alınan hizmet kartında aranır (aynı kodlu malzeme kartı kullanılmaz). Hizmet satırı yazılmadan önce Logo'daki talep satırlarında türü 4
  olup bir hizmet kartına (`SRVCARD`) denk gelen satır aranır; yoksa yazılmaz, ret iletisi görülen türleri sayar. Aynı denetim
  `GET /api/DemandFiche/serviceLineCheck` (`{found, seenTypes}`, yalnız okur) ile CORE'a da açıktır. Yazdıktan sonra her satırın türü
  (`LINETYPE`) ve kart kaydı (`ITEMREF`) geri okunur; tutmazsa başarı dönmez, fiş Logo'da kalır (yardımcı silmez). Talep okumaları (bulma,
  içerik, belge araması) kodu ve adı satır türüne göre `ITEMS` ya da `SRVCARD`'dan alır; `LINETYPE` sütunu yoksa (SQL 207) eski türsüz
  okumaya döner ve içerik başlığında `lineTypeKnown` false olur.
- Sipariş içeriği (kart 2987, yalnız okuma): `GET /api/PurchaseOrder/{no}/content` başlığı (kayıt no, tarih, cari, döviz, kur, durum, iptal) ve
  satırları (kayıt no, tür, kod, ad, miktar, birim, fiyat, döviz fiyatı, KDV, termin, açıklama, kapalı) döner. Yalnız satın alma siparişi
  (TRCODE 2, sorguda sabit); ayar `siparis_icerigi=acik` olmadan 404. Aynı numarada birden çok satın alma siparişi varsa 409 (hangisi olduğu bilinmez). Logo'da TMI dışında açılmış siparişi düzeltme ekranı (D7) bunu kullanır;
  TMI tarafı ayrı karttır. Satır sütunları ölçülmedi (aşağıda madde 9).

## Satış teklifi ve siparişi (portal, kart #777)

- Sistem Ayarları'nda ayrı anahtar: "Logo: satış gönderimi" (`logo.satis-gonderimi`, varsayılan kapalı). İş (`logo-satis-gonderimi`) her turda koşar; anahtar kapalıyken istek atmaz. Teklif, portalda müşteriye gönderilince; sipariş, müşteri kabulü bizden onaylanınca aynı tekliften gider.
- Teklif `POST /api/SalesOffer/AddRich` ile açılır. Firmanın Logo cari kodu CRM satış müşterisi olarak da tanımlı olmalı; değilse teklif gitmez
  ve "satış müşterisi (CRM) olarak tanımlı değil" hatası görünür. CRM satış müşterisi okuması (`GET /api/SalesOffer/customer/{cari}`,
  kart 3391) yoksa 404, varsa zarfa ek olarak `customers` (cariye bağlı aktif CRM müşteri kodları, en çok 20), `customerCount` (bütün bağlar) ve
  `salesCustomerCodeAccepted: true` (3391-2) döner. Sıra: Logo'da "varsayılan" işaretli bağ önce (`LG_CVARPASG.DEFAULTFLG DESC`), sonra bağ kaydının
  oluşma sırası; pasif CRM müşterisi (`LG_CSTVND.ACTIVE <> 0`) listelenmez. Teklif `salesCustomerCode` verilmezse bu sıranın ilkini kullanır; verilirse
  (firma kartında seçilen kod) kod bu cariye bağlıysa onu Logo'daki yazımıyla kullanır, bağlı değilse teklifi reddeder. CORE seçili kodu yalnız
  `salesCustomerCodeAccepted` gelirse gönderir. Eski yardımcı listeyi vermez, CORE yalnız "CRM" rozeti gösterir. Satış siparişi tekliften açılır (`POST /api/SalesOffer/{ref}/toOrder`).
- 4636: `AddRich` isteğe bağlı `projectCode` alır; `teklif_proje_alani` yazılıysa başlığa yazılır, SQL'den (`PURCHOFFER.PROJECTREF`) geri okunur ve cevapta `projectCode` olarak döner. `POST /api/SalesOffer/{ref}/project` `{ projectCode, expectedProjectCode }` var olan teklifin yalnız proje kodunu yazar: Logo'daki kod `expectedProjectCode`'dan farklıysa (elle değişmiş) yazmaz, proje Logo'da yoksa reddeder, iptal teklife yazmaz, yazdıktan sonra geri okur. `--deneme` teklif durumu 4'ü ve (ayar varsa) proje kodunu da dener.
- 5126: `POST /api/SalesOrder/{ref}/project` `{ number, projectCode, expectedProjectCode }` var olan satış siparişinin yalnız başlık proje kodunu (`PROJECT_CODE`) yazar; yeni sipariş açmaz. Kayıttaki sipariş numarası `number` değilse (dönem değişmiş), sipariş iptal, sevk edilmiş ya da faturalanmışsa, Logo'daki kod `expectedProjectCode`'dan farklıysa (elle değişmiş) ya da proje Logo'da yoksa yazmaz, nedenini döner. Kod zaten aynıysa yazmadan başarı döner. Yazdıktan sonra SQL ile geri okur. Var olan siparişe başlık proje kodu yazmak gerçek Logo'da ölçülmedi; ilk kullanımda deneme siparişiyle Logo ekranından bakılır.
- 4153: teklif kendi anahtarıyla gider ("Logo: satış teklifi gönderimi", kapalı gelir). Teklifi Logo'ya gönderilmeyecek siparişi
  "Logo: teklifsiz satış siparişi gönderimi" (kapalı gelir) açıkken `POST /api/SalesOrder/AddRich` teklif bağı olmadan açar: gövde teklifle
  aynı adlarda (`number`, `date`, `arpCode`, `orderStatus`, `customerOrderNo`, `note`, `projectCode`, `currencyCode`, `rate`, satırda `type`,
  `masterCode`, `quantity`, `price`, `discountRate`, `vatRate`, `unitCode`, `dueDate`, `description`); cari ve kodlar Logo'da yoksa yazmaz,
  aynı numarada satış siparişi varsa reddeder. Gerçek Logo'da denenmedi: açmadan önce `--deneme` bu adımı da koşar ("Teklifsiz satış siparişi") ve geçmelidir.
- Teklif ve satış siparişini numarayla bulma ucu yok: sonucu bilinmeyen gönderim yinelenmez, "Logo'da kontrol edin" hatası görünür.

## Kart güncelleme ve hizmet kartı (kart #777)

- Logo'ya gitmiş malzeme kartının adı ya da Açıklama 1-3'ü değişince `POST /api/Material/UpdateRich` gider (hizmet kartı kendi yönünün `UpdateRich` ucuna). Yardımcı NAME ile dolu gelen NAME3 (Açıklama 2) ve NAME4'ü (Açıklama 3) yazar ve geri okur; boşaltılan açıklama Logo'da kalır. Kod, tür ve birim değişmez.
- Hizmet kartı gönderimi Sistem Ayarları'nda yön başına ayrı anahtardır ("Logo: alınan hizmet kartı gönderimi", "Logo: verilen hizmet kartı gönderimi"),
  kapalı gelir. Hizmet "var mı" ucu yardımcıda vardır (`GET /api/PurchaseService|SalesService/exists/{kod}`); sonucu bilinmeyen gönderim
  önce bununla okunur. Açmadan önce deneme firmasında bir kartla deneyin.

## Silinen kartı Logo'da pasife alma (2114b, ADR 0017 madde 8)

- TMI'de silinen ve Logo'ya gönderilmiş kart Logo'dan silinmez, kullanım dışı bırakılır: `POST /api/Material/{kayıtNo}/deactivate`, hizmet
  kartı `POST /api/PurchaseService|SalesService/{kayıtNo}/deactivate`, gövde `{ "code": kod }`. Kayıttaki kartın kodu tutmazsa dokunulmaz.
  Logo Objects ile `RECORD_STATUS = 1` yazılır, SQL'den (`ACTIVE = 1`) doğrulanır; zaten kullanım dışıysa yazılmaz. Kart yoksa `404 Card not found` (TMI ret sayar).
- TMI'de istek yalnız "Logo bağlantısı" açıkken alınır; kart o sürede pasif bekler, Logo gönderimi sayfasında "Logo'da pasife alınmayı
  bekliyor" görünür. Logo reddederse kart pasif kalır ve neden aynı satırda görünür; Logo onaylarsa kart Arşiv'e düşer, Logo'da kullanım dışı durur.
- Eski yardımcı bu ucu bilmez: bilinmeyen yol 404 "Not found" döner, TMI bunu ret sayar (kart pasif kalır). Yardımcıyı güncelleyip kartı yeniden silin.
- Canlıda (16.11.2026) Logo Objects `ACTIVE` alanını tanımadı (`[code=14] Alan yok: ACTIVE`); `ACTIVE` tablo sütunudur, nesne alanı değil.
- DOĞRULANMADI: nesne alanı `RECORD_STATUS` gerçek Logo'da denenmedi. `--olc malzeme <kod>` dökümünde alanın adı görülür. `--deneme` test malzemesine dokunmaz; ucu yanlış kodla çağırıp kod
  kalkanını dener. İlk gerçek isteği deneme firmasında bir kartla yapın ve kartın Logo'da "kullanım dışı" göründüğüne bakın.

## Malzeme fişi

- Açma `POST /api/MaterialSlip/Add{Tür}`; numarayla bulma `GET /api/MaterialSlip/{Tür}/find/{no}` (SQL, `STFICHE` FICHENO + TRCODE), yoksa 404;
  silme `DELETE /api/MaterialSlip/{Tür}/{no}` (Logo Objects `Delete`), sonra fişin SQL'den gittiği doğrulanır, yoksa 404.
- Türler ve TRCODE: `Consumption` sarf 12, `ProductionEntry` üretimden giriş 13, `Scrap` fire 11, `WarehouseTransfer` ambar fişi 25,
  `CountSurplus` sayım fazlası 50, `CountShortage` sayım eksiği 51. Gövdedeki `TYPE` uçla aynı olmalı; aynı türde aynı numara ikinci kez açılmaz.
- Numara TMI stok fişinin numarasıdır (emir fişinde emir no; ötekilerde `SF-`, `SE-`, `AF-`). TMI fiş değişince silip aynı numarayla yeniden açar
  (Logo'da satır silme yok), boşalınca siler.
- Ambar fişi başlıkta ve her satırda `SOURCE_WH` (kaynak) ve `DEST_WH` (hedef) Logo ambar no'su taşır; satırdaki çift başlıktakiyle aynı, kaynak ve
  hedef farklı olmalı. Öbür türlerde bu iki alan reddedilir.
- DOĞRULANMADI: TRCODE'lar (özellikle 11, 25, 50, 51) ve ambar fişinin `SOURCE_WH`/`DEST_WH` alan adları gerçek Logo'da denenmedi. TMI'de bu dört türün gönderim
  ayarı kapalı gelir (Sistem Ayarları, "Logo: ... fişi gönderimi"). Açmadan önce deneme firmasında `--deneme` koşun: dört tür de denenir; ambar fişi
  için ayar dosyasına `deneme_hedef_ambar` yazın (kaynak `ambar_no`). Logo'da açılan fişin türünü ve ambarlarını gözle denetleyin.

## Logo'dan okuma: malzeme kartı, stok toplamı, cari (kartlar 2116, 2118)

Hepsi yalnız `GET` ve yalnız SQL `SELECT`; Logo'ya hiç yazmaz, COM oturumu kullanmaz.

- `GET /api/Material/list?since={kayıt}`: malzeme kartları kayıt sırasıyla, sayfada en çok 500. Cevap `{ data: [...], next }`;
  satır `logicalRef, code, name, name3, name4, cardType, unitSetCode, active`. `next` sayfa doluysa son kartın kaydıdır, son sayfada `null`.
- `GET /api/Stock/totals?since={kayıt}`: aynı kart sayfasının ambar başına eldeki miktarı (`GNTOTST`, ambar no 0 ve üstü; -1 toplam satırı alınmaz).
  Satır `itemRef, itemCode, warehouseNr, onHand`; stoku olmayan kart satır vermez, `next` yine kart sayfasından gelir.
- `GET /api/Material/usage?since={kayıt}`: aynı kart sayfasının kullanım izi (3079 a): satır `itemRef, itemCode, lastMovement, openOrder`.
  `lastMovement` çalışılan dönemdeki son malzeme hareketinin günü (`STLINE.DATE_`, iptal ve malzeme dışı satır sayılmaz; hareketsiz kartta `null`),
  `openOrder` iptal olmayan alış ya da satış siparişinde kapanmamış malzeme satırı var mı (`ORFLINE.CLOSED = 0`). Her kart satır verir. Alanlar gerçek Logo'da
  doğrulanmadı.
- `GET /api/Material/search?q={metin}`: tek kart canlı araması (3080 a): kullanımdaki (`ACTIVE = 0`) malzeme kartları kodda ya da adda (içinde, `LIKE` özel
  karakterleri kaçırılır) aranır; en az 3, en çok 100 karakter, en çok 20 sonuç, kod sırasıyla. Satır `Material/list` ile aynı biçimdedir, cevap düz dizidir.
- `GET /api/Material/{kod}/movements?since={kayıt}`: malzemenin hareketleri (`STLINE`, iptal ve malzeme dışı satır gelmez) kayıt sırasıyla, sayfada en çok 500.
  `order=desc` ile en yeniden geriye, sayfada en çok 20 (3204); `before={kayıt}` ondan eskileri verir. Bu biçimde zarf `order: "desc"` taşır, `next` sayfanın
  en eski kaydıdır. Eski yardımcı `order` alanını göndermez; CORE bunu görünce eski yoldan okur. Kart yoksa 404.
- `GET /api/Material/{kod}/lastPurchases`: en yeni alış faturası satırları, en çok 10; alışı olmayan kart boş dizi.
- `GET /api/Arp/search?q={metin}`: kullanımdaki (`ACTIVE = 0`) cariler kodda ya da ünvanda (içinde, `LIKE` özel karakterleri kaçırılır) ya da vergi /
  T.C. kimlik numarasında (tam) aranır; en az 3, en çok 100 karakter, en çok 20 sonuç.
- `GET /api/Arp/crmCodes`: kullanımdaki (`LG_CSTVND.ACTIVE = 0`) bir CRM satış müşterisine bağlı bütün cari kodları tek okumada (4764):
  `{ codes, count }`, kod sırasıyla; bağ koşulu `SalesOffer/customer` ile aynıdır, yalnız okur. CORE teklifte müşteri ararken gösterdiği CRM
  durumunu cari listesiyle aynı sıklıkta buradan saklar. Eski yardımcıda uç yoktur (404); aramada durum "CRM bilinmiyor" görünür.
- `GET /api/Document/search?type={project|salesOrder|purchaseOrder|salesOffer|demand}&q={metin}&days={gün}`: belge araması (3360 a). Başlıkta
  (fiş no, belge no, cari kodu ve ünvanı, açıklama, proje kodu ve adı) ve satırda (malzeme ya da hizmet kodu ve adı, satır açıklaması; talepte
  satır türüne göre malzeme ya da hizmet kodu ve adı) içinde arar; `q` 3-100 karakter, `days` 1-3650 (varsayılan 365; projede yok sayılır), en çok 50 belge, belge başına en çok
  5 eşleşen satır. Yalnız okur. Kolon adları EkoTigerAPI'nin canlıdaki aramalarıyla aynıdır (DEMANDLINE.ITEMREF ve DEMANDFICHEREF).
- `GET /api/Arp/card/{kod}`: tek carinin alanları (`logicalRef, code, name, cardType, taxNr, tckNo, taxOffice, address1, address2, town, city,
  postCode, phone, email, active`); yoksa 404.
- DOĞRULANMADI: `ITEMS.ACTIVE`, `GNTOTST` sütunları ve -1 toplam satırı, `CLCARD` adres, vergi ve iletişim sütunları (`Sorgular.Dogrulanmadi`).
  Deneme firmasında `--olc` ve SQL ile bakın; fark çıkarsa yalnız `SqlOkuma.cs` değişir.

## Gerçek Logo'ya geçmeden önce

1. Yardımcıyı derleyin, `test` ile sahte Logo testlerinin geçtiğini görün.
2. Deneme firmasında `--deneme` koşun; bütün satırlar `TAMAM` olmalı. `HATA` satırını (gerçek veri olmadan) bildirin.
3. Açıklama 1'i yazmak gerekiyorsa `--olc malzeme <kod>` dökümünden etiketini bildirin; ölçülene kadar gönderilmez.
4. Logo gönderimi sayfasında tür ve birim karşılıklarını doldurun; eksik karşılıklı kart gönderilmez.
5. Yardımcıyı çalıştırın, TMI'ye iki değişkeni verin, sunucuyu yeniden başlatın; tek kartı aktif yapıp Logo gönderimi sayfasında "gonderildi"
   ile kayıt numarasını görün; Logo'da kartı açıp kodu, adı, türü, birim setini ve özel kodu (TMI) denetleyin.
6. İş durumu `/saglik/ayrinti` ucunda görünür (`logo-malzeme-gonderimi`): son tur, sonuç, hata özeti.
7. En son Sistem Ayarları'nda "Logo bağlantısı" anahtarını açın; denemeyi durdurmak için kapatın (sunucuyu yeniden başlatmak gerekmez).

## Gerçek Logo'da denenecek varsayımlar

Yardımcı rehberin ölçülmüş etiket ve alan listesiyle yazıldı ve sahte Logo ile sınandı; gerçek Logo'da hiçbir yazma denenmedi. Şunlar `--deneme`
ile doğrulanır; fark çıkarsa yalnız yardımcı değişir:

1. Rehberin veri sözlüğünde geçmeyen sütunlar (`SqlOkuma.cs` `Sorgular.Dogrulanmadi`): hizmet kartı türü (`SRVCARD.CARDTYPE` 1 alınan, 2 verilen),
   `STLINE` satır sütunları, talep satırını `LOGICALREF` ile okuma, satış teklifi başlık ve satır sütunları; 2116 ve 2118 okumalarının
   `ITEMS.ACTIVE`, `GNTOTST` ve `CLCARD` sütunları.
2. Dövizli satın alma siparişinde `CURRSEL_TOTAL` 2 yazılır (kod: `Islemler.cs`, dövizli sipariş; TL'de 1). Logo'da bu değerle dövizli siparişin açıldığı doğrulanmadı.
3. Talep fişi satırlarında `INTERNAL_REFERENCE` okunabilir (satır eşleme ve karşılama için).
4. Malzeme XML'indeki `FACTORY_PARAMS` bloğu rehberin ölçülmüş örneğinden alındı.
5. Logo bilgisayarında .NET Framework 4.x kurulu; yardımcı yönetici olmadan kullanıcı süreci olarak çalışır.
6. Malzeme fişi TRCODE'ları (sarf 12, giriş 13, fire 11, ambar 25, sayım fazlası 50, sayım eksiği 51) ve ambar fişinin `SOURCE_WH`/`DEST_WH` alanları.
7. Malzeme fişi Logo Objects `Delete` ile silinir ve aynı numarayla yeniden açılabilir; fişe bağlı kayıt (maliyet dağıtımı, kapanmış dönem) varsa silme reddedilir ve TMI satırı "reddedildi" olur.
8. Kartı pasife alma: Logo Objects'te malzeme ve hizmet kartının `RECORD_STATUS` alanı (1 kullanım dışı) ve `ITEMS.ACTIVE`, `SRVCARD.ACTIVE` sütunları.
9. Sipariş içeriği (2987): `ORFICHE.DATE_`; `ORFLINE.PRICE`, `PRPRICE`, `VAT`, `UOMREF`, `DUEDATE`, `LINEEXP` sütun adları ve anlamları
   ölçülmedi (Logo bilgisayarında ölçüm şimdilik yok). Anlam, Logo ekranındaki siparişle okunanın karşılaştırılmasıyla doğrulanır.
10. Talep satırı açıklaması (4552): `DEMANDLINE.LINEEXP` ölçülmedi. Sütun yoksa SQL 207 hatasında içerik açıklamasız okunur; açıklama
    Logo ekranındaki talep satırıyla karşılaştırılarak doğrulanır.
11. Talep satırı türü (4667, `Sorgular.TalepHizmetDogrulanmadi`): `DEMANDLINE.LINETYPE` 0 malzeme, 4 hizmet ve Logo Objects talep satırında
    `LINE_TYPE` 4 ölçülmedi. İlk hizmetli talepte yazma öncesi ve sonrası denetimle sınanır; tutmazsa talep durur, kişi Logo'da bakar.

TMI tarafındaki eski varsayımlar (cevap zarfı, 60 saniye, 5 dakika bekleme, kart türleri, sipariş alanları) yardımcının sözleşmesiyle aynıdır;
yardımcı bunları `kopru.ts`'in beklediği biçimde döner (`Islemler.cs`).

## Yerel deneme (sahte köprü)

Logo'suz yerel deneme için TMI'nin sahte köprüsü kullanılır; yalnız 127.0.0.1'de dinler:

```
node sunucu/moduller/logo/sahte-kopru-calistir.ts 4190 deneme-anahtari
```

Sonra `.env`'ye `TMIV2_LOGO_KOPRU_ADRESI=http://127.0.0.1:4190` ve `TMIV2_LOGO_KOPRU_ANAHTARI=deneme-anahtari` yazıp sunucuyu açın.
Senaryolar (başarı, doğrulama hatası, kod zaten var, zaman aşımı, 401, yavaş cevap, cevabın kaybolması) testlerde kullanılır
(`sunucu/moduller/logo/logo.test.ts`).
