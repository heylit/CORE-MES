-- Belge e-postası (4425): satın alma belgesi kişinin kendi posta hesabıyla gider. Kişi hesabı (parola şifreli), belge türü başına
-- şablon, gönderim defteri ve yalnız gönderim bitene kadar duran içerik (konu, metin, ekler). Yalnız yeni tablolar; veri değişmez.

-- Kişinin posta hesabı. Kullanıcı adı İK'daki iş e-postasıdır, burada tutulmaz. Parola aes-256-gcm ile şifrelidir; anahtar yalnız
-- sunucunun ortamındadır (TMIV2_POSTA_HESAP_ANAHTARI). Ek doğrulama verisi kişi kimliğidir: başka kişinin satırına kopyalanan şifreli
-- parola çözülmez.
CREATE TABLE bildirim_posta_hesabi (
  kisi_id int PRIMARY KEY CONSTRAINT bildirim_posta_hesabi_kisi_fk REFERENCES kisi ON DELETE CASCADE,
  sifreli bytea NOT NULL CONSTRAINT bildirim_posta_hesabi_sifreli_gecerli CHECK (length(sifreli) BETWEEN 1 AND 1024),
  iv bytea NOT NULL CONSTRAINT bildirim_posta_hesabi_iv_gecerli CHECK (length(iv) = 12),
  etiket bytea NOT NULL CONSTRAINT bildirim_posta_hesabi_etiket_gecerli CHECK (length(etiket) = 16),
  kaydeden_kisi_id int NOT NULL CONSTRAINT bildirim_posta_hesabi_kaydeden_fk REFERENCES kisi,
  kaydedildi timestamptz NOT NULL DEFAULT now(),
  son_deneme timestamptz,
  son_sonuc text CONSTRAINT bildirim_posta_hesabi_son_sonuc_gecerli CHECK (son_sonuc IS NULL OR son_sonuc IN ('gonderildi', 'gonderilemedi')),
  son_hata text CONSTRAINT bildirim_posta_hesabi_son_hata_gecerli CHECK (son_hata IS NULL OR length(son_hata) <= 300),
  surum int NOT NULL DEFAULT 1 CONSTRAINT bildirim_posta_hesabi_surum_gecerli CHECK (surum >= 1),
  CONSTRAINT bildirim_posta_hesabi_sonuc_butun CHECK ((son_deneme IS NULL) = (son_sonuc IS NULL))
);

-- Belge türü başına şablon. Satır yoksa kod varsayılanı geçer. Sabit ekler dosya modülünde (bağ: modül bildirim, kayıt belge-sablonu:<tür>).
CREATE TABLE bildirim_belge_sablonu (
  belge_turu text PRIMARY KEY CONSTRAINT bildirim_belge_sablonu_tur_gecerli CHECK (belge_turu IN ('teklif-talebi', 'siparis-emri')),
  konu text NOT NULL CONSTRAINT bildirim_belge_sablonu_konu_gecerli CHECK (length(btrim(konu)) BETWEEN 1 AND 200),
  metin text NOT NULL CONSTRAINT bildirim_belge_sablonu_metin_gecerli CHECK (length(btrim(metin)) BETWEEN 1 AND 5000),
  cc text[] NOT NULL DEFAULT '{}' CONSTRAINT bildirim_belge_sablonu_cc_gecerli CHECK (cardinality(cc) <= 10),
  surum int NOT NULL DEFAULT 1 CONSTRAINT bildirim_belge_sablonu_surum_gecerli CHECK (surum >= 1),
  degistiren_kisi_id int CONSTRAINT bildirim_belge_sablonu_degistiren_fk REFERENCES kisi,
  degistirildi timestamptz NOT NULL DEFAULT now()
);

