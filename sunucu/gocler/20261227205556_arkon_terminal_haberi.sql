-- Terminalden en son ne zaman haber geldi (kart 5338): açık işi olan istasyonun terminali susunca Canlı ekranda yazar. Yeni boş tablo;
-- cihaz başına tek satır, üstüne yazılır, geçmişi tutulmaz. Kişi, oturum ve ağ adresi yoktur; saat beş dakikaya yuvarlanır ki oturum
-- nabzının saatiyle eşleştirilip kişi istasyona bağlanamasın.
CREATE TABLE arkon_terminal_haberi (
  cihaz text PRIMARY KEY CONSTRAINT arkon_terminal_haberi_cihaz_bicimi CHECK (cihaz ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  son_gorulme timestamptz NOT NULL CONSTRAINT arkon_terminal_haberi_yuvarlak CHECK (extract(epoch FROM son_gorulme)::numeric % 300 = 0)
);
