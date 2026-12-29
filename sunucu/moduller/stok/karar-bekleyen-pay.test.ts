import { describe, test } from 'node:test';
import { emirAyar, hazirlikDevam, hazirlikDurdur, payBaslat, payCalismasiDevral } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

const PARCA = /2 parça kalite kararı bekliyor; karar gelmeden OP \d+ başlamaz/;
describe('5458 bölünmüş iş, ikinci makine ve durmuş hazırlık (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_pay');
  const { o, kim, yolla } = t;
  test('önceden başlamış tekrarda ikinci makine, pay başlatma ve pay devralma durur', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, () => t.makineliBaslat(h.kol, tekrar.id));
    const makine = (await o().sahip.tek<{ m: number }>('SELECT makine_id AS m FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL', [tekrar.id]))!.m;
    await t.reddeder(k, () => t.istek('operator', 'POST', `/adimli-emirler/${h.kol}/is-emirleri/${tekrar.id}/makine-ekle`, { makineId: makine }), PARCA);
    await t.reddeder(k, () => yolla((db) => payBaslat(db, kim('operator'), h.kol, tekrar.id, makine)), PARCA);
    await t.reddeder(k, () => yolla((db) => payCalismasiDevral(db, kim('yonetici'), h.kol, tekrar.id, makine)), PARCA);
  });
  test('önceden başlayıp durmuş hazırlık karardan önce sürmez', async () => {
    const { k, h, tekrar } = await t.kismi();
    const nedenId = (await o().sahip.tek<{ id: number }>('SELECT id FROM durus_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
    await t.eskiden(h, async () => { await yolla((db) => emirAyar(db, kim('operator'), h.kol, undefined, tekrar.id)); await yolla((db) => hazirlikDurdur(db, kim('operator'), h.kol, nedenId, null, undefined, tekrar.id)); });
    await t.reddeder(k, () => yolla((db) => hazirlikDevam(db, kim('operator'), h.kol, undefined, tekrar.id)), PARCA);
  });
});
