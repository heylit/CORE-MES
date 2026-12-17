-- 4596 M8: açılış sayımında palet (satır) başına tekrar sayım. Sayım onaylayanı ister; ilk sayandan başka biri kör sayar (ilk miktarı görmez).
-- İki sayı aynıysa görev kendiliğinden kapanır; farklıysa onaylayan birini seçer, seçilen miktar satırın o ana kadarki miktarına göre fark
-- hareketiyle o lota yazılır ve satırın miktarı olur (sonraki tekrar sayımın tabanı). Yalnız ekleyen göç; var olan veri değişmez.
CREATE TABLE stok_acilis_tekrar (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  satir_id int NOT NULL CONSTRAINT stok_acilis_tekrar_satir_var REFERENCES stok_acilis_satiri,
  durum text NOT NULL DEFAULT 'bekliyor' CONSTRAINT stok_acilis_tekrar_durum_degeri CHECK (durum IN ('bekliyor', 'karar', 'esit', 'secildi', 'iptal')),
  isteyen_id int NOT NULL CONSTRAINT stok_acilis_tekrar_isteyen_var REFERENCES kisi,
  istek_zamani timestamptz NOT NULL DEFAULT now(),
  sayan_id int CONSTRAINT stok_acilis_tekrar_sayan_var REFERENCES kisi,
  ikinci_miktar numeric(14,3) CONSTRAINT stok_acilis_tekrar_ikinci_pozitif CHECK (ikinci_miktar > 0),
  sayim_zamani timestamptz,
  -- Karar anında satırın miktarı (taban) ve seçilen; fark hareketi yalnız stoğa yazılmış satırda vardır.
  taban_miktar numeric(14,3),
  secilen_miktar numeric(14,3) CONSTRAINT stok_acilis_tekrar_secilen_pozitif CHECK (secilen_miktar > 0),
  karar_veren_id int CONSTRAINT stok_acilis_tekrar_karar_veren_var REFERENCES kisi,
  karar_zamani timestamptz,
  fark_hareket_id bigint CONSTRAINT stok_acilis_tekrar_hareket_var REFERENCES stok_hareketi,
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT stok_acilis_tekrar_sayim_butun CHECK ((sayan_id IS NULL) = (ikinci_miktar IS NULL) AND (ikinci_miktar IS NULL) = (sayim_zamani IS NULL)),
  CONSTRAINT stok_acilis_tekrar_sayilmis_durum CHECK (durum IN ('bekliyor', 'iptal') OR ikinci_miktar IS NOT NULL),
  CONSTRAINT stok_acilis_tekrar_bekleyen_sayilmamis CHECK (durum <> 'bekliyor' OR ikinci_miktar IS NULL),
  CONSTRAINT stok_acilis_tekrar_secim_butun CHECK ((durum = 'secildi') = (secilen_miktar IS NOT NULL) AND (secilen_miktar IS NULL) = (taban_miktar IS NULL)),
  CONSTRAINT stok_acilis_tekrar_karar_butun CHECK ((karar_veren_id IS NULL) = (karar_zamani IS NULL) AND (durum IN ('secildi', 'iptal')) = (karar_veren_id IS NOT NULL)),
  CONSTRAINT stok_acilis_tekrar_hareket_yalniz_secimde CHECK (fark_hareket_id IS NULL OR durum = 'secildi')
);
-- Satır başına tek açık görev (bekliyor ya da karar).
CREATE UNIQUE INDEX stok_acilis_tekrar_acik_tek ON stok_acilis_tekrar (satir_id) WHERE durum IN ('bekliyor', 'karar');
CREATE INDEX stok_acilis_tekrar_acik_idx ON stok_acilis_tekrar (id) WHERE durum IN ('bekliyor', 'karar');
