import { ONCULLU } from './sartli-yeniden-hatali-ortak.test.ts';
import { rastgeleKararDizileri } from './sartli-yeniden-rastgele-ortak.test.ts';

rastgeleKararDizileri('onculu', ONCULLU, Array.from({ length: 20 }, (_, i) => i + 1));
