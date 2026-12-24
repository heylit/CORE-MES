import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { urundenAdimlar } from './sablonSecimi.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4878: başka ürünün rotasından adım alma. Veriler uydurmadır.
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });
const BEKLE = { timeout: 4000 };
interface Govde { adimlar: { opNo: number | null; operasyonTipiId: number; ayarSuresiDk: number | null; islemSuresiDk: number | null; bilesenler: { malzemeId: number }[] }[] }

const kaynak = [
  adimOrnegi({ setup: 41, proc: 1, ins: [{ itemId: '12', qty: 2, scrap: 0 }, { itemId: '11', qty: 1, scrap: 0 }] }),
  adimOrnegi({ id: 'o20', seq: 20, opNo: 20, opId: '29', setup: 42, proc: 2, ins: [] }),
  adimOrnegi({ id: 'o30', seq: 30, opNo: 30, setup: 43, proc: 3, ins: [] }),
];
const kur = (kendi: ReturnType<typeof adimOrnegi>[], kisi = YONETICI) => {
  const kayitlar: Govde[] = [];
  let taslak: ReturnType<typeof adimOrnegi>[] | null = null;
  const durum = () => {
    const d = rotaDurumu([...(kendi.length ? [revizyonOrnegi('71', 'A', 'yururlukte', 3, kendi)] : []), ...(taslak ? [revizyonOrnegi('72', 'B', 'taslak', 1, taslak)] : [])]);
    const m = d.items!.find((x) => x.id === '11')!;
    const op = d.opdefs![0]!;
    const urun = (id: string, code: string, name: string) => ({ ...m, id, kayitNo: Number(id), code, name });
    return {
      ...d, items: [...d.items!, urun('13', 'MM-0013', 'Alakasız kapak'), urun('14', 'MM-0014', `${m.name} uzun`), urun('15', 'MM-0015', 'Rotasız')],
      opdefs: [...d.opdefs!, { ...op, id: '29', code: 'ESKI', abbr: 'ESK', name: 'Kapalı operasyon', aktif: false }],
      routeRevs: [...d.routeRevs!, { ...revizyonOrnegi('83', 'C', 'yururlukte', 1, [adimOrnegi({ ins: [] })]), itemId: '13' },
        { ...revizyonOrnegi('84', 'D', 'yururlukte', 1, kaynak), itemId: '14' },
        { ...revizyonOrnegi('85', 'E', 'taslak', 1, [adimOrnegi({ setup: 99, ins: [] })]), itemId: '14' }],
    };
  };
  sunucuKur(kisi, {
    durum: () => json(200, durum()),
    yazmalar: {
      'POST /rota/urunler/11/taslak-ac': () => { taslak = kendi; return json(200, { id: 72, durum: 'taslak', surum: 1 }); },
      'POST /rota/revizyonlar/72/kaydet': (g) => { kayitlar.push(g as Govde); return json(200, { id: 72, durum: 'taslak', surum: 2 }); },
    },
  });
  return kayitlar;
};
const bolgeAc = async () => { rrAc('/recete-rota/schema?urun=11'); return screen.findByRole('region', { name: 'Ürün ve rotalar' }); };
const menuden = async () => {
  const b = await bolgeAc();
  fireEvent.click(await within(b).findByRole('button', { name: 'Rota işlemleri' }, BEKLE));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Başka üründen adım al' }));
  return screen.findByRole('dialog', { name: 'Başka üründen adım al' }, BEKLE);
};
const ozet = (g: Govde | undefined) => g?.adimlar.map((x) => [x.opNo, x.ayarSuresiDk, x.islemSuresiDk, x.bilesenler.map((b) => b.malzemeId)]);

