# GUVENLIK-DENETIMI: degisiklik-yonetimi (kart 1120, P1 sunucu)

Her uç `uclar.ts`'te `uc({...})` ile, kök `/degisiklik-yonetimi`. İşlem öneki `degisiklik-yonetimi.` (1126 a); Aşama 1'de on bir işlemin hepsi yalnız yönetici bayrağıyla gelir, rol x işlem satırı yok (1122 a).
Testler `degisiklik-yonetimi.test.ts` (gerçek PostgreSQL) ve `kurallar.test.ts`; "Test" sütunundaki adlar test başlığının başıdır.
"yetki": "yetki: oturumsuz 401, işlemsiz 403; her komut yalnız kendi işlemiyle geçer; okuma işlemlerden biriyle açılır". Bu test her komutu on bir tek işlemli kullanıcıyla dener: yalnız kendi işlemi geçer (403 değil), öteki on işlem 403 alır; operatör ve oturumsuz bütün uçlarda reddedilir.
OKUMA = `{ biri: [modülün bütün işlemleri] }`; `oku` işlemi yalnız okumayı açar, hiçbir komutu açmaz (4952).

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /gorevlerim` | OKUMA | kapsam benim (kişinin işlemleri) ya da ekip (bütün bekleyen adımlar, 1146 b; aynı kayıtlar talep ve emir listelerinde zaten OKUMA ile okunur, kişi adı ve atama yok, koordinatör kararı 29.10); kurul adımı birim başına satırdır, açana ve bir birimi imzalamış kişiye düşmez (DY-19, DY-38); hedef süre (DY-18) | listeler | yetki, listeler (geçersiz kapsam 400) |
| `GET /talepler`, `GET /talepler/:id` | OKUMA | kapsam, durum, sınıf, arama (ILIKE kaçışlı) | listeler | yetki |
| `GET /parca-adaylari` | `talep-ac` | yalnız aktif mamul ve yarı mamul, en çok 50 | listeler | yetki |
| `POST /talepler/ac` | `talep-ac`; tekrar korumalı | parça var, aktif, mamul ya da yarı mamul (DY-20); kişi ve zaman sunucudan | DY-20 | yetki, DY-20 (400, aynı istek kimliği ikinci talep açmaz) |
| `POST /talepler/:id/siniflandir` | `siniflandir` | yalnız süre değişikliği talep sayılmaz (DY-1); adım sırası (DY-2); sürüm | DY-1, DY-2 | yetki, DY-1 (400), DY-2 (409) |
| `POST /talepler/:id/etki-analizi` | `siniflandir` | yalnız analizde; bilinmeyen bölüm null | DY-1, DY-2 | yetki, DY-2 |
| `POST /talepler/:id/ccb` | `{ biri: [ccb-kalite, ccb-planlama, ccb-uretim, ccb-tasarim, ccb-karar] }`; tekrar korumalı | gövdedeki birimin işlemi yoksa 403 (DY-38); açan hiçbir birimi imzalayamaz (DY-3); `ccb-karar` yalnız etkin yetkilisi olmayan birimi, gerekçeyle, sistem yöneticisine açar; bir kişi bir, bir birim bir imza (409, kısıtla da); hak talep satırı kilitliyken okunur; dört onayda geçer, D1 müşteri onayına gider (DY-5, DY-36); tek ret kapatır, gerekçe zorunlu | `kurul.test.ts` K1-K8, K22, K23 | yetki, DY-3, K5, K6, K18, K19, K25 |
| `POST /talepler/:id/musteri-onayi` | `musteri-onayi` | yalnız müşteri onayı bekleyen talepte; referans zorunlu | DY-3, DY-5 | yetki, DY-3 (400) |
| `POST /talepler/:id/emir-ac` | `emir-ac` | yalnız onaylı talep; kalemler talepten | D1 akışı | yetki |
| `GET /emirler`, `GET /emirler/:id` | OKUMA | kapsam, durum, sınıf, arama | listeler | yetki |
| `POST /emirler/:id/taslak-ac`, `kalem-kaydet`, `yayina-gonder` | `revizyon-hazirla` | proseste yeni parça no yok; yayına gönderimde özet, değiştirilebilirlik, gereken yeni parça no (DY-6, DY-7) | D1 akışı, P2 akışı | yetki, D1 akışı (400), P2 akışı (400) |
| `POST /emirler/:id/geri-gonder` | `yayinla` | açıklama zorunlu; yalnız yayın onayında | D1 akışı | yetki, D1 akışı (400) |
| `POST /emirler/:id/yayinla` | `yayinla` | geçerlilik bütün; seri son ürünü var; ilk parça satırları (DY-8); kararlar önerilir (DY-9, DY-10) | D1 akışı, DY-9 - DY-13 | yetki, D1 akışı (400) |
| `POST /emirler/:id/karar` | `karar-ver` | MRB kararı bu uçtan verilmez (403); izinli kod (DY-11); sapma referansı; beklet yalnız not | DY-9 - DY-13 | yetki, DY-9 - DY-13 (403, 400) |
| `POST /emirler/:id/toplu-karar` | `karar-ver` | MRB, beklet, izinsiz ve verilmiş öneri atlanır (DY-13); hiç yoksa 409 | DY-9 - DY-13 | yetki, DY-9 - DY-13 (409) |
| `POST /emirler/:id/mrb-karar` | `mrb-karar` | MRB olmayan karar bu uçtan verilmez (DY-12) | DY-9 - DY-13 | yetki, DY-9 - DY-13 |
| `POST /emirler/:id/fai-onayla` | `fai-onayla` | kararla birlikte ya da uygulamada (DY-2); zaten onaylı 409; bitince doğrulama (DY-14) | D1 akışı | yetki, D1 akışı (409) |
| `POST /emirler/:id/kapat` | `kapat` | yalnız doğrulamada; eksik koşul durdurur, bilinmeyen durdurmaz (DY-15) | D1 akışı | yetki |
| `GET /son-urunler`, `/konfigurasyon/:malzemeId`, `/seriler`, `/izlenebilirlik`, `/raporlar`, `/olaylar` | OKUMA | bağlı olmayan kaynak null; bilinmeyen malzeme 404; rapor aralığı ters ise 400 | listeler | yetki, listeler (404, 400) |
| `GET /yururluk-kayitlari`, `/yururluk-kayitlari/:id` | OKUMA | kabul hakkı ve engeli okuyan kişiye göre hesaplanır; olmayan kayıt 404 | DY-39 - DY-42 | `yururluk.test.ts` "Liste" (403) |
| `POST /yururluk-kayitlari/:id/imza` | `{ biri: [ccb-kalite, ccb-planlama, ccb-uretim, ccb-tasarim, ccb-karar] }`; tekrar korumalı | kurul imzasıyla aynı işlev: yürürlüğe alan imzalayamaz, birim başına bir, kişi başına bir imza; kayıt kilitliyken okunur; kapanmış kayıtta 409 | DY-38, DY-40 | "A1, A6, A7", "A26, A34" |
| `POST /yururluk-kayitlari/:id/kabul` | `yayinla`; tekrar korumalı | gerekçe zorunlu; reddeden ve yürürlüğe alan 403 (sistem yöneticisi de); reddedilmemiş kayıtta 409 | DY-41 | "A11, A30", "A35, A36", "B7" |

## Kayıt bütünlüğü
- Geçmiş ve iç olay günlüğü yalnız eklenir (`yalniz_ekleme` tetikleri; güncelleme, silme, boşaltma reddedilir). Test: "kısıtlar".
- Karar bir kez ve yalnız izinli kodla verilir (`_verilen_izinli`, `_alanlar`, `_sapmali`); geçerlilik bütündür (`_gecerlilik_butun`). Test: "kısıtlar".
- İmzalı olaylar imza anlamını taşır (S0 `IMZA_ANLAMLARI`); kişi oturumdan, zaman veritabanından.
- Her komut kaydı kilitler (FOR UPDATE), sürümü denetler (409 ESKI_SURUM) ve aynı transaction'da geçmiş ve olay yazar.

## Denetim kaydı
Yazma uçları gövdeyi denetime tam yazar (çekirdek varsayılanı). Gövdede parola ya da anahtar yok.

## Dış çağrı
Yok. İç olay günlüğü dışarı gönderilmez (1124 a).
