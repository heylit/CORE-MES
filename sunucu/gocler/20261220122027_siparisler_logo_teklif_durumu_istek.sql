-- 4636 A (Risk A-2): Logo'ya son durum isteğinin zamanı; yalnız istek atılmadan hemen önce yazılır. Ayna ancak bundan sonra okunduysa Logo durumu sayılır.
ALTER TABLE siparisler_logo_gonderim ADD COLUMN logo_durumu_istek timestamptz;
