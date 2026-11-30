-- NC programı aynı satırda sürümlenir; konfigürasyon kilidi (3998 b) eski onaylı sürümü gösterebilsin diye her onay değişmez bir kayıt
-- bırakır. Yalnız ekler: bugünkü onaylı programlar bugünkü sürümleriyle doldurulur (eski onayda onaylayan bilinmeyebilir, boş kalır).
CREATE TABLE proses_nc_programi_surumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  program_id int NOT NULL REFERENCES proses_nc_programi,
  surum int NOT NULL CONSTRAINT proses_nc_programi_surumu_surum CHECK (surum > 0),
  op_no int NOT NULL,
  ad text NOT NULL,
  onaylayan_kisi_id int REFERENCES kisi,
  onay timestamptz,
  -- Onay anındaki program alanları, takım listesi ve aparatlar (yayın gibi donar).
  icerik jsonb NOT NULL,
  CONSTRAINT proses_nc_programi_surumu_tekil UNIQUE (program_id, surum)
);
CREATE INDEX proses_nc_programi_surumu_onaylayan_idx ON proses_nc_programi_surumu (onaylayan_kisi_id);

CREATE TRIGGER proses_nc_programi_surumu_degismez BEFORE UPDATE OR DELETE ON proses_nc_programi_surumu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER proses_nc_programi_surumu_bosaltilmaz BEFORE TRUNCATE ON proses_nc_programi_surumu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

INSERT INTO proses_nc_programi_surumu (program_id, surum, op_no, ad, onaylayan_kisi_id, onay, icerik)
SELECT p.id, p.surum, p.op_no, p.ad, p.onaylayan_kisi_id, p.onay, jsonb_build_object(
    'bicim', 1,
    'program', jsonb_build_object('cizimRevizyonKodu', p.cizim_revizyon_kodu, 'kontrol', p.kontrol, 'makineId', p.makine_id, 'camYazilimi', p.cam_yazilimi,
      'camDosyasi', p.cam_dosyasi, 'sifirNoktasi', p.sifir_noktasi, 'cevrimSuresiDk', p.cevrim_suresi_dk::text, 'aciklama', p.aciklama),
    'takimlar', coalesce((SELECT jsonb_agg(jsonb_build_object('tNo', t.t_no, 'malzemeId', t.malzeme_id, 'tutucu', t.tutucu, 'cikintiMm', t.cikinti_mm::text, 'islem', t.islem) ORDER BY t.sira)
      FROM proses_nc_takimi t WHERE t.program_id = p.id), '[]'::jsonb),
    'aparatlar', coalesce((SELECT jsonb_agg(jsonb_build_object('malzemeId', a.malzeme_id, 'aciklama', a.aciklama) ORDER BY a.sira)
      FROM proses_nc_aparati a WHERE a.program_id = p.id), '[]'::jsonb))
  FROM proses_nc_programi p WHERE p.durum = 'onayli';
