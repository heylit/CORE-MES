import { strict as assert } from 'node:assert';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import senaryo, { BEKLEME } from './hata-smartes-tekrar.ts';
import { gonderilen, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const ESKI = process.env['TMIV2_SMARTES_ADRESI'];
const ESKI_BEKLEME = { ...BEKLEME };
afterEach(() => {
  if (ESKI === undefined) delete process.env['TMIV2_SMARTES_ADRESI']; else process.env['TMIV2_SMARTES_ADRESI'] = ESKI;
  Object.assign(BEKLEME, ESKI_BEKLEME);
});

async function bosKapi(): Promise<number> {
  const s = createServer();
  await new Promise<void>((t) => { s.listen(0, '127.0.0.1', t); });
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((t) => { s.close(() => { t(); }); });
  return port;
}

// Sunucunun yaptığını kısaltır: emir yayınlanınca iş emrini taklide gönderir, "şimdi oku" gelince okuma kaydını ilerletir.
async function kos(saglam: number, okunur = true): Promise<Awaited<ReturnType<typeof sahteKos>>> {
  const adres = `http://127.0.0.1:${String(await bosKapi())}/Servis.asmx`;
  process.env['TMIV2_SMARTES_ADRESI'] = adres;
  Object.assign(BEKLEME, { arakMs: 2, sureMs: okunur ? 5000 : 60 });
  let istKodu = '', okuma = 0;
  const sunucu: Sahte = {
    is: () => ({ 10: { durum: 'calisiyor', sayim: { saglam, hurda: 0, hatali: 0 } } }),
    bakiye: () => [{ ist: 0, statuId: null, adet: 10 - saglam }, { ist: 0, statuId: 61, adet: saglam }],
    yanit: (c, _, k) => {
      if (c.yol === '/api/oturum') return tamam({ kullanici: { id: 3 } });
      if (c.govde?.['tur'] === 'istasyon') istKodu = String(c.govde['smartesKod']);
      if (c.yol.endsWith('/teslim-al') && gonderilen(k, '/teslim-al') === 1) {
        void fetch(adres, { method: 'POST', body: `<s:Body><WorkOrdersCreateUpdate><WorkOrdersNo>E1-10</WorkOrdersNo><WorkstationCode>${istKodu}</WorkstationCode></WorkOrdersCreateUpdate></s:Body>` });
      }
      if (c.yol.endsWith('/simdi-oku')) { if (okunur) okuma += 1; return tamam({}); }
      if (c.yol === '/api/smartes/yonetim') return tamam({ akislar: [{ anahtar: 'is-emri-durumu', son: { zaman: String(okuma) } }] });
      return undefined;
    },
  };
  return sahteKos(senaryo, sunucu);
}
const ayarlar = (s: Awaited<ReturnType<typeof kos>>): unknown[] => s.cagrilar.filter((c) => c.yol.includes('/ayarlar/smartes.baglanti/')).map((c) => c.govde?.['deger']);

describe('Y10: SmartES satırı iki kez, geç ve ters sırada', () => {
  it('9 bir kez sayılırsa geçer; ayarlar eski hâline döner', async () => {
    const s = await kos(9);
    assert.deepEqual(s.dusen, []);
    assert.deepEqual(ayarlar(s), [true, false]);
  });
  it('yinelenen ya da geç gelen satır yanlış sayılırsa düşer', async () => {
    for (const yanlis of [12, 6, 3]) assert.match((await kos(yanlis)).dusen.join(), /bir kez sayılır: saglam/);
  });
  it('sunucu okumazsa süre dolar, senaryo düşer ve ayarlar yine kapanır', async () => {
    const s = await kos(9, false);
    assert.match(s.dusen.join(), /süre doldu/);
    assert.deepEqual(ayarlar(s), [true, false]);
  });
  it('adres tanımlı değilse hiçbir istek gitmez', async () => {
    delete process.env['TMIV2_SMARTES_ADRESI'];
    assert.equal((await sahteKos(senaryo, {})).cagrilar.length, 0);
  });
});
