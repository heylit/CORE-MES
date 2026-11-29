-- 3829 dilim 4b: RFQ belgelerinin türü ve müşteri revizyonu; teklif sürümünün dayandığı belge sürümleri (KURGU 8).
-- Yalnız ekleme: iki yeni tablo; var olan satır değişmez. Dosyanın kendisi ve sürümleri Ortak Dosyalar'dadır (ADR 0030); burada
-- yalnız dosya kimliği ve o anki sürüm sırası tutulur. dosya_id'de yabancı anahtar yok (satın alma talep çizim kaynağı gibi): Ortak
-- Dosyalar'ın kalıcı silmesi başka modülün satırına takılmaz; silinen dosyanın etiketi okunmaz, teklif izinde adı kalır.

-- RFQ klasöründeki dosyanın satış gözüyle etiketi: tür ve müşterinin revizyonu ("Rev C"). Etiketsiz dosya listede "Diğer" görünür.
CREATE TABLE siparisler_rfq_belgesi (
  rfq_id int NOT NULL CONSTRAINT siparisler_rfq_belgesi_rfq REFERENCES siparisler_rfq (id),
  dosya_id int NOT NULL,
  tur text NOT NULL CONSTRAINT siparisler_rfq_belgesi_tur CHECK (tur IN ('step', 'cizim', 'sartname', 'anlasma', 'diger')),
  musteri_rev text CONSTRAINT siparisler_rfq_belgesi_musteri_rev CHECK (btrim(musteri_rev) = musteri_rev AND length(musteri_rev) BETWEEN 1 AND 20),
  yazan_id int NOT NULL CONSTRAINT siparisler_rfq_belgesi_yazan REFERENCES kisi (id),
  guncelleme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT siparisler_rfq_belgesi_pkey PRIMARY KEY (rfq_id, dosya_id)
);

-- Teklif sürümü verilirken RFQ klasöründe sürümü verenin gördüğü dosyalar ve o anki sürüm sıraları; sonradan değişmez.
-- Sonra yeni sürüm yüklenirse teklif ve RFQ'da "Belge değişti" uyarısı bu sırayla karşılaştırılır.
CREATE TABLE siparisler_teklif_surumu_belgesi (
  surum_id int NOT NULL CONSTRAINT siparisler_teklif_surumu_belgesi_surum REFERENCES siparisler_teklif_surumu (id),
  dosya_id int NOT NULL,
  dosya_surumu int NOT NULL CONSTRAINT siparisler_teklif_surumu_belgesi_dosya_surumu CHECK (dosya_surumu > 0),
  ad text NOT NULL CONSTRAINT siparisler_teklif_surumu_belgesi_ad CHECK (btrim(ad) = ad AND length(ad) BETWEEN 1 AND 120),
  tur text NOT NULL CONSTRAINT siparisler_teklif_surumu_belgesi_tur CHECK (tur IN ('step', 'cizim', 'sartname', 'anlasma', 'diger')),
  musteri_rev text CONSTRAINT siparisler_teklif_surumu_belgesi_musteri_rev CHECK (btrim(musteri_rev) = musteri_rev AND length(musteri_rev) BETWEEN 1 AND 20),
  CONSTRAINT siparisler_teklif_surumu_belgesi_pkey PRIMARY KEY (surum_id, dosya_id)
);
CREATE TRIGGER siparisler_teklif_surumu_belgesi_yalniz_ekleme BEFORE UPDATE OR DELETE ON siparisler_teklif_surumu_belgesi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
