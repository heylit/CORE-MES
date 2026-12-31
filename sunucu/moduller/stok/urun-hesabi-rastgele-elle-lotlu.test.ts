// Beklenenler urun-hesabi-rastgele-ortak.test.ts'tedir; dosyalar süre sınırı için ayrıdır.
import { rastgeleUrun } from './urun-hesabi-rastgele-ortak.test.ts';

rastgeleUrun('malzemesi elle verilen, üretim lotu akışında', 'stok_urunhesabi_r8', { elle: true, azaltma: true }, [176, 200], { lotlu: true });
