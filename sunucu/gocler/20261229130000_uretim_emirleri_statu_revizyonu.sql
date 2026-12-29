-- Rota açık emre yeniden uygulanınca sayılmış parça eski revizyonun hâlinde kalır; adım o revizyonu taşır. Boş: emrin kendi revizyonu.
ALTER TABLE uretim_emirleri_is_emri
  ADD COLUMN statu_revizyonu_id int CONSTRAINT uretim_emirleri_is_emri_statu_revizyonu REFERENCES rota_revizyonu (id);

-- Açık emirde parçası yalnız eski revizyonun hâlinde duran adım bir kez doldurulur; stok satırı değişmez. Ölçü net giriştir: sayımı azaltılmış
-- adım da bulunur. İki hâle bölünmüş adımda tek doğru revizyon yoktur, dokunulmaz. SmartES'in yönettiği emri yalnız kendi senkronu yazar.
-- Bekleyen adımda emrin kendi sayımı yoktur; ileride çalışıp katılmış kolun aynı operasyonda bıraktığı parçaya bakılır.
WITH RECURSIVE acik AS (
  SELECT u.id, u.kaynak_rota_revizyonu_id AS kaynak FROM uretim_emri u
   WHERE u.durum NOT IN ('bitti', 'iptal') AND NOT u.arsiv AND u.acilis_kaynagi IS DISTINCT FROM 'smartes' AND u.kaynak_rota_revizyonu_id IS NOT NULL
), kol AS (
  SELECT a.id AS ana_id, e.id FROM acik a JOIN uretim_emri e ON e.birlestigi_emir_id = a.id
  UNION SELECT k.ana_id, e.id FROM uretim_emri e JOIN kol k ON e.birlestigi_emir_id = k.id
), yazan AS (
  SELECT id AS ana_id, id, false AS koldan FROM acik UNION ALL SELECT ana_id, id, true FROM kol
)
UPDATE uretim_emirleri_is_emri i SET statu_revizyonu_id = x.revizyon
  FROM (
    SELECT n.id, min(n.revizyon) AS revizyon FROM (
      SELECT i.id, a.kaynak, s.rota_revizyonu_id AS revizyon, sum(y.yon * h.miktar) AS net
        FROM uretim_emirleri_is_emri i
        JOIN acik a ON a.id = i.uretim_emri_id
        JOIN yazan z ON z.ana_id = a.id AND z.koldan = (i.durum = 'bekliyor')
        JOIN stok_hareketi h ON h.uretim_emri_id = z.id
        CROSS JOIN LATERAL (VALUES (h.hedef_statu_id, 1), (h.kaynak_statu_id, -1)) AS y (statu_id, yon)
        JOIN recete_rota_statu s ON s.id = y.statu_id AND s.operasyon_id = i.operasyon_id
       WHERE i.operasyon_id IS NOT NULL
       GROUP BY i.id, a.kaynak, s.rota_revizyonu_id) n
     WHERE n.net > 0 GROUP BY n.id, n.kaynak
    HAVING count(*) = 1 AND min(n.revizyon) <> n.kaynak) x
 WHERE x.id = i.id;
