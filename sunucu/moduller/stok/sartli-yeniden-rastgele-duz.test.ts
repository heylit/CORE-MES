import { DUZ } from './sartli-yeniden-hatali-ortak.test.ts';
import { rastgeleKararDizileri } from './sartli-yeniden-rastgele-ortak.test.ts';

rastgeleKararDizileri('duz', DUZ, Array.from({ length: 20 }, (_, i) => i + 1));
