import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { kirliAdlar } from '../../../../ortak/rota/kaydedilmemis-is.ts';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { acikDallar } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 5561: birleşmemiş dal sunucuya gitmediği için ardından yazılan her şey yalnız ekrandadır; kaybolacağı yerde sorulur. Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
const sonraki = (no: number, ek: Parameters<typeof adimOrnegi>[0] = {}) => adimOrnegi({ id: `o${String(no)}`, seq: no, opNo: no, ins: [], ...ek });
interface Govde { adimlar: { islemSuresiDk: number | null; dal: string | null; birlesen: string[] }[] }
const kur = async (durumu: 'taslak' | 'onayli' = 'taslak', adimlar = [adimOrnegi(), sonraki(20), sonraki(30)]) => {
  const yazilan: Govde[] = [];
  sunucuKur(YONETICI, {
    durum: rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), revizyonOrnegi('72', 'B', durumu, 4, adimlar)]),
    yazmalar: { 'POST /rota/revizyonlar/72/kaydet': (g) => { yazilan.push(g as Govde); return json(200, { id: 72, durum: 'taslak', surum: 5 }); } },
  });
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await waitFor(() => { expect(bolge.querySelector('.tc-rr1-revsec')).not.toBeNull(); });
  return { yazilan, bolge };
};
const gecikme = () => act(async () => { await new Promise((r) => { setTimeout(r, 1200); }); });
const adimSec = async (bolge: HTMLElement, op: number) => {
  fireEvent.click(await within(bolge).findByRole('button', { name: `OP ${String(op)} Tornalama` }));
  return within(bolge).getByRole('complementary', { name: 'Düzenleme paneli' });
};
const akis = async (bolge: HTMLElement, op: number) => {
  const panel = await adimSec(bolge, op), t = within(panel).getByRole('tab', { name: /^Akış ve dal/ });
  if (t.getAttribute('aria-selected') === 'false') fireEvent.click(t);
  return panel;
};
const dalAc = async (bolge: HTMLElement) => { fireEvent.change(within(await akis(bolge, 20)).getByLabelText('Bu adımın dalı'), { target: { value: 'A' } }); };
const islemYaz = async (bolge: HTMLElement, deger: string) => {
  const panel = await adimSec(bolge, 10);
  fireEvent.click(within(panel).getAllByRole('tab')[0]!);
  const kutu = panel.querySelector<HTMLInputElement>('input[aria-label^="İşlem / "]')!;
  fireEvent.change(kutu, { target: { value: deger } });
  fireEvent.blur(kutu);
};

describe('5561: yarım dalın ardından yazılanlar', () => {
  it('sayfadan çıkarken sorulur; dal birleşince hepsi tek kayıtta gider ve soru kalkar', async () => {
    const { yazilan, bolge } = await kur();
    expect(kirliAdlar()).toEqual([]);
    await dalAc(bolge);
    await islemYaz(bolge, '9');
    await gecikme();
    expect(yazilan).toEqual([]);
    expect(kirliAdlar()).toEqual(['Birleşeceği operasyon seçilmemiş dal']);
    expect(within(bolge).getByText(/^Son değişiklik:/).textContent).toContain('dal birleşince kaydedilir');
    fireEvent.click(within(await akis(bolge, 30)).getByRole('button', { name: 'Kolları burada birleştir (Dal A)' }));
    await waitFor(() => { expect(yazilan.length).toBe(1); }, BEKLE);
    expect(yazilan[0]?.adimlar.map((a) => [a.islemSuresiDk, a.dal, a.birlesen.join('')])).toEqual([[9, null, ''], [5, 'A', ''], [5, null, 'A']]);
    await waitFor(() => { expect(kirliAdlar()).toEqual([]); }, BEKLE);
  }, 30000);

  it('onaya gönderirken ekranda dolu olan süre boş denmez, bekleyen dal söylenir', async () => {
    const { bolge } = await kur('taslak', [adimOrnegi({ proc: null }), sonraki(20), sonraki(30)]);
    await dalAc(bolge);
    await islemYaz(bolge, '9');
    await gecikme();
    fireEvent.click(within(bolge).getByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => { expect(screen.getByText(/Onaya gönderilmedi: Dal A birleşeceği operasyonu bekliyor/)).toBeTruthy(); }, BEKLE);
    expect(screen.queryByText(/işlem süresi girilmeli/)).toBeNull();
  }, 30000);

  it('yalnız açıkta kalan dal adıyla söylenir: sona giden dal beklemez, başka kuralı bozuk dal bekleyen sayılmaz', () => {
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' }), sonraki(30), sonraki(40, { dal: 'B' })])).toEqual(['A']);
    expect(acikDallar([adimOrnegi(), sonraki(20, { dal: 'A' }), sonraki(30, { birlesen: ['C'] }), sonraki(40)])).toEqual([]);
  });
});

describe('5561 b: istasyonsuz operasyon yürürlüğe alırken söylenir', () => {
  const yersizli = [adimOrnegi(), sonraki(20, { stationId: null, machineId: null })];
  const sorulan = async () => within(await screen.findByRole('dialog', {}, BEKLE)).getByText('OP 20 Tornalama: istasyon seçilmemiş.');

  it('üstteki "Yürürlüğe al" penceresinde ve revizyonlar listesindekinde yazar', async () => {
    const { bolge } = await kur('onayli', yersizli);
    fireEvent.change(bolge.querySelector('.tc-rr1-revsec')!, { target: { value: '72' } });
    fireEvent.click(await within(bolge).findByRole('button', { name: 'Yürürlüğe al' }));
    expect(await sorulan()).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); }, BEKLE);
    fireEvent.click(within(bolge).getByRole('button', { name: 'Rota işlemleri' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Revizyonlar ve geçmiş/ }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Yürürlüğe al' })).at(-1)!);
    await waitFor(() => { expect(screen.getByText('Önceki revizyon "Onaylı" olarak durur.', { exact: false })).toBeTruthy(); }, BEKLE);
    expect(screen.getByText('OP 20 Tornalama: istasyon seçilmemiş.')).toBeTruthy();
  }, 30000);
});
