// Beklenenler urun-hesabi-rastgele-ortak.test.ts'tedir; dosyalar süre sınırı için ayrıdır.
import { rastgeleUrun } from './urun-hesabi-rastgele-ortak.test.ts';

rastgeleUrun('sayım ve karar, üretim lotu akışında', 'stok_urunhesabi_r2', {}, [26, 50], { lotlu: true });
