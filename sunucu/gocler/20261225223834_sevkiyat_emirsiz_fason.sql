-- 4731 a: üretim emri olmayan parça fasona Depo işleri'nden gider; gidişi ve beklenen dönüşü elle kalem çiftidir (tür fason). Yalnız ekleme ve gevşetme: var olan satır değişmez.
ALTER TABLE sevkiyat_bekleyen
  -- Giden parçanın partisi ve çıkacağı yer. Bağ yönü stok -> sevkiyat olduğu için yabancı anahtar yoktur (20261030170000 notu); bütünlüğe stok çıkış anında bakar.
  ADD COLUMN parti_id bigint,
  ADD COLUMN cikis_konum_id int,
  DROP CONSTRAINT sevkiyat_bekleyen_elle_turu,
  ADD CONSTRAINT sevkiyat_bekleyen_elle_turu CHECK (elle_turu IN ('numune', 'tamir', 'kalibrasyon', 'iade', 'diger', 'fason')),
  DROP CONSTRAINT sevkiyat_bekleyen_siparis_alimda,
  ADD CONSTRAINT sevkiyat_bekleyen_siparis_alimda CHECK (siparis_satiri_id IS NULL OR kaynak = 'alim' OR elle_turu IS NOT DISTINCT FROM 'fason'),
  ADD CONSTRAINT sevkiyat_bekleyen_elle_fason_tam CHECK (CASE WHEN elle_turu IS NOT DISTINCT FROM 'fason'
    THEN malzeme_no IS NOT NULL AND adet IS NOT NULL AND firma_id IS NOT NULL
      AND (yon = 'gidis') = (cikis_konum_id IS NOT NULL) AND (yon = 'gelis') = (gidis_bekleyen_id IS NOT NULL)
    ELSE parti_id IS NULL AND cikis_konum_id IS NULL END);

-- Firmada hurda ya da kayıp, beklenen dönüşü mal kabul satırı olmadan kapatır: kaydı stok çıkışını ve nedenini taşır.
ALTER TABLE sevkiyat_kabul
  ALTER COLUMN mal_kabul_satiri_id DROP NOT NULL,
  ADD COLUMN stok_hareket_id bigint CONSTRAINT sevkiyat_kabul_hareket_tek UNIQUE,
  ADD COLUMN hurda_nedeni text,
  ADD CONSTRAINT sevkiyat_kabul_kaynagi CHECK (
    (mal_kabul_satiri_id IS NOT NULL AND stok_hareket_id IS NULL AND hurda_nedeni IS NULL)
    OR (mal_kabul_satiri_id IS NULL AND stok_hareket_id IS NOT NULL AND hurda_nedeni IS NOT NULL AND btrim(hurda_nedeni) <> '')
  );

-- Emirsiz gönderimin dönüşü sipariş satırı olmadan da yazılır: bağı kabul ettiği gönderimdir (sevkiyat_kabul). Siparişsiz satırı gönderim yokken servis reddeder.
ALTER TABLE stok_mal_kabul_satiri
  DROP CONSTRAINT stok_mal_kabul_satiri_fason_bagli,
  ADD CONSTRAINT stok_mal_kabul_satiri_fason_bagli CHECK (fason_cikis_hareket_id IS NULL OR hareket_id IS NOT NULL);
