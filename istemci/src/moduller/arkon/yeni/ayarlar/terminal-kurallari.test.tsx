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

// 4271 madde 3: alışma kipinde geçilenler Ayarlar'da kişi, emir ve kuralla listelenir; liste açılınca okunur, sayfalanır.
describe('4271 alışma kipinde geçilenler', () => {
  it('açılınca okunur; kural adı, kişi ve emir görünür; "Daha eski" önceki sayfayı ister', async () => {
    sahteSunucu(true);
    const asil = globalThis.fetch;
    const okunan: string[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const yol = String(adres);
      if (yol.includes('/uretim-emirleri/alisma-gecisleri')) {
        okunan.push(yol.slice(yol.indexOf('/uretim-emirleri')));
        const satirlar = yol.includes('onceki=') ? [] : [{
          id: 7, uretimEmriId: 3, emirNo: 'UE-ORN-3', isEmriId: null, opNo: 10, kisi: 'ORN Operatör', kural: 'kapsam-disi', eylem: 'baslat', ayrinti: 'ORN ayrıntı', zaman: '2026-01-02T08:00:00.000Z',
        }];
        return new Response(JSON.stringify({ satirlar, onceki: yol.includes('onceki=') ? null : 7 }), { status: 200 });
      }
      return asil(adres, istek);
    });
    const k = await kart();
    // Kart kurallar okunduktan sonra dolar; rastgele sırada önbellek soğuk olabilir (CI sıra tohumu 296324607).
    const d = (await within(k).findByText('Alışma kipinde geçilenler', undefined, { timeout: 10000 })).closest('details') as HTMLDetailsElement;
    expect(okunan).toEqual([]);
    d.open = true;
    fireEvent(d, new Event('toggle'));
    expect(await within(d).findByText('Kapsam dışı istasyon', undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).getByText(/ORN Operatör · UE-ORN-3 · Op 10/)).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: 'Daha eski' }));
    expect(await within(d).findByText('Alışma kipinde geçilen engel yok.', undefined, { timeout: 10000 })).toBeTruthy();
    expect(okunan).toEqual(['/uretim-emirleri/alisma-gecisleri', '/uretim-emirleri/alisma-gecisleri?onceki=7']);
  }, 40000);
});

describe('4271 değişmeyen engellerde alışma notu', () => {
  for (const acik of [true, false]) {
    it(`alışma kipi ${acik ? 'açıkken geçen altı engelde not var' : 'kapalıyken not yok'}`, async () => {
      sunucuKur(YONETICI);
      const asil = globalThis.fetch;
      vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
        if (String(adres).endsWith('/uretim-emirleri/terminal-kurallari')) {
          return new Response(JSON.stringify({ ayarlar: [satir(OTOMATIK, 'boolean', true), { ...satir('uretim-emirleri.terminal-alisma-kipi', 'boolean', acik) }], yazabilir: true }), { status: 200 });
        }
        return asil(adres, istek);
      });
      const k = await kart();
      await within(k).findByText(/Değişmeyen engeller/, undefined, { timeout: 10000 });
      const notlar = within(k).queryAllByText(/^Alışma kipinde/);
      expect(notlar.filter((n) => n.closest('.tc-tk-kilitli li') !== null)).toHaveLength(acik ? 6 : 0);
    }, 40000);
  }
});
