import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { kayitYazmalari, kmAc, kmBildirimDuzenle, kmGit, YONETICI, type TestKayitlari } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const cift = (kisaltma: string, govde: Record<string, unknown>) => [1, 2].map((n) => ({
  _id: `${kisaltma}${String(n)}`, no: `${kisaltma.toUpperCase()}-000${String(n)}`, tarih: '2026-10-01', parcaNo: `P-${String(n)}`, ...govde,
}));

const adimdan = (bolum: RegExp, ad: string) => async () => { fireEvent.click(within(await screen.findByRole('region', { name: bolum })).getByRole('button', { name: ad })); };
// Aynı görünümde adres öteki kayda geçer (genel arama ve bildirim `?ac=` ile açar); form öteki kaydın olmalıdır.
const FORMLAR: { gorunum: string; kayitlar: TestKayitlari; alan: RegExp; kalan: string; duzenle?: () => Promise<void> }[] = [
  { gorunum: 'uygunsuzluklar', kayitlar: { ncr: cift('n', { durum: 'Açık' }) }, alan: /^Parça no/, kalan: 'P-2', duzenle: kmBildirimDuzenle },
  { gorunum: 'uygunsuzluklar', kayitlar: { vir: cift('v', { durum: 'Taslak' }) }, alan: /^Parça no/, kalan: 'P-2', duzenle: adimdan(/^Müşteri onayı/, 'Talep formunu aç') },
  { gorunum: 'kayitlar', kayitlar: { lot: [1, 2].map((n) => ({ ...cift('l', { N: 100 })[n - 1]!, parcaAdi: `Mil ${String(n)}` })) }, alan: /^Parça adı/, kalan: 'Mil 2' },
  { gorunum: 'muayeneler', kayitlar: { insp: cift('i', { tur: 'Final', sonuc: 'Devam ediyor', chars: [] }) }, alan: /^Parça no/, kalan: 'P-2' },
  { gorunum: 'uygunsuzluklar', kayitlar: { capa: [1, 2].map((n) => ({ _id: `c${String(n)}`, no: `C-000${String(n)}`, baslik: `Sapma ${String(n)}`, durum: 'Açık' })) }, alan: /^Problem başlığı/, kalan: 'Sapma 2', duzenle: adimdan(/^DÖF/, 'DÖF formunu aç') },
  { gorunum: 'tedarikciler', kayitlar: { sup: [1, 2].map((n) => ({ _id: `s${String(n)}`, kod: `T-${String(n)}`, ad: `Deneme ${String(n)}`, onay: 'Onaylı' })) }, alan: /^Firma adı/, kalan: 'Deneme 2', duzenle: async () => { fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' })); } },
];

describe('Açık form varken adres öteki kayda geçince (5295)', () => {
  it.each(FORMLAR)('$gorunum $alan: öteki kaydın alanları gelir, yazılan ona taşınmaz', async ({ gorunum, kayitlar, alan, kalan, duzenle }) => {
    const [ilk, oteki] = Object.values(kayitlar)[0] as { _id: string }[];
    kmAc(`${gorunum}?ac=${ilk!._id}`, YONETICI, kayitlar);
    await duzenle?.();
    fireEvent.change(await screen.findByLabelText(alan), { target: { value: 'ORN yazılan' } });
    kmGit(`${gorunum}?ac=${oteki!._id}`);
    if (duzenle) { await screen.findByRole('dialog', { name: /[NVC]-0002|Deneme 2/ }); await duzenle(); }
    await waitFor(() => { expect((screen.getByLabelText(alan) as HTMLInputElement).value).toBe(kalan); });
  });

  it('DÖF: Kaydet ekranda görünen kayda yazar', async () => {
    const dof = (n: number) => ({
      _id: `c${String(n)}`, no: `C-000${String(n)}`, baslik: `Sapma ${String(n)}`, acilis: '2026-10-01', termin: '2026-11-01', sorumlu: 'Deneme', durum: 'Açık', adim: 2,
    });
    const { yazmalar } = kmAc('uygunsuzluklar?ac=c1', YONETICI, { capa: [dof(1), dof(2)] });
    await screen.findByRole('dialog', { name: /C-0001/ });
    kmGit('uygunsuzluklar?ac=c2');
    await screen.findByRole('dialog', { name: /C-0002/ });
    fireEvent.click(within(screen.getByRole('group', { name: '8D adımları' })).getByRole('button', { name: /^3 / }));
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    await waitFor(() => { expect(kayitYazmalari(yazmalar, 'capa')).toHaveLength(1); });
    const [yazma] = kayitYazmalari(yazmalar, 'capa');
    expect(yazma!.yol).toContain('/kayitlar/capa/c2/');
    expect(JSON.stringify(yazma!.govde)).toContain('Sapma 2');
  });
});
