# CI kapsam süzgeci, ana dal gönderimi ve iptal (2640 c, 4339)

Kod: `araclar/ci-kapsam.sh` (karar), `.github/workflows/kontrol.yml` `kapsam` işi (fark), `araclar/ci-kapsam.test.ts` (eşleme denemesi).
Değişen dosya listesi `git diff --name-only --no-renames` ile alınır (taşımada eski ve yeni yol birlikte gelir); paket yoktur. Süzgeç `kapsam` işinin içindedir, `on.paths`'e taşınmaz:
dal koruması `kontrol` işini bekler, yol süzgeciyle hiç açılmayan koşu birleşmeyi kilitler.

Süzgeç yalnız üç ağır işi daraltır: `sunucu-test` (Windows işi de buna bağlı), `istemci-test`, `ekran`; dosya düzeyindeki
seçim aşağıdaki "Dosya seçimi ve parça planı" bölümündedir. `tip`, `denetim`, `lint`
ve `kontrol` her koşuda koşar.

## Eşleme (çekme isteği; yukarıdan aşağı ilk eşleşen satır geçerlidir)

| Değişen yol | sunucu | istemci | ekran |
|---|---|---|---|
| `CLAUDE.md`, `kurulum/*.md` (kural metni boyu testle denetlenir) | evet | - | - |
| `belgeler/`, `kurulum/` (geri kalan) | - | - | - |
| `paylasilan/`, `istemci/src/ortak/`, `sunucu/cekirdek/`, `package.json`, `package-lock.json`, `.github/`, `araclar/` | evet | evet | evet |
| `sunucu/gocler/` | evet | - | evet |
| `ekran-testleri/benzetim/` (test robotu, ADR 0019) | evet | - | - |
| `ekran-testleri/` (geri kalan) | - | - | evet |
| `sunucu/` (geri kalan) | evet | - | evet |
| `arkon/` | evet | evet | evet |
| `istemci/` (sunucunun ithal ettiği klasör) | evet | evet | evet |
| `istemci/` (geri kalan) | - | evet | evet |
| bilinmeyen klasör | evet | evet | evet |
| kökteki `.md` | - | - | - |
| kökteki başka dosya | evet | evet | evet |

Bir değişiklikteki satırların birleşimi koşar. Modül klasöründeki `.md` o klasörün satırına düşer, testleri koşturur.
"Sunucunun ithal ettiği klasör" listesi her koşuda koddan okunur: `sunucu`, `araclar` ve `paylasilan` altındaki `.ts`
dosyalarında `../istemci/src/...` ithali geçen her dosyanın klasörü. Elle liste tutulmaz.

## Dosya seçimi ve parça planı (3310 a)

Kod: `araclar/ci-plan.ts` (`kapsam` işinin `plan` adımı), denemesi `araclar/ci-plan.test.ts`. Yukarıdaki tablo hangi işin açılacağını
söyler; plan, açılan işin hangi dosyaları koşacağını ve kaç parçaya bölüneceğini söyler. Plan `ci-plan` eseri olarak yüklenir;
her parça kendi listesini (`ci-plan/<iş>-<parça>.txt`) indirir. Matris plandan gelir (`<iş>_matris`); seçilen dosya kalmayan iş atlanır.

- Çekme isteği: değişen dosyalardan ithal grafiğinde geriye yürünür (`araclar/etki.ts`, kablolama bağları dahil); yalnız ulaşılan
  sunucu ve istemci testleri koşar. Windows'ta bunların Windows kümesindeki kesişimi koşar. Ekran: değişen ekran testi, etkilenen
  modülün sayfasını açan test (`ac('/<modül>/...')`) ve modüle bağlanamayan test (sayfayı değişkenle açan, modül klasörü olmayan
  yolu açan) koşar. Grafiğin bilmediği değişiklik (paket, yapılandırma, `arkon/`), ekranın ortak dosyası ya da modül dışı istemci
  dosyası etkilenirse ilgili işte bütün dosyalar koşar.
