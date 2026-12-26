import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { TerminalOeeCevabi } from '#paylasilan/sozlesme/rapor.ts';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { TerminalVardiyaCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { MALZEME_TESLIM_AC } from '../../../stok/disari.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';
import { vardiyaOzetiAcilabilirMi, vardiyaOzetiniAc } from './vardiya-ozeti-istegi.ts';

// 4876: hatalı kutusu, vardiya hedefi, devir notu ve başlatmadan önceki malzeme uyarısı cihazdan değil sunucudaki kayıttan gelir.
// Paket, malzeme ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ARA = { timeout: 10000 };
const EMIR = 81;
const ADIM = 82;
const VARDIYALAR = [{ name: 'A', start: '00:00', end: '12:00', breaks: [] }, { name: 'B', start: '12:00', end: '00:00', breaks: [] }];
type Malzeme = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
const malzeme = (ek: Partial<Malzeme>): Malzeme => ({ malzemeId: 1, kod: 'ORN-HM-1', ad: 'Örnek', birim: 'kg', birAdet: '1', gereken: '5', istasyonda: '0', eksik: true, yerler: [], istek: null, tasinan: false, ...ek });

interface Hal {
  vardiya: ((isEmriId: string | null, baslangic: string) => TerminalVardiyaCevabi) | null;
  malzemeler: Malzeme[]; siradaki: boolean; notlar: Record<string, { note: string; by: string; at: number }>; yazimReddi: boolean; istasyonsuz: boolean; oee: TerminalOeeCevabi | null;
}
let no = 0;
async function ac(ek: Partial<Hal> = {}, durum: 'running' | 'queued' = 'running') {
  const istasyon = `VK-${String((no += 1))}`;
  const h: Hal = { vardiya: (_i, b) => ({ hatali: 0, is: { baslama: b, iyi: 0 } }), malzemeler: [], siradaki: true, notlar: {}, yazimReddi: false, istasyonsuz: false, oee: null, ...ek };
  const paket = {
    id: `tmi-ie-${String(ADIM)}`, no: 'UE-DENEME-81', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: istasyon,
    target: 5000, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], status: 'published', version: 1, dirty: false,
    createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: EMIR, isEmriId: ADIM, saglam: 12, hatali: 3 },
  };
  const kisi: Deneme = { ...OPERATOR, ...(h.istasyonsuz ? {} : { istasyon }), kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.istek', 'terminal.uret'] } };
  const istekler = sunucuKur(kisi, { belgeler: {
    pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
    results: durum === 'queued' ? [] : [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, good: 12, scrap: 0, state: 'running' } }],
    kv: [
      { kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: istasyon, name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } } },
      { kimlik: 'shifts', surum: 1, govde: { v: VARDIYALAR } },
      ...Object.entries(h.notlar).map(([k, v]) => ({ kimlik: k.replace('BU', istasyon), surum: 1, govde: { v } })),
    ],
  } });
  const asil = globalThis.fetch;
  const sorulan: URLSearchParams[] = [];
  const notYazimlari: { kimlik: string; note: string }[] = [];
  const cevap = (govde: unknown, durumKodu = 200) => new Response(JSON.stringify(govde), { status: durumKodu, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const u = new URL(adres, 'http://tmi.yerel');
    const yol = decodeURIComponent(u.pathname.replace(/^\/api/, ''));
    if (yol === '/uretim-emirleri/terminal-vardiyasi') {
      sorulan.push(u.searchParams);
      return h.vardiya === null ? cevap({ kod: 'SUNUCU', mesaj: 'x' }, 500) : cevap(h.vardiya(u.searchParams.get('isEmriId'), u.searchParams.get('baslangic')!));
    }
    if (yol === '/oee/terminal') return h.oee === null ? cevap({ kod: 'SUNUCU', mesaj: 'x' }, 500) : cevap(h.oee);
    if (yol === '/stok/teslim-kutusu') return cevap({ gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 4, kod: istasyon, ad: 'Deneme tezgah' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] });
    if (yol === '/stok/teslim-kutusu/is-malzemeleri') {
      return cevap({ isler: h.malzemeler.length === 0 ? [] : [{ uretimEmriId: EMIR, emirNo: paket.no, opNo: 10, adimAd: 'Torna', calisiyor: false, kalanAdet: 5, ...(h.siradaki ? { siradaki: true } : {}), malzemeler: h.malzemeler }] } satisfies IsMalzemeleriCevabi);
    }
    if (yol === '/stok/teslim-kutusu/istasyon-sepetleri') return cevap({ istasyon: { id: 4, kod: istasyon, ad: 'Deneme tezgah' }, gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] });
    if (yol === '/stok/teslim-kutusu/sepet') return cevap({ istasyon: { id: 4, kod: istasyon, ad: 'Deneme tezgah' }, emirler: [], satirlar: [] });
    if (yol === '/stok/teslim-kutusu/sepet/gelecek') return cevap({ satirlar: [] });
    const not = /^\/arkon\/belgeler\/kv\/(handover.*)\/yaz$/.exec(yol);
    if (not) {
      if (h.yazimReddi) return cevap({ kod: 'KAPSAM_DISI', mesaj: 'İstasyon kapsamınızda değil.' }, 403);
      notYazimlari.push({ kimlik: not[1]!, note: (JSON.parse(String(istek?.body)) as { govde: { v: { note: string } } }).govde.v.note });
    }
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  if (h.istasyonsuz) await screen.findByText(/Hangi istasyonda/, undefined, ARA);
  else expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, ARA)).toBeTruthy();
  return { h, istasyon, istekler, sorulan, notYazimlari };
}
const ozet = async () => {
  await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); });
  act(() => { vardiyaOzetiniAc(); });
  return screen.findByRole('dialog', { name: /Vardiya özeti/ }, ARA);
};
const hedef = () => document.querySelector('.tc-ie-not')?.textContent ?? null;
const bekle = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

