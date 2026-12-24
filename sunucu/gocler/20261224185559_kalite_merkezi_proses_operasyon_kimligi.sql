-- 4999: kontrol planının proses satırı operasyona kimlikle bağlanır; OP numarası rotada yeniden dizilince satır başka operasyona geçmez.
-- Yalnız ekler: op_no değişmez, hiçbir satır silinmez. Satırın yazıldığı gün kesin bilinmez (tablo bütün yazılır, yeni çizim revizyonuna
-- kopyalanır); satır parçanın ilk kalite resminden eski olamaz. Aday operasyonlar o günden sonra yürürlükte olmuş revizyonlardan toplanır:
-- tek aday varsa kimlik dolar, yoksa ya da birden çoksa boş kalır ve ekranda "operasyonu belirsiz" görünür.
ALTER TABLE kalite_merkezi_proses_karakteristigi
  ADD COLUMN operasyon_id int CONSTRAINT kalite_merkezi_proses_karakteristigi_operasyon REFERENCES rota_op_numarasi (id);
CREATE INDEX kalite_merkezi_proses_karakteristigi_operasyon_idx ON kalite_merkezi_proses_karakteristigi (operasyon_id);

UPDATE kalite_merkezi_proses_karakteristigi k SET operasyon_id = t.operasyon_id
  FROM kalite_merkezi_resim m, (
    SELECT p.malzeme_no, a.op_no, min(a.operasyon_id) AS operasyon_id
      FROM (SELECT malzeme_no, min(eklendi) AS ilk FROM kalite_merkezi_resim GROUP BY malzeme_no) p
      JOIN rota_revizyonu r ON r.malzeme_id = p.malzeme_no AND r.yururluge_alma IS NOT NULL
      JOIN rota_adimi a ON a.revizyon_id = r.id AND a.malzeme_id = p.malzeme_no
     WHERE NOT EXISTS (SELECT 1 FROM rota_revizyonu y WHERE y.rota_id = r.rota_id AND y.yururluge_alma > r.yururluge_alma AND y.yururluge_alma <= p.ilk)
     GROUP BY p.malzeme_no, a.op_no HAVING count(DISTINCT a.operasyon_id) = 1) t
 WHERE m.id = k.resim_id AND t.malzeme_no = m.malzeme_no AND t.op_no = k.op_no;

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM kalite_merkezi_proses_karakteristigi WHERE operasyon_id IS NULL;
  RAISE NOTICE '4999 sonrasi: operasyonu belirsiz kalan proses satiri %', n;
END $$;
