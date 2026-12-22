import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { KALEM_EK_SUTUNLARI } from './KalemSutunlari.tsx';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4414: kalem kalem bilgi (Nerede noktaları, Beklenen geliş, emir) talebin sayfasının Kalemler tablosundadır; liste talep satırıdır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const kalem = (ad: string, ek: Partial<Talebim['kalemler'][number]> = {}): Talebim['kalemler'][number] =>
  ({ ad, miktar: '4', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, ...ek });
const talep = (n: number, durum: Talebim['durum'], kalemler: Talebim['kalemler'], ek: Partial<Talebim> = {}): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ST-2026-${String(n).padStart(3, '0')}`, baslik: `Deneme talep ${n}`, durum,
  ihtiyacTarihi: '2026-12-10', olusturma: '2026-12-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler, ...ek,
});
let liste: Talebim[] = [];
const sunucu = () => vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
  if (adres.includes('/satin-alma-taleplerim?')) return json(200, { talepler: liste, toplam: liste.length } satisfies TaleplerimCevabi);
  if (adres.includes('/satin-alma-on-talepleri')) return json(200, { onTalepler: [], yoksayilanlar: [] });
  const surec = /\/satin-alma-taleplerim\/([^/]+)\/surec$/.exec(adres);
  if (surec) return json(200, { talepId: surec[1]!, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
  return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
}));
const istemci = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const sar = (cocuk: React.ReactNode, qc = istemci()) => render(
  <MemoryRouter initialEntries={['/taleplerim']}><QueryClientProvider client={qc}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider></MemoryRouter>,
);
const talebiAc = async (no: string) => {
  sar(<TaleplerimSayfasi />);
  fireEvent.click(await within(await screen.findByRole('table', { name: 'Talepler' })).findByText(no));
  return screen.findByRole('table', { name: `${no} kalemleri` });
};
const satir = (tablo: HTMLElement, ad: string) => within(tablo).getAllByRole('row').find((r) => [...r.querySelectorAll('td')].some((td) => td.textContent?.startsWith(ad)))!;
const hucre = (tr: HTMLElement, sutun: string) => tr.querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? null;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); liste = []; });

describe('talebin sayfası: kalem satırları', () => {
  it('Nerede noktası talebin durumundan gelir; siparişli kalem Sipariş noktasındadır; bölünmüş kalemde en geç pay ve firma sayısı, geç gelende "+N gün"', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha', { siparisTermini: '2026-12-20', siparisPayAdedi: 2 })])];
    sunucu();
    const tablo = await talebiAc('ST-2026-001');
    const noktalar = (ad: string) => satir(tablo, ad).querySelector('[role="img"]')!.getAttribute('aria-label');
    expect(noktalar('Deneme çubuk')).toBe('Onayda: 3 / 5');
    expect(noktalar('Deneme levha')).toBe('Siparişte: 4 / 5');
    expect(hucre(satir(tablo, 'Deneme levha'), 'beklenen')).toContain('+10 gün');
    expect(hucre(satir(tablo, 'Deneme levha'), 'beklenen')).toContain('2 firmada');
    expect(hucre(satir(tablo, 'Deneme çubuk'), 'beklenen')).toBe('—');
  });

  it('kalemin üretim emri kendi sütunundadır; emirsiz kalemde boş', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha', { uretimEmriNo: 'UE-ORN-0412' })])];
    sunucu();
    const tablo = await talebiAc('ST-2026-001');
    expect(hucre(satir(tablo, 'Deneme levha'), 'emir')).toBe('UE-ORN-0412');
    expect(hucre(satir(tablo, 'Deneme çubuk'), 'emir')).toContain('Girilmemiş');
  });

  it('4680: emre rezerve işareti kaldırılmış kalemde emrin altında "rezerve edilmez" yazar; işaretli ve emirsiz kalemde yazmaz', async () => {
    liste = [talep(1, 'onayda', [
      kalem('Deneme çubuk', { uretimEmriNo: 'UE-ORN-0412', emreRezerve: false }), kalem('Deneme levha', { uretimEmriNo: 'UE-ORN-0412' }), kalem('Deneme boru', { emreRezerve: false }),
    ])];
    sunucu();
    const tablo = await talebiAc('ST-2026-001');
    expect(hucre(satir(tablo, 'Deneme çubuk'), 'emir')).toBe('UE-ORN-0412rezerve edilmez');
    expect(hucre(satir(tablo, 'Deneme levha'), 'emir')).toBe('UE-ORN-0412');
    expect(hucre(satir(tablo, 'Deneme boru'), 'emir')).not.toContain('rezerve');
    const csv = KALEM_EK_SUTUNLARI.find((s) => s.anahtar === 'emir')!.csv as (x: Talebim['kalemler'][number]) => unknown;
    expect(liste[0]!.kalemler.map(csv)).toEqual(['UE-ORN-0412 (rezerve edilmez)', 'UE-ORN-0412', null]);
  });

  it('fiyat, teklif tutarı ve tedarikçi satın alma okumayan talep edenin talep sayfasında yoktur', async () => {
    liste = [talep(1, 'siparis_verildi', [kalem('Deneme çubuk', { siparisTermini: '2026-12-12' })])];
    sunucu();
    await talebiAc('ST-2026-001');
    expect(document.body.textContent).not.toMatch(/fiyat|tedarikçi|tutar|₺/i);
  });

  it('liste araması kalem adı, talep no, başlık, talebin ve kalemin emir noyla süzer', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha')]), talep(2, 'onayda', [kalem('Deneme burç')], { uretimEmriNo: 'UE-ORN-0002' }),
      talep(3, 'onayda', [kalem('Deneme pul', { uretimEmriNo: 'UE-ORN-0003' })])];
    sunucu();
    sar(<TaleplerimSayfasi />);
    const tablo = await screen.findByRole('table', { name: 'Talepler' });
    await within(tablo).findByText('ST-2026-001');
    const gorunen = () => ['ST-2026-001', 'ST-2026-002', 'ST-2026-003'].filter((no) => within(tablo).queryByText(no) !== null);
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ue-orn-0002' } });
    await waitFor(() => expect(gorunen()).toEqual(['ST-2026-002']));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ue-orn-0003' } });
    await waitFor(() => expect(gorunen()).toEqual(['ST-2026-003']));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'levha' } });
    await waitFor(() => expect(gorunen()).toEqual(['ST-2026-001']));
  });
});

describe('Talepler sayfası boşken', () => {
  it('4414: talep yoksa boş tablo metni ve Yeni talep düğmesi; düğme yeni talep penceresini açar', async () => {
    liste = [];
    sunucu();
    const qc = istemci();
    qc.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler: ['satin-alma.talep-ac', 'sayfa.taleplerim'] });
    sar(<TaleplerimSayfasi />, qc);
    expect(await screen.findByText('Bu süzgeçle talep yok.')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni talep' }));
    expect(await screen.findByRole('dialog', { name: 'Yeni talep' })).toBeTruthy();
  });
});
