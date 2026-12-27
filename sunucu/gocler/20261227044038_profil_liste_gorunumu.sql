-- Kişinin listelerde adıyla kaydettiği görünümler (5240): süzgeç, sıralama ve sütun düzeni kişiyle gezer. Yetki değildir;
-- değer yalnız sahibine döner, listeyi yine o listenin ucu süzer. Ad ve boyut sınırı paylasilan/liste-gorunumu.ts ile aynıdır.
CREATE TABLE profil_liste_gorunumu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kisi_id int NOT NULL CONSTRAINT profil_liste_gorunumu_kisi_fk REFERENCES kisi,
  tablo text NOT NULL CONSTRAINT profil_liste_gorunumu_tablo_gecerli CHECK (tablo ~ '^[a-z0-9][a-z0-9:._-]{0,79}$'),
  ad text NOT NULL CONSTRAINT profil_liste_gorunumu_ad_gecerli CHECK (ad = btrim(ad) AND char_length(ad) BETWEEN 1 AND 40),
  deger jsonb NOT NULL CONSTRAINT profil_liste_gorunumu_deger_sinir CHECK (jsonb_typeof(deger) = 'object' AND octet_length(deger::text) <= 65536),
  guncellendi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profil_liste_gorunumu_ad_tekil UNIQUE (kisi_id, tablo, ad)
);
