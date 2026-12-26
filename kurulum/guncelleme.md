# Güncelleme paketini uygulama (kart #1210)

Sunucu internete kapalıdır; yeni sürüm imzalı bir paketle (`.tmip`) gelir. Sistem Ayarları > Güncelleme'de paket yüklenir,
listeden seçilir ve "Uygula" ile kurulur. Kurulumu sunucu değil, sunucuyu açan güncelleyici yapar (`npm run baslat`).

## Nasıl çalışır

1. Yönetici "Uygula"ya basar. Sunucu paketi ve geri gitme kuralını (AY-G1) denetler, güncelleme klasörüne `uygula.json` yazar.
2. Güncelleyici birkaç saniye içinde isteği alır. Önce, eski sürüm çalışmayı sürdürürken:
   - paketin imzası ve içeriği yeniden doğrulanır, AY-G1 yeniden denetlenir;
   - yük `surumler/<commit>.yarim` klasörüne açılır, `.env` kopyalanır, bağımlılıklar paketin taşıdığı npm önbelleğinden
     `npm ci --offline --cache .npm-onbellek` ile kurulur (internete çıkılmaz), önbellek silinir, ekran derlenir; bitince
     klasör `surumler/<commit>` adını alır.
3. Sonra kısa kesinti: eski sunucu durur, veritabanı yedeklenir (`TMIV2_YEDEK_DIZINI`, kurulum/yedek.md), yeni sürümün göçleri
   koşar, yeni sunucu açılır ve sağlık ucu cevap verene kadar beklenir.
4. Sonuç `uygulama-sonucu.json`'a yazılır ve Güncelleme sekmesinde görünür:
   - **Kuruldu**: yeni sürüm çalışıyor. `calisan.json` yeni sürümü gösterir.
   - **Başarısız**: 2. adımda ya da yedekte bozuldu. Veritabanı değişmedi, eski sürüm çalışıyor. Yedekten sonra PostgreSQL kilit
     ayarının geri yüklemeye yetip yetmediğine bakılır (kurulum/yedek.md, Kurulum 5); yetmiyorsa göç başlamaz, sonuç buradadır.
   - **Geri alındı**: göç ya da açılış bozuldu. Yedek geri yüklendi, eski sürüm açıldı.
   - Geri yükleme de bozulursa sunucu kapalı bırakılır ve güncelleyici durur: eski kod yeni şemayla çalışmasın.
     Yedek elle geri yüklenir (kurulum/yedek.md "Geri yükleme"), sonra `npm run baslat`.

Eski sürüm klasörleri yerinde kalır; geri dönüş klasör değiştirmektir. Elle eski sürüme dönülmez (AY-G1): çalışan sürüm,
uygulanmış göçlerin hepsini taşımayan ya da çalışandan eski derlenmiş paket reddedilir.

Aynı paket ikinci kez yüklenemez (commit bazında). Bekleyen istek varken yenisi istenemez.

## Sürüm takibi ve paket atlama

Ara paketler atlanabilir: paket kodun tamamını ve bütün göçleri taşır, göçler eksik olanlardan sırayla koşar. Atlamanın
bedeli tek kesintide birikmiş göçlerin koşması ve ara paketlerin notlarındaki elle adımların (ör. yeni `.env` satırı) gözden
kaçmasıdır; atlanan paketlerin notları ayrıca okunur.
- Her sonuç `uygulama-gecmisi.jsonl`'e de eklenir (satır başına bir kayıt, silinmez). Güncelleme sekmesindeki "Uygulama
  geçmişi" kartı her uygulamayı önceki ve kurulan sürümle gösterir; aradaki yayınlar atlanmıştır.
- Paketin değişiklik listesi bir önceki yayın etiketinden başlar; paket o yayının adını taşır. Çalışan sürüm o yayın değilse
  paket ayrıntısı ve Uygula onayı "aradaki yayınların değişiklikleri listede yok" der. Tam liste depoda:
  `git log --first-parent --merges --oneline yayin/<çalışan>..yayin/<yeni>`.
