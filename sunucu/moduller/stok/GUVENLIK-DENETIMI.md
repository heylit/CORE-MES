# GUVENLIK-DENETIMI: stok (kart #206, dal 206-stok-depo)

Oturtmada yazıldı (teslimde yoktu). Kaynak: `uclar.ts`, `servis.ts`, testler `stok.test.ts` (gerçek PostgreSQL) ve `istemci/src/moduller/stok/stok.test.tsx`.
Her uç `uc({...})` ile; kişi ve zaman sunucudan (`kullanici.id`, sütun varsayılanları). Aşama 1'de işlemler yalnız yöneticidedir; rol x işlem satırları Aşama 2'de, onayla.
"Test" sütunu test başlığının başıdır (DEP numarası); parantezdeki durum kodları test başlığından ve teslim belgelerinden alındı, satır satır doğrulanmadı (VARSAYIM). YOK: o yön için test yok (borç, UYUM-BORCU "kullanıma açmadan önce").
Okuma uçları (ST5, Aşama 2 tur 1) `{ biri: ['sayfa.stok', ...STOK_ISLEMLERI] }`; yalnız `GET /stok/menu-sayaclari` `oturum`. Ortak reddeden test: "yetki (ST5)" girişsiz 401, operatör 403, kalite 200.
Tekrar korumalı yazma uçları: mal kabul, üretim girişi, taşıma, çıkış, sayım, sepete ekleme, teslim, stoktan düşüm, toplama açma; test "tekrar koruması" (aynı kimlik tek belge, kimliksiz 400).
Veri kapsamı (DEP-36): üretime sarf (`/stok/cikis` emirli, `/stok/sepet/stoktan-dus`) emrin iş merkezine göre; test "DEP-36" (kapsam dışı 403, hiçbir şey yazmaz).
Eksiye düşüm onayı (1387 a, kart #1414): `eksiOnay: true` taşıyan yazma uçları (mal kabul, düzeltme, taşıma, çıkış, tekil ve toplu geri alma, sepet teslimi, stoktan düşüm, toplama adımı) ayrıca `stok.eksi-onayla` ister, yoksa 403; test "1387 a eksiye düşüm onayı". Akışın yazdığı hareket Stok Merkezi'nden geri alınmaz (1388 a, 409). Her hareket fişe bağlıdır; fişsiz hareket veritabanında reddedilir (1385 a).

## Okuma uçları (`sayfa.stok` ya da bir stok işlemi)

| Uç | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `GET /stok/is-kutusu` | sayılamayan madde null | menü (K6) | yetki (K3) girişsiz 401 (ortak) |
| `GET /stok/menu-sayaclari` | sayı kişinin işlemine göre süzülür: `stok.giris` olmayana mal kabul sayısı null | menü (K6) | menü (K6): satın almacıda `mal-kabul` null |
| `GET /stok/panel` | stok değeri yok (maliyet tutulmaz) | panel, DEP-34 | YOK |
| `GET /stok/deger?yontem=` | 1382 d: yöntem yalnız `guncel_kg`, `son_alis`, `hareketli_ortalama` (varsayılan güncel kg); değer yalnız `finans.oku` olana hesaplanır, değilse `degerGorunur: false`, değerler null; fiyat satın almanın `disari.ts`'inden | "1382 d stok değeri", "1382 d güncel kg" | "1382 d stok değeri": depo `degerGorunur: false`, bilinmeyen yöntem 400 |
| `GET /stok/panel/aylik-deger?ay=&yontem=` | ay 1-24, yöntem yukarıdaki gibi; değer yalnız `finans.oku` olana | "#1079, 1382 d aylık" | aynı test: depo `degerGorunur: false`, `ay=25` 400 |
| `GET /stok/depolar` | — | YOK | YOK |
| `GET /stok/konumlar`, `/:id` | sayfalı liste | DEP-09/13 | YOK |
| `GET /stok/konum-malzemeleri` | 2224: yalnız aktif konumdaki artı bakiye; geliş hareketten, yoksa null | `konum-malzemeleri.test.ts` (depo 200) | `konum-malzemeleri.test.ts` (girişsiz 401, operatör 403) |
| `GET /stok/isler` | 4470 D2: stok okuma kümesi; satır yalnız kaynağının bugünkü okuma yetkisini taşıyana (kurallar `IS_KAYNAK_OKUMASI`: sipariş stok.giris/plan.planlama-oku, sevk stok.cikis/giris, teslim stok.istek, sayım farkı stok.sayim/sayim-onayla, defter farkı stok.eksi-onayla), eylem yalnız eylem ucunun işlemini taşıyana (`isEylemiIslemleri`); istek ve toplama kaynağın kendi istasyon kapsamıyla; fiyat ve tutar yok; okunamayan kaynak 200 içinde adıyla | `depo-isleri.test.ts` (depo satırları, sayılar), `depo-isleri-kurallar.test.ts` (6b tablosu, eylem süzgeci) | `depo-isleri.test.ts` (girişsiz 401, stok okuması olmayan 403, yalnız sayfa.stok kendi okumalı kaynağı ve eylemi görmez) |
| `GET /stok/malzeme-miktarlari` | 3582: en çok 50 kart; istek seçicisiyle aynı miktar tanımı; stoklanmayan ya da bulunmayan kartta null | `malzeme-miktarlari.test.ts` (depo 200) | `malzeme-miktarlari.test.ts` (girişsiz 401, stok okuması olmayan 403, 51 kart 400) |
| `GET /stok/dis-firmalar` | 4707: stok okuma kümesi; koordinat yalnız `musteri-tedarikci.oku`, termin ve gecikme yalnız `satin-alma.oku` olana (yoksa null); fabrikamızın konumu stok okuyana açık (yalnız koordinat); alan listesi kapalı (strict): açık adres, telefon, e-posta, vergi no, fiyat yok; miktar yalnız bakiye; kaynak başına tek toplu sorgu | `dis-firmalar.test.ts` (yalnız sayfa.stok 200), `fason-iki-adim.test.ts` "4707" | `dis-firmalar.test.ts` (girişsiz 401, stok okuması olmayan 403; koordinat, termin null) |
| `GET /stok/uretim-girisi-tablosu` ve `/:isEmriId/kayitlar` | 4770: üretim emri okuma kümesi (`ADIMLI_OKUMA_ISLEMLERI`); stok okuması gerekmez, stok miktarı ve konum taşımaz; alan listesi kapalı (strict): müşteri, sipariş, fiyat yok; fason firma adı elle giriş listesindeki gibi açık; hiçbir şey yazmaz; sorgu sayısı emirle büyümez | `uretim-girisi.test.ts` "K3 (T4)", "K5a"; `sunucu/toplu-okuma-buyumesi.test.ts` | `uretim-girisi.test.ts` "K3 (T4)" (girişsiz 401, okuması olmayan 403), "K12" (olmayan operasyon 404) |
| `GET /stok/raflar`, `/:id` | sayfalı liste; matris | DEP-14/12/13 | YOK |
| `GET /stok/malzemeler`, `/:id`, `/:id/ozet` | ad malzemeler `disari.ts`'ten; stoksuz malzeme uydurulmaz; liste stok okumasına ek `sayfa.rota` ile de açılır (Rota > Stok, 746, 3 a), `/:id` ve `/:id/ozet` açılmaz | DEP-28, "yetki (746, 3 a)" | "yetki (746, 3 a)": yalnız `sayfa.rota` olan `/:id` 403, mal kabul 403 |
| `GET /stok/malzemeler/:id/cikis-onerisi` | en eski giriş; bakiye yoksa veri yetersiz (DEP-05, DEP-08) | DEP-05/08 | DEP-05/08 (bakiyesiz: veri yetersiz) |
| `GET /stok/malzemeler/:id/goz-onerisi` | DEP-34 | panel, DEP-34 | YOK |
| `GET /stok/partiler`, `/:id/iz` | parti izi emirden partiye (DEP-25) | DEP-47/48/25 | YOK |
| `GET /stok/mal-kabuller`, `/:id` | saf hizmet satırında konum ve hareket boş; fason satırında giden kart, kutu ve siparişin hizmet kartı | DEP-53, DEP-58 | YOK |
| `GET /stok/mal-kabul-satirlari` | 2890: satır düzeyi, lotun bugünkü konum ve kalite bakiyeleri; kişi adı belge listesindeki gibi; fiyat yok; sipariş no ve tedarikçi yalnız `stok.giris` ya da `satin-alma.oku` olana, öteki okuyana null | `kabul-satirlari.test.ts` | `kabul-satirlari.test.ts` (girişsiz 401, operatör 403, kalite sipariş ve tedarikçi null) |
| `GET /stok/uretim-emirleri/:id/tamamlama` | olmayan emir 404, ürün kartsız eski emir 422; miktarlar stoktan ve emrin ihtiyacından, uydurulmaz | emir tamamlama | emir tamamlama (olmayan emir 404) |
| `GET /stok/acik-siparis-satirlari` (`stok.giris` ya da `plan.planlama-oku`) | satın almanın açık satırları; kartın türü (`malzemeTur`) malzemelerden, kartsız kalemde null; fiyat taşımaz; Planlama malzeme planı ve terminler okur (746, 3 a) | ST2, DEP-58, "yetki (746, 3 a)" | ST2 (kalite 403); "yetki (746, 3 a)": girişsiz 401, yalnız `plan.planlama-oku` olan stok listesi 403 ve mal kabul 403 |
| `GET /stok/hareketler` (stok okuma ya da `sayfa.rota`) | süzgeçsiz istekte toplam null; Rota > Stok son hareketleri okur (746, 3 a) | hareket listesi sayfalı, "yetki (746, 3 a)" | yetki (K3) girişsiz 401; "yetki (746, 3 a)": yalnız `sayfa.rota` olan yazamaz |
| `GET /stok/kod-coz` | bilinmeyen kod uydurulmaz (DEP-55) | DEP-55 | DEP-55 (bilinmeyen kod) |
| `GET /stok/fisler`, `/:id` | fiş değişmez | DEP-54/40/41 | YOK |
| `GET /stok/toplamalar`, `/:id` | kapsam: teslim yeri kapsam dışı istasyon olan liste listede yok, tekil 403; teslim yeri istasyon olmayan süzülmez; `stok.transfer` olan süzülmez (3094 a) | DEP-42/56, STK-K3 | STK-K3 (toplama izniyle kapsam dışı 403, depocu hepsi) |
| `GET /stok/yerlesim` | — | DEP-57 | YOK |
| `GET /stok/ara` | bilinmeyen sonuç uydurulmaz | stok içi arama | YOK |
| Genel arama kaynakları `parti`, `konum` (`disari.ts` `kayitAramaKaynaklari`, kart 1234) | çekirdek `/arama` kişide `sayfa.stok` ya da bir stok işlemi yoksa kaynağı çağırmaz; yalnız okur; joker karakter kaçırılır; pasif konum ve raf gelmez | `kayit-aramasi.test.ts` (gerçek PostgreSQL) | `kayit-aramasi.test.ts`: stok işlemi olmayan (ör. yalnız `uretim-emirleri.ara-istasyon`) ve işlemsiz kişi için kaynak çağrılmaz |
| `GET /stok/sayim-bekleyenler` | süre `stok.sayim-hatirlatma-gun` ayarından; boşken liste boş, `gun` null (DEP-15) | DEP-15 | YOK |
| `GET /stok/refakat-partileri/:id/akis` (stok okuması ya da `stok.istek`, 4652 D1) | kartın teslim zinciri: yer, miktar, durum, gönderen ve alan adı; fiyat ve tutar yok; iş merkezi kapsamı süzülmez (`/satirlar` gibi); `/iz` ve `/kart` stok okumasında kalır | `teslim-zinciri.test.ts` (operatör 200, cevap depoyla aynı) | aynı test: işlemsiz rol 403, oturumsuz 401, operatör `/iz` ve `/kart` 403 |
| `GET /stok/ozet` (oturum) | her alan kendi işlemiyle; yetkisize null, hesaplanmaz | stok özeti | stok özeti (girişsiz 401, operatörde hepsi null, satın almada istek ve sayım null) |
| `GET /stok/malzeme-istekleri`, `/:id` | karşılanan teslimden önce null; kapsam: kapsam dışı istasyonun isteği listede yok, tekil 403; istasyonsuz istek süzülmez; `stok.transfer` olan süzülmez (3094 a), istasyondan istenen yine görünmez | malzeme isteği, STK-K1 | STK-K1 (toplama izniyle kapsam dışı 403, depocu hepsi, sayaç) |

## Yazma uçları

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `POST /stok/konumlar` | `stok.konum-yaz` | kod tekil (kısıt); tür `kabul`, `depo_zemini`, `fason` (DEP-58) | DEP-09/13, DEP-58 (fason kutusu) | YOK |
| `POST /stok/konumlar/:id/duzenle` | `stok.konum-yaz` | sürüm (`surumluGuncelle`) | YOK | YOK |
| `POST /stok/konumlar/:id/pasif-yap` | `stok.konum-yaz` | sürüm; stoklu konum pasife alınamaz (bileşik yabancı anahtar, DEP-13); haritaya bağlı, sabit, raf gözü ve istasyon konumu kapanmaz, konuma açık iş varken kapanmaz, son açık karantina yalnız `uyariOnay` ile (STK-4684) | DEP-09/13, `konum-pasif.test.ts` | DEP-09/13 (stoklu konum 409), `konum-pasif.test.ts` |
| `POST /stok/raflar` | `stok.raf-yaz` | kod biçimi, ölçü, kat aralığı (kısıtlar) | DEP-14/12/13 | yetki (K3): depo 403 |
| `POST /stok/raflar/:id/duzenle` | `stok.raf-yaz` | sürüm (DEP-29); göz kimliği korunur | DEP-14/12/13 | DEP-29 (eski sürüm 409) |
| `POST /stok/raflar/:id/pasif-yap` | `stok.raf-yaz` | sürüm; stoklu göz kapatılamaz | DEP-14/12/13 | DEP-14/12/13 (409) |
| `POST /stok/malzemeler/:id/ayar-duzenle` | `stok.malzeme-ayari` | sürüm; varsayılan konum aktif olmalı (DEP-59) | DEP-28 DEP-59 | DEP-59 (olmayan ve pasif konum 422) |
| `GET /stok/malzeme-kart-bilgileri` | `oturum` | yalnız kritik seviye ve varsayılan konum kodu; sayfalı | DEP-60 (operatör 200) | DEP-60 (oturumsuz 401) |
| `POST /stok/mal-kabul` | `stok.giris`; ya da `stok.fason-donus` (4394 yetki a) yalnız her satırı fason işine bağlı ve hizmet sipariş satırlı `satin_alma` dönüşünde (yoksa 403); aynı iş emrine eşzamanlı dönüş danışma kilidiyle sıralanır | hammaddede parti zorunlu (DEP-20), kullanılamaz kart reddi (DEP-10), demirbaş parti almaz (DEP-49); başka malzemenin partisi 409 (DEP-22); başka kartın sipariş satırı 400 (KD-009); hizmet siparişinde fason ya da saf hizmet (DEP-58): giden yalnız aktif `fason` konumundan, yetmezse ONAY_GEREKLI (gövdede `eksiOnay`), saf hizmette konum ve parti girilmez; belge ve satır değişmez (tetikleyici); no sunucuda | DEP-20/21/10/49, DEP-58 | yetki (K3): satın almacı 403; DEP-20/21/10/49 (400/422); DEP-23/22 (409); KD-009 (400); DEP-58 reddedilenler (400), yetmeyen giden (409 ONAY_GEREKLI) |
| `POST /stok/uretim-emirleri/:id/tamamla` | `stok.giris` ve servis içinde `stok.cikis` | emir `bitti`, bir kez (409); K-1 a: sarf yazmaz, yalnız çıktı girer; sağlam adet girilmemiş adedi aşamaz (400); kapsam DEP-36; emir başına işlem kilidi (eşzamanlı ikinci istek yeniden hesaplar); tek işlem, tekrar korumalı | emir tamamlama | kalite 403, yalnız giriş işlemi olan 403, kapsam dışı 403, eşzamanlı ikinci 409, bitmemiş ve ikinci kez 409, aşım 400, çıktı yazılamazsa hiçbir şey yazılmaz |
| `POST /stok/hareketler/geri-al` | `stok.geri-al` (yalnız müdür, 1387 a) | tek işlemde, yeniden eskiye; biri reddedilirse hiçbiri yazılmaz; aynı hareket iki kez 400; akışın yazdığı hareket 409 (1388 a); tekrar korumalı | toplu geri alma | toplu geri alma (depo 403, tekrar 400, geri alınmış hareket 409 ve hiçbir şey yazılmaz) |
| `POST /stok/mal-kabuller/:id/duzelt` | `stok.geri-al` | belge bir kez düzeltilir; eski hareketler, fason çıkışı dahil, ters çevrilir, teslim geri alınır (DEP-53, DEP-58); fason çıkışı tek başına geri alınmaz | DEP-53, DEP-58 | DEP-53 (depo 403, ikinci düzeltme 409); DEP-58 (fason çıkışını tek başına geri alma 409) |
| `POST /stok/uretim-girisi` | `stok.giris` | yalnız mamul ve yarı mamul (DEP-47); emir var olmalı (oturtmada: `uretim-emirleri/disari.ts` `emirOzeti`, STK6 b) | DEP-47/48/25 | DEP-47/48/25 (hammadde 400, olmayan emir 409) |
| `POST /stok/uretim-girisi-tablosu/kontrol` ve `/kaydet` | `uretim-emirleri.uretim-ekle` | 4770 D2: terminal sayımını azaltmak ayrıca sayım düzeltme, bitmiş operasyonu açmak ayrıca `terminal.uret` ister (servis denetler; biri yoksa hiçbiri yazılmaz); istasyon kapsamı elle girişteki gibidir; fason, SmartES, kontrol operasyonu, kapanmış ve arşiv emir uçta da reddedilir; ikisi de tekrar korumalı; kontrol geri alınır, yalnız denetim ve istek kimliği kaydı kalır | `uretim-girisi-yaz.test.ts` "K24 (T4)", "K19c" | "T9, K22" (eski sayı 409), "T11" (eksik alan 400), "T33" (açılamayan bitiş 409) |
| `POST /stok/uretim-girisi-tablosu/kontrol` ve `/kaydet` | `uretim-emirleri.uretim-ekle` | 4770 D2: terminal sayımını azaltmak ayrıca sayım düzeltme, bitmiş operasyonu açmak ayrıca `terminal.uret` ister (servis denetler; biri yoksa hiçbiri yazılmaz); istasyon kapsamı elle girişteki gibidir; SmartES, kontrol operasyonu, kapanmış ve arşiv emir uçta da reddedilir; 4770 D3: fason gideni `uretim-emirleri.fason`, azaltması ayrıca `stok.geri-al`, döneni `stok.giris` ya da `stok.fason-donus` ister, fasonun kapanması `uretim-emirleri.fason` yoksa atlanır ve söylenir; stoğu eksiye düşürme onayı bu uçtan verilemez; kontrol geri alınır, yalnız denetim kaydı kalır | `uretim-girisi-yaz.test.ts` "K24 (T4)", "K19c", "K21 (H6)"; `uretim-girisi-fason.test.ts` "K24" | "T9, K22" (eski sayı 409), "T11" (eksik alan 400), "T33" (açılamayan bitiş 409) |
| `POST /stok/uretim-girisi-tablosu/kontrol` ve `/kaydet` | `uretim-emirleri.uretim-ekle` | 4770 D2: terminal sayımını azaltmak ayrıca sayım düzeltme, bitmiş operasyonu açmak ayrıca `terminal.uret` ister (servis denetler; biri yoksa hiçbiri yazılmaz); istasyon kapsamı elle girişteki gibidir; kontrol operasyonu, kapanmış ve arşiv emir uçta da reddedilir; 4770 D3: fason gideni `uretim-emirleri.fason`, azaltması ayrıca `stok.geri-al`, döneni `stok.giris` ya da `stok.fason-donus` ister, fasonun kapanması `uretim-emirleri.fason` yoksa atlanır ve söylenir; 4770 D4: SmartES'in sayımını azaltmak da sayım düzeltme ister, SmartES emrinin veritabanı kapısı yalnız telafi satırına açılır; stoğu eksiye düşürme onayı bu uçtan verilemez; kontrol geri alınır, yalnız denetim kaydı kalır | `uretim-girisi-yaz.test.ts` "K24 (T4)", "K19c", "K21 (H6)"; `uretim-girisi-fason.test.ts` "K24"; smartes `telafi.test.ts` "K23c", "T22" | "T9, K22" (eski sayı 409), "T11" (eksik alan 400), "T33" (açılamayan bitiş 409) |
| `POST /stok/tasima` | `stok.transfer` | ilk giriş ve parti taşınır (DEP-09); yetersizde onay (DEP-02) | DEP-09/13 | YOK (işlem reddi) |
| `POST /stok/cikis` | `stok.cikis` | yetersizde ONAY_GEREKLI, onaylı eksi (DEP-02/03/04/37); gözde iki parti seçim ister (DEP-23); sarf emirli (kısıt); emir var olmalı | DEP-02/03/04/37 | yetki (K3): kalite 403; DEP-02/03/04/37 (onaysız 409/ONAY_GEREKLI); DEP-23/22 (400) |
| `POST /stok/sayim` | `stok.sayim` | beklenen değiştiyse 409 (DEP-16) | DEP-16 | DEP-16 (409) |
| `POST /stok/sayim` kör sayım (1279 a, 1691 teyit) | `stok.sayim` | beklenen verilmezse sistem kilit altında okunur; deponun eşiğini aşan fark stoğa yazılmaz, `stok_sayim_farki`'na bekler; aynı gözde bekleyen varken 409; hizmet kartı fark beklemeye de giremez (KD-013); gözde aynı malzemenin işlem görmüş ya da kalitesi serbest olmayan parçası varken serbest fazla 409 (5003) | 1279 a | "1279 a kör sayım" 200, `kurallar.test.ts` "1279 a sayım farkı eşiği"; ikinci sayım 409 |
| `POST /stok/sayim` kör sayım (1279 a, 1691 teyit) | `stok.sayim` | beklenen verilmezse sistem kilit altında okunur; deponun eşiğini aşan fark stoğa yazılmaz, `stok_sayim_farki`'na bekler; dört göz açıkken `stok.sayim-onayla` taşıyanın kendi farkı eşiğe bakılmadan bekler (4815: eşiği değiştiren kendi sayımını geçiremez); aynı gözde bekleyen varken 409; hizmet kartı fark beklemeye de giremez (KD-013) | 1279 a | "1279 a kör sayım" 200, `kurallar.test.ts` "1279 a sayım farkı eşiği"; ikinci sayım 409; "4815 açığın kendisi" kendi onayı 403 |
| `POST /stok/sayim` kör sayım (1279 a, 1691 teyit) | `stok.sayim` | beklenen verilmezse sistem kilit altında okunur; deponun eşiğini aşan fark stoğa yazılmaz, `stok_sayim_farki`'na bekler; dört göz açıkken `stok.sayim-onayla` taşıyanın kendi farkı eşiğe bakılmadan bekler (4815: eşiği değiştiren kendi sayımını geçiremez); aynı gözde bekleyen varken 409; hizmet kartı fark beklemeye de giremez (KD-013); işlem görmüş ya da kalitesi serbest olmayan satırın her farkı eşiğe bakılmadan bekler, lotun gözdeki bütün durumları birlikte sayılmadıysa ya da stok okunduktan sonra değiştiyse 409 (4997) | 1279 a | "1279 a kör sayım" 200, `kurallar.test.ts` "1279 a sayım farkı eşiği"; ikinci sayım 409; "4815 açığın kendisi" kendi onayı 403; `sayim-durumu.test.ts` |
| `GET /stok/sayim-farklari` | `stok.sayim-onayla` ya da `stok.sayim` | bekleyenler, son 50 karar ve depo eşikleri | 1279 a | 200; işlemsiz rol 403 |
| `GET /stok/defter-farklari` | `stok.eksi-onayla` (müdür) | son gece karşılaştırmasının bakiye ve defter farkları; yazma yok | 1692 a | `defter-karsilastirma.test.ts` müdür 200, depo 403 |
| `POST /stok/sayim-farklari/:id/onayla` | `stok.sayim-onayla` (müdür) | sürüm; `stok.sayim-dort-goz` açıkken sayandan başka kişi (4745), kapalıyken kendi kararı `dort_gozsuz` işaretlenir; yalnız bekleyen; onayda sayımdaki fark hareketle yazılır, hareketin kişisi onaylayan; yalnız reddedilebilen fark, sayımdan sonra kalite kararı değişen satır ve satırı eksiye indirecek eksik 409 (4997); eski sayımın başka durumdaki parçadan doğmuş olabilecek fazlası 409 (5003); tekrar korumalı | 1279 a | "1279 a kör sayım" 200 ve DEP-11; depo 403, dört göz açıkken sayan 403, "4745 varsayılan" kapalıyken sayan 200, karara bağlanmış 409 |
| `POST /stok/sayim-farklari/:id/reddet` | `stok.sayim-onayla` (müdür) | sürüm, neden zorunlu, `stok.sayim-dort-goz` açıkken sayandan başka kişi (4745); stok değişmez | 1279 a | "1279 a ikinci yetkili" 200; dört göz açıkken sayan 403, "4745 varsayılan" kapalıyken sayan 200, nedensiz 400, eski sürüm 409 |
| `POST /stok/depolar/:id/sayim-esigi` | `stok.sayim-onayla` (müdür) | sürüm; 0-100 yüzde, iki ondalık; tekrar korumalı | 1279 a | "1279 a eşik" 200; depo 403, 101 400, eski sürüm 409 |
| `POST /stok/hareketler/:id/geri-al` | `stok.geri-al` (yalnız müdür, 1387 a) | bir kez; geri almanın geri alınması yok; mal kabul hareketi tek başına geri alınmaz (DEP-17/18/19); akışın yazdığı hareket 409 (1388 a) | DEP-17/18/19, 1388 a | DEP-17/18/19 (depo 403, ikinci kez 409); "1387 a ... 1388 a" (geri alma işlemi olmayan 403, akışlı hareket müdüre 409); "186 a" sevk yola çıktı müdüre 409 |
| `GET /stok/sepet` | `stok.transfer` | kişinin kendi sepeti (kişi sunucudan) | DEP-54/40/41 | DEP-54/40/41 (satın almacı 403) |
| `POST /stok/sepet/satir-ekle` | `stok.transfer` | kişiye özel satır | DEP-54/40/41 | YOK |
| `POST /stok/sepet/satirlar/:id/degistir` | `stok.transfer` | yalnız kendi satırı (sorgu kişiyle süzer; VARSAYIM, ayrı test yok) | DEP-54/40/41 | YOK |
| `POST /stok/sepet/satirlar/:id/sil` | `stok.transfer` | yalnız kendi satırı (aynı) | DEP-54/40/41 | YOK |
| `POST /stok/sepet/teslim-et` | `stok.transfer` | tek işlemde fiş; yetmezse onay ister ve hiçbir şey yazmaz (DEP-40/41) | DEP-54/40/41 | DEP-54/40/41 (onaysız ret, yazı yok) |
| `POST /stok/sepet/stoktan-dus` | `stok.cikis` | aynı; emir var olmalı | DEP-54/40/41 | DEP-54/40/41 (kalite 403) |
| `POST /stok/toplamalar` | `stok.toplama` | istek ve teslim yeri istasyonu kapsamda olmalı, değilse 403 (STK-K3; `stok.transfer` olan muaf, 3094 a); en eski girişten ayrılır, eksik söylenir (DEP-42) | DEP-42/56 | DEP-42/56 (kalite 403) |
| `POST /stok/toplamalar/:id/adimlar/:adimId/topla` | `stok.toplama` | liste kapsam dışıysa 403 (STK-K3); sürüm; adım iki kez toplanmaz; kapalı liste toplanmaz (DEP-56) | DEP-42/56 | DEP-42/56 (409) |
| `POST /stok/toplamalar/:id/kapat` | `stok.toplama` | liste kapsam dışıysa 403 (STK-K3); sürüm; açan ya da işlemi olan başkası kapatır, kapatan kişi kayıtta (ST4) | DEP-42/56 | ST4 (işlemsiz 403) |
| `POST /stok/yerlesim/kaydet` | `stok.harita-yaz` | tek işlem; stoklu raf kaldırılmaz; aynı adres ve eski sürüm 409 (DEP-57) | DEP-57 | DEP-57 (depo 403, 409) |
| ~~`POST /stok/yerlesim/kare-adi`~~ kaldırıldı (borç #441) | `stok.tanim` | — | DEP-57 | YOK |
| `POST /stok/malzeme-istekleri/:id/hazirla`, `/teslim-et`, `/iptal-et` | `stok.transfer` | iş merkezi kapsamı uygulanmaz: depo bütün istasyonlara taşır (3094 a, STK-K2); sürüm; geçiş yalnız ileri, kapanan değişmez (409); teslimde karşılanan pozitif | malzeme isteği | malzeme isteği (operatör 403, ikinci hazırla ve teslimden sonra iptal 409, eski sürüm 409, olmayan 404) |
| `disari.malzemeIstegiAc` (uç değil, çağıranın işleminde) | üretim işlemi (`uretim-emirleri` `KOMUT_ISLEMI`) servis içinde | istasyon kapsamı (DEP-36 gibi); hizmet kartı, olmayan ya da pasif istasyon, olmayan emir 400; kaynak kimliği tekil, eşzamanlıda tek kayıt | malzeme isteği | malzeme isteği (işlemsiz 403, kapsam dışı 403, 400'ler; satır yazılmaz) |

## Yalnız ekranda kalan kurallar

- Mal kabulün emirden dolması (`?emir=`) kolaylıktır: satırlar olağan mal kabul gövdesiyle gider, sunucu parti, kart ve hizmet kurallarını her satırda yine uygular.
- Ambalaj kataloğu ölçüleri, sığma ve matris doluluğu ekran hesabıdır (`ambalaj.ts`), sunucu ölçü kodunu saklar.
- Depocu / yönetici görünümü cihaz tercihidir (`localStorage`), yetki değildir; menü ve uçlar işlemle süzülür.
- Ekran içi düğmelerin işleme göre görünmesi kolaylıktır; her yazma ucu işlemi sunucuda ister.

## Kullanıcı metni

- Ekran React ile basar (kaçırılır). Etiketlerin HTML indirmesi (`Etiketler.tsx` `htmlOlarakIndir`) metni `& < > "` kaçırarak yazar; tek tırnak kaçırılmaz ama öznitelikler çift tırnaklıdır.

## Kart #1124
| Uç | Kural | Test (izinli) | Test (reddeden) |
|---|---|---|---|
| `GET /stok/siparis-irsaliyeleri` (stok okuma ya da `satin-alma.oku`/`yaz`) | fiyat taşımaz; kimlik listesi biçimi | #1124 (satın alma, depo) | #1124 (operatör 403, bozuk liste 400) |

## Kart #1208
| Uç | Kural | Test (izinli) | Test (reddeden) |
|---|---|---|---|
| `GET /stok/teslim-kutusu`, `/sayac` (`stok.istek`) | kişinin kapsamındaki istasyonlara gelenler; depo konumuna gelen yalnız `stok.transfer` olana | teslim.test "STK-T2/T4" | "yetki" (işlemsiz 403) |
| `GET /stok/teslim-kutusu/yerdeki-stok` (`stok.istek`) | istasyon kapsamda olmalı; depo konumu `stok.transfer` ister | "STK-T2/T4" | kapsam dışı istasyon 403, depo konumu operatöre 403 |
| `GET /stok/istek-malzemeleri` (`stok.istek`) | yalnız stoklanan katalog kartı, miktar; fiyat yok | "istek seçicisi" | "yetki" |
| `POST /stok/malzeme-istekleri/ac` (`stok.istek`) | istasyon kapsamda; kaynak kimliği kişiyle öneklenir | "STK-T1" | kapsam dışı 403, hizmet 400 |
| `POST /stok/teslimler/gonder` (`stok.istek`) | kaynak istasyon kapsamda, kaynak depo `stok.transfer`; isteğe bağlıysa STK-T5 | "STK-T2/T4", "STK-T5" | aynı yer 400, istasyon konumu konum olarak 400, depo değil 400 |
| `POST /stok/teslimler/:id/teslim-al`, `/reddet` (`stok.istek`) | STK-T4, sürümlü | "STK-T2/T4", "depoya gelen" | gönderen 403, kapsam dışı 403, kapanmış 409 |
| `POST /stok/teslimler/:id/iptal-et` (`stok.istek`) | STK-T3 | "STK-T3" | başkası 403, kapanmış 409 |
- `stok.istek` `STOK_ISLEMLERI` dışında tutulur: stok okuma uçları (`OKUMA`) bu işlemle açılmaz (test "yetki": operatör `/stok/malzemeler` 403).

## Depo bölümü yazımı (kart #1304, DEP-61)

Kayıt Fabrika Haritası'nındır (`atolye/disari.ts` `rafYerlesimiKaydet`, `gozKalemiYaz`, `gozKalemiSil`); stok yetkiyi ve bölümün stok deposu olduğunu denetler. Haritanın kendi yazma uçları `atolye.yaz` ister, değişmedi; rol x işlem değişmedi.

| Uç | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `POST /stok/depo-bolumleri/:id/raflari-kaydet` (`stok.raf-yaz`) | DEP-61 bölüm etkin stok deposu; gövde yalnız raflar, bölümün ölçüsü, istasyon ve makine yerleri, alanları, duvarları ve geçişleri kayıtlı haliyle kalır; haritanın yerleşim kuralları (ATL-*) ve sürüm (ATL-16) aynen; kişi sunucudan | "DEP-61" 200 | kalite 403, depo olmayan bölüm 403, eski sürüm 409, başka bölümün rafı 4xx |
| `POST /stok/depo-goz-kalemleri/yaz` (`stok.harita-yaz`) | DEP-61 gözün bölümü stok deposu; doluluk kuralı ATL-29 | "DEP-61" 200 | kalite 403, depo dışı göz 403 |
| `POST /stok/depo-goz-kalemleri/sil` (`stok.harita-yaz`) | DEP-61 kalemin bölümü stok deposu | "DEP-61" 200/204 | kalite 403, depo dışı kalem 403, olmayan kalem 404 |

Yalnız ekranda kalan: depo kipinde düzenleyici makine, alan ve duvarı seçtirmez, paleti yalnız raf sunar (sunucu zaten yalnız rafları yazar).

## Hazırlık ve Taşı (kart #1319, #1323)

Rol x işlem değişmedi. Kişi her uçta oturumdan; gövde kişi taşımaz.

| Uç | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `POST /stok/toplamalar` (`stok.toplama`; istek varsa ayrıca `stok.transfer`) | teslim yeri zorunlu (istekli), STK-H1, istek açık olmalı; tekrar korumalı, kilitlenmede yinelenir | "STK-H1/H2/H4" 200 | yeri yok 400, `stok.transfer` yok 403, listedeki istek 409 |
| `POST /stok/toplamalar/:id/adimlar/:adimId/topla` (`stok.toplama`) | STK-H2, sürüm, liste açık; hedefe transfer ya da sevk çıkışı; tekrar korumalı | "STK-H1/H2/H4" 200 | fazla miktar 400, eski sürüm 409 |
| `POST /stok/toplamalar/:id/kapat` (`stok.toplama`) | STK-H4 dağıtım, iptalde bağ silinir; tekrar korumalı | "STK-H1/H2/H4", "STK-H1/H3" 200 | kapalı liste 409 |
| `POST /stok/sepet/teslim-et` (`stok.transfer`) | satır yerleri kişinin sepetinde olmalı, her satırın yeri olmalı, aktif konum | sepet testleri 200 | yersiz satır 400 |
| `POST /stok/teslimler/gonder` ve `/stok/malzeme-istekleri/:id/teslim-et` | STK-H1, STK-H3 (istek kilitlenir) | "STK-H1/H3" 200 | ikinci yolda teslim 400, listedeki istek 400/409 |

| Uç (kart #95) | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `POST /stok/malzeme-istekleri/ac` `kaynakIstasyonId` (`stok.istek`) | kaynak aktif, teslim yeri istasyon ve kaynaktan farklı, teslim yeri isteyenin kapsamında; depo listesine düşmez | "soru 96 a" 200 | yersiz 400, kapsam dışı yer 403, depo hazırla 409 |
| `POST /stok/malzeme-istekleri/:id/kabul-et` (`stok.istek`) | kaynak istasyonun kapsamı, isteyen kabul etmez, sürüm, serbest miktar (kilitli), K2, rezerve; kilitlenmede yinelenir, kaynak kimliğiyle tek teslim | "soru 96 a" 200 | isteyen 403, kapsam dışı 403, eski sürüm 409, fazla 400 |
| `POST /stok/malzeme-istekleri/:id/reddet` (`stok.istek`) | kaynak istasyonun kapsamı, sürüm, yalnız açık istasyon isteği | "soru 96 a" 200 | isteyen 403, kapanmış 409 |
| `GET /stok/teslim-kutusu/malzeme-yerleri`, `GET /stok/teslim-kutusu/okutarak-al` (`stok.istek`) | yalnız okuma; istasyonlardaki serbest miktarı kapsam süzmeden verir (soru 93 a ve 96 onayı) | "soru 96 a/b" 200 | `stok.istek` yok 403, istasyon olmayan yer 400 |
| `POST /stok/teslim-kutusu/okutarak-al` (`stok.istek`) | iki kod sunucuda çözülür, yer istasyon, hedef alanın kapsamında, kalite serbest, yolda ayrılan düşülür (kilitli), K2, rezerve; tekrar korumalı; işaret ve bildirim | "soru 96 b" 200 | kapsam dışı hedef 403, fazla 400, `stok.istek` yok 403 |
| `POST /stok/teslimler/:id/itiraz` (`stok.istek`) | yalnız okutarak alınmış ve alınmış teslim, kaynak istasyonun kapsamı, alan itiraz etmez, süre, tek itiraz, sürüm; geri almaz, iade teslimi | "soru 96 b" 200 | alan 403, kapsam dışı 403, ikinci 409, süre bitti 409, okutmasız 409 |
| `POST /stok/cikis`, `/stok/sepet/stoktan-dus` (soru 98 a) | mamul ve yarı mamulde sevk nedeni reddedilir | "soru 98 a" hammadde sevk ve fire 200 | mamul ve yarı mamul sevk 422 |

Güvenlik gevşemesi (kullanıcı onaylı, soru 96): okutarak almada iki imza (T7) yerine tek imza ve sonradan itiraz; istasyonlardaki serbest miktar `stok.istek` sahibine açık. Telafi: okutma iki kodun sunucuda çözülmesiyle (canlılık denetimi yok), işaret, bildirim, itiraz.

İstemci (kart #95): yeni yazma ucu yok. Panel bölümleri yetkiyle süzülür, sunucu yine denetler: gözler ve depo sepeti stok okumasıyla (`sayfa.stok` ya da bir stok işlemi, `/stok/kod-coz` yalnız onlara sorulur; "okut-paneli" testi istek sahibinde sorulmadığını doğrular), Mal kabul `stok.giris`, sevk çıkışı `stok.cikis`, depo sepeti `stok.transfer`; sevk ve fason bölümleri kendi modüllerinin yetkisiyle görünür. `kod-coz` (panel) cevabındaki `malzeme.tur` ve `parti.uretimEmriId` yeni bilgi açmaz: lot etiketi emir numarasını zaten taşır, tür kartın genel bilgisidir. VARSAYIM.
Kart #99 (soru 104 a): `POST /stok/mal-kabul` (`stok.giris`) satın alma satırında sipariş satırı zorunlu. İzinli: siparişli kabul testleri 200 (`stok.test.ts` sipariş teslimi). Reddeden: siparişsiz satın alma 400 (`stok.test.ts` yetki testi, `kurallar.test.ts` "soru 104 a"). Yetki değişmedi.

| Uç (kart #492) | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `GET /stok/malzeme-fisleri`, `GET /stok/malzeme-fisleri/:id` (stok okuma) | yalnız okuma; fiş elle düzenlenmez, satır stok hareketinden | `malzeme-fisi.test.ts` liste ve ayrıntı 200 | olmayan fiş 404 |
| `POST /stok/malzeme-fisleri/:id/gonder` (`stok.malzeme-fisi-gonder`) | sürüm; Logo durumu bilinmiyorsa 409; yalnız elle türde bekleyen ya da hatalı fişte (kapalı tür, satırsız fiş 409); zaman ve kişi sunucudan | sahte çözücüyle elle fiş 200 | kalite rolü 403, eski sürüm 409, Logo bağlı değil 409 |
| `POST /stok/devreye-fisleri/:id/gonder`, `/vazgec` (`stok.malzeme-fisi-gonder`, 4760 D4) | sürüm, tekrar koruması; düğmenin koşulu kilit altında yeniden denetlenir: kapalı tür, satırsız ya da Logo’da güncel fiş 409; ara parça fişi gitmez; Logo’ya gitmiş ya da gidiyor olabilen fişten vazgeçilmez; zaman ve kişi sunucudan | `logo/devreye-fisi.test.ts` T41, T43 | yetkisiz 403, ikinci gönder 409, giden fişten vazgeçme 409 |
| `GET /stok/devreye-hareketleri/:id`, `POST …/duzelt` (`ayarlar.yaz` ve sunucuda yönetici rolü, 4760 D4) | yalnız devreye almanın geri alınmamış satırı; stok ve emir kilidi altında yeniden okunur; yer yalnız sunucunun önerdiği adaylardan; tekrar koruması, kilitlenmede yineleme | `smartes/devreye-alma.test.ts` T54 | yetkisiz ve yönetici olmayan 403, düzeltilmiş satır 409, listede olmayan yer 400 |

| Uç (kart 2099) | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `GET /stok/tur-listeleri/:liste` (stok okuma) | yalnız okuma; liste adı üç değerden biri | `skt.test.ts` kimyasal ve takım listesi 200 | bilinmeyen liste 400, oturumsuz 401 |
| `POST /stok/partiler/:id/son-kullanma` (`stok.skt-onayla`) | sürüm; tekrar korumalı; yalnız SKT takipli kartın lotu; eski ve yeni tarih, kişiyle değişiklik defterinde | müdür ilk düzeltme 200; aynı istek kimliği ilk cevabı döner | depocu 403, eski ya da boş sürüm 409, takipsiz kart 422, kimliksiz 400 |
| `POST /stok/cikis` `sktOnay` | SKT'si geçmiş lot onaysız ONAY_GEREKLI; onay yalnız `stok.skt-onayla` ile; not harekette | müdür onayı 200 | onaysız 409, depocunun onayı 403 |

| Uç (kart 2902) | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|
| `POST /stok/depolar/:id/logo-ambar` (`stok.harita-yaz`, 4604) | tekrar korumalı; gövde `ambarNo` 0..32767 ya da boş; başka depodaki ambar 409; stoklu depoda uyarıyla yazılır, denetim ekinde eski ve yeni ambar | depo rolü 200, uyarı ve iz | oturumsuz 401, kalite rolü 403, eksi 400, bilinmeyen depo 404 |
| `POST /stok/zemin-kareleri/konum` (`stok.konum-yaz` ya da `stok.giris`, `stok.transfer`, `stok.sayim`; 4604 D3) | tekrar korumalı; gövde `salonId`, `sutun`, `satir`; konum kodu ve yeri kareden gelir, kişi kod yazmaz; harita eşlemesiyle aynı işlem kilidi; raf ya da stok alanı altındaki kare 422 | depo rolü 200, ikinci çağrı aynı konum | kalite rolü 403, bölüm dışı 400, bilinmeyen bölüm 404 |

## Stok tanım eylemleri (kart 3165, karar 3165 a)

`stok.tanim` dört eyleme bölündü; eski işlem katalogda etkisiz durur, hiçbir uç ona bağlı değildir. Göç yalnız ekler: eski işlemi
taşıyan her rol, kişiye verilen ek ve kişiden alınan kısıt dört eyleme kopyalanır.

| Eylem | Uçlar | İzinli ve reddeden test |
|---|---|---|
| `stok.konum-yaz` | `POST /stok/konumlar`, `/konumlar/:id/duzenle`, `/konumlar/:id/pasif-yap` | `eylem-bolme.test.ts` B3: tek eylemli kişi geçer, öteki üç eylem ve eski işlem 403 |
| `stok.raf-yaz` | `POST /stok/raflar`, `/raflar/:id/duzenle`, `/raflar/:id/pasif-yap`, `/depo-bolumleri/:id/raflari-kaydet`, `/raf-kodlama/gecis/basildi`, `/raf-kodlama/degistir`, `/harita-raflari/:id/yeniden-numarala`, `GET /stok/raf-kodlama/onizleme` | aynı test |
| `stok.harita-yaz` | `POST /stok/depolar/:id/logo-ambar`, `/depo-goz-kalemleri/yaz`, `/depo-goz-kalemleri/sil`, `/yerlesim/kaydet`; Fabrika Haritası'nda açılan bölümün deposu | aynı test; `atolye/bolum-olayi.test.ts` |
| `stok.malzeme-ayari` | `POST /stok/malzemeler/:id/ayar-duzenle` | aynı test |
| konum, raf ya da harita eyleminden biri | `POST /stok/konumlar/haritadan-esle` (raf ve harita kaydının ardından koşar; yalnız haritada var olanı konuma çevirir) | aynı test: malzeme ayarı eylemi ve eski işlem 403 |

## Üretim akışından düzeltme (4500)

| Uç | İşlem | Sunucudaki kurallar | İzinli test | Reddeden test |
|---|---|---|---|---|
| `GET /stok/akis-duzelt/yerler` | okuma (`sayfa.stok` ya da stok işlemi) | yalnız akışta görünen hareket ya da teslim; Nereden yalnız partinin satırı olan yerler; bugünkü yer pasif | `akis-duzelt.test.ts` T23 | aynı test: işlemsiz rol 403, olmayan kayıt 404 |
| `POST /stok/hareketler/:id/akis-duzelt` | `stok.geri-al`; servis içinde taşımada `stok.transfer`, alınmış teslimin taşımasında `stok.istek`, sarfta `stok.cikis` (Risk B3); `eksiOnay` `stok.eksi-onayla` | tekrar korumalı; akışta değilse, düzeltilemeyen türde ve kapanışı tamamlanan emirde 409; ters + doğrusu tek işlem, satırlar sıralı kilit, durum kilitten sonra (ikinci istek 409, tek ters); yeni kaynakta parti yoksa 409 | aynı test T11-T16, T19-T20, T22, T25 | aynı test T21 (üç ayrı 403), T23 (400/409), T16 (eksi onayı 403) |
| `POST /stok/teslimler/:id/akis-duzelt` | `stok.istek` | tekrar korumalı; yalnız yoldaki teslim, yalnız gönderen (bugünkü iptal); hedefi düzelt iptal + yeni gönderim tek işlem | aynı test T17 | aynı test T18 (alınmış teslim 409), işlemsiz rol 403 |
| `GET /stok/is-lotlari/:id` (5500) | `uretim-emirleri.bol-birlestir` | yalnız okur, kilitlemez | `bolunen-lot-secim.test.ts` | aynı test: işlemsiz rol 403 |
| `POST /stok/is-lotlari/:id/partilere-ayir` (5500) | `uretim-emirleri.bol-birlestir` | tekrar korumalı; ikinci basış bir şey ayırmaz; miktar ve yer değişmez, yalnız lotun işi değişir | aynı test | aynı test: işlemsiz rol 403 |
