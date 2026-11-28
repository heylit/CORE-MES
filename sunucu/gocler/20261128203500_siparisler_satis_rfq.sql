-- 3829 dilim 2a: satış RFQ (müşterinin teklif isteği) teklif öncesi kayıttır; teklif RFQ'ya bağlanabilir (tek RFQ, tek teklif).
-- Yalnız ekleme: yeni tablolar ve teklife boş olabilen sütun; dolu satır değişmez.

CREATE TABLE siparisler_rfq (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Numara "Numara kuralları" ayarından (siparisler.rfq-no); biçim kalıba değil uzunluğa bağlıdır.
  no text NOT NULL CONSTRAINT siparisler_rfq_no_bicim CHECK (btrim(no) = no AND no <> '' AND length(no) <= 16),
  durum text NOT NULL DEFAULT 'taslak' CONSTRAINT siparisler_rfq_durum
    CHECK (durum IN ('taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'teklife-dondu', 'no-go', 'beklemede', 'iptal')),
  firma_id int NOT NULL CONSTRAINT siparisler_rfq_firma REFERENCES musteri_tedarikci_firma (id),
  firma_kodu text CONSTRAINT siparisler_rfq_firma_kodu REFERENCES ayar_firma_kodu (kod),
  konu text NOT NULL CONSTRAINT siparisler_rfq_konu CHECK (btrim(konu) = konu AND length(konu) BETWEEN 1 AND 200),
  ilgili_kisi text CONSTRAINT siparisler_rfq_ilgili_kisi CHECK (btrim(ilgili_kisi) = ilgili_kisi AND length(ilgili_kisi) BETWEEN 1 AND 120),
  -- Müşterinin istediği teslim tarihi ve teklifin en geç verileceği gün; ikisi de bilgi içindir.
  istenen_tarih date,
  son_tarih date,
  para_birimi char(3) NOT NULL DEFAULT 'TRY' CONSTRAINT siparisler_rfq_para_birimi CHECK (para_birimi ~ '^[A-Z]{3}$'),
  aciklama text CONSTRAINT siparisler_rfq_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 1000),
  iptal_nedeni text CONSTRAINT siparisler_rfq_iptal_nedeni CHECK (btrim(iptal_nedeni) = iptal_nedeni AND length(iptal_nedeni) BETWEEN 1 AND 500),
  olusturan_id int NOT NULL CONSTRAINT siparisler_rfq_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT siparisler_rfq_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT siparisler_rfq_surum_pozitif CHECK (surum >= 1),
  CONSTRAINT siparisler_rfq_no_tek UNIQUE (no),
  CONSTRAINT siparisler_rfq_iptal_nedenli CHECK ((durum = 'iptal') = (iptal_nedeni IS NOT NULL))
);
CREATE INDEX siparisler_rfq_olusturma_sirasi ON siparisler_rfq (olusturma, id);
CREATE INDEX siparisler_rfq_no_sirasi ON siparisler_rfq (no, id);

-- RFQ kalemi: müşterinin istediği parça; kartı yoksa tanımla girilir (teklif talep satırı gibi).
CREATE TABLE siparisler_rfq_kalemi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rfq_id int NOT NULL CONSTRAINT siparisler_rfq_kalemi_rfq REFERENCES siparisler_rfq (id),
  sira smallint NOT NULL CONSTRAINT siparisler_rfq_kalemi_sira CHECK (sira BETWEEN 1 AND 200),
  malzeme_no int CONSTRAINT siparisler_rfq_kalemi_malzeme REFERENCES malzeme_katalog_karti (no),
  tanim text NOT NULL CONSTRAINT siparisler_rfq_kalemi_tanim CHECK (btrim(tanim) = tanim AND length(tanim) BETWEEN 1 AND 200),
  miktar numeric(14,3) NOT NULL CONSTRAINT siparisler_rfq_kalemi_miktar CHECK (miktar > 0),
  birim text CONSTRAINT siparisler_rfq_kalemi_birim CHECK (btrim(birim) = birim AND length(birim) BETWEEN 1 AND 40),
  CONSTRAINT siparisler_rfq_kalemi_sira_tek UNIQUE (rfq_id, sira)
);

-- Teklifin dayandığı RFQ; RFQ'suz teklif bugünkü gibi açılır (boş). Bir RFQ'dan tek teklif açılır.
ALTER TABLE siparisler_teklif
  ADD COLUMN rfq_id int CONSTRAINT siparisler_teklif_rfq REFERENCES siparisler_rfq (id),
  ADD CONSTRAINT siparisler_teklif_rfq_tek UNIQUE (rfq_id);