- Güncelleyici derlerken yayın adını verir: Kurum Ayarları ve giriş ekranındaki "Sürüm" yayın adını gösterir; Sistem Sağlığı
  ayrıntısı (`/saglik/ayrinti`) da yayın adını verir. Elle kurulan (güncelleyicinin kurmadığı) ağaçta `package.json` sürümü
  (`0.0.0-gelistirme`) görünür: o kurulum bir yayın değildir.

## Yayın etiketi ve sürüm notu (1565)

- `npm run paket` paketi yazınca yayın etiketini (`yayin/<yıl.ay.gün-sıra>`) yerelde atar ve paketin yanına
  `<paket>.notlar.md` sürüm notunu yazar: elle adım, yalnız bu yayınla gelen göçler ve önceki yayından beri bütün birleşmeler
  (bildirimdeki liste kırpılır, not kırpılmaz). Başlığında kart numarası olmayan birleşmeler notun sonunda listelenir.
- Kuruma verilen her paketin etiketi gönderilir (`git push origin yayin/<ad>`); etiketi Birleştirici gönderir. Etiket
  gönderilmezse sonraki paketin değişiklik listesi bu yayını da taşır ve "atlanan yayın" uyarısı yanlış çalışır.
- Paket kuruma verilmeyecekse yerel etiket silinir: `git tag -d yayin/<ad>`.
- Test robotunun sonucu pakete `--robot <klasör>` ile girer; Sistem Merkezi > Testler ekranı kurulu sürümün denemelerini buradan
  gösterir. Önce o commit'te koşan "test-gecesi" işinin çıktıları indirilir (tur başına bir `kosu-<tur>` klasörü):
  `gh run download <koşu no> --repo <sahip>/<depo> --dir <klasör>`. Pakete yalnız sayılar ve düşen adımların adları girer (`robot-sonucu.json`);
  verilmezse paket yine yapılır, ekran "bu sürüm için robot sonucu yok" yazar.

## Kurulum (sunucuda bir kez)

1. `.env`'e üç değer (ilk kurulum klasöründe; ayarların tek kaynağı budur, sürüm klasörlerine her açılışta kopyalanır):
   ```
   TMIV2_GUNCELLEME_DIZINI=D:\TMIV2-GUNCELLEME
   TMIV2_GUNCELLEME_ANAHTARI=<npm run paket -- anahtar-uret çıktısındaki ortak anahtar>
   TMIV2_YEDEK_DIZINI=E:\TMIV2-YEDEK
   ```
   Yedek klasörü yoksa güncelleme yapılmaz. Güncelleme öncesi yedek de şifrelidir: `.env`'de `TMIV2_YEDEK_ANAHTARI` olmalı
   (kurulum/yedek.md, Kurulum 2); yoksa yedek alınamaz ve güncelleme yapılmaz. pg_dump tam yolla bulunduysa (`TMIV2_PG_DUMP` ya da Windows kurulum klasörü,
   kurulum/yedek.md) `pg_restore` ve `psql` aynı klasörden alınır.
   Geri yükleme göç kullanıcısıyla yapılır (`TMIV2_PG_GOC_USER`, `TMIV2_PG_GOC_PASSWORD`); bu değerler sunucu sürecine geçmez.
2. Sunucuyu `npm run baslat` ile açın. Güncelleme klasörü ve anahtar tanımlıysa güncelleyici açılır ve şunu yazar:
   `Güncelleyici: <klasör> açılıyor (<commit>)`. Tanımlı değilse eski davranış sürer (derle, aç).
3. Güncelleyici açıkken Güncelleme sekmesinde "Uygula" açılır. `npm run sunucu` ile açılan sunucuda "Uygula" kapalıdır.
   Bekçiyle, başlangıç betiğiyle ya da Görev Zamanlayıcı ile açılan güncelleyici de "Uygula"yı yapar (kurulum/servis.md): npm'i
   önce `npm run` ortamında, yoksa Node'un yanında arar (Windows: `<nodejs>\node_modules\npm`; Linux: `<önek>/lib/node_modules/npm`).
   İkisinde de yoksa "Uygula" doğrulama adımında "npm bulunamadı" ile durur, veritabanı değişmez.

