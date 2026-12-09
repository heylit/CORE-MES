-- 4248 K2: Terminal + SmartES makinesinde çalışmanın sayımı onu başlatan kaynağındır; başlatma kaydı kaynağını taşır.
-- Yalnız ekler: eski satırlar boş kalır (bugünkü kural, sahip yok).
ALTER TABLE uretim_kaydi
  ADD COLUMN baslatan_kaynak text CONSTRAINT uretim_kaydi_baslatan_kaynak_degeri CHECK (baslatan_kaynak IN ('terminal', 'smartes', 'elle')),
  ADD CONSTRAINT uretim_kaydi_baslatan_yalniz_baslatta CHECK (baslatan_kaynak IS NULL OR olay = 'baslat');
