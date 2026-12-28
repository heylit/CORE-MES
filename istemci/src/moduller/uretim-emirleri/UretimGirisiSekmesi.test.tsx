import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { uretimGirisiEkraniniKur } from '../../ortak/arayuz/index.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { ac, sunucuKur } from './test-ortak.tsx';

// 4770 K3, K5; 5425: Üretim girişi sekmesi ve kayıt listesinin eski adresleri. Ekran stok modülünden yuvayla gelir; burada yerine kısa bir ekran konur.
const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
const ekran = [
  { yol: '/uretim-emirleri', ekran: () => <><UretimEmirleri /><Adres /></> },
  { yol: '/uretim-emirleri/kayitlar', ekran: () => <><p>ORN kayıtlar</p><Adres /></> },
];
const kisi = (islemler: Kullanici['islemler']): Kullanici => ({ id: 9, ad: 'ORN Kişi', islemler });
const ACILI = '/uretim-emirleri?gorunum=akis&ara=ORN-1';
const adres = () => new URLSearchParams(screen.getByTestId('adres').textContent);
const kur = () => { uretimGirisiEkraniniKur(({ ara }) => <p>ORN giriş ekranı: {ara}</p>); };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); uretimGirisiEkraniniKur(null); });

describe('4770, 5425: Üretim girişi sekmesi ve Kayıtlar sayfası', () => {
  it('Üretim girişi kendi sekmesindedir; adresle açılır, seçilince adrese yazılır, başka sekmede adresten kalkar', async () => {
    kur();
    sunucuKur(kisi(['sayfa.uretim-emirleri']), {});
    ac(ekran, '/uretim-emirleri?gorunum=akis');
    expect(await screen.findByText('ORN giriş ekranı:')).toBeTruthy();
    cleanup();
    ac(ekran, `${ACILI}&akis=giris`);
    expect(await screen.findByText('ORN giriş ekranı: ORN-1')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Bitenler' }));
    expect([adres().get('gorunum'), adres().get('akis')]).toEqual(['bitenler', null]);
    fireEvent.click(screen.getByRole('tab', { name: 'Üretim girişi' }));
    expect([adres().get('gorunum'), adres().get('akis'), adres().get('ara')], 'arama taşınır').toEqual(['akis', 'giris', 'ORN-1']);
    expect(screen.queryByRole('tab', { name: 'Kayıtlar' })).toBeNull();
  });

  it.each([
    ['/uretim-emirleri?gorunum=akis&akis=kayitlar', ''],
    ['/uretim-emirleri?gorunum=akis&akis=kayitlar&ara=ORN-1/2', '?ara=ORN-1%2F2'],
    [ACILI, '?ara=ORN-1'],
  ])('kayıt listesinin eski adresi %s Kayıtlar sayfasına aramasıyla gider', async (eski, arama) => {
    kur();
    sunucuKur(kisi(['sayfa.uretim-emirleri']), {});
    ac(ekran, eski);
    expect(await screen.findByText('ORN kayıtlar')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe(arama);
  });

  it('üretim emri okuma yetkisi yoksa ya da ekran kurulmamışsa sekme yoktur; adresle de açılmaz', async () => {
    kur();
    sunucuKur(kisi(['sayfa.adim-durumu']), {});
    ac(ekran, `${ACILI}&akis=giris`);
    await screen.findByRole('tab', { name: 'Adım durumu' });
    expect(screen.queryByRole('tab', { name: 'Üretim girişi' })).toBeNull();
    expect(screen.queryByText(/ORN giriş ekranı/)).toBeNull();
    cleanup();
    uretimGirisiEkraniniKur(null);
    sunucuKur(kisi(['sayfa.uretim-emirleri']), {});
    ac(ekran, `${ACILI}&akis=giris`);
    await screen.findByRole('tab', { name: 'Adım durumu' });
    expect(screen.queryByRole('tab', { name: 'Üretim girişi' })).toBeNull();
  });
});