- `.js` betiği (`sunucu/`, `istemci/`, `paylasilan/`, `arkon/` altında; plan motoru gibi dosya okunarak birleştirilen): her iş bütün
  dosyalarını koşar, çünkü okuyanı ithal grafiğinde görünmez. `arkon/` değişikliği de öyle: Arkon testleri `arkon/web/src`
  dosyalarını değişkenle kurulan yoldan ithal eder.
- Göç (`sunucu/gocler/`) bütün şemayı değiştirir: bütün sunucu ve Windows testleri koşar (kısıt listesi gibi şema çapındaki
  denetimler göçü adıyla anmaz). Her sunucu testine `--import` ile giren ön yüklemeye (`araclar/ortam-yukle-goc.ts`,
  `araclar/kablolama-yukle.ts` ve ithal ettikleri; `sunucu/kablolama.ts` üzerinden geçen yol sayılmaz, onu kablolama bağları taşır)
  ulaşan değişiklikte de bütün sunucu ve Windows testleri koşar. Grafikte olmayan başka değişen dosya (kural metni gibi) onu yoluyla
  ya da adıyla anan testi seçer; klasörü `new URL('./<klasör>/', import.meta.url)` ile tarayan test o klasördeki her değişiklikte seçilir.
- Görmediği bağlar: uç üzerinden HTTP çağrısı, SQL ile başka tabloya bakış, dizgeyle kurulan ithal. Bunların kırığı çekme isteğinde
  değil sonraki tam koşuda görünür; canlı paket yalnız `windows-yesil` etiketli commit'ten çıktığı için canlıya geçmez.
- Tam koşu (üç saatlik dilimin ilk birleşmesi, zamanlı ve elle koşu): her dosya koşar. Öteki ana dal gönderimlerinde yalnız Windows işinin
  bütün dosyaları koşar (aşağıda).
- Bölme: ölçülmüş dosya süresiyle, en uzun dosya en hafif parçaya (LPT); eşitlikte ad sırası, plan her makinede aynıdır. Süreler
  ana daldaki koşularda ölçülür (sunucu ve Windows: `araclar/test-rapor-github.ts`, dosya sürecinin tamamı: açılış, ithal, üst düzey
  bekleme dahil; ekran: playwright json raporu; tam olmayan gönderimde yalnız Windows, tam koşuda hepsi) ve `sureler`
  işi önbelleğe (`ci-sureler-<koşu>`) yazar; plan en yenisini alır. Ölçüsü olmayan dosya bilinenlerin ortancasıdır; hiç ölçü yoksa
  sayıyla bölünür. İstemci süresi ölçülmez (iş kısa), sayıyla bölünür. Parça sayısının üst sınırı `PARCA`'dadır.

## Daraltılmayan durumlar

- Tam koşu (4339): her iş bütün dosyalarıyla koşar, yalnız belge değişse de. Tam küme son tam koşudan bu yana birleşen her şeyi taşır.
  - Üç saatte bir (5102), gönderimde: birleşme commit'i ile ilk ebeveyni (önceki ana dal ucu) farklı üç saatlik UTC dilimindeyse (`kapsam` çıktısı
    `tam=true`). Karar commit zamanlarından verilir; yeniden koşu aynı kararı verir.
  - Zamanlı koşu (`schedule`, dakika 17) yalnız yedektir: bu depoda zamanlı tetikler 8-11 saat gecikiyor (09.12: günlük 03:17
    akışı 12:05-14:36'da, haftalık 05:00 taraması 13:18-16:36'da başladı; saatlik akış ilk iki saatte hiç başlamadı). Birleşme
    durunca ucu sonradan dener; uç zaten `windows-yesil` etiketliyse ağır işler (Windows dahil) atlanır; etiket listesi okunamazsa
    `kapsam` düşer.
  - Elle koşu (`workflow_dispatch`): her zaman tam. Güncelleme penceresi günü uç etiketsizse kullanılır.
- Boş fark: her iş koşar.

## Ana dal gönderimi ve iptal (4339; 3045 a ve 4134 a'nın yerine)

