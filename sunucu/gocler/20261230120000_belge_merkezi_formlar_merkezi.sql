-- 5680: şirketin form dosyaları da yönetim belgesidir. Yalnız ekler ve gevşetir: iki yeni tür, sürümde Word/Excel/PowerPoint ve PDF'in yanında
-- düzenlenebilir ikinci dosya, kâğıttan alınma izi, sistemde doldurulan formla bağ. Var olan satır ve sürüm tetikleyicisi değişmez.
ALTER TABLE belge_merkezi_yonetim_belgesi
  DROP CONSTRAINT belge_merkezi_yonetim_belgesi_tur,
  ADD CONSTRAINT belge_merkezi_yonetim_belgesi_tur CHECK (tur IN (
    'el-kitabi', 'yonetim-dokumani', 'ana-surec', 'organizasyon-semasi', 'kilavuz', 'prosedur', 'talimat', 'liste', 'plan', 'rapor', 'sablon', 'proses', 'is-akisi',
    'form', 'diger')),
  ADD COLUMN sistem_formu text CONSTRAINT belge_merkezi_yonetim_belgesi_sistem_formu CHECK (btrim(sistem_formu) <> '');
-- Bir sistem formunun yürürlükten kalkmamış tek dosyası olur; kaldırılan belge bağı yenisine bırakır.
CREATE UNIQUE INDEX belge_merkezi_yonetim_belgesi_sistem_formu_tek ON belge_merkezi_yonetim_belgesi (sistem_formu) WHERE kaldirildi IS NULL;

ALTER TABLE belge_merkezi_yonetim_surumu
  -- Listesi önce, dosyası sonra gelen form: dosyasız sürüm yalnız taslakta durur.
  ALTER COLUMN ozet DROP NOT NULL,
  -- Bugüne kadar bağlanan bütün dosyalar PDF'tir.
  ADD COLUMN dosya_turu text NOT NULL DEFAULT 'pdf' CONSTRAINT belge_merkezi_yonetim_surumu_dosya_turu CHECK (dosya_turu IN ('pdf', 'docx', 'xlsx', 'pptx')),
  ADD COLUMN asil_ozet text,
  ADD COLUMN asil_turu text CONSTRAINT belge_merkezi_yonetim_surumu_asil_turu CHECK (asil_turu IN ('docx', 'xlsx', 'pptx')),
  ADD COLUMN kagittan boolean NOT NULL DEFAULT false,
  -- Taslak yeniden gönderilince geri çevirenin nedeni silinir; bu iz onaydan geçene kadar durur ve onaysız yolu kapatır.
  ADD COLUMN geri_cevrilmisti boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT belge_merkezi_yonetim_surumu_dosya_var CHECK (durum = 'taslak' OR ozet IS NOT NULL),
  -- İkinci dosya yalnız PDF'in düzenlenebilir hâlidir.
  ADD CONSTRAINT belge_merkezi_yonetim_surumu_asil_butun CHECK (
    (asil_ozet IS NULL) = (asil_turu IS NULL) AND (asil_ozet IS NULL OR (ozet IS NOT NULL AND asil_ozet <> ozet AND dosya_turu = 'pdf'))),
  ADD CONSTRAINT belge_merkezi_yonetim_surumu_kagittan_yayinda CHECK (NOT kagittan OR durum IN ('yayinda', 'eski')),
  ADD CONSTRAINT belge_merkezi_yonetim_surumu_asil_tek UNIQUE (belge_id, asil_ozet);
