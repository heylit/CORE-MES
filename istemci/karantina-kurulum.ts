import { beforeEach } from 'vitest';
import { depoYolu, gecerliKarantina, karantinaBul } from '../araclar/karantina.ts';

// Karantinadaki istemci testi (araclar/karantina.ts, 3849 a) koşmadan atlanır; atlanan sayıda ve nedeninde kart görünür.
const satirlar = gecerliKarantina().filter((s) => s.dosya.startsWith('istemci/'));

beforeEach((baglam) => {
  if (satirlar.length === 0) return;
  const satir = karantinaBul(satirlar, depoYolu(baglam.task.file.filepath), baglam.task.name);
  if (satir) baglam.skip(`karantina, kart ${satir.kart}: ${satir.neden}`);
});
