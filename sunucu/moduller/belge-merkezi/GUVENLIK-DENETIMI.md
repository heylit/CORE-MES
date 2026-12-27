# GUVENLIK-DENETIMI: cizimler (kart #708, dal 708-cizimler)

Her uç `uclar.ts`'te `uc({...})` ile. OKUMA = `{ biri: ['sayfa.cizimler', 'belge-merkezi.oku'] }`. Bütün yazma uçları tam denetimli (çekirdek varsayılanı).

| Uç | İşlem | Sunucudaki kurallar | Test |
|---|---|---|---|
| `GET /cizimler/menu-sayaclari` | oturum | okuyamayana `{}` | CZ-02 |
| `GET /cizimler` | OKUMA | sayfalı, arama `ILIKE` kaçışlı, tür ve arşiv süzgeci | CZ-02, CZ-08 |
| `GET /cizimler/malzeme-secimi` | `belge-merkezi.yaz` | yalnız aktif malzeme kartları (malzemeler `malzemeAra`), en çok 20; arama metni 80 karakter | CZ-09 seçici |
| `GET /cizimler/:id` | OKUMA | yoksa 404 | CZ-02 |
| `GET /cizimler/:id/revizyonlar/:revizyonId/dosya` | OKUMA | revizyon bu belgenin değilse 404; dosya yalnız bu belgenin bağından akar (`dosyaAkisi`) | CZ-11 |
| `POST /cizimler` | `belge-merkezi.yaz`; tekrar korumalı | dosyayı yükleyen bağlar (CZ-04); tür uyumu (CZ-03); 200 MB | CZ-01, CZ-03, CZ-04, CZ-12 |
| `POST /cizimler/:id/guncelle` | `belge-merkezi.yaz` | sürüm | CZ-10 |
| `POST /cizimler/:id/arsivle`, `/arsivden-cikar` | `belge-merkezi.yaz` | sürüm | CZ-08 |
| `POST /cizimler/:id/revizyon-ekle` | `belge-merkezi.yaz` | arşivde 409; aynı dosya 400; tür uyumu | CZ-06, CZ-08 |
| `POST /cizimler/:id/revizyonlar/:revizyonId/yayinla` | `belge-merkezi.yayinla` | yayındaki 409; tek yayında (kısmi tekil dizin) | CZ-05 |
| `POST /cizimler/:id/revizyonlar/:revizyonId/sil` | `belge-merkezi.yaz` | yalnız taslak, son revizyon değil; dosya bağı kalkar; tetikleyici ikinci kat | CZ-07 |
| `POST /cizimler/:id/bag-ekle`, `/bag-kaldir` | `belge-merkezi.yaz` | merkezden malzeme (her tür) ve istasyon (yalnız 3B model, istasyon var olmalı, öbür 3B bağı kalkar); ikinci bağ 409; malzeme hedefi doğrulanmaz (borç 2) | CZ-09, CZ-14 |
| `GET /cizimler/kucuk-resimler` | oturum | en çok 200 kimlik; yalnız bağlı kaydın taslak olmayan revizyonu (3B modelde taslak da, `taslak` işaretiyle, 1990 a); dosya değil yalnız künye (kimlik, harf, kare sayısı, revizyon uyumu) | CZ-20 |
| `GET /cizimler/kucuk-resim/:revizyonId/:kare` | oturum | yalnız en az bir kayda bağlı, aktif belgenin taslak olmayan revizyonunun karesi (eski revizyon dahil, 688 onayı içinde; 3B modelde taslağın karesi de, 1990 a); yoksa 404 | CZ-20 |
| `GET /cizimler/malzemeler/:no/belgeler` | `sayfa.cizimler`, `belge-merkezi.oku` ya da `malzemeler.yaz` | kart yoksa 404; yalnız o karta bağlı belgeler ve teknik resim numarası uyan bağsız öneriler (en çok 20, ad ve tür) | CZ-18 |
| `POST /cizimler/malzemeler/:no/belge-ekle`, `/belgeler/:id/revizyon-ekle` | `malzemeler.yaz` ya da `belge-merkezi.yaz`; tekrar korumalı | yalnız foto, teknik resim, 3B model; belge yalnız o karta bağlı doğar; foto yayında, teknik resim yalnız `belge-merkezi.yayinla` da varsa yayında (4951 a; önceki yayındaki eskir), yoksa taslak; 3B model taslak; dosyayı yükleyen bağlar (CZ-04); sürüm | CZ-18 |
| `POST /cizimler/malzemeler/:no/belgeler/:id/kapak`, `/bagla` | `malzemeler.yaz` ya da `belge-merkezi.yaz` | belge o karta bağlı olmalı (kapak) ya da öneri listesinde olmalı (bağla); sürüm | CZ-19 |
| `POST /cizimler/malzemeler/:no/belgeler/:id/revizyonlar/:revizyonId/onizleme` | `belge-merkezi.yayinla` ya da `malzemeler.yaz` | belge o karta bağlı; CZ-15 sınırları | CZ-15, CZ-18 |

