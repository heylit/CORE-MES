import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { OnTalep, Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kalem = (ad: string, ek: Partial<Talebim['kalemler'][number]> = {}): Talebim['kalemler'][number] =>
  ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const kod = (k: string) => ({ malzeme: { kalite: null, durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [], kod: k } });
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-ORN-${String(n)}`, baslik: `ORN konu ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-10-09T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler: [kalem('ORN pul')], ...ek,
});
const LISTE: Talebim[] = [
  talep(1, { proje: { id: 5, kod: 'ORN-PRJ-24', ad: 'Işıklı gövde' }, kalemler: [kalem('Çelik çubuk 024', kod('HM-00731'))] }),
  talep(2, { kategori: 'Sarf', oncelik: 'acil', talepEdenAdi: 'Deneme Kişi', ihtiyacTarihi: '2027-02-14' }),
  talep(3, { durum: 'siparis_verildi', siparisler: [{ no: 'SP-ORN-9', teslimDurumu: 'bekleniyor' }], kalemler: [kalem('ORN levha', { siparisTermini: '2027-03-05', fasonAdim: 'UE-ORN-7 · Op 30' })] }),
];
const PLAN: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'HM-00007', ad: 'Deneme rulman' }, miktar: 6, birim: 'adet', gerekenTarih: '2026-11-10',
  emirler: ['UE-ORN-11', 'UE-ORN-12', 'UE-ORN-13'], stokBilinmiyor: false, hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 },
};
async function ac(liste: readonly Talebim[] = LISTE) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres.includes('/satin-alma-taleplerim?')) return json(200, { talepler: [...liste], toplam: liste.length } satisfies TaleplerimCevabi);
    if (adres.includes('/satin-alma-on-talepleri')) return json(200, { onTalepler: [PLAN], yoksayilanlar: [] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler: ['satin-alma.talep-ac', 'satin-alma.on-talep', 'sayfa.taleplerim'] });
  render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  const tablo = await screen.findByRole('table', { name: 'Talepler' });
  await within(tablo).findByText('ST-ORN-1');
  await within(tablo).findByText('HM-00007 · Deneme rulman');
  return async (yazilan: string, beklenen: readonly string[]) => {
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: yazilan } });
    const gorunen = () => [...document.querySelectorAll('tr:not([data-tur~="kalem"]) > td[data-sutun="no"]')].map((h) => h.textContent === '—' ? 'ön talep' : h.textContent).sort();
    await waitFor(() => { expect(gorunen(), yazilan).toEqual([...beklenen].sort()); });
  };
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5449 Talepler araması', () => {
  it('proje kodu ve adı, malzeme kodu, kategori, öncelik, durum, tarih, termin ve fason adımla bulur', async () => {
    const ara = await ac();
    await ara('prj-24', ['ST-ORN-1']);
    await ara('ışıklı', ['ST-ORN-1']);
    await ara('hm-00731', ['ST-ORN-1']);
    await ara('sarf', ['ST-ORN-2']);
    await ara('acil', ['ST-ORN-2']);
    await ara('14.02.2027', ['ST-ORN-2']);
    await ara('sp-orn-9', ['ST-ORN-3']);
    await ara('05.03.2027', ['ST-ORN-3']);
    await ara('op 30', ['ST-ORN-3']);
    await ara('sipariş verildi', ['ST-ORN-3']);
  });

  it('her sözcük aranır; sıra, harf ve boşluk fark etmez, sözcükler ayrı alanlarda olabilir', async () => {
    const ara = await ac();
    await ara('024 CUBUK', ['ST-ORN-1']);
    await ara('  çubuk   isikli ', ['ST-ORN-1']);
    await ara('çubuk sarf', []);
    await ara('   ', ['ST-ORN-1', 'ST-ORN-2', 'ST-ORN-3', 'ön talep']);
  });

  it('gün noktalı yazılınca aranır; tek sayı tarihleri getirmez', async () => {
    const ara = await ac();
    await ara('02.2027', ['ST-ORN-2']);
    await ara('14.02', ['ST-ORN-2']);
    await ara('09.10.2026', ['ST-ORN-1', 'ST-ORN-2', 'ST-ORN-3']);
    await ara('14', []);
  });

  it('ön talebin satırda yazmayan üçüncü emri de aranır', async () => {
    const ara = await ac();
    await ara('ue-orn-13', ['ön talep']);
  });

  it('sunucunun göndermediği kart kodu bulunmaz', async () => {
    const ara = await ac([talep(1, { kalemler: [kalem('Çelik çubuk 024')] })]);
    await ara('hm-00731', []);
  });
});
