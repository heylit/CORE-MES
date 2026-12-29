import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ETKILER } from '../../ortak/veri/etki.ts';
import { PERFORMANS_ANAHTARI, performansiSifirla } from '../../ortak/veri/gorunum.ts';
import { ETKI_ANAHTARLARI, GorunumAyarlari } from './GorunumAyarlari.tsx';

const secim = (anahtar: string, deger: string, degerler: string[]): Ayar => ({
  anahtar, baslik: anahtar, aciklama: 'A', tur: 'secim', deger, secenekler: degerler.map((d) => ({ deger: d, etiket: d })),
});
const AYARLAR: AyarlarCevabi = {
  ayarlar: [
    secim('kabuk.hareket', 'orta', ['kapali', 'sade', 'orta', 'cesur', 'ultra']),
    secim('kabuk.acilis', 'yok', ['yok', 'tezgah', 'talas', 'lazer', 'cmm', 'dokum', '3b', 'rastgele']),
    secim('kabuk.gecis-hizi', 'normal', ['hizli', 'normal', 'yavas']),
    { anahtar: 'kabuk.acilis-suresi', baslik: 'S', aciklama: 'A', tur: 'sayi', deger: 2, enAz: 0.5, enCok: 5, ondalik: 1 },
    ...ETKILER.map((e): Ayar => ({ anahtar: `kabuk.etki-${e}`, baslik: e === 'dalga' ? 'Düğme dalgası' : `Etki ${e}`, aciklama: 'A', tur: 'boolean', deger: e !== 'kopyala' })),
  ],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function kur() {
  const yazilanlar: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: RequestInit = {}) => {
    const yol = adres.replace('/api', '');
    if (yol === '/ayarlar') return json(200, AYARLAR);
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    if (yol.endsWith('/degistir')) {
      const govde = JSON.parse(String(secenek.body)) as { deger: string | number };
      yazilanlar.push({ yol, govde });
      const anahtar = decodeURIComponent(yol.split('/')[2] ?? '');
      const eski = AYARLAR.ayarlar.find((a) => a.anahtar === anahtar);
      return json(200, { ...eski, deger: govde.deger });
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><GorunumAyarlari /></BildirimSaglayici>
    </QueryClientProvider>,
  );
  return yazilanlar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); performansiSifirla(); });

