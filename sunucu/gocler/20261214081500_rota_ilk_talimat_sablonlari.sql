-- 4472: her operasyon tipine emre gelen ilk talimat şablonları. Göç yalnız ekler ve boş alanı doldurur: aynı kodlu şablon varsa
-- satırı ve maddeleri değişmez; tipi seçilmiş şablona ya da emre gelen şablonu olan tipe dokunulmaz. İkinci kez koşsa bir şey değişmez.
-- Maddeler örnektir (genel atölye bilgisi; ürün, müşteri ve şirket bilgisi yok); kalite ekranda düzenler.

-- Var olan dört şablon, tipi boşsa ve tipin emre gelen şablonu yoksa tipe bağlanır ve emre gelir.
WITH bag (kod, tip) AS (VALUES ('TS-CNC', 'FRZ'), ('TS-TES', 'CPK'), ('TS-CMM', 'KMM'), ('TS-MRK', 'LMK'))
UPDATE rota_talimat_sablonu s
   SET operasyon_tipi_id = t.id, emre_gelir = true, surum = s.surum + 1
  FROM bag b JOIN istasyonlar_operasyon_tipi t ON t.kod = b.tip
 WHERE s.kod = b.kod AND s.aktif AND s.operasyon_tipi_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM rota_talimat_sablonu e WHERE e.emre_gelir AND e.operasyon_tipi_id = t.id);

-- Beş yeni şablon. Tip yoksa şablon tipsiz eklenir (emre gelmez); tipin emre gelen şablonu varsa bağlanır ama emre gelmez.
WITH yeni (kod, ad, tip) AS (VALUES
  ('TS-GKK', 'Giriş kalite kontrol', 'GKK'),
  ('TS-GM', 'Görsel muayene', 'GM'),
  ('TS-MM', 'MM muayenesi', 'MM'),
  ('TS-SKK', 'Son kalite kontrol', 'SKK'),
  ('TS-SVK', 'Sevkiyat paketleme', 'PKT')
), eklenen AS (
  INSERT INTO rota_talimat_sablonu (kod, ad, operasyon_tipi_id, emre_gelir)
  SELECT y.kod, y.ad, t.id,
         t.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rota_talimat_sablonu e WHERE e.emre_gelir AND e.operasyon_tipi_id = t.id)
    FROM yeni y LEFT JOIN istasyonlar_operasyon_tipi t ON t.kod = y.tip
  ON CONFLICT (kod) DO NOTHING
  RETURNING id, kod
)
INSERT INTO rota_talimat_sablon_adimi (sablon_id, sira, baslik, metin, kontrol_turu, kontrol_ayari, zorunlu, asama)
SELECT e.id, m.sira, m.baslik, m.metin, m.kontrol_turu, m.kontrol_ayari::jsonb, m.zorunlu, m.asama FROM (VALUES
  ('TS-GKK', 1, 'İrsaliye ve sertifikayı siparişle karşılaştır', 'Malzeme cinsi, ölçü ve adet satın alma siparişindekiyle aynı olmalı. Sertifika yoksa kabul etme.', 'onay', '{}', true, 'hazirlik'),
  ('TS-GKK', 2, 'Örnek parçada kritik ölçüyü ölç', 'Örnek sayısı ve ölçü giriş kontrol planından.', 'olcum', '{"ad":"Kritik ölçü","alt":null,"ust":null,"birim":"mm"}', true, 'uretim'),
  ('TS-GM', 1, 'Işığı ve yüzeyi hazırla', 'Yüzey temiz ve kuru olmalı; ışık yetersizse muayeneye başlama.', 'onay', '{}', true, 'hazirlik'),
  ('TS-GM', 2, 'Çizik, ezik ve çapak var mı bak', 'Uygunsuz parçayı ayır ve fotoğrafla.', 'secim', '{"secenekler":["Uygun","Uygunsuz, ayrıldı"]}', true, 'uretim'),
  ('TS-MM', 1, 'Ölçüm aletinin kalibrasyon etiketini kontrol et', 'Etiketin süresi geçmişse aleti kullanma, kaliteye bildir.', 'onay', '{}', true, 'hazirlik'),
  ('TS-MM', 2, 'Uygunsuz parçayı ayır ve fotoğrafla', 'Uygunsuz parça kırmızı kasaya konur.', 'foto', '{"aciklama":"Uygunsuz parça"}', false, 'bitis'),
  ('TS-SKK', 1, 'Önceki operasyonların bittiğini kontrol et', 'Rotadaki adımlar bitmiş ve ilk parça onayı alınmış olmalı.', 'onay', '{}', true, 'hazirlik'),
  ('TS-SKK', 2, 'Son ölçüyü kontrol planına göre ölç', 'Sınır dışı parça sevk edilmez.', 'olcum', '{"ad":"Son ölçü","alt":null,"ust":null,"birim":"mm"}', true, 'uretim'),
  ('TS-SVK', 1, 'Parçaları temizle ve koru', 'Talaş ve yağı al; şartname istiyorsa pas önleyici uygula.', 'onay', '{}', true, 'uretim'),
  ('TS-SVK', 2, 'Adet say, etiketle ve kutuyu fotoğrafla', 'İş emri numarası etikette görünmeli.', 'foto', '{"aciklama":"Etiketli kutu"}', true, 'bitis')
) AS m (kod, sira, baslik, metin, kontrol_turu, kontrol_ayari, zorunlu, asama) JOIN eklenen e ON e.kod = m.kod;