-- Gönderim defteri ve kuyruk durumu. Konu, metin ve ek içeriği burada değil, içerik tablolarındadır ve son sonuçtan sonra silinir;
-- defterde kim, kime, CC, belge ve sürümü, PDF özeti, ek adları ve boyutları ile sonuç kalır. Satır silinmez.
CREATE TABLE bildirim_belge_gonderimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kisi_id int NOT NULL CONSTRAINT bildirim_belge_gonderimi_kisi_fk REFERENCES kisi,
  belge_turu text NOT NULL CONSTRAINT bildirim_belge_gonderimi_tur_gecerli CHECK (belge_turu IN ('teklif-talebi', 'siparis-emri')),
  belge_kaydi text NOT NULL CONSTRAINT bildirim_belge_gonderimi_kayit_gecerli CHECK (length(belge_kaydi) BETWEEN 1 AND 100),
  belge_no text NOT NULL CONSTRAINT bildirim_belge_gonderimi_no_gecerli CHECK (length(btrim(belge_no)) BETWEEN 1 AND 100),
  belge_surumu int CONSTRAINT bildirim_belge_gonderimi_surum_gecerli CHECK (belge_surumu IS NULL OR belge_surumu >= 0),
  pdf_ozeti text CONSTRAINT bildirim_belge_gonderimi_pdf_ozeti_gecerli CHECK (pdf_ozeti IS NULL OR pdf_ozeti ~ '^[0-9a-f]{64}$'),
  firma_id int NOT NULL CONSTRAINT bildirim_belge_gonderimi_firma_gecerli CHECK (firma_id > 0),
  firma_adi text NOT NULL CONSTRAINT bildirim_belge_gonderimi_firma_adi_gecerli CHECK (length(btrim(firma_adi)) BETWEEN 1 AND 300),
  kime text NOT NULL CONSTRAINT bildirim_belge_gonderimi_kime_gecerli CHECK (length(kime) BETWEEN 3 AND 320),
  cc text[] NOT NULL DEFAULT '{}' CONSTRAINT bildirim_belge_gonderimi_cc_gecerli CHECK (cardinality(cc) <= 20),
  ekler jsonb NOT NULL DEFAULT '[]' CONSTRAINT bildirim_belge_gonderimi_ekler_gecerli CHECK (jsonb_typeof(ekler) = 'array'),
  durum text NOT NULL DEFAULT 'bekliyor' CONSTRAINT bildirim_belge_gonderimi_durum_gecerli CHECK (durum IN ('bekliyor', 'gonderildi', 'gonderilemedi')),
  deneme int NOT NULL DEFAULT 0 CONSTRAINT bildirim_belge_gonderimi_deneme_gecerli CHECK (deneme BETWEEN 0 AND 3),
  zamani timestamptz NOT NULL DEFAULT now(),
  neden text CONSTRAINT bildirim_belge_gonderimi_neden_gecerli CHECK (neden IS NULL OR length(neden) <= 300),
  olusturuldu timestamptz NOT NULL DEFAULT now(),
  sonuclandi timestamptz,
  CONSTRAINT bildirim_belge_gonderimi_sonuc_butun CHECK ((durum = 'bekliyor') = (sonuclandi IS NULL))
);
CREATE INDEX bildirim_belge_gonderimi_belge ON bildirim_belge_gonderimi (belge_turu, belge_kaydi, id);
CREATE INDEX bildirim_belge_gonderimi_sira ON bildirim_belge_gonderimi (zamani, id) WHERE durum = 'bekliyor';

-- Gönderilecek iletinin konusu ve metni; gönderim sonuçlanınca silinir (metin defterde kalmaz).
CREATE TABLE bildirim_belge_gonderim_icerigi (
  gonderim_id int PRIMARY KEY CONSTRAINT bildirim_belge_gonderim_icerigi_gonderim_fk REFERENCES bildirim_belge_gonderimi ON DELETE CASCADE,
  konu text NOT NULL CONSTRAINT bildirim_belge_gonderim_icerigi_konu_gecerli CHECK (length(btrim(konu)) BETWEEN 1 AND 200),
  metin text NOT NULL CONSTRAINT bildirim_belge_gonderim_icerigi_metin_gecerli CHECK (length(metin) <= 10000)
);

-- Gönderilecek ekler (belge PDF'i, şablonun sabit ekleri, talep dosyaları, kişinin eklediği dosya); gönderim sonuçlanınca silinir.
CREATE TABLE bildirim_belge_gonderim_eki (
  gonderim_id int NOT NULL CONSTRAINT bildirim_belge_gonderim_eki_gonderim_fk REFERENCES bildirim_belge_gonderimi ON DELETE CASCADE,
  sira int NOT NULL CONSTRAINT bildirim_belge_gonderim_eki_sira_gecerli CHECK (sira BETWEEN 0 AND 49),
  ad text NOT NULL CONSTRAINT bildirim_belge_gonderim_eki_ad_gecerli CHECK (length(btrim(ad)) BETWEEN 1 AND 200),
  mime text NOT NULL CONSTRAINT bildirim_belge_gonderim_eki_mime_gecerli CHECK (mime ~ '^[a-z]+/[a-z0-9.+-]+$'),
  icerik bytea NOT NULL CONSTRAINT bildirim_belge_gonderim_eki_icerik_gecerli CHECK (length(icerik) BETWEEN 1 AND 20971520),
  CONSTRAINT bildirim_belge_gonderim_eki_pk PRIMARY KEY (gonderim_id, sira)
);
