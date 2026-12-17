-- 4577: dört göz kapalıyken talebi açan ya da talep eden kendi talebini onaylayabilir; onay kaydı bunu taşır. Yalnız sütun ekler:
-- var olan satırlar false kalır (o güne dek kural her zaman açıktı), veri silinmez ya da dönüştürülmez.
ALTER TABLE satin_alma_talep_onayi ADD COLUMN dort_gozsuz boolean NOT NULL DEFAULT false;
-- Gönderim kaydı onay değildir; işaret yalnız onayda anlamlıdır.
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_dort_gozsuz_onayda CHECK (NOT dort_gozsuz OR tur = 'onay');
