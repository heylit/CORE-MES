-- 4513 (Risk D4 bilgi 1): firma başına tek açık muafiyet önerisi uygulamada denetlenir ama durum satırı olmayan firmada kilit yoktur;
-- aynı anda iki öneri ikisi de girerdi. Kısıt kuralı veritabanında tutar (ikinci öneri 23505, uçta 409). Tablo 4513 D1'de yeni, veri yok.
CREATE UNIQUE INDEX kalite_merkezi_td_muafiyet_tek_acik ON kalite_merkezi_td_muafiyet (firma_id) WHERE asama = 'oneri';
