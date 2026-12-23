# Kural -> test (sevkiyat)

Kurallar `ON-PAKET-sevkiyat.md` bölüm 1 (SVK-1..SVK-45; test adı kural numarasıyla başlar) ve teslim `FARK.md` kararları. Testler `sevkiyat.test.ts` (gerçek PostgreSQL), `kurallar.test.ts`,
`cozucu.test.ts`, `yol-agi.test.ts`, `arama.test.ts`, `uclar.test.ts`. Kısıtlar `20261011200500_sevkiyat_tablolar.sql` ve `20261011200600_sevkiyat_is_durumu.sql`.

| Kural | Test | Kısıt |
|---|---|---|
| SVK-1 Tek aktif fabrika | aktif fabrika tektir | `sevkiyat_noktasi_tek_fabrika` |
| SVK-2 Ad ve plaka tekliği | aktif nokta ve araç adı tektir | `sevkiyat_noktasi_ad`, `sevkiyat_araci_ad`, `sevkiyat_araci_plaka` |
| SVK-3 Durak süresi | noktanın durak süresi 0-240 dakikadır | `sevkiyat_noktasi_durak_suresi` |
| SVK-4 İşteki nokta fabrika olamaz | işte kullanılan nokta fabrika yapılamaz | tetikleyici |
| SVK-6 Müsaitlik | araç müsaitliği | `sevkiyat_araci_musaitlik` |
| SVK-7 Maliyet oranları | `cozucu.test.ts` maliyet: girilmeyen oran araç türünden; `hesap-kayit.test.ts` araç ihlalleri (eksi maliyet) | `sevkiyat_araci` oran CHECK'leri |
| SVK-8 Pasifleştirme | SVK-1 testi: pasifleşen nokta listede pasif görünür | - |
| SVK-9..14 İş türü, nokta, yük, aralık | iş: fabrika nokta olarak seçilmez | `sevkiyat_isi_noktalar`, `sevkiyat_isi_yuk` |
| SVK-14 Zaman aralığı | `hesap-kayit.test.ts` iş ihlalleri (ters pencere) | `sevkiyat_isi_alis_araligi`, `_birakis_araligi`, `_alis_araligi_turu`, `_birakis_araligi_turu` |
| SVK-23..27 Sefer kuralları | `cozucu.test.ts`: al-bırak aynı araçta, aynı seferde, alış önce; palet kapasitesi ve ara dönüş; günde en çok 3 sefer ve değerlendirmede uyarı; yükleme süresi ve 15 dk boşaltma; zaman penceresi ve yetişilemeyen pencere | - |
| SVK-29..30 Kilit ve amaçlar | `cozucu.test.ts`: dağıtım kilitli aracın rotasına dokunmaz; en kısa amacında km | - |
| SVK-32 Belirlenimcilik | `cozucu.test.ts` çözüm tohumla belirlenimcidir; `hesap-kayit.test.ts` yineleme bütçesi | - |
| SVK-19 Plan ve sürüm | gün planı; aynı anda iki ilk kayıt | `sevkiyat_plani.tarih` UNIQUE |
| SVK-20..21 Uç yerleşimi, gün | ileri tarihli iş bugünün planına konamaz | tetikleyici |
| SVK-31 Yerleşemeyen iş | yerleşemeyen iş nedeniyle döner | - |
| SVK-33 Onay koşulları | noktası pasifleşen iş onayı engeller; yol ağı yoksa | - |
| SVK-35 Onaylı plan kilidi | onaylıda değişiklik reddi; iptal ile onay aynı anda | tetikleyici |
| SVK-36..40 Yol ve süre | `yol-agi.test.ts`; gece yarısını aşan elle rota | - |
| SVK-41..43 Tek rota | tek rota: kayıtlı noktalarla sıra | - |
| SVK-45 Adres arama | `arama.test.ts` | - |
| Açık soru 8, 12 | aktif fabrika pasifleştirilmez; onaylı plandaki araç ve nokta | - |
| Havuz ve durum | havuz; onaylı planda yalnız durağın sonucu yazılır | tetikleyici |
| Rol x işlem | rol x işlem (açık soru 3) | göç `20261011200700_kisiler_sevkiyat_islemleri.sql` |
| E-12 Ürün sevki ve iz | `bekleyen.test.ts` E-12: durum değişimi emir, adet ve müşteriyle bildirilir; dinleyicinin reddi komutu geri alır ve ret iletisi HTTP cevabına geçer (235 a); emirden sevke ve müşteriye iz | - |
| #1310 Bekleme listesi | `bekleyen.test.ts`: biten emir tek satır; fason gidişi iş açar ya da noktasız bekler; dönüş iş açmaz; işe çevirme ve kaldırma | `sevkiyat_bekleyen_urun_tek`, `_fason_tek`, `_is_tek`, `_kaynak_alanlari`, `_kaldirma_butun`, `_kapanis_tek` |
| 261 a Kısmi sevk ve sevk anının müşterisi | `kurallar.test.ts` bolmeIhlali; `bekleyen.test.ts` 261 a: ürün kaydı bölünür, parçalar ayrı işe gider, müşteri teslimde kayda yazılır, emrin sevk yeri geride kalan parçadır; ekranda "Böl" (`BeklemeListesi.test.tsx`) | `sevkiyat_bekleyen_urun_tek` (kök kayıt), `_bolme_urunde`, `_ust` |
| 930 a Fabrika konumu | `sevkiyat.test.ts` 930 a; `uclar.test.ts` ayarsız fabrika GECERSIZ, ayarlı konum ayardan; `Noktalar.test.tsx` fabrikada konum alanı yok | - |
| 932 a Emir no ile sevk araması | `kayit-aramasi.test.ts`: kalemli emir bulunur, kalemsiz ve kaldırılan çıkmaz, en çok 5; `TumIsler.test.tsx` `?ara=&gorunum=` ile açılış | - |
| 1239 İrsaliye no ile sevk işi araması | `kayit-aramasi.test.ts`: tam tutan önce, ad içinde, joker düz metin, iptal çıkmaz, Türkçe harf, yalnız `sevkiyat.oku`; `SevkiyatPlani.test.tsx` `?is=` formu açar | - |
| 1230 a Ctrl K komutu formu açar | `komutlar.test.ts`; `SevkiyatPlani`, `TumIsler`, `Noktalar`, `Araclar` testleri izinli ve reddedilen | - |
| 1075 a Kapanışın sevkiyat maddesi (hedef 1228 a) | `kurallar.test.ts` kapanisSevki: emir adedi ile sağlamın küçüğü kadar çıkışta tamam, fazla sağlam stokta, sağlamsızda gerekmez; `bekleyen.test.ts` 1075 a: serbest bırakma çıkış değildir, kısmi ve geri alınan çıkış eksik, bitmemiş ve tanınmayan emir null | - |
| 931 b Onaylayan ve sonuç yazan | `sevkiyat.test.ts` 931 b: onay yazar, onay kaldırma, geri alma, yeniden açma siler; yapılamadı yazanı tutar | `sevkiyat_isi_onaylayan`, `_sonuc_yazan` (FK kisi); `sevkiyat_onayli_plandaki_is_degismez` iki alanı durum alanı sayar |
| 1264 a Müşteri, tedarikçi ve fason noktası firmaya bağlı yazılır; kargo ve diğer firmasız kalır; kuraldan önceki bağsız nokta listede "Firmasız" süzgecinde kalır ve düzeltilirken bağlanır | `sevkiyat.test.ts` 1264 a (kargo firmasız, eski nokta firmayla düzeltilir, ad karttan); `Noktalar.test.tsx` 1264 a (süzgeç, rozet, firmayla kayıt) | aynı testler: üç türde firmasız ekleme GECERSIZ, firmasız düzeltme GECERSIZ ve sürüm değişmez; istemci firma seçilmeden göndermez. Veritabanı kısıtı sonraki göçte (1264 a, eşleme bitince) |
| 1289 a Bağlı noktanın adresi ve konumu seçilen firma adresinden, adres seçilmemişse merkezden okunur; firmada koordinatlı adres yoksa nokta kendi konumunu tutar | `sevkiyat.test.ts` 1289 a (merkez, teslim adresi, kart değişince liste değişir); `Noktalar.test.tsx` 1289 a (adres seçimi, elle konum yok) | `sevkiyat.test.ts` 1289 a reddedilen (başka firmanın adresi GECERSIZ, firmasız noktada adres GECERSIZ, `sevkiyat_noktasi_adres_firmali` kısıtı) |
| 3429-3 F4 Onaylı siparişin emirsiz kalemi ("Stoktan", "Satın al") Tüm işlerde sipariş kalemi adayıdır, hep hazır; kalan = kalem miktarı - açık (kaldırılmamış, işi iptal edilmemiş) sipariş kalemleri; sevkiyat bırakır (sevkiyat.is-yaz), satır kilidiyle iki kez açılmaz. İptal edilen işin yükü yeni açık kayda geçer. Sipariş onaylı değilse ya da kalem emirsiz değilse işe girmemiş kalem kaldırılır; işe girmiş kalem siparişte kilitlidir (SIP-19). Depo çıkışı stoğu oynatmaz | `siparis-kalemi.test.ts` (aday, bırakma, akış sevki ve kapanış, fatura bağı, kilit, iptal, kalan) | `siparis-kalemi.test.ts` kısıt: satırsız, müşterisiz, adetsiz sipariş kalemi ve sipariş dışında satış satırı reddedilir (`sevkiyat_bekleyen_kaynak_alanlari`, `_satis_siparisinde`) |
| 4323 D4a Teslim takvimli emirsiz kalemde aday satır başınadır ("takvim:<satır>"), günü satırın termini; satıra bağlı açık kalemler o satırdan, satırsız kalemler en erken satırlardan düşülür; satır kalanı eksiye inmez (Risk n2), toplam kalem kalanını geçmez; bırakılan kalem satırı tutar; aynı satır ikinci kez ve takvimli kalemin "siparis:" anahtarı 409 | `kurallar.test.ts` `4323 D4a ...`, `siparis-kalemi.test.ts` `4323 D4a ...` ve `kısıt ...` | sevkiyat_bekleyen_satis_takvimi |
| 4324 D1 Satış satırlarının ve emirlerin depo çıkışları (`siparisDepoCikislari`): yalnız gidiş, depo çıkışı yazılmış, kaldırılmamış, işi iptal edilmemiş kayıt. İptal edilen işin takvimli kalemi açık kayda satırıyla döner | `siparisler/teslim-performansi.test.ts`, `siparis-kalemi.test.ts` `4323 D4a (4324 D1 ile) ...` | `depoCikislari`, `isinBekleyenleriniCoz` |
| 4315 Fason hizmet siparişinin alımı (dönüş) açılırken adımın gidişi de kalem olur (satın almanın yazdığı serbest kalem; sırası gelmeden bekler) ve dönüş gidişe bağlanır; açık gidiş varsa yenisi açılmaz, dönüşü olan gidişe bağlanmaz; adımın bir kısmı gönderildiyse kalan için gidiş açılır, alım bağlanmaz; gönderilebilir parça bittiyse ya da adım fason değilse gidiş yok. Gidiş Dış operasyonlardan yazılınca alımın açtığı gidiş kalkar, alım beklemez; satır kalkınca alımın açtığı işsiz gidiş kalkar | `bekleyen.test.ts` 4315 (altı test: bağ ve depo çıkışı, sıra ve bırakılmış gidiş, Dış operasyonlar noktalı/noktasız, satır kalkınca, firmasız ve kalan parça, kısmen gönderilmiş adımda alım bağsız) | `sevkiyat_bekleyen_donus_tek` (tek dönüş), `sevkiyat_bekleyen_gidis_geliste` |
| 4370 madde 5 (kullanıcı kararı 10.12): işe giren (ise-cevir, Plana al) sevk kalemi satış kaleminin takvim satırını (takvimsizde kalemi) aşarsa uyarı döner, kayıt durmaz; satır fazlası kalem fazlasına iki kez girmez; iptal edilen işteki kalem sayılmaz; emirli ürün kalemi emrin satırıyla ölçülür | `kurallar.test.ts` 4370, `siparis-kalemi.test.ts` 4370, `HaftaPanosu.test.tsx`, `TumIsler.test.tsx`, `BeklemeListesi.test.tsx` 4370 (Hazırla formsuz ekleme ve İşe çevir formu); dönüş kalemi şemada sipariş kaynağında olamaz (sevkiyat_bekleyen_yon_kaynagi) | — |
| 4767 Kalemi seçilmeden (sipariş satırından) kabul edilen fason dönüşü, açan kim olursa olsun (bırakma ya da satın almanın alımı), Tüm işlerde tamamlanır, Bekleyenler ve Depo işlerinde beklemez; kısmi kabulde kalan bekler; gönderilmemiş gidişin dönüşü dönmüş sayılmaz; aracı yola çıkmamış iş planda kalır | `kurallar.test.ts` 4767; V stok `fason-iki-adim.test.ts` 4767 | - |
| 4769 Malzeme siparişinin alımı, kabul ister kalemden ister sipariş satırından yapılsın, siparişin o firmadaki bütün malzeme satırları teslim alınınca kapanır; kısmi teslimde beklemeye devam eder, düzeltilen teslim yeniden beklenir; Logo'da kapatılan siparişin kalanı beklenmez | `kurallar.test.ts` 4769, B-4; V stok `fason-iki-adim.test.ts` 4769 | - |
