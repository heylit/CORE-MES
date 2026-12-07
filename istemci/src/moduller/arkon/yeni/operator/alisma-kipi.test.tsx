import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4271 madde 1: alışma kipi açıkken ortak cihazda kişi kartı istenmez; geçiş CORE'a iz olarak yazılır ve üst şeritte
// "Alışma kipi açık" görünür. Kip kapalıyken kart bugünkü gibi istenir. Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = {
  id: 'tmi-ie-81', no: 'UE-DENEME-81', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 1, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 81, isEmriId: 810 },
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

function kur(alisma: boolean, izHatasi = false): { istekler: Istek[]; izler: unknown[] } {
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  const asil = globalThis.fetch;
  const izler: unknown[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) {
      const ayar = { anahtar: 'uretim-emirleri.terminal-alisma-kipi', tur: 'boolean', deger: alisma, baslik: 'B', aciklama: 'A' };
      return new Response(JSON.stringify({ ayarlar: [{ ayar, guncelleyen: null, zaman: null }], yazabilir: false }), { status: 200 });
    }
    if (a.endsWith('/oturum/cihaz')) return new Response(JSON.stringify({ ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' }), { status: 200 });
    if (a.endsWith('/uretim-emirleri/81/alisma-kisi-karti')) {
      izler.push(JSON.parse(String(istek?.body)));
      return izHatasi ? new Response(JSON.stringify({ hata: { kod: 'IC_HATA', mesaj: 'x' } }), { status: 500 }) : new Response(JSON.stringify({ kayitId: 1 }), { status: 200 });
    }
    if (/\/uretim-emirleri\/81$/.test(a)) return new Response(JSON.stringify({ adimlar: [] }), { status: 200 });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  return { istekler, izler };
}

const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
async function baslatVeBitir(istekler: Istek[]): Promise<void> {
  expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 300));
  fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
  const k = await screen.findByRole('dialog', { name: 'Refakat kartını okut' }, { timeout: 10000 });
  fireEvent.change(within(k).getByLabelText(/^Kart/), { target: { value: 'RP:5' } });
  fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
  const b = await waitFor(() => grup().getByRole('button', { name: /Bitir/ }), { timeout: 10000 });
  fireEvent.click(b);
  fireEvent.click(b);
}

describe('4271 alışma kipi: ortak cihazda kişi kartı', () => {
  it('kip açık: Bitir kart istemez, iş biter, iz "bitir" CORE\'a gider; üst şeritte "Alışma kipi açık"', async () => {
    const { istekler, izler } = kur(true);
    expect(await screen.findByText('Alışma kipi açık', undefined, { timeout: 10000 })).toBeTruthy();
    await baslatVeBitir(istekler);
    await waitFor(() => { expect(izler).toContainEqual({ isEmriId: 810, eylem: 'bitir' }); }, { timeout: 10000 });
    expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull();
  }, 40000);

  it('kip kapalı: Bitir kart ister, iz yazılmaz, işaret yok', async () => {
    const { istekler, izler } = kur(false);
    await baslatVeBitir(istekler);
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 10000 })).toBeTruthy();
    expect(izler).toEqual([]);
    expect(screen.queryByText('Alışma kipi açık')).toBeNull();
  }, 40000);

  it('kip açık ama iz yazılamazsa kart istenir (kayıt izsiz oturum kişisine yazılmaz)', async () => {
    const { istekler, izler } = kur(true, true);
    await baslatVeBitir(istekler);
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 10000 })).toBeTruthy();
    expect(izler).toContainEqual({ isEmriId: 810, eylem: 'bitir' });
    expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(false);
  }, 40000);
});
