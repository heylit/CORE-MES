-- Onaylı olmayan ya da değerlendirmesi olmayan tedarikçiye sipariş engellenmez, gerekçe ister (2461-3.6 a siparişe taşındı). Gerekçe, yazan
-- kişi, zaman ve o günkü değerlendirme durumu denetim kaydıdır: değişmez, silinmez, sipariş düzenlemeye açılıp kalksa da kalır. Yalnız ekleyen göç.
CREATE TABLE satin_alma_onaysiz_tedarikci_gerekcesi (
  -- Siparişin kimliği (satin_alma_siparis.id yeniden verilmez); sipariş kalkabildiği için yabancı anahtar değildir.
  siparis_id int PRIMARY KEY,
  siparis_no text,
  talep_id uuid NOT NULL CONSTRAINT satin_alma_onaysiz_tedarikci_gerekcesi_talep REFERENCES satin_alma_talep (id) ON DELETE RESTRICT,
  firma_id int NOT NULL CONSTRAINT satin_alma_onaysiz_tedarikci_gerekcesi_firma REFERENCES musteri_tedarikci_firma (id) ON DELETE RESTRICT,
  -- 'kayit_yok': tedarikçinin değerlendirmesi yoktu (teklif isteğindeki seçim iziyle aynı değer).
  durum text NOT NULL CONSTRAINT satin_alma_onaysiz_tedarikci_gerekcesi_durum CHECK (durum IN ('kayit_yok', 'aday', 'onay_bekliyor', 'sartli_onayli')),
  gerekce text NOT NULL CONSTRAINT satin_alma_onaysiz_tedarikci_gerekcesi_dolu CHECK (btrim(gerekce) <> '' AND length(gerekce) <= 500),
  kisi_id int NOT NULL CONSTRAINT satin_alma_onaysiz_tedarikci_gerekcesi_kisi REFERENCES kisi (id) ON DELETE RESTRICT,
  -- Gerekçenin yazıldığı an: onaya düşen siparişte önerinin zamanı, sipariş kaydının değil.
  zaman timestamptz NOT NULL
);
CREATE INDEX satin_alma_onaysiz_tedarikci_gerekcesi_talep ON satin_alma_onaysiz_tedarikci_gerekcesi (talep_id);
CREATE TRIGGER satin_alma_onaysiz_tedarikci_gerekcesi_degismez BEFORE UPDATE OR DELETE ON satin_alma_onaysiz_tedarikci_gerekcesi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER satin_alma_onaysiz_tedarikci_gerekcesi_bosaltilmaz BEFORE TRUNCATE ON satin_alma_onaysiz_tedarikci_gerekcesi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
