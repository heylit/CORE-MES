import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { backend, S } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { bosBantAyarlari } from '../merkez/belge-pdf.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';

// 4441 a madde 6-7: Teklif Talep Formu penceresinde düzenleme alanları kapalı gelir, "Düzenle" açar; kalem bilgisi (istenen teslim,
// forma özel açıklama) kaydedilir. Kilitli talepte alanlar salt okunur, kaydetme yok.
const TALEP = 'ORN-talep-441';
const talep = (status: PurchaseRequest['status']) => ({
  id: TALEP, no: 'ST-ORN-1', status, needDate: '2026-12-30',
  items: [
    { id: 'k1', name: 'ORN-MIL-40', spec: '', qty: 12, unit: 'adet', formTeslim: '2026-12-20', formAciklama: 'ORN pahlı' },
    { id: 'k2', name: 'ORN-PUL-8', spec: '', qty: 4, unit: 'adet' },
  ],
}) as unknown as PurchaseRequest;
const BELGE = { html: '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>', pdf: null, formTalepId: TALEP };
const ac = () => render(<MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" html={BELGE} kapat={() => undefined} /></BildirimSaglayici></MemoryRouter>);

afterEach(() => { cleanup(); vi.restoreAllMocks(); delete S.requests[TALEP]; });

describe('Teklif Talep Formu Düzenle paneli', () => {
  it('pencere düzenleme alanları kapalı açılır; Düzenle açar ve kapatır; formTalepId yoksa Düzenle yok', () => {
    S.requests[TALEP] = talep('rfq');
    const { unmount } = ac();
    const dugme = screen.getByRole('button', { name: 'Düzenle' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Formu düzenle' })).toBeNull();
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    fireEvent.click(dugme);
    expect(dugme.getAttribute('aria-expanded')).toBe('true');
    const panel = screen.getByRole('region', { name: 'Formu düzenle' });
    expect(within(panel).getAllByLabelText('İstenen teslim').map((x) => (x as HTMLInputElement).value)).toEqual(['2026-12-20', '']);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    fireEvent.click(dugme);
    expect(screen.queryByRole('region', { name: 'Formu düzenle' })).toBeNull();
    unmount();
    render(<MemoryRouter><BelgePenceresi baslik="Teklif Talep Formu" html={{ ...BELGE, formTalepId: undefined }} kapat={() => undefined} /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });

  it('Test 22: değişmeyen formda Kaydet pasif; değişen kalemler gönderilir (boş tarih null, açıklama kırpılır)', async () => {
    S.requests[TALEP] = talep('eval');
    const yaz = vi.spyOn(backend, 'formKalemleriYaz').mockResolvedValue(true);
    ac();
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const panel = screen.getByRole('region', { name: 'Formu düzenle' });
    const kaydet = within(panel).getByRole('button', { name: 'Kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    const [t1, t2] = within(panel).getAllByLabelText('İstenen teslim');
    const [a1, a2] = within(panel).getAllByLabelText('Forma özel açıklama');
    fireEvent.change(t1!, { target: { value: '' } });
    fireEvent.change(a2!, { target: { value: '  ORN 2RS  ' } });
    fireEvent.change(t2!, { target: { value: '2026-12-24' } });
    expect((a1 as HTMLInputElement).maxLength).toBe(500);
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yaz).toHaveBeenCalledOnce(); });
    expect(yaz).toHaveBeenCalledWith(TALEP, [
      { kalemId: 'k1', istenenTeslim: null, aciklama: 'ORN pahlı' },
      { kalemId: 'k2', istenenTeslim: '2026-12-24', aciklama: 'ORN 2RS' },
    ]);
  });

  it('kilitli talepte (onayda) alanlar salt okunur, Kaydet yok', () => {
    S.requests[TALEP] = talep('approval');
    ac();
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const panel = screen.getByRole('region', { name: 'Formu düzenle' });
    expect(within(panel).getAllByRole('group').every((f) => (f as HTMLFieldSetElement).disabled)).toBe(true);
    expect(within(panel).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(within(panel).getByText(/kalem bilgisi değişmez/)).toBeTruthy();
  });

  it('Test 19: boş bant ayarı ve logo basılmayan notla ve ayar bağlantısıyla söylenir; kâğıda girmez; dolu ayarda not yok', () => {
    expect(bosBantAyarlari({ dokNo: 'ORN-F-01', revTarihi: ' ', revNo: '', gizlilik: 'TASNİF DIŞI' }, null)).toEqual(['Revizyon Tarihi', 'Revizyon No', 'Logo']);
    expect(bosBantAyarlari({ dokNo: 'a', revTarihi: 'b', revNo: 'c', gizlilik: 'd' }, 'data:image/png;base64,AA==')).toEqual([]);
    const { unmount } = render(<MemoryRouter><BelgePenceresi baslik="Teklif Talep Formu" html={{ ...BELGE, bosAyarlar: ['Revizyon No', 'Logo'] }} kapat={() => undefined} /></MemoryRouter>);
    const not = screen.getByRole('note');
    expect(not.textContent).toContain('Formun ayarında boş: Revizyon No, Logo.');
    expect(within(not).getByRole('link', { name: 'Sistem Ayarları > Formlar' }).getAttribute('href')).toBe('/ayarlar?sekme=formlar');
    expect(within(not).getByRole('link', { name: 'Sistem Ayarları > Genel (logo)' }).getAttribute('href')).toBe('/ayarlar?sekme=genel');
    expect(screen.getByLabelText('Teklif Talep Formu ön izlemesi').textContent).not.toContain('Formun ayarında');
    unmount();
    render(<MemoryRouter><BelgePenceresi baslik="Teklif Talep Formu" html={{ ...BELGE, bosAyarlar: [] }} kapat={() => undefined} /></MemoryRouter>);
    expect(screen.queryByRole('note')).toBeNull();
  });
});
