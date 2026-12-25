-- 4886: hazır formların toplu alınması. Yalnız sütun ekler.
-- asil_*: kâğıttaki numara, revizyon ve tarih; ilk yayım bunlarla önerilir, numarası sonradan değişen form ikinci kez alınmaz.
-- kisisel: kişisel bilgi taşıyan form onaylayanı seçilmeden yayımlanmaz. bos_hucre: listede içerik okunmadan bilinsin diye sayılır.
ALTER TABLE formlar_sablon
  ADD COLUMN kisisel boolean NOT NULL DEFAULT false,
  ADD COLUMN bos_hucre int NOT NULL DEFAULT 0 CONSTRAINT formlar_sablon_bos_hucre CHECK (bos_hucre >= 0),
  ADD COLUMN asil_no text CONSTRAINT formlar_sablon_asil_no_tek UNIQUE,
  ADD COLUMN asil_rev_no text,
  ADD COLUMN asil_rev_tarihi date;
