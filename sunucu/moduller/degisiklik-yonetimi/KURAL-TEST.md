# KURAL-TEST: degisiklik-yonetimi

Kural, saf işlev (`kurallar.ts`), test (`kurallar.test.ts` ve `degisiklik-yonetimi.test.ts` başlıkları) ve kısıt (göç 20261028110000).

| Kural | Ne | İşlev | Test | Kısıt |
|---|---|---|---|---|
| DY-1 | yalnız süre ya da tezgah tercihi değişiyorsa talep gerekmez | `talepGerekmezMi` (S0 `onerilenSinif`) | "DY-1: yalnız süre", "DY-1, DY-2: sınıflandırma" | |
| DY-2 | adım yalnız sıradaki durumda; ilk parça kararla ya da uygulamada | `talepAdimiUygunMu`, `emirAdimiUygunMu` | "DY-2: adım yalnız", "DY-1, DY-2: sınıflandırma" | `_sinifli`, `_analizli` |
| DY-3 | açan kendi talebine CCB veremez | `kendiTalebiMi` | "DY-3: talebi açan", "DY-3, DY-5: açan" | |
| DY-4 | ilk parça şartı sınıftan | `faiGereksinimi` | "DY-4 ve DY-5" | |
| DY-5 | D1 müşteri onayı ister, müşteri bilgisi yoksa da | `musteriOnayiIstenirMi` | "DY-4 ve DY-5", "DY-3, DY-5: açan" | |
| DY-6 | iki yönde değiştirilebilir değilse yeni parça no | `yeniParcaNoGerekirMi` | "DY-6: değiştirilebilirlik", "D1 akışı" | |
| DY-7 | yayına gönderim eksikleri | `yayinaGonderimEksigi` | "DY-7: yayına gönderimde", "D1 akışı" | |
| DY-8 | ilk parça türü | `ilkParcaTuru` | "DY-8: ilk parça", "D1 akışı" | `degisiklik_yonetimi_ilk_parca_kalem_tek`, `_onay_alanlari` |
| DY-9 | emir karar önerisi (1644: başlangıcı boş emir tarih geçerliliğinde onaylı) | `emirKarariOner` | "DY-9: emir karar önerisi", "DY-9 - DY-13", "1644: etki kaynağı bağlı" | |
| DY-10 | stok karar önerisi | `stokKarariOner` | "DY-10: stok önerisi", "DY-9 - DY-13", "1644: etki kaynağı bağlı" | |
| DY-11 | izinli kodlar | `izinliKodlar` | "DY-11: izinli kodlar", "DY-9 - DY-13" | `_verilen_izinli`, `_kod_degeri` |
| DY-12 | MRB kararı ayrı işlem | `kararIslemi` (S0 `mrbKarariMi`) | "DY-12: hurda", "DY-9 - DY-13" | |
| DY-13 | toplu onay neyi atlar | `topluUygulanirMi` | "DY-13: toplu onay", "DY-9 - DY-13" | `_alanlar`, `_sapmali` |
| DY-14 | emir ilerlemesi | `emirIlerler` | "DY-14: emir kararlar", "D1 akışı" | `_yayinli` |
| DY-15 | kapanış koşulları | `kapanisKosullari`, `kapatilabilirMi` | "DY-15: eksik koşul", "D1 akışı", "1644: etki kaynağı bağlı" | `_kapanisli` |
| DY-16 | seri uyumu | `seriUyumu` | "DY-16: seri uyumu" | `_gecerlilik_butun` |
| DY-17 | iş günü; çevrim müşteri onayını beklemeyi saymaz | `isGunuFarki`, `cevrimIsGunu` | "DY-17 ve DY-18", "listeler" | |
| DY-18 | görev hedef süresi | `gorevSuresi` | "DY-17 ve DY-18", "listeler" | |
| DY-19 | görev adımları, kimin olduğu (benim/ekip) ve hat | `talepGorevi`, `emirGorevleri`, `benimGorevimMi`, `talepHatti`, `emirHatti` | "DY-19: görev adımları", "listeler" | |
| DY-20 | talep yalnız aktif mamul ya da yarı mamul kartına | servis `talepParcalariniDenetle` (malzemeler `disari.ts`) | "DY-20: talep yalnız" | `_talep_kalemi_tek` |
| DY-21 | parça kimliği malzeme kartına bağlı (1305 a); göç bağsız satırda durur | göç `20261029151000` | `malzeme-fk.test.ts` | `_talep_kalemi_malzeme`, `_emir_kalemi_malzeme`, `_emir_son_urun` |
| DY-22 | kalem öğe listesi tutarlı; eski revizyon yürürlükteki konfigürasyonda (1642) | `ogeEksigi` | "DY-22: öğe listesi", "DY-22 - DY-24" | `degisiklik_yonetimi_emir_ogesi_eski_tek`, `_yeni_tek`, `_dolu`, `_degisir` |
| DY-23 | eski alanla yazılan öğenin eskisi konfigürasyondan | `eskiRevizyonuBul` | "DY-23: eski alanla", "DY-22 - DY-24" | |
| DY-25 | rota öğesinin eski ve yeni revizyonu rotada var ve kalemin parçasının (1819) | `rotaOgesiEksigi`, servis `kalemKaydet` (`rota/disari.ts`) | "DY-25: rota öğesi", "D1 akışı" | |
| DY-24 | yayında yeni konfigürasyon; parça revizyonu yalnız tasarımda (1608 a), proses sürümü; araya giren yayında 409 | `yeniKonfigurasyon`, servis `konfigurasyonlariYaz` | "DY-24: yeni konfigürasyon", "DY-22 - DY-24" | `degisiklik_yonetimi_konfigurasyon_sira_tek`, `_emir_tek`, `_konfigurasyon_ogesi_tek_rota`, yalnız ekleme tetikleri |
| DY-25 | sipariş satırı önerisi ve izinli kodları; parti ve partisiz stok hedefi (1647) | `siparisKarariOner`, `izinliKodlar` | "DY-25: sipariş satırı", "1647: DY-25", "1644, 1647: etki kaynağı bağlı" | `degisiklik_yonetimi_karar_hedef_degeri` |
| DY-26 | açan kişi CCB kararından önce gerekçeyle geri çeker; geri çekilen talep kapanır | `geriCekilebilirMi`, `kendiTalebiMi`, `talepGorevi`, `talepHatti` | "DY-19: görev adımları", "DY-3, DY-5: açan" | `_durum_degeri`, `_sinifli`, `_analizli` |
| DY-27 | ECN bölümleri yayında öğelerden ve karar hedeflerinden önerilir; yayınlayan seçer, karar hedefinin bölümü her durumda eklenir; ECN teyidi eksikse kapanış koşulu eksik (3832) | `ecnBolumOnerisi`, `kararBolumleri`, `kapanisKosullari`, servis `yayinla`, `kapat` | "DY-27: ECN bölümleri", "3832: yayın ECN açar" | `degisiklik_yonetimi_ecn_teyidi_tek`, `_bolum_degeri` |
| DY-28 | ECN teyidi bölümün işlemiyle; önce okudum, sonra uyguladım; teyit geri alınmaz ve yinelenmez (3832) | `ecnTeyitHatasi`, servis `ecnTeyit` | "DY-28: ECN teyidi", "3832: yayın ECN açar" | `_okuma_butun`, `_uygulama_butun`, `_once_okuma` |
| DY-29 | kapanışta kalan her engel ECN teyidi (3832) ya da artık oluşamayacak kanıtsa (revizyonu yazılmamış iş ve seri; emri eski çizimde ya da artık geçirilemeyen eski rotada kalan seri) yalnız yönetici, aşmayı isteyip gerekçe yazarak kapatır; bekleyen karar, ilk parça, geçirilebilir rota, henüz olmamış üretim ve revizyonu bilinmeyen açık emir (son üründe bileşeni de) aşılmaz; aşılan koşullar geçmişe ve olay günlüğüne yazılır (4944 a) | `gerekceyleKapanirMi`, `kapanisKarari`, `asilanKosullar`, `eskideKalis`, `uretilenBilesenler`, servis `kapat` | "DY-29", "3832: yayın ECN açar", "4944 a: revizyonu yazılmamış işle", "4944 a: üretimi süren", "DY-29: kanıtı hâlâ", istemci `EmirDetay.test.tsx` "DY-29" | — |
| DY-30 | Yayın her ECN bölümüne görev bildirimi açar (alıcı bölümün teyit işlemi, yayınlayan almaz); okudum kapatmaz, uyguladım o bölümünkini kapatır; ECO kapanınca kalanlar kapanır (3856) | servis `ecnBildirimleriAc`, `ecnBildirimiKapat`, `yayinla`, `ecnTeyit`, `kapat` | "3856: yayın her ECN bölümüne görev bildirimi açar" | — |
| DY-31 | kapanışta uyumsuz seri: seri geçerliliğinde DY-16 emrin en küçük ve en büyük serisine; tarih ve tümde yeni revizyon beklenen emirde yayından (karar varsa karardan) sonra markalanan seri; hurda sayılmaz, revizyonu yazılmamış seri 'bilinmiyor'; bileşen yalnız üretilmiş emrinden, emre sabitlenmeyen öğe işin anından okunur; dağıtılan ana emrin serisi de sayılır (4944) | `sonUrunHali`, `seriIsiSonraMi`, `gecirilmedi`, `seriGrubuUyumu`, `emirSerisiUyumu`, `yeniBeklenir`, `uyumsuzSeriKosulu` | `kapanis-kurallari.test.ts` "DY-31", "4944: bütün kararlar", "4944: seri geçerliliğinde", "4944: bileşen değişikliğinde", "4944: seri eşiği" | |
| DY-32 | kapanışta yeni revizyonla üretim: tarih ve tümde bir parçada sağlamla biten operasyon; seri geçerliliğinde sınırdan başlayan sağlam seri ve biten emir; emrin rota ve çizim revizyonu değişen öğeyle karşılaştırılır, yayından önce bitmiş iş emir sonradan geçirilse de eskidir (4944) | `ogeHali`, `birlesikHal`, `kalemUretimKaniti`, `operasyonUretimKosulu`, `seriUretimKosulu` | `kapanis-kurallari.test.ts` "DY-32", "4944: bütün kararlar", "4944: çizim değişikliğinde", "4944: seri eşiği" | |
| DY-33 | kararın üretim emrine etkisi: verilmemiş ve "beklet" bekletir, "hurda" ve "yeniden oluştur" kalıcı, öbürleri serbest; yayın parçaların açık emirlerini kilitler, aynı anda başlatılan emir ya başlamış okunur ya kararı görür; imzadan önce kaç emrin bir daha başlatılamayacağı yazar (4943) | `kararinEmreEtkisi`, `uretimEmirlerininKararlari`, istemci `birDahaBaslamaz` | "4943 kararın üretim emrine etkisi", üretim emirleri `karar-bekleyen.test.ts` K15, `EmirDetay.test.tsx` "4943" | — |
| DY-34 | etki analizi açık emirleri, stoğu ve yoldaki malzemeyi kayıttan okur; kaynağı olmayan bölüm null kalır; maliyet ve teslimat etkisi seçilmeden, "var"sa açıklamasız analiz tamamlanmaz; müşteri onayı yalnız D1'de sorulur (4952) | `etkiAnaliziKur`, `etkiOzeti`, sözleşme `etkiAnaliziGovdesi`, servis `etkiAnalizi` | "DY-34", "1644, 1647: etki kaynağı bağlı", istemci `TalepDetay.test.tsx` "DY-34" | |
| DY-35 | değişiklik emri yayınlanınca yeni çizim, model ve rota yürürlüğe girene dek "henüz yayınlanmadı" diye durur; emir kapanınca kalkar (4952) | `yayiniIzlenirMi`, servis `yayinBekleyen` | "DY-35", istemci `EmirDetay.test.tsx` "DY-35" | |