describe('görünüm ve hareket', () => {
  it('etkileşim (kart 2086): her etki kendi anahtarıyla açılır ya da kapanır, seçim hemen kaydedilir', async () => {
    const yazilanlar = kur();
    const dalga = await screen.findByRole('switch', { name: 'Düğme dalgası' });
    expect(dalga.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Etki kopyala' }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(dalga);
    await waitFor(() => expect(yazilanlar).toEqual([{ yol: '/ayarlar/kabuk.etki-dalga/degistir', govde: { deger: false, beklenen: true } }]));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Düğme dalgası' }).getAttribute('aria-checked')).toBe('false'));
  });

  it('kayıtlı seçim işaretli gelir; karta dokununca yeni seçim kaydedilir ve işaret ona geçer', async () => {
    const yazilanlar = kur();
    const orta = await screen.findByRole('radio', { name: /^Orta/ });
    expect(orta.getAttribute('aria-checked')).toBe('true');
    const acilis = within(screen.getByRole('radiogroup', { name: 'Açılış gösterisi' }));
    expect(acilis.getByRole('radio', { name: /^Kapalı/ }).getAttribute('aria-checked')).toBe('true');
    const hareket = within(screen.getByRole('radiogroup', { name: 'Hareket dili' }));
    expect(hareket.getByRole('radio', { name: /^Kapalı/ }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('radio', { name: /^Ultra/ }));
    await waitFor(() => expect(yazilanlar).toEqual([{ yol: '/ayarlar/kabuk.hareket/degistir', govde: { deger: 'ultra', beklenen: 'orta' } }]));
    await waitFor(() => expect(screen.getByRole('radio', { name: /^Ultra/ }).getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(screen.getByRole('radio', { name: /^Rastgele/ }));
    await waitFor(() => expect(yazilanlar.at(-1)).toEqual({ yol: '/ayarlar/kabuk.acilis/degistir', govde: { deger: 'rastgele', beklenen: 'yok' } }));
    fireEvent.click(hareket.getByRole('radio', { name: /^Kapalı/ }));
    await waitFor(() => expect(yazilanlar.at(-1)).toEqual({ yol: '/ayarlar/kabuk.hareket/degistir', govde: { deger: 'kapali', beklenen: 'ultra' } }));
  });

  it('seçili karta yeniden dokunmak kaydetmez; her seçeneğin önizleme taslağı kendi seviyesini taşır', async () => {
    const yazilanlar = kur();
    fireEvent.click(await screen.findByRole('radio', { name: /^Orta/ }));
    expect(yazilanlar).toEqual([]);
    const onizleme = (grup: string) => [...screen.getByRole('radiogroup', { name: grup }).querySelectorAll('.tc-gorunum-onizleme')]
      .map((o) => `${o.getAttribute('data-hareket') ?? ''}/${o.getAttribute('data-gecis-hizi') ?? ''}`);
    expect(onizleme('Hareket dili')).toEqual(['kapali/normal', 'sade/normal', 'orta/normal', 'cesur/normal', 'ultra/normal']);
    expect(onizleme('Geçiş hızı')).toEqual(['orta/hizli', 'orta/normal', 'orta/yavas']);
  });

  it('geçiş hızı kartla, açılış süresi kaydırıcı bırakılınca bir kez kaydedilir', async () => {
    const yazilanlar = kur();
    fireEvent.click(await screen.findByRole('radio', { name: /^Yavaş/ }));
    await waitFor(() => expect(yazilanlar).toEqual([{ yol: '/ayarlar/kabuk.gecis-hizi/degistir', govde: { deger: 'yavas', beklenen: 'normal' } }]));
    const kaydirici = screen.getByRole('slider');
    expect(kaydirici.getAttribute('aria-valuetext')).toBe('2,0 sn');
    fireEvent.change(kaydirici, { target: { value: '3.5' } });
    fireEvent.change(kaydirici, { target: { value: '4' } });
    expect(yazilanlar).toHaveLength(1);
    fireEvent.pointerUp(kaydirici);
    await waitFor(() => expect(yazilanlar.at(-1)).toEqual({ yol: '/ayarlar/kabuk.acilis-suresi/degistir', govde: { deger: 4, beklenen: 2 } }));
    expect(yazilanlar).toHaveLength(2);
  });

  describe('5367: etkileşim önizlemesi', () => {
    const satir = (ad: string) => screen.getByRole('switch', { name: ad }).closest('li')!;
    const sahne = (ad: string) => satir(ad).querySelector('.tc-es')!;
    const NEDEN = /^Bu cihazda animasyonlar kapalı/;
    const azalt = (evet: boolean) => { vi.stubGlobal('matchMedia', (sorgu: string) => ({ matches: evet && sorgu.includes('reduced-motion'), media: sorgu, addEventListener: () => undefined, removeEventListener: () => undefined })); };

    it('sözleşmedeki her etki bir başlığın altında bir kez durur, sahnesi ve Dene düğmesi vardır', async () => {
      kur();
      await screen.findByRole('switch', { name: 'Düğme dalgası' });
      expect([...ETKI_ANAHTARLARI].sort()).toEqual(ETKILER.map((e) => `kabuk.etki-${e}`).sort());
      expect(['Pencere ve menü', 'Tablo ve grafik', 'Düğme ve form', 'Hız'].map((g) => within(screen.getByRole('list', { name: g })).getAllByRole('switch').length)).toEqual([5, 6, 5, 2]);
      expect(document.querySelectorAll('.tc-es')).toHaveLength(ETKILER.length);
      expect(screen.getAllByRole('button', { name: /^Dene: / })).toHaveLength(ETKILER.length);
    });

    it('Dene kapalı anahtarda da oynatır, her basışta baştan başlar, ayarı değiştirmez ve yalnız o satırı oynatır', async () => {
      const yazilanlar = kur();
      fireEvent.click(await screen.findByRole('button', { name: 'Dene: Etki kopyala' }));
      const ilk = sahne('Etki kopyala');
      expect(ilk.hasAttribute('data-oynar')).toBe(true);
      expect(sahne('Düğme dalgası').hasAttribute('data-oynar')).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Dene: Etki kopyala' }));
      expect(sahne('Etki kopyala')).not.toBe(ilk);
      expect(satir('Etki kopyala').querySelectorAll('.tc-es')).toHaveLength(1);
      expect(yazilanlar).toEqual([]);
    });

    it('satırın üstüne gelince yalnız o sahne oynar', async () => {
      kur();
      await screen.findByRole('switch', { name: 'Düğme dalgası' });
      fireEvent.mouseEnter(satir('Düğme dalgası'));
      expect(sahne('Düğme dalgası').hasAttribute('data-oynar')).toBe(true);
      expect(sahne('Etki kopyala').hasAttribute('data-oynar')).toBe(false);
    });

    it('kapalı etkinin satırı soluk işaretlenir, açılınca işaret kalkar', async () => {
      kur();
      fireEvent.click(await screen.findByRole('switch', { name: 'Etki kopyala' }));
      expect(satir('Düğme dalgası').hasAttribute('data-kapali')).toBe(false);
      expect(satir('Etki kopyala').hasAttribute('data-kapali')).toBe(true);
      await waitFor(() => { expect(satir('Etki kopyala').hasAttribute('data-kapali')).toBe(false); });
    });

    it('hiç kaydedilmemiş etki açık görünür', async () => {
      const ayar = AYARLAR.ayarlar.find((x) => x.anahtar === 'kabuk.etki-dalga') as Extract<Ayar, { tur: 'boolean' }>;
      ayar.deger = null;
      try {
        kur();
        expect((await screen.findByRole('switch', { name: 'Düğme dalgası' })).getAttribute('aria-checked')).toBe('true');
      } finally { ayar.deger = true; }
    });

    it('sahne ekran okuyucuya ve klavye sırasına girmez', async () => {
      kur();
      await screen.findByRole('switch', { name: 'Düğme dalgası' });
      for (const s of document.querySelectorAll('.tc-es')) {
        expect(s.getAttribute('aria-hidden')).toBe('true');
        expect(s.querySelector('button, a, input, [tabindex], [role], [id]')).toBeNull();
      }
    });

    it('cihazda animasyon kapalıysa neden sayfanın ve kartın başında yazar; Dene basılan satırın altına da yazar', async () => {
      azalt(true);
      kur();
      await screen.findByRole('switch', { name: 'Düğme dalgası' });
      expect(screen.getAllByText(NEDEN)).toHaveLength(2);
      expect(screen.queryByText(/Dene yine oynatır/)).toBeNull();
      expect(within(satir('Düğme dalgası')).queryByText(NEDEN)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Dene: Düğme dalgası' }));
      expect(within(satir('Düğme dalgası')).getByRole('status').textContent).toMatch(NEDEN);
      expect(screen.getAllByText(NEDEN)).toHaveLength(3);
    });

    it.each([['Windows NT 10.0; Win64', true], ['Linux; Android 14', false]])('Windows yolu yalnız Windows cihazda yazar (%s)', async (cihaz, yazar) => {
      azalt(true);
      vi.stubGlobal('navigator', { ...navigator, userAgent: `Mozilla/5.0 (${cihaz})` });
      kur();
      expect((await screen.findAllByText(NEDEN))[0]!.textContent.includes('Windows Ayarları')).toBe(yazar);
    });

    it('animasyon açıkken neden yazmaz; performans modunda yalnız üstteki uyarı çıkar', async () => {
      azalt(false);
      localStorage.setItem(PERFORMANS_ANAHTARI, 'acik');
      performansiSifirla();
      kur();
      fireEvent.click(await screen.findByRole('button', { name: 'Dene: Düğme dalgası' }));
      expect(screen.queryByText(NEDEN)).toBeNull();
      expect(screen.getByText(/Dene yine oynatır/)).toBeTruthy();
      expect(screen.getAllByText(/performans modu açık/)).toHaveLength(1);
      expect(sahne('Düğme dalgası').hasAttribute('data-oynar')).toBe(true);
    });
  });
});
