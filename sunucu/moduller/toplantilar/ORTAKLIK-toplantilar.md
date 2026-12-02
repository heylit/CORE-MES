# Ortaklık (toplantilar)

| Kavram | Tablo / sütun | Sahibi | Not |
|---|---|---|---|
| toplantı | `toplantilar_toplanti` | toplantilar | konu bağı: `proje_id`, `uretim_emri_id`, `firma_id` (en çok biri) |
| katılımcı | `toplantilar_katilimci.kisi_id` | toplantilar | kişi kisiler'dedir |
| gündem, karar | `toplantilar_gundem`, `toplantilar_karar` | toplantilar | karar yalnız eklenir |
| toplantı aksiyonu | `toplantilar_aksiyon` | toplantilar | tek sorumlu, son tarih; Görevler'deki görevle aynı kavram değildir (3448-4 b: projesiz aksiyon 3. dilimde Görevler'e) |
| proje görevi | `projeler_gorev.toplanti_aksiyon_id` | projeler | aksiyondan açılan görevin bağı; `toplantiAksiyonundanGorevAc` |
| ilgili kayıt | `toplantilar_ilgili` | toplantilar (bağ); siparisler (RFQ, sipariş), uretim-emirleri, projeler, malzemeler, musteri-tedarikci (kayıt) | 4142 (md1 a); toplantının birden çok ilgili kaydı, biri ana; her tür kendi sütununda sahibinin tablosuna yabancı anahtar (`rfq_id`, `siparis_id`, `uretim_emri_id`, `proje_id`, `malzeme_no`, `firma_id`); `toplantilar_toplanti` eski konu sütunları ana kayıtla aynı tutulur, kaldırılması ayrı göç |
| proje, üretim emri, firma, RFQ, sipariş, malzeme | — | projeler, uretim-emirleri, musteri-tedarikci, siparisler, malzemeler | yalnız `disari.ts` ile okunur (`siparisAyrintisi`, `malzemeOzetleri`, `kayitAramaKaynaklari`) |
| bildirim ve e-posta | `bildirim_kaydi`, `bildirim_eposta_kuyrugu` (kayit_basligi, zaman_araligi, yer, duzenleyen) | bildirim | türler `toplantilar.davet/degisti/iptal/aksiyon/aksiyon-yaklasti/aksiyon-gecikti/tutanak` |
| takvim kaydı | — | takvim | `takvimKayitlari` (kaynak `toplanti`) |
| tutanak notu | `toplantilar_not` | toplantilar | 3842 a; gündem sırası `gundem_sira` (yabancı anahtar değil) |
| katılım | `toplantilar_katilimci.katilim` | toplantilar | geldi, gelmedi, mazeretli; İK puantajıyla aynı kavram değildir |
| toplantı çizimi | `toplantilar_cizim` | toplantilar (bağ), belge-merkezi (belge ve revizyon) | 4129-2; `(revizyon_id, belge_id)` belge-merkezi revizyonuna yabancı anahtar; ad, rev kodu ve dosya türü bağlanınca kopyalanır; okuma `kisininSecebildigiCizimler`, `kisininYayindakiCizimi`, `kisininGuncelRevizyonlari`, `kisininMalzemeCizimleri` disari.ts |
| çizim işareti | `toplantilar_isaret` | toplantilar | 4129-3; `(cizim_id, toplanti_id)` toplantilar_cizim'e yabancı anahtar; işaret görünüm noktasında jsonb (ortak/cizim/isaret ile aynı biçim); `uc_boyut` 4129-4 3B raptiyesi için boş; `olcu` ölçüye bağlı not için boş |
| girdi görüntüsü | `toplantilar_girdi_goruntusu` | toplantilar | yalnız eklenir; içerik oee, uretim-emirleri ve kalite-merkezi özetlerinden |
| OEE, duruş, açık uygunsuzluk | — | oee, uretim-emirleri, kalite-merkezi | `istasyonOeeleri`, `istasyonDurusSureleri` disari.ts; kalite özeti kablolamayla |

| RFQ maddesi | `toplantilar_gundem.rfq_madde` | toplantilar (bağ), siparisler (madde) | 4057 a; anahtar `<tür>:<ad>` siparisler'in RFQ form sorusu, değerlendirme başlığı ya da kalemidir (yabancı anahtar değil); okuma ve yazma `rfqMaddeleri`, `rfqMaddeYaz`, `rfqMaddeYetkisi` disari.ts |
