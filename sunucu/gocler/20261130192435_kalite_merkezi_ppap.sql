-- PPAP dosyası (3975; karar 1 b "Klasör", 2 a "parça ve revizyon başına, Kalite Merkezi'nde"): bir resmin (parça revizyonunun) müşteriye
-- sunumu. Seviye 1-5 hangi öğenin gönderileceğini belirler; varsayılan 3 ekranda seçili gelir, burada varsayılan yoktur (açan seçer).
-- Öğe durumu kaynağından okunur; bu tablolar yalnız kaynağı olmayan öğenin elle işaretini ve seviye 4'te müşterinin öğe gereğini tutar.
-- Yalnız ekler: yeni boş tablolar; var olan hiçbir satır değişmez. Yetki var olan kalite-merkezi.yaz ve kalite-merkezi.onayla ile.

CREATE TABLE kalite_merkezi_ppap_dosyasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  resim_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_dosyasi_resim REFERENCES kalite_merkezi_resim (id),
  seviye smallint NOT NULL CONSTRAINT kalite_merkezi_ppap_dosyasi_seviye CHECK (seviye BETWEEN 1 AND 5),
  neden text NOT NULL CONSTRAINT kalite_merkezi_ppap_dosyasi_neden
    CHECK (neden IN ('yeni-parca', 'muhendislik-degisikligi', 'proses-degisikligi', 'malzeme-tedarikci', 'tezgah-tasima', 'diger')),
  aciklama text CONSTRAINT kalite_merkezi_ppap_dosyasi_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  -- PSW: hazırlanıyor, gönderildi, onaylandı, şartlı, ret. Onaylanan ya da reddedilen dosya kapanır; yeniden sunum yeni dosyadır.
  psw_durumu text NOT NULL DEFAULT 'hazirlaniyor' CONSTRAINT kalite_merkezi_ppap_dosyasi_psw
    CHECK (psw_durumu IN ('hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret')),
  acan_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_dosyasi_acan REFERENCES kisi (id),
  acilis timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT kalite_merkezi_ppap_dosyasi_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT kalite_merkezi_ppap_dosyasi_surum CHECK (surum >= 1)
);
-- Bir resim revizyonunda aynı anda tek açık dosya olur.
CREATE UNIQUE INDEX kalite_merkezi_ppap_dosyasi_acik_tek ON kalite_merkezi_ppap_dosyasi (resim_id)
  WHERE psw_durumu NOT IN ('onaylandi', 'ret');
CREATE INDEX kalite_merkezi_ppap_dosyasi_resim_idx ON kalite_merkezi_ppap_dosyasi (resim_id, id);
CREATE INDEX kalite_merkezi_ppap_dosyasi_acan_idx ON kalite_merkezi_ppap_dosyasi (acan_id);
CREATE INDEX kalite_merkezi_ppap_dosyasi_guncelleyen_idx ON kalite_merkezi_ppap_dosyasi (guncelleyen_id);

-- Öğe başına elle işaret (kaynağı olmayan öğe) ve seviye 4'te müşterinin istediği gerek. Satır yoksa işaretsizdir.
CREATE TABLE kalite_merkezi_ppap_ogesi (
  dosya_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_ogesi_dosya REFERENCES kalite_merkezi_ppap_dosyasi (id),
  oge smallint NOT NULL CONSTRAINT kalite_merkezi_ppap_ogesi_oge CHECK (oge BETWEEN 1 AND 18),
  durum text CONSTRAINT kalite_merkezi_ppap_ogesi_durum CHECK (durum IN ('bekliyor', 'tamam', 'gerekmez')),
  musteri_geregi text CONSTRAINT kalite_merkezi_ppap_ogesi_gerek CHECK (musteri_geregi IN ('gonder', 'sakla')),
  aciklama text CONSTRAINT kalite_merkezi_ppap_ogesi_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500),
  guncelleyen_id int NOT NULL CONSTRAINT kalite_merkezi_ppap_ogesi_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dosya_id, oge)
);
CREATE INDEX kalite_merkezi_ppap_ogesi_guncelleyen_idx ON kalite_merkezi_ppap_ogesi (guncelleyen_id);