## Eski sürümler

Her kurulan sürüm `surumler/<commit>` klasöründe kalır (bağımlılıklarıyla birkaç yüz MB). Sistem Ayarları > Güncelleme'de
"Kurulu sürümler" kartı ve "Yüklenen paketler" tablosu satır başına "Sil" gösterir. Çalışan sürümün klasörü, bekleyen ya da
şu an uygulanan sürüm silinmez; çalışan sürümün paket dosyası silinebilir (kurulumda okunmaz). Güncelleyici isteği aldığında
uygulama bitene kadar `uygulaniyor.json` yazar; ekran o sürede kurulan sürümü "Kuruluyor" gösterir.

## Uygulama yarıda kesilirse

Güncelleyici `uygulaniyor.json`'un zamanını dakikada bir yeniler; bekçi (kurulum/servis.md) işaret 5 dakikadan eskiyse
güncelleyiciyi ölmüş sayar ve olağan yoklamaya döner. Uzun süren göç işareti eskitmez. Güncelleyici her adımdan önce adımı,
eski sürümü ve alınan yedeğin yolunu `uygulama-durumu.json`'a yazar; uygulama bitince dosya silinir. Açılışta dosya duruyorsa
önceki uygulama yarıda kesilmiştir (elektrik kesintisi, bekçinin kapatması):
- Göçten önce kaldıysa veritabanı değişmemiştir: eski sürüm açılır, sonuç "Başarısız".
- Göçte ya da yeni sürümün açılışında kaldıysa alınan yedek geri yüklenir, eski sürüm açılır, sonuç "Geri alındı".
- Yedek geri yüklenemezse (ya da dosya okunamazsa) sunucu açılmaz; bekçi her yeniden açışta aynı iletiyi günlüğe yazar. Yedek
  elle geri yüklenir (kurulum/yedek.md "Geri yükleme"), sonra `uygulama-durumu.json` silinir. Yeni sürüm yarım şemayla açılmasın
  diye `calisan.json` eski sürüme döndürülmüştür.
Sonuç Güncelleme sekmesinde "Son uygulama" ve "Uygulama geçmişi"nde görünür.

## Sınırlar

- Sunucu internete çıkmaz. Paket, lock dosyasındaki bütün npm paketlerini (yalnız sunucunun işletim sistemi ve işlemcisi için)
  `.npm-onbellek` klasöründe taşır; imza bunları da kapsar ve npm her tarball'ı lock'taki bütünlük değeriyle denetler. Lock
  dosyası değişse de kurulum için ağ gerekmez. Önbellek taşımayan eski bir paket "Başarısız" olur, sistem değişmez.
- Paket, paketi hazırlayan makinede `npm run paket` ile yapılır; o makinenin npm kayıt adresine erişmesi gerekir. Sunucu
  Windows x64 değilse `--platform` verilir (ör. `--platform linux-x64`); yanlış platformla yapılan paket hazırlıkta bozulur.
- `@playwright/test` (yalnız ekran testleri) sunucuya kurulmaz: paketteki `package.json` ve lock'tan çıkarılır. Sunucuda
  `npm run ekran` çalışmaz; ekran testleri geliştirme makinesinde ve CI'da koşar.
- Paket boyutu çoğunu npm önbelleği tutar: 2026-10-16'da Windows x64 için 143 MB (önbellek 118 MB, 662 npm paketi).
  Yükleme sınırı 300 MB'tır (`AZAMI_GUNCELLEME`, `paylasilan/sozlesme/ayarlar.ts`); aşan paketi `paket-yap` yazmaz, ekran da
  yüklemeyi reddeder. Sınırı değiştirmek kod ve karar ister.
