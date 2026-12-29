import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AnomaliCevabi, EksikIslerCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { ornekCevap, ornekIs } from '../takip/test-ortak.ts';
import { arkonAc, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';

// A3 sayfaları: açılışta yazmaz, düğmeler yetkiye göre çizilir. Kişi, istasyon ve iş adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear(); });

const HAZIRLIK: Deneme = { rol: 'prep', kullanici: { id: 5, ad: 'Deneme Hazirlik', islemler: ['sayfa.arkon', 'arkon.hazirlik', YENI_EKRAN_ISLEMI] } };
const AMIR: Deneme = { rol: 'lead', kullanici: { id: 6, ad: 'Deneme Amir', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
const KALITECI: Deneme = { rol: 'quality', kullanici: { id: 7, ad: 'Deneme Kalite', islemler: ['sayfa.arkon', 'arkon.kalite', YENI_EKRAN_ISLEMI] } };
// Kuyruk yetkisiyle Üretim Hazırlık'ı gören (4082): iş panosu açılır (4705; ayrı Kuyruk sayfası 4071'de kalktı).
const KUYRUKCU: Deneme = { rol: 'operator', kullanici: { id: 8, ad: 'Deneme Kuyrukcu', islemler: ['sayfa.kuyruk', YENI_EKRAN_ISLEMI] } };
const bolum = async (ad: string) => screen.findByRole('region', { name: ad }, { timeout: 10000 });
const yazmalar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST' && /\/(yaz|sil)$/.test(i.yol));
// Tek tahta (5559): sıra ve yer işlemleri kartın ayrıntısındadır.
const kartAc = async (kap: HTMLElement, ad: string) => {
  fireEvent.click(within(await within(kap).findByRole('article', { name: ad }, { timeout: 10000 })).getByRole('button', { name: new RegExp(`^${ad} ayrıntısı`) }));
  return screen.findByRole('dialog', { name: ad.replace(' OP ', ' · OP ') });
};
const kapat = async (p: HTMLElement) => {
  fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
  await waitFor(() => { expect(p.isConnected).toBe(false); });
};
const menudenSec = (b: HTMLElement, menu: string, oge: RegExp) => {
  fireEvent.click(within(b).getByRole('button', { name: menu }));
  fireEvent.click(screen.getByRole('menuitem', { name: oge }));
};
const sutunSec = async (b: HTMLElement, ad: string) => {
  fireEvent.click(within(await within(b).findByRole('group', { name: 'Sütunlar' }, { timeout: 10000 })).getByRole('button', { name: ad }));
};
const SIRA_DUGMELERI = /En başa|Yukarı|Aşağı|Başka yere ver/;
const bekle = () => new Promise((r) => { setTimeout(r, 400); });

const TESIS = { wcs: [{ id: 'W1', name: 'Talaşlı' }], sts: [{ id: 'S1', name: 'Torna', wc: 'W1', t: 'cnc', tmi: 7 }, { id: 'S2', name: 'Freze', wc: 'W1', t: 'cnc', tmi: 8 }], mcs: [] };
const VARDIYA = [{ name: 'A', start: '00:00', end: '23:59', breaks: [] }];
// kv belgeleri depoda { v } sarmalıyla durur (store.ts).
const belgeler = {
  kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'shifts', surum: 1, govde: { v: VARDIYA } }, { kimlik: 'reasons', surum: 1, govde: { v: [{ code: 'D-07', l: 'Bakım', cat: 'p' }] } }],
  pkgs: [
    { kimlik: 'p1', surum: 1, govde: { id: 'p1', no: 'E-1', part: 'Parça A', machine: 'S1', status: 'published', target: 10, cycle: 30, plan: [], steps: [], files: [], due: '', seq: 10 } },
    { kimlik: 'p2', surum: 1, govde: { id: 'p2', no: 'E-2', part: 'Parça B', machine: 'S1', status: 'published', target: 5, cycle: 60, plan: [], steps: [], files: [], due: '', seq: 20 } },
  ],
};

const ikiMerkezli = { ...belgeler, kv: belgeler.kv.map((k) => (k.kimlik === 'plant' ? { ...k, govde: { v: { ...TESIS, wcs: [...TESIS.wcs, { id: 'W2', name: 'Montaj' }] } } } : k)) };

describe('A3 sayfaları', () => {
  it('Sıra: yönetici sıra değiştirir ve planlı duruş ekler; hazırlık rolü yalnız görür', async () => {
    let istekler = sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    let b = await bolum('Üretim');
    let p = await kartAc(b, 'E-1');
    expect(within(p).getAllByRole('button', { name: SIRA_DUGMELERI }).length).toBeGreaterThan(0);
    await kapat(p);
    menudenSec(b, 'Diğer', /Planlı duruşlar/);
    p = await screen.findByRole('dialog', { name: 'Planlı duruşlar' });
    expect(await within(p).findByRole('button', { name: /Planlı duruş ekle/ })).toBeTruthy();
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();

    istekler = sunucuKur(HAZIRLIK, { belgeler });
    arkonAc('/arkon/planlama');
    b = await bolum('Üretim');
    p = await kartAc(b, 'E-1');
    expect(within(p).queryAllByRole('button', { name: SIRA_DUGMELERI })).toEqual([]);
    expect(within(b).getByRole('article', { name: 'E-1' }).getAttribute('draggable')).toBeNull();
    await kapat(p);
    menudenSec(b, 'Diğer', /Planlı duruşlar/);
    p = await screen.findByRole('dialog', { name: 'Planlı duruşlar' });
    await bekle();
    expect(within(p).queryByRole('button', { name: /Planlı duruş ekle/ })).toBeNull();
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  // 4807: cihazın bağı kişinin istasyonuna çevrilmez; telefonda en üstte bağ değil, kişinin çalıştığı istasyon durur.
  it('Sıra telefonda kişinin açılan istasyonunu en üste koyar', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    try {
      // İstasyon yönetimi varsayılan amirde vardır (bağ önce gelir); yetki tablosundan kaldırılınca kişinin istasyonu.
      const yetkiler = { kimlik: 'perms', surum: 1, govde: { v: { lead: ['page.op', 'page.board', 'page.plan'] } } };
      for (const [kv, ilk] of [[belgeler.kv, 'S1'], [[...belgeler.kv, yetkiler], 'S2']] as const) {
        sunucuKur({ ...AMIR, istasyon: 'S2' }, { belgeler: { ...belgeler, kv: [...kv] } });
        window.localStorage.setItem('arkon:station', JSON.stringify('S1'));
        arkonAc('/arkon/planlama');
        await within(await bolum('Üretim')).findByRole('article', { name: 'E-1' }, { timeout: 10000 });
        await waitFor(() => { expect(document.querySelector('.tc-ip-tahta')?.textContent).toMatch(new RegExp(`^${ilk}`)); });
        cleanup();
      }
    } finally { Reflect.deleteProperty(window, 'innerWidth'); }
  }, 30000);

  it('Sıra (kart 527): Hazırlık kuyruğu sıralar, plan kartta referans görünür; sıra plana değil kuyruk ucuna gider', async () => {
    const tp = (id: number, plan: number, kuyruk: number) => ({ kimlik: `tmi-ie-${id}`, surum: 1, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: plan, eslesiyor: true, kaynak: { tur: 'makine', id: 5 } },
        kuyruk: { sira: kuyruk, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z' }, planSaati: { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' } },
    } });
    const SIRALAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala'] } };
    const istekler = sunucuKur(SIRALAYAN, { belgeler: { ...belgeler, pkgs: [tp(1, 1, 2), tp(2, 2, 1)] } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    expect(await within(s1).findByTitle('Planda 2. · öne alındı')).toBeTruthy();
    expect(within(s1).getByTitle('Planda 1. · geri alındı')).toBeTruthy();
    expect(within(s1).getByTitle('Planla 2 fark: 2 iş sırası farklı').textContent).toBe('Planla 2 fark');
    fireEvent.click(within(s1).getByRole('button', { name: 'S1 sırası' }));
    expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Plan sırasına dön']);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    const p = await kartAc(s1, 'E-20');
    expect(within(p).queryByRole('combobox', { name: 'İstasyona taşı' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Aşağı' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kuyruk-sira/sirala')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde)
      .toMatchObject({ istasyon: 'S1', onceki: ['tmi-ie-2', 'tmi-ie-1'], yeni: ['tmi-ie-1', 'tmi-ie-2'] });
    expect(istekler.some((i) => i.yol.startsWith('/arkon/plan-sira'))).toBe(false);
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  it('Sıra (kart 3784): Makine dizilişinde makine sütunları; iş neden seçilerek aynı istasyonun başka makinesine verilir, atanmış işte iz ve Plana dön', async () => {
    const tesis = { ...TESIS, mcs: [{ id: 'M1', name: 'Torna 1', st: 'S1' }, { id: 'M2', name: 'Torna 2', st: 'S1' }] };
    // Sürüm 3: aynı kimlikli paketi önceki deneme sürüm 1 ile okudu; depo belgeyi sürüme göre önbellekte tutar.
    const tp = (id: number, mc: string, saha?: object) => ({ kimlik: `tmi-ie-${id}`, surum: 3, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', mc, status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: id, eslesiyor: true, kaynak: { tur: 'makine', id: 5 }, ...(saha ? { saha } : { sabit: 'kilitli' }) }, yer: { tur: 'makine', id: saha ? 6 : 5 } },
    } });
    const saha = { tur: 'makine', id: 6, hedef: 'M2', neden: 'ariza', aciklama: null, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z', plan: 'M1' };
    const ATAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala', 'arkon.kuyruk-ata'] } };
    const istekler = sunucuKur(ATAYAN, {
      belgeler: { ...belgeler, kv: [{ kimlik: 'plant', surum: 3, govde: { v: tesis } }, ...belgeler.kv.slice(1)], pkgs: [tp(1, 'M1'), tp(2, 'M2', saha)] },
      uclar: { 'POST /arkon/saha-atamasi/ver': { duraklatildi: false } },
    });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    await sutunSec(b, 'Makine');
    const m1 = await within(b).findByRole('region', { name: 'Sütun M1' }, { timeout: 10000 });
    const m2 = within(b).getByRole('region', { name: 'Sütun M2' });
    expect(await within(m2).findByTitle('Hazırlık verdi: M2')).toBeTruthy();
    const atanmis = await kartAc(m2, 'E-20');
    expect(within(atanmis).getByText('Hazırlık verdi: M2 (plan: M1)')).toBeTruthy();
    expect(within(atanmis).getByRole('button', { name: 'Plana dön' })).toBeTruthy();
    await kapat(atanmis);
    expect(within(m1).getByTitle('Planda kilitli')).toBeTruthy();
    fireEvent.click(within(await kartAc(m1, 'E-10')).getByRole('button', { name: 'Başka yere ver' }));
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' });
    expect(within(p).getByText(/Plan değişmez;/)).toBeTruthy();
    expect(within(p).getByText(/Plan bu işi kilitli tutuyor/)).toBeTruthy();
    fireEvent.change(within(p).getByRole('combobox', { name: /Hedef/ }), { target: { value: 'M2' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ver' }));
    expect(await within(p).findByText('Neden seçin')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Makine arızalı' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Ver' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).toMatchObject({ isEmriId: 1, tur: 'makine', hedef: 'M2', neden: 'ariza' });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).not.toHaveProperty('onay');
    expect(istekler.some((i) => i.yol.startsWith('/arkon/kuyruk-sira') || i.yol.startsWith('/arkon/plan-sira'))).toBe(false);
  }, 30000);

  // 3784 Test1: sürükle-bırak ve telefonda uzun bas. Aynı şeritte bırakmak sıradır (kuyruk ucu), başka şeritte pencere açar; atanmış işi
  // planın makinesine bırakmak neden sormadan "Plana dön" onayıdır. Uzun bas parmak titremesinde (10 px'e kadar) iptal olmaz.
  const sahaKur = (genislik?: number, bitmis = false) => {
    if (genislik) vi.stubGlobal('innerWidth', genislik);
    const tesis = { ...TESIS, mcs: [{ id: 'M1', name: 'Torna 1', st: 'S1' }, { id: 'M2', name: 'Torna 2', st: 'S1' }, { id: 'F1', name: 'Freze 1', st: 'S2' }] };
    const tp = (id: number, mc: string, saha?: object) => ({ kimlik: `tmi-ie-${id}`, surum: 4, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', mc, status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: id, eslesiyor: !saha, kaynak: { tur: 'makine', id: 5 }, ...(saha ? { saha } : {}) }, yer: { tur: 'makine', id: saha ? 6 : 5 } },
    } });
    const saha = { tur: 'makine', id: 6, hedef: 'M2', neden: 'ariza', aciklama: null, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z', plan: 'M1' };
    const ATAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala', 'arkon.kuyruk-ata'] } };
    const istekler = sunucuKur(ATAYAN, {
      belgeler: { ...belgeler, kv: [{ kimlik: 'plant', surum: 4, govde: { v: tesis } }, ...belgeler.kv.slice(1)], pkgs: [tp(1, 'M1'), tp(3, 'M1'), tp(2, 'M2', saha), ...(bitmis ? [tp(4, 'M1')] : [])],
        ...(bitmis ? { results: [{ kimlik: 'tmi-ie-4', surum: 1, govde: { id: 'tmi-ie-4', state: 'done', good: 4, scrap: 0 } }] } : {}) },
      uclar: { 'POST /arkon/saha-atamasi/ver': { duraklatildi: false }, 'POST /arkon/saha-atamasi/plana-don': { duraklatildi: false }, 'POST /arkon/kuyruk-sira/sirala': { surum: 1 } },
    });
    arkonAc('/arkon/planlama');
    return istekler;
  };
  const makineGorunumu = async () => {
    const b = await bolum('Üretim');
    await sutunSec(b, 'Makine');
    const m1 = await within(b).findByRole('region', { name: 'Sütun M1' }, { timeout: 10000 });
    await within(m1).findByRole('article', { name: 'E-30' });
    return { m1, m2: within(b).getByRole('region', { name: 'Sütun M2' }) };
  };
  const surukle = (kart: HTMLElement, hedef: HTMLElement, id: string) => {
    const dataTransfer = { setData: () => undefined, getData: () => id };
    fireEvent.dragStart(kart, { dataTransfer });
    fireEvent.dragOver(hedef, { dataTransfer });
    fireEvent.drop(hedef, { dataTransfer });
    fireEvent.dragEnd(kart, { dataTransfer });
  };

  it('Sıra (kart 3784): başka şeride sürükleyince neden penceresi, aynı şeritte sıra, atanmışı plana bırakınca Plana dön onayı', async () => {
    const istekler = sahaKur();
    const { m1, m2 } = await makineGorunumu();
    surukle(within(m1).getByRole('article', { name: 'E-10' }), m2, 'tmi-ie-1');
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' });
    expect(within(p).getByText('M2')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    surukle(within(m1).getByRole('article', { name: 'E-30' }), within(m1).getByRole('article', { name: 'E-10' }), 'tmi-ie-3');
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kuyruk-sira/sirala')).toBe(true); });
    expect(screen.queryByRole('dialog')).toBeNull();
    surukle(within(m2).getByRole('article', { name: 'E-20' }), m1, 'tmi-ie-2');
    const don = await screen.findByRole('dialog', { name: 'Plana dön' });
    fireEvent.click(within(don).getByRole('button', { name: 'Plana dön' }));
    await vi.waitFor(() => { expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/plana-don')?.govde).toMatchObject({ isEmriId: 2 }); });
    expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(false);
  }, 30000);

  it('Sıra (kart 3784): başka istasyonun makinesine bırakınca pencere onay satırını gösterir, istek onayla gider', async () => {
    const istekler = sahaKur();
    const { m1 } = await makineGorunumu();
    const f1 = within(await bolum('Üretim')).getByRole('region', { name: 'Sütun F1' });
    surukle(within(m1).getByRole('article', { name: 'E-10' }), f1, 'tmi-ie-1');
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' });
    expect(within(p).getByText(/Hedef makine başka istasyonda \(S2; plan S1\)/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Operatör yok' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Ver (başka istasyon)' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).toMatchObject({ isEmriId: 1, hedef: 'F1', neden: 'operator-yok', onay: true });
  }, 30000);

  it('Sıra (kart 3784): bölünmüş işin parçası başka makineye verilir, istek parça numarasını taşır', async () => {
    const tesis = { ...TESIS, mcs: [{ id: 'M1', name: 'Torna 1', st: 'S1' }, { id: 'M2', name: 'Torna 2', st: 'S1' }, { id: 'M3', name: 'Torna 3', st: 'S1' }] };
    const parca = (no: number, mc: string) => ({ kimlik: `tmi-ie-7-p${no}`, surum: 5, govde: {
      id: `tmi-ie-7-p${no}`, no: 'E-70', part: `Parça 7/${no}`, machine: 'S1', mc, status: 'published', target: 5, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: 7, parca: { no, adet: 5, toplam: 2 }, plan: { canli: true, sira: no, eslesiyor: true, kaynak: { tur: 'makine', id: no } }, yer: { tur: 'makine', id: no } },
    } });
    const ATAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala', 'arkon.kuyruk-ata'] } };
    const istekler = sunucuKur(ATAYAN, {
      belgeler: { ...belgeler, kv: [{ kimlik: 'plant', surum: 5, govde: { v: tesis } }, ...belgeler.kv.slice(1)], pkgs: [parca(1, 'M1'), parca(2, 'M2')] },
      uclar: { 'POST /arkon/saha-atamasi/ver': { duraklatildi: false } },
    });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    await sutunSec(b, 'Makine');
    const m2 = await within(b).findByRole('region', { name: 'Sütun M2' }, { timeout: 10000 });
    fireEvent.click(within(await kartAc(m2, 'E-70 parça 2')).getByRole('button', { name: 'Başka yere ver' }));
    const p = await screen.findByRole('dialog', { name: 'E-70 başka yere ver' });
    fireEvent.change(within(p).getByRole('combobox', { name: /Hedef/ }), { target: { value: 'M3' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Aparat ya da malzeme orada' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Ver' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).toMatchObject({ isEmriId: 7, hedef: 'M3', parcaNo: 2 });
  }, 30000);

  it('Sıra (kart 3784) telefonda: uzun bas hedef listesini açar; kısa dokunuş ve 10 px üstü kayma açmaz, titreme açar', async () => {
    // jsdom'da PointerEvent yok: dokunma türü ve konum fare olayının üstüne kurulur.
    if (!('PointerEvent' in window)) {
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerType: string;
        constructor(tur: string, g: PointerEventInit = {}) { super(tur, g); this.pointerType = g.pointerType ?? ''; }
      });
    }
    sahaKur(360);
    const { m1 } = await makineGorunumu();
    const kart = within(m1).getByRole('article', { name: 'E-10' });
    const bas = (x = 100, y = 100) => fireEvent.pointerDown(kart, { pointerType: 'touch', clientX: x, clientY: y });
    const bekleMs = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
    bas(); await bekleMs(150); fireEvent.pointerUp(kart, { pointerType: 'touch' }); await bekleMs(600);
    expect(screen.queryByRole('dialog')).toBeNull();
    bas(); fireEvent.pointerMove(kart, { pointerType: 'touch', clientX: 130, clientY: 100 }); await bekleMs(700);
    expect(screen.queryByRole('dialog')).toBeNull();
    bas(); fireEvent.pointerMove(kart, { pointerType: 'touch', clientX: 103, clientY: 102 });
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' }, { timeout: 2000 });
    expect(within(p).getByRole('combobox', { name: /Hedef/ })).toBeTruthy();
    // Parmağı kaldırınca gelen tıklama ayrıntıyı açmaz; sonraki dokunuş açar.
    fireEvent.pointerUp(kart, { pointerType: 'touch' });
    fireEvent.click(within(kart).getByRole('button', { name: /ayrıntısı/ }));
    expect(screen.queryByRole('dialog', { name: 'E-10' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await kartAc(m1, 'E-10');
  }, 30000);

  it('Sıra sürükleme: taşınan kart soluk, hedef kartta giriş çizgisi; kartın kendi üstünde çizgi yok, bırakınca ikisi de kalkar', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    const k1 = await within(s1).findByRole('article', { name: 'E-1' });
    const k2 = within(s1).getByRole('article', { name: 'E-2' });
    const dataTransfer = { setData: () => undefined, getData: () => 'p1' };
    fireEvent.dragStart(k1, { dataTransfer });
    await waitFor(() => { expect(k1.hasAttribute('data-suruklenen')).toBe(true); });
    fireEvent.dragOver(k1, { dataTransfer });
    expect(k1.hasAttribute('data-uzerinde')).toBe(false);
    fireEvent.dragOver(k2, { dataTransfer });
    await waitFor(() => { expect(k2.hasAttribute('data-uzerinde')).toBe(true); });
    expect(k2.hasAttribute('data-suruklenen')).toBe(false);
    fireEvent.dragEnd(k1, { dataTransfer });
    await waitFor(() => { expect(k1.hasAttribute('data-suruklenen')).toBe(false); });
    expect(k2.hasAttribute('data-uzerinde')).toBe(false);
  }, 20000);

  it('Planla karşılaştır (638 b): açıkken her kart plandaki yerini ve saatini yazar; kapalıyken yalnız sırası farklı iş işaretlidir', async () => {
    const tp = (id: number, plan: number, kuyruk: number) => ({ kimlik: `tmi-ie-${id}`, surum: 1, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: plan, eslesiyor: true, kaynak: { tur: 'makine', id: 5 } },
        kuyruk: { sira: kuyruk, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z' }, planSaati: { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' } },
    } });
    const SIRALAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala'] } };
    const istekler = sunucuKur(SIRALAYAN, { belgeler: { ...belgeler, pkgs: [tp(1, 1, 2), tp(2, 2, 1), tp(3, 3, 3)] } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    const kart = (no: string) => within(s1).getByRole('article', { name: no });
    await within(s1).findByRole('article', { name: 'E-20' }, { timeout: 10000 });
    // 892 a: kapalıyken yalnız planla farkı olan iş işaretlidir; planla aynı iş ve plan saatleri ayrıntıdadır.
    expect(within(kart('E-20')).getByTitle('Planda 2. · öne alındı').textContent).toBe('2.');
    expect(within(kart('E-10')).getByTitle('Planda 1. · geri alındı').textContent).toBe('1.');
    expect(within(kart('E-30')).queryByTitle(/Plan/)).toBeNull();
    expect(within(s1).queryAllByText(/^Planda \d/)).toEqual([]);
    menudenSec(b, 'Diğer', /Planla karşılaştır/);
    expect(['E-20', 'E-10', 'E-30'].map((no) => within(kart(no)).getByText(/^Planda \d\. · /).textContent.slice(0, 9))).toEqual(['Planda 2.', 'Planda 1.', 'Planda 3.']);
    expect([...s1.querySelectorAll('.tc-ip-kart')].map((x) => x.getAttribute('data-kayma'))).toEqual(['tmi-ie-2', 'tmi-ie-1', 'tmi-ie-3']);
    menudenSec(b, 'Diğer', /Plandaki yeri gizle/);
    expect(within(s1).queryAllByText(/^Planda \d/)).toEqual([]);
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  it('Sıra değişince kartlar eski yerinden kayar: yer farkı karta yazılır', async () => {
    const yerler = new Map<string, number>();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const k = this.dataset.kayma;
      const ust = k ? [...(this.parentElement?.children ?? [])].indexOf(this) * 100 : 0;
      if (k) yerler.set(k, ust);
      return { top: ust, left: 0, right: 0, bottom: ust, width: 0, height: 0, x: 0, y: ust, toJSON: () => ({}) } as DOMRect;
    });
    const pkgs = belgeler.pkgs.map((x) => ({ ...x, govde: { ...x.govde } }));
    sunucuKur(YONETICI, { belgeler: { ...belgeler, pkgs } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    await within(s1).findByRole('article', { name: 'E-1' });
    pkgs[0]!.govde.seq = 30;
    fireEvent.click(within(await kartAc(s1, 'E-1')).getByRole('button', { name: 'Aşağı' }));
    await waitFor(() => {
      expect([...s1.querySelectorAll('.tc-ip-kart')].map((x) => x.getAttribute('data-kayma'))).toEqual(['p2', 'p1']);
    }, { timeout: 10000 });
    const k1 = within(s1).getByRole('article', { name: 'E-1' });
    const k2 = within(s1).getByRole('article', { name: 'E-2' });
    expect(k1.style.getPropertyValue('--kayma-y')).toBe('-100px');
    expect(k2.style.getPropertyValue('--kayma-y')).toBe('100px');
  }, 30000);

  it('T12: Kuyruk yetkisiyle giren operatör iş panosunu görür (4705); sıra ve atama düğmesi yok', async () => {
    localStorage.setItem('arkon:station', JSON.stringify('S2'));
    const istekler = sunucuKur(KUYRUKCU, { belgeler, uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1, istasyon: 'S2' })]) } });
    arkonAc('/kuyruk');
    const b = await bolum('Üretim');
    expect(await within(b).findByRole('article', { name: 'ORN-UE-1 OP 20' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('region', { name: /^Sütun / })).toBeNull();
    expect(within(b).queryByRole('group', { name: 'Sütunlar' })).toBeNull();
    expect(within(await kartAc(b, 'ORN-UE-1 OP 20')).queryAllByRole('button', { name: SIRA_DUGMELERI })).toEqual([]);
    expect(yazmalar(istekler)).toEqual([]);
  }, 20000);

  it('T12: planlama yetkisi olan sıra sütunlarını bütün işlerle görür; Durum\'a geçince aynı tahtada durum sütunları; iş merkezi ikisini de süzer', async () => {
    sunucuKur(YONETICI, { belgeler: ikiMerkezli, uclar: { 'GET /arkon/is-takibi': ornekCevap([1, 2].map((n) => ornekIs({ isEmriId: n, istasyon: n === 1 ? 'S1' : 'S2', benim: false, istasyonum: false, malzeme: null }))) } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    // Paketi okunmamış iş de sütunundadır.
    expect(within(s1).getAllByRole('article').map((x) => x.getAttribute('aria-label'))).toEqual(['E-1', 'E-2', 'ORN-UE-1 OP 20']);
    expect(within(b).getByRole('button', { name: 'Tümü 4' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(b).queryByRole('tab', { name: /Sıra/ })).toBeNull();
    await sutunSec(b, 'Durum');
    expect(within(within(b).getByRole('region', { name: 'Başlayabilir' })).getAllByRole('article')).toHaveLength(2);
    expect(within(b).queryByRole('region', { name: /^Sütun / })).toBeNull();
    expect(within(b).getByText(/2 iş yalnız istasyon sırasında/)).toBeTruthy();
    fireEvent.click(within(within(b).getByRole('group', { name: 'İş merkezi' })).getByRole('button', { name: 'Montaj' }));
    expect(within(b).getByRole('button', { name: 'Tümü 0' })).toBeTruthy();
    expect(within(b).getByText('Açık iş yok.')).toBeTruthy();
  }, 20000);

  // Seçim cihazda saklıdır: eski sayfanın seçimi tahtayı bozmaz; Sıra'nın adresi sıra sütunlarını açar, cihazdaki Durum seçimi kalır.
  it('Sıra: eski görünüm seçimi yok sayılır; Durum seçili cihazda Sıra adresi istasyon sütunlarını açar, İş panosu adresi Durum\'u', async () => {
    // Seçim ekrandan yapılır; sonraki açılışta cihazdan okunur.
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    await sutunSec(await bolum('Üretim'), 'Durum');
    cleanup();
    localStorage.setItem('arkon:planTab', JSON.stringify('board'));
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    expect(await within(await bolum('Üretim')).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 })).toBeTruthy();
    expect(localStorage.getItem('arkon:planKaynak')).toBe('"durum"');
    cleanup();
    sunucuKur(YONETICI, { belgeler, uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1 })]) } });
    arkonAc('/arkon/uretim?bolum=is-panosu');
    expect(await within(await bolum('Üretim')).findByRole('region', { name: 'Başlayabilir' }, { timeout: 10000 })).toBeTruthy();
    cleanup();
    localStorage.setItem('arkon:planKaynak', JSON.stringify('bilinmeyen'));
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/uretim?bolum=is-panosu');
    expect(await within(await bolum('Üretim')).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 })).toBeTruthy();
  }, 30000);

  it.each([[360, ['Sütun S2', 'Sütun S1']], [1280, ['Sütun S1', 'Sütun S2']]] as const)('Sıra %i genişlikte: telefonda kişinin istasyonu en üstte, genişte tesis sırası; seçenekler menüde', async (en, beklenen) => {
    vi.stubGlobal('innerWidth', en);
    localStorage.setItem('arkon:station', JSON.stringify('S2'));
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const sutunlar = await within(b).findAllByRole('region', { name: /^Sütun / }, { timeout: 10000 });
    expect(sutunlar.map((s) => s.getAttribute('aria-label'))).toEqual(beklenen);
    fireEvent.click(within(b).getByRole('button', { name: 'Diğer' }));
    expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Planla karşılaştır', 'Tamamlananları göster', 'Planlı duruşlar']);
  }, 20000);

  // İki veri ayrı okunur (5559): biri düşerse öteki çizilir ve hangisinin okunamadığı yazar; "iş yok" denmez.
  it('iş takibi okunamazsa istasyon sırası çizilir ve söylenir; paketler okunamazsa işler takipten çizilir', async () => {
    const asil = () => globalThis.fetch;
    const dusur = (yol: RegExp) => {
      const gercek = asil();
      vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => (yol.test(adres)
        ? new Response(JSON.stringify({ hata: { kod: 'sunucu', mesaj: 'Deneme hatası' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }) : gercek(adres, ayar))));
    };
    const TAKIP = { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1 })]) };
    sunucuKur(YONETICI, { belgeler, uclar: TAKIP });
    dusur(/\/arkon\/is-takibi/);
    arkonAc('/arkon/planlama');
    let b = await bolum('Üretim');
    expect(await within(b).findByText(/İşlerin durumu okunamadı/, {}, { timeout: 15000 })).toBeTruthy();
    expect(within(b).getByRole('article', { name: 'E-1' })).toBeTruthy();
    cleanup();

    const { depoModulu } = await import('../veri/depo.ts');
    await ((await depoModulu()) as unknown as { local: { clear(s: string): Promise<unknown> } }).local.clear('pkgs').catch(() => undefined);
    sunucuKur(YONETICI, { belgeler, uclar: TAKIP });
    dusur(/\/arkon\/belgeler\/pkgs/);
    arkonAc('/arkon/planlama');
    b = await bolum('Üretim');
    expect(await within(b).findByText(/İstasyon sırası okunamadı/, {}, { timeout: 15000 })).toBeTruthy();
    expect(within(b).getByRole('article', { name: 'ORN-UE-1 OP 20' })).toBeTruthy();
    expect(within(b).queryByText(/Açık iş yok/)).toBeNull();
  }, 40000);

  it('klavye: Alt ve ok tuşu sırayı değiştirir, yalnız ok değiştirmez; Durum sütununda kart sürüklenmez', async () => {
    const istekler = sahaKur(undefined, true);
    const { m1 } = await makineGorunumu();
    const kart = within(m1).getByRole('article', { name: 'E-10' });
    fireEvent.keyDown(kart, { key: 'ArrowDown' });
    expect(istekler.some((i) => i.yol === '/arkon/kuyruk-sira/sirala')).toBe(false);
    const okuma = () => istekler.filter((i) => i.yol === '/arkon/is-takibi').length;
    const once = okuma();
    expect(within(m1).queryByRole('article', { name: 'E-40' })).toBeNull();
    // Yazma sürerken ikinci basış yeni bir istek doğurmaz: eski sırayla hesaplanır, ret alırdı.
    fireEvent.keyDown(kart, { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(kart, { key: 'ArrowDown', altKey: true });
    await vi.waitFor(() => { expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde).toMatchObject({ istasyon: 'S1' }); });
    // Gizli tamamlanan iş (4) de listede gider: sunucu istasyonun bütün işlerini sayar, eksik liste ret alır.
    expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde).toMatchObject({ onceki: ['tmi-ie-1', 'tmi-ie-2', 'tmi-ie-3', 'tmi-ie-4'], yeni: ['tmi-ie-2', 'tmi-ie-3', 'tmi-ie-1', 'tmi-ie-4'] });
    // Sıra yazılınca işlerin durumu da yeniden okunur.
    await vi.waitFor(() => { expect(okuma()).toBeGreaterThan(once); });
    const b = await bolum('Üretim');
    const yazma = () => istekler.filter((i) => i.yol === '/arkon/kuyruk-sira/sirala').length;
    expect(yazma()).toBe(1);
    // Sıra yeniden okununca adım yine atılır.
    const p = await kartAc(m1, 'E-10');
    const asagi = () => within(p).getByRole('button', { name: 'Aşağı' });
    await vi.waitFor(() => { expect(asagi().getAttribute('aria-disabled')).toBe('false'); });
    fireEvent.click(asagi());
    expect(asagi().getAttribute('aria-disabled')).toBe('true');
    await vi.waitFor(() => { expect(yazma()).toBe(2); });
    await kapat(p);
    await sutunSec(b, 'Durum');
    expect(b.querySelectorAll('.tc-ip-kart[draggable]')).toHaveLength(0);
  }, 30000);

  // Kabul 12-14: kart türleri ve dört hesap. İş 1 kilitsiz, iş 7 iki makineye bölünmüş (bütünü ve iki payı), p1 CORE dışı paket.
  const turluKur = (islemler: string[], rol: Deneme['rol'] = 'prep') => {
    const tesis = { ...TESIS, mcs: [{ id: 'M1', name: 'Torna 1', st: 'S1' }, { id: 'M2', name: 'Torna 2', st: 'S1' }] };
    const paket = (id: string, no: string, mc: string, tmi?: object) => ({ kimlik: id, surum: 1, govde: {
      id, no, part: 'Parça', machine: 'S1', mc, status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '', ...(tmi ? { tmi } : {}),
    } });
    const plan = (n: number) => ({ canli: true, sira: n, eslesiyor: true, kaynak: { tur: 'makine', id: n } });
    return sunucuKur({ rol, kullanici: { id: 21, ad: 'Deneme Kisi', islemler: ['sayfa.arkon', YENI_EKRAN_ISLEMI, ...islemler] as Deneme['kullanici']['islemler'] } }, {
      belgeler: { kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }, ...belgeler.kv.slice(1)], pkgs: [
        paket('tmi-ie-1', 'E-10', 'M1', { isEmriId: 1, opNo: 10, plan: plan(1), yer: { tur: 'makine', id: 1 } }),
        paket('tmi-ie-7', 'E-70', '', { isEmriId: 7, opNo: 10, bolunmus: true, plan: plan(1) }),
        ...[1, 2].map((n) => paket(`tmi-ie-7-p${String(n)}`, 'E-70', `M${String(n)}`, { isEmriId: 7, opNo: 10, parca: { no: n, adet: 2, toplam: 2 }, plan: plan(n + 1), yer: { tur: 'makine', id: n } })),
        paket('p1', 'E-1', ''),
      ] },
      uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1, emirNo: 'E-10', opNo: 10 }), ornekIs({ isEmriId: 7, emirNo: 'E-70', opNo: 10, sutun: 'simdi', durum: 'calisiyor', eylemler: ['gec', 'teslim-et'], verilecek: 31 })]) },
    });
  };
  const adlar = (kap: HTMLElement) => within(kap).queryAllByRole('article').map((x) => x.getAttribute('aria-label'));

  it('Kabul 12: bölünmüş iş makinelerde iki pay, Durum\'da tek kart; Tümü ve fark satırı ayrı işi sayar', async () => {
    turluKur(['arkon.hazirlik', 'arkon.kuyruk-sirala']);
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    await sutunSec(b, 'Makine');
    expect(adlar(await within(b).findByRole('region', { name: 'Sütun M1' }))).toEqual(['E-10 OP 10', 'E-70 OP 10 parça 1']);
    expect(adlar(within(b).getByRole('region', { name: 'Sütun M2' }))).toEqual(['E-70 OP 10 parça 2']);
    expect(within(b).getByRole('button', { name: 'Tümü 3' })).toBeTruthy();
    await sutunSec(b, 'Durum');
    expect(new Set(adlar(b))).toEqual(new Set(['E-10 OP 10', 'E-70 OP 10']));
    // Adet kendi satırındadır: makine adıyla aynı satırda dar sütunda "3…" diye kesiliyordu.
    expect(within(b).getByText('31 adet teslim edilecek').className).toBe('tc-ip-verilecek');
    expect(within(b).getByText(/1 iş yalnız istasyon sırasında/)).toBeTruthy();
    expect(within(await kartAc(b, 'E-70 OP 10')).getByText(/paylara bölündü/)).toBeTruthy();
  }, 30000);

  // Beklenen: kartın sürüklenmesi, ayrıntıdaki Aşağı, Başka yere ver ve İstasyona taşı. Bölünmüşün bütünü yalnız plan taslağını sıralayana çizilir.
  const H = { sira: 'Sırala', ver: 'Ver', tasi: 'Taşı' } as const;
  it.each([
    ['yalnız plan', ['arkon.planlama'], 'plan', { 'E-10 OP 10': [], 'E-70 OP 10 parça 1': [], 'E-70 OP 10': [H.sira], 'E-1': [H.sira, H.tasi] }],
    ['yalnız sıra', ['arkon.hazirlik', 'arkon.kuyruk-sirala'], 'prep', { 'E-10 OP 10': [H.sira], 'E-70 OP 10 parça 1': [H.sira], 'E-1': [] }],
    ['yalnız başka yere verme', ['arkon.hazirlik', 'arkon.kuyruk-ata'], 'prep', { 'E-10 OP 10': [H.ver], 'E-70 OP 10 parça 1': [H.ver], 'E-1': [] }],
    ['salt okunur', ['arkon.hazirlik'], 'prep', { 'E-10 OP 10': [], 'E-70 OP 10 parça 1': [], 'E-1': [] }],
  ] as const)('Kabul 14: %s yetkisiyle her kart türünde yalnız izinli işlemler vardır', async (_ad, islemler, rol, beklenen) => {
    const istekler = turluKur([...islemler], rol);
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    await within(s1).findByRole('article', { name: 'E-1' }, { timeout: 10000 });
    expect(within(s1).queryAllByRole('article', { name: 'E-70 OP 10' })).toHaveLength('E-70 OP 10' in beklenen ? 1 : 0);
    for (const [ad, izinli] of Object.entries(beklenen) as [string, readonly string[]][]) {
      const kart = within(s1).getByRole('article', { name: ad });
      expect([ad, kart.getAttribute('draggable') === 'true']).toEqual([ad, izinli.includes(H.sira)]);
      const p = await kartAc(s1, ad);
      const var_ = [
        ...(within(p).queryByRole('button', { name: 'Aşağı' }) ? [H.sira] : []), ...(within(p).queryByRole('button', { name: 'Başka yere ver' }) ? [H.ver] : []),
        ...(within(p).queryByRole('combobox', { name: 'İstasyona taşı' }) ? [H.tasi] : []),
      ];
      expect([ad, var_]).toEqual([ad, izinli]);
      await kapat(p);
    }
    const menu = within(s1).queryByRole('button', { name: 'S1 sırası' });
    expect(menu !== null).toBe((islemler as readonly string[]).includes('arkon.kuyruk-sirala') || rol === 'plan');
    await sutunSec(b, 'Makine');
    const m1 = await within(b).findByRole('region', { name: 'Sütun M1' });
    expect(within(m1).getByRole('article', { name: 'E-10 OP 10' }).getAttribute('draggable') === 'true').toBe(rol === 'prep' && islemler.length > 1);
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  it('Kabul 13: CORE işi başka istasyona bırakılınca taşınmaz ve yolu söylenir; CORE dışı paket taşınır', async () => {
    const istekler = turluKur(['arkon.yonetici', 'arkon.kuyruk-sirala'], 'admin');
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    const s2 = within(b).getByRole('region', { name: 'Sütun S2' });
    surukle(await within(s1).findByRole('article', { name: 'E-10 OP 10' }), s2, 'tmi-ie-1');
    expect(await screen.findByText(/Planlama Kokpiti'nden değişir/)).toBeTruthy();
    expect(yazmalar(istekler)).toEqual([]);
    surukle(within(s1).getByRole('article', { name: 'E-1' }), s2, 'p1');
    await vi.waitFor(() => { expect(yazmalar(istekler).map((i) => i.yol)).toContain('/arkon/belgeler/pkgs/p1/yaz'); });
    expect(yazmalar(istekler).find((i) => i.yol.endsWith('/p1/yaz'))?.govde).toMatchObject({ govde: { machine: 'S2' } });
  }, 30000);

  it('Kabul 15: süzgeç açıkken boşluğa bırakılan iş görünen son işin arkasına girer; gizli işler yerinde kalır', async () => {
    const tp = (id: number, ad: string) => ({ kimlik: `tmi-ie-${String(id)}`, surum: 1, govde: {
      id: `tmi-ie-${String(id)}`, no: `E-${String(id)}0`, part: ad, machine: 'S1', status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: id, eslesiyor: true, kaynak: { tur: 'makine', id: 5 } } },
    } });
    const SIRALAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala'] } };
    const istekler = sunucuKur(SIRALAYAN, { belgeler: { ...belgeler, pkgs: [tp(1, 'Mil'), tp(2, 'Gövde'), tp(3, 'Mil'), tp(4, 'Mil'), tp(5, 'Gövde')] } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Sütun S1' }, { timeout: 10000 });
    await within(s1).findByRole('article', { name: 'E-10' }, { timeout: 10000 });
    fireEvent.change(within(b).getByRole('searchbox', { name: 'Ara' }), { target: { value: 'mil' } });
    expect(adlar(s1)).toEqual(['E-10', 'E-30', 'E-40']);
    surukle(within(s1).getByRole('article', { name: 'E-10' }), s1, 'tmi-ie-1');
    await vi.waitFor(() => { expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde).toMatchObject({ yeni: [2, 3, 4, 1, 5].map((n) => `tmi-ie-${String(n)}`) }); });
    istekler.length = 0;
    fireEvent.click(within(await kartAc(s1, 'E-30')).getByRole('button', { name: 'Aşağı' }));
    await vi.waitFor(() => { expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde).toMatchObject({ yeni: [1, 2, 4, 3, 5].map((n) => `tmi-ie-${String(n)}`) }); });
  }, 30000);

  it('sütun başı ve kart işaretleri: gecikecek iş, planlı duruş, istasyonu tanımsız iş; tamamlanan iş istenince görünür; Kişi\'de makinedeki iş söylenir', async () => {
    const gun = 24 * 3600e3, simdi = Date.now();
    const paket = (id: string, no: string, ek: object = {}) => ({ kimlik: id, surum: 1, govde: { ...belgeler.pkgs[0]!.govde, id, no, ...ek } });
    sunucuKur(YONETICI, { belgeler: {
      kv: belgeler.kv, downs: [{ kimlik: 'd1', surum: 1, govde: { id: 'd1', title: 'Deneme', reason: 'D-07', scope: 'st', target: 'S2', from: simdi - gun, to: simdi + gun, rep: 'none' } }],
      pkgs: [paket('a', 'E-1', { due: '2020-01-01' }), paket('b', 'E-2', { due: '2099-01-01' }), paket('c', 'E-3', { machine: 'KAPALI' }), paket('d', 'E-4')],
      results: [{ kimlik: 'd', surum: 1, govde: { id: 'd', state: 'done', good: 10, scrap: 0 } }],
    } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const sutun = (ad: string) => within(b).getByRole('region', { name: ad });
    await within(b).findByRole('article', { name: 'E-1' }, { timeout: 10000 });
    expect(within(within(sutun('Sütun S1')).getByRole('article', { name: 'E-1' })).getByRole('button', { name: /gecikecek/ })).toBeTruthy();
    expect(within(sutun('Sütun S1')).queryAllByRole('button', { name: /gecikecek/ })).toHaveLength(1);
    expect(adlar(sutun('Sütun Atanmamış'))).toEqual(['E-3']);
    expect(within(sutun('Sütun S2')).getByText('Planlı duruşta')).toBeTruthy();
    expect(within(sutun('Sütun S1')).queryByText('Planlı duruşta')).toBeNull();
    // Boş sütunda süre yazmaz: "0 dk" iş varmış gibi okunur.
    expect(sutun('Sütun S2').textContent).not.toContain('0 dk');
    expect(adlar(b)).not.toContain('E-4');
    menudenSec(b, 'Diğer', /Tamamlananları göster/);
    expect(adlar(sutun('Sütun S1'))).toContain('E-4');
    menudenSec(b, 'Diğer', /Tamamlananları gizle/);
    expect(adlar(b)).not.toContain('E-4');
    await sutunSec(b, 'Kişi');
    fireEvent.click(within(b).getByRole('button', { name: 'Makine sütunlarını aç' }));
    expect(within(b).getByRole('region', { name: 'İş panosu' }).getAttribute('data-dizilim')).toBe('makine');
  }, 30000);

  // Üretim, Raporlar ve Hazırlık sekmeleri ortak şeritte bant çizmez (4487 D4, D6); bant Çizim stüdyosunda ve TV modunda kalır.
  it('bant "Diğer" düğmesi araç menüsünü açar, Escape ile kapanır', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/cizim');
    const diger = await screen.findByRole('button', { name: 'Diğer' }, { timeout: 10000 });
    const bant = diger.closest('.tc-ay-bant')!;
    expect(diger.getAttribute('aria-expanded')).toBe('false');
    expect(bant.hasAttribute('data-acik')).toBe(false);
    fireEvent.click(diger);
    expect(diger.getAttribute('aria-expanded')).toBe('true');
    expect(bant.hasAttribute('data-acik')).toBe(true);
    expect(document.getElementById(diger.getAttribute('aria-controls')!)?.querySelector('[aria-label="Tema değiştir"]')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(diger.getAttribute('aria-expanded')).toBe('false');
  }, 20000);

  it('Üretim Anomalisi açılır, kayıt yazmaz; amir de açar (2421-4 a); kalite rolünde sayfa açılmaz, ilk açık sayfasına geçer (eski firstPage)', async () => {
    const istekler = sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/anomali');
    await bolum('Raporlar');
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();
    sunucuKur(AMIR, { belgeler });
    arkonAc('/arkon/anomali');
    await bolum('Raporlar');
    cleanup();
    sunucuKur(KALITECI, { belgeler });
    arkonAc('/arkon/anomali');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).not.toBe('/arkon/anomali'); }, { timeout: 10000 });
    expect(screen.queryByRole('region', { name: 'Üretim Anomalisi' })).toBeNull();
  }, 30000);

  it('2421 c: Üretim Anomalisi Eksik işler bölümünü ve özetini gösterir; kapalı eksik kuralı adıyla söylenir', async () => {
    const anomali = {
      tarih: '2026-11-09', hesaplama: '2026-11-09T09:00:00.000Z', esikler: { girisYokDk: 60, adetToleransYuzde: 0 },
      toplam: { beklenen: 0, uretilen: 0, oran: null, hurda: 0, performans: null, planDisi: 0 }, istasyonlar: [], atlanan: 0,
      makineler: [{ makineId: 3, kod: 'ORN-T1', ad: 'Tezgah', istasyonId: 2, beklenen: 60, uretilen: 15, hurda: 0, planDisi: 70, fark: -45, durum: 'isaret' },
        { makineId: 4, kod: 'ORN-T2', ad: 'Tezgah 2', istasyonId: 2, beklenen: 0, uretilen: 0, hurda: 0, planDisi: 0, fark: 0, durum: 'normal' },
        { makineId: 5, kod: 'ORN-T3', ad: 'Tezgah 3', istasyonId: 2, beklenen: 5, uretilen: 5, hurda: 0, planDisi: 0, fark: 0, durum: 'normal' }],
      kisiler: [{ kisiId: 9, ad: 'Deneme Kişi', beklenen: 60, uretilen: 15, hurda: 0, planDisi: 71, fark: -45, durum: 'isaret', performans: null, emekVerimi: null }],
    } satisfies AnomaliCevabi;
    const eksik = {
      hesaplama: '2026-11-09T09:00:00.000Z',
      esikler: { planGerisiDk: 60, kayitsizGun: 1, yarimIsSaat: 24, plansizIsSaat: 24, gecikenEmirGun: 0, bayatPlanSaat: null, olcumsuzIsGun: 0 },
      ozet: { 'plan-gerisi': 1, 'kayitsiz-gun': 0, 'yarim-is': 0, 'plansiz-is': 0, 'geciken-emir': 1, 'bayat-plan': 0, 'geride-onceki': 0, 'olcumsuz-is': 0 },
      olaylar: [
        {
          id: 1, tur: 'plan-gerisi', konu: 'is_emri', isEmriId: 5, uretimEmriId: 4, emirNo: 'E-1', opNo: 10, istasyon: { id: 2, ad: 'Torna' }, kaynak: { tur: 'makine', id: 3, ad: 'Tezgah' },
          deger: 90, kalanAdet: 4, planaGore: false, dayanakAni: '2026-11-09T06:00:00.000Z', nedenler: [], acilis: '2026-11-09T07:00:00.000Z', kapanis: null,
        },
        {
          id: 2, tur: 'geciken-emir', konu: 'uretim_emri', isEmriId: null, uretimEmriId: 4, emirNo: 'E-1', opNo: null, istasyon: null, kaynak: null,
          deger: 3, kalanAdet: null, planaGore: false, dayanakAni: null, nedenler: [], acilis: '2026-11-09T07:00:00.000Z', kapanis: null,
        },
      ],
    } satisfies EksikIslerCevabi;
    const istekler = sunucuKur(YONETICI, { belgeler, uclar: { 'GET /arkon/anomaliler': anomali, 'GET /arkon/eksik-isler': eksik } });
    arkonAc('/arkon/anomali');
    const b = await bolum('Eksik işler');
    await waitFor(() => { expect(within(b).getByText('E-1 · OP 10')).toBeTruthy(); }, { timeout: 10000 });
    expect(b.textContent).toContain('Plan gerisi');
    // 4965: beklentisi ve üretimi olmayan makine yeşil "Normal" değildir.
    const makineBolumu = within(screen.getByRole('region', { name: 'Makine' }));
    expect(['ORN-T2', 'ORN-T3'].map((k) => /Veri yok|Normal/.exec(makineBolumu.getByText(k).closest('.tc-ay3-anom-satir')!.textContent)?.[0])).toEqual(['Veri yok', 'Normal']);
    // Üst rozet de veri yokken iyi durum söylemez.
    expect(screen.queryByText('Geride istasyon yok')).toBeNull();
    expect(b.textContent).toContain('1 sa 30 dk');
    expect(b.textContent).toContain('4 adet kaldı');
    expect(b.textContent).toContain('3 gün');
    expect(screen.getByLabelText('Eksik iş özeti').textContent).toContain('geciken emir');
    expect(screen.getByText(/Kapalı kural: .*Bayat plan/)).toBeTruthy();
    // 4962: makine ve kişi satırı da plan dışını ayrı yazar.
    expect((await bolum('Makine')).textContent).toContain('70 plan dışı');
    expect((await bolum('Kişi')).textContent).toContain('71 plan dışı');
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);
});
