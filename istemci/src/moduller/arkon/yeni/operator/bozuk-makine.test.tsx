import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AYRIM_YENILEME_MS } from '../../../../../../arkon/web/src/data/makine-secimi.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 5311: başlayacak makine arızalı ya da bakımdaysa düğmenin yanında yazar; başlatma engellenmez (2146-1 a). Paket ve makine adları uydurmadır.
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const KISI: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const PAKET = {
  no: 'IE-ORNEK-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], tmi: { emirId: 77, isEmriId: 770 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', mc: 'MK-1',
};
const ARIZA = { mc: 'MK-1', durum: 'ariza', aciklama: 'Deneme arızası' }, BAKIM = { mc: 'MK-2', durum: 'bakim', aciklama: null };
const KIPLER = { 'uretim-emirleri.terminal-kartsiz-baslatma': 'gec', 'uretim-emirleri.terminal-emir-beklemede': 'durdur' };
interface Kurulum { bozuklar?: object[] | (() => object[]); makineSayisi?: number; paket?: object; durum?: string; bekletme?: string; hazirlik?: object; takip?: object; planMakinesi?: string }
// Terminalin deposu testler arasında yaşar: her denemenin işi ayrıdır, kaydı ve tesisi öncekinden yenidir.
let deneme = 0;
const kur = ({ bozuklar = [], makineSayisi = 3, paket = {}, durum, bekletme, hazirlik, takip, planMakinesi }: Kurulum): { istekler: Istek[]; sorulan: string[] } => {
  deneme += 1;
  const p = { ...PAKET, id: `tmi-ie-${770 + deneme}`, ...paket };
  const istekler = sunucuKur(KISI, { uclar: {
    'GET /uretim-emirleri/77': { adimlar: [] },
    ...(hazirlik === undefined ? {} : { 'GET /adimli-emirler/77/hazirlik': hazirlik }),
    ...(takip === undefined ? {} : { 'GET /arkon/is-takibi': takip }),
    'GET /adimli-emirler/77/adim-durumu/terminal': { emirId: 77, adimlar: [], bekletme: bekletme ?? null },
    'GET /uretim-emirleri/terminal-kurallari': { ayarlar: Object.entries(KIPLER).map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: [] }, guncelleyen: null, zaman: null })), maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 },
  }, belgeler: {
    pkgs: [{ kimlik: p.id, surum: deneme, govde: p }],
    results: durum === undefined ? [] : [{ kimlik: p.id, surum: deneme, govde: { id: p.id, no: p.no, state: durum, good: 3, scrap: 0, meas: {}, pins: [], at: 1 } }],
    kv: [{ kimlik: 'plant', surum: deneme, govde: { v: {
      wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }],
      mcs: Array.from({ length: makineSayisi }, (_, n) => ({ id: `MK-${n + 1}`, name: `Deneme makine ${n + 1}`, st: 'IST-1' })),
    } } }, { kimlik: 'reasons', surum: deneme, govde: { v: [{ code: 'D-01', l: 'Malzeme bekleniyor', i: 'truck', cat: 'u' }] } }],
  } });
  const sorulan: string[] = [], asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
    if (!String(a).includes('/arkon/makine-ayrimlari')) return asil(a, i);
    sorulan.push(String(a));
    return new Response(JSON.stringify({ planMakinesi: planMakinesi ?? (p.mc || null), ayrimlar: [], bozuklar: typeof bozuklar === 'function' ? bozuklar() : bozuklar }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  return { istekler, sorulan };
};
const BEKLE = { timeout: 10000 };
const tus = (ad: RegExp) => within(screen.getByRole('group', { name: 'İş durumu' })).getByRole<HTMLButtonElement>('button', { name: ad });
const yazi = (metin: string) => screen.findByText(metin, undefined, BEKLE);
const baslatmalar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle')
  .flatMap((i) => (i.govde as { satirlar?: { state?: string; mcs?: unknown }[] }).satirlar ?? []).filter((e) => e.state === 'running');
const bildirimler = () => [...document.querySelectorAll('.tc-ay1-bs-metin')].map((x) => x.textContent);
const bildirimleriAc = async () => { fireEvent.click(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, BEKLE)).getByRole('button', { name: /^Bildirim/ })); };
const seciciyiAc = async () => {
  fireEvent.click(await screen.findByTitle('Makine · dokununca seçilir', undefined, BEKLE));
  return screen.findByRole('dialog', { name: 'İstasyon ve makine' });
};

