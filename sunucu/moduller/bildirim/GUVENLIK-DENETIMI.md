# GUVENLIK-DENETIMI: bildirim

Bütün uçlar `oturum` ile herkese açıktır (222 a, yetki genişletme onaylı) ve yalnız oturumdaki kişinin satırına dokunur: adres ya da gövde kişi seçemez.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler` | `oturum` | `kisi_id = oturum`; sayfalı; durum süzgeci (gelen, okunmamis, onemli, arsiv) | `olay işlem sahiplerine gider ...` | oturumsuz 401; CAM başkasının satırını görmez (`başkasının bildirimi görünmez ...`) |
| `GET /bildirimler/sayac` | `oturum` | yalnız kendi okunmamış ve arşivlenmemiş satırları | bakım 1 okunmamış, acil | oturumsuz 401; CAM 0 |
| `GET /bildirimler/onaylar` (4455) | `oturum` | yalnız kendi onay görevleri (ONY-1 türleri); bekleyende bugün onay işlemini taşımadığı görev yok (ONY-2); sorgudaki kişi alanı yok sayılır; sayfa işlemi veri vermez; geçmişte yalnız kişinin kendi aldığı görevin sonucu ile karar verenin ve vekâleti verenin adı döner, karar notu dönmez | `onaylar-uc.test.ts` bekleyen, geçmiş gün sınırı, `ONY-3` | oturumsuz 401; başkasının satırı yok; yetkisi giden görev yok |
| `GET /bildirimler/onaylar/sayac` (4455) | `oturum` | bekleyen sayısı aynı süzgeçle | `onaylar-uc.test.ts` sayaç 2 | yetkisiz kişide 0 |
| `GET /bildirimler/bekleyen` (4875) | `oturum` | yalnız oturumdaki kişinin açık bildirimleri ve takibi; takip satırı kaynağı okuyabilene | `is-listesi/is-listesi-uc.test.ts` ISL-6, ISL-9 | ISL-5: başkasının işi dönmez; oturumsuz 401; ISL-10 |
| `GET /bildirimler/bekleyen/sayac` (4875) | `oturum` | aynı liste kuralı; kesilmez | `is-listesi/is-listesi-uc.test.ts` ISL-9, ISL-12 | ISL-5 |
| `GET /bildirimler/bilgi` (4875) | `oturum` | yalnız kişinin haber satırları; süzgeç sabit listeden | `is-listesi/is-listesi-uc.test.ts` ISL-11 | ISL-5; bilinmeyen süzgeç 400 |
| `POST /bildirimler/bilgi/tumunu-okundu` (4875) | `oturum` | yalnız kişinin okunmamış haberleri; işe dokunmaz | `is-listesi/is-listesi-uc.test.ts` ISL-6, ISL-7 | ISL-5: başkasının satırı değişmez |
| `POST /bildirimler/:id/okundu` | `oturum` | `WHERE id AND kisi_id = oturum`; zaman sunucudan | `okundu, tümünü okundu ve arşiv ...` | oturumsuz 401; başkasının kimliği 404 ve satır değişmez |
| `POST /bildirimler/tumunu-okundu` | `oturum` | yalnız kendi satırları | bakım 1 satır işaretler | CAM'ın çağrısı bakımın satırına dokunmaz; yöneticinin satırları bakımın işaretinden etkilenmez |
| `POST /bildirimler/:id/arsivle` | `oturum` | `WHERE id AND kisi_id = oturum`; arşiv okundu da sayar (kısıt `bildirim_kaydi_arsiv_okunmus`) | arşiv listesinde görünür, gelenlerde görünmez | oturumsuz 401; başkasının kimliği 404 |

- Sürüm denetimi yok: satırı yalnız sahibi değiştirir, iki kişinin düzenlediği kayıt değildir. Okundu ve arşiv yinelemede aynı sonucu verir (`coalesce`), tekrar koruması gerekmez.
- Veri kapsamı (iş merkezi) yok: bildirim iş merkezine bağlı kayıt değildir; açtığı kayıt kendi ekranının yetkisiyle açılır.
- Bildirim yazma uç değildir: yalnız `disari.ts` `bildirimGonder`, çağıranın transaction'ında. Alıcı gönderim anında yeniden sınanır (etkin, girişli, işlemi taşıyan).
- Yol yalnız uygulama içi adres (`kayitYoluMu` ve kısıt `bildirim_kaydi_yol_gecerli`); `//dis-site` reddedilir (test).
- Kullanıcı metni React ile kaçırılarak basılır. Denetim kaydı: yazma uçları çekirdeğin varsayılanıyla tam gövde.
- Gönderim ucu yok: satın alma belgeyi ve firmayı sunucuda çözer, Kime'yi pencereden (tek adres) ya da firma kartından alır (4452) ve `disari.ts` `belgeEpostasiKuyrugaAl` komutunu kendi transaction'ında çağırır; gönderen oturum kişisi, gövdede kişi yok. Komut özellik kapalıyken ve hesap yokken 409, CC kuralı, başlıkta satır sonu, tür ve 20 MB aşımında 400 verir (`BEP-05`..`BEP-07`). İş `bildirim-belge-epostasi-gonder` kişinin hesabıyla, yalnız ortamdaki sunucuya gönderir; son sonuçta içerik silinir (`BEP-08`).
- İş `bildirim-posta-hesabi-temizle` (saatte bir): hesap açamayan kişinin satırı silinir (`BEP-03`).
- Yalnız ekranda kalan kural: yok.

