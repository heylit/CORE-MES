-- 4323: sipariş kalemi farklı terminlerde teslim edilebilir (teslim takvimi: adet + termin). Yalnız ekler; var olan kalemler takvimsizdir (tek termin).
-- Kalem silinince takvimi de silinir (taslak yeniden yazımı); emre bağlı satırı uretim_emri'nin kısıtlayıcı anahtarı korur.
-- Sıra tekliği cümle sonunda denetlenir: emre bağlı kalemde satırlar kimlikle yerinde yeniden sıralanır (iki satır tek cümlede yer değiştirir).
CREATE TABLE siparisler_teslim_takvimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  satir_id int NOT NULL CONSTRAINT siparisler_teslim_takvimi_satir REFERENCES siparisler_siparis_satiri (id) ON DELETE CASCADE,
  sira int NOT NULL CONSTRAINT siparisler_teslim_takvimi_sira CHECK (sira BETWEEN 1 AND 50),
  adet numeric NOT NULL CONSTRAINT siparisler_teslim_takvimi_adet CHECK (adet > 0),
  termin date NOT NULL,
  CONSTRAINT siparisler_teslim_takvimi_tek UNIQUE (satir_id, sira) DEFERRABLE INITIALLY IMMEDIATE
);
