# Test robotu

ADR 0019. Rol senaryolarını gün döngüsüyle, aynı anda koşturur; sonucu depo dışındaki koşu klasörüne yazar. Canlıda koşmaz.

## Koşmak
1. Boş test veritabanı (`TMIV2_PG_DATABASE`, adı `tmiv2_<ek>`; `tmiv2` reddedilir), `TMIV2_ORTAM=gelistirme` ya da `test`.
2. `npm run goc`, `npm run ekran:hazirla`, `npm run derle:istemci`.
3. `npm run robot`. Koşu klasörü ekrana yazılır.
4. `node ekran-testleri/benzetim/rapor.ts <sonuç kökü ya da koşu klasörü>`: her türün son koşusunun tablosu. Biri yeşil değilse çıkış kodu 1. Hata çıktısına panonun okuduğu iki tek satır basar: `tur-ozeti` ve istek kaydı varsa `tur-kapsami` (`tur-ozeti.ts`).

Her gece ana dalda bütün turlar, ana dala giren her paketten sonra kısa tur (tıklayan operatörün altı senaryosu ve anlatımlı gösterimlerin adımları) kendiliğinden koşar
(`.github/workflows/test-gecesi.yml`); GitHub'da "Run workflow" ile tur seçilerek elle de başlar. Hiçbiri birleştirmeyi durdurmaz.
Gösterimlerin sonucu `gosterim-…` klasörüne yazılır (`tiklama/gosterim-raporcusu.ts`): düşen adım ve nedeni raporda, panoda kısa turun özetinde görünür.
Turlar ayrı veritabanında yan yana koşar: robot, tıklayan operatör (`tiklama/`), hata yapan insan ve sayfa yerleşimi
(`tiklama-hata/`), telefon ve tablet (`telefon/`), zorlama ve denetçinin sınavı (`zorlama/`). Yerleşim ölçüsü şunları görmez: kabında kesilen düğme, ortası açık yarı örtülü
düğme, yazı üstüne yazı, açık pencerenin kendi taşması.

Zorlama rastgele iş dizilerini, yarıda kesilen ve aynı anda gelen komutları dener; hata veren diziyi kısaltıp koşu klasörüne yazar. Yinelemek için
`node ekran-testleri/benzetim/zorlama/zorla.ts dizi <tohum>`. Her diziyi veritabanının kopyasında koşar; yerelde `TMIV2_ROBOT_VT_KURUCU_PAROLASI` ister.
Sevk dizileri işi bitmiş fabrikadan başlar, sevk sürerken siparişi değiştirir; yinelemesi `dizi sevk-<tohum>`.
Alış dizileri malı beklenen siparişlerle başlar: eksik ve fazla gelen mal, giriş kontrolü, ret ve iade; yinelemesi `dizi alis-<tohum>`.
Lotlu diziler üretimi "Üretim lotu akışı" açıkken yürütür, malzemeyi önce depodan verir: `node ekran-testleri/benzetim/zorlama/zorla.ts lot`; yinelemesi `dizi lot-<tohum>`. Aynı komut önce kesinti ve iki yol denemelerini malzemesi işe verilmiş, ayarı açık fabrikada koşar.
Aynı veritabanı kümesinde aynı anda tek zorlama koşusu olur: kopyaların adı sabittir, ikinci koşu birincininkini siler.

Plan karşılaştırması 24 rastgele planı Kokpit'te ve canlıda dizip saatlerini karşılaştırır: `node ekran-testleri/benzetim/plan-esitligi.ts [plan no]`.

SmartES ve Logo senaryoları kendi taklidini açar; `TMIV2_SMARTES_ADRESI`, `TMIV2_LOGO_KOPRU_ADRESI` ve `TMIV2_LOGO_KOPRU_ANAHTARI` tanımlı
değilse `denenmedi` yazarlar.

Aynı veritabanında ikinci koşuya başka tohum verin: aynı tohum aynı kodları üretir ve kayıtlar çakışır.

`.env` varsa bütün ayarlar (robotunkiler de) yalnız ondan okunur, yoksa süreç ortamından.

Ayarlar: `TMIV2_ROBOT_SONUC` (koşu klasörlerinin kökü, depo dışı), `TMIV2_ROBOT_TOHUM`, `TMIV2_ROBOT_GUN` (varsayılan 22),
`TMIV2_ROBOT_ESZAMANLI` (aynı anda iş, varsayılan 4), `TMIV2_ROBOT_SENARYO` (virgüllü ad süzgeci),
`TMIV2_ROBOT_LOT_AKISI` (`1`: robot ve tıklama turları "Üretim lotu akışı" ayarını açıp koşar; rapor lotla yürüyen iş sayısını ve lotun kaybolduğu yerleri yazar),
`TMIV2_ROBOT_MODEL` (`kapali` | `claude-kod` | `api`), `TMIV2_ROBOT_MODEL_UST_SINIR`, `TMIV2_ROBOT_MODEL_ADI`,
`TMIV2_ROBOT_MODEL_ANAHTARI` (yalnız `api`), `TMIV2_ROBOT_CLAUDE_KOMUTU` (varsayılan `claude`).