## Ekip çağrısı yönlendirmesi (298 a, yetki genişletme onaylı)

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler/cagri-yonlendirme` | `ayarlar.yaz` | ekip satırları ve rol seçenekleri | yönetici 200 | oturumsuz 401; müdür ve operatör 403 |
| `POST /bildirimler/cagri-yonlendirme/:ekip/degistir` | `ayarlar.yaz` | ekip sözleşme listesinden; gövde katı; rol var olmalı ve tekil (en çok 20); sürüm denetimi; değiştiren ve zaman sunucudan | sürüm artar, değiştiren yönetici | bilinmeyen ekip 400; `kisiId` alanı 400; olmayan ve yinelenen rol 400; eski sürüm 409 ve roller değişmez; müdür ve operatör 403 |

- Yetki genişletme (298 a): çağrı bildirimi işlemden değil rolden alıcı seçer; depo, kalite, bakım, müdür ve vardiya sorumlusu bugün görmedikleri
  çağrıyı alır. Bildirim yetki vermez ve yolsuzdur (açılan ekran yok); başlıkta yalnız ekip ve yer, metinde operatörün notu.
- Yeni işlem ve rol satırı yok: ekran ve uçlar Sistem Ayarları'nın `ayarlar.yaz` işlemini kullanır.
- `ekipCagrisiBildir` uç değildir; çağıranın transaction'ında yazar. Tetik Arkon'dadır (BASKA-MODUL-ISTEKLERI 6).
- Yalnız ekranda kalan kural: yok.

## Çağrı alıcıları okuması (Arkon isteği 8)

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler/cagri-yonlendirme/benim` | `oturum` | yalnız oturumdaki kişi; eşlemenin rol listesini ve başka kişiyi göstermez; alıcı seçimi çağrıyla aynı | rolü yönlendirilen kişi ekiplerini görür; eşleme değişince liste değişir | oturumsuz 401; yönlendirilmeyen rol boş liste; adresteki `kisiId` kişi seçtirmez |

- VARSAYIM: yetki genişletme sayılmadı; kişi yalnız kendi alacağı çağrı ekiplerini görür, bu bilgi ona zaten bildirimle gelir. Geri alma: uç kaldırılır, düşük.

