-- 5563 3b-1b: hatalı parça ve ilk parça kararı da tutma kaydına yazılır; geri alınan hareket parçayı önceki tutanlarıyla geri verir. İzinli değerler
-- genişler, bir sütun boş kalabilir, beş boş sütun eklenir; var olan satır değişmez. Bu tabloları hiçbir ekran, kural ve sınır okumaz (gölge).

-- cek: karar yazılabilsin diye kayıttan geçici çıkarma; kayıt açık kalır, hiçbir hüküm kalkmaz. vazgec: sayım azaltıldı, tutma hiç olmamış sayılır.
ALTER TABLE stok_tutan_olayi DROP CONSTRAINT stok_tutan_olayi_olay,
  ADD CONSTRAINT stok_tutan_olayi_olay CHECK (olay IN ('tut', 'birak', 'cek', 'vazgec', 'kapanis'));
-- olcum: ölçümle ayrılan; lot_reddi: istasyonda reddedilen lot; numune: numune kararı.
ALTER TABLE stok_tutan_olayi DROP CONSTRAINT stok_tutan_olayi_tur,
  ADD CONSTRAINT stok_tutan_olayi_tur CHECK (tur IN ('hatali', 'ilk_parca', 'uygunsuzluk', 'mal_kabul', 'sartli_fason', 'muhendislik', 'olcum', 'lot_reddi', 'numune'));

-- Dilimin yaşı: doğduğu hareketin sırası. Stoktan çıkıp geri dönen dilim, dönüşte sıranın sonuna geçmez.
ALTER TABLE stok_tutan_dilim ADD COLUMN yas bigint;
-- Parçanın üretim emri: aynı yerde iki işin tutulan parçası durunca hareket kendi işininkini götürür.
ALTER TABLE stok_tutan_dilim ADD COLUMN uretim_emri_id int;

-- Giriş hareketi boş satır, hareketin götürdüğü dilimin hareketten önceki hâlidir: hareket geri alınınca parça onunla döner.
ALTER TABLE stok_tutan_tasinan ALTER COLUMN giris_hareket_id DROP NOT NULL, ADD COLUMN yas bigint, ADD COLUMN is_emri_id int, ADD COLUMN uretim_emri_id int;
CREATE INDEX stok_tutan_tasinan_saklanan_idx ON stok_tutan_tasinan (cikis_hareket_id) WHERE giris_hareket_id IS NULL;