- Kurulum sırasında paket bellekte açılır; sunucuda paket boyutunun birkaç katı boş bellek gerekir (doğrulanmadı, ölçülmedi).
- İlk kurulumun sürümü kökteki `surum.json`'dan (paket yazar), yoksa git'ten okunur; ikisi de yoksa bilinmez.
- İlk kurulum git ağacıysa güncelleyici, kurduğu sürümü (`calisan.json`) ağaçtaki koddan önce açar. Ağacı git ile güncelleyip
  o kodu açmak için `calisan.json` silinir.
- Güncelleyicinin kendi kodu (yedek, göç, geri alma) ilk kurulum klasöründendir; bu koddaki değişiklik ancak ilk kurulum güncellenince gelir.
  Paket kurulduktan sonraki adımlar (bugün Logo yardımcısını yenileme) ise yeni sürüm klasöründeki `araclar/paket-sonrasi.ts`'den, ayrı
  süreçle koşar (4110): bu adımlardaki düzeltme paketle gelir. Dosyayı taşımayan eski pakette adımlar güncelleyicinin kendi kodundan koşar.
  Ayrı süreç 15 dakikada bitmezse durdurulur; hiçbir hata paketi geri aldırmaz, günlüğe yazılır. Bu ayrım, ilk kurulum klasörü 4110'u
  taşıyan bir sürümle bir kez yenilendikten sonra geçerlidir.
- Logo yardımcısı için ilk kurulumun yenilenmesi şart değildir (4148): yeni sürüm ilk açıldığında kendi kodundan yardımcıyı yeniler; tek
  önkoşul `.env`'deki iki değişken ve gösterge (kurulum/logo-yardimcisi.md "Açılış yenilemesi"). İlk kurulumun yenilenmesi yedek, göç ve
  geri alma düzeltmeleri için yine önerilir. Sonuç güncelleme klasöründeki `logo-yardimci-yenileme.log`'da ve Logo yönetimi ekranındadır.
- Kesinti süresi: durdurmadan sağlık cevabına kadar (yedek ve göç süresi). Bu ortamda, neredeyse boş veritabanıyla birkaç saniyeydi;
  dolu veritabanında yedek süresi kadar uzar.

## İnternetsiz kanala ilk geçiş (bir kez, elle)

Sunucudaki güncelleyici ilk kurulum klasörünün kodudur; o kod eski olduğu sürece paketi `--prefer-offline` ile kurmaya çalışır
ve lock değişmişse internet arar. İlk kurulum klasörü bir kez elle yenilenir, sonraki paketler ekrandan uygulanır.
Yönetici yetkisi gerekmez; komutlar sunucuyu açan kullanıcıyla koşulur.

Paketi hazırlayan (internetli) bilgisayarda:
1. Depoyu son Windows yeşili commit'e alın (belgeler/ci/kapsam.md): `git fetch --tags origin`, etiketi
   `git describe --tags --abbrev=0 --first-parent --match "windows-yesil/*" origin/main` ile bulun,
   `git checkout <etiket>`, sonra `npm.cmd ci`. Etiketsiz commit'ten paket çıkmaz.
2. Paketi ve açık klasörünü üretin (klasör yok ya da boş olmalı):
   `npm.cmd run paket -- --anahtar <gizli.pem> --cikti D:\aktar\<sürüm>.tmip --klasor D:\aktar\tmiv2-<sürüm>`
   Çıktıda `npm: ... paket (win32-x64)` ve `Yük açıldı: ...` satırları görünür.
3. `D:\aktar\tmiv2-<sürüm>` klasörünü sunucuya taşıyın (ör. `D:\TMIV2\tmiv2-<sürüm>`). `.tmip` dosyası bu geçişte gerekmez.

Sunucuda:
Yeni klasör çalışan sürümle aynı yayın ya da ondan yeni olmalı: daha eski bir yayın, 8. adımdan sonra eski kodu yeni şemayla açar.
Sunucuyu Görev Zamanlayıcı'daki "TMIV2 Bekci" görevi açıyorsa 6. adımda Ctrl+C yetmez (bekçi yeniden açar): görevi durdurup devre dışı
bırakın, 9. adımda görevin (ya da çağırdığı betiğin) yolunu yeni klasöre çevirip yeniden etkinleştirin.
4. Eski ilk kurulum klasöründeki `.env`'i yeni klasöre kopyalayın.
5. Yeni klasörde bağımlılıkları paketin önbelleğinden kurun; internete çıkılmaz:
   `npm.cmd ci --offline --cache .npm-onbellek --no-audit --no-fund`
   Son satır `added ... packages` olmalı. Hata verirse eski sistem değişmemiştir; durun.