## Bildirim alıcıları (760 c, 761 b; yetki modeli değişikliği onaylı)

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler/alicilar` | `ayarlar.yaz` | ekip çağrısı dışındaki türler, seçenek roller ve etkin girişli kişiler | yönetici 200, bütün türler | oturumsuz 401; bakım 403 |
| `POST /bildirimler/alicilar/:tur/degistir` | `ayarlar.yaz` | tür sözleşme listesinden (ekip çağrısı yok); gövde katı; rol var olmalı, kişi etkin ve girişli; tekil (en çok 20 rol, 50 kişi); sürüm denetimi, ilk yazım sürümsüz; ikisi boşsa seçim kalkar; değiştiren ve zaman sunucudan | seçim yazılır, sürüm ve değiştiren dolar | oturumsuz 401; bakım 403; ekip çağrısı ve bilinmeyen tür 400; fazla alan 400; olmayan rol ve kişi, yinelenen rol 400; eski sürüm ve ayarlı türe sürümsüz yazım 409, alıcılar değişmez |

- Yetki modeli değişikliği (760 c, 761 b): seçim yapılmış türde alıcı işlemden değil seçilen rol ve kişiden gelir; yönetici her işlemi taşısa da seçilmediyse almaz.
  Seçimsiz türde bugünkü işlem kuralı aynen geçer; göç tabloları boş açar, kurulu sistemde alıcı değişmez.
- Rol ya da kişi seçmek yetki vermez: bildirimin açtığı ekran kendi yetkisini sorar. Seçilen rol türün ekranını açamıyorsa kişi bildirimi görür ama ekranı açamaz (UYUM-BORCU 9).
- Yeni işlem ve rol satırı yok: ekran ve uçlar Sistem Ayarları'nın `ayarlar.yaz` işlemini kullanır.
- Kayda bağlı alıcı (talebi açan, istasyona atanmış kişi) çağıran modülden gelir, seçimden bağımsızdır.
- Yalnız ekranda kalan kural: yok.

## Elle bildirim ve ekran ortası (2147, kararlar 2147-1 a, 2147-2 c, 2147-3 a)

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler/ortada` | oturum | yalnız oturumdaki kişinin satırları; onay isteyen onaylanana, onaysız olan okunana dek; geri çekilen ve bitişi geçen yayın gelmez | herkese yayın, istasyon, otomatik acil | oturumsuz 401; yazan kendi yayınını görmez |
| `POST /bildirimler/:id/onayla` | oturum | yalnız kişinin onay isteyen satırı; zaman sunucudan, ilk onay korunur | onay sonrası ortadan düşer | oturumsuz 401; başkasının satırı 404; onay istemeyen 400 |
| `POST /bildirimler/:id/arsivle` (değişti) | oturum | onay bekleyen satır arşivlenemez (BIL-15) | onaydan sonra 200 | onaysız 400 |
| `GET /bildirimler/yayinlar/hedefler` | `bildirim.yayinla` | roller, etkin istasyonlar, etkin girişli kişiler | yönetici 200 | operatör, kalite, müdür 403 |
| `POST /bildirimler/yayinlar/yayinla` | `bildirim.yayinla`, tekrar korumalı | gövde katı; tür, simge ve hedef türü listeden; hedef var olmalı; herkese yayında hedef yok, ötekinde en az bir; zaman en çok 90 gün ileri, bitiş sonra; görseli yalnız yükleyen bağlar (png, jpeg, webp, 5 MB); yazan, zaman ve alıcılar sunucudan; yazan kendi yayınını almaz | herkes, rol, kişi, istasyon, ileri tarihli, görselli | 403 (yetkisiz roller); istek kimliksiz 400; aynı kimlik ikinci kez yazmaz; olmayan rol, istasyon, kişi 400; tutarsız hedef 400; geçersiz zaman 400 |
| `POST /bildirimler/yayinlar/:id/geri-cek` | `bildirim.yayinla` | yalnız yazan; bir kez | geri çekilen ortadan düşer | yetkisiz 403; ikinci kez 409 |
| `GET /bildirimler/yayinlar` | `bildirim.yayinla` ya da `bildirim.yayin-oku` | yayınlayan kendininkini, rapor işlemi olan hepsini görür; okuyan ve onaylayan sayıları sunucudan | yönetici liste | yetkisiz roller 403 |
| `GET /bildirimler/yayinlar/:id/alicilar` | `bildirim.yayinla` ya da `bildirim.yayin-oku` | aynı görme kuralı; göremeyene 404 | rapor satırı onay zamanıyla | (rapor işlemi olmayan başkası 404, BIL-14 saf) |
| `GET /bildirimler/yayinlar/:id/gorsel` | oturum | yalnız alıcı, yazan ya da rapor işlemi olan; yerel depodan | alıcı ve yazan 200 | alıcı olmayan 404 |

- Yetki modeli değişikliği: iki yeni işlem (`bildirim.yayinla`, `bildirim.yayin-oku`); göç rol x işlem satırı yazmaz (2147-2 c), başta yalnız yönetici taşır.
  Test `2147-2 c: işlemler hiçbir role göçle verilmedi ...` satır yokluğunu ölçer.
- Davranış değişikliği (2147-3 a): otomatik acil bildirim (ekip çağrısı, makine durdu, teslim riski, güvenlik alarmı) ortadaki listeye girer; onay istemez. Ekran Y2'de gelir.
- Görsel dosya modülünün yerel deposundadır (`medyaTutamagi('bildirim')`); dış servis yoktur.
- Yalnız ekranda kalan kural: yok.