describe('4876 hatalı kutusu ve vardiya hedefi kayıttan', () => {
  it('ekran yeni açılmışken de vardiyanın hatalısı ve yapılanı görünür; ikinci açılışta aynıdır, cihaza yazılmaz', async () => {
    const vardiya: Hal['vardiya'] = (i, b) => ({ hatali: 7, is: i === String(ADIM) ? { baslama: b, iyi: 2 } : null });
    // Kutunun sayıları OEE ölçüsündendir: kararı verilen ve bekleyen ayrı yazılır, aynı parça iki kez okunmaz (5251).
    const oee = { planliDk: 480, calismaDk: 240, kullanilabilirlik: 0.5, performans: 0.5, kalite: 0.5, oee: 0.125, saglam: 5, hurda: 5, kararBekleyen: 2, vardiyasiz: false };
    const kutu = async () => { const p = await ozet(); await waitFor(() => { expect(p.textContent).toContain('5 hurda ve red · 2 karar bekliyor'); }, ARA); };
    const { istasyon, sorulan } = await ac({ vardiya, oee });
    await waitFor(() => { expect(hedef()).toMatch(/^Vardiya hedefi 10 \/ \d/); }, ARA);
    expect(sorulan[0]!.get('istasyon')).toBe(istasyon);
    await kutu();
    expect(Object.keys(window.localStorage).filter((k) => k.includes('vardiyaHedefiBasi'))).toEqual([]);
    cleanup();
    window.localStorage.clear();
    await ac({ vardiya, oee });
    await waitFor(() => { expect(hedef()).toMatch(/^Vardiya hedefi 10 \/ \d/); }, ARA);
    await kutu();
  }, 60000);

  it('sayım yapılanı hemen bir artırır; sunucunun başı değişmediği için ikinci kez artmaz', async () => {
    const { sorulan } = await ac({ vardiya: (_i, b) => ({ hatali: 0, is: { baslama: b, iyi: 2 } }) });
    await waitFor(() => { expect(hedef()).toMatch(/^Vardiya hedefi 10 /); }, ARA);
    const once = sorulan.length;
    fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
    await waitFor(() => { expect(hedef()).toMatch(/^Vardiya hedefi 11 /); }, ARA);
    await waitFor(() => { expect(sorulan.length).toBeGreaterThan(once); }, ARA);
    await bekle(300);
    expect(hedef()).toMatch(/^Vardiya hedefi 11 /);
  }, 40000);

  it('istasyon seçilmeden vardiya sayısı sorulmaz', async () => {
    const { sorulan } = await ac({ istasyonsuz: true });
    await bekle(500);
    expect(sorulan).toEqual([]);
  }, 40000);

  it('okunamazsa hurda ve red "—" yazar, kalite oranı ve hedef uydurulmaz', async () => {
    const { sorulan } = await ac({ vardiya: null });
    await waitFor(() => { expect(sorulan.length).toBeGreaterThan(0); }, ARA);
    await bekle(300);
    expect(hedef()).toBeNull();
    const metin = (await ozet()).textContent ?? '';
    expect(metin).toContain('— hurda ve red');
    expect(metin).toContain('Kalite—');
  }, 40000);
});

