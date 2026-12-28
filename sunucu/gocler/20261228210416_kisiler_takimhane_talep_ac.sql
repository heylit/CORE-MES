-- 5450: Takımhane Operatörü kendi takımını ve sarfını talep eder; hangi kategoriyi açabildiği satın alma ayarındadır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT r.id, m.islem FROM rol r CROSS JOIN (VALUES ('satin-alma.talep-ac'), ('sayfa.taleplerim')) AS m (islem) WHERE r.kod = 'takimhane_operatoru'
ON CONFLICT (rol_id, islem) DO NOTHING;
