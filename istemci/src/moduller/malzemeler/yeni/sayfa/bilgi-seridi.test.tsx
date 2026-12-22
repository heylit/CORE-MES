import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { SARF_KAT } from '../sabitler/index.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, YAZAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

const STOKCU: Kullanici = { ...OKUYAN, id: 31, islemler: [...OKUYAN.islemler, 'sayfa.stok'] };
const KART = '/malzemeler/kart/mornek1';
const tekKart = (kayit: Record<string, unknown>): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'mornek1', no: 1, surum: 4, kayit }], toplam: 1 }),
});
const hammadde = (com: Record<string, unknown> = {}, ek: Record<string, unknown> = {}) => {
  const k = ornekKayit('mornek1', 'HM-MET-C45-0001', 'Örnek çubuk C45 Ø50');
  return { ...k, com: { ...(k.com as object), ...com }, ...ek };
};
const serit = async () => {
  const dl = (await screen.findByLabelText('Kart bilgisi'));
  return Object.fromEntries([...dl.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
};

beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('4715 kart sayfası: bilgi şeridi', () => {
  test('ölçü, ağırlık, ERP kodu ve tedarikçi dolu gelir; stok okumayanda stok kutusu ve isteği yoktur', async () => {
    const istekler = sunucuKur(OKUYAN, tekKart(hammadde({ eskiKod: 'ORN-ERP-7', ted: 'ORN Tedarikçi' })));
    yeniEkranAc(KART);
    const s = await serit();
    expect(Object.keys(s)).toEqual(['Ölçü', 'Birim ağırlık', 'ERP kodu', 'Tedarikçi']);
    expect(s['Ölçü']).toMatch(/50.*1000/);
    expect(s['Birim ağırlık']).toMatch(/15,4\d* kg/);
    expect(s['ERP kodu']).toBe('ORN-ERP-7');
    expect(s['Tedarikçi']).toBe('ORN Tedarikçi');
    expect(istekler.some((i) => i.yol.startsWith('/stok/malzeme-miktarlari'))).toBe(false);
  });

  test('boş alan "—" yazar; stok okuyan miktarı görür', async () => {
    sunucuKur(STOKCU, { ...tekKart(hammadde()), 'GET /stok/malzeme-miktarlari': () => json(200, { satirlar: [{ malzemeId: 1, kullanilabilir: '12.5', birim: 'kg', statuler: [] }] }) });
    yeniEkranAc(KART);
    await waitFor(async () => { expect((await serit()).Stok).toBe('12,5 kg'); });
    const s = await serit();
    expect(s['ERP kodu']).toBe('—');
    expect(s['Tedarikçi']).toBe('—');
  });

  test('ölçüsü ve ağırlığı olmayan türde o kutular çizilmez', async () => {
    sunucuKur(OKUYAN, tekKart(ornekKayit('mornek1', 'SF-GEN-00001', 'Örnek sarf', 'sarf')));
    yeniEkranAc(KART);
    expect(Object.keys(await serit())).toEqual(['ERP kodu', 'Tedarikçi']);
  });

  test('stok okunamazsa sayı yerine "–", ileti ve Yenile', async () => {
    sunucuKur(STOKCU, { ...tekKart(hammadde()), 'GET /stok/malzeme-miktarlari': () => json(500, { kod: 'IC_HATA', mesaj: 'Hata' }) });
    yeniEkranAc(KART);
    expect(await screen.findByText('Stok okunamadı.')).toBeTruthy();
    expect((await serit()).Stok).toBe('–');
    expect(screen.getByRole('button', { name: 'Yenile' })).toBeTruthy();
  });
});

describe('4715 kart sayfası: bölüm kalemi', () => {
  const kur = (k: Kullanici, kayit: Record<string, unknown>) => sunucuKur(k, { 'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, rol: 'talep' }), ...tekKart(kayit) });
  const kalemler = () => screen.queryAllByRole('button', { name: /bölümünü değiştir$/ }).map((d) => d.getAttribute('aria-label')!.replace(' bölümünü değiştir', ''));

  test.each([
    ['', 'Tanım', 'Kalite ve standart'], ['', 'Form ve ölçüler', 'Form, ölçü, tolerans'], ['', 'Durum ve işlem', 'Kondisyon, üretim, yüzey'],
    ['', 'Ticari', 'Ticari ve sertifika'], ['', 'Kod ve açıklamalar', 'Özet ve kayıt'], ['?sekme=teknik', 'Teknik özellikler', 'Teknik özellikler'],
  ])('hammadde %s "%s" kalemi "%s" adımını açar, adreste bölüm kalmaz', async (sekme, bolum, adim) => {
    kur(YAZAN, hammadde({ ted: 'ORN Tedarikçi' }, { opts: { durum: 'Islah (+QT)' } }));
    yeniEkranAc(`${KART}${sekme}`);
    fireEvent.click(await screen.findByRole('button', { name: `${bolum} bölümünü değiştir` }));
    expect(await screen.findByRole('heading', { name: adim })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe('?kart=mornek1'); });
    expect(JSON.stringify(localStorage)).not.toContain('bolum');
  });

  test.each([['Ticari', 'Ticari bilgiler'], ['Tanım', 'Malzeme türü']])('sarf kartında "%s" kalemi "%s" adımını açar', async (bolum, adim) => {
    kur(YAZAN, { ...ornekKayit('mornek1', 'SF-GEN-00001', 'Örnek sarf', 'sarf'), g: { kat: Object.keys(SARF_KAT)[0], ad: 'Örnek sarf' } });
    yeniEkranAc(KART);
    fireEvent.click(await screen.findByRole('button', { name: `${bolum} bölümünü değiştir` }));
    expect(await screen.findByRole('heading', { name: adim })).toBeTruthy();
  });

  test('eşdeğerler bölümü kaliteden gelir: kalemi yoktur', async () => {
    kur(YAZAN, hammadde());
    yeniEkranAc(`${KART}?sekme=teknik`);
    await screen.findByRole('button', { name: 'Teknik özellikler bölümünü değiştir' });
    expect(screen.getByRole('heading', { name: 'Eşdeğerler ve diğer adlar' })).toBeTruthy();
    expect(kalemler()).toEqual(['Teknik özellikler']);
  });

  test('okuyanda ve kilitli pasif kartta kalem yoktur', async () => {
    kur(OKUYAN, hammadde());
    yeniEkranAc(KART);
    expect(await screen.findByRole('heading', { name: 'Tanım' })).toBeTruthy();
    expect(kalemler()).toEqual([]);
    cleanup();
    kur(YAZAN, hammadde({}, { onay: { durum: 'pasif' } }));
    yeniEkranAc(KART);
    const sayfa = await screen.findByRole('region', { name: 'Malzeme sayfası' });
    expect(within(sayfa).getByRole('heading', { name: 'Tanım' })).toBeTruthy();
    expect(within(sayfa).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(kalemler()).toEqual([]);
  });
});
