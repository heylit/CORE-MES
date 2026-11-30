-- 3902: RFQ formları. RFQ gereksinimleri, ön teknik kontrol soruları ve GO/NO-GO kriterleri Sistem Ayarları > Formlar'daki şablondan
-- doldurulur (3902 madde 3 a: yalnız yönetici düzenler; madde 4 a: bölümler sabit, soru, kriter ve ağırlık düzenlenir).
-- Yalnız ekleme: iki yeni tablo ve RFQ kalemine boş olabilen iki sütun; var olan satır değişmez.

-- Form türü başına tek şablon; içeriğin biçimini uygulama sözleşmesi denetler (paylasilan/sozlesme/siparisler-rfq-formu.ts).
CREATE TABLE siparisler_rfq_form_sablonu (
  tur text PRIMARY KEY CONSTRAINT siparisler_rfq_form_sablonu_tur CHECK (tur IN ('rfq', 'on-teknik', 'go-no-go')),
  icerik jsonb NOT NULL CONSTRAINT siparisler_rfq_form_sablonu_icerik CHECK (jsonb_typeof(icerik) = 'object'),
  guncelleyen_id int CONSTRAINT siparisler_rfq_form_sablonu_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT siparisler_rfq_form_sablonu_surum CHECK (surum >= 1)
);
CREATE TRIGGER siparisler_rfq_form_sablonu_degisiklik AFTER INSERT OR UPDATE OR DELETE ON siparisler_rfq_form_sablonu
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('tur', 'surum', 'guncelleyen_id', 'guncelleme');

-- Her kaydediş yeni satırdır; RFQ'nun formu türünün son satırıdır. Soru metinleri satırda kopyalıdır: şablon sonra değişse de
-- doldurulan form o günkü sorularıyla okunur (madde 7: kayıt hangi şablon sürümüyle doldurulduysa onu tutar).
CREATE TABLE siparisler_rfq_form_kaydi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rfq_id int NOT NULL CONSTRAINT siparisler_rfq_form_kaydi_rfq REFERENCES siparisler_rfq (id),
  tur text NOT NULL CONSTRAINT siparisler_rfq_form_kaydi_tur CHECK (tur IN ('rfq', 'on-teknik', 'go-no-go')),
  sablon_surum int NOT NULL CONSTRAINT siparisler_rfq_form_kaydi_sablon_surum CHECK (sablon_surum >= 1),
  icerik jsonb NOT NULL CONSTRAINT siparisler_rfq_form_kaydi_icerik CHECK (jsonb_typeof(icerik) = 'object'),
  yazan_id int NOT NULL CONSTRAINT siparisler_rfq_form_kaydi_yazan REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX siparisler_rfq_form_kaydi_son ON siparisler_rfq_form_kaydi (rfq_id, tur, id DESC);
CREATE TRIGGER siparisler_rfq_form_kaydi_yalniz_ekleme BEFORE UPDATE OR DELETE ON siparisler_rfq_form_kaydi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();

-- Müşterinin yıllık ihtiyacı ve parti (sipariş başına) miktarı; teklif fiyatı ve hazırlık payı bunlara bağlıdır. Bilinmiyorsa boş.
ALTER TABLE siparisler_rfq_kalemi
  ADD COLUMN yillik_adet numeric(14,3) CONSTRAINT siparisler_rfq_kalemi_yillik_adet CHECK (yillik_adet > 0),
  ADD COLUMN parti_miktari numeric(14,3) CONSTRAINT siparisler_rfq_kalemi_parti_miktari CHECK (parti_miktari > 0);

