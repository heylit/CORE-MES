-- 4513 D8 (karar a, kart maddesi 2 a): tedarikçi faaliyet alanı firma kategorisidir (Malzemeler kategori ağacı). TL.002'deki 20 alandan
-- ağaçta karşılığı olmayan 17'si hizmet grubu olarak eklenir; Isıl işlem (isil), Kaplama (yuzey) ve Test / Muayene / Laboratuvar
-- (muayene) zaten vardır. Yalnız ekler: aynı anahtarlı satır varsa dokunulmaz. Geri dönüş: Malzeme ayarlarında gizlemek (gizliKategoriler).
INSERT INTO malzeme_kategorisi (tur, kod, ad, kisa_kod, yerlesik, aktif) VALUES
  ('hizmet', 'talasli', 'Talaşlı imalat', 'TLS', true, true),
  ('hizmet', 'kaynakli', 'Kaynaklı imalat', 'KYI', true, true),
  ('hizmet', 'montaj', 'Montaj', 'MNT', true, true),
  ('hizmet', 'elektrik', 'Elektrik / Elektronik', 'ELE', true, true),
  ('hizmet', 'kaucuk-plastik', 'Kauçuk / Plastik imalat', 'KPL', true, true),
  ('hizmet', 'dovme', 'Dövme', 'DVM', true, true),
  ('hizmet', 'kimyasal-uretim', 'Kimyasal madde üretimi', 'KMU', true, true),
  ('hizmet', 'boyama', 'Boyama', 'BYM', true, true),
  ('hizmet', 'presleme', 'Presleme / Form verme', 'PRS', true, true),
  ('hizmet', 'dokum', 'Döküm', 'DKM', true, true),
  ('hizmet', 'yapistirma', 'Yapıştırma', 'YPS', true, true),
  ('hizmet', 'optik', 'Optik', 'OPT', true, true),
  ('hizmet', 'raf-urunu', 'Raf ürünü malzeme', 'RAF', true, true),
  ('hizmet', 'kalibrasyon', 'Kalibrasyon', 'KLB', true, true),
  ('hizmet', 'kesme-erozyon', 'Kesme / Erozyon', 'KSE', true, true),
  ('hizmet', 'takimlama', 'Takımlama', 'TKL', true, true),
  ('hizmet', 'mastar', 'Mastar', 'MST', true, true)
ON CONFLICT (tur, kod) DO NOTHING;
