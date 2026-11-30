-- 4001-5 a: teslim şekli seçenekleri Türkçe adıyla, Incoterms kısaltması parantezde. Yalnız hazır şablon hâlâ ilk seçenekleriyle
-- duruyorsa değişir; yöneticinin düzenlediği şablona dokunulmaz. Doldurulmuş formlar yalnız eklemedir ve kendi soru kopyalarını
-- taşır: eski kayıt eski adıyla okunur, düzenlenince yeni adına geçer (istemci kısaltmayı eşler). Değişikliği yapan kişi yoktur
-- (guncelleyen_id boş): denetim kaydı şablonu önceden düzenleyen yöneticiyi yapan gibi göstermez.
UPDATE siparisler_rfq_form_sablonu s
SET icerik = jsonb_set(s.icerik, '{bolumler}', (
      SELECT jsonb_agg(
        CASE WHEN b->>'anahtar' = 'ticari' THEN jsonb_set(b, '{sorular}', (
          SELECT jsonb_agg(
            CASE WHEN q->>'anahtar' = 'teslim-sekli'
              THEN jsonb_set(q, '{secenekler}', '["İşyerinde teslim (EXW)", "Taşıyıcıya teslim (FCA)", "Belirlenen yerde teslim (DAP)", "Gümrük vergisi ödenmiş teslim (DDP)"]'::jsonb)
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
    WHERE b->>'anahtar' = 'ticari' AND q->>'anahtar' = 'teslim-sekli' AND q->'secenekler' = '["EXW", "FCA", "DAP", "DDP"]'::jsonb
  );
