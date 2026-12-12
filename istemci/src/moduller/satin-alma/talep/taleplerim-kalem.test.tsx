import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { Taleplerim } from './Taleplerim.tsx';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// Taleplerim kalem kalemdir: satır kalem, talep no kalem adının altında, "Nerede" noktaları ve "Beklenen geliş" ayrı sütundur.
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
  return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
}));
const telefon = (acik: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: acik, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
// 768-1023 arası: yalnız kalem kartı sorgusu (1023) tutar, telefon sorgusu (767) tutmaz.
const tablet = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
const istemci = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const sar = (cocuk: React.ReactNode, qc = istemci()) => render(
  <MemoryRouter initialEntries={['/taleplerim']}><QueryClientProvider client={qc}><BildirimSaglayici>{cocuk}</BildirimSaglayici></QueryClientProvider></MemoryRouter>,
);
const satir = (tablo: HTMLElement, ad: string) => within(tablo).getAllByRole('row').find((r) => [...r.querySelectorAll('td')].some((td) => td.textContent?.startsWith(ad)))!;
const hucre = (tr: HTMLElement, sutun: string) => tr.querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? null;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); liste = []; });

describe('Taleplerim masaüstü: satır kalemdir', () => {
  it('üç kalemli talep üç satırdır; talep no kalem adının altındadır, ayrı Talep sütunu yoktur', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha', { siparisTermini: '2026-12-12' }), kalem('Deneme burç')])];
    sunucu(); telefon(false);
    sar(<Taleplerim tam />);
    const tablo = await screen.findByRole('table', { name: 'Taleplerim kalemleri' });
    expect(within(tablo).getAllByRole('row').filter((r) => r.querySelector('td[data-sutun="kalem"]'))).toHaveLength(3);
    expect(within(satir(tablo, 'Deneme çubuk')).getByText('ST-2026-001').tagName).toBe('SMALL');
    expect(within(tablo).getAllByRole('columnheader').map((th) => th.getAttribute('data-sutun')).filter(Boolean)).toEqual(['kalem', 'miktar', 'istenen', 'nerede', 'beklenen']);
  });

  it('Nerede noktası talebin durumundan gelir; siparişli kalem Sipariş noktasındadır; bölünmüş kalemde en geç pay ve firma sayısı, geç gelende "+N gün"', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha', { siparisTermini: '2026-12-20', siparisPayAdedi: 2 })])];
    sunucu(); telefon(false);
    sar(<Taleplerim tam />);
    const tablo = await screen.findByRole('table', { name: 'Taleplerim kalemleri' });
    const noktalar = (ad: string) => satir(tablo, ad).querySelector('[role="img"]')!.getAttribute('aria-label');
    expect(noktalar('Deneme çubuk')).toBe('Onayda: 3 / 5');
    expect(noktalar('Deneme levha')).toBe('Siparişte: 4 / 5');
    expect(hucre(satir(tablo, 'Deneme levha'), 'beklenen')).toContain('+10 gün');
    expect(hucre(satir(tablo, 'Deneme levha'), 'beklenen')).toContain('2 firmada');
    expect(hucre(satir(tablo, 'Deneme çubuk'), 'beklenen')).toBe('—');
  });

  it('gruplar sırayla başlıklıdır; çipler gruba süzer; iptal "Hepsi"nde görünür; iptal geri alınınca kalem ait gruba döner', async () => {
    liste = [talep(1, 'iptal', [kalem('Deneme çubuk')]), talep(2, 'siparis_verildi', [kalem('Deneme levha')]), talep(3, 'teklif_isteniyor', [kalem('Deneme burç')])];
    sunucu(); telefon(false);
    const qc = istemci();
    sar(<Taleplerim tam />, qc);
    await screen.findByText('Deneme levha');
    expect(screen.queryByText('Deneme çubuk')).toBeNull();
    const basliklar = () => screen.getAllByRole('rowheader').map((h) => h.textContent ?? '');
    expect(basliklar().map((b) => b.replace(/\d+$/, '').trim())).toEqual(['Satın almada', 'Sipariş verildi (yolda)']);
    fireEvent.click(screen.getByRole('button', { name: /^Hepsi 3/ }));
    expect(await screen.findByText('Deneme çubuk')).toBeTruthy();
    expect(basliklar().map((b) => b.replace(/\d+$/, '').trim())).toEqual(['Satın almada', 'Sipariş verildi (yolda)', 'İptal']);
    fireEvent.click(screen.getByRole('button', { name: /^İptal 1/, pressed: false }));
    expect(screen.queryByText('Deneme levha')).toBeNull();
    liste = [talep(1, 'teklif_isteniyor', [kalem('Deneme çubuk')]), liste[1]!, liste[2]!];
    await qc.invalidateQueries();
    await waitFor(() => expect(screen.getByRole('button', { name: /^İptal 0/, pressed: true })).toBeTruthy());
    expect(screen.getByRole('button', { name: /^Satın almada 2/, pressed: false })).toBeTruthy();
  });

  it('fiyat, teklif tutarı ve tedarikçi bu ekranda yoktur (liste ve yan pencere)', async () => {
    liste = [talep(1, 'siparis_verildi', [kalem('Deneme çubuk', { siparisTermini: '2026-12-12' })])];
    sunucu(); telefon(false);
    sar(<Taleplerim tam />);
    fireEvent.click(await screen.findByText('Deneme çubuk', { selector: 'td b' }));
    const pencere = screen.getByRole('dialog', { name: 'Deneme çubuk' });
    await within(pencere).findByRole('table', { name: 'ST-2026-001 kalemleri' });
    expect(document.body.textContent).not.toMatch(/fiyat|tedarikçi|tutar|₺/i);
  });

  it('satıra basınca kalemin yan penceresi açılır: adım şeridinde şimdiki adım, istenen gün, beklenen geliş, gecikme ve firma sayısı; satır içi açma oku yoktur', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha', { siparisTermini: '2026-12-20', siparisPayAdedi: 2, uretimEmriNo: 'UE-ORN-0412' })])];
    sunucu(); telefon(false);
    sar(<Taleplerim tam />);
    const tablo = await screen.findByRole('table', { name: 'Taleplerim kalemleri' });
    expect(within(tablo).queryByRole('button', { name: /^Aç: / })).toBeNull();
    fireEvent.click(within(tablo).getByText('Deneme levha', { selector: 'td b' }));
    const p = within(screen.getByRole('dialog', { name: 'Deneme levha' }));
    const serit = p.getByRole('list', { name: 'Kalemin adımları' });
    expect(within(serit).getAllByRole('listitem').map((li) => li.getAttribute('aria-current'))).toEqual([null, null, null, 'step', null]);
    expect(serit.querySelector('[aria-current="step"]')!.textContent).toBe('SiparişSiparişte');
    const bilgi = (ad: string) => p.getByText(ad, { selector: 'dt' }).nextElementSibling!.textContent;
    expect(bilgi('Miktar')).toBe('4 adet');
    expect(bilgi('Beklenen geliş')).toContain('+10 gün');
    expect(bilgi('Beklenen geliş')).toContain('2 firmada');
    expect(bilgi('Üretim emri')).toBe('UE-ORN-0412');
    expect(p.getByRole('table', { name: 'ST-2026-001 kalemleri' })).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(tablo).getByText('Deneme çubuk', { selector: 'td b' }));
    const q = within(screen.getByRole('dialog', { name: 'Deneme çubuk' }));
    expect(q.getByRole('list', { name: 'Kalemin adımları' }).querySelector('[aria-current="step"]')!.textContent).toBe('OnayOnayda');
    expect(q.getByText('Beklenen geliş', { selector: 'dt' }).nextElementSibling!.textContent).toBe('—');
  });

  it('iptal edilen kalemin penceresinde adım şeridi yoktur, uydurulmaz; "Talep iptal edildi." yazar', async () => {
    liste = [talep(1, 'iptal', [kalem('Deneme çubuk')])];
    sunucu(); telefon(false);
    sar(<Taleplerim tam suzgec="hepsi" suzgecYaz={() => undefined} />);
    fireEvent.click(await screen.findByText('Deneme çubuk', { selector: 'td b' }));
    const p = within(screen.getByRole('dialog', { name: 'Deneme çubuk' }));
    expect(p.queryByRole('list', { name: 'Kalemin adımları' })).toBeNull();
    expect(p.getByText(/Talep iptal edildi\./)).toBeTruthy();
  });

  it('arama kalem adı, talep no, başlık ve emir noktasına göre süzer', async () => {
    liste = [talep(1, 'onayda', [kalem('Deneme çubuk'), kalem('Deneme levha')]), talep(2, 'onayda', [kalem('Deneme burç')], { uretimEmriNo: 'UE-ORN-0002' })];
    sunucu(); telefon(false);
    sar(<Taleplerim tam />);
    await screen.findByText('Deneme çubuk');
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'ue-orn-0002' } });
    await waitFor(() => expect(screen.queryByText('Deneme çubuk')).toBeNull());
    expect(screen.getByText('Deneme burç')).toBeTruthy();
  });
});

