# Güvenlik denetimi: projeler

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /projeler` | `sayfa.projeler` ya da `projeler.oku` | sayfalı, sıralama eşlemeden, arama joker kaçırılır | `yetki: ...`, `liste: ...` | `yetki: ...` (operatör 403, girişsiz 401) |
| `GET /projeler/:id` | aynı | yoksa 404 | `yetki: ...` | `yetki: ...` |
| `GET /projeler/firma-secenekleri` | `projeler.yaz` | yalnız aktif firma, en çok 20 | `PRJ-05 ...` | `yetki: ...` |
| `GET /projeler/siparis-secenekleri` | `projeler.yaz` | yalnız onaylı sipariş, en çok 20; tutar ve fiyat dönmez (no, firma adı, termin) | `PRJ-10 ...` | `PRJ-10 ...` (operatör 403) |
| `POST /projeler` | `projeler.yaz` | PRJ-01, 02, 04, 05; açan kişi ve zaman sunucudan; tekrar korumalı | `PRJ-01..05` | `yetki: ...` (kayıt sayısı değişmez) |
| `POST /projeler/:id/guncelle` | `projeler.yaz` | PRJ-03 (kod gövdede yok, tetikleyici), 04, 05, 06 sürüm, 08 (siparişe bağlı projede firma ve bağ değişmez); güncelleyen ve zaman sunucudan | `PRJ-03`, `PRJ-06`, `PRJ-08` | `PRJ-06` (409, 404), `PRJ-08` (400, tetikleyici), `yetki: ...` |
| `POST /projeler` | `projeler.yaz` | PRJ-01, 02, 04, 05; açan kişi ve zaman sunucudan | `PRJ-01..05` | `yetki: ...` (kayıt sayısı değişmez) |
| `POST /projeler/:id/guncelle` | `projeler.yaz` | PRJ-03 (kod gövdede yok, tetikleyici), 04, 05, 06 sürüm, 08 (siparişe bağlı projede firma ve bağ değişmez), 59 (tamamlanırken açık görevler gerekçeyle iptal; kişinin göremediği görev de iptal olur, yalnız sayısı yazılır, `projeler.gorev-yaz` aranmaz; görülen listeden farklıysa 409); güncelleyen ve zaman sunucudan | `PRJ-03`, `PRJ-06`, `PRJ-08`, `PRJ-59` | `PRJ-06` (409, 404), `PRJ-08` (400, tetikleyici), `PRJ-59` (400, 409), `yetki: ...` |
| `GET /projeler/siparis/:siparisId` | `sayfa.projeler` ya da `projeler.oku` | siparişin projeleri açılış sırasıyla; olmayan siparişte boş dizi | `siparişin projeleri: ...` | `PRJ-07 yetki: ...` (operatör 403) |
| `POST /projeler/siparisten/:siparisId/ac` | `projeler.yaz` | PRJ-07 yalnız onaylı sipariş (Siparişler `disari.ts` ile okunur), firma siparişten (gövdede firma yok sayılır), PRJ-01, 02, 04, 05; açan ve zaman sunucudan; tekrar korumalı | `PRJ-07 proje onaylı siparişten açılır: ...` | aynı test (taslak 400, olmayan 404), `PRJ-07 yetki: ...` (403, 401, kayıt açılmaz) |
| `GET /projeler/statuler` | `sayfa.projeler` ya da `projeler.oku` | bütün statüler (kapalılar dahil) ve serbest yazı izni | `PRJ-11 statü listesi: ...` | `yetki: ...` (operatör 403) |
| `POST /projeler/statuler` | `projeler.statu-ayar` | ad tekil (409), ton listeden; tekrar korumalı | `PRJ-11 statü listesi: ...` | `yetki: ...` (planlama 403) |
| `POST /projeler/statuler/:id/guncelle` | `projeler.statu-ayar` | sürüm (409), olmayan 404; silme yok, `etkin` kapatılır | `PRJ-11 statü listesi: ...` | aynı test (409) |
| `POST /projeler/statu-ayari/guncelle` | `projeler.statu-ayar` | tek satır, sürüm denetimli | `PRJ-11 statü listesi: ...` | `yetki: ...` |
| `GET /projeler/:id/yonetim` | `sayfa.projeler` ya da `projeler.oku` | statü, geçmiş, kilometre taşları, görevler, ilerleme; olmayan proje 404 | `PRJ-11 ...`, `PRJ-14 ...` | `yetki: ...` (operatör 403, girişsiz 401) |
| `POST /projeler/:id/statu` | `projeler.statu-yaz` | PRJ-11 (listeden etkin statü ya da izinle elle yazı); kişi ve zaman sunucudan; geçmiş yalnız eklenir (tetikleyici); tekrar korumalı | `PRJ-11 statü: ...` | aynı test (400, 422), `yetki: ...` (kalite 403) |
| `GET /projeler/sorumlu-secenekleri` | `projeler.gorev-yaz`, `sablon-yaz`, `hazirlik-dagit`, `uretim-emirleri.hazirlik-ayar`, `apqp-kapi` ya da `apqp-yaz` (4205 D1 künye ekibi) | etkin kişilerin kimliği ve adı (Kişiler `disari.ts`) | proje ekranı testi | `yetki: ...` |
| `POST /projeler/:id/kilometre-taslari` | `projeler.gorev-yaz` | PRJ-15 açık proje (kilitli okuma); tekrar korumalı | `PRJ-13 ...` | `PRJ-15 ...` |
| `POST /projeler/kilometre-taslari/:tasId/guncelle` | `projeler.gorev-yaz` | sürüm; taban gövdede yok (tetikleyici `projeler_kilometre_tasi_taban_donuk`) | `PRJ-13 ...` | aynı test |
| `POST /projeler/kilometre-taslari/:tasId/taban-yenile` | `projeler.gorev-yaz` | PRJ-13 gerekçe zorunlu, aynı tarih reddedilir, eski değer geçmişe; sürüm | `PRJ-13 ...` | aynı test |
| `POST /projeler/:id/gorevler` | `projeler.gorev-yaz` | PRJ-12, PRJ-15, PRJ-58; kilometre taşı ve önceki görev aynı projeden (bileşik yabancı anahtar); 4205 D3 isteğe bağlı APQP satırı: bilinen satır ve APQP'si açık proje (400), satırın ikinci etkin görevi 409 (`projeler_gorev_apqp_tekil`); tekrar korumalı | `PRJ-12 ...`, `PRJ-46 ...`, `tekrar koruması: ...` | `PRJ-12 ...`, `PRJ-15 ...`, `PRJ-46 ...` (satın alma 403) |
| `POST /projeler/gorevler/:gorevId/guncelle` | `projeler.gorev-yaz` | PRJ-12 (bitti: gerçek bitiş ve %100; önceki zinciri döngüsüz), PRJ-15, PRJ-58, sürüm | `PRJ-12 ...` | aynı test (409, 422) |

Bütçe alanı (PRJ-09) bütün okuma ve yazma uçlarında alan düzeyinde `finans.maliyet-oku` ile denetlenir: işlemi olmayana alan hiç gitmez, gövdesindeki bütçe yok sayılır, var olan değer kalır (`PRJ-09 bütçe gizliliği: ...`). `disari.ts` `projeGetir` bütçeyi de verir ve yetki denetlemez; tutarı gösteren çağıran uç `finans.maliyet-oku` ister.

Kullanıcı metni (ad, açıklama) React ile kaçırılarak basılır. Yalnız ekranda kalan kural: yok (kod alanının kilidi sunucuda da var).
Denetim kaydı: bütün yazmalar `uc()` üzerinden, tam gövdeyle.

3244 b: `GET /projeler/:id/siparis-kalemleri` proje okuma yetkisiyle siparişin kalemlerini verir; birim fiyat ve tutar cevaba hiç konmaz (proje okuyan fiyat görmeyebilir, 180). `POST /projeler/:id/bitis-bagla` `projeler.yaz` ister, gövdesi yalnız sürümdür; termin sunucuda siparişten kilitli okunur, kişi ve zaman sunucudan.
4020 c: `POST /projeler/:id/siparisler/ekle` ve `POST /projeler/:id/siparisler/:siparisId/cikar` `projeler.yaz` ister, gövde sürüm (ve eklemede sipariş kimliği); proje ve sipariş kilitli okunur. Eklenen sipariş onaylı, projeyle aynı firmanın ve başka aktif projeye bağsız olmalı; ana sipariş ve kalemine emir bağlı sipariş çıkmaz (emirler kablolanmış çözücüden; kayıtsızsa yazma reddedilir). Ana bağ veritabanında da silinmez (`projeler_proje_siparis_ana_silinmez`). Sipariş onayında `projeId` ile var olan projeye ekleme aynı kuralla Projeler'de yapılır; onaylayanın proje yazma yetkisi (3272-1 b) aranır.

## 4025: APQP kapı şartı takibi

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `POST /projeler/:id/apqp/kapilar/:faz/sartlar/:sira/kapat` | proje okuma, Görevlerim ya da `projeler.apqp-kapi` işlemlerinden biri | kişi şartın sorumlusu ya da `projeler.apqp-kapi` sahibi (serviste, değilse 403); yalnız aktif proje ve geçerli (yeniden açılmamış) kapının şartı (404); kapalı şart yeniden kapanmaz (409); satır kilitli; kapatan ve an sunucudan; hareket defterine yazılır (yalnız ekleme); tekrar korumalı | `PRJ-40 ...` | `PRJ-40 ...` (satın alma, operatör, başkasının şartı 403; olmayan 404; kapalı 409), `PRJ-41 ...` (yeniden açılmış kapı 404) |
| `POST /projeler/:id/apqp/kapilar/:faz/sartlar/:sira/geri-ac` | aynı | aynı kişi kuralı; gerekçe zorunlu (400; hareket tablosunda kısıt); açık şart geri açılmaz (409) | `PRJ-40 ...` | `PRJ-40 ...` (gerekçesiz 400, satın alma 403) |
| `GET /projeler/gorevlerim/sartlar` | Görevlerim işlemleri | yalnız kişinin sorumlu olduğu, aktif projede geçerli kapının açık şartları; proje kodu ve şart metni döner, başka proje alanı dönmez | `PRJ-41 ...` | `PRJ-41 ...` (girişsiz 401, başkasının şartı listede yok) |
| `POST /projeler/:id/apqp/kapilar/:faz/karar` (ek) | `projeler.apqp-kapi` | önceki geçerli kapılarda açık şart varken geç/şartlı karar `acikSartlaGec` onayı ister (409 ONAY_GEREKLI); onaylı kayıt `acik_sartla_gecildi` taşır; dur kararı sormaz | `PRJ-42 ...` | `PRJ-42 ...` |
| `POST /projeler/:id/apqp/kunye` (4205 D1) | `projeler.apqp-yaz` | sürüm denetimli (409); APQP'siz proje 404; aktif proje; ekip baştan yazılır: aynı kişi aynı alanda bir kez, en çok bir lider (400; `projeler_apqp_ekip_tek_lider`), yeni üye etkin kişi (400), ekipte kalan pasif üye düşürülmez; tekrar korumalı | `PRJ-44 ...` | `PRJ-44 ...` (satın alma 403, eski sürüm 409) |
| `POST /projeler/gorevler/:gorevId/apqp-kanit` (4205 D2) | `projeler.gorev-isle` | görevi göremeyen 404 (satın alma, kalite); içerik izni (yapan) gerekir; APQP satırına bağlı olmayan görev 400; belge no ≤60, rev ≤20, risk ≤500; tekrar korumalı | `PRJ-45 ...` | `PRJ-45 ...` (görmeyen 404, bağsız 400) |

Şart satırının kendisi (metin, sorumlu, son gün, kapı) tetikleyiciyle değişmez ve silinmez; yalnız kapanış sütunları değişir (`projeler_apqp_kapi_sarti_degismez`). Kademeli uyarıda kayıt numarası proje kodu, kapı ve sıradır; şart metni e-postaya girmez.
