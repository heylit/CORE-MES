import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { uretimGirisiEkraniniKur } from '../../ortak/arayuz/index.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { ac, sunucuKur } from './test-ortak.tsx';

// 4770 K3, K5: Üretim akışının iki görünümü. Ekran stok modülünden yuvayla gelir; burada yerine kısa bir ekran konur.
const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
const ekran = [{ yol: '/uretim-emirleri', ekran: () => <><UretimEmirleri /><Adres /></> }];
const kisi = (islemler: Kullanici['islemler']): Kullanici => ({ id: 9, ad: 'ORN Kişi', islemler });
const ACILI = '/uretim-emirleri?gorunum=akis&ara=ORN-1';
const adres = () => new URLSearchParams(screen.getByTestId('adres').textContent);
const kur = () => { uretimGirisiEkraniniKur(({ ara }) => <p>ORN giriş ekranı: {ara}</p>); };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); uretimGirisiEkraniniKur(null); });

describe('4770 Üretim akışı: Kayıtlar ve Üretim girişi', () => {
  it('Üretim girişi ile açılır; görünümü yazmayan aramalı bağlantı Kayıtlar\'ı açar; seçim adrese yazılır, arama taşınır; başka sekmede adresten kalkar', async () => {
    kur();
    sunucuKur(kisi(['sayfa.uretim-emirleri']), {});
    ac(ekran, '/uretim-emirleri?gorunum=akis');
    expect(await screen.findByText('ORN giriş ekranı:')).toBeTruthy();
    cleanup();
    ac(ekran, ACILI);
    const giris = await screen.findByRole('tab', { name: 'Üretim girişi' });
    expect(screen.getByRole('tab', { name: 'Kayıtlar' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText(/ORN giriş ekranı/)).toBeNull();
    fireEvent.click(giris);
    expect(await screen.findByText('ORN giriş ekranı: ORN-1')).toBeTruthy();
    expect([adres().get('gorunum'), adres().get('akis')]).toEqual(['akis', 'giris']);
    fireEvent.click(screen.getByRole('tab', { name: 'Kayıtlar' }));
    expect(adres().get('akis')).toBe('kayitlar');
    fireEvent.click(screen.getByRole('tab', { name: 'Üretim girişi' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Bitenler' }));
    expect([adres().get('gorunum'), adres().get('akis')]).toEqual(['bitenler', null]);
    fireEvent.click(screen.getByRole('tab', { name: 'Üretim akışı' }));
    expect([adres().get('akis'), adres().get('ara')], 'sekmeden gelince arama olsa da giriş').toEqual(['giris', 'ORN-1']);
  });

  it('üretim emri okuma yetkisi yoksa ya da ekran kurulmamışsa ikinci görünüm yoktur; adresle de açılmaz', async () => {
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
