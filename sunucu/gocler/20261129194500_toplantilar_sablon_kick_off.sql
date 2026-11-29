-- 3904 a: iki yeni toplantı şablonu (devreye alma, üretilebilirlik gözden geçirme). Şablon kodda tanımlıdır; kısıt yalnız genişler, satır değişmez.
ALTER TABLE toplantilar_toplanti DROP CONSTRAINT toplantilar_toplanti_sablon_gecerli;
ALTER TABLE toplantilar_toplanti ADD CONSTRAINT toplantilar_toplanti_sablon_gecerli
  CHECK (sablon IN ('uretim-gg', 'devir-teslim', 'hazirlik-gg', 'devreye-alma', 'uretilebilirlik-gg'));
