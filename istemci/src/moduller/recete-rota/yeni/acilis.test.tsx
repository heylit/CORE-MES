import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { json, OKUYAN, rrAc, SAYFASIZ, sunucuKur, YONETICI } from './test-ortak.tsx';

// Genel arama ve komutların açtığı adresler (kart #1241, 1230 a): `?kayit=` seçili kaydı, `?yeni=` bölümün yeni kayıt penceresini açar.
// Pencere yalnız düğmesini gören kişiye açılır; yazma yine pencerenin ucundadır.
vi.mock('../../../ortak/rota/cerceve-sayaclari.ts', () => ({ useCerceveSayacYazici: () => () => undefined }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YAZAN: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'rota.sartname-yaz', 'rota.talimat-yaz'] };
const KUTUPHANE = {
  'GET /rota/sartnameler': () => json(200, { sartnameler: [], kategoriler: [{ id: 1, kod: 'KPL', ad: 'Kaplama', aktif: true }] }),
  'GET /rota/talimat-sablonlari': () => json(200, { sablonlar: [] }),
};

describe('Reçete ve Rota adresle açılış: izinli', () => {
  it('?yeni=1 Ürün ve rotalarda yeni rota panelini açar', async () => {
    sunucuKur(YONETICI);
    rrAc('/recete-rota/schema?yeni=1');
    expect(await screen.findByRole('searchbox', { name: 'Ürün ara' })).toBeTruthy();
  });

  // 4287 a: Reçete ve Rota'da emir bölümü yoktur; kök Ürün ve rotalar'ı açar, eski emir bağlantıları Üretim Emirleri'ne gider.
  it('4287: kök adres Ürün ve rotalar\'ı açar; emir bölümü yoktur, eski emir bağlantısı Üretim Emirleri\'ne gider', async () => {
    sunucuKur(YONETICI);
    rrAc('/recete-rota');
    expect(await screen.findByRole('region', { name: 'Ürün ve rotalar' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Üretim emirleri' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI);
    rrAc('/recete-rota?kayit=61');
    expect(await screen.findByText('Gidilen adres: /uretim-emirleri/61')).toBeTruthy();
  });

  it('?yeni=sartname ve ?yeni=talimat kendi sekmesinin yeni penceresini açar', async () => {
    sunucuKur(YAZAN, { yazmalar: KUTUPHANE });
    rrAc('/proses/tanimlar/sartnameler?yeni=sartname');
    expect(await screen.findByRole('dialog', { name: 'Yeni şartname' })).toBeTruthy();
    cleanup();
    sunucuKur(YAZAN, { yazmalar: KUTUPHANE });
    rrAc('/proses/tanimlar/sartnameler?yeni=talimat');
    expect(await screen.findByRole('dialog', { name: 'Yeni talimat şablonu' })).toBeTruthy();
  });
});

describe('4099: Şartname ve talimatlar Proses adresinde', () => {
  it('eski adres sorgusuyla birlikte yeni adrese yönlenir: ?yeni=sartname pencereyi açar', async () => {
    sunucuKur(YAZAN, { yazmalar: KUTUPHANE });
    rrAc('/recete-rota/sartnameler?yeni=sartname');
    expect(await screen.findByRole('dialog', { name: 'Yeni şartname' })).toBeTruthy();
  });

  it('rota okuma yetkisi olmayana sayfa yerine yetki iletisi çıkar', async () => {
    sunucuKur(SAYFASIZ);
    rrAc('/proses/tanimlar/sartnameler');
    expect(await screen.findByText('Şartname ve talimatlar için yetkiniz yok.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Şartname ve talimatlar', level: 2 })).toBeNull();
  });
});

describe('Reçete ve Rota adresle açılış: reddedilen', () => {
  it('düğmenin işlemi olmayana pencere açılmaz; bölüm salt okunur açılır', async () => {
    sunucuKur(OKUYAN, { yazmalar: KUTUPHANE });
    rrAc('/recete-rota/schema?yeni=1');
    await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    expect(screen.queryByRole('searchbox', { name: 'Ürün ara' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI, { yazmalar: KUTUPHANE });
    rrAc('/proses/tanimlar/sartnameler?yeni=sartname');
    await screen.findByRole('heading', { name: 'Şartname ve talimatlar', level: 2 });
    expect(screen.queryByRole('dialog', { name: 'Yeni şartname' })).toBeNull();
  });
});
