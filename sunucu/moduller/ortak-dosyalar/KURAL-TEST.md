# Kural -> test: ortak-dosyalar

`ortak-dosyalar.test.ts` gerçek PostgreSQL ve gerçek giriş; `kurallar.test.ts` saf; `istemci/src/moduller/ortak-dosyalar/OrtakDosyalar.test.tsx` ekran.
Test adları başlığın başıdır.

| Kural | İzinli test | Reddedilen test |
|---|---|---|
| OD-1 Düzeyler sıralı | `kurallar.test.ts` `OD-1` | aynı test: alttaki üsttekini içermez |
| OD-2 Miras: en yakın özel üstün satırları | `OD-2 miras ...`, `OD-2/5 ...` | `OD-2 kopuk ya da döngülü zincir ...` |
| OD-3 Düzey rollerin en yükseği; yönetici her yerde yonetir | `OD-3 ...` | aynı test: rolsüz `yok` |
| OD-4 Bilinmeyen klasör `yok` | - | `OD-4 ...` |
| OD-5 Görünmez klasör listede yok, doğrudan istek 404 | `OD-2/5 ...` | aynı test: 404; `kurallar.test.ts` `OD-5` |
| OD-6 Ad anahtarı tr-TR, harf duyarsız | `OD-6 ...` | `OD-10 ...` (aynı ad 409) |
| OD-7 Tür sınırı ve yükleyen bağlar | `OD-11 ...` (PDF), `OD-7 CAD türleri ...` (STEP, STP, IGS, STL, DXF) | `OD-7 ...` (GLB 400, başkasının içeriği 400; STEP içerik .dxf adla 400) |
| OD-8 Sayfa işlemi şart | - | `OD-8 ...` (403) |
| OD-9 Kökü yalnız yönetici açar | `OD-9 ...` | aynı test: 403 |
| OD-10 Alt klasör yonetir ister | `OD-10 ...` | aynı test: ekler 403, aynı ad 409, `/` 400 |
| OD-11 Yükleme ekler ister; aynı ad yeni sürüm; eski sürüm iner | `OD-11 ...` | aynı test: gorur 403, başka klasör yolu 404 |
| OD-12 Arşiv yonetir; arşivde indirme yok; geri alma | `OD-12 ...` | aynı test: ekler 403, ikinci arşiv 409, çakışan geri alma 409 |
| OD-13 Yetki sekmesi yalnız `yetki-ver` | `OD-13 ...` (yönetici okur) | aynı test: 403, yönetici satırı 400, köke miras 400, eski sürüm 409 |
| OD-14 Yetki değişikliği hemen geçer | `OD-14 ...` | aynı test: özel yetkiyle gizlenen klasör 404 |
| OD-15 Son eklenenler yalnız görünenler | `OD-15 ...` | aynı test: gizli klasörün dosyası yok |
| OD-16 Geçmiş ve denetim izi | `OD-16 ...` | - |
| OD-17 Sayfa operatör dışındaki bütün rollere (kararlar 2067-3 b, 5357 a), yetki-ver yalnız yönetici | `OD-17 ...` | göç satırı silinirse kırmızı |
| OD-18 Dosya adının uzantısı içerikten bulunan türle uyuşur (`.bat` adlı metin, `.exe` adlı PDF reddedilir) | `OD-18 ...` | aynı test: uzantısız ad 400, ret sonrası kayıt kalmaz |

## Kayda bağlı klasörler (kart 3288; ADR 0030 eki)
`kayit-klasorleri.test.ts` gerçek PostgreSQL ve gerçek giriş; `kurallar.test.ts` saf; `istemci/.../KayitKlasorleri.test.tsx` ekran.

