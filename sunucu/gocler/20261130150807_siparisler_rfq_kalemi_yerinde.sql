-- 4001-8 a: aşama geçtikten sonra RFQ kalemleri yerinde güncellenir (kimlik ve değerlendirmesi kalır). Sıra değişimi tek cümlede
-- yer değiştirdiği için sıra tekilliği cümle sonunda denetlenir (ertelenebilir kısıt); kalem değişiklikleri ortak değişiklik defterine düşer.
ALTER TABLE siparisler_rfq_kalemi DROP CONSTRAINT siparisler_rfq_kalemi_sira_tek;
ALTER TABLE siparisler_rfq_kalemi ADD CONSTRAINT siparisler_rfq_kalemi_sira_tek UNIQUE (rfq_id, sira) DEFERRABLE INITIALLY IMMEDIATE;

CREATE TRIGGER siparisler_rfq_kalemi_degisiklik AFTER UPDATE OR DELETE ON siparisler_rfq_kalemi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id');
