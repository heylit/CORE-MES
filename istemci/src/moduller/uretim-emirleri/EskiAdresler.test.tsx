import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { uretimGirisiEkraniniKur } from '../../ortak/arayuz/index.ts';
import { EskiAdimDurumu } from './EskiAdresler.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { UretimGirisiSayfasi } from './UretimGirisiSayfasi.tsx';
import { ac, sunucuKur } from './test-ortak.tsx';

// 5655, 5656: Adım Durumu, Üretim girişi ve kayıtlar listenin sekmesiydi; her eski adres yeni yerine gider. Giriş ekranı stok modülünden yuvayla gelir.
const Yer = () => { const k = useLocation(); return <output data-testid="yer">{k.pathname + k.search}</output>; };
const ekran = [
  { yol: '/adim-durumu', ekran: EskiAdimDurumu },
  { yol: '/uretim-emirleri', ekran: () => <><UretimEmirleri /><Yer /></> },
  { yol: '/uretim-emirleri/giris', ekran: () => <><UretimGirisiSayfasi /><Yer /></> },
  { yol: '/uretim-emirleri/kayitlar', ekran: Yer },
  { yol: '/uretim-emirleri/hazirlik-listesi', ekran: Yer },
  { yol: '/uretim-emirleri/:id', ekran: Yer },
];
const kisi: Kullanici = { id: 9, ad: 'ORN Kişi', islemler: ['sayfa.uretim-emirleri'] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); uretimGirisiEkraniniKur(null); });

describe('5655, 5656: kalkan sekmelerin eski adresleri', () => {
  it.each([
    ['/adim-durumu', '/uretim-emirleri'],
    ['/adim-durumu?ara=ORN-1', '/uretim-emirleri?ara=ORN-1'],
    ['/adim-durumu?gorunum=sablon', '/uretim-emirleri/hazirlik-listesi?sekme=sablon'],
    ['/adim-durumu?emir=12', '/uretim-emirleri/12'],
    ['/adim-durumu?emir=x', '/uretim-emirleri'],
    ['/uretim-emirleri?gorunum=adim-durumu&mercek=hazirlik', '/uretim-emirleri'],
    ['/uretim-emirleri?gorunum=adim-durumu&adim-ara=ORN-1', '/uretim-emirleri?ara=ORN-1'],
    ['/uretim-emirleri?gorunum=akis', '/uretim-emirleri/giris'],
    ['/uretim-emirleri?gorunum=akis&akis=giris&ara=ORN-1', '/uretim-emirleri/giris?ara=ORN-1'],
    ['/uretim-emirleri?gorunum=akis&akis=kayitlar', '/uretim-emirleri/kayitlar'],
    ['/uretim-emirleri?gorunum=akis&akis=kayitlar&ara=ORN-1/2', '/uretim-emirleri/kayitlar?ara=ORN-1%2F2'],
    ['/uretim-emirleri?gorunum=akis&ara=ORN-1', '/uretim-emirleri/kayitlar?ara=ORN-1'],
  ])('%s -> %s', async (eski, yeni) => {
    sunucuKur(kisi, {});
    ac(ekran, eski);
    expect((await screen.findByTestId('yer')).textContent).toBe(yeni);
  });

  it('4770: Üretim girişi kendi sayfasında aramasıyla açılır; ekran kurulmamışsa sayfa bunu söyler', async () => {
    uretimGirisiEkraniniKur(({ ara }) => <p>ORN giriş ekranı: {ara}</p>);
    sunucuKur(kisi, {});
    ac(ekran, '/uretim-emirleri/giris?ara=ORN-1');
    expect(await screen.findByText('ORN giriş ekranı: ORN-1')).toBeTruthy();
    cleanup();
    uretimGirisiEkraniniKur(null);
    ac(ekran, '/uretim-emirleri/giris');
    expect(await screen.findByText('Üretim girişi bu kurulumda yok.')).toBeTruthy();
  });
});