| Kural | İzinli test | Reddedilen test |
|---|---|---|
| KK-1 Sistem adı kayıttan; ayırıcı tireye, 120'de kesilir; ad kaydı izler | `KK-1 ...`, `kurallar.test.ts` `KK-1` | aynı test: ad çakışması hata listesine |
| KK-2/3/4 Firma, sipariş, proje adları ve yerleri; şablon alt klasörleri; eşgüçlü | `KK-2/3/4 ...` | aynı test: ikinci çağrı satır açmaz |
| KK-5 Yükleme adı önerisi | `KK-5 ...`, `kurallar.test.ts` `KK-5`, ekran "ad önerisi" | - |
| KK-6 Şablon adları tekil; yalnız sonra açılana | `KK-6 ...` | aynı test: tekrar 400, yetkisiz 403 |
| KK-7 Arşivdeki klasör ve altı görünmez | `KK-7 ...`, `kurallar.test.ts` `KK-7` | aynı test: 404 |
| KK-8 Kural reddi kaydı durdurmaz; satır aynı işlemde; iç içe ara nokta | `KK-8 ...` (üç test) | dış ret iç açmayı geri alır |
| KK-9 Kök yalnız yetki-ver, bir kez; aynı adlı kökte durur; düzeyler 2067-5 a | `KK-9 ...` | aynı test: 403, 409 |
| KK-10 Kayıt bağlantısı görünürlüğe bağlı | `KK-10 ...` | aynı test: 404 |
| KK-11 Toplu komut: sayı, grup, eşgüçlü, toplu iş arşivi | `KK-11 ...`, ekran "gruplar halinde" | aynı test: sayı değişince 409, yetkisiz 403 |
| KK-12 Toplu komutta gösterilen sayı açılacak sayıdır: kök yokken düşen kayıt sayılır ve açılır; kök açıkken açılamayan ikisinde de yoktur (4972) | `KK-12 ...`, `kayit-baglari.test.ts` `KB-4` | aynı test: 205 açılamayan kayıt sayıya girmez, komut biter |
| KK-13 Kök açıkken açılamayan sipariş ve proje de sayılmaz; kök öncesi düşen kayıt yeniden açılamazsa bir kez denenir; 100 üstü gruplara bölünür (4972) | `KK-13 ...` | aynı test: proje farkı 409 |
| KK-14 Açılamayan klasörlerde aynı nedenli kayıtlar tek satırdır; "Hepsini yeniden dene" yalnız o grubu dener, açılanı ve kalanı sayar (4974) | istemci `KayitKlasorleri.test.tsx` `KK-14 ...` | neden kayıt başına yinelenir ya da öteki grup da denenir |
| KK-15 Klasör görünümünde arama kutusu "Bu klasörde ara" der; aramayı kullanmayan Arşiv'de kutu yoktur (4974) | istemci `KayitKlasorleri.test.tsx` `KK-15 ...` | kutu bütün dosyalarda arıyor sanılır |
| KB-1..4 Kayıt olayı klasörü aynı işlemde açar; firma, sipariş ve proje adını izler; iki yönlü firmaya açar, tedarikçiye açmaz; iptalde arşiv; toplu komut klasörsüz sipariş ve projeyi sayar ve açar (3288-2) | `kayit-baglari.test.ts` `KB-1..4` | Bildirimi kaldır (proje değişti, sipariş güncelle), `ikisi`yi müşteri sayma, toplu kaynaktan sipariş ya da projeyi çıkar: her biri 1 kırmızı |
| Kayıt ekranında "Klasör" bağlantısı; `?klasor=` klasörü seçer | `KayitKlasorleri.test.tsx` "Klasör bağlantısı" | 404'te bağlantı çizilir |