## Yönetim belgeleri (4886 D4a)
Okuma `belge-merkezi.yonetim-oku` (formları okuyan herkes), hazırlama `belge-merkezi.yonetim-yaz` (müdürler, kalite), yayımlama `belge-merkezi.yonetim-yayimla` (yalnız Genel Müdür Yardımcısı ve vekili).

| Uç | İşlem | Sunucudaki kurallar | Test |
|---|---|---|---|
| GET /yonetim-belgeleri, /:id, /:id/surumler/:surumId/dosya | yonetim-oku | CZ-32: göremeyene listede yok, tek kayıtta 404; taslak, rol listesi ve hazırlık bilgisi yalnız hazırlayan ve yayımlayana | `yonetim/yonetim.test.ts` "madde 2", "madde 9, 14, 23" |
| GET /yonetim-belgeleri/menu-sayaclari | yonetim-oku | hazırlamayana boş; sayı yalnız günü geçen yayındaki belge | `yonetim/yonetim.test.ts` "gözden geçirme" |
| GET /yonetim-belgeleri/secenekler | yonetim-yaz | bölüm ve rol adları | `yonetim/yonetim.test.ts` "madde 9, 14, 23" |
| POST /yonetim-belgeleri, /al, /:id/bilgi, /surum-ekle, /taslak-kaydet, /taslak-sil, /onaya-gonder, /geri-cek | yonetim-yaz | CZ-31, CZ-34, CZ-35, CZ-53, CZ-55; onaydaki taslak ve kaldırılan belge değişmez (409); bilgi ve taslak görülen sürümle (409); dosya yalnız PDF ve en çok 50 MB | `yonetim/yonetim.test.ts` "madde 1", "madde 5, 6, 21", "madde 16, 18", "madde 20" |
| POST /yonetim-belgeleri/:id/kim-gorur | yonetim-yaz | CZ-54: görülen sürüm (409); onaydaki ve kaldırılan yazılmaz (409); yayımlanmışı genişletmek `formlar.ayar-yaz` (403); olmayan rol 400 | `yonetim/yonetim.test.ts` `CZ-54` |
| POST /yonetim-belgeleri/:id/geri-cevir, /yayimla, /kaldir | yonetim-yayimla | CZ-33: servis rolü ya da etkin vekâleti ayrıca arar, yönetici bayrağı yetmez; görülen taslak sürümü taşınır (409) | `yonetim/yonetim.test.ts` "madde 15", "madde 16, 18", "madde 19", "madde 22" |

### Mevzuat ve standart (4886 D4b)
Aynı okuma ve hazırlama işlemleri; ayrı yayımlama yoktur. Sunucu bağlantıya istek atmaz.

