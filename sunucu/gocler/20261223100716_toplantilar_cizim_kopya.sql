-- 4129-5: toplantı yapıldı denince her bağlı çizimin işaretli kopyası (PDF) Ortak Dosyalar'a yazılır; bu defter hangi çizimin
-- kopyasının hangi dosyaya ve sürüme yazıldığını tutar (4129-6 Çizim Merkezi sekmesi buradan okur). Dosyanın kendisi Ortak
-- Dosyalar'dadır; burada yalnız kimliği durur. Yeniden deneme yeni sürüm yazar ve yeni satır ekler. Yalnız ekleme: yeni tablo.
CREATE TABLE toplantilar_cizim_kopya (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  toplanti_id int NOT NULL,
  cizim_id int NOT NULL,
  klasor_id int NOT NULL,
  dosya_id int NOT NULL,
  surum_sirasi int NOT NULL CONSTRAINT toplantilar_cizim_kopya_surum_pozitif CHECK (surum_sirasi >= 1),
  dosya_adi text NOT NULL CONSTRAINT toplantilar_cizim_kopya_ad_bicim CHECK (length(dosya_adi) BETWEEN 1 AND 255),
  yazan_kisi_id int NOT NULL CONSTRAINT toplantilar_cizim_kopya_yazan REFERENCES kisi (id),
  yazildi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT toplantilar_cizim_kopya_cizim FOREIGN KEY (cizim_id, toplanti_id) REFERENCES toplantilar_cizim (id, toplanti_id),
  CONSTRAINT toplantilar_cizim_kopya_tekil UNIQUE (cizim_id, surum_sirasi)
);
CREATE INDEX toplantilar_cizim_kopya_toplanti_idx ON toplantilar_cizim_kopya (toplanti_id, cizim_id, id);
CREATE TRIGGER toplantilar_cizim_kopya_yalniz_ekleme BEFORE UPDATE OR DELETE ON toplantilar_cizim_kopya
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
