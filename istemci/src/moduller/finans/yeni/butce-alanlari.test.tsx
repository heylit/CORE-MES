import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import type { OlayTuru } from './akislar.ts';
import { duzenliGuncelleKomutu } from './ayarlar/komutlar.ts';
import { KayitCekmecesi } from './KayitFormu.tsx';
import { BelgeDuzelt } from './kayitlar/BelgeDuzelt.tsx';
import { belge, ornekHamVeri } from './ornek-ham-veri.ts';
import { finansAc, json, sunucuKur, YAZAN, YONETEN, type Istek } from './test-ortak.tsx';
import { YAZAR } from './plan/test-yardim.tsx';
import { finansiKur } from './veri.ts';

// 4947 madde 22, dilim 2: gider belgesinde birim ve bütçe kalemi. Departman ve tutarlar uydurmadır.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-20T09:00:00')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const BIRIMLER = { 'GET /finans/butce-birimleri': () => json(200, { birimler: [{ no: 4, ad: 'ORN Bakım' }, { no: 7, ad: 'ORN Kalite' }] }) };
const yazmalar = (i: readonly Istek[]) => i.filter((x) => x.yontem === 'POST');
const sar = (c: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici><MemoryRouter>{c}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
const formAc = (tur: OlayTuru) => { sar(<KayitCekmecesi acik tur={tur} finans={finansiKur(ornekHamVeri(), '2026-10-15')} kapat={() => undefined} sec={() => undefined} />); return within(screen.getByRole('dialog')); };
const yaz = (p: ReturnType<typeof within>, ad: RegExp | string, deger: string) => fireEvent.change(p.getByLabelText(ad), { target: { value: deger } });

describe('gider belgesinde birim ve bütçe kalemi', () => {
  it('alış formunda isteğe bağlıdır; seçilince belgeye yazılır, boş kalem hangi kaleme düşeceğini söyler', async () => {
    const istekler = sunucuKur(YAZAN, { ...BIRIMLER, 'POST /finans/belgeler/ekle': () => json(200, {}) });
    const p = formAc('alis');
    await p.findByRole('option', { name: 'ORN Bakım' });
    expect(p.getByRole('option', { name: 'Kategoriden: Üretim maliyeti' })).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kira' }));
    expect(p.getByRole('option', { name: 'Kategoriden: Genel yönetim' })).toBeTruthy();
    yaz(p, /^Tedarikçi/, 'Deneme Tedarik');
    yaz(p, /^Tutar/, '100');
    yaz(p, 'Birim', '4');
    yaz(p, 'Bütçe kalemi', 'egitim');
    fireEvent.click(p.getByRole('button', { name: 'Alışı kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ yon: 'gider', kategori: 'kira', butceBirimNo: 4, butceKalemi: 'egitim' });
  });

  it('satışta yoktur; KDV ödemesinde ve kredi taksitinde çizilmez, önce seçilmiş birim de gitmez', async () => {
    const istekler = sunucuKur(YAZAN, { ...BIRIMLER, 'POST /finans/belgeler/ekle': () => json(200, {}) });
    expect(formAc('satis').queryByLabelText('Birim')).toBeNull();
    cleanup();
    const p = formAc('sabit');
    await p.findByRole('option', { name: 'ORN Bakım' });
    yaz(p, 'Birim', '4');
    fireEvent.click(p.getByRole('button', { name: 'Kredi taksiti' }));
    expect(p.queryByLabelText('Birim')).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'KDV / vergi' }));
    expect(p.queryByLabelText('Birim')).toBeNull();
    yaz(p, /^Tutar/, '100');
    yaz(p, /^Hesap/, '1');
    fireEvent.click(p.getByRole('button', { name: 'Ödemeyi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ kategori: 'kdv_vergi', butceBirimNo: null, butceKalemi: null });
  });

  it('sunucunun birim hatası alanın altına düşer; liste alınamazsa form yine kaydeder', async () => {
    sunucuKur(YAZAN, { 'GET /finans/butce-birimleri': () => json(500, { kod: 'SUNUCU', mesaj: 'hata' }), 'POST /finans/belgeler/ekle': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Seçilen birim bulunamadı ya da kapatılmış.', alan: 'butceBirimNo' }) });
    const p = formAc('alis');
    expect(await p.findByText(/Birim listesi alınamadı/)).toBeTruthy();
    yaz(p, /^Tedarikçi/, 'Deneme Tedarik');
    yaz(p, /^Tutar/, '100');
    fireEvent.click(p.getByRole('button', { name: 'Alışı kaydet' }));
    await waitFor(() => expect(p.getByLabelText('Birim').getAttribute('aria-invalid')).toBe('true'));
  });

  it('düzeltmede kayıtlı değer gelir; kapatılmış departman listede yokken de seçili durur ve değişmeden geri gider', async () => {
    const ham = ornekHamVeri();
    const b = belge({ id: 90, yon: 'gider', kategori: 'mal_alimi', firmaId: 2, butceBirimNo: 9, butceKalemi: 'yatirim' });
    ham.belgeler = [...ham.belgeler, b];
    const istekler = sunucuKur(YAZAN, { ...BIRIMLER, 'POST /finans/belgeler/90/duzelt': () => json(200, {}) }, ham);
    sar(<BelgeDuzelt belge={b} finans={finansiKur(ham, '2026-10-15')} yetki={YAZAR} kapat={() => undefined} />);
    const p = within(screen.getByRole('dialog'));
    expect(await p.findByRole('option', { name: 'Kapatılmış departman (9)' })).toBeTruthy();
    expect([p.getByLabelText<HTMLSelectElement>('Birim').value, p.getByLabelText<HTMLSelectElement>('Bütçe kalemi').value]).toEqual(['9', 'yatirim']);
    yaz(p, 'Bütçe kalemi', '');
    fireEvent.click(p.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).toMatchObject({ butceBirimNo: 9, butceKalemi: null });
  });

  it('düzeltmede sunucunun birim hatası alanın altına düşer', async () => {
    const ham = ornekHamVeri();
    const b = belge({ id: 92, yon: 'gider', kategori: 'mal_alimi', firmaId: 2 });
    sunucuKur(YAZAN, { ...BIRIMLER, 'POST /finans/belgeler/92/duzelt': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Seçilen birim bulunamadı ya da kapatılmış.', alan: 'butceBirimNo' }) }, ham);
    sar(<BelgeDuzelt belge={b} finans={finansiKur(ham, '2026-10-15')} yetki={YAZAR} kapat={() => undefined} />);
    const p = within(screen.getByRole('dialog'));
    await p.findByRole('option', { name: 'ORN Bakım' });
    yaz(p, 'Birim', '4');
    fireEvent.click(p.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => expect(p.getByLabelText('Birim').getAttribute('aria-invalid')).toBe('true'));
  });

  it.each([['satış iadesi', { yon: 'gider', kategori: 'satis_iadesi', firmaId: 1 }], ['alış iadesi', { yon: 'gelir', kategori: 'alis_iadesi', firmaId: 2 }]] as const)('%s düzeltilir; alan yoktur, gövdeye de girmez', async (_ad, ek) => {
    const ham = ornekHamVeri();
    const b = belge({ id: 91, tur: 'iade', ...ek });
    const istekler = sunucuKur(YAZAN, { ...BIRIMLER, 'POST /finans/belgeler/91/duzelt': () => json(200, {}) }, ham);
    sar(<BelgeDuzelt belge={b} finans={finansiKur(ham, '2026-10-15')} yetki={YAZAR} kapat={() => undefined} />);
    const p = within(screen.getByRole('dialog'));
    expect(p.queryByLabelText('Birim')).toBeNull();
    yaz(p, 'Açıklama', 'ORN');
    fireEvent.click(p.getByRole('button', { name: 'Değişiklikleri kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]!.govde).not.toHaveProperty('butceBirimNo');
  });

  it('düzenli ödemede satırdan seçilir; tutar değişince birim korunur, kategori bütçe dışına dönünce boşalır', async () => {
    const istekler = sunucuKur(YONETEN, { ...BIRIMLER, 'POST /finans/duzenli-odemeler/1/guncelle': () => json(200, { duzenli: {} }) });
    finansAc('/finans/ayarlar?sekme=nakit');
    await screen.findByRole('option', { name: 'ORN Kalite' });
    fireEvent.change(screen.getByLabelText('Birim'), { target: { value: '7' } });
    const ayar = () => yazmalar(istekler).filter((i) => i.yol.startsWith('/finans/duzenli-odemeler'));
    await waitFor(() => expect(ayar()).toHaveLength(1));
    expect(ayar()[0]!.govde).toMatchObject({ ad: 'Kira', butceBirimNo: 7, butceKalemi: null });
    fireEvent.change(screen.getByLabelText('Bütçe kalemi'), { target: { value: 'yatirim' } });
    await waitFor(() => expect(ayar()).toHaveLength(2));
    expect(ayar()[1]!.govde).toMatchObject({ ad: 'Kira', butceKalemi: 'yatirim' });
    const dz = { ...ornekHamVeri().duzenliOdemeler[0]!, butceBirimNo: 7, butceKalemi: 'genel_yonetim' as const };
    expect(duzenliGuncelleKomutu(dz, 'tutar', '5').govde).toMatchObject({ butceBirimNo: 7, butceKalemi: 'genel_yonetim' });
    expect(duzenliGuncelleKomutu(dz, 'kalem', '').govde).toMatchObject({ butceBirimNo: 7, butceKalemi: null });
    const disari = duzenliGuncelleKomutu(dz, 'kategori', 'kredi_anapara');
    expect(disari.govde).toMatchObject({ butceBirimNo: null, butceKalemi: null });
    expect(disari.basari).toMatch(/birim ve bütçe kalemi kaldırıldı/);
    expect(duzenliGuncelleKomutu(dz, 'kategori', 'enerji').basari).toBe('Düzenli ödeme güncellendi.');
  });
});
