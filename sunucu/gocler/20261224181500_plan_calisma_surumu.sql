-- 4998: taslak, kurulduğu ortak çalışmanın sürümünü taşır; "canlıda" bu sürümden okunur, yazma saatinden değil. Boş sürüm: taslak
-- çalışmadan kurulmadı ya da içeriği sonradan değişti. surum_izli yanlışsa (bu göçten önce açılan taslak) sürüm bilinmez.
ALTER TABLE plan_senaryosu
  ADD COLUMN calisma_surumu bigint,
  ADD COLUMN surum_izli boolean NOT NULL DEFAULT false;
ALTER TABLE plan_senaryosu ALTER COLUMN surum_izli SET DEFAULT true;
