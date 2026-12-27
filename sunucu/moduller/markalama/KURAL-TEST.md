# Kural -> test (markalama)

Testler: `kurallar.test.ts` (saf), `markalama.test.ts` (gerçek PostgreSQL), `istemci/src/moduller/markalama/Markalama.test.tsx`, `sahne.test.ts`.

| Kural | Test |
|---|---|
| MRK-01 Şablon: bilinen parçalar, tek {SEQ}, {PARCA} zorunlu, kapsam emirse {EMIR}, yılsa {YY}/{YYYY}; harf, rakam, `. _ / -` | `MRK-01`; `MRK-U2` (400) |
| MRK-02 Sabit markanın metni olur (harf, rakam, boşluk, `. _ / -`), seri markanın olmaz; seri alanı yoksa birim izlenmez | `MRK-02`; `MRK-U3` (seri alanı olmayan tanımda 422) |
| MRK-03 Seri şablondan; sıra genişliğe doldurulur, taşarsa kısalmaz; ISO hafta; kapsam anahtarı | `MRK-03`; `MRK-U3` |
| MRK-04 Durum geçişi: sağlam -> red, hurda; red -> rework, kabul, hurda; rework -> red, kabul, hurda; hurda son | `MRK-04`; `MRK-U5` (409) |
| MRK-05 Hurda nedeni hurdada zorunlu; hurda durum ucundan verilmez, kendi ucu vardır (MRK-19) | `MRK-U5`; `MRK-H13` |
| MRK-06 Doğrulama yalnız bu tanımın birimi; hurda doğrulanmaz; yinelenen okutma olay yazmaz | `MRK-U4` |
| Önizleme: emirsiz istekte {EMIR} yer tutucusu, emir kapsamında yeni emrin ilk numaraları | `MRK-U11` |
| MRK-07 Seri yalnız açık emirde, tanımın malzemesinin emrinde | `MRK-U3` (422) |
| MRK-08 Tanım var olan malzemeye açılır; (malzeme, op, teknik resim revizyonu, emir) tekil, revizyon harften ve boşluktan bağımsız; sürüm denetimi | `MRK-U2`; `MRK-U17`; dizin `markalama_tanimi_anahtar_tekil` |
| MRK-14 İşin tanımı: emre özel (emrin bugünkü revizyonuyla), emrin teknik resim revizyonuna ait, revizyonsuz genel; başka revizyonun tanımı kullanılmaz; pasif tanım sayılmaz | `MRK-14`; `MRK-U17`; `MRK-U18` |
| MRK-15 Emre özel tanım açık, aynı malzemenin emrine açılır; revizyonu emrin sabitlenmiş revizyonudur | `MRK-15`; `MRK-U17` (400, alan yolu) |
| MRK-16 Seri yalnız emrin o operasyonu için seçilen tanımdan verilir (emre özel ya da revizyonlu varken genel 422); emre özel tanım yalnız kendi emrinde, revizyonlu tanım yalnız o revizyonda | `MRK-U17` (422) |
| Emir araması (emir no, parça no; tam eşleşme önde) ve emrin adımları (markalama istasyonundaki adım işaretli) | `MRK-U17` |
| MRK-17 (4959) Seri sayısı operasyona gelen parçayla ve emrin adediyle sınırlıdır; hatalı da gelen parçayı tüketir. Aşımda 409 ve `ayrinti.seriAsimi`; gerekçeyle geçilir, o anki sayılar ve gerekçe olayda durur. Sayım emir ve operasyon başınadır, denetim sayaç kilidinden sonradır, redde numara yanmaz | `MRK-17`; `MRK-U19`-`MRK-U25`, `MRK-U31`, `MRK-U34` |
| MRK-18 (4959) Hatalı markalama hurda nedeni ister ve emrin hurda sayımını aynı işlemde yazar (üretim emirleri `markalamaHurdasi`); sayım reddedilirse numara verilmez. Bu hurda sayım düzeltmesiyle düşürülemez | `MRK-18`; `MRK-U26`-`MRK-U30`, `MRK-U32`-`MRK-U35`; üretim emirleri `kurallar.test.ts` 4959; terminal ikinci kez göndermez: `markalama-sayimi.ekran.test.tsx` |
| MRK-19 (4961) Seri izlemede hurdaya ayrılan parça emrin sayımına ve stoğa aynı işlemde geçer: sağlam sayıldıysa sağlam 1 azalır, hurda 1 artar; hiç sayılmadıysa yalnız hurda artar; hurdası zaten yazıldıysa birim o hurdaya bağlanır. Ön seçim yalnız sayılardan kesin çıkan hâlde | `MRK-19`; `MRK-H1`-`MRK-H8`, `MRK-H14`, `MRK-H18` |
| MRK-20 (4961) Hurda iş emri kimliğine bağlıdır; eski birimde operasyon tanımın kimliğiyle, o yoksa numarayla bulunur | `MRK-20`; `MRK-U35` |
| MRK-21 (4961) "Yalnız seri" hurda ancak hiçbir operasyona yazılamıyorsa açılır; açık emirde bağsız hurda varsa ona bağlanır, kapalı emirde ikisinden biri seçilir; açıklama zorunludur, nedeni sunucu bulur | `MRK-21`; `MRK-H9`-`MRK-H12` |
| MRK-22 (4961) Takip listesinde sonraki numara, revizyon, üretim lotu, yapanlar ve bütün açıklamalar (yazılış sırasıyla); hammadde lotu üretim lotunun değil mal kabulün lotudur | `4961 takip alanları`; `MRK-H19`; aktarma: istemci `Markalama.test.tsx` |
| MRK-23 (4959) Hatalı yazılan parçada operatör seçer: yeniden yazıldı ya da hurda. Yeniden yazılan numarayı sağlam alır, nedeni ayrı olaydır; parçadaki numara sıradaki değilse 409, numara yanmaz. Numarası verilmiş sağlam parçada yalnız olay yazılır, sayım değişmez, eski okutma düşer | `MRK-23`; `MRK-U36`-`MRK-U39`, `MRK-H21`; istemci `Markalama.test.tsx`, `MarkaPaneli.test.tsx` |
| Hurda kaydı görülen sayı, lot ve sürümle gelir; değiştiyse 409. Yinelenen istek tek hurda yazar, aynı anda iki kayıttan biri geçer | `MRK-H13`, `MRK-H15`-`MRK-H17` |
| MRK-09 Başlangıç sırası değişince: malzeme ve yıl kapsamında başlamış sayaç ileri alınır, geri alma reddedilir; emir kapsamında yeni emirde geçer | `MRK-09`; `MRK-U10` |
| MRK-10 Ölçü, sabit ondalığa yuvarlanınca 0'a ya da sınır dışına düşmez (yükseklik, derinlik, en, boy, açı, merkez) | `MRK-10`; `MRK-U9` (400, alan yolu) |
| MRK-11 Seri no en çok 80 karakter: kayıtta en uzun açık emirle, markalamada gerçek numarayla | `MRK-11`; `MRK-U9` (kayıtta 400, markalamada 422) |
| MRK-12 Model tanımın malzemesine bağlı belge; istasyon kayıtlı ve aktif; yer normali sıfır değil | `MRK-12`; `MRK-U8` (400) |
| MRK-24 (5316) Görevli yalnız malzemeye bağlı 3B modeli görür: resim, başka malzemenin modeli, kapalı taslak ve eski revizyon 404; tanımsız malzemede `markalama.tanim-yaz` gerekir; çizim uçları kapalı kalır | `MRK-24`; `Markalama.test.tsx` "5316" |
| Pasif tanım seri vermez, listede kalır, geri etkinleşir | `MRK-U12` |
| İzleme: seri parçası (harften bağımsız, tam eşleşme önde), tanım süzgeci, olayda kişi adı ve hurda nedeni; olmayan emrin özeti 404 | `MRK-U13` |
| Genel arama (Ctrl K) `seri` türü: parçayla, harften bağımsız, tam eşleşme önde; yol Seri izleme | `MRK-U14` |
| Aynı malzemede aynı seri şablonu yalnız aynı operasyonun revizyon ve emir varyantında, aynı sayaç kapsamıyla kullanılır; başka operasyon ya da başka sayaç reddedilir, pasif tanım da sayılır (MRK-2, karar a; 3788 Daralt) | `MRK-2`; `MRK-U15`; `MRK-U19` |
| Seri tekil, sayaç tekrar korumalı | `MRK-U3`; kısıt `markalama_birimi_seri_tekil` |
| Olay defteri yalnız eklenir | `MRK-U6` (UPDATE, DELETE, TRUNCATE reddedilir) |
| 3B yer: nokta ve normal yere, düzlem normale döner, açı normal çevresinde | `sahne.test.ts` |
| (5047) Tanım listesinde açan ilk sürümü, düzenleyen son sürümü yazandır; ilk sürümü kayıtlı olmayan eski tanımda açan boş | `markalama.test.ts` `5047 ...`; istemci `Markalama tanımları` sütun testi |
