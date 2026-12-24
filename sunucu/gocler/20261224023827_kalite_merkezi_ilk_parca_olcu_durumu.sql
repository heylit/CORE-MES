-- İlk parça kararı hangi ölçüyü görerek verildi (4901): kararın gerekçesi, o andaki ölçü durumu ve gördüğü son ölçüm. Eski satırda hepsi boştur ("bilinmiyor").
-- son_olcum_id yabancı anahtar değildir: gösterilen satır değil dönem sınırıdır (bundan büyük kimlikli ölçüm yeni döneme sayılır).
ALTER TABLE kalite_merkezi_ilk_parca_karari
  ADD COLUMN gerekce text CONSTRAINT kalite_merkezi_ilk_parca_karari_gerekce CHECK (btrim(gerekce) <> '' AND char_length(gerekce) <= 500),
  ADD COLUMN olcu_durumu text CONSTRAINT kalite_merkezi_ilk_parca_karari_olcu_durumu CHECK (olcu_durumu IN ('tam', 'eksik', 'sinirDisi', 'plansiz')),
  ADD COLUMN eksik_olcu int CONSTRAINT kalite_merkezi_ilk_parca_karari_eksik_olcu CHECK (eksik_olcu >= 0),
  ADD COLUMN sinir_disi_olcu int CONSTRAINT kalite_merkezi_ilk_parca_karari_sinir_disi_olcu CHECK (sinir_disi_olcu >= 0),
  ADD COLUMN son_olcum_id bigint,
  ADD CONSTRAINT kalite_merkezi_ilk_parca_karari_olcu_butun
    CHECK ((olcu_durumu IS NULL) = (eksik_olcu IS NULL) AND (olcu_durumu IS NULL) = (sinir_disi_olcu IS NULL) AND (olcu_durumu IS NOT NULL OR son_olcum_id IS NULL));
