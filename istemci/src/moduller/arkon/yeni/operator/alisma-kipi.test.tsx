import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4271 madde 1, 4273: kişi kartı satırı Uyarır iken ortak cihazda kişi kartı istenmez; geçiş CORE'a iz olarak yazılır (4637: terminalde
// "kural gevşek" işareti yok). Kip kapalıyken kart bugünkü gibi istenir. Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = {
  id: 'tmi-ie-81', no: 'UE-DENEME-81', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 1, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 81, isEmriId: 810 },
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

function kur(alisma: boolean, izHatasi = false, pkg: object = paket): { istekler: Istek[]; izler: unknown[] } {
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: (pkg as { id: string }).id, surum: 1, govde: pkg }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  const asil = globalThis.fetch;
  const izler: unknown[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) {
      // 4273: alışma = kişi kartı satırı Uyarır (kurulumu Durdurur; gevşek bir satır).
      const ayar = { anahtar: 'uretim-emirleri.terminal-kisi-karti', tur: 'secim', deger: alisma ? 'gec' : 'durdur', baslik: 'B', aciklama: 'A', secenekler: [] };
      return new Response(JSON.stringify({ ayarlar: [{ ayar, guncelleyen: null, zaman: null }], maddeler: [], yazabilir: false, gevsek: alisma ? 1 : 0, sonYediGunGecis: 0 }), { status: 200 });
    }
    if (a.endsWith('/oturum/cihaz')) return new Response(JSON.stringify({ ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' }), { status: 200 });
    // Her emrin iz ucu yakalanır: CORE emri olmayan işte uca hiç gidilmediği de böyle görünür. Cevap gecikmeli: iz yazılırken gelen dokunuş sınanır.
    if (a.endsWith('/alisma-kisi-karti')) {
      izler.push(JSON.parse(String(istek?.body)));
      await new Promise((r) => setTimeout(r, 300));
      return izHatasi ? new Response(JSON.stringify({ hata: { kod: 'IC_HATA', mesaj: 'x' } }), { status: 500 }) : new Response(JSON.stringify({ kayitId: 1 }), { status: 200 });
    }
    if (/\/uretim-emirleri\/81(\?isEmriId=\d+)?$/.test(a)) return new Response(JSON.stringify({ adimlar: [] }), { status: 200 });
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
  const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
  fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
  fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
  const b = await waitFor(() => grup().getByRole('button', { name: /İşi bitir/ }), { timeout: 10000 });
  // Basılı tutulan Bitir: iz yazılırken gelen ikinci tetik (dördüncü dokunuş) yok sayılmalı.
  for (let i = 0; i < 4; i += 1) fireEvent.click(b);
}

describe('4271 alışma kipi: ortak cihazda kişi kartı', () => {
  // 4637 F2 madde 3 a: "N kural gevşek" işareti terminalde yok (yalnız yönetici ekranında).
  it('kip açık: Bitir kart istemez, iş biter, iz "bitir" CORE\'a gider; terminalde "kural gevşek" işareti yok', async () => {
    const { istekler, izler } = kur(true);
    expect(await screen.findByRole('heading', { name: /UE-/ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/kural gevşek/)).toBeNull();
    await baslatVeBitir(istekler);
    await waitFor(() => { expect(izler).toContainEqual({ isEmriId: 810, eylem: 'bitir' }); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 500));
    // Test 8: iki dokunuşta tek iz (iz yazılırken gelen ikinci dokunuş yok sayılır).
    expect(izler.filter((x) => (x as { eylem: string }).eylem === 'bitir')).toEqual([{ isEmriId: 810, eylem: 'bitir' }]);
    expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull();
  }, 40000);

  it('kip kapalı: Bitir kart ister, iz yazılmaz, işaret yok', async () => {
    const { istekler, izler } = kur(false);
    await baslatVeBitir(istekler);
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 10000 })).toBeTruthy();
    expect(izler).toEqual([]);
    expect(screen.queryByText('1 kural gevşek')).toBeNull();
  }, 40000);

  it('kip açık ama iz yazılamazsa kart istenir (kayıt izsiz oturum kişisine yazılmaz)', async () => {
    const { istekler, izler } = kur(true, true);
    await baslatVeBitir(istekler);
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 10000 })).toBeTruthy();
    expect(izler).toContainEqual({ isEmriId: 810, eylem: 'bitir' });
    expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(false);
    // Test 11: operatör nedenini görür.
    expect(await screen.findByText(/Geçiş izi CORE'a yazılamadı/, undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('Test 9: CORE emri olmayan işte kip açıkken de kart istenir, iz gitmez', async () => {
    const { tmi: _tmi, ...tmisiz } = paket;
    const { izler } = kur(true, false, { ...tmisiz, id: 'yerel-82', no: 'UE-DENEME-82' });
    expect(await screen.findByRole('heading', { name: /UE-DENEME-82/ }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const b = await waitFor(() => grup().getByRole('button', { name: /İşi bitir/ }), { timeout: 10000 });
    // Hedefe ulaşmadan Bitir ikinci basışla onaylanır ("Yeniden bas").
    fireEvent.click(b);
    fireEvent.click(b);
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' }, { timeout: 10000 })).toBeTruthy();
    expect(izler).toEqual([]);
  }, 40000);

  it('Test 10: kip açıkken Hatalı kart istemez, iz "hurda" gider ve hurda penceresi açılır', async () => {
    const { istekler, izler } = kur(true);
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
    fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    // Hurda kartı ancak cihaz 20 dakika boş kaldıysa ister (KisiGuvencesi); saat 21 dakika ileri alınır, dokunuş boşluğu işler.
    const asil = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => asil() + 21 * 60 * 1000);
    const hatali = await screen.findByRole('button', { name: /^Hatalı$/ }, { timeout: 10000 });
    fireEvent.pointerDown(hatali);
    fireEvent.click(hatali);
    await waitFor(() => { expect(izler).toContainEqual({ isEmriId: 810, eylem: 'hurda' }); }, { timeout: 10000 });
    expect(await screen.findByRole('dialog', { name: /Hatalı|Hurda/ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull();
  }, 40000);
});
