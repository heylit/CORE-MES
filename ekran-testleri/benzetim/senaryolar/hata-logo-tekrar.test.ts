import { strict as assert } from 'node:assert';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import senaryo, { BEKLEME } from './hata-logo-tekrar.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';

const ESKI = process.env['TMIV2_LOGO_KOPRU_ADRESI'];
const ESKI_BEKLEME = { ...BEKLEME };
afterEach(() => {
  if (ESKI === undefined) delete process.env['TMIV2_LOGO_KOPRU_ADRESI']; else process.env['TMIV2_LOGO_KOPRU_ADRESI'] = ESKI;
  Object.assign(BEKLEME, ESKI_BEKLEME);
});

async function bosKapi(): Promise<number> {
  const s = createServer();
  await new Promise<void>((t) => { s.listen(0, '127.0.0.1', t); });
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((t) => { s.close(() => { t(); }); });
  return port;
}

// Sunucunun yaptığını kısaltır: ayar açılınca ve "şimdi al" gelince tur biter; "şimdi al" ilk istekte erken bulunup reddedilir.
async function kos(adetler: readonly number[], ek: { donar?: boolean; yazar?: boolean } = {}): Promise<Awaited<ReturnType<typeof sahteKos>>> {
  const adres = `http://127.0.0.1:${String(await bosKapi())}`;
  process.env['TMIV2_LOGO_KOPRU_ADRESI'] = adres;
  Object.assign(BEKLEME, { arakMs: 2, sureMs: ek.donar === true ? 60 : 5000 });
  let tur = 0;
  return sahteKos(senaryo, { yanit: (c, sira) => {
    if (c.yol.startsWith('/api/logo/ayna?')) return tamam({ sonTur: String(tur) });
    if (c.yol.includes('otomatik-alma/degistir') && c.govde?.['deger'] === true) tur += 1;
    if (c.yol.endsWith('/simdi-al')) {
      if (sira === 1) return reddet(409, 'Son tur az önce yapıldı');
      if (ek.yazar === true) void fetch(`${adres}/api/SalesOrder/AddRich`, { method: 'POST' }).then(() => { tur += 1; });
      else if (ek.donar !== true) tur += 1;
      return tamam({});
    }
    if (c.yol.startsWith('/api/siparisler?firmaId=')) return tamam({ satirlar: adetler.map((n) => ({ kalemler: [{ miktar: String(n) }] })) });
    return undefined;
  } });
}
const kapanan = (s: Awaited<ReturnType<typeof kos>>): number => s.cagrilar.filter((c) => c.yol.includes('/ayarlar/logo.') && c.govde?.['deger'] === false).length;

describe('Y10: Logo siparişi iki kez, geç ve ters sırada', () => {
  it('üç sipariş 20 adetle bir kez açılırsa geçer; iki ayar da kapanır', async () => {
    const s = await kos([10, 6, 4]);
    assert.deepEqual(s.dusen, []);
    assert.equal(kapanan(s), 2);
  });
  it('yinelenen sipariş ikinci kez açılırsa, geç gelen kaçarsa ya da Logo\'ya yazılırsa düşer', async () => {
    assert.match((await kos([10, 6, 4, 4])).dusen.join(), /bir kez açılır: siparis 4, adet 24/);
    assert.match((await kos([10, 4])).dusen.join(), /bir kez açılır: siparis 2, adet 14/);
    assert.match((await kos([10, 6, 4], { yazar: true })).dusen.join(), /yazma [12]/);
  });
  it('tur bitmezse süre dolar, senaryo düşer ve ayarlar yine kapanır', async () => {
    const s = await kos([10, 6, 4], { donar: true });
    assert.match(s.dusen.join(), /süre doldu/);
    assert.equal(kapanan(s), 2);
  });
  it('adres tanımlı değilse hiçbir istek gitmez', async () => {
    delete process.env['TMIV2_LOGO_KOPRU_ADRESI'];
    assert.equal((await sahteKos(senaryo, {})).cagrilar.length, 0);
  });
});
