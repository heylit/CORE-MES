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
  it('Pano açılır, istasyonları çizer ve açılışta kayıt yazmaz', async () => {
    const istekler = sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/pano');
    const b = await bolum('Üretim');
    expect(await within(b).findByText('Torna', { exact: false }, { timeout: 10000 })).toBeTruthy();
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
  }, 20000);

  // 3885 B: istasyon tablosu (iş merkezine göre gruplu) ve sağda "Dikkat isteyenler"; istasyon resmi okunmaz, kayıt yazılmaz.
  it('Pano istasyonları tabloda, dikkat isteyenleri panelde gösterir ve kayıt yazmaz', async () => {
    const istekler = sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/pano');
    const b = await bolum('Üretim');
    const tablo = await within(b).findByRole('table', { name: 'İstasyonlar' }, { timeout: 10000 });
    expect(within(tablo).getAllByText('Torna', { exact: false }).length).toBeGreaterThan(0);
    for (const ad of ['İstasyon', 'Durum', 'Üretim', 'OEE', 'Çağrı ve arıza']) expect(within(tablo).getByRole('columnheader', { name: new RegExp(ad) })).toBeTruthy();
    const panel = within(b).getByRole('complementary', { name: 'Dikkat isteyenler' });
    for (const ad of ['Plansız duruş', 'Açık çağrı', 'Açık arıza', 'Planlı duruş · 8 saat', 'En düşük OEE']) {
      expect(within(panel).getByRole('region', { name: ad })).toBeTruthy();
    }
    expect(within(panel).getByText('Plansız duruş yok')).toBeTruthy();
    await bekle();
    expect(istekler.filter((i) => i.yol === '/cizimler/kucuk-resimler')).toEqual([]);
    expect(yazmalar(istekler)).toEqual([]);
  }, 20000);

  // Hata (kart 777): TV modu belgenin tamamını tam ekrana alıyor, kabuk görünür kalıyordu; artık yalnız pano katmanı ekranı kaplar.
  it('TV modu yalnız pano katmanını açar; Escape ile kapanır', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/pano');
    const b = await bolum('Üretim');
    await within(b).findByText('Torna', { exact: false }, { timeout: 10000 });
    const kap = b.querySelector('.tc-ay-tv-kap');
    expect(kap?.hasAttribute('data-tv')).toBe(false);
    fireEvent.click(within(b).getByRole('button', { name: 'TV modu' }));
    expect(kap?.hasAttribute('data-tv')).toBe(true);
    expect(document.documentElement.classList.contains('tc-ay-tv')).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => { expect(kap?.hasAttribute('data-tv')).toBe(false); });
    expect(within(b).getByRole('button', { name: 'TV modu' })).toBeTruthy();
    expect(document.documentElement.classList.contains('tc-ay-tv')).toBe(false);
  }, 20000);

  it('Plan Kuyruğu:yönetici sıra değiştirir ve planlı duruş ekler; hazırlık rolü yalnız görür', async () => {
    let istekler = sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    let b = await bolum('Üretim');
    expect(await within(b).findByText('E-1', { exact: false }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).getAllByRole('button', { name: /aşağı|yukarı|Taşı/i }).length).toBeGreaterThan(0);
    fireEvent.click(within(b).getByRole('button', { name: /Planlı duruşlar/ }));
    expect(await within(b).findByRole('button', { name: /Planlı duruş ekle/ })).toBeTruthy();
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();
    // Seçili bölüm cihazda saklanır (eski planTab); ikinci kişi İş emirleri'nden başlasın.
    window.localStorage.clear();

    istekler = sunucuKur(HAZIRLIK, { belgeler });
    arkonAc('/arkon/planlama');
    b = await bolum('Üretim');
    expect(await within(b).findByText('E-1', { exact: false }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryAllByRole('button', { name: /aşağı|yukarı|Taşı/i })).toEqual([]);
    fireEvent.click(within(b).getByRole('button', { name: /Planlı duruşlar/ }));
    await bekle();
    expect(within(b).queryByRole('button', { name: /Planlı duruş ekle/ })).toBeNull();
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  // 4807: cihazın bağı kişinin istasyonuna çevrilmez; telefonda en üstte bağ değil, kişinin çalıştığı istasyon durur.
  it('Plan Kuyruğu telefonda kişinin açılan istasyonunu en üste koyar', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    try {
      // İstasyon yönetimi varsayılan amirde vardır (bağ önce gelir); yetki tablosundan kaldırılınca kişinin istasyonu.
      const yetkiler = { kimlik: 'perms', surum: 1, govde: { v: { lead: ['page.op', 'page.board', 'page.plan'] } } };
      for (const [kv, ilk] of [[belgeler.kv, 'S1'], [[...belgeler.kv, yetkiler], 'S2']] as const) {
        sunucuKur({ ...AMIR, istasyon: 'S2' }, { belgeler: { ...belgeler, kv: [...kv] } });
        window.localStorage.setItem('arkon:station', JSON.stringify('S1'));
        arkonAc('/arkon/planlama');
        await within(await bolum('Üretim')).findByText('E-1', { exact: false }, { timeout: 10000 });
        await waitFor(() => { expect(document.querySelector('.tc-ay3-seritler')?.textContent).toMatch(new RegExp(`^${ilk}`)); });
        cleanup();
      }
    } finally { Reflect.deleteProperty(window, 'innerWidth'); }
  }, 30000);

  it('Plan Kuyruğu (kart 527): Hazırlık kuyruğu sıralar, plan kartta referans görünür; sıra plana değil kuyruk ucuna gider', async () => {
    const tp = (id: number, plan: number, kuyruk: number) => ({ kimlik: `tmi-ie-${id}`, surum: 1, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: plan, eslesiyor: true, kaynak: { tur: 'makine', id: 5 } },
        kuyruk: { sira: kuyruk, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z' }, planSaati: { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' } },
    } });
    const SIRALAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala'] } };
    const istekler = sunucuKur(SIRALAYAN, { belgeler: { ...belgeler, pkgs: [tp(1, 1, 2), tp(2, 2, 1)] } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Şerit S1' }, { timeout: 10000 });
    expect(await within(s1).findByText('Planda 2. · öne alındı')).toBeTruthy();
    expect(within(s1).getByText('Planda 1. · geri alındı')).toBeTruthy();
    expect(within(s1).getByText('Planla 2 fark: 2 iş sırası farklı')).toBeTruthy();
    expect(within(s1).getByRole('button', { name: /Plan sırasına dön/ })).toBeTruthy();
    expect(within(s1).queryByRole('button', { name: /Plana öner/ })).toBeNull();
    expect(within(s1).queryByRole('combobox', { name: 'İstasyona taşı' })).toBeNull();
    fireEvent.click(within(s1).getAllByRole('button', { name: 'Aşağı' })[0]!);
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kuyruk-sira/sirala')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/kuyruk-sira/sirala')?.govde)
      .toMatchObject({ istasyon: 'S1', onceki: ['tmi-ie-2', 'tmi-ie-1'], yeni: ['tmi-ie-1', 'tmi-ie-2'] });
    expect(istekler.some((i) => i.yol.startsWith('/arkon/plan-sira'))).toBe(false);
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  it('Plan Kuyruğu (kart 3784): Makine görünümünde makine şeritleri; iş neden seçilerek aynı istasyonun başka makinesine verilir, atanmış işte iz ve Plana dön', async () => {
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
    fireEvent.click(within(await within(b).findByRole('group', { name: 'Kuyruk türü' }, { timeout: 10000 })).getByRole('button', { name: 'Makine' }));
    const m1 = await within(b).findByRole('region', { name: 'Şerit M1' }, { timeout: 10000 });
    const m2 = within(b).getByRole('region', { name: 'Şerit M2' });
    expect(await within(m2).findByText('Hazırlık verdi: M2 (plan: M1)')).toBeTruthy();
    expect(within(m2).getByRole('button', { name: 'Plana dön' })).toBeTruthy();
    expect(within(m1).getByText('Planda kilitli')).toBeTruthy();
    fireEvent.click(await within(m1).findByRole('button', { name: 'Başka yere ver' }));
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
  const sahaKur = (genislik?: number) => {
    if (genislik) vi.stubGlobal('innerWidth', genislik);
    const tesis = { ...TESIS, mcs: [{ id: 'M1', name: 'Torna 1', st: 'S1' }, { id: 'M2', name: 'Torna 2', st: 'S1' }, { id: 'F1', name: 'Freze 1', st: 'S2' }] };
    const tp = (id: number, mc: string, saha?: object) => ({ kimlik: `tmi-ie-${id}`, surum: 4, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', mc, status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: id, eslesiyor: !saha, kaynak: { tur: 'makine', id: 5 }, ...(saha ? { saha } : {}) }, yer: { tur: 'makine', id: saha ? 6 : 5 } },
    } });
    const saha = { tur: 'makine', id: 6, hedef: 'M2', neden: 'ariza', aciklama: null, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z', plan: 'M1' };
    const ATAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala', 'arkon.kuyruk-ata'] } };
    const istekler = sunucuKur(ATAYAN, {
      belgeler: { ...belgeler, kv: [{ kimlik: 'plant', surum: 4, govde: { v: tesis } }, ...belgeler.kv.slice(1)], pkgs: [tp(1, 'M1'), tp(3, 'M1'), tp(2, 'M2', saha)] },
      uclar: { 'POST /arkon/saha-atamasi/ver': { duraklatildi: false }, 'POST /arkon/saha-atamasi/plana-don': { duraklatildi: false }, 'POST /arkon/kuyruk-sira/sirala': { surum: 1 } },
    });
    arkonAc('/arkon/planlama');
    return istekler;
  };
  const makineGorunumu = async () => {
    const b = await bolum('Üretim');
    fireEvent.click(within(await within(b).findByRole('group', { name: 'Kuyruk türü' }, { timeout: 10000 })).getByRole('button', { name: 'Makine' }));
    const m1 = await within(b).findByRole('region', { name: 'Şerit M1' }, { timeout: 10000 });
    await within(m1).findByLabelText('E-30 Parça 3');
    return { m1, m2: within(b).getByRole('region', { name: 'Şerit M2' }) };
  };
  const surukle = (kart: HTMLElement, hedef: HTMLElement, id: string) => {
    const dataTransfer = { setData: () => undefined, getData: () => id };
    fireEvent.dragStart(kart, { dataTransfer });
    fireEvent.dragOver(hedef, { dataTransfer });
    fireEvent.drop(hedef, { dataTransfer });
    fireEvent.dragEnd(kart, { dataTransfer });
  };

  it('Plan Kuyruğu (kart 3784): başka şeride sürükleyince neden penceresi, aynı şeritte sıra, atanmışı plana bırakınca Plana dön onayı', async () => {
    const istekler = sahaKur();
    const { m1, m2 } = await makineGorunumu();
    surukle(within(m1).getByLabelText('E-10 Parça 1'), m2, 'tmi-ie-1');
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' });
    expect(within(p).getByText('M2')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    surukle(within(m1).getByLabelText('E-30 Parça 3'), within(m1).getByLabelText('E-10 Parça 1'), 'tmi-ie-3');
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kuyruk-sira/sirala')).toBe(true); });
    expect(screen.queryByRole('dialog')).toBeNull();
    surukle(within(m2).getByLabelText('E-20 Parça 2'), m1, 'tmi-ie-2');
    const don = await screen.findByRole('dialog', { name: 'Plana dön' });
    fireEvent.click(within(don).getByRole('button', { name: 'Plana dön' }));
    await vi.waitFor(() => { expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/plana-don')?.govde).toMatchObject({ isEmriId: 2 }); });
    expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(false);
  }, 30000);

  it('Plan Kuyruğu (kart 3784): başka istasyonun makinesine bırakınca pencere onay satırını gösterir, istek onayla gider', async () => {
    const istekler = sahaKur();
    const { m1 } = await makineGorunumu();
    const f1 = within(await bolum('Üretim')).getByRole('region', { name: 'Şerit F1' });
    surukle(within(m1).getByLabelText('E-10 Parça 1'), f1, 'tmi-ie-1');
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' });
    expect(within(p).getByText(/Hedef makine başka istasyonda \(S2; plan S1\)/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Operatör yok' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Ver (başka istasyon)' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).toMatchObject({ isEmriId: 1, hedef: 'F1', neden: 'operator-yok', onay: true });
  }, 30000);

  it('Plan Kuyruğu (kart 3784): bölünmüş işin parçası başka makineye verilir, istek parça numarasını taşır', async () => {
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
    fireEvent.click(within(await within(b).findByRole('group', { name: 'Kuyruk türü' }, { timeout: 10000 })).getByRole('button', { name: 'Makine' }));
    const m2 = await within(b).findByRole('region', { name: 'Şerit M2' }, { timeout: 10000 });
    fireEvent.click(await within(m2).findByRole('button', { name: 'Başka yere ver' }));
    const p = await screen.findByRole('dialog', { name: 'E-70 başka yere ver' });
    fireEvent.change(within(p).getByRole('combobox', { name: /Hedef/ }), { target: { value: 'M3' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Aparat ya da malzeme orada' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Ver' }));
    await vi.waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/saha-atamasi/ver')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/arkon/saha-atamasi/ver')?.govde).toMatchObject({ isEmriId: 7, hedef: 'M3', parcaNo: 2 });
  }, 30000);

  it('Plan Kuyruğu (kart 3784) telefonda: uzun bas hedef listesini açar; kısa dokunuş ve 10 px üstü kayma açmaz, titreme açar', async () => {
    // jsdom'da PointerEvent yok: dokunma türü ve konum fare olayının üstüne kurulur.
    if (!('PointerEvent' in window)) {
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerType: string;
        constructor(tur: string, g: PointerEventInit = {}) { super(tur, g); this.pointerType = g.pointerType ?? ''; }
      });
    }
    sahaKur(360);
    const { m1 } = await makineGorunumu();
    const kart = within(m1).getByLabelText('E-10 Parça 1');
    const bas = (x = 100, y = 100) => fireEvent.pointerDown(kart, { pointerType: 'touch', clientX: x, clientY: y });
    const bekleMs = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
    bas(); await bekleMs(150); fireEvent.pointerUp(kart, { pointerType: 'touch' }); await bekleMs(600);
    expect(screen.queryByRole('dialog')).toBeNull();
    bas(); fireEvent.pointerMove(kart, { pointerType: 'touch', clientX: 130, clientY: 100 }); await bekleMs(700);
    expect(screen.queryByRole('dialog')).toBeNull();
    bas(); fireEvent.pointerMove(kart, { pointerType: 'touch', clientX: 103, clientY: 102 });
    const p = await screen.findByRole('dialog', { name: 'E-10 başka yere ver' }, { timeout: 2000 });
    expect(within(p).getByRole('combobox', { name: /Hedef/ })).toBeTruthy();
  }, 30000);

  it('Plan Kuyruğu sürükleme: taşınan kart soluk, hedef kartta giriş çizgisi; kartın kendi üstünde çizgi yok, bırakınca ikisi de kalkar', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Şerit S1' }, { timeout: 10000 });
    const k1 = await within(s1).findByLabelText('E-1 Parça A');
    const k2 = within(s1).getByLabelText('E-2 Parça B');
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

  it('Planla karşılaştır (638 b): anahtar açıkken şeritte solda canlı plan sırası salt okunur, sağda kuyruk; farklı sıradaki iş vurgulu', async () => {
    const tp = (id: number, plan: number, kuyruk: number) => ({ kimlik: `tmi-ie-${id}`, surum: 1, govde: {
      id: `tmi-ie-${id}`, no: `E-${id}0`, part: `Parça ${id}`, machine: 'S1', status: 'published', target: 4, cycle: 30, plan: [], steps: [], files: [], due: '',
      tmi: { isEmriId: id, plan: { canli: true, sira: plan, eslesiyor: true, kaynak: { tur: 'makine', id: 5 } },
        kuyruk: { sira: kuyruk, kisi: 'Deneme Hazirlik', zaman: '2026-10-25T08:00:00Z' }, planSaati: { baslangic: '2026-10-25T07:30:00Z', bitis: '2026-10-25T09:40:00Z' } },
    } });
    const SIRALAYAN: Deneme = { ...HAZIRLIK, kullanici: { ...HAZIRLIK.kullanici, islemler: [...HAZIRLIK.kullanici.islemler, 'arkon.kuyruk-sirala'] } };
    const istekler = sunucuKur(SIRALAYAN, { belgeler: { ...belgeler, pkgs: [tp(1, 1, 2), tp(2, 2, 1), tp(3, 3, 3)] } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const s1 = await within(b).findByRole('region', { name: 'Şerit S1' }, { timeout: 10000 });
    expect(within(s1).queryByRole('group', { name: 'Canlı plan S1' })).toBeNull();
    // 892 a: kapalıyken kartta yalnız planla farkı olan işin tek çipi; planla aynı iş ve plan saatleri ayrıntıdadır.
    expect(await within(s1).findByText('Planda 2. · öne alındı')).toBeTruthy();
    expect(within(s1).queryByText('Planla aynı · 3.')).toBeNull();
    expect(within(s1).queryAllByText(/^Planda .* – /)).toEqual([]);
    fireEvent.click(within(b).getByRole('checkbox', { name: 'Planla karşılaştır' }));
    const plan = await within(s1).findByRole('group', { name: 'Canlı plan S1' });
    expect(within(within(s1).getByRole('group', { name: 'Kuyruk S1' })).getByText('Planla aynı · 3.')).toBeTruthy();
    expect(within(s1).getAllByText(/^Planda .* – /).length).toBe(3);
    const satirlar = plan.querySelectorAll('.tc-ay3-plan-satir');
    expect([...satirlar].map((x) => x.getAttribute('aria-label'))).toEqual(['E-10 Planda 1. · geri alındı', 'E-20 Planda 2. · öne alındı', 'E-30 Planla aynı · 3.']);
    expect([...satirlar].map((x) => x.getAttribute('data-fark'))).toEqual(['farkli', 'farkli', null]);
    expect(within(plan).queryAllByRole('button')).toEqual([]);
    const kuyruk = within(s1).getByRole('group', { name: 'Kuyruk S1' });
    expect([...kuyruk.querySelectorAll('.tc-ay3-kart')].map((x) => x.getAttribute('data-kayma'))).toEqual(['tmi-ie-2', 'tmi-ie-1', 'tmi-ie-3']);
    expect(within(kuyruk).getAllByRole('button', { name: 'Aşağı' }).length).toBe(3);
    fireEvent.click(within(b).getByRole('checkbox', { name: 'Planla karşılaştır' }));
    await waitFor(() => { expect(within(s1).queryByRole('group', { name: 'Canlı plan S1' })).toBeNull(); });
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
    const s1 = await within(b).findByRole('region', { name: 'Şerit S1' }, { timeout: 10000 });
    await within(s1).findByLabelText('E-1 Parça A');
    pkgs[0]!.govde.seq = 30;
    fireEvent.click(within(s1).getAllByRole('button', { name: 'Aşağı' })[0]!);
    await waitFor(() => {
      expect([...s1.querySelectorAll('.tc-ay3-kart')].map((x) => x.getAttribute('data-kayma'))).toEqual(['p2', 'p1']);
    }, { timeout: 10000 });
    const k1 = within(s1).getByLabelText('E-1 Parça A');
    const k2 = within(s1).getByLabelText('E-2 Parça B');
    expect(k1.style.getPropertyValue('--kayma-y')).toBe('-100px');
    expect(k2.style.getPropertyValue('--kayma-y')).toBe('100px');
  }, 30000);

  it('T12: Kuyruk yetkisiyle giren operatör iş panosunu görür (4705); sıra ve atama düğmesi yok', async () => {
    localStorage.setItem('arkon:station', JSON.stringify('S2'));
    const istekler = sunucuKur(KUYRUKCU, { belgeler, uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1, istasyon: 'S2' })]) } });
    arkonAc('/kuyruk');
    const b = await bolum('Üretim');
    expect(await within(b).findByRole('article', { name: 'ORN-UE-1 OP 20' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('region', { name: /^Şerit / })).toBeNull();
    expect(within(b).queryAllByRole('button', { name: /aşağı|yukarı|Taşı/i })).toEqual([]);
    expect(yazmalar(istekler)).toEqual([]);
  }, 20000);

  it('T12: planlama yetkisi olan düzenlenen Plan Kuyruğu\'nu görür; "İş panosu" onun üçüncü görünümüdür ve bütün işlerle açılır', async () => {
    sunucuKur(YONETICI, { belgeler: ikiMerkezli, uclar: { 'GET /arkon/is-takibi': ornekCevap([1, 2].map((n) => ornekIs({ isEmriId: n, istasyon: n === 1 ? 'S1' : 'S9', benim: false, istasyonum: false, malzeme: null }))) } });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    const bos = await within(b).findByRole('region', { name: 'Şerit S2' }, { timeout: 10000 });
    // 4221: şeritler paketlerden önce çizilir; dosyanın ilk testinde (soğuk yükleme) paketler gelmeden S1 de boş görünüyordu.
    await within(b).findByText('E-1', { exact: false }, { timeout: 10000 });
    expect(bos.querySelector('.tc-ay3-serit-bas > b')?.textContent).toBe('S2');
    expect(within(bos).getByText('İş emri sürükle').classList.contains('tc-ay3-serit-bos')).toBe(true);
    expect(within(b).getByRole('region', { name: 'Şerit S1' }).querySelector('.tc-ay3-serit-bos')).toBeNull();
    fireEvent.click(within(b).getByRole('button', { name: 'İş panosu' }));
    expect(await within(b).findByRole('article', { name: 'ORN-UE-1 OP 20' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).getByRole('button', { name: 'Tümü 2' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(within(b).getByRole('group', { name: 'İş merkezi' })).getByRole('button', { name: 'Talaşlı' }));
    expect(within(b).getByRole('button', { name: 'Tümü 1' })).toBeTruthy();
    expect(within(b).queryByRole('region', { name: /^Şerit / })).toBeNull();
  }, 20000);

  it('Plan Kuyruğu telefonda (618e): görünüm seçenekleri "Görünüm" düğmesinin altında, istasyonun şeridi en üstte; genişte seçenekler açıktır', async () => {
    vi.stubGlobal('innerWidth', 360);
    localStorage.setItem('arkon:station', JSON.stringify('S2'));
    try {
      sunucuKur(YONETICI, { belgeler });
      arkonAc('/arkon/planlama');
      const b = await bolum('Üretim');
      const gorunum = await within(b).findByRole('button', { name: 'Görünüm' }, { timeout: 10000 });
      expect(within(b).queryByRole('checkbox', { name: 'Tamamlananları göster' })).toBeNull();
      fireEvent.click(gorunum);
      expect(gorunum.getAttribute('aria-expanded')).toBe('true');
      expect(within(b).getByRole('checkbox', { name: 'Tamamlananları göster' })).toBeTruthy();
      const seritler = await within(b).findAllByRole('region', { name: /^Şerit / });
      expect(seritler.map((s) => s.getAttribute('aria-label'))).toEqual(['Şerit S2', 'Şerit S1']);
    } finally {
      vi.unstubAllGlobals();
      localStorage.clear();
    }
  }, 20000);

  it('Plan Kuyruğu genişte: "Görünüm" düğmesi yok, seçenekler ve şerit sırası olduğu gibi', async () => {
    sunucuKur(YONETICI, { belgeler });
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    expect(await within(b).findByRole('checkbox', { name: 'Tamamlananları göster' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('button', { name: 'Görünüm' })).toBeNull();
    const seritler = await within(b).findAllByRole('region', { name: /^Şerit / });
    expect(seritler.map((s) => s.getAttribute('aria-label'))).toEqual(['Şerit S1', 'Şerit S2']);
  }, 20000);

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
    await bolum('Üretim');
    await bekle();
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();
    sunucuKur(AMIR, { belgeler });
    arkonAc('/arkon/anomali');
    await bolum('Üretim');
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
    expect(screen.queryByText('Eksik yok')).toBeNull();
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