6. Sunucuyu kapatın (`npm.cmd run baslat` penceresinde Ctrl+C).
7. Yeni klasörde: `npm.cmd run yedek`, sonra `npm.cmd run goc`.
8. Güncelleme klasöründeki `calisan.json`'u silin (yoksa güncelleyici eski kurulu sürümü açar). Yeni klasör `calisan.json`'daki sürümle
   aynı yayınsa silmeyin: güncelleyici zaten kurulu aynı sürümü açar, göç yoktur.
9. Yeni klasörde `npm.cmd run baslat`. Beklenen satır: `Güncelleyici: D:\TMIV2\tmiv2-<sürüm> açılıyor (<commit>).`
   Giriş ekranı ve Sağlık paketin sürüm adını gösterir. `commit bilinmiyor` yazıyorsa klasörde `surum.json` yoktur (eski paket).
   Bu klasör artık ilk kurulum klasörüdür; Windows'ta başlatma kısayolu ya da zamanlanmış görev varsa yolu buna çevrilir.
10. Uygulamada Sistem Ayarları > Güncelleme açılır. Eski ilk kurulum klasörü, yeni sürüm bir gün sorunsuz çalışınca silinebilir;
    geri dönmek için 6. adımdan önceki duruma: yeni klasörü kapatın, yedeği geri yükleyin (kurulum/yedek.md), eski klasörde
    `npm.cmd run baslat`.

`.npm-onbellek` klasörü bu adımlardan sonra silinebilir. Bu adımlar Windows'ta denenmedi; Linux'ta 5. adım internetsiz ağda
denendi (aşağıda).

## Deneme kaydı (2026-10-16, Linux, PostgreSQL 16, internetsiz ağ)

Güncelleyici ve sunucu ağ erişimi olmayan bir ağ ad alanında (`unshare -n`, yalnız yerel döngü) açıldı; npm kayıt adresi
çözülemiyordu. Lock dosyasına yeni bir npm paketi ekleyen B paketi (`--platform linux-x64`, 156 MB, 664 npm paketi) sunucunun
yükleme koduyla yüklendi ve uygulandı.
- `npm ci --offline` paketteki önbellekten 618 paketi 11 saniyede kurdu; yeni paket kuruldu, `@playwright/test`, `playwright`
  ve `.npm-onbellek` sürüm klasöründe yoktu. Yedek alındı, sonuç "kuruldu", sağlık ucu cevap verdi.
- `--klasor` ile açılan klasörde 5. adımdaki komut aynı ağda 618 paketi kurdu.
- Sürüm klasöründeki esbuild kurulum betikleri (`install.js`) internetsiz ağda hatasız bitti.

## Deneme kaydı (2026-10-14, Linux, PostgreSQL 16)

Güncelleyici bir git ağacından açıldı. İki paket yüklendi.
- Ekranda görünür bir metin değişikliği taşıyan B paketi: 2119 dosya açıldı, `npm ci` 18 saniye sürdü, yedek alındı, sonuç
  "kuruldu". Sunucu ve önizleme yeni klasörden açıldı, yeni metin derlenmiş pakette vardı.
- B üstüne iki göç ekleyen C paketi: birinci göç tablo açar, ikincisi `SELECT 1/0` ile bozulur. Sonuç "geri alındı, goc".
  Açılan tablo yoktu, göç kaydı 196'ya döndü, kişi tablosu yerindeydi, B yeniden açıldı ve sağlık 200 döndü.
- Ctrl+C sunucuyu ve önizlemeyi kapattı, `guncelleyici.json` silindi. Yeniden açılışta kurulu sürüm (B) açıldı.

Windows'ta denenmedi.