describe('5311 arızalı ve bakımdaki makine', () => {
  it.each([
    ['arızalı', 'tek makineli', 1, { ...ARIZA }], ['bakımda', 'tek makineli', 1, { ...BAKIM, mc: 'MK-1' }],
    ['arızalı', 'çok makineli', 3, { ...ARIZA }], ['bakımda', 'çok makineli', 3, { ...BAKIM, mc: 'MK-1' }],
  ])('%s makine %s istasyonda yazar, iş seçim gönderilmeden başlar', async (hal, _istasyon, makineSayisi, bozuk) => {
    const { istekler, sorulan } = kur({ bozuklar: [bozuk], makineSayisi });
    arkonAc('/uretim-terminali');
    await yazi(`MK-1 ${hal}; iş yine de başlatılabilir`);
    expect(sorulan[0]).toContain(`paket=tmi-ie-${770 + deneme}`);
    expect(tus(/Başlat/).disabled).toBe(false);
    fireEvent.click(tus(/Başlat/));
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, BEKLE);
    expect(baslatmalar(istekler)[0]!.mcs).toBeUndefined();
  }, 40000);

  it('işin makinesi ne arızalı ne bakımdaysa ötekinin hâli düğmede yazmaz', async () => {
    kur({ bozuklar: [BAKIM] });
    arkonAc('/uretim-terminali');
    const p = await seciciyiAc();
    await within(p).findByText('Makine bakımda. Seçilemez.', undefined, BEKLE);
    expect(screen.getByText("MK-1'de başlayacak")).toBeTruthy();
  }, 40000);

  it.each([['setup', /İşi Başlat/], ['paused', /Devam/], ['stopped', /Yeniden Başlat|Devam/]])('%s işte de yazar, düğme açıktır', async (durum, ad) => {
    kur({ bozuklar: [ARIZA], durum });
    arkonAc('/uretim-terminali');
    await yazi('MK-1 arızalı; iş yine de başlatılabilir');
    expect(tus(ad).disabled).toBe(false);
  }, 40000);

  it('çalışan işte yazmaz; Durdur ve Bitir açık kalır', async () => {
    const { sorulan } = kur({ bozuklar: [ARIZA], durum: 'running' });
    arkonAc('/uretim-terminali');
    await screen.findAllByText(PAKET.no, undefined, BEKLE);
    await waitFor(() => { expect(tus(/Durdur/).disabled).toBe(false); }, BEKLE);
    expect(tus(/İşi bitir/).disabled).toBe(false);
    expect(screen.queryByText(/arızalı/)).toBeNull();
    expect(sorulan).toEqual([]);
  }, 40000);

  it('makinenin hâli yenilemeyle değişir: arıza kapanınca yazı da kilit de kalkar', async () => {
    let bozuklar: object[] = [ARIZA];
    const yenile: (() => void)[] = [], asil = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((f: () => void, ms?: number) => { if (ms === AYRIM_YENILEME_MS) yenile.push(f); return asil(f, ms); }) as typeof setInterval);
    kur({ bozuklar: () => bozuklar });
    arkonAc('/uretim-terminali');
    await yazi('MK-1 arızalı; iş yine de başlatılabilir');
    bozuklar = [];
    for (const f of yenile) f();
    await yazi("MK-1'de başlayacak");
    expect(within(await seciciyiAc()).getByRole<HTMLButtonElement>('radio', { name: /MK-1/ }).disabled).toBe(false);
  }, 40000);

  it('hâl okunamazsa bir şey uydurulmaz', async () => {
    kur({ bozuklar: () => { throw new Error('ORN bağlantı yok'); } });
    arkonAc('/uretim-terminali');
    await yazi("MK-1'de başlayacak");
    expect(screen.queryByText(/arızalı|bakımda/)).toBeNull();
  }, 40000);

  it('seçicide ikisi de nedeniyle kilitlidir; seçilmezse ne olacağı makinenin hâliyle yazar', async () => {
    kur({ bozuklar: [ARIZA, BAKIM] });
    arkonAc('/uretim-terminali');
    const p = await seciciyiAc();
    await within(p).findByText('Makine arızalı: Deneme arızası. Seçilemez.', undefined, BEKLE);
    const kilitli = (kod: string) => within(p).getByRole<HTMLButtonElement>('radio', { name: new RegExp(kod) }).disabled;
    expect(['MK-1', 'MK-2', 'MK-3'].map(kilitli)).toEqual([true, true, false]);
    expect(within(p).getByText('Seçilmezse arızalı MK-1 makinesinde başlar')).toBeTruthy();
  }, 40000);

  it('seçilen makine sonradan arızalanırsa Başlat başka makine sorar', async () => {
    let bozuklar: object[] = [];
    const yenile: (() => void)[] = [], asil = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((f: () => void, ms?: number) => { if (ms === AYRIM_YENILEME_MS) yenile.push(f); return asil(f, ms); }) as typeof setInterval);
    const { istekler } = kur({ bozuklar: () => bozuklar });
    arkonAc('/uretim-terminali');
    const p = await seciciyiAc();
    fireEvent.click(within(p).getByRole('radio', { name: /MK-3/ }));
    fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
    await yazi("MK-3'te başlayacak");
    bozuklar = [{ mc: 'MK-3', durum: 'ariza', aciklama: null }];
    for (const f of yenile) f();
    await yazi("MK-3'te başlatılamaz");
    fireEvent.click(tus(/Başlat/));
    const soru = await screen.findByRole('dialog', { name: /makine/i }, BEKLE);
    expect(soru.textContent).toContain('Makine arızalı. Seçilemez.');
    expect(baslatmalar(istekler)).toHaveLength(0);
  }, 40000);

  it('makinesi belli olmayan işte bütün makineler bozuksa makine sorulmaz, hâl yazar', async () => {
    const { istekler } = kur({ bozuklar: [ARIZA, BAKIM], makineSayisi: 2, paket: { mc: '' } });
    arkonAc('/uretim-terminali');
    await yazi('Makineler arızalı ya da bakımda; iş yine de başlatılabilir');
    fireEvent.click(tus(/Başlat/));
    await waitFor(() => { expect(baslatmalar(istekler)).toHaveLength(1); }, BEKLE);
  }, 40000);

  it('başlatmayı eksik madde durduruyorsa o önde yazar; düğmede başlatılabilir denmez', async () => {
    kur({ bozuklar: [ARIZA], hazirlik: {
      maddeler: [{ madde: 'cnc', durum: 'eksik', muafTutulur: true, isEmriDuzeyi: true, etki: 'durdur' }], muafiyetler: [],
      isEmirleri: [{ isEmriId: 770, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: 'eksik' }] }],
    } });
    arkonAc('/uretim-terminali');
    await yazi('Başlatılamaz · eksik: NC program');
    expect(screen.getByText('MK-1 arızalı')).toBeTruthy();
    await bildirimleriAc();
    await waitFor(() => { expect(bildirimler()).toContain('Makine arızalı · Deneme arızası'); }, BEKLE);
    expect(bildirimler().indexOf('Başlatılamaz · eksik: NC program')).toBeLessThan(bildirimler().indexOf('Makine arızalı · Deneme arızası'));
  }, 40000);

  it('önceki adım bitmediyse o önde yazar; düğmede başlatılabilir denmez', async () => {
    kur({ bozuklar: [ARIZA], paket: { id: 'tmi-ie-770' }, takip: {
      isler: [{ isEmriId: 770, emirId: 77, sutun: 'onceki' }],
      emirler: [{ emirId: 77, adimlar: [{ isEmriId: 769, opNo: 5, ad: 'Kesim', durum: 'calisiyor', fason: false }, { isEmriId: 770, opNo: 10, ad: 'Torna', durum: 'bekliyor', fason: false }] }],
    } });
    arkonAc('/uretim-terminali');
    await yazi('Önceki adım bitmedi · Op 5 Kesim');
    await yazi('MK-1 arızalı');
    await bildirimleriAc();
    await waitFor(() => { expect(bildirimler()).toContain('Makine arızalı · Deneme arızası'); }, BEKLE);
    expect(bildirimler().indexOf('Önceki adım bitmedi · Op 5 Kesim')).toBeLessThan(bildirimler().indexOf('Makine arızalı · Deneme arızası'));
  }, 40000);

  it('beklemedeki emirde bekletme de arıza da bildirimdedir; düğmede başlatılabilir denmez', async () => {
    kur({ bozuklar: [ARIZA], bekletme: 'Deneme bekletme' });
    arkonAc('/uretim-terminali');
    await bildirimleriAc();
    await waitFor(() => { expect(bildirimler()).toContain('Makine arızalı · Deneme arızası'); }, BEKLE);
    expect(bildirimler()).toContain('Emir beklemede · Deneme bekletme');
    await waitFor(() => { expect(screen.queryByText(/iş yine de başlatılabilir/)).toBeNull(); }, BEKLE);
  }, 40000);

  it('duraklatılmış işte de bekletme önde kalır: düğmede başlatılabilir denmez', async () => {
    kur({ bozuklar: [ARIZA], durum: 'paused', bekletme: 'Deneme bekletme' });
    arkonAc('/uretim-terminali');
    await bildirimleriAc();
    await waitFor(() => { expect(bildirimler()).toContain('Emir beklemede · Deneme bekletme'); expect(bildirimler()).toContain('Makine arızalı · Deneme arızası'); }, BEKLE);
    await waitFor(() => { expect(screen.queryByText(/iş yine de başlatılabilir/)).toBeNull(); }, BEKLE);
  }, 40000);
});

