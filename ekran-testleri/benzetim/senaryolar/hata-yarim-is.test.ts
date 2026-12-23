import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-yarim-is.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

// İkinci başlatma, ilk operatör bırakmadan gelir; doğru sunucu onu kimin çalıştığını söyleyerek reddeder.
const sunucu = (ileti: string | null, ek: Partial<Sahte> = {}): Sahte => ({
  yuruyen: true, ...ek,
  yanit: (c, _, k) => (ileti !== null && c.yol.endsWith('/events/ekle') && JSON.stringify(c.govde).includes('"running"') && gonderilen(k, '"running"') === 2
    ? tamam({ eklenen: 0, reddedilen: [{ ileti }] }) : undefined),
});
const RET = 'Bu iş makinede Örnek Bir adına çalışıyor.';

describe('Y5: yarım bırakılan iş', () => {
  it('ret verilir, bırakılınca ikinci operatör 4ten sürdürürse geçer', async () => { assert.deepEqual((await sahteKos(senaryo, sunucu(RET))).dusen, []); });
  it('başkasının işi başlatılırsa ya da ret kimin çalıştığını söylemezse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu(null))).dusen.join(), /^bırakılmamış işi başlatmayı dener/);
    assert.match((await sahteKos(senaryo, sunucu('İş zaten çalışıyor.'))).dusen.join(), /^bırakılmamış işi başlatmayı dener/);
  });
  it('ikinci operatör sıfırdan başlarsa düşer', async () => {
    const s = await sahteKos(senaryo, sunucu(RET, { is: (k): Record<number, Record<string, unknown>> => (gonderilen(k, '"done"') > 0 ? { 10: { sayim: { saglam: 6, hurda: 0, hatali: 0 } } } : {}) }));
    assert.match(s.dusen.join(), /iki vardiyanın toplamı 10, malzeme bir kez: saglam 6/);
  });
});
