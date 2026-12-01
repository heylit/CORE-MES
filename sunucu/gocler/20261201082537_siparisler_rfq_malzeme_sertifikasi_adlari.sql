-- 4055 a: malzeme sertifikası seçenekleri EN 10204 belge adıyla, kısaltma parantezde. Yalnız hazır şablon hâlâ ilk seçenekleriyle
-- duruyorsa değişir; yöneticinin düzenlediği şablona ve doldurulmuş formlara dokunulmaz (kayıtlar kendi soru kopyalarını taşır; eski
-- "3.1" cevabını istemci yeni adıyla gösterir). Değişikliği yapan kişi yoktur (guncelleyen_id boş): denetim kaydı şablonu önceden
-- düzenleyen yöneticiyi yapan gibi göstermez.
UPDATE siparisler_rfq_form_sablonu s
SET icerik = jsonb_set(s.icerik, '{bolumler}', (
      SELECT jsonb_agg(
        CASE WHEN b->>'anahtar' = 'teknik' THEN jsonb_set(b, '{sorular}', (
          SELECT jsonb_agg(
            CASE WHEN q->>'anahtar' = 'malzeme-sertifikasi'
              THEN jsonb_set(q, '{secenekler}', '["Gerekmez", "Uygunluk beyanı (2.1)", "Deney raporu (2.2)", "Muayene belgesi (3.1)", "Bağımsız onaylı muayene belgesi (3.2)"]'::jsonb)
              ELSE q END ORDER BY qs)
          FROM jsonb_array_elements(b->'sorular') WITH ORDINALITY AS x (q, qs)))
        ELSE b END ORDER BY bs)
      FROM jsonb_array_elements(s.icerik->'bolumler') WITH ORDINALITY AS y (b, bs))),
    surum = s.surum + 1,
    guncelleme = now(),
    guncelleyen_id = NULL
WHERE s.tur = 'rfq'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(s.icerik->'bolumler') AS b, jsonb_array_elements(b->'sorular') AS q
    WHERE b->>'anahtar' = 'teknik' AND q->>'anahtar' = 'malzeme-sertifikasi' AND q->'secenekler' = '["Gerekmez", "2.1", "2.2", "3.1", "3.2"]'::jsonb
  );
