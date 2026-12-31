import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { SARF_KAT } from '../sabitler/index.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, YAZAN, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

const KART = '/malzemeler/kart/mornek1';
const tekKart = (kayit: Record<string, unknown>): Record<string, Yanit> => ({
  'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar: [{ kimlik: 'mornek1', no: 1, surum: 4, kayit }], toplam: 1 }),
});
const hammadde = (com: Record<string, unknown> = {}, ek: Record<string, unknown> = {}) => {
  const k = ornekKayit('mornek1', 'HM-MET-C45-0001', 'Örnek çubuk C45 Ø50');
  return { ...k, com: { ...(k.com as object), ...com }, ...ek };
};
beforeEach(() => { localStorage.clear(); window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

// Ölçü, ağırlık, ERP kodu ve tedarikçi künyededir; boş kalan önemli alan kendi satırında "Yazılmamış" der, yazabilen oradan açar.
describe('4715 kart sayfası: künye bilgisi', () => {
  const deger = (ad: string) => within(screen.getByRole('group', { name: 'Künye' })).getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent;

  test('ölçü, ağırlık, ERP kodu ve tedarikçi künyede yazar', async () => {
    sunucuKur(OKUYAN, tekKart(hammadde({ eskiKod: 'ORN-ERP-7', ted: 'ORN Tedarikçi' })));
    yeniEkranAc(KART);
    const kunye = await screen.findByRole('group', { name: 'Künye' });
    expect(kunye.textContent).toMatch(/50.*1000/);
    expect(kunye.textContent).toMatch(/15,4\d* kg/);
    expect([deger('ERP kodu'), deger('Tedarikçi')]).toEqual(['ORN-ERP-7', 'ORN Tedarikçi']);
    expect(screen.queryByText('Yazılmamış')).toBeNull();
    // Başlıkta yazan aile ve ad künyede yinelenmez.
    expect(within(kunye).queryByText('Aile')).toBeNull();
  });

  test('tedarikçisi yazılmamış kart bunu söyler; ölçüsü ve ağırlığı olmayan türde o satırlar çizilmez', async () => {
    sunucuKur(OKUYAN, tekKart(ornekKayit('mornek1', 'SF-GEN-00001', 'Örnek sarf', 'sarf')));
    yeniEkranAc(KART);
    expect(await screen.findAllByText('Yazılmamış')).toHaveLength(2);
    expect([deger('Tedarikçi'), deger('Marka')]).toEqual(['Yazılmamış', 'Yazılmamış']);
    expect(screen.queryByRole('button', { name: 'Tedarikçi yaz' })).toBeNull();
    expect(screen.queryByText(/ağırlık/i)).toBeNull();
  });
});

describe('4715 kart sayfası: bölüm kalemi', () => {
  const kur = (k: Kullanici, kayit: Record<string, unknown>) => sunucuKur(k, { 'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, rol: 'talep' }), ...tekKart(kayit) });
  const kalemler = () => screen.queryAllByRole('button', { name: /bölümünü değiştir$/ }).map((d) => d.getAttribute('aria-label')!.replace(' bölümünü değiştir', ''));

  test.each([
    ['', 'Tanım', 'Kalite ve standart'], ['', 'Form ve ölçüler', 'Form, ölçü, tolerans'], ['', 'Durum ve işlem', 'Kondisyon, üretim, yüzey'],
    ['', 'Ticari', 'Ticari ve sertifika'], ['?sekme=teknik', 'Kod ve açıklamalar', 'Özet ve kayıt'], ['?sekme=teknik', 'Teknik özellikler', 'Teknik özellikler'],
  ])('hammadde %s "%s" kalemi "%s" adımını açar, adreste bölüm kalmaz', async (sekme, bolum, adim) => {
    kur(YAZAN, hammadde({ ted: 'ORN Tedarikçi' }, { opts: { durum: 'Islah (+QT)' } }));
    yeniEkranAc(`${KART}${sekme}`);
    fireEvent.click(await screen.findByRole('button', { name: `${bolum} bölümünü değiştir` }));
    expect(await screen.findByRole('heading', { name: adim })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni');
    await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe('?kart=mornek1'); });
    expect(JSON.stringify(localStorage)).not.toContain('bolum');
  });

  test.each([['Ticari bölümünü değiştir', 'Ticari bilgiler'], ['Marka yaz', 'Ticari bilgiler']])('sarf kartında "%s" "%s" adımını açar', async (dugme, adim) => {
    kur(YAZAN, { ...ornekKayit('mornek1', 'SF-GEN-00001', 'Örnek sarf', 'sarf'), g: { kat: Object.keys(SARF_KAT)[0], ad: 'Örnek sarf' } });
    yeniEkranAc(KART);
    fireEvent.click(await screen.findByRole('button', { name: dugme }));
    expect(await screen.findByRole('heading', { name: adim })).toBeTruthy();
  });

  test('eşdeğerler bölümü kaliteden gelir: kalemi yoktur', async () => {
    kur(YAZAN, hammadde());
    yeniEkranAc(`${KART}?sekme=teknik`);
    await screen.findByRole('button', { name: 'Teknik özellikler bölümünü değiştir' });
    expect(screen.getByRole('heading', { name: 'Eşdeğerler ve diğer adlar' })).toBeTruthy();
    expect(kalemler()).toEqual(['Teknik özellikler', 'Kod ve açıklamalar']);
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