- Çekme isteği: koşunun tamamı iptal edilir. `concurrency.group` ref'tir; `cancel-in-progress` yalnız `pull_request` olayında açıktır.
- Ana dal: hiçbir koşu ve hiçbir iş iptal edilmez. Grup olay ve commit sha'sıdır: zamanlı koşu aynı commit'in gönderim koşusunu
  beklemez. İş düzeyinde iptal grubu yoktur.
- Ana dal gönderimi (her birleşme): `kapsam`, `tip`, `denetim` (göç damgası dahil), `lint`, `windows` (bütün Windows kümesi),
  `windows-butunluk` ve `kontrol`. Linux'taki ağır işler (`istemci-test`, `sunucu-test`, `ekran`) yalnız üç saatlik dilimin ilk
  birleşmesinde koşar; ötekilerde koşmazlar: birleşmeden hemen sonra
  sıradaki trenin çekme isteğiyle aynı koşucuları (aynı anda en çok 40 iş) paylaşıp onu ~11 dk bekletiyorlardı (09.12 ölçümü).
  Birleşen ağaç çekme isteğinde, güncel ana dalın üstünde (dal koruması strict) daraltılmış seçimle zaten koşmuştur.
- "Bitti": birleşme commit'inin gönderim koşusu (`kontrol`) yeşil. Canlı paket ise `windows-yesil` etiketli commit'ten çıkar.
- `windows` (3018 a) en çok altı parçalıdır ve iptal edilmez: her ana dal commit'inin kendi Windows sonucu vardır. Dosyalar plandan gelir; her parça node'a verdiği dosya listesini günlüğe yazar ve yalnız testleri yeşil bitince yükler; `windows-butunluk` her parçanın listesini arar, birleşimini planla, ana dalda ayrıca aynı desenlerin bulduğu tam kümeyle karşılaştırır (eksik, fazla ya da iki parçada koşan dosya kırmızı). Etiket `windows-butunluk` yeşilken konur. Kırmızı Windows'ta bozan birleşme, son yeşilden sonraki ilk kırmızı koşunun commit'idir; aynı kırmızı parçayı yerelde koşmak için o parçanın günlüğündeki dosya listesi kullanılır.
- Ağır işi elle iptal edilen koşuda `kontrol` kırmızıdır; tam küme için elle koşu başlatılır.
- Bedel: daraltılmış seçimin görmediği bir kırılma (yukarıda "Görmediği bağlar") sonraki tam koşuda (en geç bir sonraki üç saatlik dilimin ilk birleşmesinde) görünür; bozan birleşme son
  tam yeşilden bu yana birleşenlerin arasındadır, tek commit'e inmez. Eski bir commit'i denemek için elle koşu kullanılır.

## Windows yeşili etiketi (2964)

- Ana dalda tam kümenin koştuğu koşuda (üç saatlik dilimin ilk birleşmesi, zamanlı ya da elle; 4339) `windows`, `windows-butunluk` ve `kontrol` işleri yeşil biterse `windows-yesil` işi o commit'e kalıcı etiket koyar: `windows-yesil/<commit zamanı UTC, YYYYAAGG-SSDD>-<sha ilk 8>`. Etiket açıklamasında koşunun bağlantısı vardır.
- İptal edilen ya da kırmızı koşuda iş atlanır, etiket konmaz. Etiketi olmayan commit "tam küme o commit'te koşmadı, kırmızı bitti ya da iptal edildi" demektir; zamanlı ve elle koşu yalnız ana dalın ucunu dener.
- Etiket commit başına ayrıdır ve taşınmaz: zorla gönderme ya da silme yoktur. Aynı commit'in yeniden koşusu ikinci etiket açmaz.
- Son Windows yeşili: `git fetch --tags && git describe --tags --abbrev=0 --first-parent --match 'windows-yesil/*' origin/main`. Hepsi: `git tag -l 'windows-yesil/*'` (ad sırası zaman sırasıdır). Canlı ve güncelleme paketi yalnız etiketli commit'ten çıkar.
- Dosyanın üst düzey yetkisi yalnız okumadır (`contents: read`, `pull-requests: read`); yazma (`contents: write`) yalnız bu iştedir.
