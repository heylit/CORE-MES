import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4213 karar 4: Çalışma kurallarında refakat kartsız başlatma "Sorarak geç" ise operatör de gerekçe yazarak başlatır; "Durdur"da
// gerekçe alanı yalnız yetkilide görünür. Paket ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const PAKET = {
  id: 'tmi-ie-42', no: 'UE-DENEME-42', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 42 },
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);

function kur(kip: 'durdur' | 'sor'): Istek[] {
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (String(adres).endsWith('/uretim-emirleri/terminal-kurallari')) {
      const ayar = { anahtar: 'uretim-emirleri.terminal-kartsiz-baslatma', tur: 'secim', deger: kip, baslik: 'B', aciklama: 'A', secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }] };
      return new Response(JSON.stringify({ ayarlar: [{ ayar, guncelleyen: null, zaman: null }], yazabilir: false }), { status: 200 });
    }
    return asil(adres, istek);
  });
  return istekler;
}

async function kartPenceresi(): Promise<HTMLElement> {
  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-42/ }, { timeout: 10000 })).toBeTruthy();
  const baslat = within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }) as HTMLButtonElement;
  await waitFor(() => { expect(baslat.disabled).toBe(false); }, { timeout: 10000 });
  fireEvent.click(baslat);
  return screen.findByRole('dialog', { name: 'Malzeme etiketini okut' }, { timeout: 10000 });
}

describe('4213 kartsız başlatma kipi (Üretim Terminali)', () => {
  it('"Sorarak geç"te operatör gerekçeyle başlatır; gerekçe başlatma kaydıyla gider', async () => {
    const istekler = kur('sor');
    const k = await kartPenceresi();
    const dugme = await within(k).findByRole('button', { name: /Kartsız başlat/ }, { timeout: 10000 });
    expect(dugme.hasAttribute('disabled'), 'gerekçesiz pasif').toBe(true);
    fireEvent.change(within(k).getByLabelText(/Kartsız başlatma gerekçesi/), { target: { value: 'ORN kart basılamadı' } });
    fireEvent.click(dugme);
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).find((e) => e.state === 'running')).toMatchObject({ kartsizGerekce: 'ORN kart basılamadı' });
  }, 40000);

  it('"Durdur"da yetkisiz operatöre gerekçe alanı çıkmaz', async () => {
    kur('durdur');
    const k = await kartPenceresi();
    expect(within(k).queryByRole('button', { name: /Kartsız başlat/ })).toBeNull();
    expect(within(k).queryByLabelText(/Kartsız başlatma gerekçesi/)).toBeNull();
  }, 40000);
});
