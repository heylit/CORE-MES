import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { backend, S } from '../merkez/store.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { bosBantAyarlari } from '../merkez/belge-pdf.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';

// 4441 a madde 6-7 ve D9 (kullanıcı 17:31Z madde 2, karar 4462 b): Teklif Talep Formu önce "Teklif detayları" ön formuyla, kâğıdın
// yanında açılır; kalem bilgisi (istenen teslim, forma özel açıklama) orada kaydedilir ve kâğıt yenilenir, "Formu göster" yalnız kâğıda
// geçer. Kilitli talepte ön form yoktur, kâğıt açılır.
const TALEP = 'ORN-talep-441';
const talep = (status: PurchaseRequest['status']) => ({
  id: TALEP, no: 'ST-ORN-1', rfqNo: 'RFQ-ORN-1', title: 'ORN mil', status, needDate: '2026-12-30',
  rfqs: [{ supplierId: '7', sentAt: '2026-12-10', dueDate: '2026-12-19' }],
  items: [
    { id: 'k1', name: 'ORN-MIL-40', spec: '', qty: 12, unit: 'adet', formTeslim: '2026-12-20', formAciklama: 'ORN pahlı' },
    { id: 'k2', name: 'ORN-PUL-8', spec: '', qty: 4, unit: 'adet' },
  ],
}) as unknown as PurchaseRequest;
const BELGE = { html: '<div class="doc doc-istek doc-ekf"><b>ORN kâğıt</b></div>', pdf: null, formTalepId: TALEP };
const ac = () => render(<MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" html={BELGE} kapat={() => undefined} /></BildirimSaglayici></MemoryRouter>);

afterEach(() => { cleanup(); vi.restoreAllMocks(); delete S.requests[TALEP]; });

describe('Teklif Talep Formu: Teklif detayları ön formu', () => {
  const ozellik = (html: typeof BELGE | null, eposta?: () => void) => (
    <MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" html={html} kapat={() => undefined} {...(eposta ? { eposta } : {})} /></BildirimSaglayici></MemoryRouter>
  );
  it('önce ön form kâğıdın yanında (E-posta ve Yazdır yok); Formu göster yalnız kâğıda geçer, Teklif detayları geri döner; yeniden açılınca ön form; formTalepId yoksa ön form yok', async () => {
    S.requests[TALEP] = talep('rfq');
    const { rerender, unmount } = render(ozellik(BELGE, () => undefined));
    const panel = screen.getByRole('form', { name: 'Teklif detayları' });
    expect(within(panel).getByText('RFQ-ORN-1 · ORN mil')).toBeTruthy();
    expect(within(panel).getAllByLabelText('İstenen teslim').map((x) => (x as HTMLInputElement).value)).toEqual(['2026-12-20', '']);
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'E-posta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yazdır / PDF' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Formu göster' }));
    await waitFor(() => { expect(screen.getByText('ORN kâğıt')).toBeTruthy(); });
    expect(screen.queryByRole('form', { name: 'Teklif detayları' })).toBeNull();
    expect(screen.getByRole('button', { name: 'E-posta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yazdır / PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Teklif detayları' }));
    expect(screen.getByRole('form', { name: 'Teklif detayları' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Formu göster' }));
    await waitFor(() => { expect(screen.queryByRole('form', { name: 'Teklif detayları' })).toBeNull(); });
    rerender(ozellik(null));
    rerender(ozellik(BELGE));
    expect(screen.getByRole('form', { name: 'Teklif detayları' })).toBeTruthy();
    unmount();
    render(ozellik({ ...BELGE, formTalepId: undefined } as unknown as typeof BELGE));
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teklif detayları' })).toBeNull();
  });

  it('sunucu belgesinde ön form tedarikçiyi ve o firmanın son teklif tarihini gösterir', () => {
    S.requests[TALEP] = talep('rfq');
    S.suppliers['7'] = { id: '7', name: 'ORN Tedarik A' } as unknown as (typeof S.suppliers)[string];
    try {
      render(ozellik({ ...BELGE, pdf: { tur: 'teklif-talebi', talepId: TALEP, firmaId: 7, no: 'RFQ-ORN-1' } } as unknown as typeof BELGE));
      const ozet = screen.getByRole('form', { name: 'Teklif detayları' }).querySelector('dl')!;
      expect([...ozet.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['RFQ-ORN-1 · ORN mil', 'ORN Tedarik A', '19.12.2026']);
      // Test bakışı (D9): iki firmaya istenmiş talepte her firmanın ön formu kendi son tarihini gösterir (ilk satırı değil).
      cleanup();
      S.requests[TALEP] = { ...talep('rfq'), rfqs: [{ supplierId: '7', sentAt: '2026-12-10', dueDate: '2026-12-19' }, { supplierId: '8', sentAt: '2026-12-11', dueDate: '2026-12-23' }] };
      S.suppliers['8'] = { id: '8', name: 'ORN Tedarik B' } as unknown as (typeof S.suppliers)[string];
      render(ozellik({ ...BELGE, pdf: { tur: 'teklif-talebi', talepId: TALEP, firmaId: 8, no: 'RFQ-ORN-1' } } as unknown as typeof BELGE));
      const ozetB = screen.getByRole('form', { name: 'Teklif detayları' }).querySelector('dl')!;
      expect([...ozetB.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['RFQ-ORN-1 · ORN mil', 'ORN Tedarik B', '23.12.2026']);
    } finally {
      delete S.suppliers['7'];
      delete S.suppliers['8'];
    }
  });

  it('Test 22: değişmeyen formda Kaydet pasif; değişen kalemler gönderilir (boş tarih null, açıklama kırpılır); "Formu göster" önce kaydedip kâğıda geçer, kayıt olmazsa ön formda kalır', async () => {
    S.requests[TALEP] = talep('eval');
    const yaz = vi.spyOn(backend, 'formKalemleriYaz').mockResolvedValueOnce(false).mockResolvedValue(true);
    ac();
    const panel = screen.getByRole('form', { name: 'Teklif detayları' });
    const kaydet = within(panel).getByRole('button', { name: 'Kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    const [t1, t2] = within(panel).getAllByLabelText('İstenen teslim');
    const [a1, a2] = within(panel).getAllByLabelText('Forma özel açıklama');
    fireEvent.change(t1!, { target: { value: '' } });
    fireEvent.change(a2!, { target: { value: '  ORN 2RS  ' } });
    fireEvent.change(t2!, { target: { value: '2026-12-24' } });
    expect((a1 as HTMLInputElement).maxLength).toBe(500);
    const devam = screen.getByRole('button', { name: 'Formu göster' });
    fireEvent.click(devam);
    await waitFor(() => { expect(yaz).toHaveBeenCalledOnce(); });
    expect(yaz).toHaveBeenCalledWith(TALEP, [
      { kalemId: 'k1', istenenTeslim: null, aciklama: 'ORN pahlı' },
      { kalemId: 'k2', istenenTeslim: '2026-12-24', aciklama: 'ORN 2RS' },
    ]);
    await waitFor(() => { expect((devam as HTMLButtonElement).disabled).toBe(false); });
    expect(screen.getByRole('form', { name: 'Teklif detayları' })).toBeTruthy();
    fireEvent.click(devam);
    await waitFor(() => { expect(screen.getByText('ORN kâğıt')).toBeTruthy(); });
    expect(yaz).toHaveBeenCalledTimes(2);
  });

  it('ön formda kayıt yandaki kâğıdı sunucudan yeniden ister (PDF\'e basılacak hâli)', async () => {
    S.requests[TALEP] = talep('rfq');
    vi.spyOn(backend, 'formKalemleriYaz').mockResolvedValue(true);
    const kagitlar: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      if (adres.includes('/kagit')) kagitlar.push(adres);
      return new Response(JSON.stringify({ kod: 'YETKISIZ', mesaj: 'ORN' }), { status: 403 });
    }));
    try {
      render(<MemoryRouter><BildirimSaglayici><BelgePenceresi baslik="Teklif Talep Formu" kapat={() => undefined}
        html={{ ...BELGE, pdf: { tur: 'teklif-talebi', talepId: TALEP, firmaId: 7, no: 'RFQ-ORN-1' } } as unknown as typeof BELGE} /></BildirimSaglayici></MemoryRouter>);
      await waitFor(() => { expect(kagitlar).toHaveLength(1); });
      const panel = screen.getByRole('form', { name: 'Teklif detayları' });
      fireEvent.change(within(panel).getAllByLabelText('Forma özel açıklama')[1]!, { target: { value: 'ORN yeni' } });
      fireEvent.click(within(panel).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => { expect(kagitlar).toHaveLength(2); });
      expect(kagitlar[1]).toBe(kagitlar[0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('kilitli talepte (onayda) ön form yok: kâğıt açılır, Teklif detayları düğmesi yok', () => {
    S.requests[TALEP] = talep('approval');
    ac();
    expect(screen.queryByRole('form', { name: 'Teklif detayları' })).toBeNull();
    expect(screen.getByText('ORN kâğıt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teklif detayları' })).toBeNull();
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
