// Beklenenler urun-hesabi-rastgele-ortak.test.ts'tedir; dosyalar süre sınırı için ayrıdır.
import { rastgeleUrun } from './urun-hesabi-rastgele-ortak.test.ts';

rastgeleUrun('azaltmalı, üretim lotu akışında', 'stok_urunhesabi_r4', { azaltma: true }, [76, 100], { lotlu: true });
