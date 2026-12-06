import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';

// 4213: Arkon Ayarlar › Üretim › Üretim Terminali başlatma ve bitirme kuralları. Kip yazma terminal kuralı yetkisindedir (karar 3);
// yetkisiz kişi satırları kilitli görür. Değişmeyen engeller kilitli listede durur.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const satir = (anahtar: string, tur: 'secim' | 'boolean', deger: string | boolean) => ({
  ayar: tur === 'secim'
    ? { anahtar, tur, deger, baslik: 'Üretim Terminali: refakat kartı okutmadan başlatma', aciklama: 'Durdur ya da sorarak geç.', secenekler: [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }], degistirenEkran: 'Arkon' }
    : { anahtar, tur, deger, baslik: 'Üretim Terminali: başlatırken eksik malzeme için otomatik istek', aciklama: 'Açık ya da kapalı.', degistirenEkran: 'Arkon' },
  guncelleyen: null, zaman: null,
});
const KARTSIZ = 'uretim-emirleri.terminal-kartsiz-baslatma';
const OTOMATIK = 'uretim-emirleri.terminal-otomatik-malzeme-istegi';

function sahteSunucu(yazabilir: boolean) {
  sunucuKur(YONETICI);
  const asil = globalThis.fetch;
  const yazilan: { yol: string; govde: unknown }[] = [];
  let kip = 'durdur';
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = String(adres);
    if (yol.endsWith('/uretim-emirleri/terminal-kurallari')) {
      return new Response(JSON.stringify({ ayarlar: [satir(KARTSIZ, 'secim', kip), satir(OTOMATIK, 'boolean', true)], yazabilir }), { status: 200 });
    }
    if (yol.includes('/uretim-emirleri/terminal-kurallari/')) {
      const govde = JSON.parse(String(istek?.body)) as { deger: string };
      yazilan.push({ yol: yol.slice(yol.indexOf('/uretim-emirleri')), govde });
      kip = govde.deger;
      return new Response(JSON.stringify(satir(KARTSIZ, 'secim', kip)), { status: 200 });
    }
    return asil(adres, istek);
  });
  return yazilan;
}

async function kart() {
  window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
  arkonAc('/arkon/ayarlar');
  const b = await screen.findByRole('region', { name: 'Ayarlar' }, { timeout: 10000 });
  const baslik = await within(b).findByRole('heading', { name: 'Başlatma ve bitirme kuralları' }, { timeout: 10000 });
  return baslik.closest('.tc-ay6-kart') as HTMLElement;
}

describe('4213 Üretim Terminali kuralları', () => {
  it('varsayılan Durdur gelir; "Sorarak geç" seçilince ekranın gördüğü değerle yazılır', async () => {
    const yazilan = sahteSunucu(true);
    const k = await kart();
    const grup = await within(k).findByRole('group', { name: 'Refakat kartı okutmadan başlatma' }, { timeout: 10000 });
    expect(within(grup).getByRole('button', { name: 'Durdur' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(grup).getByRole('button', { name: 'Sorarak geç' }));
    await waitFor(() => {
      expect(yazilan).toEqual([{ yol: `/uretim-emirleri/terminal-kurallari/${KARTSIZ}/degistir`, govde: { deger: 'sor', beklenen: 'durdur' } }]);
    }, { timeout: 10000 });
    await waitFor(() => { expect(within(grup).getByRole('button', { name: 'Sorarak geç' }).getAttribute('aria-pressed')).toBe('true'); }, { timeout: 10000 });
    expect(within(k).getByText(/Değişmeyen engeller \(20\)/)).toBeTruthy();
  }, 30000);

  it('yetkisiz kişi kipleri kilitli görür, yazamaz', async () => {
    const yazilan = sahteSunucu(false);
    const k = await kart();
    expect(await within(k).findByText(/terminal kuralı yetkisi gerekir/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(k).getByText('Şu an: Durdur')).toBeTruthy();
    const sor = within(k).getByRole('button', { name: 'Sorarak geç' });
    expect(sor.hasAttribute('disabled')).toBe(true);
    expect(within(k).getByRole('switch', { name: 'Başlatırken eksik malzeme için otomatik istek' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(sor);
    expect(yazilan).toEqual([]);
  }, 30000);
});