// Ekrandaki plan makinesi yalnız yazıdır: kayıt hiçbir durumda ondan makine almaz.
describe('5436 kayıttaki makine', () => {
  const kayitlar = (l: Istek[], tur: 'events' | 'counts') => l.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`)
    .flatMap((i) => (i.govde as { satirlar?: { state?: string; mc?: string; mcs?: unknown; delta?: number }[] }).satirlar ?? []);

  it('sunucu başka makine bildirse de başlatma, sayım ve duruş işin kendi makinesiyle yazılır', async () => {
    const { istekler } = kur({ planMakinesi: 'MK-3' });
    arkonAc('/uretim-terminali');
    await yazi("MK-3'te başlayacak");
    fireEvent.click(tus(/Başlat/));
    await waitFor(() => { expect(kayitlar(istekler, 'events')).toMatchObject([{ state: 'running', mc: 'MK-1' }]); }, BEKLE);
    expect(baslatmalar(istekler)[0]!.mcs).toBeUndefined();
    fireEvent.click(screen.getAllByRole('button', { name: /Toplu giriş/ })[0]!);
    const p = await screen.findByRole('dialog', { name: 'Toplu giriş' }, BEKLE);
    fireEvent.change(within(p).getByLabelText('Toplu sağlam'), { target: { value: '2' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(kayitlar(istekler, 'counts')).toMatchObject([{ delta: 2, mc: 'MK-1' }]); }, BEKLE);
    fireEvent.click(tus(/Durdur/));
    const nedenler = await screen.findByRole('dialog', { name: 'Neden durdu?' }, BEKLE);
    fireEvent.click(await waitFor(() => { const b = nedenler.querySelector<HTMLButtonElement>('.tc-dn-karo:not([data-kilitli])'); expect(b?.disabled).toBe(false); return b!; }, BEKLE));
    await waitFor(() => { expect(kayitlar(istekler, 'events')).toMatchObject([{ state: 'running', mc: 'MK-1' }, { state: 'stopped', mc: 'MK-1' }]); }, BEKLE);
  }, 40000);
});
