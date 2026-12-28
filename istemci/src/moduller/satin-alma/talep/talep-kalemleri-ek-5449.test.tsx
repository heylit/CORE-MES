import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { OnTalep, Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { csvIndir } from '../../../ortak/veri/csv.ts';
import { kalemNerede, talepTermini } from './nerede.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

vi.mock('../../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Kalem = Talebim['kalemler'][number];
const kalem = (ad: string, ek: Partial<Kalem> = {}): Kalem => ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-ORN-${String(n)}`, baslik: `ORN konu ${String(n)}`, durum: 'siparis_verildi',
  ihtiyacTarihi: '2027-01-11', olusturma: `2026-10-${String(30 - n)}T08:00:00Z`, uretimEmriNo: null, kaynak: 'elle', kalemler: [kalem('ORN pul')], ...ek,
});
let LISTE: Talebim[] = [];
const PLAN: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' }, miktar: 6, birim: 'adet', gerekenTarih: '2026-11-10',
  emirler: ['UE-ORN-11'], stokBilinmiyor: false, hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 },
};
async function ac() {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres.includes('/satin-alma-taleplerim?')) return json(200, { talepler: LISTE, toplam: LISTE.length } satisfies TaleplerimCevabi);
    if (adres.includes('/satin-alma-on-talepleri')) return json(200, { onTalepler: [PLAN], yoksayilanlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler: ['satin-alma.talep-ac', 'satin-alma.on-talep', 'satin-alma.oku', 'satin-alma.yaz', 'sayfa.taleplerim'] });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler?durum=hepsi']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  await within(await screen.findByRole('table', { name: 'Talepler' })).findAllByText(/ORN konu 1/);
  fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
  await screen.findAllByText(/ORN konu 2/);
}
const satirlar = () => [...document.querySelectorAll<HTMLElement>('table[aria-label="Talepler"] > tbody > tr')];
const kalemMi = (r: HTMLElement) => r.matches('[data-tur~="kalem"]');
const ust = (n: number) => satirlar().find((r) => !kalemMi(r) && r.textContent.includes(`ST-ORN-${String(n)}`))!;
const hucre = (r: HTMLElement, s: string) => r.querySelector(`td[data-sutun="${s}"]`)?.textContent ?? null;
const kalemler = () => satirlar().filter(kalemMi);
const ok = (r: HTMLElement) => r.querySelector<HTMLElement>('button[aria-expanded]')!;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const rozetTonu = (r: HTMLElement) => r.querySelector('td[data-sutun="termin"] .tc-rozet')?.className.match(/tc-rozet-(hata|pasif)/)?.[1];

describe('5449 kalemi kısmen gelmiş talep', () => {
  it('bütünü gelen kalem "Geldi" okunur ve gecikmesi kırmızı durmaz; bekleyeni geç olmayan talebin rozeti de kırmızı değildir', async () => {
    LISTE = [
      talep(1, { kalemler: [
        kalem('ORN levha', { siparisTermini: '2027-01-14', gelenMiktar: '4' }), kalem('ORN rulman', { siparisTermini: '2027-01-11', gelenMiktar: null }),
      ] }),
      talep(2, { kalemler: [kalem('ORN cıvata', { siparisTermini: '2027-01-14', gelenMiktar: '1' })] }),
    ];
    await ac();
    fireEvent.click(ok(ust(1)));
    const [gelen, bekleyen] = kalemler() as [HTMLElement, HTMLElement];
    expect([hucre(gelen, 'durum'), hucre(bekleyen, 'durum')]).toEqual(['Geldi', 'Siparişte']);
    expect([rozetTonu(gelen), rozetTonu(ust(2))]).toEqual(['pasif', 'hata']);
    expect(rozetTonu(ust(1))).not.toBe('hata');
  });
});

describe('5449 açık kalemler seçimi ve dışa aktarmayı değiştirmez', () => {
  const iki = () => [1, 2].map((n) => talep(n, { durum: 'taslak', kalemler: [kalem('ORN pul'), kalem('ORN somun')] }));

  it('birleştirme seçiminde kalem satırının kutusu yoktur, hepsini seç yalnız talepleri sayar', async () => {
    LISTE = iki();
    await ac();
    fireEvent.click(screen.getByRole('button', { name: /^Satın almada/ }));
    await waitFor(() => { expect(document.querySelector('table[aria-label="Talepler"] thead input[type="checkbox"]')).toBeTruthy(); });
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toHaveLength(4);
    expect(kalemler().flatMap((r) => [...r.querySelectorAll('input[type="checkbox"]')])).toEqual([]);
    fireEvent.click(document.querySelector('table[aria-label="Talepler"] thead input[type="checkbox"]')!);
    expect(document.querySelectorAll('table[aria-label="Talepler"] tbody input[type="checkbox"]:checked')).toHaveLength(2);
    expect(screen.getByText(/^2 .*seçili/)).toBeTruthy();
  });

  it('CSV talep başına bir satırdır, termin kendi sütunundadır', async () => {
    LISTE = [talep(1, { kalemler: [kalem('ORN levha', { siparisTermini: '2027-01-14' }), kalem('ORN pul')] }), talep(2, { durum: 'taslak' })];
    await ac();
    fireEvent.click(screen.getByRole('button', { name: 'Kalemleri aç', hidden: true }));
    expect(kalemler()).toHaveLength(3);
    fireEvent.click(within(screen.getByRole('group', { name: 'Tablo seçenekleri', hidden: true })).getByRole('button', { name: 'CSV dışa aktar', hidden: true }));
    const [, basliklar, satirlari] = vi.mocked(csvIndir).mock.lastCall!;
    const alan = (baslik: string) => satirlari.map((s) => s[basliklar.indexOf(baslik)]);
    expect(alan('Talep no').filter((n) => String(n).startsWith('ST-'))).toEqual(['ST-ORN-1', 'ST-ORN-2']);
    expect([satirlari.length, alan('Termin tarihi')[0], alan('Termin tarihi')[1] ?? null]).toEqual([3, '2027-01-14', null]);
  });
});

describe('5449 ikinci tur: gelen ve siparişteki kalem', () => {
  it('miktarı yazılmamış kalem gelmiş sayılmaz', () => {
    const t = talep(1, { kalemler: [kalem('ORN kaplama', { miktar: null, siparisTermini: '2027-01-14' })] });
    expect(kalemNerede(t, t.kalemler[0]!).metin).toBe('Siparişte');
    expect(talepTermini(t)).toMatchObject({ geldi: false, gecGun: 3 });
  });

  it('şartlı alternatif izni bekleyen siparişteki kalem siparişsiz sayılmaz', () => {
    const izinli = kalem('ORN mil', { siparisTermini: '2027-01-14', sartliAlternatifler: [{ izin: null }] as unknown as NonNullable<Kalem['sartliAlternatifler']> });
    expect(talepTermini(talep(1, { kalemler: [izinli, kalem('ORN burç', { siparisTermini: '2027-01-10' })] }))).toMatchObject({ gun: '2027-01-14', siparisli: 2, gecKalem: 1 });
  });

  it('öteki durumlarda kaç talep olduğu seçili kaynağa göre sayılır', async () => {
    LISTE = [talep(1), talep(2, { baslik: 'ORN konu 2' })];
    await ac();
    fireEvent.click(within(screen.getByRole('group', { name: 'Kaynak' })).getByRole('button', { name: 'Logo\'dan gelen' }));
    fireEvent.click(screen.getByRole('button', { name: /^İptal/ }));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ORN pul' } });
    expect(await screen.findByText(/süzge.* talep yok\.$/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hepsinde göster' })).toBeNull();
  });
});
