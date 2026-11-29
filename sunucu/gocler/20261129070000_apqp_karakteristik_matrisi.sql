-- Karakteristik matrisi (3848-1, APQP alt aracı): balonun özel karakteristik sınıfı (CC/SC) ve onu oluşturan operasyon. Kontrol eden
-- operasyon bugünkü balon grubu atamasıdır (3693), burada tutulmaz. Kayıt balon başınadır; revizyon geçişinde numarayla kopyalanır.
-- Yalnız yeni tablo ve resme bir sürüm sütunu eklenir; var olan satır silinmez ya da dönüştürülmez.

ALTER TABLE kalite_merkezi_resim
  ADD COLUMN karakteristik_surum int NOT NULL DEFAULT 1 CONSTRAINT kalite_merkezi_resim_karakteristik_surum CHECK (karakteristik_surum >= 1);

-- Satır yalnız en az bir değer varken durur: ikisi de boşalınca satır silinir (boş satır "tanımlı" sanılmasın).
CREATE TABLE kalite_merkezi_karakteristik (
  balon_id int PRIMARY KEY CONSTRAINT kalite_merkezi_karakteristik_balon REFERENCES kalite_merkezi_balon (id),
  sinif text CONSTRAINT kalite_merkezi_karakteristik_sinif CHECK (sinif IS NULL OR sinif IN ('CC', 'SC')),
  olusturan_operasyon_id int CONSTRAINT kalite_merkezi_karakteristik_olusturan REFERENCES rota_op_numarasi (id),
  guncelleyen_id int NOT NULL REFERENCES kisi,
  guncellendi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_karakteristik_dolu CHECK (sinif IS NOT NULL OR olusturan_operasyon_id IS NOT NULL)
);
CREATE INDEX kalite_merkezi_karakteristik_olusturan_idx ON kalite_merkezi_karakteristik (olusturan_operasyon_id);
CREATE INDEX kalite_merkezi_karakteristik_guncelleyen_idx ON kalite_merkezi_karakteristik (guncelleyen_id);
