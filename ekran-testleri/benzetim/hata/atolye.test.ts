import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { ATOLYE_ROLLERI, Atolye, DEPO, OPERATOR, hataKos } from './atolye.ts';
import type { Emir, Istasyon } from './atolye.ts';
import { reddet, sahteKos, tamam } from './sahte-sunucu.ts';
import type { Sahte } from './sahte-sunucu.ts';
import { senaryo } from '../senaryo.ts';

const kos = (is: (a: Atolye) => Promise<void>, t: Sahte = {}) => sahteKos(senaryo({ ad: 'hata-deneme', roller: ATOLYE_ROLLERI, kos: (b) => hataKos(b, is) }), t);
const IS = { id: 7, opNo: 10, ist: { id: 1, kod: 'BNZ-T', makineId: 1 } };

describe('hata atölyesi', () => {
  it('istasyonda duranı adede çevirir; artı ve eksi satır birbirini götürse de eksi satır sayılır', async () => {
    const bakiye = [['6', 25, 61], ['6', 7.5, null], ['6', -7.5, null], ['7', 2.5, null]].map(([ist, kg, statuId]) =>
      ({ konumKod: `IST-${String(ist)}`, partiId: 1, statuId, miktar: String(kg), kaliteDurumu: 'serbest' }));
    let okunan: unknown;
    const s = await kos(async (a) => { okunan = await a.duran(5, 'IST-6'); }, { yanit: () => tamam({ bakiyeler: bakiye }) });
    assert.deepEqual([s.dusen, okunan], [[], { ham: 0, islenmis: 10, eksi: 1 }]);
  });
  it('terminal kaydı 200 dönse de reddedilen satır varsa adım düşer ve senaryo durur', async () => {
    let sonrasi = false;
    const s = await kos(async (a) => { await a.say(IS, 3); sonrasi = true; }, { yanit: () => tamam({ eklenen: 1, reddedilen: [{ ileti: 'Malzeme istasyonda yok.' }] }) });
    assert.match(s.dusen.join(), /^OP 10: \+3 sağlam: 200 .*Malzeme istasyonda yok/);
    assert.equal(sonrasi, false);
  });
  // KURGU T25: yanlış sayı ikinci okumada düzelse de "ara sıra" sayılmaz; yalnız okunamayan sayı yeniden okunur.
  it('ilk okumada yanlış sayı düşer; okuma hatası bir kez yinelenir', async () => {
    const oku = (ilk: () => Promise<{ n: number }>) => { let i = 0; return (): Promise<{ n: number }> => ((i += 1) === 1 ? ilk() : Promise.resolve({ n: 1 })); };
    assert.match((await kos((a) => a.sayilar(DEPO, 'sayı', 'x', { n: 1 }, oku(() => Promise.resolve({ n: 2 }))))).dusen.join(), /^sayı: n 2/);
    const s = await kos((a) => a.sayilar(DEPO, 'sayı', 'x', { n: 1 }, oku(() => Promise.reject(new Error('503')))));
    assert.deepEqual(s.adimlar.map((x) => x.sonuc), ['gecti']);
  });
  it('rota taslağını tarama açmışsa açık taslakla sürer; açık taslak yoksa ret düşer', async () => {
    const IST = [{ id: 1, kod: 'BNZ-T', makineId: 2 }];
    const sunucu = (durum: string): Sahte => ({
      yanit: (c) => (c.yol.endsWith('/taslak-ac') ? reddet(409, 'Bu rotanın açık bir revizyonu var.')
        : /rota\/urunler\/\d+$/.test(c.yol) ? tamam({ revizyonlar: [{ id: 41, durum: 'iptal' }, { id: 42, durum }] }) : undefined),
    });
    let revId = 0;
    const s = await kos(async (a) => { ({ revId } = await a.parca(IST)); }, sunucu('taslak'));
    assert.deepEqual([s.dusen, revId], [[], 42]);
    assert.match((await kos(async (a) => { await a.parca(IST); }, sunucu('yururlukte'))).dusen.join(), /^rota taslağı aç: 409/);
  });
  it('kurulumda düşen adım yarıda bırakır; senaryonun kendi yanlışı yutulmaz', async () => {
    const s = await kos(async (a) => { await a.tamam(DEPO, 'ilk', 'POST', '/api/x', {}); await a.tamam(OPERATOR, 'ikinci', 'GET', '/api/y'); }, { yanit: () => reddet(500, 'x') });
    assert.deepEqual(s.adimlar.map((x) => [x.adim, x.sonuc]), [['ilk', 'dustu']]);
    const y = await kos(() => Promise.reject(new Error('senaryo yanlışı')));
    assert.match(y.dusen.join(), /senaryo yanlışı/);
  });
  // Her günün senaryosunun açtığı yeni tezgâh sayısı.
  const acilan = async (is: (a: Atolye, ist: readonly Istasyon[]) => Promise<void>, t: Sahte = {}, kopya = 1): Promise<number> =>
    (await sahteKos(senaryo({ ad: 'hata-deneme', kopya, roller: ATOLYE_ROLLERI, kos: (b) => hataKos(b, async (a) => { await is(a, await a.istasyonlar(['torna', 'freze'])); }) }), t, 3))
      .cagrilar.filter((c) => c.yol === '/api/makineler').length;
  const isAc = (ist: Istasyon, id = 7) => ({ id, opNo: 10, ist });
  it('temiz biten senaryonun tezgâhı ertesi güne kalır; aynı gün ikinci kez verilmez', async () => {
    assert.equal(await acilan(async (a, [t]) => { await a.baslat({ kart: null } as Emir, isAc(t!)); await a.bitir(isAc(t!)); }), 2);
    assert.equal(await acilan(() => Promise.resolve(), {}, 2), 4);
  });
  it('işi süren, dış sisteme bağlanan ya da yarıda kalan senaryonun tezgâhı kalmaz', async () => {
    const basla = (a: Atolye, ist: Istasyon, id: number) => a.baslat({ kart: null } as Emir, isAc(ist, id));
    assert.equal(await acilan(async (a, [t, f]) => { await basla(a, t!, 7); await basla(a, t!, 8); await a.bitir(isAc(t!, 8)); await basla(a, f!, 9); }), 6);
    assert.equal(await acilan(async (a, ist) => { ist.forEach((x) => { a.tut(x); }); await Promise.resolve(); }), 6);
    assert.equal(await acilan(async (a) => { await a.tamam(DEPO, 'düşen', 'GET', '/api/x'); }, { yanit: (c) => (c.yol === '/api/x' ? reddet(500, 'x') : undefined) }), 6);
  });
  it('ertesi güne kalan tezgâh o gün yalnız bir kopyaya verilir', async () => {
    const verilen: string[] = [];
    await sahteKos(senaryo({ ad: 'hata-deneme', kopya: 2, roller: ATOLYE_ROLLERI, kos: (b) => hataKos(b, async (a) => {
      for (const x of await a.istasyonlar(['torna', 'freze'])) verilen.push(`${String(b.gun)}/${x.kod}`);
    }) }), {}, 2);
    assert.equal(verilen.length, 8);
    assert.equal(new Set(verilen).size, 8);
  });
  it('gece yarısından sonra atölyenin günü tesis günüdür', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T22:30:00Z') });
    const b = { rastgele: { aralik: () => 0 } } as unknown as ConstructorParameters<typeof Atolye>[0];
    assert.equal(new Atolye(b).bugun, '2026-12-24');
  });
});
