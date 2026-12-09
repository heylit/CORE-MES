-- 4247 (karar 06.12 18:06Z a): grup fişi Logo'da grubun numarasıyla açılır; fatura okuması o numarayla gider. Grubun sayı kimliği
-- sipariş kimlikleriyle çakışır, bu yüzden logo_siparis_no'dan ayrı tablodur. Yalnız yeni boş tablo; var olan satır değişmez.
CREATE TABLE logo_siparis_grubu_no (
  belge_no int PRIMARY KEY CONSTRAINT logo_siparis_grubu_no_belge CHECK (belge_no > 0),
  siparis_no text NOT NULL CONSTRAINT logo_siparis_grubu_no_no CHECK (btrim(siparis_no) <> '' AND length(siparis_no) <= 64),
  olusma timestamptz NOT NULL DEFAULT now()
);
