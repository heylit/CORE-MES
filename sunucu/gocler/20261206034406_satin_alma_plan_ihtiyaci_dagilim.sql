-- 4216 A: plan ön talebi emir başına kalem açar; eksiğin emir kırılımı satırda saklanır. Yalnız sütun ekler; var olan satır boş kırılımla
-- kalır ve bir sonraki canlıya almada yeniden yazılır (boş kırılım ön talepte bugünkü gibi tek kalemdir).
ALTER TABLE satin_alma_plan_ihtiyaci
  ADD COLUMN dagilim jsonb NOT NULL DEFAULT '[]'
    CONSTRAINT satin_alma_plan_ihtiyaci_dagilim CHECK (jsonb_typeof(dagilim) = 'array' AND jsonb_array_length(dagilim) <= 200);
