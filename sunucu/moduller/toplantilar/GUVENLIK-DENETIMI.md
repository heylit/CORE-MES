# Güvenlik denetimi (toplantilar)

Okuma uçları `oturum` (sahiplik `kendi`): kişi düzenlediği ya da katıldığı toplantıyı görür, `toplantilar.oku` hepsini (3448-2 a).
Bütün yazma uçları `toplantilar.yaz`; rol dağılımı yapılmadı, işlem yalnız yönetici rolündedir. Testler `toplantilar.test.ts`, `uc-yetkisi.test.ts`.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| GET /toplantilar | oturum | yaklaşan/geçmiş; işlemi olmayan yalnız kendi toplantıları | katılımcı kendi toplantısını listede görür | yabancının listesinde yok |
| GET /toplantilar/:id | oturum | TOP-6 | katılımcı ve düzenleyen açar | yabancı ve çıkarılan katılımcı 403 |
| GET /toplantilar/cakismalar | toplantilar.yaz | TOP-30; en çok 50 satır; yalnız kişi ya da yer adı ile saat döner, öteki toplantının başlığı, kimliği ve katılımcıları dönmez | toplantilar.test.ts "TOP-30" | uc-yetkisi; aynı test (bitiş başlangıçtan önce 400) |
| GET /toplantilar/konu-ara | toplantilar.yaz | yalnız açık kayıt, en çok 20; RFQ, sipariş ve malzeme okuyanın işlemine göre, yoksa boş liste (TOP-24) | uc-yetkisi | uc-yetkisi; toplantilar.test.ts "ilgili kayıt araması (4142-1)" |
| POST /toplantilar | toplantilar.yaz | TOP-1, konu ve kişi FK; TOP-26 ilgili kayıt: RFQ, sipariş, malzeme okuma işlemi (yoksa 400, varlık sızmaz), tür FK; davet bildirimi | açılır, davet gider | tek gün dışı ve ters süre 400, olmayan proje reddedilir, katılımcı 403 |
| PUT /toplantilar/:id | toplantilar.yaz | TOP-2, sürüm; TOP-26 yalnız yeni bağlanan ilgili kayıt denetlenir, okuyanın göremediği eski kayıt korunur, göremediği ana kayıt yalnız "gizli" ile kalır (değiştirme 400), gizliler dahil en çok 10; TOP-10 bildirimleri | değişir, sürüm artar | eski sürüm 409, yapılan toplantı 409 |
| POST /toplantilar/:id/iptal | toplantilar.yaz | TOP-2, neden zorunlu | iptal, katılımcıya bildirim | ikinci iptal 409 |
| POST /toplantilar/:id/yapildi | toplantilar.yaz | TOP-3 | başlamış toplantı | başlamamış 400 |
| POST /toplantilar/:id/kararlar, /aksiyonlar | toplantilar.yaz | TOP-4; karar yalnız eklenir (tetikleyici) | yazılır | iptalde 409, katılımcı 403 |
| POST /toplantilar/:id/aksiyonlar/:aksiyonId/durum | oturum, kendi; serviste `toplantilar.yaz` ya da (TOP-33) aksiyonun sorumlusu, yalnız "bitti" | toplantıyı görmek şart; sürüm; sorumluda açık aksiyon, iptal edilmemiş toplantı ve kendi görevi; TOP-28: aksiyonun açık görevi de kapanır (ayrıca `projeler.gorev-yaz` istenmez, aksiyonu kapatabilen görevini de kapatır), kontrol edeni olan ve kanıtı eksik görev kapanmaz | bitti, görevi de biter | uc-yetkisi; kontrollü ve kanıtsız görev 409 |
| POST /toplantilar/:id/aksiyonlar/:aksiyonId/gorev | toplantilar.yaz | TOP-5, sürüm ve tekil dizin; proje açık olmalı | görev açılır | projesiz 409, ikinci çevirme 409 |
| GET /toplantilar/:id/cizimler | biri: sayfa.cizimler, belge-merkezi.oku (CIZIM_GOREN_ISLEMLER) | TOP-6 + TOP-22; uç Çizim Merkezi okuma işlemi ister (ADR 0007 madde 4: oturum listesine girmez); servis ayrıca belge-merkezi/disari ile denetler | okuyan katılımcı görür | çizim işlemi olmayan 403 (ekran istek atmaz, yetki cümlesi), yabancı 403 |
| GET /toplantilar/:id/cizim-secici | toplantilar.yaz | TOP-22; arama ve öneri belge-merkezi/disari ile okuyana göre süzülür | konu emrinin parça çizimi önerilir | okuma işlemi olmayan 403, uc-yetkisi |
| POST /toplantilar/:id/cizimler | toplantilar.yaz | TOP-22; yalnız yayındaki ve okunabilen revizyon (görülmeyen 404, varlık sızmaz), PDF/3B, açık tutanak, tekrar 409; tekrar korumalı | bağlanır | taslak ve görülmeyen 404, tür dışı 400, kapalı 409, ikinci bağ 409 |
| POST /toplantilar/:id/cizimler/:cizimId/kaldir | toplantilar.yaz | TOP-22; açık tutanak; işaretli çizim 409 (TOP-23) | kaldırılır | kapalı 409, toplantıyı görmeyen 403, işaretli 409 |
| GET /toplantilar/:id/cizimler/:cizimId/isaretler | biri: sayfa.cizimler, belge-merkezi.oku | TOP-6 + TOP-23; uç Çizim Merkezi okuma işlemi ister, servis ayrıca belge-merkezi/disari ile denetler; başka toplantının çizimi 404 | okuyan katılımcı görür, değiştirebilir yalnız yazanda | çizim işlemi olmayan 403, yabancı 403, başka toplantı 404 |
| POST /toplantilar/:id/cizimler/:cizimId/isaretler | toplantilar.yaz | TOP-23; şema (sonlu, sınır, renk, uzunluk, en çok 500 nokta), okuma işlemi (403), açık tutanak (409), yalnız PDF (400); tekrar korumalı | işaret ve not eklenir | şema dışı 400, kapalı 409, 3B 400, okuma işlemsiz 403, yabancı 403 |
| POST /toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/degistir | toplantilar.yaz | TOP-23; yalnız yazan (403), sürüm (409), açık tutanak | işaret ve not değişir | başkasının işareti 403, eski sürüm 409, başka çizimin işareti 404 |
| POST /toplantilar/:id/cizimler/:cizimId/isaretler/:isaretId/sil | toplantilar.yaz | TOP-23; yalnız yazan (403), sürüm (409), açık tutanak | işaret silinir | başkasının işareti 403, eski sürüm 409 |

E-postaya gündem, karar ve aksiyon metni girmez; yalnız başlık, zaman, yer, bağlı kayıt no ve düzenleyen (ADR 0015 md 6, 3448 onay a).
