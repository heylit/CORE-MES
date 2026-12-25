import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur } from '../test-ortak.tsx';

// 4870 T5a: bildirilen hatalı parça ve çağrının sonucu terminalde. Paket, neden ve adlar uydurmadır.
beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true }); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-03-04T10:00:00+03:00')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); Reflect.deleteProperty(window, 'innerWidth'); });

const paket = {
  id: 'tmi-ie-91', no: 'UE-DENEME-91', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1', target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '',
  files: [], primary: '', plan: [], samp: [], steps: [], tmi: { emirId: 9, isEmriId: 91, hatali: 3, saglam: 3 }, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
};
const hatali = (karar: HataliKarari | null) => ({
  id: 7, uretimEmri: { id: 9, emirNo: 'UE-DENEME-91', parcaNo: 'DN-1', parcaAd: 'Deneme parça' }, isEmri: { id: 91, opNo: 10, ad: 'Torna' }, hedefEmir: { id: 9, emirNo: 'UE-DENEME-91' }, kaliteIsEmriId: 1, reworkIsEmriId: null,
  hurdaNedeni: { id: 1, kod: 'CAPAK', ad: 'Çapak' }, adet: 3, aciklama: null, kisi: { id: 5, ad: 'Deneme Operatör' }, makine: null, zaman: new Date(Date.now() - 1000).toISOString(),
  karar, kararKisi: karar ? { id: 6, ad: 'Deneme Kalite' } : null, kararZamani: karar ? new Date().toISOString() : null, kararNotu: karar ? 'Ölçü kaçık' : null, ncrKimlik: null, arsivde: false,
});
const cagri = () => { const t = Date.now() - 500; return [{ callId: String(t), machine: 'IST-1', team: 'bakim', phase: 'open', at: t }]; };
function ac({ kayitlar = [] as unknown[], calls = [] as unknown[], durum = 200, okur = true } = {}) {
  const hal = { durum, kayitlar, istek: 0 };
  sunucuKur({ ...OPERATOR, istasyon: 'IST-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, ...(okur ? ['terminal.uret' as const] : [])] } }, {
    kayitlar: { calls },
    belgeler: {
      pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
      results: [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } } }],
    },
  });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((adres: string, ayar?: RequestInit) => (adres.includes('/hatali-parcalar?') && ++hal.istek > 0
    ? Promise.resolve(new Response(JSON.stringify(hal.durum === 200 ? { kayitlar: hal.kayitlar } : { hata: { kod: 'yetkisiz', mesaj: 'Yetkisiz' } }), { status: hal.durum, headers: { 'Content-Type': 'application/json' } })) : asil(adres, ayar))));
  arkonAc('/uretim-terminali');
  return hal;
}
const dugme = () => screen.findByRole('button', { name: /^Bildirim/ }, { timeout: 10000 });
const bolum = async () => { fireEvent.click(await dugme()); return within(await screen.findByRole('region', { name: 'Bildirdiklerim' }, { timeout: 5000 })); };
const iletiler = () => [...document.querySelectorAll('.tc-ay1-ileti, [role="status"]')].filter((x) => x.textContent?.includes('Kalite: 3 hatalı parça hurda (Çapak)'));

describe('Bildirdiklerim (4870 T5a)', () => {
  it('hatalının kararı ve çağrının hâli bir listede; karar bir kez söylenir, rozette sayılır, bölüm açılınca okunur ve sayfa yenilenince geri gelmez', async () => {
    ac({ kayitlar: [hatali('hurda')], calls: cagri() });
    await waitFor(() => { expect(iletiler().length).toBeGreaterThan(0); }, { timeout: 10000 });
    expect((await dugme()).textContent).toBe('1Bildirim');
    const b = await bolum();
    const satirlar = await waitFor(() => { const l = b.getAllByRole('listitem'); expect(l).toHaveLength(2); return l.map((x) => x.textContent); }, { timeout: 5000 });
    expect(satirlar[0]).toMatch(/Bakım çağrısı.*İletildi/);
    expect(satirlar[1]).toMatch(/3 hatalı · Çapak.*Hurda.*Yeni.*Deneme Kalite · Ölçü kaçık/);
    await waitFor(async () => { expect((await dugme()).textContent).toBe('Bildirim'); });
    cleanup();
    ac({ kayitlar: [hatali('hurda')], calls: cagri() });
    const b2 = await bolum();
    await waitFor(() => { expect(b2.getAllByRole('listitem')).toHaveLength(2); }, { timeout: 5000 });
    expect(b2.queryByText('Yeni')).toBeNull();
    expect(iletiler()).toHaveLength(0);
  }, 40000);

  it('S4: karar okunmadan sayfa yenilenirse yeniden söylenmez, rozette sayılmaya devam eder', async () => {
    ac({ kayitlar: [hatali('hurda')] });
    await waitFor(() => { expect(iletiler().length).toBeGreaterThan(0); }, { timeout: 10000 });
    cleanup();
    ac({ kayitlar: [hatali('hurda')] });
    await waitFor(async () => { expect((await dugme()).textContent).toBe('1Bildirim'); }, { timeout: 10000 });
    expect(iletiler()).toHaveLength(0);
  }, 40000);

  it('okunamayınca nedenini ve Yenile düğmesini, boşken boş yazısını gösterir', async () => {
    const hal = ac({ durum: 500 });
    const b = await bolum();
    expect((await b.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain('Hatalı parçaların sonucu okunamadı.');
    expect(b.queryByText('Bu işte bildirdiğin bir şey yok.')).toBeNull();
    hal.durum = 200;
    fireEvent.click(b.getByRole('button', { name: 'Yenile' }));
    expect(await b.findByText('Bu işte bildirdiğin bir şey yok.', {}, { timeout: 5000 })).toBeTruthy();
  }, 40000);

  it.each([['yetkisi baştan yoksa istek hiç gitmez', { okur: false }, 0], ['sunucu reddederse', { durum: 403 }, 1]] as const)('hatalı parçayı görme %s: nedeni yazar, çağrılar kalır', async (_ad, ayar, enAz) => {
    const hal = ac({ ...ayar, calls: cagri() });
    const b = await bolum();
    expect(await b.findByText('Hatalı parçaların sonucunu görme yetkin yok.', {}, { timeout: 5000 })).toBeTruthy();
    expect((await b.findByRole('listitem', {}, { timeout: 5000 })).textContent).toContain('Bakım çağrısı');
    expect(b.queryByRole('alert')).toBeNull();
    if (enAz === 0) expect(hal.istek).toBe(0); else expect(hal.istek).toBeGreaterThan(0);
  }, 40000);
});
