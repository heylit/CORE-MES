// Beklenenler urun-hesabi-rastgele-ortak.test.ts'tedir; dosyalar süre sınırı için ayrıdır.
import { rastgeleUrun } from './urun-hesabi-rastgele-ortak.test.ts';

rastgeleUrun('hurdalı, üretim lotu akışında', 'stok_urunhesabi_r6', { hurda: true }, [526, 550], { lotlu: true });
