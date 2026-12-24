-- 4996: NC programı operasyona kimlikle bağlanır; OP numarası rotada yeniden dizilince onaylı program başka operasyonun programı gibi görünmez.
-- op_no sütunu değişmez. Programa yazılan numara, açıldığı gün yürürlükteki revizyonun numarasıdır; sonraki kayıtta ve onayda kişi o günkü
-- operasyonu görmüştür. Aday operasyon bu yüzden açılıştan son kayda kadar yürürlükte olmuş olabilecek revizyonlardan toplanır. Yeniden
-- yürürlüğe alınan revizyonun ilk tarihi kayıtlı değildir; üst sınırda yalnız son kayıttan sonra açılmış revizyon elenir. NC sayfası
-- yalnız Standart rotayı gösterir ve Standart işareti değişmez; ürünün öteki rotaları aday değildir. Tek aday yoksa kimlik boş kalır ve
-- ekranda "operasyonu belirsiz" görünür; durum, onay ve sürüm yazılmaz.
ALTER TABLE proses_nc_programi ADD COLUMN operasyon_id int CONSTRAINT proses_nc_programi_operasyon_kimligi REFERENCES rota_op_numarasi (id);
ALTER TABLE proses_nc_programi ADD CONSTRAINT proses_nc_programi_operasyon_butun CHECK (operasyon_id IS NULL OR op_no IS NOT NULL);

CREATE VIEW gecici_4996_tek_operasyon AS
  SELECT p.id, min(a.operasyon_id) AS operasyon_id
    FROM proses_nc_programi p
    JOIN rota_tanimi t ON t.malzeme_id = p.malzeme_id AND t.standart
    JOIN rota_revizyonu r ON r.rota_id = t.id AND r.yururluge_alma IS NOT NULL AND r.acilma <= p.guncelleme
    JOIN rota_adimi a ON a.revizyon_id = r.id AND a.malzeme_id = p.malzeme_id AND a.op_no = p.op_no
   WHERE NOT EXISTS (SELECT 1 FROM rota_revizyonu y
                      WHERE y.rota_id = r.rota_id AND y.yururluge_alma > r.yururluge_alma AND y.yururluge_alma <= p.olusturma)
   GROUP BY p.id HAVING count(DISTINCT a.operasyon_id) = 1;

-- Aynı operasyona aynı adla iki geçerli program düşerse hangisinin kullanıldığı bilinmez; ikisi de belirsiz kalır.
UPDATE proses_nc_programi x SET operasyon_id = t.operasyon_id
  FROM gecici_4996_tek_operasyon t
 WHERE t.id = x.id AND NOT EXISTS (
   SELECT 1 FROM proses_nc_programi d JOIN gecici_4996_tek_operasyon e ON e.id = d.id
    WHERE x.durum <> 'eski' AND d.durum <> 'eski' AND d.id <> x.id AND e.operasyon_id = t.operasyon_id
      AND coalesce(upper(btrim(d.cizim_revizyon_kodu)), '') = coalesce(upper(btrim(x.cizim_revizyon_kodu)), '')
      AND lower(translate(d.ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')) = lower(translate(x.ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')));

DROP VIEW gecici_4996_tek_operasyon;

-- Ad tekilliği numaraya değil operasyona bakar; belirsiz programın eski numarası (eksi değerle) hiçbir operasyonla çakışmaz.
DROP INDEX proses_nc_programi_ad_tekil;
CREATE UNIQUE INDEX proses_nc_programi_ad_tekil ON proses_nc_programi (malzeme_id, (coalesce(operasyon_id, -op_no)), (coalesce(upper(btrim(cizim_revizyon_kodu)), '')), lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç'))) WHERE durum <> 'eski';
CREATE INDEX proses_nc_programi_operasyon_idx ON proses_nc_programi (operasyon_id);

-- Onay kaydı hangi operasyona verildiğini dondurur. Eski kayıt doldurulmaz: numarası onay günkü numaradır.
ALTER TABLE proses_nc_programi_surumu ADD COLUMN operasyon_id int CONSTRAINT proses_nc_programi_surumu_operasyon REFERENCES rota_op_numarasi (id);
CREATE INDEX proses_nc_programi_surumu_operasyon_idx ON proses_nc_programi_surumu (operasyon_id);

DO $$
DECLARE n_dolu int; n_belirsiz int; n_onayli int;
BEGIN
  SELECT count(*) FILTER (WHERE operasyon_id IS NOT NULL), count(*) FILTER (WHERE operasyon_id IS NULL), count(*) FILTER (WHERE operasyon_id IS NULL AND durum = 'onayli')
    INTO n_dolu, n_belirsiz, n_onayli FROM proses_nc_programi WHERE op_no IS NOT NULL;
  RAISE NOTICE '4996 sonrasi: operasyonuna baglanan NC programi %, belirsiz kalan % (onayli %)', n_dolu, n_belirsiz, n_onayli;
END $$;
