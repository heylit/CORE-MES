-- 5356: ekranın kendiliğinden seçtiği ya da önerdiği neden (bakım düğmesi, mola önerisi) numarayla aranıyordu; numara ve ad yöneticinindir.
-- Anahtar değişmez kimliktir, ekrandan düzenlenmez. Karşılığı bulunmayan anahtar boş kalır; o ekran nedensiz devam eder.
ALTER TABLE durus_nedeni
  ADD COLUMN anahtar text,
  ADD CONSTRAINT durus_nedeni_anahtar_degeri CHECK (anahtar IN ('bakim', 'mola', 'ariza', 'takim', 'kalite', 'malzeme')),
  ADD CONSTRAINT durus_nedeni_anahtar_benzersiz UNIQUE (anahtar);

-- Doldurma kişinin düzenlemesi değildir: tabloda değişiklik defteri varsa satır yazılmaz, "son düzenleyen" değişmez.
ALTER TABLE durus_nedeni DISABLE TRIGGER USER;

-- Kurulumdaki numara, adı hâlâ o konuyu söylüyorsa; yoksa 25.11 listesindeki ad. Aktif olan önce gelir.
UPDATE durus_nedeni d SET anahtar = a.anahtar
  FROM (
    SELECT DISTINCT ON (x.anahtar) x.anahtar, n.id
      FROM (VALUES
        ('bakim', 'D-08', 'planli', 'Bakım', '[Bb]akım'),
        ('mola', 'D-09', 'planli', 'Yemek Molası', '[Mm]ola|[Yy]emek'),
        ('ariza', 'D-02', 'plansiz', 'Makine Arızası', '[Aa]rıza'),
        ('takim', 'D-04', 'plansiz', 'Takım Uç Değiştirme-Takım Sökme', '[Tt]akım'),
        ('kalite', 'D-05', 'plansiz', 'Sonraki Operasyon İçin Makine Bekleme(Kalite Onay)', '[Kk]alite'),
        ('malzeme', 'D-01', 'plansiz', 'Malzeme Bekleme (Depodan)', '[Mm]alzeme')
      ) AS x (anahtar, kod, kategori, ad, desen)
      JOIN durus_nedeni n ON n.kategori = x.kategori AND ((n.kod = x.kod AND n.ad ~ x.desen) OR n.ad = x.ad)
     ORDER BY x.anahtar, n.aktif DESC, (n.kod = x.kod) DESC, n.id) a
 WHERE d.id = a.id;

ALTER TABLE durus_nedeni ENABLE TRIGGER USER;
