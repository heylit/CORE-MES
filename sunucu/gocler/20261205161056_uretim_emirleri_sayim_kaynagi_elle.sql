-- 4219 D3: sayımın kaynağına 'elle' (web'den kişinin girdiği) eklenir; yalnız genişletme, var olan satır yeniden yazılmaz (boş kalan boş kalır).
-- Kısıt dolu tabloda NOT VALID ile değişir, sonra ayrı adımda doğrulanır (3455 ile aynı yol: uzun yazma kilidi yok).
ALTER TABLE uretim_sayimi DROP CONSTRAINT uretim_sayimi_kaynak_degeri;
ALTER TABLE uretim_sayimi
  ADD CONSTRAINT uretim_sayimi_kaynak_degeri CHECK (kaynak IN ('terminal', 'smartes', 'gecmis', 'elle')) NOT VALID;
ALTER TABLE uretim_sayimi VALIDATE CONSTRAINT uretim_sayimi_kaynak_degeri;
