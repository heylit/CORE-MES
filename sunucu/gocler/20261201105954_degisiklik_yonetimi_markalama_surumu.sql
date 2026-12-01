-- 3998-6-2: markalama tanımı da NC programı gibi aynı kimlikle sürümlenir (tanım kimliği aynı, sürüm değişir); ECO öğesi markalama
-- tanımının sürüm geçişini de taşır. NC için izinli olan sürüm sütunları markalama tanımında da dolabilir; olay günlüğünün ilgili listesine markalama eklenir.
-- Yalnız üç kısıt genişler; var olan hiçbir satır değişmez; eski kısıtın kabul ettiği her satırı yenisi de kabul eder.
ALTER TABLE degisiklik_yonetimi_emir_ogesi
  DROP CONSTRAINT degisiklik_yonetimi_emir_ogesi_surum_nc,
  ADD CONSTRAINT degisiklik_yonetimi_emir_ogesi_surum_nc CHECK (
    tur IN ('nc-programi', 'markalama-tanimi') OR (eski_surum IS NULL AND yeni_surum IS NULL)
  ),
  DROP CONSTRAINT degisiklik_yonetimi_emir_ogesi_degisir,
  ADD CONSTRAINT degisiklik_yonetimi_emir_ogesi_degisir CHECK (
    eski_revizyon_id IS DISTINCT FROM yeni_revizyon_id
    OR (tur IN ('nc-programi', 'markalama-tanimi') AND yeni_surum IS NOT NULL AND eski_surum IS DISTINCT FROM yeni_surum)
  );

-- Kayıtsız yürürlük olayı Markalama'dan da gelir (tanım yazımı; roller dağıtılmadan önce kapı geçirir ve günlüğe yazar).
ALTER TABLE degisiklik_yonetimi_olay
  DROP CONSTRAINT degisiklik_yonetimi_olay_ilgili_degeri,
  ADD CONSTRAINT degisiklik_yonetimi_olay_ilgili_degeri CHECK (
    ilgili IN ('uretim-emirleri', 'rota', 'belge-merkezi', 'malzemeler', 'stok', 'plan', 'kalite-merkezi', 'sevkiyat', 'proses', 'markalama')
  );
