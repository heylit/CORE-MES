-- 4931 D2a: vardiya düzeni "pazartesiden itibaren" değişebilsin. Kayıt ilk gününe dek bekler; günü gelen kaydı okuyan işlevler hesaba katar,
-- düzeni yazan ilk komut tablolara işler (zamanlanmış iş yoktur: sunucu o gün kapalı kalsa da sonuç aynıdır).
CREATE TABLE vardiya_ileri_degisiklik (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ilk_gun date NOT NULL,
  tur text NOT NULL CONSTRAINT vardiya_ileri_degisiklik_tur_degeri CHECK (tur IN ('vardiya', 'matris', 'kisi', 'vardiya-gunu', 'departman', 'varsayilan')),
  -- Yabancı anahtar değildir: hedefi silinen kayıt silmeyi durdurmaz, günü gelince "işlenemedi" olur.
  hedef_id int CONSTRAINT vardiya_ileri_degisiklik_hedef CHECK ((hedef_id IS NULL) = (tur = 'varsayilan')),
  gun smallint CONSTRAINT vardiya_ileri_degisiklik_gun_araligi CHECK (gun BETWEEN 1 AND 7),
  deger jsonb NOT NULL,
  durum text NOT NULL DEFAULT 'bekliyor' CONSTRAINT vardiya_ileri_degisiklik_durum_degeri CHECK (durum IN ('bekliyor', 'islendi', 'islenemedi', 'iptal')),
  surum int NOT NULL DEFAULT 1,
  yazan_id int NOT NULL CONSTRAINT vardiya_ileri_degisiklik_yazan_fk REFERENCES kisi,
  yazildi timestamptz NOT NULL DEFAULT now(),
  -- İptal eden ya da günü gelen kaydı işleten isteğin kişisi (kişisiz işte boş) ve anı.
  kapatan_id int CONSTRAINT vardiya_ileri_degisiklik_kapatan_fk REFERENCES kisi,
  kapandi timestamptz,
  CONSTRAINT vardiya_ileri_degisiklik_gun_turu CHECK ((gun IS NOT NULL) = (tur IN ('matris', 'vardiya-gunu'))),
  CONSTRAINT vardiya_ileri_degisiklik_kapanis CHECK ((kapandi IS NULL) = (durum = 'bekliyor') AND (kapatan_id IS NULL OR kapandi IS NOT NULL))
);

-- Aynı hedefe aynı günden geçerli tek bekleyen kayıt vardır; yenisi eskisini iptal eder.
CREATE UNIQUE INDEX vardiya_ileri_degisiklik_bekleyen_tekil ON vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun) NULLS NOT DISTINCT WHERE durum = 'bekliyor';

CREATE TRIGGER vardiya_ileri_degisiklik_degisiklik AFTER INSERT OR UPDATE OR DELETE ON vardiya_ileri_degisiklik
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'yazan_id', 'yazildi', 'kapatan_id', 'kapandi');
