-- 5450: talep numarasının sayacı ön kod başına yürür. Kategorisiz talebin ön kodu ST'dir ve bugüne kadarki sıradan sürer; silinmiş bir talebin
-- numarası yeniden verilmez. Kalıbı elle değiştirilmiş kurulumda boş ön kodlu satır kullanılmaya devam eder.
INSERT INTO ayar_numara_sayaci (anahtar, donem, firma_kodu, son_sira)
SELECT anahtar, donem, 'ST', son_sira FROM ayar_numara_sayaci WHERE anahtar = 'satin-alma.talep-no' AND firma_kodu = ''
ON CONFLICT (anahtar, donem, firma_kodu) DO NOTHING;
