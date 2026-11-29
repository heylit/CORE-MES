-- 3829 dilim 3: ön teknik değerlendirme, GO/NO-GO kararı ve RFQ yetkileri (Soru Merkezi A, 29.11). Yalnız ekleme: yeni sütunlar boş
-- olabilir, yeni tablo boştur; var olan RFQ satırları değişmez (dilim 2'de yalnız taslak ve iptal yazılabiliyordu, ikisi de yeni kısıtlara uyar).

-- Bekletme ve iptal, RFQ'nun durduğu aşamayı tutar: beklemeden aynı aşamaya dönülür, iptal şeridi doğru aşamada durur.
-- Karar (GO ya da NO-GO) kararı verenle, NO-GO nedeni sabit listeden; "diğer" ve engelli GO açıklama ister (kural kurallar.ts'te).
ALTER TABLE siparisler_rfq
  ADD COLUMN onceki_durum text CONSTRAINT siparisler_rfq_onceki_durum
    CHECK (onceki_durum IN ('taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'no-go', 'beklemede')),
  ADD COLUMN bekleme_notu text CONSTRAINT siparisler_rfq_bekleme_notu
    CHECK (btrim(bekleme_notu) = bekleme_notu AND length(bekleme_notu) BETWEEN 1 AND 500),
  ADD COLUMN karar text CONSTRAINT siparisler_rfq_karar CHECK (karar IN ('go', 'no-go')),
  ADD COLUMN karar_nedeni text CONSTRAINT siparisler_rfq_karar_nedeni
    CHECK (karar_nedeni IN ('teknik', 'kapasite', 'termin', 'malzeme', 'ticari', 'musteri-riski', 'diger')),
  ADD COLUMN karar_aciklamasi text CONSTRAINT siparisler_rfq_karar_aciklamasi
    CHECK (btrim(karar_aciklamasi) = karar_aciklamasi AND length(karar_aciklamasi) BETWEEN 1 AND 1000),
  ADD COLUMN karar_veren_id int CONSTRAINT siparisler_rfq_karar_veren REFERENCES kisi (id),
  ADD COLUMN karar_zamani timestamptz,
  ADD COLUMN yeniden_gerekcesi text CONSTRAINT siparisler_rfq_yeniden_gerekcesi
    CHECK (btrim(yeniden_gerekcesi) = yeniden_gerekcesi AND length(yeniden_gerekcesi) BETWEEN 1 AND 1000),
  ADD CONSTRAINT siparisler_rfq_beklemede_nereden CHECK (
    (durum = 'beklemede') = (bekleme_notu IS NOT NULL) AND (durum <> 'beklemede' OR COALESCE(onceki_durum IN ('degerlendirmede', 'karar-bekliyor'), false))
  ),
  ADD CONSTRAINT siparisler_rfq_karar_butun CHECK (
    (karar IS NULL) = (karar_veren_id IS NULL) AND (karar IS NULL) = (karar_zamani IS NULL)
    AND (karar_nedeni IS NULL OR karar IS NOT DISTINCT FROM 'no-go')
    AND (karar IS DISTINCT FROM 'no-go' OR karar_nedeni IS NOT NULL)
    AND (karar_nedeni IS DISTINCT FROM 'diger' OR karar_aciklamasi IS NOT NULL)
    AND (karar IS NOT NULL OR karar_aciklamasi IS NULL)
  ),
  ADD CONSTRAINT siparisler_rfq_karar_durumu CHECK (
    (durum NOT IN ('go', 'teklife-dondu') OR karar IS NOT DISTINCT FROM 'go') AND (durum <> 'no-go' OR karar IS NOT DISTINCT FROM 'no-go')
  );

-- NO-GO geri alınınca karar alanları boşalır; eski karar, veren ve gerekçe değişiklik defterinde kalır (KURGU 2: denetim kaydı).
CREATE TRIGGER siparisler_rfq_degisiklik AFTER UPDATE OR DELETE ON siparisler_rfq
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'guncelleme', 'guncelleyen_id');

-- Kalem başına yapılabilirlik ve not (değerlendirmede yazılır).
ALTER TABLE siparisler_rfq_kalemi
  ADD COLUMN yapilabilirlik text CONSTRAINT siparisler_rfq_kalemi_yapilabilirlik CHECK (yapilabilirlik IN ('yapilabilir', 'sartli', 'yapilamaz')),
  ADD COLUMN degerlendirme_notu text CONSTRAINT siparisler_rfq_kalemi_degerlendirme_notu
    CHECK (btrim(degerlendirme_notu) = degerlendirme_notu AND length(degerlendirme_notu) BETWEEN 1 AND 500);

-- Ön teknik değerlendirme: RFQ başına tek satır, altı başlık (Uygun / Risk / Engel ve not), tahmini süreler, öneri ve müşteriye açık
-- sorular. Sürüm RFQ'nundur (yazma RFQ satırını kilitler ve sürümünü artırır).
CREATE TABLE siparisler_rfq_degerlendirme (
  rfq_id int PRIMARY KEY CONSTRAINT siparisler_rfq_degerlendirme_rfq REFERENCES siparisler_rfq (id),
  geometri text CONSTRAINT siparisler_rfq_degerlendirme_geometri CHECK (geometri IN ('uygun', 'risk', 'engel')),
  geometri_notu text CONSTRAINT siparisler_rfq_degerlendirme_geometri_notu CHECK (btrim(geometri_notu) = geometri_notu AND length(geometri_notu) BETWEEN 1 AND 500),
  tezgah text CONSTRAINT siparisler_rfq_degerlendirme_tezgah CHECK (tezgah IN ('uygun', 'risk', 'engel')),
  tezgah_notu text CONSTRAINT siparisler_rfq_degerlendirme_tezgah_notu CHECK (btrim(tezgah_notu) = tezgah_notu AND length(tezgah_notu) BETWEEN 1 AND 500),
  malzeme text CONSTRAINT siparisler_rfq_degerlendirme_malzeme CHECK (malzeme IN ('uygun', 'risk', 'engel')),
  malzeme_notu text CONSTRAINT siparisler_rfq_degerlendirme_malzeme_notu CHECK (btrim(malzeme_notu) = malzeme_notu AND length(malzeme_notu) BETWEEN 1 AND 500),
  fason text CONSTRAINT siparisler_rfq_degerlendirme_fason CHECK (fason IN ('uygun', 'risk', 'engel')),
  fason_notu text CONSTRAINT siparisler_rfq_degerlendirme_fason_notu CHECK (btrim(fason_notu) = fason_notu AND length(fason_notu) BETWEEN 1 AND 500),
  kalite text CONSTRAINT siparisler_rfq_degerlendirme_kalite CHECK (kalite IN ('uygun', 'risk', 'engel')),
  kalite_notu text CONSTRAINT siparisler_rfq_degerlendirme_kalite_notu CHECK (btrim(kalite_notu) = kalite_notu AND length(kalite_notu) BETWEEN 1 AND 500),
  takim text CONSTRAINT siparisler_rfq_degerlendirme_takim CHECK (takim IN ('uygun', 'risk', 'engel')),
  takim_notu text CONSTRAINT siparisler_rfq_degerlendirme_takim_notu CHECK (btrim(takim_notu) = takim_notu AND length(takim_notu) BETWEEN 1 AND 500),
  cevrim_dk numeric(10,2) CONSTRAINT siparisler_rfq_degerlendirme_cevrim CHECK (cevrim_dk > 0),
  hazirlik_dk numeric(10,2) CONSTRAINT siparisler_rfq_degerlendirme_hazirlik CHECK (hazirlik_dk >= 0),
  oneri text CONSTRAINT siparisler_rfq_degerlendirme_oneri CHECK (oneri IN ('go', 'sartli', 'no-go')),
  acik_sorular text CONSTRAINT siparisler_rfq_degerlendirme_acik_sorular CHECK (btrim(acik_sorular) = acik_sorular AND length(acik_sorular) BETWEEN 1 AND 2000),
  yazan_id int NOT NULL CONSTRAINT siparisler_rfq_degerlendirme_yazan REFERENCES kisi (id),
  guncelleme timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER siparisler_rfq_degerlendirme_degisiklik AFTER UPDATE OR DELETE ON siparisler_rfq_degerlendirme
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('rfq_id', 'guncelleme');

-- Anlaşmalar (NDA, çerçeve fiyat) RFQ klasörünün özel düzeyli alt klasörüdür; sistem açar.
ALTER TABLE ortak_dosyalar_klasor
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_tur_degeri
    CHECK (kaynak_tur IN ('kok', 'firmasiz-projeler', 'firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma')),
  DROP CONSTRAINT ortak_dosyalar_klasor_kaynak_butun,
  ADD CONSTRAINT ortak_dosyalar_klasor_kaynak_butun CHECK (
    kaynak_tur IS NULL AND kaynak_id IS NULL
    OR kaynak_tur IN ('kok', 'firmasiz-projeler') AND kaynak_id IS NULL
    OR kaynak_tur IN ('firma', 'siparissiz-projeler', 'siparis', 'proje', 'satis-rfq', 'rfq', 'rfq-anlasma') AND kaynak_id IS NOT NULL
  );

-- RFQ yetkileri (3829, Soru Merkezi A 29.11; genel müdür ve yardımcısı müdür gibi, A 29.11 04:58Z): açma ve düzenleme,
-- değerlendirme, karar. Yönetici bayraklı rol hepsini zaten alır.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = r.kod), r.islem
FROM (VALUES
  ('satis', 'siparisler.rfq-yaz'), ('mudur', 'siparisler.rfq-yaz'), ('planlama_proje', 'siparisler.rfq-yaz'),
  ('cam', 'siparisler.rfq-degerlendir'), ('planlama_proje', 'siparisler.rfq-degerlendir'), ('kalite', 'siparisler.rfq-degerlendir'),
  ('mudur', 'siparisler.rfq-degerlendir'),
  ('mudur', 'siparisler.rfq-karar'),
  ('genel_mudur', 'siparisler.rfq-yaz'), ('genel_mudur', 'siparisler.rfq-degerlendir'), ('genel_mudur', 'siparisler.rfq-karar'),
  ('genel_mudur_yardimcisi', 'siparisler.rfq-yaz'), ('genel_mudur_yardimcisi', 'siparisler.rfq-degerlendir'),
  ('genel_mudur_yardimcisi', 'siparisler.rfq-karar'),
  -- CAM siparişleri okumaz; RFQ'yu değerlendirebilmesi için yalnız Siparişler menüsünü görür (içinde yalnız Satış RFQ maddesi).
  ('cam', 'sayfa.siparisler')
) AS r(kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