describe('Talepler sayfası boşken', () => {
  it('4414: talep yoksa boş tablo metni ve Yeni talep düğmesi; düğme yeni talep penceresini açar', async () => {
    liste = [];
    sunucu(); telefon(false);
    const qc = istemci();
    qc.setQueryData(['oturum'], { id: 5, ad: 'Deneme Kişi', islemler: ['satin-alma.talep-ac', 'sayfa.taleplerim'] });
    sar(<TaleplerimSayfasi />, qc);
    expect(await screen.findByText('Bu süzgeçle talep yok.')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni talep' }));
    expect(await screen.findByRole('dialog', { name: 'Yeni talep' })).toBeTruthy();
  });
});

describe('Taleplerim telefon: kalem kartı', () => {
  it('tablo yerine kalem kartı çıkar; kalem adı tam yazılır, nerede noktaları ve beklenen geliş kartta, grup başlıklıdır', async () => {
    const uzun = 'Deneme çok uzun adlı alüminyum çubuk kalemi 6082 T6 ölçü ayrıntısıyla';
    liste = [talep(1, 'siparis_verildi', [kalem(uzun, { siparisTermini: '2026-12-20' })])];
    sunucu(); telefon(true);
    const { container } = sar(<Taleplerim tam />);
    const kart = (await screen.findByText(uzun)).closest('li')!;
    expect(container.querySelector('table')).toBeNull();
    expect(kart.textContent).toContain('ST-2026-001');
    expect(kart.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Siparişte: 4 / 5');
    expect(kart.textContent).toContain('+10 gün');
    expect(within(kart.closest('section')!).getByRole('heading').textContent).toContain('Sipariş verildi (yolda)');
  });

  it('768 ile 1023 arasında da tablo yerine kalem kartı çıkar; beklenen geliş ve gecikme kartta görünür', async () => {
    liste = [talep(1, 'siparis_verildi', [kalem('Deneme çubuk', { siparisTermini: '2026-12-20', siparisPayAdedi: 2 })])];
    sunucu(); tablet();
    const { container } = sar(<Taleplerim tam />);
    const kart = (await screen.findByText('Deneme çubuk')).closest('li')!;
    expect(container.querySelector('table')).toBeNull();
    expect(kart.textContent).toContain('+10 gün');
    expect(kart.textContent).toContain('2 firmada');
  });

  it('kartın Ayrıntı düğmesi kalemin yan penceresini açar; Düzenle ve adım şeridi orada, kartın içinde ayrıntı açılmaz', async () => {
    liste = [talep(1, 'taslak', [kalem('Deneme çubuk')], { duzenlenebilir: true, surum: 1 })];
    sunucu(); telefon(true);
    sar(<Taleplerim tam duzenle={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    const kart = (await screen.findByText('Deneme çubuk')).closest('li')!;
    fireEvent.click(within(kart).getByRole('button', { name: 'Ayrıntı' }));
    const p = within(screen.getByRole('dialog', { name: 'Deneme çubuk' }));
    expect(p.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(p.getByRole('list', { name: 'Kalemin adımları' })).toBeTruthy();
    expect(within(kart).queryByRole('button', { name: 'Düzenle' })).toBeNull();
  });

  it('telefonda gruba göre süzme ve arama çalışır', async () => {
    liste = [talep(1, 'siparis_verildi', [kalem('Deneme çubuk')]), talep(2, 'onayda', [kalem('Deneme levha')])];
    sunucu(); telefon(true);
    sar(<Taleplerim tam />);
    await screen.findByText('Deneme çubuk');
    fireEvent.click(screen.getByRole('button', { name: /^Satın almada 1/ }));
    expect(screen.queryByText('Deneme çubuk')).toBeNull();
    expect(screen.getByText('Deneme levha')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
    fireEvent.change(screen.getByLabelText('Ara'), { target: { value: 'çubuk' } });
    await waitFor(() => expect(screen.queryByText('Deneme levha')).toBeNull());
  });
});
