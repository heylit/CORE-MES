import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { emirSayfasiAc, json, ornekDurum, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { adimOrnegi } from '../rotalar/test-veri.ts';
import { lotGrubu, lotHatasi } from './LotDagilimi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5500 K2 ve K14: bölmede hangi partinin hangi lottan alacağı; önceden bölünmüş işin lotunun ayrılması. Veri uydurmadır (UE-0001, 10 adet).
const DAGIT = '/adimli-emirler/61/partilere-dagit', ONERI = '/adimli-emirler/61/bolme-lotlari', LOTLAR = '/stok/is-lotlari/61', AYIR = '/stok/is-lotlari/61/partilere-ayir';
const adim = (opNo: number, seq: number) => ({ ...adimOrnegi(), id: `s${String(opNo)}`, seq, opNo, name: `Adım ${String(opNo)}` });
const emir61 = {
  id: 61, parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
  isEmirleri: [10, 20, 30].map((opNo, i) => ({ id: 701 + i, opNo, sira: i + 1, durum: 'bekliyor' })), surum: 1,
};
const durum = (altli = false) => {
  const d = ornekDurum();
  d.routes = { '11': { base: null, steps: [adim(10, 1), adim(20, 2), adim(30, 3)] } } as unknown as typeof d.routes;
  const orders = d.emirler!.orders.map((o) => ({ ...o, status: 'serbest' as const }));
  const ana = orders.find((o) => o.id === '61')!;
  d.emirler = { ...d.emirler!, orders: altli ? [...orders, { ...ana, id: '62', no: 'UE-0001-1', parentId: '61', kol: null, qty: 4 }] : orders };
  return d;
};
const grup = (bosta: readonly [string, string] = ['7', '3']) => ({
  malzemeId: 5, statuId: null, kod: 'HM-ORN-1', hal: null, birim: 'adet',
  lotlar: [{ lotId: 91, lotNo: 'UL-1', yer: 'ORN-1', bosta: bosta[0] }, { lotId: 92, lotNo: 'UL-2', yer: 'ORN-1', bosta: bosta[1] }],
});
type Dagit = { dagit: { partiler: { adet: number }[] } };
const oneri = (govde: unknown) => {
  const [a, b] = (govde as Dagit).dagit.partiler.map((p) => p.adet) as [number, number];
  const ilk = Math.min(a, 7);
  return { gruplar: [{ ...grup(), partiler: [{ sira: 0, pay: String(a), oneri: [String(ilk), String(a - ilk)] }, { sira: 1, pay: String(b), oneri: [String(7 - ilk), String(b - 7 + ilk)] }] }] };
};
const ac = async (yazmalar: Record<string, (govde: unknown) => Response>, altli = false, etiketli = true) => {
  const istekler = sunucuKur(etiketli ? { ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.etiket-merkezi'] } : YONETICI, { durum: durum(altli), yazmalar: { 'GET /adimli-emirler/61': () => json(200, { emir: emir61 }), ...yazmalar } });
  emirSayfasiAc(61);
  const sayfa = await screen.findByRole('region', { name: 'Emir sayfası' });
  const islemler = await within(sayfa).findByRole('button', { name: 'UE-0001 işlemleri' });
  return { istekler, sayfa, islemler };
};
const bolmeAc = async (g: { cokLotlu?: boolean; oner?: (govde: unknown) => Response } = {}) => {
  const x = await ac({
    [`GET ${LOTLAR}`]: () => json(200, { cokLotlu: g.cokLotlu ?? true, bekleyen: [] }),
    [`POST ${ONERI}`]: g.oner ?? ((govde) => json(200, oneri(govde))),
    [`POST ${DAGIT}`]: () => json(200, { emir: emir61, altEmirIdleri: [62, 63], ayriEmirIdleri: [], anaIptal: false }),
  });
  fireEvent.click(x.islemler);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }));
  fireEvent.click(within(x.sayfa).getByRole('button', { name: 'Partilere böl' }));
  const yaz = (parti: number, adet: string) => { fireEvent.change(within(x.sayfa).getByLabelText(`Parti ${String(parti)}`, { selector: 'input' }), { target: { value: adet } }); };
  yaz(1, '6'); yaz(2, '4');
  return { ...x, yaz };
};
const gonder = (k: HTMLElement) => within(k).getByRole<HTMLButtonElement>('button', { name: 'Partilere böl ve onaya gönder' });
const kapali = (k: HTMLElement): boolean => gonder(k).getAttribute('aria-disabled') === 'true';
const dagitilan = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem === 'POST' && i.yol === DAGIT).map((i) => (i.govde as { partiler: unknown }).partiler);

