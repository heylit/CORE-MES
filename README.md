# CORE MES

CNC atölyesi için üretim planlama ve izlenebilirlik sistemi. Kurum içi çalışır.

## Kurulum

```
npm install
copy .env.ornek .env      (değerleri doldur; varsayılan yoktur)
npm run goc               (göçleri uygula)
npm run yonetici -- <kullanici_adi> "<Ad Soyad>"   (ilk yönetici; parolayı sorar)
npm run gelistir:sunucu   (http://127.0.0.1:4100/api/saglik)
npm run gelistir:istemci  (http://127.0.0.1:4101)
```

Gereken: Node 24+, PostgreSQL, `tmiv2` ve `tmiv2_test` veritabanları.

`git worktree` ile açılan ağaca `.env` kopyalanmaz; betikler ana çalışma ağacındakini okur.

## Doğrulama

`npm run kontrol` tip denetimi, modül sınırı denetimi ve bütün testleri koşar.

Yapı ve kurallar: `CLAUDE.md`. Mimari kararlar: `belgeler/adr/`.

## Nerede ne var

| Klasör | İçinde ne var |
|---|---|
| `sunucu/` | Sunucu: `cekirdek/` ortak altyapı, `moduller/<ad>/` iş alanı başına bir modül, `gocler/` veritabanı göçleri, `kablolama/` modüller arası bağlar. |
| `istemci/` | Tarayıcı arayüzü: `src/moduller/<ad>/` modülün ekranları, `src/ortak/` bütün ekranların kullandığı parçalar (`arayuz/`, `veri/`, `tasarim/` ve diğerleri). |
| `paylasilan/` | Sunucu ile istemcinin ortak kodu: `sozlesme/` uçların veri biçimleri, `islemler/` yetki adları, `sayfalar/` sayfa ve menü tanımları, `ayarlar/` ayar tanımları. |
| `arkon/` | Arkon MES arayüzünün kaynağı (`web/`, `shared/`). `npm run derle:arkon` ile ayrı derlenir; istemci çıktıyı `/arkon-mes/` altında sunar. |
| `ekran-testleri/` | Tarayıcı testleri (Playwright; kökteki `*.spec.ts`). `benzetim/` test robotu, `yuk/` yük testi, `onizleme/` ekran ön izlemesi. |
| `test-robotu/` | `izleme/`: test robotunun koşularını gösteren küçük, ayrı uygulama (`npm run robot:izle`). Canlı paketine girmez. |
| `saat/` | Akıllı saat uygulaması (Wear OS). Ayrı derlenir; kılavuzu `saat/README.md`. |
| `araclar/` | Geliştirme ve işletme araçları: denetimler (`sinir`, `teslim-denetle`, `harita`), test koşucuları, `vt/` veritabanı betikleri, `logo-yardimcisi/`, `yetki-beklentisi/`. |
| `kurulum/` | Kurulum ve işletme kılavuzları: geliştirme makinesi `devir.md`, canlı kurulum `canli.md`, güncelleme `guncelleme.md` ve diğerleri. |
| `belgeler/` | `adr/` mimari kararlar (önce `adr/README.md`), `ci/` birleştirme testinin kapsamı ve bütçesi. |
| `.claude/` ve `.github/` | Yazar ajanlarının ayarı, tanımları ve becerileri; GitHub'da koşan denetim ve test akışları (`.github/workflows/`). |

Ekranın modülünü bulmak için ekran adını `paylasilan/sayfalar/` altında arayın; Üretim Terminali ve Üretim Hazırlık `arkon` modülüdür.

`istemci/src/moduller/<ad>/yeni/`: sekiz modülde ekranların kendisidir; yeni modülde açılmaz.
