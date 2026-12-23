import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { depoModulu } from '../veri/depo.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';

// 4876: çağrı penceresindeki hazır mesaj sunucuya gider ve hâli yanında yazar; gitmeyen mesaj gitmiş görünmez. Paket ve adlar uydurmadır.

beforeEach(() => { Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true }); });
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

// Açık çağrı cihazdaki kayıttan geri gelir; her deneme kendi istasyonundadır.
let no = 0;
const paket = (machine: string) => ({
  id: `ie-${machine}`, no: 'UE-DENEME-79', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine,
  target: 5, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
});
const tesis = (id: string) => ({ wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id, name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] });
type Hal = 'acik' | 'kopuk' | 'ret' | 'bozuk';
interface Satir { cid: string; phase: string; callId: string; team: string; note?: string; sessiz?: boolean }

// mesaj: çağrının mesaj kaydına verilecek cevap; çağrının açılışı her hâlde yazılır.
async function cagriAc(mesaj: { hal: Hal }): Promise<{ satirlar: Satir[]; pencere: HTMLElement }> {
  const istasyon = `CI-${String((no += 1))}`;
  const p = paket(istasyon);
  const kisi: Deneme = { ...OPERATOR, istasyon };
  sunucuKur(kisi, { belgeler: { pkgs: [{ kimlik: p.id, surum: 1, govde: p }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis(istasyon) } }] } });
  const asil = globalThis.fetch;
  const satirlar: Satir[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!String(adres).endsWith('/arkon/kayitlar/calls/ekle')) return asil(adres, istek);
    const s = (JSON.parse(String(istek?.body)) as { satirlar: Satir[] }).satirlar[0]!;
    if (s.phase === 'msg' && mesaj.hal === 'kopuk') throw new TypeError('Failed to fetch');
    satirlar.push(s);
    if (s.phase === 'msg' && mesaj.hal === 'ret') return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'Çağrı kapanmış, mesaj gönderilmedi.' }), { status: 409 });
    if (s.phase === 'msg' && mesaj.hal === 'bozuk') return new Response(JSON.stringify({ kod: 'IC_HATA', mesaj: 'x' }), { status: 500 });
    return new Response(JSON.stringify({ eklenen: 1 }), { status: 200 });
  });
  arkonAc('/uretim-terminali');
  // Açılışta ekran yeniden kurulursa pencere kapanır; açık kalana kadar basılır.
  const secim = await waitFor(() => {
    const d = screen.queryByRole('dialog', { name: 'Kimi çağıralım?' });
    if (!d) fireEvent.click(screen.getByRole('button', { name: 'Çağır' }));
    expect(d).not.toBeNull();
    return d!;
  }, { timeout: 10000 });
  fireEvent.click(within(secim).getByRole('button', { name: /^Bakım/ }));
  await waitFor(() => { expect(satirlar.map((s) => s.phase)).toEqual(['open']); }, { timeout: 5000 });
  fireEvent.click(await waitFor(() => { const d = document.querySelector<HTMLElement>('.tc-ay1-cagri-cip'); expect(d).not.toBeNull(); return d!; }, { timeout: 5000 }));
  const dugme = await screen.findByRole('button', { name: 'Acil · makine durdu' }, { timeout: 5000 });
  return { satirlar, pencere: dugme.closest<HTMLElement>('[role=dialog]')! };
}
const balon = (pencere: HTMLElement) => pencere.querySelector<HTMLElement>('.tc-ay1-balon[data-kimden=me]');
const bas = (pencere: HTMLElement, ad: string) => fireEvent.click(within(pencere).getByRole('button', { name: ad }));

describe('4876 çağrı mesajı', () => {
  it('mesaj çağrının kimliğiyle sunucuya yazılır, kabul edilince Gönderildi olur; bilgi mesajı sessiz işaretlidir', async () => {
    const { satirlar, pencere } = await cagriAc({ hal: 'acik' });
    bas(pencere, 'Acil · makine durdu');
    expect(balon(pencere)?.textContent).toMatch(/Gönderiliyor/);
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Gönderildi/); }, { timeout: 5000 });
    expect(satirlar[1]).toMatchObject({ phase: 'msg', team: 'bakim', note: 'Acil · makine durdu', callId: satirlar[0]!.callId });
    expect(satirlar[1]!.sessiz).toBeUndefined();
    bas(pencere, 'Tamam, bekliyorum');
    await waitFor(() => { expect(satirlar).toHaveLength(3); }, { timeout: 5000 });
    expect(satirlar[2]!.sessiz).toBe(true);
    expect(satirlar[2]!.cid).not.toBe(satirlar[1]!.cid);
  }, 40000);

  it('sunucu reddederse Gönderilemedi ve nedeni yazar; Yeniden gönder aynı kayıtla dener', async () => {
    const mesaj: { hal: Hal } = { hal: 'ret' };
    const { satirlar, pencere } = await cagriAc(mesaj);
    bas(pencere, 'Acil · makine durdu');
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Gönderilemedi · .*Çağrı kapanmış/); }, { timeout: 5000 });
    mesaj.hal = 'acik';
    bas(pencere, 'Yeniden gönder');
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Gönderildi/); }, { timeout: 5000 });
    expect(satirlar[2]!.cid).toBe(satirlar[1]!.cid);
    expect(within(pencere).queryByRole('button', { name: 'Yeniden gönder' })).toBeNull();
  }, 40000);

  it.each<Hal>(['kopuk', 'bozuk'])('%s: mesaj gitmiş görünmez, bağlantı gelince kendiliğinden gider', async (hal) => {
    const mesaj: { hal: Hal } = { hal };
    const { satirlar, pencere } = await cagriAc(mesaj);
    bas(pencere, 'Acil · makine durdu');
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Bağlantı yok/); }, { timeout: 5000 });
    expect(balon(pencere)?.textContent).not.toMatch(/Gönderildi/);
    mesaj.hal = 'acik';
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Gönderildi/); }, { timeout: 20000 });
    expect(new Set(satirlar.filter((s) => s.phase === 'msg').map((s) => s.cid)).size).toBe(1);
  }, 60000);

  it('kuyrukta bekleyen mesaj sonra reddedilirse Gönderilemedi yazar; karar bekleyen üretim kaydına karışmaz', async () => {
    const mesaj: { hal: Hal } = { hal: 'kopuk' };
    const { pencere } = await cagriAc(mesaj);
    bas(pencere, 'Acil · makine durdu');
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Bağlantı yok/); }, { timeout: 5000 });
    mesaj.hal = 'ret';
    await waitFor(() => { expect(balon(pencere)?.textContent).toMatch(/Gönderilemedi · .*Çağrı kapanmış/); }, { timeout: 20000 });
    expect(await (await depoModulu()).Log.bekleyenler()).toEqual([]);
  }, 60000);

  it('"Gerek kalmadı" yazısı kapanış kaydıyla gider ve çağrı takibini kapatır', async () => {
    const { satirlar, pencere } = await cagriAc({ hal: 'acik' });
    bas(pencere, 'Gerek kalmadı, çözüldü');
    await waitFor(() => { expect(satirlar).toHaveLength(2); }, { timeout: 5000 });
    expect(satirlar[1]).toMatchObject({ phase: 'done', note: 'Gerek kalmadı, çözüldü', callId: satirlar[0]!.callId });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Acil · makine durdu' })).toBeNull(); });
  }, 40000);
});
