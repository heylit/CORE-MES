import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { YAZILAN_DURUR_ILETISI } from '../../../../ortak/arayuz/KayitHatasi.tsx';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { AktarPenceresi } from './AktarPenceresi.tsx';
import type { Hucre } from './yil-butcesi.ts';

afterEach(cleanup);
const hucre = (tutar: string, ay: number) => [{ birimNo: null, kalem: 'personel', ay, tutar }] as unknown as Hucre[];
type Aktar = Parameters<typeof AktarPenceresi>[0]['aktar'];
const pencere = (aktar: Aktar, tutar: string, surum: number, kapat: () => void, ay: number) => (
  <MemoryRouter><AktarPenceresi hucreler={hucre(tutar, ay)} birimler={[{ no: 4, ad: 'ORN Birim', kapali: false }]} ilkAy={7} surum={surum} kapat={kapat} aktar={aktar} /></MemoryRouter>
);
const ac = (aktar: Aktar, ay = 7) => {
  const kapat = vi.fn();
  const r = render(pencere(aktar, '100.00', 3, kapat, ay));
  const p = within(screen.getByRole('dialog'));
  const yaz = (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); };
  yaz(/^Nereden, kalem/, 'personel'); yaz(/^Nereye, birim/, '4'); yaz(/^Nereye, kalem/, 'personel'); yaz(/^Toplam tutar/, '80');
  return { p, yaz, kapat, bas: () => { fireEvent.click(p.getByRole('button', { name: /^Aktar/ })); }, yenile: (tutar: string, surum: number) => { r.rerender(pencere(aktar, tutar, surum, kapat, ay)); } };
};
const kopuk = () => new ApiHatasi(503, { kod: 'SUNUCU', mesaj: 'Sunucuya ulaşılamadı.' });

describe('Bütçe aktar penceresi (5502)', () => {
  it('cevap gelmezse yazılmış olabileceğini söyler; aynı aktarma aynı kimlik ve sürümle gider, bakiye düşmüş olsa da', async () => {
    const aktar = vi.fn<Aktar>().mockRejectedValueOnce(kopuk()).mockResolvedValue(undefined);
    const { p, bas, yenile, kapat } = ac(aktar);
    bas();
    expect(await p.findByText(/Aktarma yazılmış olabilir/)).toBeTruthy();
    yenile('20.00', 4);
    // Yazılmış olabilecek aktarma "bütçe yetmiyor" demez: kişi tutarı değiştirse ikinci bir aktarma olurdu.
    expect(p.queryByText(/bütçe var/)).toBeNull();
    expect(p.getByLabelText(/^Toplam tutar/).getAttribute('aria-invalid')).not.toBe('true');
    expect(within(p.getByRole('complementary', { name: 'Özet' })).getAllByText('₺80').length).toBeGreaterThan(0);
    bas();
    await waitFor(() => { expect(kapat).toHaveBeenCalledTimes(1); });
    expect(aktar.mock.calls[1]).toEqual(aktar.mock.calls[0]);
    expect(aktar.mock.calls[0]![0]).toMatchObject({ surum: 3, tutar: 80, aylar: [7, 8, 9, 10, 11, 12] });
  });

  it('cevapsız denemeden sonra değiştirilen aktarma yeni istektir: güncel sürüm, yeni kimlik', async () => {
    const aktar = vi.fn<Aktar>().mockRejectedValueOnce(kopuk()).mockResolvedValue(undefined);
    const { p, yaz, bas, yenile } = ac(aktar);
    bas();
    await p.findByText(/Aktarma yazılmış olabilir/);
    yenile('100.00', 4);
    yaz(/^Toplam tutar/, '70');
    bas();
    await waitFor(() => { expect(aktar).toHaveBeenCalledTimes(2); });
    expect(aktar.mock.calls[1]![0]).toMatchObject({ surum: 4, tutar: 70 });
    expect(aktar.mock.calls[1]![1]).not.toBe(aktar.mock.calls[0]![1]);
  });

  it('başkası bütçeyi değiştirince yazılanlar durur, sonraki basış yeni sürümle gider; aşan tutar yeni bakiyeyle durur', async () => {
    const aktar = vi.fn<Aktar>().mockRejectedValueOnce(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } })).mockResolvedValue(undefined);
    const { p, yaz, bas, yenile, kapat } = ac(aktar);
    bas();
    expect(await p.findByText(YAZILAN_DURUR_ILETISI)).toBeTruthy();
    expect(p.getByLabelText<HTMLInputElement>(/^Toplam tutar/).value).toBe('80');
    yenile('50.00', 9);
    bas();
    expect(p.getByText('Bu aylarda ₺50 bütçe var.')).toBeTruthy();
    expect(aktar).toHaveBeenCalledTimes(1);
    yaz(/^Toplam tutar/, '50');
    bas();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(aktar.mock.calls[1]![0]).toMatchObject({ surum: 9, tutar: 50 });
  });

  it('aynı anda iki gönderim ve basılı Ctrl+Enter tek istektir', async () => {
    let coz = (): void => undefined;
    const aktar = vi.fn<Aktar>(() => new Promise<void>((r) => { coz = r; }));
    const { p, yaz, kapat } = ac(aktar);
    const tutar = p.getByLabelText(/^Toplam tutar/), form = tutar.closest('form')!;
    yaz(/^Son ay/, '7');
    act(() => { form.requestSubmit(); form.requestSubmit(); });
    fireEvent.keyDown(tutar, { key: 'Enter', ctrlKey: true, repeat: true });
    expect(aktar).toHaveBeenCalledTimes(1);
    expect(aktar.mock.calls[0]![0].aylar).toEqual([7]);
    await act(async () => { coz(); await Promise.resolve(); });
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it('sunucunun alan reddi kendi kutusunda yazar', async () => {
    const { p, bas } = ac(vi.fn<Aktar>().mockRejectedValue(new ApiHatasi(400, { kod: 'DOGRULAMA', mesaj: 'Kapatılmış birime aktarılmaz.', alan: 'hedef.birimNo' })));
    bas();
    await waitFor(() => { expect(p.getByLabelText(/^Nereye, kalem/).getAttribute('aria-invalid')).toBe('true'); });
    expect(p.getAllByText('Kapatılmış birime aktarılmaz.')).toHaveLength(1);
  });

  it('ilk ay son ayı geçince son ay onunla yürür ve öyle gider', async () => {
    const aktar = vi.fn<Aktar>().mockResolvedValue(undefined);
    const { p, yaz, bas } = ac(aktar, 10);
    yaz(/^Son ay/, '8'); yaz(/^İlk ay/, '10');
    expect(p.getByLabelText<HTMLSelectElement>(/^Son ay/).value).toBe('10');
    bas();
    await waitFor(() => { expect(aktar).toHaveBeenCalledTimes(1); });
    expect(aktar.mock.calls[0]![0].aylar).toEqual([10]);
  });
});
