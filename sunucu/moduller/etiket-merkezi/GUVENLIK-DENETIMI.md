# GUVENLIK-DENETIMI: etiket-merkezi

Testler `etiket-merkezi.test.ts` (gerçek PostgreSQL, gerçek giriş). Oturumsuz istek çekirdekte 401.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /etiket-merkezi/sablonlar` | `biri: sayfa.etiket-merkezi` | yalnız kodda duran hazır şablonlar | EM-U1 | EM-U1 (sayfası olmayan 403) |
| `GET /etiket-merkezi/etiketler` | `biri: sayfa.etiket-merkezi` | yalnız katalog (`etiket_merkezi_etiket_turu`, kart #1292); kayıt ve kişi taşımaz; yazma ucu yok | EM-U17 | EM-U17 (sayfası olmayan 403) |
| `GET /etiket-merkezi/sablonlar/:anahtar/cikti` | `biri: sayfa.etiket-merkezi` | anahtar deseni; dil `zpl`/`pplb`; dpi 203/300; adet 1-500; EM-1; EM-5, EM-6 kaçış | EM-U2, EM-U3 | EM-U1 (403), EM-U4 (404, 400) |
| `GET /etiket-merkezi/sablonlar/:anahtar/kayit-cikti` | `etiket-merkezi.oku` | tür `konum`, `raf`, `lot`, `istasyon`, `refakat-partisi`, `malzeme`, `mal-kabul`, `kalite-durum`, `hatali-parca`, `sevk-koli`; kimlik listesi 1-200, sayı; EM-11, EM-12; bulunamayan kimlik basılmaz | EM-U9, EM-U18, EM-U19, EM-U20, EM-U41 | EM-U9, EM-U18, EM-U19, EM-U20, EM-U41 (malzeme etiketi tedarikçi adını taşır, fiyat okumaz; koliSayisi 1-500 ve koliIci > 0 yalnız sevk-koli, EM-24; sayfa işlemi yetmez 403; tür uyuşmazlığı, bozuk liste, sınır 400; hiçbiri yok 404) |
| `GET /etiket-merkezi/bul` | `etiket-merkezi.oku` | salt okuma; metin 2-300 karakter, en çok 8 kayıt; üretim emri yalnız kişinin arama yetkisindeyse döner; stok, üretim emirleri ve malzemeler `disari.ts` okumaları | EM-49 | EM-49 (oku yoksa 403) |
| `GET /etiket-merkezi/kayitlar` | `etiket-merkezi.oku` | salt okuma; sevk kolisi ayrıca `sevkiyat.oku` ister (müşteri adı taşır); üretim lotu ve hatalı parça yalnız kişinin emir aramasında gördüğü emirler; tür listesi sözleşmede, arama metni sınırlı, en çok 200 kayıt; fiyat ve tedarikçi taşımaz, hatalı parçada yalnız hatalı adet; stok, istasyon, malzeme, üretim emirleri ve sevkiyat `disari.ts` okumaları | EM-U15, `liste.test.ts` | EM-U15 (oku yoksa 403, bilinmeyen tür 400), koli `sevkiyat.oku` yoksa 403, T23 (görülmeyen emrin kaydı yok) |
| `GET /etiket-merkezi/raflar` | `etiket-merkezi.oku` | yalnız kullanımdaki raflar (pasif yok); kod, ad, bölüm kodu (#116) | EM-U15 | EM-U15 (sayfa işlemi yetmez 403) |
| `GET /etiket-merkezi/yazicilar` | `biri: oku, yazici-yaz` | doğrudan baskı nedeni adres ya da değer taşımaz (EM-9) | EM-U5 | EM-U5 (403) |
| `POST /etiket-merkezi/yazicilar/ac`, `/:id/guncelle` | `etiket-merkezi.yazici-yaz` | EM-8 tek IP, aralık içi, ad çözülmez; sürüm; ad tekil (409) | EM-U5, EM-U6 | EM-U5 (403), EM-U6 (aralık yok, dışı, ad) |
| `POST /etiket-merkezi/sablonlar/:anahtar/bas` | `etiket-merkezi.bas`, tekrar korumalı; okuması olmayan kişi (operatör) yalnız malzeme ve hatalı parça etiketi (`dar-basma.test.ts`, 4891 a) | EM-9, EM-10 her gönderimde yeniden; yalnız 9100; hata iletisi adres taşımaz | EM-U7, EM-U10 | EM-U7 (kapalı ayar, dosya yazıcısı, deneme dışı, adet, 403), EM-U8, EM-U10 (kayıtsız konum şablonu, türü uymayan kayıt) |
| `POST /etiket-merkezi/sablonlar/:anahtar/yazdir` | `etiket-merkezi.bas` ("Yazıcı için indir" ile aynı), tekrar korumalı | kart 2904: sunucu yazıcıya ve ağa bağlanmaz, yalnız yerleşim döner; EM-11, EM-12, EM-24 indirmeyle aynı; deftere yazıcısız `yazdirildi` satırı ve kayıt bağları | EM-U24, EM-U25 | EM-U24 (oku yetkisi 403, yetkisiz 403, örnek değerli gerçek şablon 400, tür uyuşmazlığı 400, 500 sınırı 400), EM-U25 (kısıt: yazıcısız satır yalnız `yazdirildi`) |
| `GET /etiket-merkezi/bekleyenler` | `etiket-merkezi.oku` | salt okuma; stok ve üretim emirleri `disari.ts` okumaları, 30 gün ve kaynak başına en çok 500 satır | EM-U21, EM-U23 | EM-U21 (403) |
| `POST /etiket-merkezi/bekleyenler/atla` | `etiket-merkezi.bas`; okuması olmayan kişi hatalı parça etiketini düşüremez (4891) | yalnız ekleme defteri; tür listesi sözleşmede, en çok seçim sınırı kadar kimlik; tekrar korumalı | EM-U22 | EM-U22 (403, 400) |
| `POST /etiket-merkezi/baskilar/:id/cikmadi` | `etiket-merkezi.bas`, tekrar korumalı | basma kararı basanındır (2223-4 a); yalnız ekleme defteri, baskı başına tek satır; hatalı, kayıtsız ve pencere dışı baskı 400; yeni işlem yok | EM-U44 | EM-U44 (403, 400, 404) |
| `GET /etiket-merkezi/baskilar` | `etiket-merkezi.oku` | defter yalnız eklenir (tetikleyici) | EM-U8 | EM-U8 (403, DELETE reddi) |

Denetim kaydı: yazıcı tanımı `degistiren_kisi_id` ve sürümle, her baskı defterde (kişi, zaman, sonuç) tutulur.
Açılış: `TMIV2_ETIKET_YAZICI_AGI` bozuk ya da kurum dışıysa sunucu açılmaz, ileti değeri söylemez (EM-8 ikinci test).
Roller (99 evet) kişiler göçlerinde: oku ve bas depo, planlama_proje, kalite, mudur, vardiya_sorumlusu; yazici-yaz ve sablon-yaz mudur ve yönetici; operatörde yok.