describe('4878 başka üründen adım al', () => {
  it('adı benzeyen ürün seçili gelir; işaretli adımlar yürürlükteki süreleriyle sona eklenir, malzeme gelmez, tek Geri al ile döner', async () => {
    const kayitlar = kur([adimOrnegi()]);
    const p = await menuden();
    const urunler = within(p).getAllByRole('radio').filter((x) => x.tagName === 'BUTTON');
    expect(urunler.map((x) => x.textContent.slice(0, 7))).toEqual(['MM-0014', 'MM-0013']);
    expect(urunler[0]!.getAttribute('aria-checked')).toBe('true');
    // Kapalı operasyon alınmaz.
    expect(within(p).getByRole<HTMLInputElement>('checkbox', { name: /OP 20/ }).disabled).toBe(true);
    fireEvent.click(within(p).getByRole('button', { name: '2 adımı al' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(ozet(kayitlar[0])).toEqual([[10, 30, 5, [12]], [null, 41, 1, []], [null, 43, 3, []]]);
    expect(screen.queryByRole('dialog', { name: 'Başka üründen adım al' })).toBeNull();
    expect((await screen.findAllByText(/MM-0014 rotasından 2 adım alındı/)).length).toBeGreaterThan(0);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Yatay hat' }), { key: 'z', ctrlKey: true });
    await sessiz(100);
    expect(screen.queryByRole('button', { name: 'OP 20 Tornalama' })).toBeNull();
  }, 20000);

  it('işareti kaldırılan adım gelmez; malzemeler istenirse gelir, ürünün kendisi giren olmaz; seçilen yere girer', async () => {
    const kayitlar = kur([adimOrnegi({ ins: [] })]);
    const p = await menuden();
    fireEvent.click(within(p).getByRole('checkbox', { name: /OP 30/ }));
    fireEvent.click(within(p).getByRole('checkbox', { name: 'Malzemeleri de al' }));
    fireEvent.click(within(p).getByRole('radio', { name: 'Başa' }));
    fireEvent.click(within(p).getByRole('button', { name: '1 adımı al' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(ozet(kayitlar[0])).toEqual([[null, 41, 1, [12]], [10, 30, 5, []]]);
  }, 20000);

  it('arama listeyi daraltır ve kaynağı değiştirir; uyan yoksa alma kapalıdır', async () => {
    const kayitlar = kur([adimOrnegi()]);
    const p = await menuden();
    const ara = within(p).getByLabelText('Ürün ara');
    fireEvent.change(ara, { target: { value: 'kapak' } });
    expect(within(p).getByRole('heading', { name: 'MM-0013' })).toBeTruthy();
    expect(within(p).getByRole('button', { name: '1 adımı al' })).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'yokboyle' } });
    expect(within(p).getByText('Aramaya uyan ürün yok.')).toBeTruthy();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: '0 adımı al' }).disabled).toBe(true);
    await sessiz(900);
    expect(kayitlar).toHaveLength(0);
  });

  it('boş rotada "Başka ürün" aynı pencereyi açar: yer sorulmaz, malzemeler işaretli gelir', async () => {
    const kayitlar = kur([]);
    const b = await bolgeAc();
    fireEvent.click(await within(b).findByRole('button', { name: 'Başka ürün' }, BEKLE));
    const p = await screen.findByRole('dialog', { name: 'Başka üründen adım al' });
    expect(within(p).queryByText('Nereye eklensin?')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: '2 adımı al' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(ozet(kayitlar[0])).toEqual([[null, 41, 1, [12]], [null, 43, 3, []]]);
  });

  it('reddedilen: yalnız okuyanda ne menüde ne tabloda vardır', async () => {
    kur([adimOrnegi()], OKUYAN);
    const b = await bolgeAc();
    fireEvent.click(await within(b).findByRole('button', { name: /Akış tablosu/ }));
    await within(b).findByRole('region', { name: 'MM-0001 rotası' });
    expect(within(b).queryByRole('button', { name: 'Başka üründen al' })).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'Rota işlemleri' }));
    expect(screen.queryByRole('menuitem', { name: 'Başka üründen adım al' })).toBeNull();
  });

  it('ara adım çıktısı taşınmaz; dallar yalnız bütün rota boş ürüne alınınca kalır', () => {
    const l = [adimOrnegi({ ciktiId: '16', ins: [] }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, dal: 'A', adetCarpani: 2, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, birlesen: ['A'], ins: [] })];
    let n = 0;
    const al = (dallar: boolean) => urundenAdimlar(l, null, { hedefId: '11', malzeme: true, dallar }, () => `y-${String(++n)}`);
    expect(al(true).map((a) => [a.opNo, a.ciktiId, a.dal ?? null, a.birlesen ?? []])).toEqual([[null, null, null, []], [null, null, 'A', []], [null, null, null, ['A']]]);
    expect(al(false).map((a) => [a.dal ?? null, a.birlesen, a.adetCarpani])).toEqual([[null, [], null], [null, [], null], [null, [], null]]);
  });
});
