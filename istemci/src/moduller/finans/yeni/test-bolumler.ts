// Bölümler tembel yüklenir ve açılan bölümden sonra ötekiler arka planda istenir (sekmeler.ts hepsiniYukle). Testte iki sorun çıkar:
// yükleme süresi ilk testin beklemesine girer, yüklü makinede test düşer; önceki testin başlattığı yükleme sürerken aynı modül yeniden
// istenirse vitest modül yükleyicisi yarım modül döndürür (tarayıcıda olmaz). Durağan ithal ikisini de önler: hiçbir süre sınırına girmez.
import 'chart.js/auto';
import '../malzeme-maliyet/MalzemeMaliyet.tsx';
import '../saatlik-maliyet/SaatlikMaliyet.tsx';
import './ana/index.tsx';
import './ayarlar/index.tsx';
import './cekler/index.tsx';
import './firmalar/index.tsx';
import './genel-gider.tsx';
import './kayitlar/index.tsx';
import './logo-uyum/index.tsx';
import './onaylar/index.tsx';
import './plan/index.tsx';
import './raporlar/index.tsx';
