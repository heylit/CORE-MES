-- PFMEA aksiyonunun sorumlusu kişi kaydından seçilir ve açık aksiyon o kişiye görev açar (4967 PR-2).
-- Yalnız boş olabilen sütun eklenir: eski aksiyonun yazıyla girilmiş sorumlusu olduğu gibi kalır, kişisi ve görevi boştur, görev açılmaz.
-- Görev Projeler'indir: yabancı anahtar yok (toplantı aksiyonuyla aynı); bağın doğruluğunu görevi açan Proses sağlar.
ALTER TABLE proses_pfmea_aksiyon
  ADD COLUMN sorumlu_kisi_id int CONSTRAINT proses_pfmea_aksiyon_sorumlu_kisi REFERENCES kisi (id),
  ADD COLUMN gorev_id int;

-- Bir görev tek aksiyonun karşılığıdır: yinelenen satır ötekinin görevini kapatmasın.
CREATE UNIQUE INDEX proses_pfmea_aksiyon_gorev_tekil ON proses_pfmea_aksiyon (gorev_id) WHERE gorev_id IS NOT NULL;
