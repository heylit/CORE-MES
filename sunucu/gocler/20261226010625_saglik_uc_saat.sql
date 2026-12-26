-- Performans (kart 5110 D5): uç başına saatlik istek ölçüsü ve ekran açılışının sürümü; iki sürümün hızı buradan karşılaştırılır.
-- Yeni tablo ve boş kalabilen bir sütun: var olan satır değişmez. Satırları yalnız saglik modülü yazar, 90 günden eskisini siler.
-- Yol uç kalıbıdır ("/uretim-emirleri/:id"); kimlik, sorgu dizgesi, gövde ve kişi hiçbir alana girmez.
CREATE TABLE saglik_uc_saat (
  saat timestamptz NOT NULL CONSTRAINT saglik_uc_saat_saat CHECK (saat = date_trunc('hour', saat)),
  -- Ölçülen süreçte çalışan sürüm; bilinmiyorsa null.
  commit text CONSTRAINT saglik_uc_saat_commit CHECK (length(commit) BETWEEN 7 AND 64),
  yontem text NOT NULL CONSTRAINT saglik_uc_saat_yontem CHECK (length(yontem) BETWEEN 1 AND 10),
  yol text NOT NULL CONSTRAINT saglik_uc_saat_yol CHECK (length(yol) BETWEEN 1 AND 300),
  istek integer NOT NULL CONSTRAINT saglik_uc_saat_istek CHECK (istek >= 1),
  toplam_ms bigint NOT NULL CONSTRAINT saglik_uc_saat_toplam CHECK (toplam_ms >= 0),
  -- Süre dilimlerindeki istek sayısı (sınırlar sunucu/cekirdek/istek-olcumu.ts SURE_KOVALARI_MS, sonuncusu sınırsız). Dönemin yüzdeliği
  -- bu sayıların toplamından okunur; saatlik yüzdelikler ortalanamaz.
  sure_dilimleri integer[] NOT NULL CONSTRAINT saglik_uc_saat_dilim CHECK (cardinality(sure_dilimleri) = 12 AND array_position(sure_dilimleri, NULL) IS NULL),
  sunucu_hatasi integer NOT NULL CONSTRAINT saglik_uc_saat_hata CHECK (sunucu_hatasi BETWEEN 0 AND istek),
  sorgu bigint NOT NULL CONSTRAINT saglik_uc_saat_sorgu CHECK (sorgu >= 0),
  CONSTRAINT saglik_uc_saat_benzersiz UNIQUE NULLS NOT DISTINCT (saat, commit, yontem, yol)
);
CREATE INDEX saglik_uc_saat_commit_saat ON saglik_uc_saat (commit, saat);
CREATE INDEX saglik_uc_saat_uc_saat ON saglik_uc_saat (yontem, yol, saat);

-- Ölçüyü yollayan sekmenin derlemesi; bu göçten önceki satırlarda ve sürümünü bilmeyen sekmede null.
ALTER TABLE saglik_ekran_acilis ADD COLUMN commit text CONSTRAINT saglik_ekran_acilis_commit CHECK (commit ~ '^[0-9a-f]{7,40}$');
CREATE INDEX saglik_ekran_acilis_commit_an ON saglik_ekran_acilis (commit, an);
