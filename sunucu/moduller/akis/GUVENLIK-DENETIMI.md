# GUVENLIK-DENETIMI: akis (kart #1338)

Modül yalnız okur; yazma ucu, tablo ve göç yoktur. Dokuz uç `uclar.ts`'te `uc({...})` ile tanımlı; GET salt okunur tek görüntüde koşar.
Başka modülün verisi yalnız sahiplerinin `disari.ts` fonksiyonlarıyla okunur; veri kapsamı (iş merkezi) süzgeci uygulanmaz (aşağıda).

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /akis/emirler` | `sayfa.akis` | yalnız okuma; arşiv dışı iş emirli emirler | AKS-U1 (yönetici 200) | AKS-U1 (operatör 403) |
| `GET /akis/emirler/:id` | `sayfa.akis` | yalnız okuma; olmayan emir 404 | AKS-U1, AKS-U2 | AKS-U1 (operatör 403, 404) |
| `GET /akis/refakat-kartlari` | `sayfa.akis` ya da `akis.kart-oku` (1870) | yalnız okuma; en çok 50 kart, olmayan kart listede yok | AKS-U3 (yönetici, depo 200) | AKS-U3 (operatör 403, 51 kart 400) |
| `GET /akis/refakat-kartlari/:id` | `sayfa.akis` ya da `akis.kart-oku` (1870) | yalnız okuma; olmayan kart 404 | AKS-U3 (yönetici, depo 200) | AKS-U3 (operatör 403, 404); depo `/akis/emirler` 403 |
| `GET /akis/siparisler/:id` | `siparisler.oku` (3429-1) | yalnız okuma; fiyat yok, fatura yalnız durumuyla; termin riski yalnız gün sayısı (3429-2 D); olmayan sipariş 404 | SPA-U1 (müdür 200) | SPA-U1 (cam 403, 404) |
| `GET /akis/siparis-asamalari` | `siparisler.oku` (3429-1) | yalnız okuma; en çok 100 kimlik, olmayan sipariş listede yok, bozuk liste 400 | SPA-U1 | SPA-U1 (cam 403, 400) |
| `GET /akis/uretim-akisi` | adımlı emir okuma (`ADIMLI_OKUMA_ISLEMLERI`) | yalnız okuma; kapanış, kalite (uygunsuzluk dahil), sevk, terminal yansıması, SmartES, paket ve emirsiz stok satırları kendi okuma yetkisiyle, yetkisizde sayıya da girmez; `emirId` (5425) her kaynağın SQL'inde daraltır, olmayan emir 404, adımsız emirde adımla süzen kaynak satır vermez; refakat kartından yalnız numara; kartsız başlatmanın isteği, izni ve ret gerekçesi emrin kaydı olarak emri okuyan herkese görünür | UA-2, 5425-1, 5425-6 | UA-1, 5425-2 (operatör 403, 404, 400), T10 (U4) |
| `GET /akis/uretim-akisi/csv` | adımlı emir okuma (listeyle aynı) | listeyle aynı okuyucular; sınırı ya da okuma bütçesini aşan istek 413, yarım liste yok | 4276-3b, 5425-1 | 4276-3b, 5425-2 (operatör 403) |
| `GET /akis/uretim-akisi/yerler` | adımlı emir okuma (`ADIMLI_OKUMA_ISLEMLERI`, liste ile aynı; 4248 G5) | yalnız okuma; yön `nereden`/`nereye`, adım kimliği pozitif tam sayı, bozuk sorgu 400; seçimi yazan uçlar kendi yetkisini ister | UA-G5-1 (planlama 200) | UA-G5-1 (operatör 403, 400) |

Yalnız ekranda kalan kural: yok. Kullanıcı metni React ile kaçırılarak basılır.
Açık konu: iş merkezine bağlı kayıtların kapsam süzgeci (`kapsamSuzgeci`) liste ucuna uygulanmadı; sayfa yönetim ve planlama rollerine verilecek
(öneri). Kapsamlı role verilecekse bağlamada eklenir (UYUM-BORCU madde 2).