## Belge e-postası (4425 a)

Satın alma belgesi gönderenin kendi posta hesabıyla gider. Kullanıcı adı İK'daki iş e-postasıdır; parola şifreli durur (anahtar yalnız
`TMIV2_POSTA_HESAP_ANAHTARI`), hiçbir cevapta, kayıtta ve hata metninde yer almaz. Özellik ayarla (`bildirim.belge-epostasi`, varsayılan kapalı),
anahtarla ve posta adresiyle açılır.

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /bildirimler/posta-hesabim` | `satin-alma.yaz` | yalnız oturum kişisinin hesabı; adres İK'dan; parola alanı yok | `BEP-02: hesabım adresi İK'dan ...` | oturumsuz 401; satın almada yazmayan 403; kişi seçen parametre yok |
| `POST /bildirimler/posta-hesabim/kaydet` | `satin-alma.yaz` | yalnız oturum kişisi; gövde katı, parola gizli (denetimde `[gizli]`); anahtar yoksa 409; İK adresi yoksa 409; şifreli, AAD kişi kimliği; cevapta parola yok | `kişi kendi parolasını girer ...` | bakımcı 403; anahtar yok 409 ve satır yok; adressiz 409 (`BEP-03`) |
| `POST /bildirimler/posta-hesabim/sil` | `satin-alma.yaz` | yalnız oturum kişisinin satırı | `kişi kendi hesabını siler ...` | hesap yoksa 404 |
| `POST /bildirimler/posta-hesabim/dene` | `satin-alma.yaz` | yalnız oturum kişisinin hesabı, yalnız kendi adresine; 'yok' kipinde ve izinsiz alan adında bağlanmaz; neden metni parola ve anahtar taşımaz; sonuç hesaba | `BEP-04: deneme ...` | hesabı olmayan (başkasının hesabı kayıtlı olsa da) 409 (`T5: ...`); kopyalanan şifreli parola çözülmez |
| `GET /bildirimler/eposta/hesaplar` | `bildirim.eposta-yonet` | etkin, girişli, satın almada yazan kişiler; parola alanı yok | yönetici 200 | satın almacı 403 (`hesap listesi ve belge şablonları ...`) |
| `POST /bildirimler/eposta/hesaplar/:kisiId/parola` | `bildirim.eposta-yonet` | kişi adına parola; kişi etkin, satın almada yazan, İK adresli olmalı; kaydeden yönetici yazılır; cevapta parola yok | `T5: yönetici kişi adına parola girer ...` | satın almacı 403; bakımcı 409; olmayan kişi 404 |
| `POST /bildirimler/eposta/hesaplar/:kisiId/sil` | `bildirim.eposta-yonet` | kişinin hesabı silinir | `kişi kendi hesabını siler; yönetici ...` | hesap yoksa 404 |
| `GET /bildirimler/eposta/belge-sablonlari` | `bildirim.eposta-yonet` | satır yoksa kod varsayılanı | yönetici 200 | satın almacı 403 |
| `POST /bildirimler/eposta/belge-sablonlari/:tur/degistir` | `bildirim.eposta-yonet` | tür sabit listeden; gövde katı; konu ve CC'de satır sonu yok; CC yalnız şirket alan adı; sürüm koşullu (eski sürüm 409); yazan kişi kaydedilir | `BEP-01: kayıtlı şablon ...` | satın almacı 403 (`T9: ...`); izinsiz CC ve satır sonlu konu 400, şablon değişmez (`BEP-09: varsayılan CC ...`) |
| `POST /bildirimler/eposta/belge-sablonlari/:tur/ekler/ekle` | `bildirim.eposta-yonet` | yalnız yüklenmiş içerik (özet); tür içerikten, yalnız PDF, resim, Office; en çok 5 dosya, toplam 10 MB; ad başlığa girer | `BEP-09: sabit ek ...` | satın almacı 403; tür dışı dosya ve yüklenmemiş özet 400, bağ yok |
| `POST /bildirimler/eposta/belge-sablonlari/:tur/ekler/:ozet/sil` | `bildirim.eposta-yonet` | yalnız o türün bağı kalkar; içerik `dosya` modülünün çöp toplamasına kalır | `BEP-09: sabit ek ... silinir` | bağ yoksa 404 |

- Yalnız ekranda kalan kural: Profilim kartı yalnız satın almada yazan kişide görünür (uç da aynı işlemi ister; kişiyi oturumdan alır).
