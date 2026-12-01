-- Otomatik engel defteri (4119 a; 1362 a'nın yerine): Güvenlik Merkezi kuralı eşiği aşınca kaynağı süreyle engeller ya da
-- (yalnız kaydet kipinde) engellerdi diye yazar. Yalnız yeni, boş tablo; var olan veri değişmez. Satır silinmez, kaldırma
-- kim ve ne zaman ile yazılır; saklama süresi alarmla aynıdır (guvenlik/kurallar.ts SAKLAMA_GUN).
CREATE TABLE guvenlik_engeli (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Kurgunun yedi maddesinden engel koyabilenler; ilk dilimde ilk ikisi yazılır, öbürleri sonraki dilimlerde (göçsüz) gelir.
  kural text NOT NULL CONSTRAINT guvenlik_engeli_kural_gecerli
    CHECK (kural IN ('adres-taramasi', 'cok-ad', 'yetki-reddi', 'istek-siniri', 'toplu-islem', 'mesai-disi')),
  -- kaydet: engel uygulanmadı, yalnız ölçüm için yazıldı; engelle: uygulandı.
  kip text NOT NULL CONSTRAINT guvenlik_engeli_kip_gecerli CHECK (kip IN ('kaydet', 'engelle')),
  -- tum: cihazın bütün istekleri; giris: cihazdan giriş; kisi: kişinin oturumları ve girişi; islem: eşiği aşan işlem.
  kapsam text NOT NULL CONSTRAINT guvenlik_engeli_kapsam_gecerli CHECK (kapsam IN ('tum', 'giris', 'kisi', 'islem')),
  ip text CONSTRAINT guvenlik_engeli_ip_gecerli CHECK (length(ip) BETWEEN 1 AND 100),
  kisi_id int CONSTRAINT guvenlik_engeli_kisi_fk REFERENCES kisi,
  -- Eşiği aşan ölçü (farklı adres, farklı ad, istek sayısı).
  sayi int NOT NULL CONSTRAINT guvenlik_engeli_sayi_gecerli CHECK (sayi >= 1),
  basladi timestamptz NOT NULL,
  bitis timestamptz NOT NULL,
  kaldirildi timestamptz,
  kaldiran_kisi_id int CONSTRAINT guvenlik_engeli_kaldiran_fk REFERENCES kisi,
  CONSTRAINT guvenlik_engeli_kaynak_dolu CHECK (ip IS NOT NULL OR kisi_id IS NOT NULL),
  CONSTRAINT guvenlik_engeli_sure_gecerli CHECK (bitis > basladi),
  CONSTRAINT guvenlik_engeli_kaldirma_butun CHECK ((kaldirildi IS NULL) = (kaldiran_kisi_id IS NULL))
);
-- Tarama her dakika etkin engelleri okur; liste en yeni önce.
CREATE INDEX guvenlik_engeli_etkin ON guvenlik_engeli (bitis) WHERE kaldirildi IS NULL;
CREATE INDEX guvenlik_engeli_sira ON guvenlik_engeli (basladi DESC, id DESC);
-- Aynı kaynağa son engel (yeni olay denetimi) kural ve kaynağa göre bulunur.
CREATE INDEX guvenlik_engeli_kaynak ON guvenlik_engeli (kural, ip, kisi_id, basladi DESC);