describe('4876 devir notu istasyonundur', () => {
  const n = (note: string) => ({ note, by: 'Deneme Kişi · Gündüz', at: Date.now() - 60_000 });
  it('başka istasyonun notu görünmez; kendi notu eski notun önüne geçer', async () => {
    await ac({ notlar: { 'handover:BASKA': n('ORN başka tezgahın notu'), 'handover:BU': n('ORN bu tezgahın notu'), handover: n('ORN eski not') } });
    expect((await screen.findAllByText(/ORN bu tezgahın notu/, undefined, ARA)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/ORN başka tezgahın notu|ORN eski not/)).toBeNull();
  }, 40000);
  it('kendi notu yoksa eski not, istasyonu bilinmiyor diye görünür', async () => {
    await ac({ notlar: { 'handover:BASKA': n('ORN başka tezgahın notu'), handover: n('ORN eski not') } });
    expect((await screen.findAllByText(/ORN eski not/, undefined, ARA)).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain('istasyonu bilinmiyor');
    expect(screen.queryByText(/ORN başka tezgahın notu/)).toBeNull();
  }, 40000);
  it('yazılan not istasyonun anahtarına gider; reddedilirse iletildi demez', async () => {
    const { h, istasyon, notYazimlari } = await ac();
    const yaz = async (metin: string) => {
      const p = await ozet();
      fireEvent.change(within(p).getByRole('textbox'), { target: { value: metin } });
      fireEvent.click(within(p).getByRole('button', { name: 'Vardiyayı devret' }));
    };
    await yaz('ORN takım değişecek');
    expect(await screen.findByText(/not sonraki vardiyaya iletildi/, undefined, ARA)).toBeTruthy();
    expect(notYazimlari).toEqual([{ kimlik: `handover:${istasyon}`, note: 'ORN takım değişecek' }]);
    h.yazimReddi = true;
    await yaz('ORN ikinci not');
    expect(await screen.findByText(/Devir notu kaydedilemedi/, undefined, ARA)).toBeTruthy();
  }, 40000);
});

describe('4876 eksik malzeme başlatmadan önce', () => {
  it('bekleyen işte eksik görünür, Başlat açık kalır, istek açılmaz; başka adım sıradaysa görünmez', async () => {
    const { istekler } = await ac({ malzemeler: [malzeme({}), malzeme({ malzemeId: 2, istek: { id: 5, no: 'MI-1', durum: 'acik', yoldaTeslim: null } }), malzeme({ malzemeId: 3, eksik: false })] }, 'queued');
    const al = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-akis [data-adim="al"]'); expect(e?.textContent).toMatch(/\d+ eksik/); return e!; }, ARA);
    expect(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ })).toHaveProperty('disabled', false);
    expect(istekler.some((i) => i.yontem === 'POST' && /uretim-hazirligi|iste$/.test(i.yol))).toBe(false);
    const acilan = vi.fn();
    window.addEventListener(MALZEME_TESLIM_AC, acilan);
    // Düğme Okut paneline gitmez, onay kutusunu açar; kalan işe yetmeyen ama bir parçaya yeten malzeme de istenebilir (iki satır).
    fireEvent.click(al);
    fireEvent.click(await screen.findByRole('button', { name: /iste \(2\)$/i }, ARA));
    window.removeEventListener(MALZEME_TESLIM_AC, acilan);
    expect(within(await screen.findByRole('list', { name: 'Kontrol et' })).getAllByRole('listitem')).toHaveLength(2);
    expect(acilan).not.toHaveBeenCalled();
    expect(istekler.some((i) => i.yontem === 'POST' && /iste$/.test(i.yol))).toBe(false);
    cleanup();
    await ac({ malzemeler: [malzeme({})], siradaki: false }, 'queued');
    await bekle(800);
    expect(document.body.textContent).not.toMatch(/Malzeme( eksik ·|: \d)/);
  }, 60000);
  it('çalışan işte aynı bilgi ikinci kez yazmaz', async () => {
    await ac({ malzemeler: [malzeme({})] });
    await bekle(800);
    expect(document.body.textContent).not.toMatch(/Malzeme( eksik ·|: \d)/);
  }, 40000);
});
