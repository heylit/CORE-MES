import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { ornekCevap } from '../uretim-panosu/ornek.ts';
import { arkonAc, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';

// A4 sayfaları: açılışta yazmaz (numune açılınca "Ölçülüyor" yazılmaz, seçilince yazılır), düğmeler yetkiye göre çizilir.
// Kişi, iş ve ölçü adları uydurmadır.

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const KALITE: Deneme = { rol: 'quality', kullanici: { id: 7, ad: 'Deneme Kalite', islemler: ['sayfa.arkon', 'arkon.kalite', YENI_EKRAN_ISLEMI] } };
const AMIR: Deneme = { rol: 'lead', kullanici: { id: 6, ad: 'Deneme Amir', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
const BAKIM: Deneme = { rol: 'maint', kullanici: { id: 8, ad: 'Deneme Bakim', islemler: ['sayfa.arkon', 'arkon.bakim', YENI_EKRAN_ISLEMI] } };
const bolum = async (ad: string) => screen.findByRole('region', { name: ad }, { timeout: 10000 });
const yazmalar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST' && /\/(yaz|sil)$/.test(i.yol));
const bakimPenceresi = async () => {
  const b = await bolum('Üretim');
  fireEvent.click(await within(b).findByRole('button', { name: 'Bakım ve planlı duruşlar' }, { timeout: 10000 }));
  return screen.findByRole('dialog', { name: 'Bakım ve planlı duruşlar' });
};
const bekle = () => new Promise((r) => { setTimeout(r, 400); });

const TESIS = { wcs: [{ id: 'W1', name: 'Talaşlı' }], sts: [{ id: 'S1', name: 'Torna', wc: 'W1', t: 'cnc' }, { id: 'S2', name: 'Freze', wc: 'W1', t: 'cnc' }], mcs: [{ id: 'M1', name: 'Tezgah', st: 'S1' }, { id: 'M2', name: 'Tezgah 2', st: 'S2' }, { id: 'M3', name: 'Tezgah 3', st: 'S2' }] };
const plan = [{ id: 1, nom: 'Ø20 h7', tol: 'h7', min: 19.979, max: 20, tool: 'Mikrometre' }];
// kv belgeleri depoda { v } sarmalıyla durur (store.ts).
const belgeler = {
  kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'shifts', surum: 1, govde: { v: [{ name: 'A', start: '00:00', end: '23:59', breaks: [] }] } }],
  pkgs: [{ kimlik: 'p1', surum: 1, govde: { id: 'p1', no: 'E-1', part: 'Parça A', rev: 'A', machine: 'S1', status: 'published', target: 10, cycle: 30, plan, steps: [], files: [], due: '' } }],
  requests: [{ kimlik: 'r1', surum: 1, govde: { id: 'r1', pkgId: 'p1', no: 'E-1', part: 'Parça A', rev: 'A', machine: 'S1', by: 'Deneme Operator', at: Date.now() - 60_000, reason: 'İlk parça', items: [1], crit: false, cnt: 1, status: 'waiting', results: {} } }],
  maint: [
    { kimlik: 'a1', surum: 1, govde: { id: 'a1', type: 'ariza', st: 'S1', mc: 'M1', title: 'Kaçak', openedAt: Date.now() - 3_600_000, status: 'open' } },
    { kimlik: 'pl1', surum: 1, govde: { id: 'pl1', type: 'plan', mc: 'M1', st: 'S1', title: 'Yağ değişimi', everyDays: 30, lastAt: Date.now() - 40 * 864e5 } },
  ],
};

describe('A4 sayfaları', () => {
  it('Bakım: bakımcı arıza açar ve plan ekler; amir arıza açar ama plan ekleyemez; açılış yazmaz', async () => {
    let istekler = sunucuKur(BAKIM, { belgeler, uclar: { 'GET /arkon/uretim-panosu': ornekCevap() } });
    arkonAc('/arkon/bakim');
    let b = await bakimPenceresi();
    expect(await within(b).findByText('Kaçak', { exact: false }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).getByRole('button', { name: /Arıza kaydı aç/ })).toBeTruthy();
    expect(within(b).getByRole('button', { name: /Üstlen/ })).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: /Periyodik bakım/ }));
    expect(await within(b).findByRole('button', { name: /Bakım planı ekle/ })).toBeTruthy();
    expect(within(b).getByText(/gün gecikti/)).toBeTruthy();
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();
    window.localStorage.clear();

    istekler = sunucuKur(AMIR, { belgeler, uclar: { 'GET /arkon/uretim-panosu': ornekCevap() } });
    arkonAc('/arkon/bakim');
    b = await bakimPenceresi();
    expect(await within(b).findByRole('button', { name: /Arıza kaydı aç/ }, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: /Periyodik bakım/ }));
    expect(await within(b).findByText('Yağ değişimi')).toBeTruthy();
    expect(within(b).queryByRole('button', { name: /Bakım planı ekle/ })).toBeNull();
    expect(within(b).queryByRole('button', { name: /Düzenle/ })).toBeNull();
    expect(within(b).getByRole('button', { name: /Yapıldı/ })).toBeTruthy();
  }, 30000);

  it('5356: bakım için planlı duruşun nedeni numaradan değil anahtardan seçilir; karşılığı pasifse ya da yoksa nedensiz gider', async () => {
    const operatorYok = { code: 'D-07', l: 'ORN Operatör eksikliği', cat: 'u', active: true }, mola = { code: 'D-09', l: 'ORN Mola', cat: 'p', active: true, k: 'mola' };
    const bakim = { code: 'ORN-BKM', l: 'ORN Tezgâh bakımı', cat: 'p', active: true, k: 'bakim' };
    for (const [nedenler, beklenen] of [[[operatorYok, mola, bakim], 'ORN-BKM'], [[operatorYok, mola, { ...bakim, active: false }], ''], [[operatorYok, mola, { ...bakim, cat: 'u' }], ''], [[operatorYok, mola], '']] as const) {
      const istekler = sunucuKur(YONETICI, { belgeler: { ...belgeler, kv: [...belgeler.kv, { kimlik: 'reasons', surum: 1, govde: { v: nedenler } }] }, uclar: { 'GET /arkon/uretim-panosu': ornekCevap() } });
      arkonAc('/arkon/bakim');
      const b = await bakimPenceresi();
      fireEvent.click(within(b).getByRole('button', { name: /Periyodik bakım/ }));
      fireEvent.click(await within(b).findByRole('button', { name: 'Planlı duruş ekle' }));
      fireEvent.submit(within(b).getByRole('form', { name: 'Bakım için planlı duruş' }));
      await waitFor(() => { expect(within(b).queryByRole('form', { name: 'Bakım için planlı duruş' })).toBeNull(); });
      expect(yazmalar(istekler).filter((i) => i.yol.includes('/downs/')).map((i) => (i.govde as { govde: { reason: string; title: string } }).govde)).toMatchObject([{ reason: beklenen, title: 'Bakım · Yağ değişimi' }]);
      cleanup();
      window.localStorage.clear();
    }
  }, 60000);

  it('4965: arıza kaydında istasyon hazır seçili gelmez, seçilmeden kaydedilmez; tek makineli istasyonda makine kendiliğinden gelir', async () => {
    const istekler = sunucuKur(BAKIM, { belgeler, uclar: { 'GET /arkon/uretim-panosu': ornekCevap() } });
    arkonAc('/arkon/bakim');
    const b = await bakimPenceresi();
    fireEvent.click(await within(b).findByRole('button', { name: /Arıza kaydı aç/ }, { timeout: 10000 }));
    const f = within(within(b).getByRole('form', { name: 'Yeni arıza' }));
    const ist = f.getByLabelText<HTMLSelectElement>('İstasyon'), mak = f.getByLabelText<HTMLSelectElement>(/^Makine/), ac = f.getByRole<HTMLButtonElement>('button', { name: 'Arıza kaydı aç' });
    expect([ist.value, mak.value]).toEqual(['', '']);
    fireEvent.change(f.getByLabelText(/^Arıza/), { target: { value: 'ORN kaçak' } });
    expect(ac.disabled).toBe(true);
    fireEvent.submit(within(b).getByRole('form', { name: 'Yeni arıza' }));
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.change(ist, { target: { value: 'S1' } });
    expect([mak.value, ac.disabled]).toEqual(['M1', false]);
    // Çok makineli istasyonda makine ya da "istasyon arızası" seçilmeden kayıt açılmaz.
    fireEvent.change(ist, { target: { value: 'S2' } });
    expect([mak.value, ac.disabled]).toEqual(['', true]);
    fireEvent.submit(within(b).getByRole('form', { name: 'Yeni arıza' }));
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.change(mak, { target: { value: [...mak.options].find((o) => o.text.startsWith('İstasyon arızası'))!.value } });
    fireEvent.click(ac);
    await waitFor(() => { expect(yazmalar(istekler).length).toBeGreaterThan(0); });
    const govde = JSON.stringify(yazmalar(istekler));
    expect(govde).toContain('ORN kaçak');
    expect(govde).toMatch(/"mc":""/);
  }, 20000);

  it('Bakım: kalite rolüne açık değildir, bakım adresi Tablo\'yu bakım düğmesi olmadan açar', async () => {
    sunucuKur(KALITE, { belgeler, uclar: { 'GET /arkon/uretim-panosu': ornekCevap(['bakim']) } });
    arkonAc('/arkon/bakim');
    const b = await bolum('Üretim');
    expect(await within(b).findByRole('table', { name: 'Üretim' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('button', { name: /Bakım/ })).toBeNull();
  }, 20000);

  const olcu = (saglam: number, oee: number | null) => ({ planliDk: 480, calismaDk: 240, kullanilabilirlik: 0.5, performans: 0.9, kalite: 0.95, oee, saglam, hurda: 4 });
  const raporCevabi = {
    tesis: olcu(114, 0.43), vardiyasizMakineler: ['ORN-M3', 'ORN-M7'], gunler: [], istasyonlar: [{ kod: 'S1', ...olcu(114, 0.43) }],
    hurdaNedenleri: [{ ad: 'ORN ölçü dışı', adet: 4 }], hurdaParcalari: [{ ad: 'ORN Flanş', adet: 4 }],
  };

  it('Raporlar: bölümler çizilir, oran ve adet sunucunun hesabından gelir, sayım günlüğü okunmaz, açılış yazmaz', async () => {
    const istekler = sunucuKur(YONETICI, { belgeler, uclar: { 'GET /oee/rapor': raporCevabi } });
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    expect(await within(b).findByRole('region', { name: 'OEE · günlük' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).getByText('Vardiyası girilmemiş, hesaba girmedi: ORN-M3, ORN-M7.')).toBeTruthy();
    expect(within(b).getByRole('region', { name: 'Duruş nedenleri · Pareto' })).toBeTruthy();
    // Duruşu olmayan aralıkta kutu uyarı renginde değildir.
    expect(within(b).getByText('Plansız duruş', { selector: '.tc-ay3-ozet-kutu *' }).closest('.tc-ay3-ozet-kutu')!.getAttribute('data-renk')).toBeNull();
    const satir = within(within(b).getByRole('table', { name: 'İstasyonlar' })).getAllByRole('row')[1]!;
    expect(satir.textContent).toContain('114');
    expect(satir.textContent).toContain('43%');
    expect(within(within(b).getByRole('list', { name: 'Hurda nedenleri' })).getByText('ORN ölçü dışı')).toBeTruthy();
    fireEvent.change(within(b).getByRole('combobox', { name: 'Vardiya' }), { target: { value: 'A' } });
    await waitFor(() => { expect(istekler.filter((i) => i.yol === '/oee/rapor').length).toBeGreaterThan(1); });
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts')).toBe(false);
    const adresler = vi.mocked(fetch).mock.calls.map((c) => String(c[0])).filter((a) => a.includes('/oee/rapor'));
    expect(new URL(adresler.at(-1)!, 'http://tmi.yerel').searchParams.get('vardiya')).toBe('A');
    expect(adresler.at(-1)).toMatch(/sinirlar=\d+%2C\d+/);
  }, 20000);

  it('4965: çalışması, adedi ve duruşu olmayan istasyon %0 değil "Veri yok"; duruşu yazılı istasyonda %0 kalır', async () => {
    // Yarım saat önce başlayan duruş gece yarısını geçerse iki güne düşer; saat gün ortasında sabittir.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12, 0) });
    const bos = { ...olcu(0, 0), hurda: 0, calismaDk: 0, kullanilabilirlik: 0, performans: null, kalite: null };
    sunucuKur(YONETICI, { belgeler, uclar: { 'GET /oee/rapor': { ...raporCevabi, gunler: Array.from({ length: 7 }, () => bos), istasyonlar: ['S1', 'S2'].map((kod) => ({ kod, ...bos })) } }, kayitlar: { events: [{ cid: 'e1', at: Date.now() - 1_800_000, state: 'stopped', machine: 'S2', reason: 'ORN' }] } });
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    const [satir, duran] = within(await within(b).findByRole('table', { name: 'İstasyonlar' }, { timeout: 10000 })).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    expect(duran.textContent).toContain('S2');
    expect(duran.textContent).not.toContain('Veri yok');
    expect(duran.textContent).toContain('0%');
    expect(satir.textContent).toContain('Veri yok');
    expect(satir.textContent).not.toContain('0%');
    // Günlük çubukta da veri olmayan gün sıfır yazmaz; bugün S2'nin duruşu vardır, kalan altı gün boştur.
    const gunluk = within(b).getByRole('region', { name: 'OEE · günlük' });
    expect(gunluk.textContent!.match(/—/g)?.length).toBe(6);
  }, 20000);

  it('Raporlar: süzgeç değişince okuma düşerse eski sayı kalmaz; geç gelen eski cevap yeni süzgecin üstüne yazmaz', async () => {
    sunucuKur(YONETICI, { belgeler, uclar: { 'GET /oee/rapor': raporCevabi } });
    const asil = globalThis.fetch;
    let birak = (): void => undefined;
    const bekleyen = new Promise<void>((r) => { birak = () => { r(); }; });
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      if (adres.includes('/oee/rapor') && adres.includes('vardiya=A') && !adres.includes('istasyon=')) { await bekleyen; return asil(adres, ayar); }
      return asil(adres.includes('istasyon=S1') ? '/api/olmayan' : adres, ayar);
    }));
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    expect(await within(b).findByRole('table', { name: 'İstasyonlar' }, { timeout: 10000 })).toBeTruthy();
    fireEvent.change(within(b).getByRole('combobox', { name: 'Vardiya' }), { target: { value: 'A' } });
    fireEvent.change(within(b).getByRole('combobox', { name: 'İstasyon' }), { target: { value: 'S1' } });
    expect(await within(b).findByText('Kayıtlar okunamadı.', {}, { timeout: 10000 })).toBeTruthy();
    birak();
    await bekle();
    expect(within(b).queryByRole('table', { name: 'İstasyonlar' })).toBeNull();
  }, 20000);

  it('Raporlar: sunucu hesabı okunamazsa sayı yazılmaz, okunamadığı söylenir', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    expect(await within(b).findByText('Kayıtlar okunamadı.', {}, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('table', { name: 'İstasyonlar' })).toBeNull();
  }, 20000);
});
