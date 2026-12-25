-- Sorunlar (kart 5110 D1): ekran hatası, sunucu hatası, takılma, kapanma ve düşen zamanlanmış iş tek listede, durumuyla izlenir.
-- Yalnız yeni, boş tablolar; başka tabloya bağlanmaz (kişi numarası yalnız sayı: kişi silinse de kayıt anlamını korur). Satırları
-- yalnız saglik modülü yazar ve süresi geçeni siler. Sorgu dizgesi, istek gövdesi ve adresteki kimlik hiçbir alana girmez.
-- Kurulan sürümler: "düzeltildi" denen sorunun hangi sürümle izlemeye geçtiği ve eski sürüme dönülüp dönülmediği buradan bilinir.
CREATE TABLE saglik_surum (
  commit text NOT NULL CONSTRAINT saglik_surum_pk PRIMARY KEY CONSTRAINT saglik_surum_commit CHECK (length(commit) BETWEEN 7 AND 64),
  yayin text CONSTRAINT saglik_surum_yayin CHECK (length(yayin) BETWEEN 1 AND 64),
  ilk_acilis timestamptz NOT NULL
);

CREATE TABLE saglik_sorun (
  id bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT saglik_sorun_pk PRIMARY KEY,
  parmak_izi text NOT NULL CONSTRAINT saglik_sorun_parmak_benzersiz UNIQUE,
  tur text NOT NULL CONSTRAINT saglik_sorun_tur CHECK (tur IN ('ekran', 'sunucu', 'takilma', 'kapanma', 'is', 'sayi')),
  -- Metnin kalıbını seçen neden kodu; tanınmayan hatada 'beklenmeyen' (neden uydurulmaz).
  neden text NOT NULL CONSTRAINT saglik_sorun_neden CHECK (length(neden) BETWEEN 1 AND 40),
  baslik text NOT NULL CONSTRAINT saglik_sorun_baslik CHECK (length(baslik) BETWEEN 1 AND 300),
  -- Ekranın yol kalıbı; ucun yöntemi ve yol kalıbı ya da işin kod adı.
  sayfa text CONSTRAINT saglik_sorun_sayfa CHECK (length(sayfa) <= 200),
  uc text CONSTRAINT saglik_sorun_uc CHECK (length(uc) <= 200),
  durum text NOT NULL DEFAULT 'yeni' CONSTRAINT saglik_sorun_durum CHECK (durum IN ('yeni', 'bakiliyor', 'kurulum', 'izleniyor', 'cozuldu', 'geri', 'yok')),
  kez integer NOT NULL CONSTRAINT saglik_sorun_kez CHECK (kez >= 1),
  ilk_an timestamptz NOT NULL,
  ilk_surum text CONSTRAINT saglik_sorun_ilk_surum CHECK (length(ilk_surum) <= 64),
  son_an timestamptz NOT NULL,
  son_surum text CONSTRAINT saglik_sorun_son_surum CHECK (length(son_surum) <= 64),
  duzeltme_an timestamptz,
  duzeltme_commit text CONSTRAINT saglik_sorun_duzeltme_commit CHECK (duzeltme_commit ~ '^[0-9a-f]{7,40}$'),
  -- Commit yazılmadan düzeltildi denmiş sorun yeni sürümde görüldü: "Düzeltme bu sürümde mi?" sorusu bekliyor.
  surum_sorusu boolean NOT NULL DEFAULT false,
  -- Düzeltmeyi içeren sürümle, sorun görülmeden geçen gün; eski sürüme dönülen ve sunucunun kapalı olduğu gün sayılmaz.
  izlenen_gun integer NOT NULL DEFAULT 0 CONSTRAINT saglik_sorun_izlenen_gun CHECK (izlenen_gun >= 0),
  izlenen_son_gun date,
  -- Yok sayılan sorunu yeniden açan günlük sayı ve yok sayıldığı gün o ana kadar görülme sayısı.
  yok_esik integer CONSTRAINT saglik_sorun_yok_esik CHECK (yok_esik >= 1),
  yok_gun date,
  yok_taban integer CONSTRAINT saglik_sorun_yok_taban CHECK (yok_taban >= 0),
  durum_an timestamptz,
  durum_kisi_id integer,
  durum_notu text CONSTRAINT saglik_sorun_durum_notu CHECK (length(durum_notu) BETWEEN 1 AND 1000),
  -- Yalnız durum ya da not değişince artar; görülme sayısı artırmaz.
  surum integer NOT NULL DEFAULT 1,
  CONSTRAINT saglik_sorun_an_sirasi CHECK (ilk_an <= son_an),
  CONSTRAINT saglik_sorun_yok_butun CHECK (durum <> 'yok' OR (yok_esik IS NOT NULL AND yok_gun IS NOT NULL AND yok_taban IS NOT NULL AND durum_notu IS NOT NULL)),
  CONSTRAINT saglik_sorun_duzeltme_butun CHECK (durum NOT IN ('kurulum', 'izleniyor', 'cozuldu') OR duzeltme_an IS NOT NULL)
);
CREATE INDEX saglik_sorun_son_an ON saglik_sorun (son_an, id);

-- Görmüş ayrı kişiler; en çok 51 satır yazılır (51 "50+" demektir).
CREATE TABLE saglik_sorun_kisi (
  sorun_id bigint NOT NULL CONSTRAINT saglik_sorun_kisi_sorun REFERENCES saglik_sorun ON DELETE CASCADE,
  kisi_id integer NOT NULL,
  CONSTRAINT saglik_sorun_kisi_pk PRIMARY KEY (sorun_id, kisi_id)
);

CREATE TABLE saglik_sorun_gun (
  sorun_id bigint NOT NULL CONSTRAINT saglik_sorun_gun_sorun REFERENCES saglik_sorun ON DELETE CASCADE,
  gun date NOT NULL,
  kez integer NOT NULL CONSTRAINT saglik_sorun_gun_kez CHECK (kez >= 1),
  CONSTRAINT saglik_sorun_gun_pk PRIMARY KEY (sorun_id, gun)
);

-- Sorun başına en yeni 5 örnek; kişi verisidir, 90 günde silinir (sorun açık kalsa da).
CREATE TABLE saglik_sorun_ornek (
  id bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT saglik_sorun_ornek_pk PRIMARY KEY,
  sorun_id bigint NOT NULL CONSTRAINT saglik_sorun_ornek_sorun REFERENCES saglik_sorun ON DELETE CASCADE,
  an timestamptz NOT NULL,
  kisi_id integer,
  surum text CONSTRAINT saglik_sorun_ornek_surum CHECK (length(surum) <= 64),
  -- Kişinin ekranda gördüğü istek numarası; günlük satırı bununla bulunur.
  hata_kodu text CONSTRAINT saglik_sorun_ornek_hata_kodu CHECK (length(hata_kodu) <= 64),
  ileti text CONSTRAINT saglik_sorun_ornek_ileti CHECK (length(ileti) <= 300),
  yigin text CONSTRAINT saglik_sorun_ornek_yigin CHECK (length(yigin) <= 2000),
  -- Hatadan önceki istekler: yalnız yöntem, uç kalıbı, durum kodu ve süre.
  adimlar jsonb CONSTRAINT saglik_sorun_ornek_adimlar CHECK (jsonb_typeof(adimlar) = 'array')
);
CREATE INDEX saglik_sorun_ornek_sorun_an ON saglik_sorun_ornek (sorun_id, an);
CREATE INDEX saglik_sorun_ornek_an ON saglik_sorun_ornek (an);
