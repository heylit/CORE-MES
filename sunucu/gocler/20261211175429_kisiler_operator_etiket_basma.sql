-- 4404 tur 3 a (11.12.2026): terminal operatörü teslimde malzeme etiketini kendisi basar ("Etiket bas ve teslim et" tek adım).
-- Operatör yalnız basma işlemini alır; Etiket Merkezi sayfası ve okuma açılmaz. Yalnız ekler; var olan satır değişmez, silinmez.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır: yanlış yazılan satır sessizce düşmez.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES ('operator', 'etiket-merkezi.bas')) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