| Uç | İşlem | Sunucudaki kurallar | Test |
|---|---|---|---|
| GET /dis-kaynaklar, /:id | yonetim-oku | müşteri şartnamesi yalnız projeleri okuyabilene ve hazırlayana, yetkisize 404 (CZ-52); öteki türler okuyan herkese | `dis-kaynak/dis-kaynak.test.ts` "herkes okur", `CZ-52` |
| POST /dis-kaynaklar, /:id/bilgi, /kontrol, /etki, /kaldir | yonetim-yaz | CZ-37, CZ-38, CZ-39; görülen sürüm (409); kaldırılan kayıt yazılmaz (409) | `dis-kaynak/dis-kaynak.test.ts` "herkes okur", "madde 10", "madde 11", "madde 17" |

## Veri kapsamı
- `disari.kayittakiBelgeDosyasi` yalnız bağlı kayda ve yalnız yayındaki revizyona dosya verir; okuma yetkisini çağıran modül uygular (CZ-09).
- İstemci dosyayı cihazda açar (pdf.js, occt wasm paketin içinden); dışarıya istek yok.
- `disari.belgeAcVeBagla` uç değildir: yalnız sertifika ve rapor açar, belge yalnız verilen kayda bağlı doğar; `cizimler.*` işlemi sorulmaz, yazma yetkisi çağıran modülün ucundadır. Dosyayı içeriği yükleyen kişi bağlar (CZ-04), tür denetlenir (CZ-03); hata olursa belge kalmaz (CZ-13).
- Kart #688 a: malzeme yazan rol merkez uçlarını kullanamaz; yalnız `/cizimler/malzemeler/:no/...` uçlarıyla ve yalnız o kartın belgelerine yazar. Küçük resim okuması oturum açan herkese açıktır (onaylı yetki genişletmesi); kare yalnız bir kayda bağlı revizyondan akar, bağsız belge ve 3B dışı taslak okunamaz.
- 1990 a ve 4951 a (1991 b'yi daraltır): malzeme yazan rol teknik resmi yükler ama yayına yalnız `belge-merkezi.yayinla` ile alır; 3B model taslak kalır, atölyeye yayın yine `belge-merkezi.yayinla` ile gider. Taslak 3B modelin küçük resim karesi oturum açan herkese görünür (yalnız 64 KiB'lık kare, model dosyası değil); önizleme yazımı taslakta da `belge-merkezi.yayinla` ya da `malzemeler.yaz` ister.
- Kart 1240: `disari.cizimAra` uç değildir; üst çubuktaki genel aramanın çizim kaynağıdır. Yalnız etkin ve yayında revizyonu olan belgenin
  künyesini (ad, resim no, tür, yayındaki harf, belge sayfası adresi) verir; dosya ve taslak vermez. Okuma yetkisini (`sayfa.cizimler`
  ya da `belge-merkezi.oku`) çağıran çekirdek arama ucu uygular; izinli ve reddedilen test `arama.test.ts`. Joker karakterler düz metindir.
- Kart 1240: Ctrl K komutları (`istemci/.../komutlar.ts`) yalnız `belge-merkezi.yaz` taşıyana görünür ve yalnız yeni belge penceresini açar
  (`?yeni=1`); yükleme mevcut `POST /cizimler` ucundadır. Pencere okura ve arşiv bölümünde açılmaz (ekran testi).
- Kart 4184 (karar 3 a): katman okuması çizim okumasıyla aynıdır (`sayfa.cizimler` ya da `belge-merkezi.oku`). Yazma ucu bölüm işlemlerinden
  biriyle girer (`kalite-merkezi.yaz`, `satin-alma.yaz`, `uretim-emirleri.yaz`, `siparisler.yaz`, `belge-merkezi.yaz`); servis ayrıca kişinin çizimi
  görmesini ve katmanın bölümünün işlemini ister (KT-2). Örtü yalnız satın alma katmanındadır (kısıt ve kural, KT-3). Yetki genişletmesi (karar 3 a):
  `satin_alma` ve `satin_alma_muduru` rolleri Çizim Merkezi sayfasını ve okumasını alır (göç `..._belge_merkezi_katman_satin_alma_okur.sql`).