describe('5500: bölmede lot seçimi', () => {
  it('birden çok lotta öneri tablo olarak görünür; dokunulmazsa lot gönderilmez', async () => {
    const { sayfa, istekler } = await bolmeAc();
    const lotlar = await within(sayfa).findByRole('group', { name: 'Lotlar' });
    const tablo = await within(lotlar).findByRole('table');
    expect(within(tablo).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Parti 16 adetUL-1 (6)', 'Parti 24 adetUL-1 (1), UL-2 (3)']);
    fireEvent.click(gonder(sayfa));
    await waitFor(() => { expect(dagitilan(istekler)).toEqual([[{ adet: 6 }, { adet: 4 }]]); });
  });

  it('lotlar değiştirilir: toplam tutmayınca neden düğmenin yanındadır, tutunca seçim gider', async () => {
    const { sayfa, istekler } = await bolmeAc();
    fireEvent.click(await within(sayfa).findByRole('button', { name: 'Lotları değiştir' }));
    const kutu = (ad: string) => within(sayfa).getByLabelText<HTMLInputElement>(ad, { selector: 'input' });
    fireEvent.change(kutu('Parti 1, UL-1'), { target: { value: '3' } });
    expect(kapali(sayfa)).toBe(true);
    expect(within(sayfa).getAllByText('Parti 1: lotların toplamı 6 olmalı, 3 yazıldı.')).toHaveLength(2);
    fireEvent.change(kutu('Parti 1, UL-2'), { target: { value: '3' } });
    expect(within(sayfa).getAllByText('UL-2: bu lotta 3 var, 6 yazıldı.')).toHaveLength(2);
    fireEvent.change(kutu('Parti 2, UL-2'), { target: { value: '' } });
    fireEvent.change(kutu('Parti 2, UL-1'), { target: { value: '4' } });
    expect(kapali(sayfa)).toBe(false);
    fireEvent.click(gonder(sayfa));
    const l = (lotId: number, adet: string) => ({ lotId, malzemeId: 5, statuId: null, adet });
    await waitFor(() => { expect(dagitilan(istekler)).toEqual([[{ adet: 6, lotlar: [l(91, '3'), l(92, '3')] }, { adet: 4, lotlar: [l(91, '4')] }]]); });
  });

  it('parti adedi değişince seçim öneriye döner ve bunu yazar; yeni öneri gelene kadar gönderilmez', async () => {
    const { sayfa, yaz } = await bolmeAc();
    fireEvent.click(await within(sayfa).findByRole('button', { name: 'Lotları değiştir' }));
    fireEvent.change(within(sayfa).getByLabelText('Parti 1, UL-1', { selector: 'input' }), { target: { value: '3' } });
    yaz(1, '5'); yaz(2, '5');
    expect(kapali(sayfa)).toBe(true);
    expect(within(sayfa).getByText('Partilerin lotları yeniden hesaplanıyor.')).toBeTruthy();
    await within(sayfa).findByText('Partiler ya da lotlar değişti; lotlar öneriye döndü.');
    expect(within(sayfa).getByLabelText<HTMLInputElement>('Parti 1, UL-1', { selector: 'input' }).value).toBe('5');
    expect(kapali(sayfa)).toBe(false);
  });

  it('tek lotta bölüm yoktur ve öneri sorulmaz; öneri okunamazsa bölme yine gönderilir', async () => {
    const { sayfa, istekler } = await bolmeAc({ cokLotlu: false });
    await waitFor(() => { expect(istekler.some((i) => i.yol === LOTLAR)).toBe(true); });
    await new Promise((r) => { setTimeout(r, 600); });
    expect(within(sayfa).queryByRole('group', { name: 'Lotlar' })).toBeNull();
    expect(istekler.some((i) => i.yol === ONERI)).toBe(false);
    cleanup();
    const iki = await bolmeAc({ oner: () => json(500, { hata: { kod: 'IC_HATA', mesaj: 'x' } }) });
    await within(iki.sayfa).findByText('Lotlar okunamadı; bölerseniz en eski lottan başlanır.');
    expect(kapali(iki.sayfa)).toBe(false);
  });

  it('sayı kuralı: üç ondalık, virgül ve nokta; kayan nokta artığı eşitliği bozmaz', () => {
    const g = lotGrubu(grup(['0.3', '1']), [{ ad: 'Parti 1', sira: 0, pay: '0.3', oneri: ['0.3', '0'] }]);
    expect([[['0,1', '0.2']], [['0,1', '0,1']], [['-1', '1,3']], [['0,3000', '']], [['', '']]].map((s) => lotHatasi(g, s))).toEqual([
      null, 'Parti 1: lotların toplamı 0,3 olmalı, 0,2 yazıldı.', 'Parti 1: adedi sayı olarak yazın.', 'Parti 1: adedi sayı olarak yazın.', 'Parti 1: lotların toplamı 0,3 olmalı, 0 yazıldı.',
    ]);
  });
});

describe('5500: önceden bölünmüş işin lotu', () => {
  const bekleyen = [{ ...grup(), lotlar: [{ lotId: 91, lotNo: 'UL-1', yer: 'ORN-1', bosta: '10' }], partiler: [{ emirId: 62, emirNo: 'UE-0001-1', pay: '6', oneri: ['6'] }, { emirId: 63, emirNo: 'UE-0001-2', pay: '4', oneri: ['4'] }] }];
  it('satır payı ve lotu söyler; düğme onay sorar, bir kez gider, sonra kart basımı kalır', async () => {
    const { sayfa, istekler } = await ac({
      [`GET ${LOTLAR}`]: () => json(200, { cokLotlu: false, bekleyen }),
      [`POST ${AYIR}`]: () => json(200, { cokLotlu: false, bekleyen: [], acilanKartlar: [{ id: 95, etiket: 'UL-1-A', uretimLotu: true }, { id: 96, etiket: 'UL-1-B', uretimLotu: true }] }),
    }, true);
    await within(sayfa).findByText('Partilerin 10 adedi hâlâ ana işin lotunda (UL-1).');
    fireEvent.click(within(sayfa).getByRole('button', { name: 'Lotu partilere ayır' }));
    const pencere = await screen.findByRole('dialog', { name: 'Lot partilere ayrılsın mı?' });
    expect(within(pencere).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['UE-0001-16 adetUL-1 (6)', 'UE-0001-24 adetUL-1 (4)']);
    expect(istekler.some((i) => i.yol === AYIR)).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ayır' }));
    await within(sayfa).findByText('2 lot partilere ayrıldı; malzeme kartları basılmadı.');
    expect(within(sayfa).getByRole('button', { name: 'Malzeme kartlarını bas' })).toBeTruthy();
    expect(within(sayfa).queryByRole('button', { name: 'Lotu partilere ayır' })).toBeNull();
    expect(istekler.filter((i) => i.yol === AYIR)).toHaveLength(1);
  });

  it('kart sayfasını açamayan basım düğmesini görmez; harf eki biten lotun kalanı söylenir', async () => {
    const { sayfa } = await ac({
      [`GET ${LOTLAR}`]: () => json(200, { cokLotlu: false, bekleyen }),
      [`POST ${AYIR}`]: () => json(200, { cokLotlu: false, bekleyen: [{ ...bekleyen[0]!, partiler: [bekleyen[0]!.partiler[1]!] }], acilanKartlar: [] }),
    }, true, false);
    const ayir = async () => {
      fireEvent.click(await within(sayfa).findByRole('button', { name: 'Lotu partilere ayır' }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: 'Lot partilere ayrılsın mı?' })).getByRole('button', { name: 'Ayır' }));
    };
    await ayir();
    await within(sayfa).findByText('Partilerin 4 adedi hâlâ ana işin lotunda (UL-1).');
    await screen.findByText('Payın bir kısmı ana işin lotunda kaldı: lotun harf eki bitti.');
    expect(within(sayfa).queryByRole('button', { name: 'Malzeme kartlarını bas' })).toBeNull();
  });

  it('bekleyen pay yoksa satır çıkmaz; bölünmemiş işte sorulmaz', async () => {
    const a = await ac({ [`GET ${LOTLAR}`]: () => json(200, { cokLotlu: false, bekleyen: [] }) }, true);
    await waitFor(() => { expect(a.istekler.some((i) => i.yol === LOTLAR)).toBe(true); });
    expect(within(a.sayfa).queryByRole('button', { name: 'Lotu partilere ayır' })).toBeNull();
    cleanup();
    const b = await ac({});
    expect(b.istekler.some((i) => i.yol === LOTLAR)).toBe(false);
  });
});
