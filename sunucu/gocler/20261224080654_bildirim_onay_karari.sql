-- 4455: onay geçmişi kararı ve karar vereni gösterir. Kararı bilmeyen kapanışta ve eski satırlarda sütunlar boştur.
ALTER TABLE bildirim_kaydi
  ADD COLUMN karar_sonucu text CONSTRAINT bildirim_kaydi_karar_sonucu_gecerli CHECK (karar_sonucu IN ('onaylandi', 'reddedildi', 'geri-cekildi', 'kapandi')),
  ADD COLUMN karar_veren_kisi_id int CONSTRAINT bildirim_kaydi_karar_veren_fk REFERENCES kisi,
  ADD COLUMN karar_vekaleten_kisi_id int CONSTRAINT bildirim_kaydi_karar_vekaleten_fk REFERENCES kisi,
  ADD CONSTRAINT bildirim_kaydi_karar_yapildi CHECK (karar_sonucu IS NULL OR yapildi IS NOT NULL),
  ADD CONSTRAINT bildirim_kaydi_karar_butun CHECK ((karar_sonucu IS NULL) = (karar_veren_kisi_id IS NULL) AND (karar_vekaleten_kisi_id IS NULL OR karar_veren_kisi_id IS NOT NULL));
