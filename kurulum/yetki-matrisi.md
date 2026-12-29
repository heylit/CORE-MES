# Yetki matrisi

Bütün roller ve yetkiler için ortak matris. Tek kaynak rol göçleri (`sunucu/gocler/*_kisiler_*`) ve testlerin tek beklentisi olan
beklenen matristir (`araclar/yetki-beklentisi.ts`); bu belge onun okunur hâlidir. Göçlerin, beklenen matrisin ve bu belgenin birebir aynı olduğunu
`araclar/yetki-matrisi.test.ts` ölçer: biri eskirse test kırmızıya döner. Matris yalnız kullanıcı kararıyla ve yeni bir göçle değişir; göç, beklenen matris ve bu belge aynı işte güncellenir.
Dışarıda yazılan modül kendi rol ve işlem isteklerini bu matrise eklenecek satırlar olarak `CEKIRDEK-ISTEKLERI.md` içinde bildirir;
satırlar teslimle girmez, kullanıcı onayıyla ayrı göçte girer.

Sayfa işlemi (`sayfa.*`) menüde görünürlüktür; öteki işlemler uçların istediği yetkidir. Kişinin yetkisi rollerinin ve kişiye verilen
ek işlemlerin birleşimidir, eksi kişiden alınan işlemler (kart #1233 `kisi_islemi`, kart 3166 `kisi_islem_kisiti`): yönetici Sistem
Ayarları'ndan tek kişiye rolünde olmayan sayfa ve işlemi ekler ya da rolünden gelen bir işlemi rolü değiştirmeden yalnız o kişiden alır;
bu matris ikisinde de değişmez. Alınan işlem kişinin oturumundan hemen düşer; ek işlem kısıta üstün gelmez (ikisi birden varsa kişi yapamaz,
ek yeniden verilince kısıt kalkar). Tüm yetkileri veren role sahip kişiden işlem alınmaz. "Yalnız yöneticide" listesindeki `kisiler.rol-yonet` ve `kisiler.parola-degistir` kişiye de verilmez, kişiden de alınmaz.

## Bugünkü durumu okumak

Bu belge yalnız rolleri taşır; kişiye verilen ek işlem yalnız veritabanındadır. Çalışan sistemde kimin neye yetkili olduğunu
`npm.cmd run yetki-matrisi` gösterir (yalnız okur):

- `npm.cmd run yetki-matrisi`: roller, yalnız yöneticide kalan işlemler, etkin kullanıcıların rolleri ve ek işlemleri.
- `npm.cmd run yetki-matrisi -- --islem stok.geri-al`: işlemin hangi rollerde ve hangi kişilerde olduğu, rolden mi ek işlemden mi geldiği.
- `npm.cmd run yetki-matrisi -- --kisi <kullanıcı adı>`: kişinin rolleri, ek işlemleri ve bunların birleşimi olan bütün sayfa ve işlemleri.
- `npm.cmd run yetki-matrisi -- --rol <rol kodu>`: rolün sayfaları ve işlemleri.

## Rol x işlem

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `yonetici` | Sistem Yöneticisi | hepsi | hepsi (bayraklı rol: satır taşımaz, kayıtlı her işlemi alır) |

Rol satırları modül başına bölümdedir; bir rolün yetkisi bütün bölümlerdeki satırlarının birleşimidir.

### Akış Süresi (`akis`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.akis` | - |
| `genel_mudur` | Genel Müdür | `sayfa.akis` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.akis` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.akis` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.akis` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.akis` | - |
| `depo` | Depo | - | `akis.kart-oku` |

### Üretim Hazırlık (`arkon`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.arkon` `sayfa.uretim-terminali` | `arkon.amir` `arkon.yansima-oku` `arkon.yansima-yeniden` |
| `genel_mudur` | Genel Müdür | `sayfa.arkon` `sayfa.uretim-terminali` | `arkon.amir` `arkon.yansima-oku` `arkon.yansima-yeniden` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.arkon` `sayfa.uretim-terminali` | `arkon.amir` `arkon.yansima-oku` `arkon.yansima-yeniden` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.arkon` | `arkon.kuyruk-ata` `arkon.kuyruk-sirala` `arkon.planlama` `arkon.yansima-oku` `arkon.yansima-yeniden` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.arkon` `sayfa.uretim-terminali` | `arkon.amir` `arkon.yansima-oku` `arkon.yansima-yeniden` |
| `planlama_proje` | Planlama ve Proje | `sayfa.arkon` | `arkon.planlama` `arkon.yansima-oku` `arkon.yansima-yeniden` `arkon.kuyruk-ata` `arkon.kuyruk-sirala` |
| `kalite` | Kalite | `sayfa.arkon` `sayfa.uretim-terminali` | `arkon.kalite` |
| `cam` | CAM | `sayfa.arkon` | `arkon.hazirlik` `arkon.kuyruk-ata` `arkon.kuyruk-sirala` |
| `operator` | Operatör | `sayfa.uretim-terminali` | `arkon.operator` |
| `bakim` | Bakım | `sayfa.arkon` | `arkon.bakim` |
| `depo` | Depo | `sayfa.uretim-terminali` | `arkon.operator` |
| `sevkiyat` | Sevkiyat | `sayfa.uretim-terminali` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.uretim-terminali` `sayfa.arkon` | `arkon.amir` |

### Fabrika haritası (`atolye`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.atolye` | - |
| `genel_mudur` | Genel Müdür | `sayfa.atolye` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.atolye` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.atolye` | `atolye.yaz` `atolye.salon-yaz` `atolye.fabrika-yaz` `atolye.kroki-yaz` `atolye.model-yaz` `atolye.kalem-yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.atolye` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.atolye` | `atolye.yaz` `atolye.salon-yaz` `atolye.fabrika-yaz` `atolye.kroki-yaz` `atolye.model-yaz` `atolye.kalem-yaz` |
| `kalite` | Kalite | `sayfa.atolye` | - |
| `cam` | CAM | `sayfa.atolye` | - |
| `depo` | Depo | `sayfa.atolye` | - |

### Sistem Ayarları (`ayarlar`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.ayarlar` | - |

### Belge Merkezi (`belge-merkezi`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` `belge-merkezi.yonetim-yayimla` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yayinla` `belge-merkezi.yaz` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yayinla` `belge-merkezi.yaz` `belge-merkezi.yonetim-oku` |
| `kalite` | Kalite | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yayinla` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `cam` | CAM | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yaz` `belge-merkezi.yonetim-oku` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` |
| `satin_alma` | Satın Alma | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.cizimler` | `belge-merkezi.oku` `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `bakim` | Bakım | - | `belge-merkezi.yonetim-oku` |
| `depo` | Depo | - | `belge-merkezi.yonetim-oku` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | - | `belge-merkezi.yonetim-oku` |
| `idari_isler` | İdari İşler | - | `belge-merkezi.yonetim-oku` |
| `insan_kaynaklari` | İnsan Kaynakları | - | `belge-merkezi.yonetim-oku` |
| `markalama_gorevlisi` | Markalama Görevlisi | - | `belge-merkezi.yonetim-oku` |
| `muhasebe_finans` | Muhasebe ve Finans | - | `belge-merkezi.yonetim-oku` |
| `operator` | Operatör | - | `belge-merkezi.yonetim-oku` |
| `satis` | Satış | - | `belge-merkezi.yonetim-oku` |
| `sevkiyat` | Sevkiyat | - | `belge-merkezi.yonetim-oku` |
| `takimhane_operatoru` | Takımhane Operatörü | - | `belge-merkezi.yonetim-oku` |
| `uretim_muduru` | Üretim Müdürü | - | `belge-merkezi.yonetim-oku` `belge-merkezi.yonetim-yaz` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | - | `belge-merkezi.yonetim-oku` |

### Bildirim merkezi (`bildirim`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `genel_mudur` | Genel Müdür | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.bildirim-merkezi` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `kalite` | Kalite | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `cam` | CAM | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `operator` | Operatör | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.bildirim-merkezi` | - |
| `bakim` | Bakım | `sayfa.bildirim-merkezi` | - |
| `satin_alma` | Satın Alma | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `depo` | Depo | `sayfa.bildirim-merkezi` | - |
| `sevkiyat` | Sevkiyat | `sayfa.bildirim-merkezi` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.bildirim-merkezi` | - |
| `satis` | Satış | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.bildirim-merkezi` `sayfa.onaylar` | - |
| `idari_isler` | İdari İşler | `sayfa.bildirim-merkezi` | - |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.bildirim-merkezi` | - |

### Plan Çizelgesi (`cizelge`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.cizelge` | - |
| `genel_mudur` | Genel Müdür | `sayfa.cizelge` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.cizelge` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.cizelge` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.cizelge` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.cizelge` | - |

### CNC kurulum motoru (`cnc-kurulum`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.yaz` `cnc-kurulum.takim-degistir` |
| `genel_mudur` | Genel Müdür | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.takim-degistir` `cnc-kurulum.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.takim-degistir` `cnc-kurulum.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.cnc-kurulum` | `cnc-kurulum.hazirlik-onayla` `cnc-kurulum.oku` `cnc-kurulum.takim-degistir` `cnc-kurulum.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.yaz` |
| `kalite` | Kalite | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` |
| `cam` | CAM | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.yaz` `cnc-kurulum.takim-degistir` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.yaz` |
| `bakim` | Bakım | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.takim-degistir` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.cnc-kurulum` | `cnc-kurulum.oku` `cnc-kurulum.hazirlik-onayla` `cnc-kurulum.takim-degistir` |

### Değişiklik yönetimi (`degisiklik-yonetimi`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `cam` | CAM | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ccb-tasarim` `degisiklik-yonetimi.talep-ac` |
| `depo` | Depo | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ecn-teyit-depo` |
| `genel_mudur` | Genel Müdür | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.oku` |
| `kalite` | Kalite | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ccb-kalite` `degisiklik-yonetimi.ecn-teyit-kalite` `degisiklik-yonetimi.fai-onayla` `degisiklik-yonetimi.kapat` `degisiklik-yonetimi.mrb-karar` `degisiklik-yonetimi.talep-ac` |
| `mudur` | Müdür | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ccb-planlama` `degisiklik-yonetimi.karar-ver` `degisiklik-yonetimi.musteri-onayi` `degisiklik-yonetimi.talep-ac` `degisiklik-yonetimi.yayinla` |
| `planlama_proje` | Planlama ve Proje | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ccb-planlama` `degisiklik-yonetimi.emir-ac` `degisiklik-yonetimi.musteri-onayi` `degisiklik-yonetimi.revizyon-hazirla` `degisiklik-yonetimi.siniflandir` `degisiklik-yonetimi.talep-ac` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.emir-ac` `degisiklik-yonetimi.konfigurasyon-kilitle` `degisiklik-yonetimi.revizyon-hazirla` `degisiklik-yonetimi.siniflandir` `degisiklik-yonetimi.talep-ac` |
| `satin_alma` | Satın Alma | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ecn-teyit-satin-alma` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ecn-teyit-takimhane` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.degisiklik-yonetimi` | `degisiklik-yonetimi.ccb-uretim` `degisiklik-yonetimi.ecn-teyit-uretim` |

### Denetim kaydı (`denetim`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.denetim` | `denetim.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.denetim` | `denetim.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.denetim` | `denetim.oku` |

### Denetim (`denetim-hazirlik`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` `denetim-hazirlik.yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` `denetim-hazirlik.yaz` `denetim-hazirlik.plan-onayla` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` `denetim-hazirlik.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` |
| `kalite` | Kalite | `sayfa.denetim-hazirlik` | `denetim-hazirlik.oku` `denetim-hazirlik.yaz` |

### Duruş ve hurda nedenleri (`durus-nedenleri`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.durus-nedenleri` | `durus-nedenleri.yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.durus-nedenleri` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.durus-nedenleri` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.durus-nedenleri` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.durus-nedenleri` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.durus-nedenleri` | `durus-nedenleri.yaz` |

### Etiket merkezi (`etiket-merkezi`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.etiket-merkezi` | `etiket-merkezi.oku` `etiket-merkezi.bas` `etiket-merkezi.sablon-yaz` `etiket-merkezi.yazici-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.etiket-merkezi` | `etiket-merkezi.bas` `etiket-merkezi.oku` `etiket-merkezi.sablon-yaz` `etiket-merkezi.yazici-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.etiket-merkezi` | `etiket-merkezi.bas` `etiket-merkezi.oku` `etiket-merkezi.sablon-yaz` `etiket-merkezi.yazici-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.etiket-merkezi` | `etiket-merkezi.bas` `etiket-merkezi.oku` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.etiket-merkezi` | `etiket-merkezi.bas` `etiket-merkezi.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.etiket-merkezi` | `etiket-merkezi.oku` `etiket-merkezi.bas` |
| `kalite` | Kalite | `sayfa.etiket-merkezi` | `etiket-merkezi.oku` `etiket-merkezi.bas` |
| `depo` | Depo | `sayfa.etiket-merkezi` | `etiket-merkezi.oku` `etiket-merkezi.bas` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.etiket-merkezi` | `etiket-merkezi.oku` `etiket-merkezi.bas` |
| `operator` | Operatör | - | `etiket-merkezi.bas` |

### Finans ve muhasebe (`finans`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.finans` | `finans.oku` `finans.maliyet-oku` `finans.onay` |
| `genel_mudur` | Genel Müdür | `sayfa.finans` | `finans.maliyet-oku` `finans.oku` `finans.onay` `finans.butce-onayla` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.finans` | `finans.maliyet-oku` `finans.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.finans` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.finans` | `finans.kur-yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.finans` | - |
| `satin_alma` | Satın Alma | `sayfa.finans` | `finans.kur-yaz` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.finans` | `finans.oku` `finans.yaz` `finans.yonet` `finans.iptal` `finans.cek-yonet` `finans.hesap-yonet` `finans.oran-yaz` `finans.sabit-kiymet` `finans.maliyet-yaz` `finans.duzenli-odeme` `finans.kur-yaz` `finans.maliyet-oku` `finans.beyan-yaz` `finans.butce-yaz` |

### Formlar (`formlar`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `kalite` | Kalite | `sayfa.formlar` | `formlar.oku` `formlar.doldur` `formlar.onayla` `formlar.sablon-yaz` |
| `cam` | CAM | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `operator` | Operatör | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `bakim` | Bakım | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `satin_alma` | Satın Alma | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `depo` | Depo | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `sevkiyat` | Sevkiyat | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `satis` | Satış | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `idari_isler` | İdari İşler | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.formlar` | `formlar.oku` `formlar.doldur` |

### 3D Atölyesi (`geometri`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.geometri` | `geometri.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.geometri` | `geometri.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.geometri` | `geometri.oku` |
| `kalite` | Kalite | `sayfa.geometri` | `geometri.oku` `geometri.hesapla` |
| `cam` | CAM | `sayfa.geometri` | `geometri.oku` `geometri.hesapla` `geometri.yuzey-yaz` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.geometri` | `geometri.hesapla` `geometri.kalibrasyon` `geometri.oku` |

### İdari işler (`idari-isler`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` `idari-isler.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.oku` `idari-isler.talep-ac` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.oku` `idari-isler.talep-ac` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.talep-ac` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.talep-ac` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.talep-ac` |
| `planlama_proje` | Planlama ve Proje | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `kalite` | Kalite | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `cam` | CAM | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.idari-isler` | `idari-isler.arac-talebi-ac` `idari-isler.talep-ac` |
| `operator` | Operatör | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `bakim` | Bakım | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `satin_alma` | Satın Alma | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `depo` | Depo | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `sevkiyat` | Sevkiyat | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `satis` | Satış | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |
| `idari_isler` | İdari İşler | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` `idari-isler.yemek-yaz` `idari-isler.filo-yaz` `idari-isler.oku` `idari-isler.talep-yonet` `idari-isler.kontrol-yaz` `idari-isler.zimmet-yaz` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.idari-isler` | `idari-isler.talep-ac` `idari-isler.arac-talebi-ac` |

### İnsan kaynakları (`ik`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.izin-onay` `ik.pozisyon-onay` `ik.devam-onay` `ik.bordro-gordum` |
| `genel_mudur` | Genel Müdür | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.devam-onay` `ik.izin-onay` `ik.izin-talep` `ik.pozisyon-onay` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.devam-onay` `ik.izin-onay` `ik.izin-talep` `ik.pozisyon-onay` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.devam-onay` `ik.izin-onay` `ik.izin-talep` `ik.pozisyon-onay` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.devam-onay` `ik.izin-onay` `ik.izin-talep` `ik.pozisyon-onay` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.devam-onay` `ik.izin-onay` `ik.izin-talep` `ik.pozisyon-onay` |
| `planlama_proje` | Planlama ve Proje | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `kalite` | Kalite | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `cam` | CAM | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.ik-islemlerim` | `ik.bordro-gordum` `ik.izin-talep` |
| `operator` | Operatör | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `bakim` | Bakım | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `satin_alma` | Satın Alma | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `depo` | Depo | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `sevkiyat` | Sevkiyat | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `satis` | Satış | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.ik` `sayfa.ik-islemlerim` | `ik.oku` `ik.personel-yaz` `ik.hesap-ac` `ik.ucret-yaz` `ik.izin-yaz` `ik.izin-talep` `ik.izin-onay` `ik.devam-yaz` `ik.devam-onay` `ik.bordro-kesinlestir` `ik.bordro-kilit-ac` `ik.performans-yaz` `ik.egitim-yaz` `ik.ise-alim-yaz` `ik.pozisyon-onay` `ik.ayar-yaz` `ik.ozel-veri-oku` `ik.bordro-gordum` |
| `idari_isler` | İdari İşler | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.ik-islemlerim` | `ik.izin-talep` `ik.bordro-gordum` |

### İmza yetkileri (`imza-yetkileri`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.imza-yetkileri` | - |
| `genel_mudur` | Genel Müdür | `sayfa.imza-yetkileri` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.imza-yetkileri` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.imza-yetkileri` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.imza-yetkileri` | - |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.imza-yetkileri` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.imza-yetkileri` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.imza-yetkileri` | - |
| `kalite` | Kalite | `sayfa.imza-yetkileri` | - |
| `cam` | CAM | `sayfa.imza-yetkileri` | - |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.imza-yetkileri` | - |
| `operator` | Operatör | `sayfa.imza-yetkileri` | - |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.imza-yetkileri` | - |
| `bakim` | Bakım | `sayfa.imza-yetkileri` | - |
| `satin_alma` | Satın Alma | `sayfa.imza-yetkileri` | - |
| `depo` | Depo | `sayfa.imza-yetkileri` | - |
| `sevkiyat` | Sevkiyat | `sayfa.imza-yetkileri` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.imza-yetkileri` | - |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.imza-yetkileri` | - |
| `satis` | Satış | `sayfa.imza-yetkileri` | - |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.imza-yetkileri` | - |
| `idari_isler` | İdari İşler | `sayfa.imza-yetkileri` | - |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.imza-yetkileri` | - |

### İstasyonlar (`istasyonlar`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.istasyonlar` | `istasyonlar.yaz` `istasyonlar.istasyon-yaz` `istasyonlar.makine-yaz` `istasyonlar.is-merkezi-yaz` `istasyonlar.kisi-ata` `istasyonlar.ekip-yaz` `istasyonlar.yetkinlik-yaz` `istasyonlar.aparat-yaz` `istasyonlar.tanim-yaz` `istasyonlar.makine-durumu` |
| `genel_mudur` | Genel Müdür | `sayfa.istasyonlar` | `istasyonlar.makine-durumu` `istasyonlar.yaz` `istasyonlar.istasyon-yaz` `istasyonlar.makine-yaz` `istasyonlar.is-merkezi-yaz` `istasyonlar.kisi-ata` `istasyonlar.ekip-yaz` `istasyonlar.yetkinlik-yaz` `istasyonlar.aparat-yaz` `istasyonlar.tanim-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.istasyonlar` | `istasyonlar.makine-durumu` `istasyonlar.yaz` `istasyonlar.istasyon-yaz` `istasyonlar.makine-yaz` `istasyonlar.is-merkezi-yaz` `istasyonlar.kisi-ata` `istasyonlar.ekip-yaz` `istasyonlar.yetkinlik-yaz` `istasyonlar.aparat-yaz` `istasyonlar.tanim-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.istasyonlar` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.istasyonlar` | `istasyonlar.makine-durumu` `istasyonlar.yaz` `istasyonlar.istasyon-yaz` `istasyonlar.makine-yaz` `istasyonlar.is-merkezi-yaz` `istasyonlar.kisi-ata` `istasyonlar.ekip-yaz` `istasyonlar.yetkinlik-yaz` `istasyonlar.aparat-yaz` `istasyonlar.tanim-yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.istasyonlar` | - |
| `cam` | CAM | `sayfa.istasyonlar` | - |
| `bakim` | Bakım | `sayfa.istasyonlar` | `istasyonlar.makine-durumu` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.istasyonlar` | `istasyonlar.makine-durumu` |

### Ölçü aletleri (`kalibrasyon`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.kalibrasyon` | - |
| `genel_mudur` | Genel Müdür | `sayfa.kalibrasyon` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.kalibrasyon` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.kalibrasyon` | - |
| `kalite` | Kalite | `sayfa.kalibrasyon` | `kalibrasyon.yaz` |

### Kalite merkezi (`kalite-merkezi`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` `kalite-merkezi.onayla` `kalite-merkezi.kurul-kalite-yonetim` |
| `genel_mudur` | Genel Müdür | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` `kalite-merkezi.onayla` `kalite-merkezi.kurul-genel-mudur` `kalite-merkezi.denetim-dofu-kapat` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` `kalite-merkezi.onayla` `kalite-merkezi.denetim-dofu-kapat` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` `kalite-merkezi.kurul-uretim` |
| `kalite` | Kalite | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` `kalite-merkezi.yaz` `kalite-merkezi.onayla` `kalite-merkezi.kurul-kalite` `kalite-merkezi.tedarikci-gor` `kalite-merkezi.tedarikci-onayla` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.kalite-merkezi` | `kalite-merkezi.oku` |
| `planlama_proje` | Planlama ve Proje | - | `kalite-merkezi.tedarikci-gor` |
| `satin_alma` | Satın Alma | - | `kalite-merkezi.tedarikci-gor` `kalite-merkezi.tedarikci-degerlendir` `kalite-merkezi.kurul-satin-alma` |
| `satin_alma_muduru` | Satın Alma Müdürü | - | `kalite-merkezi.kurul-satin-alma` |
| `cam` | CAM | - | `kalite-merkezi.kurul-cam` |

### Personel (`kisiler`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.personel` | `kisiler.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.personel` | `kisiler.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.personel` | `kisiler.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.personel` | `kisiler.oku` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.personel` | `kisiler.oku` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.personel` | `kisiler.oku` `kisiler.raci-yaz` |
| `planlama_proje` | Planlama ve Proje | - | `kisiler.oku` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.personel` | `kisiler.oku` `kisiler.yaz` |
| `idari_isler` | İdari İşler | `sayfa.personel` | `kisiler.oku` |

### Kuyruk (`kuyruk`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.kuyruk` | - |
| `genel_mudur` | Genel Müdür | `sayfa.kuyruk` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.kuyruk` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.kuyruk` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.kuyruk` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.kuyruk` | - |
| `operator` | Operatör | `sayfa.kuyruk` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.kuyruk` | - |

### Logo (`logo`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.logo-gecisi` | - |
| `genel_mudur` | Genel Müdür | `sayfa.logo-gecisi` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.logo-gecisi` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.logo-gecisi` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.logo-gecisi` `sayfa.logo-irsaliyeleri` | `logo.siparis-duzelt` `logo.irsaliye-oku` `logo.giden-oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.logo-gecisi` | - |
| `kalite` | Kalite | `sayfa.logo-gecisi` | - |
| `cam` | CAM | `sayfa.logo-gecisi` | - |
| `satin_alma` | Satın Alma | `sayfa.logo-gecisi` `sayfa.logo-irsaliyeleri` | `logo.irsaliye-oku` `logo.giden-oku` |
| `depo` | Depo | `sayfa.logo-gecisi` `sayfa.logo-irsaliyeleri` | `logo.irsaliye-oku` |
| `sevkiyat` | Sevkiyat | `sayfa.logo-irsaliyeleri` | `logo.irsaliye-oku` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.logo-irsaliyeleri` | `logo.irsaliye-oku` `logo.giden-oku` |

### Malzeme kartı: gelecek ve partiler (`malzeme-izi`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.malzeme-izi` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.malzeme-izi` | - |
| `kalite` | Kalite | `sayfa.malzeme-izi` | - |
| `satin_alma` | Satın Alma | `sayfa.malzeme-izi` | - |
| `depo` | Depo | `sayfa.malzeme-izi` | - |

### Malzeme kataloğu (`malzemeler`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.malzemeler` | `malzemeler.yaz` `malzemeler.onayla` `malzemeler.tanim-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.malzemeler` | `malzemeler.onayla` `malzemeler.tanim-yaz` `malzemeler.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.malzemeler` | `malzemeler.onayla` `malzemeler.tanim-yaz` `malzemeler.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.malzemeler` | `malzemeler.tanim-yaz` `malzemeler.yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.malzemeler` | `malzemeler.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.malzemeler` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.malzemeler` | `malzemeler.yaz` `malzemeler.tanim-yaz` |
| `kalite` | Kalite | `sayfa.malzemeler` | `malzemeler.yaz` `malzemeler.onayla` |
| `cam` | CAM | `sayfa.malzemeler` | `malzemeler.yaz` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.malzemeler` | - |
| `satin_alma` | Satın Alma | `sayfa.malzemeler` | `malzemeler.yaz` |
| `depo` | Depo | `sayfa.malzemeler` | `malzemeler.yaz` |

### Markalama (`markalama`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `kalite` | Kalite | `sayfa.markalama` | - |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.markalama` | `markalama.seri-ver` `markalama.tanim-yaz` |

### Plan Matrisi (`matris`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.matris` | - |
| `genel_mudur` | Genel Müdür | `sayfa.matris` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.matris` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.matris` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.matris` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.matris` | - |

### Günlük Mesai (`mesai`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.mesai` | - |
| `genel_mudur` | Genel Müdür | `sayfa.mesai` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.mesai` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.mesai` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.mesai` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.mesai` | - |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.mesai` | - |
| `idari_isler` | İdari İşler | `sayfa.mesai` | - |

### Mesaj (`mesaj`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `kalite` | Kalite | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `cam` | CAM | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `operator` | Operatör | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `bakim` | Bakım | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `satin_alma` | Satın Alma | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `depo` | Depo | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `sevkiyat` | Sevkiyat | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `satis` | Satış | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `idari_isler` | İdari İşler | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.mesaj` | `mesaj.oku` `mesaj.yaz` |

### Müşteriler ve tedarikçiler (`musteri-tedarikci`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |
| `kalite` | Kalite | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` |
| `satin_alma` | Satın Alma | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |
| `depo` | Depo | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` |
| `sevkiyat` | Sevkiyat | - | `musteri-tedarikci.oku` |
| `satis` | Satış | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.musteri-tedarikci` | `musteri-tedarikci.oku` `musteri-tedarikci.yaz` |

### Güvenlik ve karşılama (`nizamiye`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.nizamiye` | `nizamiye.oku` `nizamiye.kart-yonet` |
| `genel_mudur` | Genel Müdür | `sayfa.nizamiye` | `nizamiye.kart-yonet` `nizamiye.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.nizamiye` | `nizamiye.kart-yonet` `nizamiye.oku` |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.nizamiye` | `nizamiye.oku` `nizamiye.yaz` |
| `insan_kaynaklari` | İnsan Kaynakları | - | `nizamiye.pdks-aktar` |
| `idari_isler` | İdari İşler | `sayfa.nizamiye` | `nizamiye.oku` `nizamiye.yaz` `nizamiye.kart-yonet` |

### OEE (`oee`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.oee` | `oee.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.oee` | `oee.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.oee` | `oee.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.oee` | `oee.oku` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.oee` | `oee.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.oee` | `oee.oku` |

### Ortak dosyalar (`ortak-dosyalar`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.ortak-dosyalar` | - |
| `genel_mudur` | Genel Müdür | `sayfa.ortak-dosyalar` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.ortak-dosyalar` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.ortak-dosyalar` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.ortak-dosyalar` | - |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.ortak-dosyalar` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.ortak-dosyalar` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.ortak-dosyalar` | - |
| `kalite` | Kalite | `sayfa.ortak-dosyalar` | - |
| `cam` | CAM | `sayfa.ortak-dosyalar` | - |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.ortak-dosyalar` | - |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.ortak-dosyalar` | - |
| `bakim` | Bakım | `sayfa.ortak-dosyalar` | - |
| `satin_alma` | Satın Alma | `sayfa.ortak-dosyalar` | - |
| `depo` | Depo | `sayfa.ortak-dosyalar` | - |
| `sevkiyat` | Sevkiyat | `sayfa.ortak-dosyalar` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.ortak-dosyalar` | - |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.ortak-dosyalar` | - |
| `satis` | Satış | `sayfa.ortak-dosyalar` | - |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.ortak-dosyalar` | - |
| `idari_isler` | İdari İşler | `sayfa.ortak-dosyalar` | - |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.ortak-dosyalar` | - |

### Ana sayfa (`pano`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | - | `pano.sirket-ozeti` |
| `genel_mudur` | Genel Müdür | - | `pano.sirket-ozeti` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | - | `pano.sirket-ozeti` |

### Planlama (`plan`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.plan` | `plan.kilitle` `plan.studyo` `plan.canliya-al` `plan.bedel-ayari` `plan.oku` `plan.planlama-oku` `plan.yaz` `plan.motor-ayari` |
| `genel_mudur` | Genel Müdür | `sayfa.plan` | `plan.bedel-ayari` `plan.canliya-al` `plan.kilitle` `plan.motor-ayari` `plan.oku` `plan.planlama-oku` `plan.studyo` `plan.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.plan` | `plan.bedel-ayari` `plan.canliya-al` `plan.kilitle` `plan.motor-ayari` `plan.oku` `plan.planlama-oku` `plan.studyo` `plan.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.plan` | `plan.canliya-al` `plan.kilitle` `plan.motor-ayari` `plan.oku` `plan.planlama-oku` `plan.sistem-ayari` `plan.studyo` `plan.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.plan` | `plan.oku` `plan.planlama-oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.plan` | `plan.yaz` `plan.canliya-al` `plan.kilitle` `plan.studyo` `plan.oku` `plan.planlama-oku` `plan.motor-ayari` |
| `kalite` | Kalite | - | `plan.oku` |
| `cam` | CAM | - | `plan.oku` |
| `proses_muhendisi` | Proses Mühendisi | - | `plan.oku` |
| `bakim` | Bakım | - | `plan.oku` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | - | `plan.oku` |

### Müşteri ve tedarikçi portalı (`portal`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.portal` | `portal.oku` `portal.yaz` `portal.satinalma` `portal.satis` `portal.finans` `portal.kalite` |
| `genel_mudur` | Genel Müdür | `sayfa.portal` | `portal.finans` `portal.kalite` `portal.oku` `portal.satinalma` `portal.satis` `portal.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.portal` | `portal.finans` `portal.kalite` `portal.oku` `portal.satinalma` `portal.satis` `portal.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.portal` | `portal.oku` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.portal` | `portal.oku` `portal.satinalma` `portal.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.portal` | `portal.oku` |
| `kalite` | Kalite | `sayfa.portal` | `portal.oku` `portal.yaz` `portal.kalite` |
| `satin_alma` | Satın Alma | `sayfa.portal` | `portal.oku` `portal.yaz` `portal.satinalma` |
| `sevkiyat` | Sevkiyat | `sayfa.portal` | `portal.oku` `portal.yaz` |
| `satis` | Satış | `sayfa.portal` | `portal.oku` `portal.yaz` `portal.satis` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.portal` | `portal.oku` `portal.yaz` `portal.finans` |

### Profil ve şikayet, istek, öneri (`profil`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.geri-bildirim` `sayfa.profil` | `profil.geri-bildirim-oku` `profil.geri-bildirim-yanitla` `profil.geri-bildirim-kategori-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.geri-bildirim` `sayfa.profil` | `profil.geri-bildirim-oku` `profil.geri-bildirim-yanitla` `profil.geri-bildirim-kategori-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.geri-bildirim` `sayfa.profil` | `profil.geri-bildirim-oku` `profil.geri-bildirim-yanitla` `profil.geri-bildirim-kategori-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.profil` | - |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.profil` | - |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.profil` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.profil` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.profil` | - |
| `kalite` | Kalite | `sayfa.profil` | - |
| `cam` | CAM | `sayfa.profil` | - |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.profil` | - |
| `operator` | Operatör | `sayfa.profil` | - |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.profil` | - |
| `bakim` | Bakım | `sayfa.profil` | - |
| `satin_alma` | Satın Alma | `sayfa.profil` | - |
| `depo` | Depo | `sayfa.profil` | - |
| `sevkiyat` | Sevkiyat | `sayfa.profil` | - |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.profil` | - |
| `guvenlik_gorevlisi` | Güvenlik Görevlisi | `sayfa.profil` | - |
| `satis` | Satış | `sayfa.profil` | - |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.geri-bildirim` `sayfa.profil` | `profil.geri-bildirim-oku` `profil.geri-bildirim-yanitla` `profil.geri-bildirim-kategori-yaz` |
| `idari_isler` | İdari İşler | `sayfa.profil` | - |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.profil` | - |

### Projeler (`projeler`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.yaz` `projeler.gorev-yaz` `projeler.statu-yaz` `projeler.statu-ayar` `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.sablon-yaz` `projeler.apqp-yaz` `projeler.apqp-kapi` |
| `genel_mudur` | Genel Müdür | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.gorev-yaz` `projeler.oku` `projeler.statu-ayar` `projeler.statu-yaz` `projeler.yaz` `projeler.gorev-isle` `projeler.gorev-kontrol` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.gorev-yaz` `projeler.oku` `projeler.statu-ayar` `projeler.statu-yaz` `projeler.yaz` `projeler.gorev-isle` `projeler.gorev-kontrol` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.gorev-yaz` `projeler.oku` `projeler.statu-yaz` `projeler.yaz` `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.sablon-yaz` `projeler.hazirlik-dagit` `projeler.maliyet-yuzdesi-oku` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` `projeler.gorev-kontrol` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.proje-gorevlerim` `sayfa.projeler` | `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.sablon-yaz` `projeler.hazirlik-dagit` `projeler.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.yaz` `projeler.gorev-yaz` `projeler.statu-yaz` `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.sablon-yaz` `projeler.hazirlik-dagit` `projeler.apqp-yaz` `projeler.maliyet-yuzdesi-oku` |
| `kalite` | Kalite | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.apqp-yaz` `projeler.apqp-kapi` |
| `cam` | CAM | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.proje-gorevlerim` `sayfa.projeler` | `projeler.gorev-isle` `projeler.gorev-kontrol` `projeler.hazirlik-dagit` `projeler.oku` `projeler.apqp-yaz` |
| `operator` | Operatör | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` `projeler.gorev-kontrol` |
| `markalama_gorevlisi` | Markalama Görevlisi | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` |
| `bakim` | Bakım | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` |
| `satin_alma` | Satın Alma | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |
| `depo` | Depo | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |
| `sevkiyat` | Sevkiyat | `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` `projeler.gorev-kontrol` |
| `satis` | Satış | `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` |
| `idari_isler` | İdari İşler | `sayfa.proje-gorevlerim` | `projeler.gorev-isle` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.projeler` `sayfa.proje-gorevlerim` | `projeler.oku` `projeler.gorev-isle` |

### Proses (`proses`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `genel_mudur` | Genel Müdür | `sayfa.proses` | `proses.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.proses` | `proses.oku` |
| `mudur` | Müdür | `sayfa.proses` | `proses.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.proses` | `proses.oku` `proses.on-rota-yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.proses` | `proses.oku` `proses.pfmea-yaz` `proses.nc-yaz` `proses.nc-onayla` `proses.sop-onayla` |
| `planlama_proje` | Planlama ve Proje | `sayfa.proses` | `proses.oku` `proses.on-rota-yaz` |
| `kalite` | Kalite | `sayfa.proses` | `proses.oku` `proses.pfmea-yaz` `proses.sop-yaz` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.proses` | `proses.oku` `proses.nc-yaz` `proses.on-rota-yaz` `proses.pfmea-yaz` `proses.sop-yaz` |
| `cam` | CAM | `sayfa.proses` | `proses.oku` |

### Reçete ve rota motoru (`recete-rota`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.recete-rota` | `recete-rota.oku` `recete-rota.yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.recete-rota` | `recete-rota.oku` `recete-rota.yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.recete-rota` | `recete-rota.oku` `recete-rota.yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.recete-rota` | `recete-rota.oku` `recete-rota.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.recete-rota` | `recete-rota.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.recete-rota` | `recete-rota.oku` `recete-rota.yaz` |
| `kalite` | Kalite | `sayfa.recete-rota` | `recete-rota.oku` |
| `cam` | CAM | `sayfa.recete-rota` | `recete-rota.oku` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.recete-rota` | `recete-rota.oku` |

### Rota (`rota`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.rota` `sayfa.emirler` | `rota.onayla` `rota.emre-kopyala` |
| `genel_mudur` | Genel Müdür | `sayfa.emirler` `sayfa.rota` | `rota.emre-kopyala` `rota.onayla` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.emirler` `sayfa.rota` | `rota.emre-kopyala` `rota.onayla` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.emirler` `sayfa.rota` | `rota.emre-kopyala` `rota.onayla` `rota.talimat-yaz` `rota.yaz` `rota.revizyon-yaz` `rota.onaya-gonder` `rota.sablon-yaz` `rota.taslak-ac` `rota.sure-kabul` `rota.sartname-yaz` `rota.sartname-yayinla` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.emirler` `sayfa.rota` | `rota.emre-kopyala` |
| `planlama_proje` | Planlama ve Proje | `sayfa.rota` `sayfa.emirler` | `rota.emre-kopyala` `rota.yaz` `rota.revizyon-yaz` `rota.onaya-gonder` `rota.sablon-yaz` `rota.taslak-ac` `rota.sure-kabul` `rota.talimat-yaz` `rota.sartname-yaz` `rota.sartname-yayinla` |
| `kalite` | Kalite | `sayfa.rota` `sayfa.emirler` | `rota.sartname-yaz` `rota.sartname-yayinla` |
| `cam` | CAM | `sayfa.rota` `sayfa.emirler` | `rota.talimat-yaz` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.rota` | `rota.onaya-gonder` `rota.revizyon-yaz` `rota.sablon-yaz` `rota.sartname-yaz` `rota.sure-kabul` `rota.talimat-yaz` `rota.taslak-ac` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.emirler` | - |

### Akıllı saat (`saat`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | - | `saat.uyari-ustlen` |
| `genel_mudur` | Genel Müdür | - | `saat.uyari-ustlen` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | - | `saat.uyari-ustlen` |
| `planlama_muduru` | Planlama Müdürü | - | `saat.uyari-ustlen` |
| `uretim_muduru` | Üretim Müdürü | - | `saat.oku` `saat.uyari-ustlen` |
| `planlama_proje` | Planlama ve Proje | - | `saat.uyari-ustlen` |
| `kalite` | Kalite | - | `saat.uyari-ustlen` |
| `bakim` | Bakım | - | `saat.uyari-ustlen` `saat.oku` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | - | `saat.uyari-ustlen` `saat.oku` |

### Satın alma (`satin-alma`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.talep-ac` `satin-alma.onayla` `satin-alma.oneri-gonder` `satin-alma.on-talep` |
| `genel_mudur` | Genel Müdür | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.onayla` `satin-alma.oneri-gonder` `satin-alma.talep-ac` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.onayla` `satin-alma.oneri-gonder` `satin-alma.talep-ac` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.talep-ac` `satin-alma.on-talep` `satin-alma.planlama-onayi` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.ayar` `satin-alma.fatura-bagla` `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.onayla` `satin-alma.oneri-gonder` `satin-alma.talep-ac` `satin-alma.yaz` `satin-alma.on-talep` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `planlama_proje` | Planlama ve Proje | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.talep-ac` `satin-alma.on-talep` |
| `kalite` | Kalite | `sayfa.taleplerim` `sayfa.tedarikci-degerlendirme` | `satin-alma.talep-ac` |
| `cam` | CAM | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `bakim` | Bakım | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `satin_alma` | Satın Alma | `sayfa.satin-alma` `sayfa.taleplerim` | `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.talep-ac` `satin-alma.yaz` `satin-alma.ayar` `satin-alma.fatura-bagla` `satin-alma.on-talep` |
| `depo` | Depo | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `idari_isler` | İdari İşler | `sayfa.taleplerim` | `satin-alma.talep-ac` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.satin-alma` | `satin-alma.oku` `satin-alma.fiyat-oku` `satin-alma.fatura-bagla` |

### Sevkiyat (`sevkiyat`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.sevkiyat` | `sevkiyat.is-yaz` `sevkiyat.oku` `sevkiyat.plan-yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.sevkiyat` | `sevkiyat.oku` `sevkiyat.is-yaz` `sevkiyat.plan-yaz` |
| `kalite` | Kalite | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `cam` | CAM | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `satin_alma` | Satın Alma | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `depo` | Depo | `sayfa.sevkiyat` | `sevkiyat.oku` `sevkiyat.is-yaz` `sevkiyat.plan-yaz` `sevkiyat.onayla` `sevkiyat.tanim-yaz` |
| `sevkiyat` | Sevkiyat | `sayfa.sevkiyat` | `sevkiyat.oku` `sevkiyat.is-yaz` `sevkiyat.plan-yaz` `sevkiyat.onayla` `sevkiyat.tanim-yaz` |
| `satis` | Satış | - | `sevkiyat.oku` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `idari_isler` | İdari İşler | `sayfa.sevkiyat` | `sevkiyat.oku` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.sevkiyat` | `sevkiyat.oku` |

### Satış siparişleri (`siparisler`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.siparisler` | `siparisler.oku` `siparisler.yaz` `siparisler.onayla` `siparisler.fiyat-oku` `siparisler.iskonto-onayla` `siparisler.termin-dene` `siparisler.maliyet-oku` `siparisler.termin-onayla` `siparisler.rfq-yaz` `siparisler.rfq-degerlendir` `siparisler.rfq-karar` |
| `genel_mudur` | Genel Müdür | `sayfa.siparisler` | `siparisler.fiyat-oku` `siparisler.iskonto-onayla` `siparisler.maliyet-oku` `siparisler.oku` `siparisler.onayla` `siparisler.termin-dene` `siparisler.termin-onayla` `siparisler.yaz` `siparisler.rfq-yaz` `siparisler.rfq-degerlendir` `siparisler.rfq-karar` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.siparisler` | `siparisler.fiyat-oku` `siparisler.iskonto-onayla` `siparisler.maliyet-oku` `siparisler.oku` `siparisler.onayla` `siparisler.termin-dene` `siparisler.termin-onayla` `siparisler.yaz` `siparisler.rfq-yaz` `siparisler.rfq-degerlendir` `siparisler.rfq-karar` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.siparisler` | `siparisler.oku` `siparisler.termin-dene` `siparisler.termin-onayla` `siparisler.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.siparisler` | `siparisler.oku` `siparisler.yaz` `siparisler.termin-onayla` `siparisler.rfq-yaz` `siparisler.rfq-degerlendir` |
| `kalite` | Kalite | `sayfa.siparisler` | `siparisler.oku` `siparisler.rfq-degerlendir` |
| `cam` | CAM | `sayfa.siparisler` | `siparisler.rfq-degerlendir` |
| `depo` | Depo | `sayfa.siparisler` | `siparisler.oku` |
| `sevkiyat` | Sevkiyat | `sayfa.siparisler` | `siparisler.oku` |
| `satis` | Satış | `sayfa.siparisler` | `siparisler.oku` `siparisler.yaz` `siparisler.fiyat-oku` `siparisler.termin-dene` `siparisler.termin-onayla` `siparisler.rfq-yaz` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.siparisler` | `siparisler.oku` `siparisler.yaz` `siparisler.fiyat-oku` |

### SmartES (`smartes`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.smartes` | `smartes.adet-onayla` |
| `genel_mudur` | Genel Müdür | `sayfa.smartes` | - |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.smartes` | - |
| `planlama_muduru` | Planlama Müdürü | `sayfa.smartes` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.smartes` | - |
| `planlama_proje` | Planlama ve Proje | `sayfa.smartes` | `smartes.adet-onayla` |

### Stok (`stok`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.stok` | `stok.giris` `stok.cikis` `stok.transfer` `stok.sayim` `stok.tanim` `stok.konum-yaz` `stok.raf-yaz` `stok.harita-yaz` `stok.malzeme-ayari` `stok.geri-al` `stok.eksi-onayla` `stok.skt-onayla` `stok.sayim-onayla` `stok.toplama` `stok.istek` `stok.statu-degistir` `stok.artan-ver` |
| `genel_mudur` | Genel Müdür | `sayfa.stok` | `stok.cikis` `stok.eksi-onayla` `stok.geri-al` `stok.giris` `stok.istek` `stok.sayim` `stok.sayim-onayla` `stok.skt-onayla` `stok.statu-degistir` `stok.tanim` `stok.konum-yaz` `stok.raf-yaz` `stok.harita-yaz` `stok.malzeme-ayari` `stok.toplama` `stok.transfer` `stok.artan-ver` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.stok` | `stok.cikis` `stok.eksi-onayla` `stok.geri-al` `stok.giris` `stok.istek` `stok.sayim` `stok.sayim-onayla` `stok.skt-onayla` `stok.statu-degistir` `stok.tanim` `stok.konum-yaz` `stok.raf-yaz` `stok.harita-yaz` `stok.malzeme-ayari` `stok.toplama` `stok.transfer` `stok.artan-ver` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.stok` | `stok.istek` `stok.toplama` `stok.fason-donus` `stok.artan-ver` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.stok` | `stok.istek` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.stok` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.stok` | `stok.istek` `stok.fason-donus` `stok.artan-ver` |
| `planlama_proje` | Planlama ve Proje | `sayfa.stok` | `stok.toplama` `stok.istek` `stok.fason-donus` `stok.artan-ver` |
| `kalite` | Kalite | `sayfa.stok` | `stok.istek` |
| `cam` | CAM | - | `stok.istek` |
| `proses_muhendisi` | Proses Mühendisi | - | `stok.istek` |
| `operator` | Operatör | - | `stok.istek` |
| `markalama_gorevlisi` | Markalama Görevlisi | - | `stok.istek` |
| `bakim` | Bakım | `sayfa.stok` | `stok.istek` |
| `satin_alma` | Satın Alma | `sayfa.stok` | `stok.istek` |
| `depo` | Depo | `sayfa.stok` | `stok.giris` `stok.cikis` `stok.transfer` `stok.sayim` `stok.statu-degistir` `stok.tanim` `stok.konum-yaz` `stok.raf-yaz` `stok.harita-yaz` `stok.malzeme-ayari` `stok.toplama` `stok.istek` `stok.malzeme-fisi-gonder` |
| `sevkiyat` | Sevkiyat | `sayfa.stok` | `stok.cikis` `stok.istek` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | - | `stok.istek` |
| `satis` | Satış | - | `stok.istek` |
| `insan_kaynaklari` | İnsan Kaynakları | - | `stok.istek` |
| `idari_isler` | İdari İşler | - | `stok.istek` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.stok` | `stok.istek` |

### Takımhane (`takimhane`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.takimhane` | `takimhane.cikis-iade` |
| `genel_mudur` | Genel Müdür | `sayfa.takimhane` | `takimhane.cikis-iade` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.takimhane` | `takimhane.cikis-iade` |
| `takimhane_operatoru` | Takımhane Operatörü | `sayfa.takimhane` | `takimhane.cikis-iade` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.takimhane` | - |
| `bakim` | Bakım | `sayfa.takimhane` | - |
| `depo` | Depo | `sayfa.takimhane` | `takimhane.cikis-iade` |

### Takvim (`takvim`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `planlama_muduru` | Planlama Müdürü | `sayfa.takvim` | `takvim.oku` |
| `planlama_proje` | Planlama ve Proje | `sayfa.takvim` | `takvim.oku` |

### Terminal (`terminal`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.terminal` | `terminal.uret` |
| `genel_mudur` | Genel Müdür | `sayfa.terminal` | `terminal.uret` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.terminal` | `terminal.uret` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.terminal` | - |
| `uretim_muduru` | Üretim Müdürü | `sayfa.terminal` | `terminal.uret` |
| `planlama_proje` | Planlama ve Proje | `sayfa.terminal` | - |
| `kalite` | Kalite | `sayfa.terminal` | `terminal.uret` |
| `operator` | Operatör | `sayfa.terminal` | `terminal.uret` |
| `depo` | Depo | - | `terminal.uret` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.terminal` | `terminal.uret` |

### Toplantılar (`toplantilar`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.toplantilar` | `toplantilar.yaz` `toplantilar.oku` |
| `genel_mudur` | Genel Müdür | `sayfa.toplantilar` | `toplantilar.yaz` `toplantilar.oku` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.toplantilar` | `toplantilar.yaz` `toplantilar.oku` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.toplantilar` | `toplantilar.yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | `sayfa.toplantilar` | `toplantilar.yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.toplantilar` | `toplantilar.yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.toplantilar` | `toplantilar.yaz` |

### Üretim emirleri (`uretim-emirleri`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.fason` `uretim-emirleri.hazirlik-muaf` `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-onay` `uretim-emirleri.adim-durumu-yaz` `uretim-emirleri.kartsiz-baslat` |
| `genel_mudur` | Genel Müdür | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.fason` `uretim-emirleri.hazirlik-muaf` `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-onay` `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.adim-durumu-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.fason` `uretim-emirleri.hazirlik-muaf` `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-onay` `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.adim-durumu-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.fason` `uretim-emirleri.hazirlik-muaf` `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-onay` `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.adim-durumu-yaz` |
| `satin_alma_muduru` | Satın Alma Müdürü | - | `uretim-emirleri.fason` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.ara-istasyon` `uretim-emirleri.fason` `uretim-emirleri.hazirlik-muaf` `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-onay` `uretim-emirleri.sayim-duzelt` `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.adim-durumu-yaz` `uretim-emirleri.kartsiz-baslat` `uretim-emirleri.hazirlik-ayar` `uretim-emirleri.terminal-kural` |
| `planlama_proje` | Planlama ve Proje | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.yaz` `uretim-emirleri.emir-ac` `uretim-emirleri.rotasiz-ac` `uretim-emirleri.duzenle` `uretim-emirleri.adim-yaz` `uretim-emirleri.uretim-ekle` `uretim-emirleri.bol-birlestir` `uretim-emirleri.plana-al` `uretim-emirleri.beklet` `uretim-emirleri.iptal` `uretim-emirleri.fason` `uretim-emirleri.kapanis-oku` `uretim-emirleri.adim-durumu-yaz` |
| `kalite` | Kalite | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | `uretim-emirleri.kapanis-oku` `uretim-emirleri.kapanis-kalite` |
| `cam` | CAM | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | - |
| `proses_muhendisi` | Proses Mühendisi | `sayfa.adim-durumu` `sayfa.uretim-emirleri` | - |
| `operator` | Operatör | - | `uretim-emirleri.ara-istasyon` |
| `satin_alma` | Satın Alma | - | `uretim-emirleri.fason` |
| `depo` | Depo | - | `uretim-emirleri.fason` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | - | `uretim-emirleri.ara-istasyon` `uretim-emirleri.sayim-duzelt` |
| `muhasebe_finans` | Muhasebe ve Finans | `sayfa.uretim-emirleri` `sayfa.adim-durumu` | - |

### Vardiya ve mesai (`vardiya`)

| Rol | Ad | Sayfalar | İşlemler |
|---|---|---|---|
| `mudur` | Müdür | `sayfa.vardiya` | `vardiya.yaz` `vardiya.gecmis-yaz` `vardiya.durus-yaz` `vardiya.tanim-yaz` |
| `genel_mudur` | Genel Müdür | `sayfa.vardiya` | `vardiya.durus-yaz` `vardiya.gecmis-yaz` `vardiya.yaz` `vardiya.tanim-yaz` |
| `genel_mudur_yardimcisi` | Genel Müdür Yardımcısı | `sayfa.vardiya` | `vardiya.durus-yaz` `vardiya.gecmis-yaz` `vardiya.yaz` `vardiya.tanim-yaz` |
| `planlama_muduru` | Planlama Müdürü | `sayfa.vardiya` | `vardiya.durus-yaz` `vardiya.yaz` `vardiya.tanim-yaz` |
| `uretim_muduru` | Üretim Müdürü | `sayfa.vardiya` | `vardiya.durus-yaz` `vardiya.gecmis-yaz` `vardiya.yaz` `vardiya.tanim-yaz` |
| `planlama_proje` | Planlama ve Proje | `sayfa.vardiya` | `vardiya.yaz` `vardiya.durus-yaz` `vardiya.tanim-yaz` |
| `vardiya_sorumlusu` | Vardiya Sorumlusu | `sayfa.vardiya` | `vardiya.yaz` `vardiya.tanim-yaz` |
| `insan_kaynaklari` | İnsan Kaynakları | `sayfa.vardiya` | `vardiya.tanim-yaz` |
| `idari_isler` | İdari İşler | `sayfa.vardiya` | - |

## Yalnız yöneticide

Hiçbir role verilmez; yalnız bayraklı yönetici yapar:

- rol yönetimi: `kisiler.rol-yonet`
- başkasının parolasını değiştirme: `kisiler.parola-degistir`
- sağlık ayrıntısı: `saglik.ayrinti-oku`
- Arkon yöneticisi: `arkon.yonetici`
- değişiklik kurulunda yetkilisi olmayan birimin yerine imza: `degisiklik-yonetimi.ccb-karar` (4952)
- hatalı parça kurulunda yetkilisi olmayan birimin yerine imza: `kalite-merkezi.kurul-yerine` (4877)
- Logo birim seti listesini yazma: `logo.birim-seti-yaz`
- ikinci kişi onayı eşik tutarlarını yazma: `finans.onay-ayar`
- şoförün kimlik numarasını tam görme: `sevkiyat.sofor-kimlik-oku` (3685; sevk planlayıcı girer ve maskeli görür)
- SmartES kod eşlemelerini düzenleme: `smartes.esleme-yaz`
- Tezgah bağlantısı (deneme) sayfası: `sayfa.tezgah-baglantisi` (3373 a)
- denetim kaydının gövdesi ve bütün parametreleri: `denetim.govde-oku`
- Mesaj kurulumu: `mesaj.yonet`
- Güvenlik Merkezi sayfası, okuma ve yönetme: `sayfa.guvenlik` `guvenlik.oku` `guvenlik.yonet` (kullanıcı onayı 2026-10-14)
- ortak cihaz kaydı ve iptali: `oturum.ortak-cihaz` (kart #739, karar 738 a)
- form bölümü ve numara öneki, yayımlanmış formu okuyanları genişletme, Ortak Dosyalar'a ekleme: `formlar.ayar-yaz` (4886)
- Baştan kurda başlamış işin kalan kısmını da dizme: `plan.baslamis-diz` (3600)
- malzeme onay akışını açıp kapatma (işlem değildir; müdür ve planlama öteki tanım ve ayarları `malzemeler.tanim-yaz` ile yazar)

Tabloda hiçbir rolde geçmeyen kayıtlı işlem de yalnız yöneticidedir.

## Kurallar

- Arkon kullanan kişiye tek Arkon rollü TMI rolü verilir. İki Arkon rollü kişide roller birleşmez: Arkon'un öncelik sırasındaki ilk rol
  kalır (yönetici, planlama, hazırlık, kalite, bakım, amir, operatör), ötekinin Arkon yetkisi düşer.
- Müdür rolleri (2177-1): bu bölümde "müdür" geçen her kural Genel Müdür ve Genel Müdür Yardımcısı için de geçerlidir; ikisi Müdür'ün yetkileriyle açılır. Tek istisna: duruş ve hurda nedeni yazma (`durus-nedenleri.yaz`) yalnız Müdür ve Planlama ve Proje'de kalır, müdür rollerinin hiçbirine geçmez (139 a, 160 a, 2177-4 a).
  Alan müdürleri kendi ekip rolünün yetkilerini, alanının onaylarını ve ekip onaylarını (`ik.izin-onay` `ik.devam-onay` `ik.pozisyon-onay`) taşır:
  Planlama Müdürü planlama ve projeden, Satın Alma Müdürü satın almadan, Üretim Müdürü vardiya sorumlusundan türer. Stok geri alma ve stok onayları,
  finans rakamı ve şirket özeti alan müdürlerine verilmez.
- Üretim yetkisi (`terminal.uret`) yalnız müdür, operatör, vardiya sorumlusu, Üretim Müdürü, kalite ve depodadır (depo: karar 3556, 22.11.2026). Arkon'da başka rolle girilen sayım TMI emrine "yetki yok" diye yansır.
  Başkasının sayımını düzeltme (`uretim-emirleri.sayim-duzelt`) yalnız vardiya sorumlusu, Üretim Müdürü ve yöneticidedir (185 a, 195 a, 2177-1); müdür `arkon.amir` taşısa da almaz.
- Kartsız başlatma ve operatörün çağrısına izin (`uretim-emirleri.kartsiz-baslat`) yönetici, Üretim Müdürü ve müdürdedir (3921 a, 29.11.2026).
- Üretim Terminali başlatma ve bitirme kuralları (`uretim-emirleri.terminal-kural`, Arkon Ayarlar › Üretim) yönetici ve Üretim Müdüründedir (4213 karar 3, 04.12.2026). Refakat kartsız başlatma kipi "Sorarak geç" iken operatör de gerekçeyle başlatır; yetki satırı değişmez (karar 4).
- Vardiya sorumlusu vardiya ekranını görür ve yazar (`vardiya.yaz`, 195 a); kalite ve sevkiyat firma kartını okur, finans rakamı görmez (201 a); müdür Üretim Terminali'ni açar.
- `arkon.yansima-oku` (TMI'ye yazılamayan Arkon kayıtları listesi) ve `arkon.yansima-yeniden` (hatalı kaydı yeniden deneme) Arkon rolü
  değildir; kişinin Arkon rolünü değiştirmez. Yeniden deneyen rol listeyi de okur.
- İstasyon tanım yazımı sekiz eyleme bölündü (3165 a): istasyon, makine, iş merkezi, kişi atama (iş merkezi kısıtı dahil), ekip, yetkinlik,
  aparat kapasitesi ve operasyon tipi (tesis şablonu dahil; şablon iş merkezi ve istasyon eylemini de ister). Her yazma ucu tek eylem ister; Excel ile toplu kayıt satırdaki her kayıt türünün eylemini ister. `istasyonlar.yaz` hiçbir ucu
  açmaz, taşıyan rollerin satırında ayrı kartla kalkana dek durur; makineyi düzenleyen durumunu da değiştirir.
- Rota yazımı beş eyleme bölündü (3165 a): revizyon düzenleme (kaydet, iptal, kopyala, adım şartnamesi ve ekipmanı, Excel), onaya gönderme,
  rota şablonu, taslak açma (karttan, üründen, başka üründen kopya isteği) ve gerçekleşen süre (yazma ve kabul; kabul açık taslak yoksa taslağı
  kendisi açar). Excel açık taslağı olmayan üründe taslak açacaksa, kopyalama da her zaman, taslak açma eylemini de ister. `rota.yaz` hiçbir ucu açmaz, ayrı kartla kalkar.
- Fabrika haritası yazımı beş eyleme bölündü (3165 a): salon açma, yerleşim ve hücre atama; fabrika yerleşimini kaydetme; kroki (çizme, hizalama,
  silme, kroki ayarı, Çizim Merkezi'nden kroki); 3B model (yükleme, ayar, silme, istasyona bağlama, Çizim Merkezi modelleri); kalem ve göz görünümleri.
  `atolye.yaz` hiçbir ucu açmaz, ayrı kartla kalkar.
- Stok tanım yazımı dört eyleme bölündü (3165 a): konum (ekleme, düzenleme, pasif yapma, haritadan eşleme); raf (ekleme, düzenleme, pasif yapma, depo
  bölümünün rafları, raf kodlaması ve yeniden numaralama); depo haritası ve göz kalemleri (bölümü depo yapma, yerleşim); malzemenin stok ayarı.
  Dördü de stok okumayı açar. `stok.tanim` hiçbir ucu ve okumayı açmaz, ayrı kartla kalkar.
- Finans yönetimi sekiz eyleme bölündü (3165 a): iptal (belge, ödeme, dağıtım, mahsup, virman); çek (karşılıksız, geri alma, iptal); hesap (kasa ve banka);
  oran (genel gider, KDV); sabit kıymet; maliyet (birim maliyet yazma ve kaldırma); düzenli ödeme; ayar (bütçe, ayar, toplu içe aktarma).
  `finans.yonet` hiçbir ucu açmaz, ayrı kartla kalkar.
- Üretim emri yazımı sekiz eyleme bölündü (3165 a, 3207 a): rotadan emir açma ve adımları rotadan yenileme, rotasız emir açma, öncelik, tür,
  üretim yeri ve toplu güncelleme, adım ekleme ve düzenleme (ek adım, rework), bölme ve birleştirme, plana alma, bekletme, iptal ve arşive alma
  (kapatma dahil). Sevkiyatta ürün kalemini serbest bırakma düzenleme eylemini ister. `uretim-emirleri.yaz` hiçbir ucu açmaz, ayrı kartla kalkar.
- Kalibrasyon okuma uçları sayfa işlemini kabul eder: `kalibrasyon.oku` hiçbir role verilmez, okuyan rol `sayfa.kalibrasyon` taşır.
- Depo rolü Arkon operatör rolü taşır (`arkon.operator`, kart 3549, 22.11.2026): Üretim Terminali'nde Toplama, Mal kabul ve Yükle sekmeleri açılır; Arkon MES sayfası (`sayfa.arkon`) verilmez; depo `terminal.uret` de taşır (karar 3556), Toplama sayımı üretim emrine yansır. Kalite rolü terminalden başlatır ve sayar (`prod.run`, kart 3548).
- Depo rolü depo işini yapan kişiye ek rol olarak verilir. Bakım rolü Arkon'u açar ve stoğu yalnız okur; `stok.cikis` almaz, malzemeyi depo çıkarır.
- Depo ve müdür Stok Merkezi'nin işlemlerini taşır; stok tanımı (raf, konum) depoya da verilir (kart #1225). Hareketi geri alma (`stok.geri-al`) ve elle eksiye
  düşüm onayı (`stok.eksi-onayla`) yalnız müdürdedir (1387 a); depo kendi hareketini geri alamaz. Terminalin ve akışların otomatik eksisi onay istemez.
  Son kullanma tarihi geçmiş lotun çıkışını onaylama ve lotun SKT düzeltmesi (`stok.skt-onayla`) yalnız müdürdedir (2099-5 a, teyit).
  Sayım farkı onayı (`stok.sayim-onayla`) yalnız müdürdedir (1279 a, 1691 teyit): deponun eşiğini aşan kör sayım farkını sayandan başka kişi onaylar.
  Akışın (terminal, fason, sevk, kalite, CNC, emir) yazdığı hareket Stok Merkezi'nden geri alınmaz, yalnız yazan akış geri alır (1388 a). Planlama yalnız toplama yapar ve bitmiş işten artan parçayı başka işe verir (`stok.artan-ver`, 4985); bu yetki üretim müdüründe ve müdürlerde de vardır, depoda yoktur. Toplamayı açan kişi ya da `stok.toplama` taşıyan başkası kapatır.
- Firma kartı finans rakamlarından ayrı açılır ve Müşteriler ve Tedarikçiler sayfasındadır (kart #1164): satın alma ve planlama firma kartını okur ve yazar, rakam görmez (`finans.oku` yok);
  depo firma kartını yalnız okur ve finans sayfası almaz.
- Satın alma talebini satın almacı yürütür, tedarikçi ve ayarları yazar; onay (`satin-alma.onayla` `satin-alma.oneri-gonder`) yalnız müdür ve Satın Alma Müdürü'ndedir (2177-1), muhasebe yalnız okur.
  Talep açmayı (`satin-alma.talep-ac`) üretimdeki roller, İnsan Kaynakları, İdari İşler ve Takımhane Operatörü de alır (ana sayfa kartı); operatör almaz.
  Talebin 1. onayını (`satin-alma.planlama-onayi`) yalnız Planlama Müdürü verir.
  Talep açan her rol Planlama altındaki Taleplerim sayfasını (`sayfa.taleplerim`) da görür.
- Sevkiyat (kart #598): planlama iş ve plan yazar; depo ve Sevkiyat rolü ayrıca planı onaylar, nokta ve araç tanımlar; Sevkiyat rolü
  depo ile eş olarak stok sayfasını da açar; öbür roller sevkiyatı okur.
- Sevkiyat rolü Üretim Terminali'ni açar ve orada yalnız Yükle bölümünü görür (22.11.2026, kullanıcı kararı "sevkiyat rolüne terminal ve stok.cikis yetkisi ekle"): Arkon rolü (`arkon.operator`) ve `terminal.uret` verilmez; Toplama ve Mal kabul açılmaz (`stok.giris` yok). `stok.cikis` Stok Merkezi'ndeki çıkış uçlarını da açar (sevkiyat zaten `sayfa.stok` taşır).
- Fabrika haritası (kart #599): müdür, planlama, kalite, CAM ve depo sayfayı görür; yerleşimi yalnız planlama düzenler (3165 a ile beş eylem: salon, fabrika, kroki, model, kalem).
- Saatten uyarı üstlenme (`saat.uyari-ustlen`) müdür, planlama, kalite, vardiya sorumlusu ve bakımdadır (Soru 111 b, 22.10.2026); üstlenme uyarıyı kapatmaz.
  Emir listesini ve Fabrika Haritası'nı açmayan vardiya sorumlusu ve bakım saatteki okumayı `saat.oku` ile alır; bu işlem sayfa açmaz.
- Ana sayfanın şirket özeti bölümü (`pano.sirket-ozeti`) yalnız yönetici ve müdürdedir (kullanıcı kararı 73 b, 22.10.2026); bölümdeki kart ayrıca kendi okuma işlemini ister.
  Öteki roller panoda yalnız kendi işlerini, uyarılarını ve özetini görür.
- Operatör yalnız terminal ve kuyruğu görür (kart #713, #775); malzeme, sevkiyat, fabrika haritası ve Arkon MES sayfası verilmez. Arkon okuma uçları terminal ve kuyruk sayfasıyla açılır; Arkon işlemi `arkon.operator` kalır.
- Markalama (kart 2730-1 a+c, 10.11.2026; 2030 a ve 2048 b'nin yerine): Markalama sayfası, seri verme ve tanım yazma yalnız Markalama Görevlisi'ndedir; operatör almaz. Terminaldeki markalama panelini kullanacak kişiye iki rol birden verilir. Birim durumu (`markalama.durum-yaz`) rol almaz. Kalite sayfayı salt okur (4527 a, 16.12.2026): markalanan malzemeler ve seri izleme; yazma işlemi almaz.
- Malzeme 360 (4927 MZ-1, 24.12.2026): müdür, planlama, satın alma, kalite ve depo sayfayı açar; sayfa yalnız okur. Fiyat bölümü `finans.oku` ister: bu beş rolden yalnız müdür görür, satın alma fiyatı kendi sayfasında görür.
- NC/CAM program kaydı (3800 A, 27.11.2026): `proses.nc-yaz` yalnız üretim müdüründe (yönetici bayraklı rolle zaten alır); proses mühendisi okur.
- NC/CAM yazma ve onay (3923 a, 29.11.2026): `proses.nc-yaz` proses mühendisine de verildi; onay (imza) `proses.nc-onayla` yalnız üretim müdüründe (yönetici bayrakla). Yazma "onaylı" yazamaz; onaylı program kaydedilince onay düşer.
- PFMEA (3848-2 a, 29.11.2026): `proses.pfmea-yaz` proses mühendisi, kalite ve üretim müdüründe; proses dosyasını okuyan PFMEA'yı okur. AP ayar tablosu (`proses.pfmea-ap-ayar`) yalnız yöneticide (bayraklı rol).
- Hazırlık görevleri (3396-2 a, 3396-4 a, 17.11.2026): madde ve kademe ayarı (`uretim-emirleri.hazirlik-ayar`) üretim müdüründe; hazırlık projesi kurma ve görev dağıtma (`projeler.hazirlik-dagit`) planlama, üretim müdürü ve proses mühendisinde. Üretim müdürü ve proses mühendisi Proje > Hazırlık matrisi için proje okuma (`projeler.oku`, `sayfa.projeler`) da alır.
- CNC Kurulum Motoru: müdür, planlama ve CAM görür ve yazar (kayıt atölyede ortaktır); kalite ve bakım yalnız görür, değişiklikleri sekmede kalır. Vardiya sorumlusu görür ve yalnız hazırlık adımlarını onaylar (`cnc-kurulum.hazirlik-onayla`, kullanıcı kararı 16.10.2026); tezgâh, takım ve stok kaydını değiştiremez. Operatör şimdilik görmez ve takım değişimi yazmaz (1393 c+, 1458 a, kart #1454).
- Reçete ve Rota Motoru (paket varsayımı, 13.10.2026): Rota'yı gören roller; müdür ve planlama görür ve yazar (kayıt atölyede ortaktır); kalite ve CAM yalnız görür, değişiklikleri sekmede kalır. Operatöre verilmez.
  Planlama sayfaları (`plan.planlama-oku`, ana menüde `sayfa.plan`) müdür ve planlamadadır (karar 195 a, 23.10.2026; Aşama 1'deki 353 a'nın yerine; 658 b, 663 a ile Reçete ve Rota'dan plan modülüne geçti).
  Planlama çalışmasını (`plan.yaz`) planlamanın yanında müdür de değiştirir ve onayladığı planı canlıya alır (karar 524/3 b, 25.10.2026).
- Kalite, bakım ve lojistik rollerine iş merkezi kısıtı verilmez.
- Portal'ın satış bölümü ve "Satış müdürü" onayı (`portal.satis`) müdür ve satıştadır (237.1, 267 a); sevkiyat Portal'ı bölümsüz açar.
- Satış siparişi ve teklif: sipariş ve teklif fiyatını, tutarı ve kârı (`siparisler.fiyat-oku`) müdür, satış ve muhasebe görür (karar 180, 65 a ile değişti, 21.10.2026; muhasebe 195 a, 23.10.2026); fiyatı görmeyen teklif sürümü veremez.
  Teklifi plana deneme ve satış taslağı açma (`siparisler.termin-dene`) müdür ve satıştadır; maliyet toplamı, birim maliyet ve kâr oranı yalnız
  `finans.maliyet-oku` ile görünür, dökümü (`siparisler.maliyet-oku`) yalnız müdürdedir (3401-1 a, 65 a'yı değiştirdi). Sipariş ceza oranı, ceza tavanı ve ödeme vadesi
  fiyatla görünür. Plan öncelik ayarının taban bedeli ve oranları `finans.maliyet-oku` ya da `plan.bedel-ayari` ile okunur, `plan.bedel-ayari` ile yazılır (3401-1 a).
- Alış fiyatı, satın alma teklif ve sipariş tutarı, kg fiyatı, alış analizi ve Logo son alış fiyatı `satin-alma.fiyat-oku` ister (3401-1 a): satın alma,
  satın alma müdürü, müdürler ve muhasebe görür; `satin-alma.oku` planlamaya talep, tedarikçi, termin ve durumu fiyatsız açar. Talaş satış fiyatı ve
  CNC Kurulum maliyet analizinin fiyat, ücret ve maliyeti `finans.maliyet-oku` ister.
  Başka termin bir siparişi geciktirirse satış taslağını müdür, plancı ya da satış (`siparisler.termin-onayla`, 63 b, 237.3 ve 272 1a) onaylar. Satış rolü firmayı okur, yazmaz;
  kendi siparişinin sevk ve proje durumunu sayfasız okur (`sevkiyat.oku`, `projeler.oku`, 237.2).
- Rotadan emir açma (`rota.emre-kopyala`) emir açan müdür ve planlamadadır (237.5).