## Kart 3443
| Kural | Test | Kırmızı denemesi |
|---|---|---|
| OD-30 Müşteri yalnız müşteri ya da ikisi; proje seçilen müşterinin; müşteri boşsa projeninki; yeni sürüm değiştirmez; süzgeç | `kalici-silme.test.ts` `OD-30` (saf, yükleme, seçici), ekran "tek dosyada", "müşteri değişince" | tedarikçi 400, başka müşterinin projesi 400 |
| OD-31 Kayda bağlı klasörde seçim klasörden | `OD-31`, `KayitKlasorleri.test.tsx` "tek dosyada", "birden çok dosya" | gönderilen değer yok sayılır |
| OD-32 Yazılan ad dosya adıyla aynı (Türkçe harf duyarsız, kenar boşluğu sayılmaz) | `OD-32`, `OD-34`, ekran "Kalıcı sil" | yanlış ad 400 |
| OD-33 Kendi isteği onaylanmaz; yalnız isteyen geri çeker | `OD-32/33`, `OD-36` | 403 |
| OD-34 Yalnız arşivde, Yönetir; sürümler ve bağlar kalkar; defter, denetim eki, Geçmiş kalır | `OD-34` | etkin dosya 409, Görür 403, görünmeyen 404, eski sürüm 409 |
| OD-35 Paylaşılan içerik başka bağda kalır | `OD-35` | - |
| OD-36 Dört göz: doğrudan silme 409; istek, onay, ret, geri çekme | `OD-36`, ekran "dört göz açık" | ikinci açık istek 409 |
| OD-37 Geri alma isteği düşürür; ayar kapanınca açık istek sürer | `OD-37` | - |
| OD-38 Veritabanı kısıtları (tek açık istek, dört gözde isteyen onaylayamaz) | `OD-38` | kısıt ihlali |
| AD-1 Aynı dosya uyarısı (3468-1): aynı içeriğin görünen klasördeki ve okunabilen çizimdeki yerleri; görünmeyen klasör yok | `ayni-dosya.test.ts` `AD-1` | görünmeyen klasördeki kopya ne satırla ne sayıyla |
| AD-2 Çizim yeri yalnız çizim okuyana, klasör yeri yalnız sayfası olana; uçlar 403 | `AD-2` | iki uç 403 |
| AD-3/4/5 Bilinmeyen içerik boş; uyarı yüklemeyi engellemez; arşivdeki dosya yok, arşivdeki belge "Arşivde" | `AD-3`, `AD-4`, `AD-5`; ekran `aynı dosya uyarısı (3468-1)` | bozuk özet 400 |
| OD-39 Seçici eki (3571): başka modül kişinin kendi düzeyiyle okur; görünmeyen klasör, arşivdeki dosya, olmayan sürüm ve sayfa işlemi olmayan kişi null; dar klasör (yönetici olmayan bir rol göremiyor) işaretli | `ortak-dosyalar.test.ts` `OD-39` | görünmeyen klasördeki dosya null; her rolün gördüğü klasör dar değil |
| OD-39b Kayıt klasörü seçicisi (3829 dilim 4b): kayda bağlı klasör ve görünür, arşivde olmayan alt klasörlerinin etkin dosyaları kişinin düzeyiyle; görmediği alt klasör adıyla da dönmez; klasör yoksa ya da görmüyorsa null | `siparisler/rfq-belgeleri.test.ts` `SIP-RFQ-11`, `SIP-RFQ-12` | CAM RFQ klasörünü görür, Anlaşmalar'ı görmez |
| OD-40 Müşteri ve projeyi, projeleri okuyabilen seçer (5357): iki seçim ucu ve serbest klasöre yükleme; yetki kimlik okunmadan denetlenir | `secim-yetkisi.test.ts` (23 rol, iki rollü kişi, özel rol, yükleme, kayda bağlı klasör); ekran `KaliciSilme.test.tsx` "projeleri okuyamayan" | 403, kimlik ne olursa olsun aynı ileti; seçici çizilmez, istek atılmaz |
| OD-41 Sayfa göçü (5357 a): yalnız `operator` kodlu rolün tek satırı kalkar | `secim-yetkisi.test.ts` "sayfa göçü" | satır yokken hatasız; başka rolün satırı durur |
| OD-40 Fihrist (5362): kabul edilen her dosya türü tam bir biçim süzgecinde; öteki uzantılar Diğer | `kurallar.test.ts` `OD-40`, `fihrist.test.ts` `OD-40` | beş biçimin toplamı süzgeçsiz toplama eşit; bilinmeyen biçim 400 |
| OD-41 Fihrist araması: her kelime dosya adında ya da görünen klasör yolunda; Türkçe harf farkı yok; en çok 8 kelime | `kurallar.test.ts` `OD-41`, `fihrist.test.ts` `OD-41` | iki kelimeden biri yoksa boş; % düz harf; 9 kelime 400 |
| OD-42 Fihrist sayıları: alt klasörlerle birlikte, yalnız görünen klasörlerden; arşiv hariç; adı uyan boş klasör kalır | `kurallar.test.ts` `OD-42`, `fihrist.test.ts` `OD-42` | kapalı alt klasöre dosya gelince üstün sayısı ve zamanı değişmez |
| OD-43 Fihristin üç ucu görünmeyen klasörü ad, sayı, arama ve kimlikle ele vermez; satır alanları kapalı liste | `fihrist.test.ts` `OD-43` | kapalı, olmayan ve arşivdeki klasör aynı cevap; 401, 403 |
| OD-44 Fihrist dal isteği: en çok 300 klasör, klasör başına 200, toplam 2.000 dosya; kesilen kalanını söyler | `fihrist.test.ts` `OD-44` | 301 klasör ve bozuk kimlik 400 |
| OD-45 Fihrist düz listesi: kararlı sayfa, Türkçe ve sayılı ad sırası, boşalan sayfada sonuncu | `fihrist.test.ts` `OD-45` | aynı zamanlı 120 dosya üç sayfada bir kez |
| FS-1 Göç (4102-5 b): `form-sablonlari` kimliksiz, `form-bolumu` kimlikli; başka tür yok | `form-sablonlari.test.ts` `FS-1` | kısıt ihlali |
| FS-2/3 Kök ve bölüm klasörü ilk yayında sistemce açılır; kök özel düzeyli (kalite yönetir), bölüm miras alır; aynı ad yeni sürüm; üst düzeyde aynı adlı kişi klasörü varken kök açılmaz | `FS-2`, `FS-3` | 409 iletisi, ikinci yayında yeni klasör yok |
| FS-4/5/8 Kitle (karar b): satırı olmayan rol görür, ekleyemez; kalite ekler ve yönetir; yönetici yönetir; satır yükseltir, görmenin altına indirmez; sayfa işlemi olmayan rol klasörü görmez (5357) | `FS-4`, `FS-5`, `kurallar.test.ts` `FS-8` | satırı olmayan rolün yüklemesi 403 |
| FS-6 Sistem yüklemesi düzeye takılmaz; içerik çağıranın olmalı | `FS-6` | başkasının özeti reddedilir, klasör de açılmaz |
| FS-7 Bölüm adı değişince klasör adı izler; çakışma bölüm kaydını durdurmaz | `FS-7` | çakışmada `{ tamam: false }` |
| FS-9 Seçicide form ağacı dar değil (sayfayı açan her rol görür) | `form-sablonlari.test.ts` `FS-9` | kural kaldırılınca dar=true |
| SA-1 Göç: anahtar yalnız talep klasöründe, kök tektir; açılamayan tablosu anahtar ya da kimlik taşır | `satin-alma-klasoru.test.ts` `SA-1` | kısıt kaldırılınca ikinci kök girer |
| SA-0 Üst düzeyde aynı adlı kişi klasörü varken kök açılmaz, satın alma işlemi sürer | `SA-0` | 409 iletisi yerine klasör açılır |
| SA-2 Kök ve talep klasörü ilk yazmada açılır; eşzamanlı yazma tek klasör | `SA-2`, `SA-2b` | ikinci talep klasörü |
| SA-3 Aynı içerik yeni sürüm açmaz, farklı içerik açar | `SA-3` | sürüm 2 |
| SA-4/5 Kitle fiyat hakkından; satır hak vermez; rolü düşen göremez | `SA-4`, `SA-5` | depo 404 yerine 200 |
| SA-6 Yazma reddi işlemi durdurmaz; açılamayan satırı ve yeniden dene | `SA-6` | işlem 409, depo 403 yerine 200 |
| SA-7 İptal arşivler, geri alma çıkarır | `SA-7`, `satin-alma.test.ts` 3404 | arşiv bayrağı değişmez |
| SA-8 Dosya adı temizlenir, uzantı korunur, 120 karakter | `SA-8` | uzantı kesilir |
| SA-9 Fiyat işlemleri satın alma modülüyle eşit | `SA-9` | liste ayrışır |
| TK-1 Göç (4146): `toplanti` ve `toplanti-yili` kimlikli; `toplantilar` kökte kimliksiz, kayıt altında kimlikli | `toplanti-klasorleri.test.ts` `TK-1` | kısıt ihlali |
| TK-2/4 Kopya ana kaydın klasörü varsa onun "Toplantılar"ına, yoksa kökteki "Toplantılar" > yıl'a; "<tarih> <başlık>"; kök Müşteriler düzeyleriyle özel, altı miras; aynı ad yeni sürüm; kayıt klasörü toplantı adına açılmaz | `TK-2`, `TK-4` | yanlış üst, ikinci kopyada yeni dosya |
| TK-3 Kitle kökten miras; sistem yüklemesi düzeye takılmaz | `TK-3` | satırı olmayan rol görür ya da elle ekler |
| TK-5/6/8 Aynı gün aynı başlık numaralı ad alır; ad izler, çakışma toplantı kaydını durdurmaz; geçersiz tarih reddedilir | `TK-5`, `TK-6`, `kurallar.test.ts` `TK-8` | ad çakışmasında 409 |
| TK-7 Üst düzeyde aynı adlı kişi klasörü varken kök açılmaz, birleştirilmez | `TK-7` | 409 iletisi |
