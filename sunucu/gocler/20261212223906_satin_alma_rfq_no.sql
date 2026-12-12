-- 4414 (B1): talebin RFQ numarası; ilk teklif isteğinde ayardaki kalıptan (satin-alma.rfq-no) bir kez verilir, sonra değişmez.
-- Eski talepler numarasız kalır (NULL); veri silinmez, dönüştürülmez. Tekil kısıt aynı numaranın iki talepte olmasını engeller.
ALTER TABLE satin_alma_talep ADD COLUMN rfq_no text
  CONSTRAINT satin_alma_talep_rfq_no_bicim CHECK (rfq_no IS NULL OR (btrim(rfq_no) = rfq_no AND rfq_no <> '' AND length(rfq_no) <= 40));
ALTER TABLE satin_alma_talep ADD CONSTRAINT satin_alma_talep_rfq_no_tekil UNIQUE (rfq_no);
