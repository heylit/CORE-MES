import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { kmAc, kmAramasi, MUAYENECI, OKUYAN, YONETICI, type TestKayitlari } from '../test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const KAYITLAR: TestKayitlari = {
  ncr: [
    { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'ORN-P1', hataTipi: 'Boyutsal', tanim: 'ORN çap', miktar: 4 },
    { _id: 'n2', no: 'NCR-2026-0002', tarih: '2026-10-02', durum: 'DÖF açıldı', mrb: 'Hurda', parcaNo: 'ORN-P2', hataTipi: 'Montaj' },
    { _id: 'n3', no: 'NCR-2026-0003', tarih: '2026-10-03', durum: 'MRB değerlendirmesinde', mrb: 'Hurda', parcaNo: 'ORN-P1' },
    { _id: 'n4', no: 'NCR-2026-0004', tarih: '2026-10-04', durum: 'Kapalı', mrb: 'Hurda', parcaNo: 'ORN-P1' },
    { _id: 'n5', no: 'NCR-2026-0005', tarih: '2026-10-05', durum: 'Açık', parcaNo: 'ORN-P5' },
  ],
  capa: [
    { _id: 'c1', no: 'DOF-2026-0001', baslik: 'ORN sapma', ncrRef: 'n2', durum: 'Açık', acilis: '2025-01-01', termin: '2025-02-01', sorumlu: 'ORN kişi', adim: 3 },
    { _id: 'c2', no: 'DOF-2026-0002', baslik: 'ORN denetim', durum: 'Açık', acilis: '2026-10-06', termin: '2999-01-01', adim: 0 },
  ],
  vir: [{ _id: 'v1', no: 'VIR-2026-0001', ncrRef: 'n5', durum: 'Müşteride', gonderim: '2026-10-05', talep: 'Tamir', parcaNo: 'ORN-P5' }],
};
const cipler = async () => { const g = await screen.findByRole('group', { name: 'Aşama' }); return within(g).getAllByRole('button'); };
const satirlar = () => within(screen.getByRole('table', { name: 'Uygunsuzluklar' })).getAllByRole('row').slice(1);
const ara = (m: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Uygunsuzluklarda ara' }), { target: { value: m } }); };

describe('Uygunsuzluk listesi (5365 KM4, KT3)', () => {
  it.each([[''], ['ORN-P1']])('çipteki sayı o çipin satır sayısıdır (arama: "%s")', async (aranan) => {
    kmAc('uygunsuzluklar', YONETICI, KAYITLAR);
    await screen.findByText('NCR-2026-0001');
    if (aranan) { ara(aranan); await waitFor(() => { expect(screen.queryByText('NCR-2026-0002')).toBeNull(); }); }
    const adlar = (await cipler()).map((c) => c.textContent ?? '');
    expect(adlar).toEqual(aranan ? ['Açık 2', 'Karar bekliyor 1', 'Kapanış bekliyor 1', 'Kapalı 1'] : ['Açık 5', 'Karar bekliyor 1', 'Müşteri onayı 1', 'DÖF sürüyor 2', 'Kapanış bekliyor 1', 'Geciken 1', 'Kapalı 1']);
    for (const ad of adlar) {
      fireEvent.click((await cipler()).find((c) => c.textContent === ad)!);
      await waitFor(() => { expect(satirlar(), ad).toHaveLength(Number(/\d+$/.exec(ad)![0])); });
    }
  });

  it('şeritteki sayı, uygunsuzluğu kapanmış ama DÖF\'ü süren satır dahil, Açık çipindekidir', async () => {
    const s = kmAc('uygunsuzluklar', YONETICI, { ...KAYITLAR, capa: [...KAYITLAR.capa!, { _id: 'c3', no: 'DOF-2026-0003', ncrRef: 'n4', durum: 'Açık', termin: '2999-01-01' }] });
    await screen.findByText('NCR-2026-0001');
    expect((await cipler())[0]!.textContent).toBe('Açık 6');
    await waitFor(() => { expect(s.serit.sayaclar).toMatchObject({ ncr: 6 }); });
  });

  it('uygunsuzluk, DÖF ve müşteri onayı tek satırdadır; bağsız DÖF kendi satırıdır', async () => {
    kmAc('uygunsuzluklar', YONETICI, KAYITLAR);
    const s = async (no: string) => (await screen.findByText(no)).closest('tr')!.textContent;
    expect(await s('NCR-2026-0002')).toMatch(/DÖF gecikti.*DÖF 3\/8.*ORN kişi/);
    expect(await s('NCR-2026-0005')).toMatch(/Müşteri onayı.*Müşteride/);
    expect(await s('DOF-2026-0002')).toMatch(/ORN denetim.*DÖF sürüyor/);
    expect(screen.queryByText('DOF-2026-0001')).toBeNull();
  });

  it('bağlı DÖF ve VIR numarasıyla uygunsuzluk bulunur; süzgeç ve arama adrestedir', async () => {
    kmAc('uygunsuzluklar', YONETICI, KAYITLAR);
    await screen.findByText('NCR-2026-0001');
    ara('dof-2026-0001');
    await waitFor(() => { expect(satirlar()).toHaveLength(1); });
    expect(screen.getByText('NCR-2026-0002')).toBeTruthy();
    fireEvent.click((await cipler()).find((c) => c.textContent === 'Geciken 1')!);
    await waitFor(() => { expect(new URLSearchParams(kmAramasi()).get('suzgec')).toBe('geciken'); });
    cleanup();
    kmAc('uygunsuzluklar?suzgec=kapali', YONETICI, KAYITLAR);
    expect(await screen.findByText('NCR-2026-0004')).toBeTruthy();
    expect(satirlar()).toHaveLength(1);
  });

  it('bağlı kaydın bağlantısı uygunsuzluğun penceresini açar; kayıt kalktıysa söyler', async () => {
    kmAc('uygunsuzluklar?ac=v1', YONETICI, KAYITLAR);
    expect(await screen.findByRole('dialog', { name: /NCR-2026-0005/ })).toBeTruthy();
    cleanup();
    kmAc('uygunsuzluklar?ac=yok', YONETICI, KAYITLAR);
    expect(await screen.findByText('Bu kayıt artık yok.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hiç kayıt yoksa öyle yazar', async () => {
    kmAc('uygunsuzluklar', OKUYAN, {});
    expect(await screen.findByText('Henüz uygunsuzluk kaydı yok.')).toBeTruthy();
  });

  it('T5: kapanmış kayıtta kırmızı kalan adet yalnız onay yetkilisine okunur ve yazar', async () => {
    const uc = (_y: string, yol: string) => (yol === '/kalite-merkezi/kirmizi-kalanlar' ? new Response(JSON.stringify({ kalanlar: [{ kimlik: 'n4', miktar: '1.5' }] })) : null);
    const e = kmAc('uygunsuzluklar?suzgec=kapali', YONETICI, KAYITLAR, { uc });
    await waitFor(() => { expect(screen.getByText('NCR-2026-0004').closest('tr')!.textContent).toContain('1,5 adet kırmızı kaldı'); });
    expect(e.fetch.mock.calls.some(([a]) => a.includes('kirmizi-kalanlar'))).toBe(true);
    cleanup();
    const m = kmAc('uygunsuzluklar?suzgec=kapali', MUAYENECI, KAYITLAR, { uc });
    await screen.findByText('NCR-2026-0004');
    expect(m.fetch.mock.calls.some(([a]) => a.includes('kirmizi-kalanlar'))).toBe(false);
  });
});