## Koşu klasörü (`sozlesme.ts`)
- `ozet.json`: koşu, gün, sayaç, model çağrısı; koşu sürerken güncellenir.
- `adimlar.jsonl`: her adım bir satır (gün, rol, senaryo, adım, sonuç, süre, istek, beklenen/gelen, ileti, ek).
- `yorum.md`: model açıksa koşu sonu yorumu. `ekler/`: ekran görüntüsü ve iz.

Sonuçlar: `gecti`, `dustu`, `ara-sira` (yan etkisiz adım ilk denemede düştü, ikincisinde geçti), `denenmedi` (denetlenecek
kayıt yoktu, kaydın yalnız bir bölümü okundu ya da akış bu adıma varmadan durdu; geçti sayılmaz), `baglanmamis` (Aşama 2'de bağlanacak; hata değil).

## Denetçi (`denetci/`)
Ekrana ve sunucu cevabına güvenmez: salt okunur kullanıcıyla veritabanından hesaplar. `kurallar/k<no>-<ad>.ts` dosyası bulunur, liste yoktur.
`an: 'her-adim'` olan kural her an tutar; `'durulunca'` olan yalnız işler bittikten sonra (koşu sonunda) bakılır. Denetlenecek kayıt
yoksa kural `denenmedi` yazılır; sorgu hata verirse `denetçi koşmadı`dır, ihlal sayılmaz.

`sunucu: true` olan kural çalışan sunucunun söylediği sayıyı (yalnız GET) denetçinin kendi SQL'iyle karşılaştırır; yalnız robot koşar, komut
satırındaki `kos.ts` onları "koşulmadı" diye yazar. Fark çıkarsa kısa beklemeden sonra bir kez daha okunur, iki okumada da duran fark ihlaldir.

`sinav.ts` ayrıca durum başına `cevap` alır: sunucunun örnek cevabını bozar, sunucu kuralları yalnız o durumlarda koşar.

`node ekran-testleri/benzetim/denetci/sinav.ts` denetçiyi sınar: elle hesaplanmış küçük atölyenin (`ornek-veri.ts`) tek yeri bozulur
(`sinav-durumlari.ts`); beklenen kural, satır ve sayı aynen çıkmalı, başka kural yanmamalıdır. Göç kullanıcısı ister, geçici tablolarda ve
geri alınan işlemde koşar; veritabanında iz bırakmaz. Yeni kural en az bir bozma ve bir yanlış alarm durumuyla gelir. Beklenen sayı koşu
çıktısından değil, karardan ya da elle hesaptan yazılır.

## Neyi denemedik (`kapsama.ts`)
Rapor, koşuda başarıyla (2xx) çağrılan uçları `npm run harita`nın listesiyle karşılaştırır: modül başına denenen okuma ve yazma ucu sayısı,
hiç dokunulmayan modüller ve başarıyla çağrılmamış yazma uçları. Koşuyu düşürmez; yeni senaryonun nereye yazılacağını gösterir.

## Senaryo yazmak
- `senaryolar/<ad>.ts`, `export default senaryo({ ad, roller, kopya, kos })`. Liste yoktur; dosya bulunur.
- Uçlar kara kutudur: yol ve gövde `npm run harita -- --modul <ad>` çıktısından okunur. SQL yazılmaz, sunucu kodu ithal edilmez.
- Veri `b.rastgele.kod('firma')` gibi BNZ- önekli üretilir; gerçek ad, parça no, firma yazılmaz.
- Yazma adımı yeniden denenmez; tekrarlanabilir olan yalnız okumadır.
- `Promise.all` ile yan yana koşan her kol `kolBaglami(b, '<kol>')` alır; ortak akış aynı tohumda başka koşu üretir.
- Bağlanmamış adım `b.baglanmamis(rol, ad, '<borç maddesi>')` ile işaretlenir.
- Sonu olan akış `sonAdim` ile son adımının adını verir; o adıma varılmazsa kalan `denenmedi` yazılır.
- Sınanacak kayıt yoksa `b.denenmedi(rol, ad, neden)`; sessizce dönülmez.
- Kural reddi (409, 422) eşzamanlılık sayılıp geçilmez: beklenen ret nedeni cevaptan ayrıca aranır.