-- Hazır şablonlar (talaşlı imalat için başlangıç soruları); Sistem Ayarları > Formlar'da değiştirilir.
INSERT INTO siparisler_rfq_form_sablonu (tur, icerik) VALUES
  ('rfq', jsonb_build_object('esik', NULL, 'bolumler', jsonb_build_array(
    jsonb_build_object('anahtar', 'ticari', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'teslim-sekli', 'metin', 'Teslim şekli', 'ipucu', NULL, 'tip', 'secim', 'secenekler', jsonb_build_array('EXW', 'FCA', 'DAP', 'DDP'), 'agirlik', NULL),
      jsonb_build_object('anahtar', 'odeme', 'metin', 'Ödeme şartı', 'ipucu', 'Örnek: 60 gün', 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'cerceve', 'metin', 'Çerçeve anlaşma ya da yıllık sipariş', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'fiyat-gecerlilik', 'metin', 'İstenen fiyat geçerliliği', 'ipucu', 'Örnek: 12 ay', 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'teknik', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'malzeme-sertifikasi', 'metin', 'Malzeme sertifikası', 'ipucu', 'EN 10204', 'tip', 'secim', 'secenekler', jsonb_build_array('Gerekmez', '2.1', '2.2', '3.1', '3.2'), 'agirlik', NULL),
      jsonb_build_object('anahtar', 'genel-tolerans', 'metin', 'Genel tolerans', 'ipucu', NULL, 'tip', 'secim', 'secenekler', jsonb_build_array('ISO 2768-f', 'ISO 2768-m', 'ISO 2768-c', 'Çizime göre'), 'agirlik', NULL),
      jsonb_build_object('anahtar', 'yuzey-islemi', 'metin', 'Yüzey işlemi ya da kaplama', 'ipucu', 'Örnek: eloksal, çinko nikel', 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'isil-islem', 'metin', 'Isıl işlem isteniyor', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'cizim-revizyonu', 'metin', 'Çizim revizyonu', 'ipucu', NULL, 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'kalite', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'ilk-numune', 'metin', 'İlk numune', 'ipucu', NULL, 'tip', 'secim', 'secenekler', jsonb_build_array('Gerekmez', 'İlk numune raporu (FAI)', 'PPAP seviye 1', 'PPAP seviye 2', 'PPAP seviye 3'), 'agirlik', NULL),
      jsonb_build_object('anahtar', 'olcum-raporu', 'metin', 'Her sevkiyatta ölçüm raporu', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'izlenebilirlik', 'metin', 'Lot ya da seri izlenebilirliği', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'ozel-karakteristik', 'metin', 'Özel karakteristik (CC/SC) var', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'lojistik', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'ambalaj', 'metin', 'Ambalaj şartı', 'ipucu', NULL, 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'musteri-etiketi', 'metin', 'Müşteri etiketi isteniyor', 'ipucu', NULL, 'tip', 'evet-hayir', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'teslim-yeri', 'metin', 'Teslim yeri', 'ipucu', NULL, 'tip', 'metin', 'secenekler', '[]'::jsonb, 'agirlik', NULL)))))),
  ('on-teknik', jsonb_build_object('esik', NULL, 'bolumler', jsonb_build_array(
    jsonb_build_object('anahtar', 'geometri', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'en-dar-tolerans', 'metin', 'En dar tolerans tezgah kabiliyetinde mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'yuzey-puruzlulugu', 'metin', 'Yüzey pürüzlülüğü (Ra) sağlanır mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'geometrik-tolerans', 'metin', 'Geometrik toleranslar ölçülebilir mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'tezgah', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'tezgah-uygun', 'metin', 'Uygun tezgah var mı (eksen, kurs, devir)?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'kapasite', 'metin', 'İstenen termin için kapasite var mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'baglama', 'metin', 'Mevcut bağlama ile işlenebilir mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'malzeme', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'malzeme-temini', 'metin', 'Malzeme termin içinde temin edilir mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'sertifika', 'metin', 'İstenen sertifika tedarikçiden alınır mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'fason', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'kaplama', 'metin', 'Kaplama ya da yüzey işlemi fasonu var mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'isil-islem', 'metin', 'Isıl işlem fasonu var mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'kalite', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'olcum-cihazi', 'metin', 'Ölçüm cihazı ve fikstürü yeterli mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'ilk-numune', 'metin', 'İlk numune ya da PPAP isteri karşılanır mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL))),
    jsonb_build_object('anahtar', 'takim', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'ozel-takim', 'metin', 'Özel takım gerekiyorsa temin edilir mi?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL),
      jsonb_build_object('anahtar', 'cam-programi', 'metin', 'CAM programı mevcut yöntemle yazılır mı?', 'ipucu', NULL, 'tip', 'durum', 'secenekler', '[]'::jsonb, 'agirlik', NULL)))))),
  ('go-no-go', jsonb_build_object('esik', '3.5', 'bolumler', jsonb_build_array(
    jsonb_build_object('anahtar', 'stratejik', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'musteri-onemi', 'metin', 'Müşterinin stratejik önemi', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 3),
      jsonb_build_object('anahtar', 'urun-uyumu', 'metin', 'Ürün gamımıza uyumu', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2))),
    jsonb_build_object('anahtar', 'teknik', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'teknik-yeterlilik', 'metin', 'Teknik yeterlilik (ön teknik sonucu)', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 3),
      jsonb_build_object('anahtar', 'kapasite', 'metin', 'Kapasite uygunluğu', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2))),
    jsonb_build_object('anahtar', 'ticari', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'hacim', 'metin', 'Yıllık hacim ve süreklilik', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2),
      jsonb_build_object('anahtar', 'karlilik', 'metin', 'Beklenen kârlılık', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 3),
      jsonb_build_object('anahtar', 'odeme', 'metin', 'Ödeme güvenilirliği', 'ipucu', NULL, 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2))),
    jsonb_build_object('anahtar', 'risk', 'sorular', jsonb_build_array(
      jsonb_build_object('anahtar', 'termin-riski', 'metin', 'Termin riski', 'ipucu', '5 = düşük risk', 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2),
      jsonb_build_object('anahtar', 'kalite-riski', 'metin', 'Kalite ya da ret riski', 'ipucu', '5 = düşük risk', 'tip', 'puan', 'secenekler', '[]'::jsonb, 'agirlik', 2))))));
