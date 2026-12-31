import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { OTURUM_BITTI } from '../../../../ortak/veri/api.ts';
import { NUMUNE_KART_TESLIMI_OLAYI } from './kurallar.ts';
import { NumunePenceresi } from './Pencereler.tsx';
import { vardiyaOzetiAcilabilirMi, vardiyaOzetiniAc } from './vardiya-ozeti-istegi.ts';
import type * as KartDegistir from '../../../../ortak/veri/kart-degistir.ts';
import { arkonAc, OPERATOR, sunucuKur, teslimiOnayla, teslimKutusu, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';
import type { HataliCevabi, HataliIptalAdayiCevabi, HataliIptalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Üretim Terminali: açılışta yazma yok; üretim yetkisi olan başlatır; yetkisi olmayan yalnız görür; önizleme hiç yazmaz.
// Paket ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); kartDinleyicileri.length = 0; });

// 3392 a madde 7: kişi kartı kabukta okunur; testte okutma dinleyicilere doğrudan bildirilir.
const kartDinleyicileri: ((k: { id: number }) => void)[] = [];
vi.mock('../../../../ortak/veri/kart-degistir.ts', async (asil) => ({
  ...(await asil<typeof KartDegistir>()),
  kartOkununca: (f: (k: { id: number }) => void) => { kartDinleyicileri.push(f); return () => { kartDinleyicileri.splice(kartDinleyicileri.indexOf(f), 1); }; },
}));
const kisiKartiOkut = (id: number) => { act(() => { for (const f of [...kartDinleyicileri]) f({ id }); }); };

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const PAKET = {
  id: 'pk-deneme-1', no: 'IE-DENEME-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme',
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const sunucu = (ek: { kimlik: string; surum: number; govde: unknown }[] = []) => ({
  belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...ek] },
});
const yazmalar = (l: Istek[]) => l.filter((i) => i.yontem !== 'GET' && i.yol !== '/arkon/iletiler');
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string; orderNo?: string }[] }).satirlar ?? []);
const sonuclar = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/results/${PAKET.id}/yaz`).map((i) => (i.govde as { govde: { state?: string } }).govde);
const ekran = async () => screen.findByRole('region', { name: 'Aktif iş emri' }, { timeout: 10000 });
// 4637: genişte iş ayrıntısı (panel, talimatlar, teknik resim) sağ kenardaki açılır sekmelerden pencerede açılır.
const acilirDugme = async (ad: RegExp) => within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, { timeout: 10000 })).findByRole('button', { name: ad }, { timeout: 10000 });
const acilirAc = async (ad: RegExp) => { fireEvent.click(await acilirDugme(ad)); };
// 5114: emir bağı olan işte talimatlar alttaki iş akışının Hazırlık adımından açılır.
const hazirlikAdimi = async () => within(await screen.findByRole('navigation', { name: /^İşin adımları: / }, { timeout: 10000 })).findByRole('button', { name: /^Hazırlık/ }, { timeout: 10000 });
const hazirlikAc = async () => { fireEvent.click(await hazirlikAdimi()); };
// 4637 F: sıra şeridi yok; işler alttaki rıhtımın "İşler" düğmesinden İş ayrıntısı penceresinde açılır.
const islerPenceresi = async () => { await acilirAc(/^Sıradaki/); return screen.findByRole('dialog', { name: /^İş ayrıntısı/ }, { timeout: 10000 }); };
const isSatirlari = (p: HTMLElement) => within(p).getAllByRole('row').filter((r) => /IE-/.test(r.textContent ?? ''));
const baskaIseGec = async () => {
  const p = await islerPenceresi();
  const tr = await waitFor(() => { const l = isSatirlari(p).filter((r) => !/Ekranda/.test(r.textContent ?? '')); expect(l.length).toBeGreaterThan(0); return l[0]!; }, { timeout: 10000 });
  fireEvent.click(tr);
  fireEvent.click(within(p).getByRole('button', { name: 'Bu işe geç' }));
};

// 5148: büyük tuşun işi değişince kısa süre basılmaz; test tuşun açılmasını bekler.
const tusAcilsin = () => waitFor(() => { expect(document.querySelector('.tc-ie-ana > :not([data-kilitli], :disabled)')).not.toBeNull(); }, { timeout: 5000 });
const isDurumu = () => within(screen.getByRole('group', { name: 'İş durumu' }));
const isiBaslat = async () => { await tusAcilsin(); fireEvent.click(isDurumu().getByRole('button', { name: /Başlat/ })); };
const duzeltAc = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Düzelt', hidden: true }, { timeout: 10000 })); await waitFor(() => { expect(document.querySelector('[data-duzelt]:not(:has([data-kilitli]))')).not.toBeNull(); }); };
const adetYazisi = (tur: 'hatali' | 'kalan' | 'toplam') => document.querySelector(`.tc-ie-adetler > [data-tur="${tur}"] > dd`)?.textContent;

describe('A1 Üretim Terminali', () => {
  it('3778: terminal başka sayfadayken refakat kartı yoklaması durur; terminale dönünce hemen okur', async () => {
    // Ayrı kimlik: aynı kimlik ve sürümle farklı gövde cihaz aynasında kalıp sonraki testlerin paketini değiştirirdi.
    const tmiPaket = { ...PAKET, id: 'pk-deneme-gizli', tmi: { emirId: 77 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmiPaket.id, surum: 1, govde: tmiPaket }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali', { kabuktaki: true });
    await ekran();
    const kartOkumasi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol.startsWith('/arkon/refakat-kartlari')).length;
    await waitFor(() => { expect(kartOkumasi()).toBeGreaterThan(0); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    const once = kartOkumasi();
    fireEvent.click(screen.getByRole('link', { name: 'Başka sayfaya git' }));
    await new Promise((r) => setTimeout(r, 500));
    expect(kartOkumasi()).toBe(once);
    fireEvent.click(screen.getByRole('link', { name: 'Terminale dön' }));
    await waitFor(() => { expect(kartOkumasi()).toBe(once + 1); }, { timeout: 5000 });
  }, 40000);

  it('3777: başka istasyonun paket iletisi paketleri yeniden çekmez, yalnız bildirir; bu istasyonun ve buradan taşınan paketin iletisi çeker', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    const paketOkumasi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/arkon/belgeler/pkgs').length;
    await waitFor(() => { expect(paketOkumasi()).toBeGreaterThan(0); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      const once = paketOkumasi();
      kanal.postMessage({ type: 'pkg', id: 'pk-baska-1', no: 'IE-BASKA-1', rev: 'A', version: 1, machine: 'IST-9', mid: 'deneme-1' });
      expect(await screen.findByText(/IST-9 için iş terminale gönderildi/, {}, { timeout: 5000 })).toBeTruthy();
      await new Promise((r) => setTimeout(r, 300));
      expect(paketOkumasi()).toBe(once);
      kanal.postMessage({ type: 'pkg', id: PAKET.id, no: PAKET.no, rev: 'A', version: 2, machine: 'IST-9', mid: 'deneme-2' });
      await waitFor(() => { expect(paketOkumasi()).toBe(once + 1); }, { timeout: 5000 });
      kanal.postMessage({ type: 'pkg', id: 'pk-yeni-1', no: 'IE-YENI-1', rev: 'A', version: 1, machine: 'IST-1', mid: 'deneme-3' });
      await waitFor(() => { expect(paketOkumasi()).toBe(once + 2); }, { timeout: 5000 });
    } finally {
      kanal.close();
    }
  }, 40000);

  it('4214 D2a: sunucunun paket kaydı iletisi yalnız bu istasyona değiyorsa paketleri yeniden çeker; ard arda iletiler tek okuma', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    const paketOkumasi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/arkon/belgeler/pkgs').length;
    await waitFor(() => { expect(paketOkumasi()).toBeGreaterThan(0); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      const once = paketOkumasi();
      kanal.postMessage({ type: '$db', store: 'pkgs', id: 'pk-baska-1', st: ['IST-9'], mid: 'd2a-1' });
      await new Promise((r) => setTimeout(r, 700));
      expect(paketOkumasi()).toBe(once);
      for (const [i, id] of ['pk-yeni-1', 'pk-yeni-2', 'pk-yeni-3'].entries()) kanal.postMessage({ type: '$db', store: 'pkgs', id, st: ['IST-1', 'IST-9'], mid: `d2a-${String(i + 2)}` });
      await waitFor(() => { expect(paketOkumasi()).toBe(once + 1); }, { timeout: 5000 });
      await new Promise((r) => setTimeout(r, 700));
      expect(paketOkumasi()).toBe(once + 1);
      kanal.postMessage({ type: '$db', store: 'pkgs', id: PAKET.id, st: ['IST-9'], mid: 'd2a-5' });
      await waitFor(() => { expect(paketOkumasi()).toBe(once + 2); }, { timeout: 5000 });
    } finally {
      kanal.close();
    }
  }, 40000);

  // 4732: önceki adımda hurda kararı verilince terminal açık dururken hedef düşer; eski hedef lot önerisine ve sağlam sayıya geçiyordu.
  const hedefYazar = async (adet: number) => { const d = await ekran(); await waitFor(() => { expect(within(d).getByRole('heading')).toBeTruthy(); expect(adetYazisi('toplam')).toBe(String(adet)); }, { timeout: 10000 }); };
  it('4732: önceki adımın olayından gelen paket iletisinde ekrandaki işin hedefi yenilenir', async () => {
    const paket = { kimlik: 'pk-hedef-1', surum: 1, govde: { ...PAKET, id: 'pk-hedef-1', target: 10 } };
    sunucuKur(ISTASYONLU, { belgeler: { ...sunucu().belgeler, pkgs: [paket] } });
    arkonAc('/uretim-terminali');
    await hedefYazar(10);
    await new Promise((r) => setTimeout(r, 300));
    Object.assign(paket, { surum: 2, govde: { ...paket.govde, target: 9 } });
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      kanal.postMessage({ type: '$db', store: 'pkgs', id: 'pk-hedef-1', st: ['IST-1'], mid: '4732-1' });
      await hedefYazar(9);
    } finally {
      kanal.close();
    }
  }, 40000);

  it('4732: ileti gelmediyse iş açılınca okunan paketin hedefi listeyi yeniler; hedef aynıysa liste yeniden okunmaz', async () => {
    const [bir, iki] = ['1', '2'].map((n) => ({ kimlik: `pk-acilis-${n}`, surum: 1, govde: { ...PAKET, id: `pk-acilis-${n}`, no: `IE-ACILIS-${n}`, target: 10, publishedAt: Number(n) } })) as [{ kimlik: string; surum: number; govde: typeof PAKET }, { kimlik: string; surum: number; govde: typeof PAKET }];
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { ...sunucu().belgeler, pkgs: [bir, iki] } });
    arkonAc('/uretim-terminali');
    await hedefYazar(10);
    await new Promise((r) => setTimeout(r, 500));
    const listeOkumasi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/arkon/belgeler/pkgs').length;
    const once = listeOkumasi();
    for (const p of [bir, iki]) Object.assign(p, { surum: 2, govde: { ...p.govde, target: 9 } });
    await baskaIseGec();
    await hedefYazar(9);
    expect(listeOkumasi()).toBe(once + 1);
    await baskaIseGec();
    await hedefYazar(9);
    await new Promise((r) => setTimeout(r, 500));
    expect(listeOkumasi()).toBe(once + 1);
  }, 40000);

  it('açılışta yazmaz; istasyonun yayınlı işi açılır; başlatma durum kaydı yazar', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    // Bağlantı durumu üst çubukta saatin yanında (soru 488 a); testte cihaz kişiseldir (ortak kaydı yok), bağlı yazar.
    expect(screen.getByRole('status', { name: /Sunucuya bağlı/ }).closest('.tc-ay1-ust')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running' && e.orderNo === 'IE-DENEME-1')).toBe(true); }, { timeout: 10000 });
    await waitFor(() => { expect(sonuclar(istekler).some((r) => r.state === 'running')).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('4675: hedefi çok aşan toplu giriş bir kez sorulur, onaylanınca tek kayıt yazılır', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu([{ kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }]));
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    fireEvent.click(screen.getAllByRole('button', { name: /Toplu giriş/ })[0]!);
    const p = await screen.findByRole('dialog', { name: 'Toplu giriş' });
    fireEvent.change(within(p).getByLabelText('Toplu hurda'), { target: { value: '500' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Hurda nedenini seç' }));
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(within(p).getByRole('alert').textContent).toBe('Büyük giriş: 500 adet, işin hedefi 20. Doğruysa yeniden kaydedin.');
    const sayimlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: { kind?: string; delta?: number }[] }).satirlar ?? []);
    expect(sayimlar()).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Doğru, kaydet' }));
    await waitFor(() => { expect(sayimlar()).toMatchObject([{ kind: 'scrap', delta: 500 }]); }, { timeout: 10000 });
    expect(screen.queryByRole('dialog', { name: 'Toplu giriş' })).toBeNull();
    await waitFor(() => { expect(sonuclar(istekler).some((r) => (r as { scrap?: number }).scrap === 500)).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('3784: Hazırlık işi başka makineye verdiyse eski yerin terminali bildirimde son sayımı ister', async () => {
    const saha = { tur: 'makine', id: 6, hedef: 'ORN-M2', neden: 'ariza', aciklama: null, kisi: 'Deneme Hazirlik', zaman: '2026-11-27T07:00:00Z', plan: 'ORN-M1' };
    const paket = { ...PAKET, mc: 'ORN-M2', tmi: { isEmriId: 41, calisilanMakineler: ['ORN-M1'], plan: { canli: true, sira: 1, eslesiyor: true, kaynak: { tur: 'makine', id: 5 }, saha }, yer: { tur: 'makine', id: 6 } } };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 2, govde: paket }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    expect((await screen.findAllByText('Hazırlık bu işi başka yere verdi (ORN-M2) · eski yerde yapılanın son sayımını girin', undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    // 4696: ileti yüzen bildirimdedir; dokununca İş ayrıntısı Bildirimler sekmesinde açılır (4240 D5).
    fireEvent.click(within(screen.getByRole('region', { name: 'Yeni bildirimler' })).getAllByText('Hazırlık bu işi başka yere verdi (ORN-M2) · eski yerde yapılanın son sayımını girin')[0]!);
    const bilgi = await screen.findByRole('dialog', { name: /^İş ayrıntısı · / });
    expect(within(bilgi).getByRole('tab', { name: /Bildirimler/ }).getAttribute('aria-selected')).toBe('true');
    expect(within(bilgi).getByText('Hazırlık bu işi başka yere verdi (ORN-M2) · eski yerde yapılanın son sayımını girin')).toBeTruthy();
  }, 40000);

  it('3158/3167: yeniden yazılan sayım adedi ekrana döner, yeni kayıt yazmaz; bekleyen işlemin reddi ayrı bildirim olmaz, özet bildirimle söylenir', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const sayimlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: unknown[] }).satirlar ?? []);
    const sayi = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
    await tusAcilsin();
    fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
    await waitFor(() => { expect(sayimlar()).toHaveLength(1); }, { timeout: 10000 });
    expect(sayi()).toBe('1');
    const satir = (delta: number) => ({ kind: 'good', delta, orderNo: PAKET.no, pkgId: PAKET.id });

    window.dispatchEvent(new CustomEvent('arkon-sayim-yeniden-yazildi', { detail: { kind: 'counts', cid: 'orn-1', row: satir(3) } }));
    await waitFor(() => { expect(sayi()).toBe('4'); });
    window.dispatchEvent(new CustomEvent('arkon-rejected', { detail: { kind: 'counts', cid: 'orn-2', row: satir(2), msg: 'ORN ret', bekledi: true } }));
    await waitFor(() => { expect(sayi()).toBe('2'); });
    await new Promise((r) => setTimeout(r, 700));
    expect(sayimlar(), 'ekrana dönen ve geri alınan adet yeni kayıt yazmaz').toHaveLength(1);
    expect(screen.queryByText(/Sayım işlenmedi/)).toBeNull();

    window.dispatchEvent(new CustomEvent('arkon-kuyruk-bitti', { detail: { kesin: 1, karar: 1 } }));
    expect(await screen.findByText('1 işlem kesinleşti, 1 işlem karar bekliyor')).toBeTruthy();
    // İşin son hâli belgeye yazılmadan test bitmesin: gecikmeli yazım sonraki testin isteklerine düşer.
    await waitFor(() => { expect(sonuclar(istekler).some((r) => (r as { good?: number }).good === 2)).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('3764: art arda reddedilen sayımda aynı ret tek bildirim kalır; reddedilen son sayımın "+1" bildirimi kalkar', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const sayi = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
    const satir = { kind: 'good', delta: 1, orderNo: PAKET.no, pkgId: PAKET.id };
    const ret = 'Hammadde (ORN-HM-1) bu istasyonda yetmiyor; 1 eksik. Hammaddeyi bu istasyona teslim ettirin.';
    await tusAcilsin();
    for (const cid of ['orn-r1', 'orn-r2']) {
      fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
      await waitFor(() => { expect(sayi()).toBe('1'); });
      expect(await screen.findAllByText(/İyi parça \+1/)).toHaveLength(1); // 4696: yalnız tuş sütununda (Geri al), kartta yinelenmez
      window.dispatchEvent(new CustomEvent('arkon-rejected', { detail: { kind: 'counts', cid, row: satir, msg: ret } }));
      await waitFor(() => { expect(sayi()).toBe('0'); });
      await waitFor(() => { expect(screen.queryAllByText(/İyi parça \+1/)).toHaveLength(0); });
    }
    expect(screen.getAllByText(/Sayım işlenmedi, sayı geri alındı/)).toHaveLength(1);
    await waitFor(() => { expect(sonuclar(istekler).some((r) => (r as { good?: number }).good === 0)).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('üretim yetkisi olmayan kişi yalnız görür: sayım ve durum düğmeleri yok, yazma gitmez (reddedilen)', async () => {
    const istekler = sunucuKur(ISTASYONLU, sunucu([{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }]));
    arkonAc('/uretim-terminali');
    await ekran();
    expect(await screen.findByText('Bu rol üretim kaydı yapamaz')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Başlat/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /İyi \+1/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Toplu giriş' })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('okutma penceresi kamerayı kendiliğinden açar (283.5); dokunmatikte kod alanı odak almaz (492/1 a)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => {}));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    try {
      // Ayrı kimlik: önceki testlerin yerel kopyasındaki CNC paketi yerine geçmesin.
      const depo = { ...PAKET, id: 'pk-deneme-depo', no: 'IE-DENEME-2', opType: 'depo', st: { items: [{ id: 'k1', code: 'DN-K1', name: 'Deneme kalem', qty: 2, loc: 'R-1', unit: 'adet' }] } };
      sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: depo.id, surum: 1, govde: depo }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
      arkonAc('/uretim-terminali');
      await ekran();
      fireEvent.click(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' }, { timeout: 10000 })).getAllByRole('button')[0]!);
      fireEvent.click(await screen.findByRole('button', { name: /QR/ }, { timeout: 10000 }));
      expect(await screen.findByRole('dialog', { name: 'Ürün kodunu okut' })).toBeTruthy();
      await waitFor(() => { expect(getUserMedia).toHaveBeenCalled(); });
      // Pencere açılınca odağı ilk odaklanabilir öğeye (kamera düğmesi) verir; kod alanı dokunmatikte odak almaz, ekran klavyesi açılmaz.
      expect(document.activeElement).not.toBe(within(screen.getByRole('dialog', { name: 'Ürün kodunu okut' })).getByRole('textbox', { name: 'Kod' }));
    } finally {
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  }, 40000);

  it('teknik resim sekmesi resmi açar (yer tutucu yok); paketsiz dosyada "Doküman yok"', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    await acilirAc(/^Resim ve ölçü/);
    expect(await screen.findByRole('toolbar', { name: 'Teknik resim araçları' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getAllByText('Doküman yok').length).toBeGreaterThan(0);
    expect(screen.queryByText('Bu bölüm hazırlanıyor')).toBeNull();
  }, 40000);

  it('önizleme paketi kimliğiyle açar, yazma düğmesi göstermez ve yazmaz', async () => {
    const istekler = sunucuKur(YONETICI, sunucu());
    arkonAc(`/arkon/onizle/${PAKET.id}`);
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Başlat/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Çağrı' })).toBeNull();
    expect(screen.queryByText('Bu rol üretim kaydı yapamaz')).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('4212: genişte (1280) eksikle gönderilen iş İşler penceresinde "Eksikle gönderildi" işaretiyle görünür', async () => {
    // Bu boyda sağdaki panel sığmaz, İşler penceredir.
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
    try {
      const eksikli = { ...PAKET, id: 'pk-deneme-4212', no: 'IE-DENEME-4212', status: 'published', version: 1,
        history: [{ v: 1, rev: 'A', at: 1, by: 'ORN', st: 'IST-1', eksikle: { m: ['Ana teknik resim seçildi'], g: 'ORN gerekçe' } }] };
      sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: eksikli.id, surum: 1, govde: eksikli }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
      arkonAc('/uretim-terminali');
      await ekran();
      const p = await islerPenceresi();
      expect(await within(p).findByText('Eksikle gönderildi', undefined, { timeout: 10000 })).toBeTruthy();
    } finally { Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight'); }
  }, 40000);

  // 4637 F: sıra şeridi ve şeritten önizleme yok; başka işe geçiş İşler penceresinde "Bu işe geç" ile, yazma yok.
  it('4637 F: başka işe geçiş İşler penceresinden "Bu işe geç" ile; ekrandaki iş değişir, yazma yok', async () => {
    const ikinci = { ...PAKET, id: 'pk-deneme-cark', no: 'IE-DENEME-3', part: 'Deneme ikinci parça' };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }, { kimlik: ikinci.id, surum: 1, govde: ikinci }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'İş ve makine çarkı' })).toBeNull();
    const ilk = within(screen.getByRole('region', { name: 'Aktif iş emri' })).getByRole('heading').textContent;
    await baskaIseGec();
    await waitFor(() => { expect(within(screen.getByRole('region', { name: 'Aktif iş emri' })).getByRole('heading').textContent).not.toBe(ilk); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('2125: makine seçimi ekrandaki işindir; başka işe geçince bırakılır, yeni işin başlatması seçimsiz gider', async () => {
    const ikinci = { ...PAKET, id: 'pk-deneme-secim', no: 'IE-DENEME-4', part: 'Deneme dördüncü parça', mc: 'MK-2' };
    const tesis = { ...TESIS, mcs: [{ id: 'MK-1', name: 'Deneme makine 1', st: 'IST-1' }, { id: 'MK-2', name: 'Deneme makine 2', st: 'IST-1' }] };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: { ...PAKET, mc: 'MK-2' } }, { kimlik: ikinci.id, surum: 1, govde: ikinci }], kv: [{ kimlik: 'plant', surum: 2, govde: { v: tesis } }] } });
    arkonAc('/uretim-terminali');
    // 3338-6 a: makine üst çubuktaki kutudan seçilir; kural makine seçicininkidir.
    const makineler = async () => { fireEvent.click(await screen.findByTitle('Makine · dokununca seçilir', undefined, { timeout: 10000 })); return screen.findByRole('dialog', { name: 'İstasyon ve makine' }); };
    await ekran();
    let p = await makineler();
    fireEvent.click(within(p).getByRole('radio', { name: /MK-1/ }));
    expect(within(p).getAllByText('İş MK-1 makinesine yazılır').length).toBeGreaterThan(0);
    fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
    await baskaIseGec();
    p = await makineler();
    await waitFor(() => { expect(within(p).queryByText('İş MK-1 makinesine yazılır')).toBeNull(); });
    expect(within(p).getAllByRole('radio', { checked: false }).length).toBe(2);
    fireEvent.click(within(p).getByRole('button', { name: /Kapat/ }));
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const baslatma = olaylar(istekler).find((e) => e.state === 'running') as { mcs?: unknown } | undefined;
    expect(baslatma?.mcs).toBeUndefined();
    // Durum belgesi gecikmeli yazılır; beklenmezse ekran kapanırken gider ve sıradaki testin sahte sunucusuna düşer.
    await waitFor(() => { expect(sonuclar(istekler).some((r) => r.state === 'running')).toBe(true); }, { timeout: 10000 });
  }, 40000);


  // 4747: aynı emrin iki operasyonu aynı istasyonda aynı emir numarasını taşır; geçişte sayaç ya da durum değişmese de ekrandaki iş değişmiştir.
  const ikiOperasyon = (ad: string, durum: 'queued' | 'running', good: number) => {
    const isler = [10, 20].map((op) => ({ ...PAKET, id: `pk-${ad}-${String(op)}`, no: `IE-${ad}`, op: `Op ${String(op)} · Torna`, publishedAt: op }));
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: isler.map((govde) => ({ kimlik: govde.id, surum: 1, govde })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: durum === 'queued' ? [] : isler.map((p) => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state: durum, good, scrap: 0, at: Date.now() } })),
    } });
    const satirlar = (tur: string) => istekler.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`)
      .flatMap((i) => (i.govde as { satirlar?: { pkgId?: string; state?: string; kind?: string; delta?: number }[] }).satirlar ?? []);
    const belgeler = (id: string) => istekler.filter((i) => i.yol === `/arkon/belgeler/results/${id}/yaz`).map((i) => (i.govde as { govde: { state?: string; good?: number } }).govde);
    const acik = async () => (/Op (\d+)/i.exec((await ekran()).textContent ?? '')?.[1] ?? '');
    const gec = async () => {
      const once = await acik();
      await baskaIseGec();
      const soru = screen.queryByRole('button', { name: /devam etsin/i });
      if (soru) fireEvent.click(soru);
      await waitFor(async () => { expect(await acik()).not.toBe(once); }, { timeout: 10000 });
      return `pk-${ad}-${await acik()}`;
    };
    return { satirlar, belgeler, gec };
  };
  const topluIyi = async (adet: number) => {
    fireEvent.click(screen.getAllByRole('button', { name: /Toplu giriş/ })[0]!);
    const p = await screen.findByRole('dialog', { name: 'Toplu giriş' });
    fireEvent.change(within(p).getByLabelText('Toplu sağlam'), { target: { value: String(adet) } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
  };

  it('4747: aynı emrin sayacı eşit öteki operasyonuna geçince ilk sayım kaydedilir, dönünce de; geçiş kayıt yazmaz', async () => {
    const t = ikiOperasyon('SAYAC', 'running', 5);
    arkonAc('/uretim-terminali');
    await ekran();
    const ikinci = await t.gec();
    await new Promise((r) => setTimeout(r, 700));
    expect(t.satirlar('counts')).toEqual([]);
    await topluIyi(3);
    await waitFor(() => { expect(t.belgeler(ikinci).some((b) => b.good === 8)).toBe(true); }, { timeout: 10000 });
    expect(t.satirlar('counts')).toMatchObject([{ pkgId: ikinci, kind: 'good', delta: 3 }]);
    const ilk = await t.gec();
    await topluIyi(2);
    await waitFor(() => { expect(t.belgeler(ilk).some((b) => b.good === 7)).toBe(true); }, { timeout: 10000 });
    expect(t.satirlar('counts')).toMatchObject([{ pkgId: ikinci, delta: 3 }, { pkgId: ilk, kind: 'good', delta: 2 }]);
    expect(t.satirlar('events')).toEqual([]);
  }, 40000);

  it('4747: aynı emrin durumu aynı öteki operasyonuna geçince başlatma kaydedilir', async () => {
    const t = ikiOperasyon('DURUM', 'queued', 0);
    arkonAc('/uretim-terminali');
    await ekran();
    const ikinci = await t.gec();
    await isiBaslat();
    await waitFor(() => { expect(t.belgeler(ikinci).some((b) => b.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(t.satirlar('events')).toMatchObject([{ pkgId: ikinci, state: 'running' }]);
  }, 40000);

  it('4747: bütün parçası hatalı adımdan aynı istasyondaki tekrar adımına geçince ilk toplu giriş kaydedilir', async () => {
    const no = 'IE-REWORK';
    const op10 = { ...PAKET, id: 'pk-rework-10', no, op: 'Op 10 · Torna', target: 3, publishedAt: 2, tmi: { emirId: 36, isEmriId: 10, saglam: 0, hatali: 3 } };
    const op17 = { ...PAKET, id: 'pk-rework-17', no, op: 'Op 17 · Torna (tekrar)', target: 3, publishedAt: 1, tmi: { emirId: 36, isEmriId: 17, saglam: 0 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [op10, op17].map((govde) => ({ kimlik: govde.id, surum: 1, govde })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: [op10.id, op17.id].map((id) => ({ kimlik: id, surum: 1, govde: { id, no, state: 'running', good: 0, scrap: 0, at: Date.now() } })),
    } });
    arkonAc('/uretim-terminali');
    const acik = async () => (/Op (\d+)/i.exec((await ekran()).textContent ?? '')?.[1]);
    await waitFor(async () => { expect(await acik()).toBe('10'); }, { timeout: 10000 });
    await baskaIseGec();
    fireEvent.click(await screen.findByRole('button', { name: /devam etsin/i }));
    await waitFor(async () => { expect(await acik()).toBe('17'); }, { timeout: 10000 });
    await topluIyi(3);
    await waitFor(() => { expect(istekler.some((i) => i.yol === `/arkon/belgeler/results/${op17.id}/yaz` && (i.govde as { govde: { good?: number } }).govde.good === 3)).toBe(true); }, { timeout: 10000 });
    expect(istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar: unknown[] }).satirlar)).toMatchObject([{ pkgId: op17.id, kind: 'good', delta: 3 }]);
  }, 40000);

  // 3298: üst şerit sade; tema kabuğun Hesap menüsünde, öteki Arkon sayfaları ana menüde, Vardiya özeti Hesap menüsündedir.
  it.each([['geniş ekranda', false], ['telefonda', true]] as const)('3298: %s üst şeritte Tema, Menü ve vardiya kişi düğmesi yok', async (_ad, dar) => {
    if (dar) {
      Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    }
    try {
      sunucuKur({ ...YONETICI, istasyon: 'IST-1' }, sunucu());
      arkonAc('/uretim-terminali');
      if (dar) await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, { timeout: 10000 }); else await ekran();
      // 3883 madde 8, 9: genişte üst çubukta "İş kartı okut" ve "Çağrı" yok. 4294: telefonda kart okutma Sıradaki görünümünde ("Malzeme kartı okut"), üst çubukta yok.
      expect(screen.queryByRole('button', { name: 'İş kartı okut' })).toBeNull();
      for (const ad of ['Tema değiştir', 'Menü', 'Vardiya özeti ve devir']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Kartı okut' })).toBeNull();
    } finally {
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);

  it('3298: Hesap menüsünün isteği görünür terminalde Vardiya özeti penceresini açar; terminal yokken madde açılamaz', async () => {
    expect(vardiyaOzetiAcilabilirMi()).toBe(false);
    sunucuKur({ ...YONETICI, istasyon: 'IST-1' }, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); });
    act(() => { vardiyaOzetiniAc(); });
    expect(await screen.findByRole('dialog', { name: /Vardiya/ }, { timeout: 10000 })).toBeTruthy();
    cleanup();
    expect(vardiyaOzetiAcilabilirMi()).toBe(false);
  }, 40000);

  // 2001 b: istasyonu belli olmayan operatörde üst şerit listedeki ilk istasyonu seçilmiş gibi göstermiyordu; seçici "atanmış istasyon
  // yok" derken üstte başka istasyon yazıyordu.
  it('5172: eski makine bağı olan cihaz istasyonun bütün makinelerinin işini gösterir ve bağı siler', async () => {
    const tesis = { ...TESIS, mcs: [{ id: 'MK-1', name: 'Deneme makine 1', st: 'IST-1' }, { id: 'MK-2', name: 'Deneme makine 2', st: 'IST-1' }] };
    const pk = (id: string, mc: string, seq: number) => ({ kimlik: id, surum: 1, govde: { ...PAKET, id, no: id.toUpperCase(), mc, seq } });
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [pk('ie-baska', 'MK-1', 2), pk('ie-benim', 'MK-2', 1), pk('ie-bos', '', 3)], kv: [{ kimlik: 'plant', surum: 3, govde: { v: tesis } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    // 4637 F: istasyonun işleri İşler penceresinde.
    const p = await islerPenceresi();
    await waitFor(() => { expect(isSatirlari(p)).toHaveLength(3); }, { timeout: 10000 });
    for (const no of [/IE-BASKA/, /IE-BENIM/, /IE-BOS/]) expect(within(p).queryAllByText(no)).not.toHaveLength(0);
    expect(window.localStorage.getItem('arkon:machine')).toBeNull();
  }, 40000);

  it('5172: makine yazısı canlı planın makinesidir; "Plan başka makinede" sorusu yoktur', async () => {
    const tesis = { ...TESIS, mcs: [{ id: 'MK-1', name: 'Deneme makine 1', st: 'IST-1' }, { id: 'MK-2', name: 'Deneme makine 2', st: 'IST-1' }] };
    const planli = { ...PAKET, id: 'pk-deneme-plan', no: 'IE-DENEME-PLAN', mc: '', tmi: { emirId: 77 } };
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    window.localStorage.setItem('arkon:machine', JSON.stringify('MK-2'));
    sunucuKur(ISTASYONLU, {
      belgeler: { pkgs: [{ kimlik: planli.id, surum: 1, govde: planli }], kv: [{ kimlik: 'plant', surum: 3, govde: { v: tesis } }] },
      uclar: { 'GET /arkon/makine-ayrimlari': { planMakinesi: 'MK-1', ayrimlar: [] } },
    });
    arkonAc('/uretim-terminali');
    await ekran();
    expect(await screen.findByText("MK-1'de başlayacak", undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTitle('Makine · dokununca seçilir').textContent).toMatch(/MK-1/);
    await isiBaslat();
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByRole('dialog', { name: 'Plan başka makinede' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Hangi makinede başlayacak?' })).toBeNull();
  }, 40000);

  it('2001 b: istasyonu olmayan operatörde üst şerit "İstasyon seçilmedi" yazar ve seçici açılır (reddedilen)', async () => {
    const istekler = sunucuKur(OPERATOR, sunucu());
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('dialog', { name: 'Hangi istasyonda?' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByText('Size atanmış istasyon yok')).toBeTruthy();
    const ust = document.querySelector('.tc-ay1-ust');
    expect(ust && within(ust as HTMLElement).getByText('İstasyon seçilmedi')).toBeTruthy();
    expect(ust && within(ust as HTMLElement).queryByText('IST-1')).toBeNull();
    expect(window.localStorage.getItem('arkon:station')).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('3392: istasyonu olmayan cihazda bağlama yetkilisine ilk açılışta istasyon penceresi açılır, eski seçici açılmaz', async () => {
    const istekler = sunucuKur(YONETICI, sunucu());
    arkonAc('/uretim-terminali');
    const p = await screen.findByRole('dialog', { name: 'Cihazın istasyonu' }, { timeout: 10000 });
    expect(within(p).getByRole('radiogroup', { name: 'İstasyon' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hangi istasyonda?' })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);

  it('2001 b: yetkili istasyonu olan operatör onunla açılır, seçici açılmaz', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    const ust = document.querySelector('.tc-ay1-ust') as HTMLElement;
    expect(within(ust).getByText('IST-1')).toBeTruthy();
    expect(within(ust).queryByText('İstasyon seçilmedi')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Hangi istasyonda?' })).toBeNull();
  }, 40000);

  // 3568: talaşlı istasyonda kullanılmış cihazda depo operatörü kendi istasyonunda ve depo sekmeleriyle açılır (kayıt: 4807).
  const kayitlar = () => ['arkon:station', 'arkon:machine'].map((k) => JSON.parse(window.localStorage.getItem(k) ?? 'null') as string | null);
  const IKI_YER = {
    wcs: [{ id: 'ORN-TAL', name: 'ORN talaşlı' }, { id: 'ORN-DEP', name: 'ORN depo' }],
    sts: [{ id: 'ORN-TAL-1', name: 'ORN tezgah', wc: 'ORN-TAL', t: 'cnc' }, { id: 'ORN-DEPO-1', name: 'ORN depo yeri', wc: 'ORN-DEP', t: 'depo' }], mcs: [],
  };
  const ikiYer = () => ({ belgeler: { pkgs: [], kv: [{ kimlik: 'plant', surum: 3568, govde: { v: IKI_YER } }] } });

  it('3568: cihazda başka istasyon kayıtlıyken depo operatörü kendi istasyonunda ve depo sekmeleriyle açılır', async () => {
    // Depo sekmeleri stok.giris ya da stok.cikis olana görünür (3388 a).
    const depocu = { ...OPERATOR, istasyon: 'ORN-DEPO-1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'stok.giris', 'stok.cikis'] } } as Deneme;
    sunucuKur(depocu, ikiYer());
    window.localStorage.setItem('arkon:station', JSON.stringify('ORN-TAL-1'));
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('tab', { name: /Toplama listesi/ }, { timeout: 10000 })).toBeTruthy();
    const ust = document.querySelector('.tc-ay1-ust') as HTMLElement;
    expect(within(ust).getByText('ORN-DEPO-1')).toBeTruthy();
    expect(within(ust).queryByText('ORN-TAL-1')).toBeNull();
    expect(screen.getByRole('tab', { name: /Mal kabul/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Yükle/ })).toBeTruthy();
    expect(kayitlar()).toEqual(['ORN-TAL-1', null]);
  }, 40000);

  // 4807: bağ yetkili kişinindir (3392 a); bağlı istasyonda yetkisi olmayan kişi kendi istasyonunda açılır ama cihazın bağını değiştirmez.
  const BAGLI_TESIS = {
    wcs: [{ id: 'ORN-TAL', name: 'ORN talaşlı' }],
    sts: [{ id: 'ORN-F1', name: 'ORN freze 1', wc: 'ORN-TAL', t: 'cnc' }, { id: 'ORN-F2', name: 'ORN freze 2', wc: 'ORN-TAL', t: 'cnc' }],
    mcs: [{ id: 'ORN-M1', name: 'ORN makine 1', st: 'ORN-F1' }, { id: 'ORN-M2', name: 'ORN makine 2', st: 'ORN-F2' }, { id: 'ORN-M3', name: 'ORN makine 3', st: 'ORN-F2' }],
  };
  const isi = (id: string, st: string) => ({ kimlik: id, surum: 1, govde: { ...PAKET, id, no: `IE-${id.toUpperCase()}`, machine: st } });
  const bagliSunucu = () => ({ belgeler: { pkgs: [isi('orn-is-f1', 'ORN-F1'), isi('orn-is-f2', 'ORN-F2')], kv: [{ kimlik: 'plant', surum: 1, govde: { v: BAGLI_TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'H-1', l: 'ORN çapak' }] } }] } });
  const bagla = (istasyon: string, makine: string | null) => { window.localStorage.setItem('arkon:station', JSON.stringify(istasyon)); window.localStorage.setItem('arkon:machine', JSON.stringify(makine)); };
  // sts: kişinin yetkili istasyonları; sahte sunucu tek istasyon verir, ikinci yetki /arkon/ben cevabından gelir.
  const gir = async (d: Deneme, sts?: string[], sunucusu: Parameters<typeof sunucuKur>[1] = bagliSunucu()) => {
    cleanup();
    const istekler = sunucuKur(d, sunucusu);
    if (sts) {
      const asil = globalThis.fetch;
      vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
        const c = await asil(adres, istek);
        if (!/\/arkon\/(ben|kisiler)$/.test(adres)) return c;
        const g = await c.json() as { kisi?: object; kisiler?: object[] };
        const cok = (k: object) => ({ ...k, istasyonlar: sts });
        return new Response(JSON.stringify(g.kisi ? { kisi: cok(g.kisi) } : { kisiler: (g.kisiler ?? []).map(cok) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
    }
    arkonAc('/uretim-terminali');
    await ekran();
    await new Promise((r) => setTimeout(r, 300));
    return istekler;
  };
  const acilan = (kod: string) => within(document.querySelector('.tc-ay1-ust') as HTMLElement).queryByText(kod) !== null;
  const F1_KISISI: Deneme = { ...OPERATOR, istasyon: 'ORN-F1' };

  it('4807: cihazın istasyonunda yetkisi olmayan kişi kendi istasyonunda açılır; cihazın istasyonu değişmez', async () => {
    bagla('ORN-F2', 'ORN-M2');
    await gir(F1_KISISI);
    expect(acilan('ORN-F1')).toBe(true);
    expect(await screen.findByRole('heading', { name: /IE-ORN-IS-F1/ }, { timeout: 10000 })).toBeTruthy();
    expect(document.body.textContent).not.toContain('ORN-M2');
    expect(kayitlar()).toEqual(['ORN-F2', null]);
  }, 40000);

  it('4807: yetkili, yetkisiz, yetkili sırayla girince üçüncü kişi cihazın istasyonuyla açılır', async () => {
    bagla('ORN-F2', 'ORN-M2');
    const iki = ['ORN-F1', 'ORN-F2'];
    for (const [d, sts, st] of [[F1_KISISI, iki, 'ORN-F2'], [F1_KISISI, undefined, 'ORN-F1'], [F1_KISISI, iki, 'ORN-F2']] as const) {
      await gir(d, sts ? [...sts] : undefined);
      expect(acilan(st)).toBe(true);
    }
    expect(kayitlar()).toEqual(['ORN-F2', null]);
  }, 60000);

  it('4807: yetkisiz kişinin başlatması, sayımı, hurdası ve geri alması kendi istasyonuyla yazılır', async () => {
    bagla('ORN-F2', 'ORN-M2');
    const istekler = await gir(F1_KISISI);
    const satirlar = () => istekler.filter((i) => /^\/arkon\/kayitlar\/(events|counts)\/ekle$/.test(i.yol))
      .flatMap((i) => (i.govde as { satirlar: { machine?: string; kind?: string; delta?: number; state?: string }[] }).satirlar);
    await isiBaslat();
    const arti = await screen.findAllByRole('button', { name: /İyi \+1/ }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(arti[0]!);
    await waitFor(() => { expect(satirlar().some((x) => x.kind === 'good' && x.delta === 1)).toBe(true); }, { timeout: 10000 });
    fireEvent.click((await screen.findAllByRole('button', { name: /Geri al/ }, { timeout: 10000 }))[0]!);
    await waitFor(() => { expect(satirlar().some((x) => x.kind === 'good' && x.delta === -1)).toBe(true); }, { timeout: 10000 });
    fireEvent.click(screen.getAllByRole('button', { name: /Hurda \+1/ })[0]!);
    const p = await screen.findByRole('dialog', { name: /Hurda/ }, { timeout: 10000 });
    fireEvent.click(await within(p).findByRole('button', { name: /ORN çapak/ }, { timeout: 10000 }));
    await waitFor(() => { expect(satirlar().some((x) => x.kind === 'scrap')).toBe(true); }, { timeout: 10000 });
    expect(new Set(satirlar().map((x) => x.machine))).toEqual(new Set(['ORN-F1']));
    expect(JSON.stringify(istekler.map((i) => i.govde))).not.toMatch(/ORN-F2|ORN-M2/);
  }, 60000);

  it('4807: istasyonu olmayan operatör cihazın istasyonunda, listede olmayan istasyonda kişi kendi istasyonunda açılır; kayıt durur. İstasyonsuz cihazda kişinin istasyonu yazılır', async () => {
    bagla('ORN-F2', 'ORN-M2');
    await gir(OPERATOR);
    expect(acilan('ORN-F2')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-F2', null]);
    bagla('ORN-ESKI', null);
    await gir(F1_KISISI);
    expect(acilan('ORN-F1')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-ESKI', null]);
    window.localStorage.removeItem('arkon:station');
    await gir(F1_KISISI);
    expect(kayitlar()[0]).toBe('ORN-F1');
  }, 60000);

  it('4807: istasyon yönetimi olan kişi cihazın istasyonunu değiştirir; sonra giren yetkisiz kişi onu bozmaz', async () => {
    bagla('ORN-F1', null);
    await gir(YONETICI);
    fireEvent.click(screen.getByTitle('İstasyon · dokununca değişir'));
    const p = await screen.findByRole('dialog', { name: 'Cihazın istasyonu' }, { timeout: 10000 });
    fireEvent.click(within(p).getByRole('radio', { name: /ORN-F2/ }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(kayitlar()).toEqual(['ORN-F2', null]); });
    await gir(F1_KISISI);
    expect(acilan('ORN-F1')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-F2', null]);
  }, 60000);

  // 5172 D5, D6: kişi yalnız kendi istasyonları arasında geçer; cihazın kaydı değişmez. Üçüncü istasyon kişinin değildir.
  const UC_YER = { ...BAGLI_TESIS, sts: [...BAGLI_TESIS.sts, { id: 'ORN-F3', name: 'ORN freze 3', wc: 'ORN-TAL', t: 'cnc' }] };
  const ucSunucu = () => {
    const is = (n: number) => ({ kimlik: `orn-uc-${String(n)}`, surum: 1, govde: { ...PAKET, id: `orn-uc-${String(n)}`, no: `IE-UC-${String(n)}`, machine: `ORN-F${String(n)}`, tmi: { emirId: 500 + n, isEmriId: 5000 + n } } });
    return { belgeler: { pkgs: [is(1), is(2), is(3)], kv: [{ kimlik: 'plant', surum: 1, govde: { v: UC_YER } }] } };
  };
  const emirIste = (id: number) => { (window as unknown as { __tmiEmirSec?: number }).__tmiEmirSec = id; act(() => { window.dispatchEvent(new Event('tmi-emir-sec')); }); };
  const IKI = ['ORN-F1', 'ORN-F2'];

  it('5172: iki istasyonu olan operatör ikisi arasında geçer, üçüncüyü görmez; cihazın istasyonu değişmez, başka kişi onunla başlar', async () => {
    bagla('ORN-F1', null);
    await gir(F1_KISISI, IKI, ucSunucu());
    fireEvent.click(screen.getByTitle('İstasyon · dokununca değişir'));
    const p = within(await screen.findByRole('region', { name: 'İstasyonlar' }, { timeout: 10000 }));
    expect(p.queryByText(/ORN-F3/)).toBeNull();
    expect(p.getByText(/bu cihazın istasyonu ORN-F1 olarak kalır/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: /Bu istasyona geç/ }));
    expect(await screen.findByRole('heading', { name: /IE-UC-2/ }, { timeout: 10000 })).toBeTruthy();
    expect(acilan('ORN-F2')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-F1', null]);
    await gir({ ...F1_KISISI, kullanici: { ...F1_KISISI.kullanici, id: 4242 } }, IKI, ucSunucu());
    expect(acilan('ORN-F1')).toBe(true);
  }, 60000);

  it('5172: başka istasyonun işi istenince kişinin kendi istasyonuysa "Oraya geç" işi orada açar; değilse düğme çıkmaz', async () => {
    bagla('ORN-F1', null);
    await gir(F1_KISISI, IKI, ucSunucu());
    await screen.findByRole('heading', { name: /IE-UC-1/ }, { timeout: 10000 });
    emirIste(503);
    expect((await screen.findAllByText(/Bu iş ORN freze 3 istasyonunda \(ORN-F3\)/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Oraya geç' })).toBeNull();
    emirIste(502);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Oraya geç' }, { timeout: 10000 }))[0]!);
    expect(await screen.findByRole('heading', { name: /IE-UC-2/ }, { timeout: 10000 })).toBeTruthy();
    expect(kayitlar()).toEqual(['ORN-F1', null]);
  }, 60000);

  // Hedef istasyonda üç iş var: açılan, listenin ilki değil istenen iştir.
  const kalabalik = () => {
    const u = ucSunucu();
    const ek = [4, 5].map((k) => ({ kimlik: `tmi-ie-500${String(k)}`, surum: 1, govde: { ...PAKET, id: `tmi-ie-500${String(k)}`, no: `IE-UC-${String(k)}`, machine: 'ORN-F2', seq: k, tmi: { emirId: 500 + k, isEmriId: 5000 + k } } }));
    return { ...u, belgeler: { ...u.belgeler, pkgs: [...u.belgeler.pkgs, ...ek] } };
  };

  it('5172: "Oraya geç" hedefteki listenin ilkini değil istenen işi açar', async () => {
    bagla('ORN-F1', null);
    await gir(F1_KISISI, IKI, kalabalik());
    await screen.findByRole('heading', { name: /IE-UC-1/ }, { timeout: 10000 });
    emirIste(505);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Oraya geç' }, { timeout: 10000 }))[0]!);
    expect(await screen.findByRole('heading', { name: /IE-UC-5/ }, { timeout: 10000 })).toBeTruthy();
    expect(acilan('ORN-F2')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-F1', null]);
  }, 60000);

  it('5172: Benim işlerim\'deki öteki istasyonun işi dokununca orada açılır, cihazın istasyonu değişmez', async () => {
    bagla('ORN-F1', null);
    const isler = [1, 5].map((n) => ({ emirId: 500 + n, emirNo: `IE-UC-${String(n)}`, isEmriId: 5000 + n, opNo: 10, istasyon: n === 1 ? 'ORN-F1' : 'ORN-F2', istasyonAd: '', mc: null, makineAd: null, giris: '2026-12-25T06:00:00Z' }));
    await gir(F1_KISISI, IKI, { ...kalabalik(), uclar: { 'GET /arkon/islerim': { isler } } });
    await screen.findByRole('heading', { name: /IE-UC-1/ }, { timeout: 10000 });
    const p = within(await islerPenceresi());
    fireEvent.click(await p.findByRole('button', { name: /Benim işlerim/ }, { timeout: 10000 }));
    fireEvent.click(await p.findByRole('button', { name: /IE-UC-5/ }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /IE-UC-5/ }, { timeout: 10000 })).toBeTruthy();
    expect(acilan('ORN-F2')).toBe(true);
    expect(kayitlar()).toEqual(['ORN-F1', null]);
  }, 60000);

  it('5172: istasyonu kayıtlı olmayan cihazda geçiş yapan kişiye istasyon yeniden sorulmaz, geçiş cihaza yazılmaz', async () => {
    bagla('ORN-F1', null);
    await gir(F1_KISISI, IKI, ucSunucu());
    fireEvent.click(screen.getByTitle('İstasyon · dokununca değişir'));
    fireEvent.click(within(await screen.findByRole('region', { name: 'İstasyonlar' }, { timeout: 10000 })).getByRole('button', { name: /Bu istasyona geç/ }));
    await screen.findByRole('heading', { name: /IE-UC-2/ }, { timeout: 10000 });
    window.localStorage.removeItem('arkon:station');
    await gir(F1_KISISI, IKI, ucSunucu());
    expect(await screen.findByRole('heading', { name: /IE-UC-2/ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(kayitlar()).toEqual([null, null]);
  }, 60000);

  it('3568: istasyon yönetimi olan kişide cihaz kaydı bugünkü gibi önce gelir, kayıt değişmez', async () => {
    sunucuKur({ ...YONETICI, istasyon: 'ORN-DEPO-1' }, ikiYer());
    window.localStorage.setItem('arkon:station', JSON.stringify('ORN-TAL-1'));
    arkonAc('/uretim-terminali');
    await ekran();
    const ust = document.querySelector('.tc-ay1-ust') as HTMLElement;
    expect(within(ust).getByText('ORN-TAL-1')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /Toplama listesi/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 300));
    expect(JSON.parse(window.localStorage.getItem('arkon:station') ?? 'null')).toBe('ORN-TAL-1');
  }, 40000);
});

describe('A1 Üretim Terminali telefonda (618, 615-1 b)', () => {
  const telefon = () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
  };
  afterEach(() => { Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight'); });

  it('operatör işle açılır (Özetim değil); alt bölgedeki Başlat durum kaydı yazar, sonra Durdur, İyi +1, Hurda +1 çıkar, erken Bitir Diğer grubundadır (4649 a: Duraklat yok; 4870)', async () => {
    telefon();
    const istekler = sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    const cubuk = await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
    expect(screen.getByRole('button', { name: /Aktif iş/ })).toBeTruthy();
    // 4294 (M14): bekleyen işte yalnız çalışan düğmeler; İyi +1, Hurda +1 ve Bitir iş başlayınca gelir. Sayfada ikinci düğme grubu yok.
    for (const ad of [/İyi \+1/, /Hurda \+1/, /İşi bitir/]) expect(within(cubuk).queryByRole('button', { name: ad })).toBeNull();
    expect(screen.queryByRole('group', { name: 'İş durumu' })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.click(within(cubuk).getByRole('button', { name: /İşi Başlat/ }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running' && e.orderNo === 'IE-DENEME-1')).toBe(true); }, { timeout: 10000 });
    const sonra = screen.getByRole('group', { name: 'İş eylemleri' });
    expect(within(sonra).getByRole('button', { name: /Durdur/ })).toBeTruthy();
    expect(within(sonra).queryByRole('button', { name: /Duraklat/ })).toBeNull();
    expect(within(sonra).queryByRole('button', { name: /İşi bitir/ })).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Diğer' })).getByRole('button', { name: 'İşi bitir, basılı tutun' })).toHaveProperty('disabled', false);
    expect(within(sonra).getByRole('button', { name: /İyi \+1/ })).toBeTruthy();
    expect(within(sonra).getByRole('button', { name: /Hurda \+1/ })).toBeTruthy();
    // Durdur dokunuşla duruş nedenini sorar; nedensiz durdurmaz.
    fireEvent.click(within(sonra).getByRole('button', { name: /Durdur/ }));
    expect(await screen.findByRole('dialog', { name: 'Neden durdu?' })).toBeTruthy();
    expect(olaylar(istekler).some((e) => e.state === 'stopped')).toBe(false);
    // Nedene tek dokunuş kaydeder; ayrı kaydet düğmesi yok (696).
    expect(within(screen.getByRole('dialog', { name: 'Neden durdu?' })).queryByRole('button', { name: /Duruşu kaydet/ })).toBeNull();
  }, 40000);

  it('istasyon yönetimi olan kişi cihazın istasyonunu üst çubuktaki kutudan değiştirir; çark yok', async () => {
    const ikiIstasyon = { ...TESIS, sts: [...TESIS.sts, { id: 'IST-2', name: 'Deneme ikinci tezgah', wc: 'TAL', t: 'cnc' }] };
    sunucuKur({ ...YONETICI, istasyon: 'IST-1' }, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 7, govde: { v: ikiIstasyon } }] } });
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    arkonAc('/uretim-terminali');
    fireEvent.click(await screen.findByTitle('İstasyon · dokununca değişir', undefined, { timeout: 10000 }));
    expect(screen.queryByRole('region', { name: 'İş ve makine çarkı' })).toBeNull();
    const p = await screen.findByRole('dialog', { name: 'Cihazın istasyonu' });
    expect(within(p).getByRole('radio', { name: /IST-1/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(p).getByRole('radio', { name: /IST-2/ }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    expect(JSON.parse(window.localStorage.getItem('arkon:station') ?? 'null')).toBe('IST-2');
    await waitFor(() => { expect(screen.getAllByText('IST-2').length).toBeGreaterThan(0); }, { timeout: 10000 });
  }, 40000);

  it('793 b: yalnız kendi istasyonu olan operatörde istasyon seçilmez (reddedilen)', async () => {
    telefon();
    const ikiIstasyon = { ...TESIS, sts: [...TESIS.sts, { id: 'IST-2', name: 'Deneme ikinci tezgah', wc: 'TAL', t: 'cnc' }] };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 7, govde: { v: ikiIstasyon } }] } });
    arkonAc('/uretim-terminali');
    await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: /İstasyonlar ·/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bu istasyona geç' })).toBeNull();
    // 3338-6 a: seçecek istasyon ya da makine yoksa istasyon kutusu düz yazıdır.
    expect(screen.queryByTitle('İstasyon ve makine · dokununca seçilir')).toBeNull();
  }, 40000);

  it('üretim yetkisi olmayan kişide eylem çubuğu yok (reddedilen)', async () => {
    telefon();
    sunucuKur(ISTASYONLU, sunucu([{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op'] } } }]));
    arkonAc('/uretim-terminali');
    expect(await screen.findByText('Bu rol üretim kaydı yapamaz', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'İş eylemleri' })).toBeNull();
  }, 40000);
});

describe('A1 Kaliteye numune penceresi (A4 NumunePenceresi; 3718 a okutma)', () => {
  it('birincil yol kart okutmak; kartsız gönderme gerekçe seçilmeden kapalı, seçilince gerekçeyle gönderir', async () => {
    const gonder = vi.fn(), kapat = vi.fn(), okut = vi.fn();
    render(<NumunePenceresi istasyon="IST-1" numune={{ hazir: true, bekliyor: false, gonder, okut }} kapat={kapat} />);
    const pencere = await screen.findByRole('dialog', { name: 'Kaliteye numune · IST-1' }, { timeout: 10000 });
    expect(within(pencere).getByRole('status').textContent).toContain('Okuyucu hazır · malzeme kartı bekleniyor');
    expect(within(pencere).queryByText(/etiketle/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: /Kamerayla okut/ }));
    expect(okut).toHaveBeenCalledTimes(1);
    const kartsiz = within(pencere).getByRole('button', { name: 'Kartsız gönder' });
    expect(kartsiz.hasAttribute('disabled')).toBe(true);
    fireEvent.click(kartsiz);
    expect(gonder).not.toHaveBeenCalled();
    const gerekce = within(pencere).getByRole('button', { name: 'Kart okunmuyor' });
    fireEvent.click(gerekce);
    expect(gerekce.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(kartsiz);
    expect(gonder).toHaveBeenCalledWith({ yol: 'kartsiz', gerekce: 'Kart okunmuyor' });
    expect(kapat).toHaveBeenCalled();
  });
  it('plan yoksa ya da önceki numune bekliyorsa gönderilemez (reddedilen)', async () => {
    const gonder = vi.fn(), kapat = vi.fn(), okut = vi.fn();
    render(<NumunePenceresi istasyon="IST-1" numune={{ hazir: false, bekliyor: false, gonder, okut }} kapat={kapat} />);
    expect((await screen.findByRole('button', { name: /Kamerayla okut/ }, { timeout: 10000 })).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/kontrol planı yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kartsız gönder' })).toBeNull();
    cleanup();
    render(<NumunePenceresi istasyon="IST-1" numune={{ hazir: true, bekliyor: true, gonder, okut }} kapat={kapat} />);
    expect((await screen.findByRole('button', { name: /Kamerayla okut/ }, { timeout: 10000 })).hasAttribute('disabled')).toBe(true);
    expect(gonder).not.toHaveBeenCalled();
  });
});


// 797: "bu durumda geçen süre" sunucudaki son durum kaydından (sunucu saati) gelir; bilinmiyorsa "—" yazılır, sıfırdan sayılmaz.
describe('797 durum süresi', () => {
  const sureler = () => screen.findAllByTitle(/Bu durumda geçen süre|Süre bilinmiyor/, undefined, { timeout: 10000 });
  const birSaatOnce = () => ({ events: [{ pkgId: PAKET.id, orderNo: PAKET.no, state: 'queued', at: Date.now() - 3_600_000 }] });

  it('kayıt yoksa süre bilinmez: "—", 00:00:00 değil', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    const [s] = await sureler();
    expect(s!.textContent).toBe('—');
    expect(s!.getAttribute('title')).toMatch(/Süre bilinmiyor/);
  }, 40000);

  it('son kayıt bugünkü durumsa süre o kayıttan sayılır', async () => {
    sunucuKur(ISTASYONLU, { ...sunucu(), kayitlar: birSaatOnce() });
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(async () => { expect((await sureler())[0]!.textContent).toMatch(/^01:00:0\d$/); }, { timeout: 10000 });
  }, 40000);

  it('son kayıt başka durumdaysa süre bilinmez', async () => {
    sunucuKur(ISTASYONLU, { ...sunucu(), kayitlar: { events: [{ pkgId: PAKET.id, state: 'running', at: Date.now() - 3_600_000 }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    await new Promise((r) => setTimeout(r, 700));
    expect((await sureler())[0]!.textContent).toBe('—');
  }, 40000);

  // 4479 D1: sunucu cevabı süzülmemiş (bu sahte sunucu süzmez) ya da kendi kaydı varmadan gelmiş olsa da süre başka işin saatini almaz.
  it('başka istasyonda daha sonra başlatılan işin kaydı bu terminalin süresini değiştirmez', async () => {
    const kayitlar = { events: [
      { pkgId: PAKET.id, orderNo: PAKET.no, state: 'queued', at: Date.now() - 3_600_000 },
      { pkgId: 'pk-baska-1', orderNo: 'IE-BASKA-1', state: 'queued', at: Date.now() - 300_000 },
    ] };
    sunucuKur(ISTASYONLU, { ...sunucu(), kayitlar });
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(async () => { expect((await sureler())[0]!.textContent).toMatch(/^01:00:0\d$/); }, { timeout: 10000 });
  }, 40000);

  it('önceki çalışmanın "running" kaydı varken başlatılan işin süresi sıfırdan başlar', async () => {
    const kayitlar = { events: [
      { pkgId: PAKET.id, orderNo: PAKET.no, state: 'running', at: Date.now() - 7_200_000 },
      { pkgId: PAKET.id, orderNo: PAKET.no, state: 'queued', at: Date.now() - 3_600_000 },
    ] };
    sunucuKur(ISTASYONLU, { ...sunucu(), kayitlar });
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(async () => { expect((await sureler())[0]!.textContent).toMatch(/^01:00:0\d$/); }, { timeout: 10000 });
    // Sahte sunucu yeni kaydı listeye eklemez: başlatmadan sonraki okuma iki saat önceki "running" kaydını döner (kayıt varmadan cevap).
    kayitlar.events.splice(1, 1);
    await isiBaslat();
    await waitFor(async () => { expect((await sureler())[0]!.textContent).toMatch(/^00:00:0\d$/); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    expect((await sureler())[0]!.textContent).toMatch(/^00:00:0\d$/);
  }, 40000);

  it('önizleme de sunucudaki kaydı okur', async () => {
    const istekler = sunucuKur(YONETICI, { ...sunucu(), kayitlar: birSaatOnce() });
    arkonAc(`/arkon/onizle/${PAKET.id}`);
    await ekran();
    await waitFor(async () => { expect((await sureler())[0]!.textContent).toMatch(/^01:00:0\d$/); }, { timeout: 10000 });
    expect(yazmalar(istekler)).toEqual([]);
  }, 40000);
});

// 807: terminalin üst çubuğunda Hazırlık ve Kalite kısayolu yok; sayfalar Arkon sekmelerinden açılır, ölçü girişi resim sekmesindedir.
describe('807 üst çubuk kısayolları', () => {
  it('yöneticide de Hazırlık ve Kalite tuşu çıkmaz', async () => {
    sunucuKur({ ...YONETICI, istasyon: 'IST-1' }, sunucu());
    arkonAc('/uretim-terminali');
    await ekran();
    expect(screen.queryByRole('button', { name: 'Üretim tablosu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kalite ölçüm istasyonu' })).toBeNull();
  }, 40000);
});

// Son blok: işin yerel kopyası (çalışıyor) sonraki testin açılışında sunucuya yazılır, öteki testlerden sonra durur.
describe('A1 Üretim Terminali SmartES üretimi (3760)', () => {
  it('işin üretimi SmartES’ten geliyorsa şerit nedeni yazar; Başlat ve Hazırlık kapalı, tıklama yazmaz', async () => {
    const pk = { ...PAKET, id: 'tmi-ie-76', no: 'UE-DENEME-76', tmi: { emirId: 76, isEmriId: 760, sayimKaynagi: 'smartes', uretimKaynagi: 'smartes' } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-76/ })).toBeTruthy();
    expect(screen.getByText(/Bu makinede üretim SmartES’ten gelir/)).toBeTruthy();
    // 4696: ileti yüzen bildirimdedir, üretim sütununda değil.
    expect(screen.getByText(/Bu makinede üretim SmartES’ten gelir/).closest('.tc-ay1-yuzen-kart')).not.toBeNull();
    expect(document.querySelector('.tc-ie .tc-ay1-smartes')).toBeNull();
    expect(screen.queryByRole('button', { name: /Başlat/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 500));
    expect(olaylar(istekler)).toEqual([]);
  }, 40000);
});

describe('A1 Üretim Terminali hatalı parça (1034)', () => {
  it('CORE işinde Hurda yerine Hatalı: neden ve adetle kalite kolu açılır, hurda sayımı yazılmaz; kadranda hatalı adedi artar (1188)', async () => {
    const tmi = { ...PAKET, id: 'tmi-ie-70', no: 'UE-DENEME-7', tmi: { emirId: 7, hatali: 1 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    } });
    const asil = globalThis.fetch;
    const hatali: { govde: unknown; kimlik: string | null }[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/uretim-emirleri/7/hatali')) {
        hatali.push({ govde: JSON.parse(String(istek?.body)), kimlik: new Headers(istek?.headers).get('istek-kimligi') });
        if (hatali.length === 1) {
          return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN lot seçin', ayrinti: { neden: 'lot-secilmeli', lotlar: [{ id: 40, lotNo: 'UL-2600007', kalan: 8 }, { id: 39, lotNo: 'UL-2600006', kalan: 4 }] } }), { status: 409 });
        }
        return new Response(JSON.stringify({
          kayitId: 1, hedefEmir: { id: 8, emirNo: 'UE-DENEME-7-K1' }, kolAcildi: true, uyari: 'Deneme uyarısı.', karantinaLotu: { id: 41, lotNo: 'UL-2600007-H' }, saglamLotu: { id: 42, lotNo: 'UL-2600007-A' },
        } satisfies HataliCevabi), { status: 200 });
      }
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-7/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Hurda \+1/ })).toBeNull();
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı1');
    await isiBaslat();
    // 3337-2 a: kartsız CORE işinde önce kart sorulur; okutulan kart başlatma kaydıyla gider.
    const kartPenceresi = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' });
    expect(within(kartPenceresi).queryByRole('button', { name: /Kartsız başlat/ })).toBeNull();
    fireEvent.change(within(kartPenceresi).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(kartPenceresi).getByRole('button', { name: /Kartla başlat/ }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).find((e) => e.state === 'running')).toMatchObject({ refakatPartisiId: 5 });
    fireEvent.click(screen.getByRole('button', { name: /^Hatalı$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Hatalı parça' });
    fireEvent.click(within(pencere).getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(within(pencere).getByLabelText('Hatalı adet'), { target: { value: '2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: /Kaliteye ayır/ }));
    // 4694: lot belli değil; pencere açık kalır ve sorar, seçilen lotla yeniden gönderilir.
    fireEvent.click(await within(pencere).findByRole('radio', { name: /UL-2600007/ }));
    expect(hatali[0]?.govde).toEqual({ isEmriId: 70, hurdaNedeniKodu: 'TK', adet: 2, aciklama: null, lotSorulur: true });
    expect(screen.queryByText(/CORE kabul etmedi/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: /Kaliteye ayır/ }));
    await waitFor(() => { expect(hatali).toHaveLength(2); });
    expect(hatali[1]?.govde).toEqual({ isEmriId: 70, hurdaNedeniKodu: 'TK', adet: 2, aciklama: null, refakatPartisiId: 40 });
    expect(hatali[1]?.kimlik).not.toBe(hatali[0]?.kimlik);
    expect(hatali[0]?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/^Etiket Basılacaklar'da \(basma izni yok\): UL-2600007-H hatalı, UL-2600007-A sağlam · 2 adet kaliteye ayrıldı · Deneme uyarısı. · kol UE-DENEME-7-K1 · karar kalitede/)).toBeTruthy();
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı3');
    await new Promise((r) => setTimeout(r, 700));
    const sayimlar = istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: { kind?: string }[] }).satirlar ?? []);
    expect(sayimlar.some((c) => c.kind === 'scrap')).toBe(false);
  }, 40000);
});

describe('A1 Üretim Terminali ikinci hatalı (4740)', () => {
  // 4732: 5 adetlik işin 1'i hatalı ayrılmış. Biten işin hedefi CORE'da 4'e düşer; bölünmüş işin parçasında plandaki 5 kalır.
  it.each([
    ['tmi-ie-96', 4, false], ['tmi-ie-96', 5, true], ['tmi-ie-96-p1', 5, false],
  ] as const)('biten iş %s, hedef %i, 4 sağlam ve 1 hatalı: "Devam et" %s', async (id, target, var_) => {
    sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [{ kimlik: id, surum: 1, govde: { ...PAKET, id, no: 'UE-DENEME-96', target, tmi: { emirId: 96, isEmriId: 96, hatali: 1 } } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: [{ kimlik: id, surum: 1, govde: { id, no: 'UE-DENEME-96', state: 'done', good: 4, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
    } });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-96/ })).toBeTruthy();
    await waitFor(() => { expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı1'); }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: /^Devam et/ }) !== null).toBe(var_);
  }, 40000);

  it('ayrılan hatalı hedefi düşürmüşken son parça da hatalı girilir; girildikten sonra yenisi girilemez, paket yenilenince de öyle', async () => {
    const paket = { kimlik: 'tmi-ie-95', surum: 1, govde: { ...PAKET, id: 'tmi-ie-95', no: 'UE-DENEME-95', target: 5, tmi: { emirId: 95, isEmriId: 95, hatali: 1 } } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [paket],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
      results: [{ kimlik: 'tmi-ie-95', surum: 1, govde: { id: 'tmi-ie-95', no: 'UE-DENEME-95', state: 'running', good: 4, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
    } });
    const asil = globalThis.fetch;
    const gidenler: number[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/95/hatali')) return asil(adres, istek);
      gidenler.push((JSON.parse(String(istek?.body)) as { adet: number }).adet);
      return new Response(JSON.stringify({ kayitId: 2, hedefEmir: { id: 96, emirNo: 'UE-DENEME-95-K2' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi), { status: 200 });
    });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-95/ })).toBeTruthy();
    const ac = async () => {
      const tus = await waitFor(() => { const b = screen.getByRole('button', { name: /^Hatalı$/ }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 });
      fireEvent.click(tus);
      return within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    };
    const p = await ac();
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(p.getByLabelText('Hatalı adet'), { target: { value: '2' } });
    expect(p.getByText(/sayılmamış 1 adet var/)).toBeTruthy();
    fireEvent.change(p.getByLabelText('Hatalı adet'), { target: { value: '1' } });
    fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
    await waitFor(() => { expect(gidenler).toEqual([1]); });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull(); });
    const kapaliMi = async () => {
      const y = await ac();
      // 4870: sayılmamış parça kalmayınca seçim iyi sayılmış parçaya geçer; sayılmamış parça yine girilemez.
      expect(y.getByRole('radio', { name: /İyi sayılmıştı/ }).getAttribute('aria-checked')).toBe('true');
      fireEvent.click(y.getByRole('radio', { name: /Henüz sayılmadı/ }));
      expect(y.getByText(/sayılmamış 0 adet var/)).toBeTruthy();
      fireEvent.click(y.getByRole('button', { name: 'Vazgeç' }));
    };
    await kapaliMi();
    Object.assign(paket, { surum: 2, govde: { ...paket.govde, target: 4, tmi: { ...paket.govde.tmi, hatali: 2 } } });
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/arkon/belgeler/pkgs').length;
      const once = okuma();
      kanal.postMessage({ type: '$db', store: 'pkgs', id: 'tmi-ie-95', st: ['IST-1'], mid: '4740-1' });
      await waitFor(() => { expect(okuma()).toBeGreaterThan(once); }, { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      kanal.close();
    }
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı2');
    // 4 iyi ve 2 hatalı: iş baştan 6 adetti, kalan yok.
    expect([adetYazisi('kalan'), adetYazisi('toplam')]).toEqual(['0', '6']);
    await kapaliMi();
    expect(gidenler).toEqual([1]);
  }, 40000);
});

describe('A1 Üretim Terminali sayılmış parçayı ayırma (4870)', () => {
  it('genişte Şimdi satırındaki "Ölç" teknik resmin olduğu pencereyi açar; yanlış yazılan ve geri alınan ölçü iz bırakır', async () => {
    const plan = [{ id: 1, nom: 'Ø20', tol: '±0.05', min: 19.95, max: 20.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }];
    const paket = { ...PAKET, id: 'tmi-ie-96', no: 'UE-DENEME-96', target: 9, plan, samp: [{ id: 's1', who: ['op'], items: [1], when: 'every', n: 1 }], tmi: { emirId: 96, isEmriId: 96, hatali: 0, saglam: 3 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      gauges: [{ kimlik: 'g1', surum: 1, govde: { id: 'g1', no: 'ORN-KMP-01', type: 'Kumpas', last: Date.now(), interval: 365 } }],
      pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
      results: [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    } });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-96/ })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const ekrandaki = () => Number(document.querySelector('.tc-ie-sayi > b')?.textContent);
    await waitFor(() => { expect(ekrandaki()).toBe(3); }, { timeout: 10000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Ölç' }, { timeout: 10000 }));
    const p = within(await screen.findByRole('dialog', { name: /UE-DENEME-96/ }, { timeout: 10000 }));
    expect(p.getByRole('tab', { name: /Resim ve ölçü/ }).getAttribute('aria-selected')).toBe('true');
    expect(await p.findByRole('toolbar', { name: 'Teknik resim araçları' }, { timeout: 10000 })).toBeTruthy();

    // Düzeltme izi: yanlış yazılan değer ölçüm sayılmadan hemen yazılır; sonraki ölçüm ve geri alma onu düşürmez.
    type Belge = { good: number; meas: Record<string, { v: number }>; olcuIzleri: Record<string, { olcu: number; ad: string; v: number; neden: string }> };
    const son = () => istekler.filter((i) => i.yol === '/arkon/belgeler/results/tmi-ie-96/yaz').map((i) => (i.govde as { govde: Belge }).govde).at(-1);
    const izler = () => Object.values(son()?.olcuIzleri ?? {}).map((x) => [x.olcu, x.ad, x.v, x.neden]);
    const bekle = () => new Promise((r) => setTimeout(r, 450));
    const yaz = async (v: string) => { fireEvent.change(await p.findByLabelText('Ölçülen değer', {}, { timeout: 5000 }), { target: { value: v } }); fireEvent.click(p.getByRole('button', { name: 'Kaydet' })); await bekle(); };
    const olcuyuAc = async () => { if (!document.querySelector('.tc-ay5-olcum')) fireEvent.click(p.getByRole('button', { name: 'Ölçüm listesi' })); fireEvent.click(await waitFor(() => { const b = document.querySelector('.tc-ay5-olcum'); expect(b).toBeTruthy(); return b!; })); };
    await olcuyuAc();
    fireEvent.change(await p.findByLabelText('Ölçü aleti: Kumpas'), { target: { value: 'g1' } });
    // Resim açıkken değişen sayı: üç yazımda da belgeye ekrandaki sayı gider.
    await duzeltAc();
    fireEvent.click(screen.getByRole('button', { name: 'İyi parça eksi bir', hidden: true }));
    await waitFor(() => { expect(ekrandaki()).toBe(2); });
    await yaz('20,3');
    fireEvent.click(p.getByRole('button', { name: 'Yanlış yazdım' }));
    await waitFor(() => { expect(izler()).toEqual([[1, 'Ø20', 20.3, 'yanlis-yazim']]); }, { timeout: 5000 });
    expect([son()?.meas, son()?.good]).toEqual([{}, 2]);
    await bekle();
    await yaz('20,01');
    await waitFor(() => { expect(son()?.meas['1']?.v).toBe(20.01); }, { timeout: 5000 });
    expect([izler().length, son()?.good]).toEqual([1, 2]);
    fireEvent.click(await screen.findByRole('button', { name: /Geri al/ }, { timeout: 5000 }));
    await waitFor(() => { expect(izler()).toEqual([[1, 'Ø20', 20.3, 'yanlis-yazim'], [1, 'Ø20', 20.01, 'geri-alindi']]); }, { timeout: 5000 });
    expect([son()?.meas, son()?.good, ekrandaki()]).toEqual([{}, 2, 2]);
  }, 40000);

  it('ölçümden sonra kalite reddi gelince ölçümün Geri al\'ı kalkar; operatörün ve kalitenin ölçüsü iş sonucunda kalır', async () => {
    const plan = [{ id: 1, nom: 'Ø20', tol: '±0.05', min: 19.95, max: 20.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }, { id: 2, nom: '30', tol: '±0.1', min: 29.9, max: 30.1, tool: 'Kumpas', m: 'man', x: 0, y: 0 }];
    const paket = { ...PAKET, id: 'tmi-ie-94', no: 'UE-DENEME-94', target: 9, plan, samp: [{ id: 's1', who: ['op'], items: [1], when: 'every', n: 1 }], tmi: { emirId: 94, isEmriId: 94, hatali: 0, saglam: 3 } };
    const talepler: { kimlik: string; surum: number; govde: unknown }[] = [];
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      gauges: [{ kimlik: 'g1', surum: 1, govde: { id: 'g1', no: 'ORN-KMP-01', type: 'Kumpas', last: Date.now(), interval: 365 } }],
      pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
      results: [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
      requests: talepler,
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    } });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-94/ })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const ekrandaki = () => Number(document.querySelector('.tc-ie-sayi > b')?.textContent);
    await waitFor(() => { expect(ekrandaki()).toBe(3); }, { timeout: 10000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Ölç' }, { timeout: 10000 }));
    const p = within(await screen.findByRole('dialog', { name: /UE-DENEME-94/ }, { timeout: 10000 }));
    expect(p.getByRole('tab', { name: /Resim ve ölçü/ }).getAttribute('aria-selected')).toBe('true');
    expect(await p.findByRole('toolbar', { name: 'Teknik resim araçları' }, { timeout: 10000 })).toBeTruthy();

    type Belge = { good: number; meas: Record<string, { v: number }> };
    const son = () => istekler.filter((i) => i.yol === '/arkon/belgeler/results/tmi-ie-94/yaz').map((i) => (i.govde as { govde: Belge }).govde).at(-1);
    const bekle = () => new Promise((r) => setTimeout(r, 450));
    const yaz = async (v: string) => { fireEvent.change(await p.findByLabelText('Ölçülen değer', {}, { timeout: 5000 }), { target: { value: v } }); fireEvent.click(p.getByRole('button', { name: 'Kaydet' })); await bekle(); };
    const olcuyuAc = async () => { if (!document.querySelector('.tc-ay5-olcum')) fireEvent.click(p.getByRole('button', { name: 'Ölçüm listesi' })); fireEvent.click(await waitFor(() => { const b = document.querySelector('.tc-ay5-olcum'); expect(b).toBeTruthy(); return b!; })); };
    await olcuyuAc();
    fireEvent.change(await p.findByLabelText('Ölçü aleti: Kumpas'), { target: { value: 'g1' } });
    await yaz('20,01');
    await waitFor(() => { expect(son()?.meas['1']?.v).toBe(20.01); }, { timeout: 5000 });
    expect((await screen.findAllByRole('button', { name: /Geri al/, hidden: true })).length).toBeGreaterThan(0);
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      talepler.push({ kimlik: 'rq-94', surum: 1, govde: { id: 'rq-94', pkgId: paket.id, no: paket.no, at: Date.now() - 60_000, status: 'rejected', items: [2], results: { 2: { v: 30.4, ok: false, who: 'q', at: Date.now() } } } });
      kanal.postMessage({ type: '$db', store: 'requests', id: 'rq-94', mid: 'talep-94' });
      kanal.postMessage({ type: 'sample-result', reqId: 'rq-94', id: paket.id, no: paket.no, status: 'rejected', machine: 'IST-1', mid: 'ret-94' });
      expect((await screen.findAllByText(/Kalite RED/, {}, { timeout: 5000 })).length).toBeGreaterThan(0);
    } finally { kanal.close(); }
    expect(screen.queryAllByRole('button', { name: /Geri al/, hidden: true })).toEqual([]);
    await duzeltAc();
    fireEvent.click(screen.getByRole('button', { name: 'İyi parça eksi bir', hidden: true }));
    await waitFor(() => { expect([son()?.good, son()?.meas['1']?.v, son()?.meas['2']?.v]).toEqual([2, 20.01, 30.4]); }, { timeout: 5000 });
  }, 40000);

  const sayilmisIs = (id: number, kv: { kimlik: string; surum: number; govde: unknown }[] = []) => {
    const no = `UE-DENEME-${String(id)}`, kimlik = `tmi-ie-${String(id)}`;
    sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [{ kimlik, surum: 1, govde: { ...PAKET, id: kimlik, no, target: 9, tmi: { emirId: id, isEmriId: id, hatali: 0, saglam: 4 } } }],
      results: [{ kimlik, surum: 1, govde: { id: kimlik, no, state: 'running', good: 4, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }, ...kv],
    } });
    const asil = globalThis.fetch;
    const ag = { sayimKopuk: false, hatali: 0 };
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (ag.sayimKopuk && String(adres).includes('/arkon/kayitlar/counts/ekle')) throw new TypeError('Failed to fetch');
      if (String(adres).endsWith('/hatali') && istek?.method === 'POST') ag.hatali++;
      return asil(adres, istek);
    });
    return ag;
  };
  const hataliPenceresi = async () => {
    fireEvent.click(await waitFor(() => { const b = screen.getByRole('button', { name: /^Hatalı$/ }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
    const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    return { p, sayilmis: () => p.getByRole('radio', { name: /İyi sayılmıştı/ }) as HTMLButtonElement };
  };

  it('gönderilmemiş sayım varken "İyi sayılmıştı" kapalıdır ve nedeni yazar; sayım gidince açılır', async () => {
    const ag = sayilmisIs(93);
    ag.sayimKopuk = true;
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-93/ })).toBeTruthy();
    fireEvent.click(await waitFor(() => { const b = screen.getByRole('button', { name: 'İyi +1' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 }));
    await waitFor(() => { expect(document.querySelector('.tc-ie-sayi > b')?.textContent).toBe('5'); });
    const { sayilmis } = await hataliPenceresi();
    await waitFor(() => { expect([sayilmis().disabled, sayilmis().textContent]).toEqual([true, expect.stringContaining('Bekleyen sayım gidince açılır')]); }, { timeout: 5000 });
    ag.sayimKopuk = false;
    await waitFor(() => { expect(sayilmis().disabled).toBe(false); }, { timeout: 15000 });
  }, 40000);

  it('sayım düzeltme yetkisi olmayan rolde "İyi sayılmıştı" kapalıdır ve nedeni yazar', async () => {
    sayilmisIs(94, [{ kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'logi.req'] } } }]);
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-94/ })).toBeTruthy();
    const { sayilmis } = await hataliPenceresi();
    expect([sayilmis().disabled, sayilmis().textContent]).toEqual([true, expect.stringContaining('Sayım düzeltme yetkin yok')]);
  }, 40000);

  it('pencere açıkken gönderilmemiş sayım doğarsa sayılmış parça gönderilmez, nedeni söylenir', async () => {
    const ag = sayilmisIs(92);
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-92/ })).toBeTruthy();
    const { p, sayilmis } = await hataliPenceresi();
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(sayilmis());
    expect(sayilmis().getAttribute('aria-checked')).toBe('true');
    // Sayım, pencere yeniden çizilmeden hemen önce kuyruğa girer: seçenek ekranda hâlâ açıktır, gönderimdeki denetim durdurur.
    ag.sayimKopuk = true;
    const arti = screen.getByRole('button', { name: 'İyi +1', hidden: true }), ayir = p.getByRole('button', { name: /Kaliteye ayır/ });
    await act(async () => { flushSync(() => { arti.click(); }); await new Promise((r) => setTimeout(r, 400)); ayir.click(); });
    expect((await screen.findAllByRole('status', { name: 'Bekleyen sayım gidince açılır' }, { timeout: 5000 })).length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 500));
    expect(ag.hatali).toBe(0);
  }, 40000);

  it('"İyi sayılmıştı" ile ayrılan parça ekrandaki iyi sayısından bir kez düşer, sayım kaydı gönderilmez; yeniden açılınca sayı aynıdır', async () => {
    const paket = { kimlik: 'tmi-ie-97', surum: 1, govde: { ...PAKET, id: 'tmi-ie-97', no: 'UE-DENEME-97', target: 9, plan: [{ id: 1, nom: 'Ø20', tol: '±0.05', min: 19.95, max: 20.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }], tmi: { emirId: 97, isEmriId: 97, hatali: 0, saglam: 5 } } };
    const belge = { kimlik: 'tmi-ie-97', surum: 1, govde: { id: 'tmi-ie-97', no: 'UE-DENEME-97', state: 'running', good: 5, scrap: 0, meas: { 1: { v: 20.3, ok: false, who: 'op', cnt: 5, at: Date.now() - 1000 } }, pins: [], at: Date.now() } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [paket], results: [belge],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    } });
    const asil = globalThis.fetch;
    const gidenler: unknown[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/97/hatali')) return asil(adres, istek);
      gidenler.push(JSON.parse(String(istek?.body)));
      Object.assign(paket, { surum: 2, govde: { ...paket.govde, target: 8, tmi: { ...paket.govde.tmi, hatali: 1, saglam: 4 } } });
      Object.assign(belge, { surum: belge.surum + 1, govde: { ...belge.govde, good: 4 } });
      return new Response(JSON.stringify({ kayitId: 3, hedefEmir: { id: 98, emirNo: 'UE-DENEME-97-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi), { status: 200 });
    });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-97/ })).toBeTruthy();
    const sayi = () => document.querySelector('.tc-ie-sayi > b')?.textContent ?? '';
    await waitFor(() => { expect(sayi()).toContain('5'); }, { timeout: 10000 });
    // Ölçüm zamanı iletisi öndeyse ayrılan parçanın iletisi arkasında kalır.
    fireEvent.click(await screen.findByRole('button', { name: 'Bildirimi kapat' }, { timeout: 5000 }));
    fireEvent.click(await waitFor(() => { const d = document.querySelector<HTMLButtonElement>('.tc-ay1-simdi button'); expect(d?.textContent).toBe('Parçayı ayır'); return d!; }, { timeout: 10000 }));
    const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
    expect(p.getByRole('radio', { name: /Henüz sayılmadı/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(p.getByRole('radio', { name: /İyi sayılmıştı/ }));
    fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
    await waitFor(() => { expect(gidenler).toEqual([{ isEmriId: 97, hurdaNedeniKodu: 'TK', adet: 1, aciklama: 'Ø20: 20,3 (19,95 – 20,05)', saglamdan: true, lotSorulur: true }]); }, { timeout: 8000 });
    expect(await screen.findByText(/1 adet iyi sayısından düştü, kaliteye ayrıldı/)).toBeTruthy();
    await waitFor(() => { expect(sayi()).toContain('4'); }, { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 1800));
    expect(sayi()).not.toContain('3');
    expect(istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle')).toEqual([]);
    // Sınır dışı ölçünün kapandığı belgeye, sunucunun düşürdüğü sayı okunduktan sonra yazılır: eski sayı geri gelmez.
    const yazilan = istekler.filter((i) => i.yol === '/arkon/belgeler/results/tmi-ie-97/yaz').map((i) => (i.govde as { govde: { good: number; olcuIzleri?: Record<string, { neden: string }> } }).govde);
    expect(yazilan.map((y) => [y.good, Object.values(y.olcuIzleri ?? {}).map((z) => z.neden)])).toEqual([[4, ['ayrildi']]]);
    cleanup();
    arkonAc('/uretim-terminali');
    await waitFor(() => { expect(sayi()).toContain('4'); }, { timeout: 10000 });
  }, 40000);
});

describe('A1 Üretim Terminali Hatalı −1 (4637 D6b)', () => {
  const aday = (engel: string | null) => ({
    kayit: { id: 31, adet: 2, hurdaNedeni: { kod: 'TK', ad: 'Takım kırılması' }, zaman: new Date().toISOString() }, engel,
    bitis: engel === null ? new Date(Date.now() + 10 * 60_000).toISOString() : null,
  } satisfies HataliIptalAdayiCevabi);
  async function kur(cevap: HataliIptalAdayiCevabi, ret: string | null = null) {
    const tmi = { ...PAKET, id: 'tmi-ie-90', no: 'UE-DENEME-9', state: 'running', tmi: { emirId: 9, isEmriId: 90, hatali: 3 } };
    sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: [{ kimlik: tmi.id, surum: 1, govde: { id: tmi.id, no: tmi.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } }],
    } });
    const asil = globalThis.fetch;
    const iptaller: string[] = [];
    let adayCevabi: HataliIptalAdayiCevabi = cevap;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const yol = String(adres);
      if (yol.includes('/uretim-emirleri/9/hatali-kayitlari/iptal-adayi?isEmriId=90')) return new Response(JSON.stringify(adayCevabi), { status: 200 });
      if (yol.includes('/uretim-emirleri/9/hatali-kayitlari/31/iptal')) {
        iptaller.push(new Headers(istek?.headers).get('istek-kimligi') ?? '');
        if (ret !== null) return new Response(JSON.stringify({ kod: 'cakisma', mesaj: ret }), { status: 409 });
        adayCevabi = { kayit: null, engel: null, bitis: null };
        return new Response(JSON.stringify({ kayitId: 31, karantinaLotu: { id: 41, lotNo: 'UL-2600009-K1' } } satisfies HataliIptalCevabi), { status: 200 });
      }
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-9/ })).toBeTruthy();
    await duzeltAc();
    return iptaller;
  }
  it('son kayıt geri alınabilirse tuş açık ve nedenini yazar; dokununca iptal gider, hatalı sayısı düşer, tuş kapanır', async () => {
    const iptaller = await kur(aday(null));
    const tus = await waitFor(() => { const b = screen.getByRole('button', { name: 'Hatalı eksi bir, Takım kırılması' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 });
    expect(tus.textContent).toBe('Hatalı −1Takım kırılması');
    expect(screen.queryByRole('button', { name: /Hurda eksi bir/ })).toBeNull();
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı3');
    fireEvent.click(tus);
    await waitFor(() => { expect(iptaller).toHaveLength(1); });
    expect(iptaller[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/Hatalı −1 · 2 adet geri alındı · sayılmadı durumunda, sağlamsa İyi \+1 ile sayın · Takım kırılması · lot UL-2600009-K1 iptal/)).toBeTruthy();
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı1');
    await waitFor(() => { expect((screen.getByRole('button', { name: 'Hatalı eksi bir, geri alınacak hatalı kaydı yok' }) as HTMLButtonElement).disabled).toBe(true); }, { timeout: 10000 });
  }, 40000);
  it('kalite karar verdiyse ya da kolda iş başladıysa tuş kapalı: "Kaliteden düzeltilir"', async () => {
    const iptaller = await kur(aday('Bu hatalı kaydı kaliteden düzeltilir.'));
    const tus = await waitFor(() => screen.getByRole('button', { name: 'Hatalı eksi bir, kaliteden düzeltilir' }) as HTMLButtonElement, { timeout: 10000 });
    expect(tus.disabled).toBe(true);
    expect(tus.textContent).toBe('Hatalı −1Kaliteden düzeltilir');
    fireEvent.click(tus);
    await new Promise((r) => setTimeout(r, 300));
    expect(iptaller).toEqual([]);
  }, 40000);
  // Test D6b: süresi geçmiş aday (bitiş geride) geri alınamaz; sunucu engel yazmasa da tuş kapalıdır.
  it('adayın bitişi geçmişse tuş kapalı ve kaliteden düzeltilir der', async () => {
    const iptaller = await kur({ ...aday(null), bitis: new Date(Date.now() - 60_000).toISOString() });
    const tus = await waitFor(() => screen.getByRole('button', { name: 'Hatalı eksi bir, kaliteden düzeltilir' }) as HTMLButtonElement, { timeout: 10000 });
    expect(tus.disabled).toBe(true);
    fireEvent.click(tus);
    await new Promise((r) => setTimeout(r, 300));
    expect(iptaller).toEqual([]);
  }, 40000);
  // Test D6b: uç reddederse (409) terminal nedeni söyler, hatalı sayısı değişmez.
  it('iptal ucu reddederse "CORE kabul etmedi" iletisi çıkar, hatalı sayısı değişmez', async () => {
    const iptaller = await kur(aday(null), 'Bu hatalı kaydı kaliteden düzeltilir.');
    const tus = await waitFor(() => { const b = screen.getByRole('button', { name: 'Hatalı eksi bir, Takım kırılması' }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 });
    fireEvent.click(tus);
    await waitFor(() => { expect(iptaller).toHaveLength(1); });
    expect(await screen.findByText(/CORE kabul etmedi · Bu hatalı kaydı kaliteden düzeltilir\./)).toBeTruthy();
    expect(document.querySelector('.tc-ie-adetler > [data-tur="hatali"]')?.textContent).toBe('Hatalı3');
  }, 40000);
});

describe('A1 Üretim Terminali hazırlık listesi (2079-1 b)', () => {
  const cevap = (cnc: string, muafiyetler: unknown[] = []) => ({
    maddeler: [
      { madde: 'cnc', durum: cnc, muafTutulur: true, isEmriDuzeyi: true }, { madde: 'cizim', durum: 'gerekmez', muafTutulur: false, isEmriDuzeyi: false },
      { madde: 'rota', durum: 'bilinmiyor', muafTutulur: false, isEmriDuzeyi: false },
      // Makine yalnız uyarır: eksik olsa da "Başlatılamaz" satırına girmez.
      { madde: 'makine', durum: 'eksik', muafTutulur: false, isEmriDuzeyi: true },
    ],
    muafiyetler,
    isEmirleri: [
      { isEmriId: 90, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: cnc }, { madde: 'makine', durum: 'eksik' }] },
      { isEmriId: 91, opNo: 20, ad: 'Freze', bitti: false, maddeler: [{ madde: 'cnc', durum: 'tamam' }] },
    ],
  });
  const kur = (govde: unknown) => {
    const tmi = { ...PAKET, id: 'tmi-ie-90', no: 'UE-DENEME-9', tmi: { emirId: 9, isEmriId: 90 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const okunan: string[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/adimli-emirler/9/hazirlik')) { okunan.push(String(adres)); return new Response(JSON.stringify(govde), { status: 200 }); }
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    return { istekler, okunan };
  };

  // 3338-4 a: planlamanın hazırlık tablosu terminalde yok; işi durduran eksik madde sayacın üstünde tek satırdır, Başlat açık kalır.
  it('durduran eksik madde "Başlatılamaz" satırıdır, yalnız uyaran girmez; Hazırlık sekmesi ve listesi yok; Başlat açık kalır', async () => {
    const { okunan } = kur(cevap('eksik'));
    await ekran();
    expect(await screen.findByText('Başlatılamaz · eksik: NC program', undefined, { timeout: 10000 })).toBeTruthy();
    expect(okunan.length).toBeGreaterThan(0);
    expect(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ }).getAttribute('aria-disabled')).not.toBe('true');
    expect(screen.queryByRole('tab', { name: /^Hazırlık/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Hazırlık' })).toBeNull();
    await hazirlikAc();
    expect(screen.queryByRole('tab', { name: /^Hazırlık/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /^Talimatlar/ })).toBeTruthy();
  }, 40000);

  it('muaf ya da tamam hazırlıkta, yalnız uyaran madde eksikken de satır yok', async () => {
    kur(cevap('muaf', [{ madde: 'cnc', isEmriId: 90, kisiId: 3, kisiAdi: 'Deneme Müdür', gerekce: 'Program tezgâhta doğrulandı.', zaman: '2026-11-04T08:40:00.000Z' }]));
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-9/ }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByText(/^Başlatılamaz/)).toBeNull();
  }, 40000);
});

describe('3968 a: başlatmadan önce talimat tam sayfa ve "Okudum, anladım"', () => {
  const adim = (id: number, ad: string, asama: string) => ({
    id, sira: id, ad, aciklama: null, asama, zorunlu: false, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null,
  });
  const kur = (talimat: 'eksik' | 'tamam' | 'gerekmez') => {
    const tmi = { ...PAKET, id: 'tmi-ie-97', no: 'UE-DENEME-97', tmi: { emirId: 97, isEmriId: 970 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const okundu: unknown[] = [];
    let hal = talimat;
    const hazirlik = () => ({
      maddeler: [{ madde: 'talimat-okundu', durum: hal, muafTutulur: false, isEmriDuzeyi: true }],
      muafiyetler: [],
      isEmirleri: [{ isEmriId: 970, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'talimat-okundu', durum: hal }] }],
    });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/adimli-emirler/97/hazirlik')) return new Response(JSON.stringify(hazirlik()), { status: 200 });
      if (String(adres).endsWith('/uretim-emirleri/97/talimat-okundu')) { okundu.push(JSON.parse(String(istek?.body))); hal = 'tamam'; return new Response(JSON.stringify({ isEmriId: 970, surum: 3 }), { status: 200 }); }
      if (/\/uretim-emirleri\/97(\?isEmriId=\d+)?$/.test(String(adres))) return new Response(JSON.stringify({ adimlar: [adim(1, 'ORN aynayı temizle', 'on_hazirlik'), adim(2, 'ORN ilk parçayı ölç', 'hazirlik')] }), { status: 200 });
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    return { istekler, okundu };
  };

  it('okunmamışsa Başlat talimatı tam sayfa açar; "Okudum, anladım" onayı yazar ve başlatma kart sorusuyla sürer', async () => {
    const { istekler, okundu } = kur('eksik');
    await ekran();
    expect(await screen.findByText('Başlatılamaz · eksik: Talimat okundu', undefined, { timeout: 10000 })).toBeTruthy();
    await isiBaslat();
    // Malzeme de sorulacağından önce "Başlamadan önce" sayfası gelir.
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Başlamadan önce' }, { timeout: 10000 })).getByRole('button', { name: 'Talimatı aç' }));
    const p = await screen.findByRole('dialog', { name: 'Talimat · UE-DENEME-97' });
    expect(await within(p).findByText('ORN aynayı temizle')).toBeTruthy();
    expect(within(p).getByText('ORN ilk parçayı ölç')).toBeTruthy();
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
    fireEvent.click(within(p).getByRole('button', { name: /Okudum, anladım/ }));
    await waitFor(() => { expect(okundu).toEqual([{ isEmriId: 970 }]); }, { timeout: 10000 });
    const s = await screen.findByRole('dialog', { name: 'Başlamadan önce' });
    await waitFor(() => { expect(within(s).getByRole('button', { name: 'Malzemeyi seç' })).toBeTruthy(); });
    expect(screen.queryByRole('dialog', { name: 'Talimat · UE-DENEME-97' })).toBeNull();
  }, 40000);

  it('talimat gerekmiyorsa Başlat tam sayfa açmaz; Hazırlık adımındaki "Tam sayfa" onaysız açılır', async () => {
    const { okundu } = kur('gerekmez');
    await ekran();
    // 4168: Başlat iş ve tesis okumaları bitene dek pasiftir; tek başına ya da ilk koşan test pasif düğmeye basıyordu.
    const baslat = await within(await screen.findByRole('group', { name: 'İş durumu' }, { timeout: 10000 })).findByRole('button', { name: /Başlat/ }, { timeout: 10000 }) as HTMLButtonElement;
    await waitFor(() => { expect(baslat.disabled).toBe(false); }, { timeout: 10000 });
    fireEvent.click(baslat);
    expect(await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Talimat · UE-DENEME-97' })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Malzeme kartını okut' })).getAllByRole('button', { name: /Kapat|Vazgeç|İptal/ })[0]!);
    await hazirlikAc();
    fireEvent.click(await screen.findByRole('button', { name: 'Tam sayfa' }));
    const p = await screen.findByRole('dialog', { name: 'Talimat · UE-DENEME-97' });
    expect(within(p).queryByRole('button', { name: /Okudum, anladım/ })).toBeNull();
    expect(okundu).toEqual([]);
  }, 40000);
});

describe('A1 Üretim Terminali talimatları (3338-4 a)', () => {
  // 3337-2 a: CORE işi refakat kartıyla başlar; talimat sorusundan sonra kart sorulur.
  const kartlaBaslat = async () => {
    const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
    fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  };
  const adim = (id: number, ad: string, asama: string, zorunlu: boolean, tamam = false) => ({
    id, sira: id, ad, aciklama: null, asama, zorunlu, kontrol: null, tamam, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null,
  });
  it('zorunlu "Başlamadan önce" eksikken düğmelerin altında yazar; Başlat sorar; sayfadan başlatınca CORE\'a yazar', async () => {
    const tmi = { ...PAKET, id: 'tmi-ie-95', no: 'UE-DENEME-95', tmi: { emirId: 95, isEmriId: 95 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const atlama: unknown[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).endsWith('/uretim-emirleri/95/talimat-atlama')) { atlama.push(JSON.parse(String(istek?.body))); return new Response(JSON.stringify({ kayitId: 1 }), { status: 200 }); }
      return /\/uretim-emirleri\/95(\?isEmriId=\d+)?$/.test(String(adres))
        ? new Response(JSON.stringify({ adimlar: [adim(1, 'ORN aparatı bağla', 'on_hazirlik', true), adim(2, 'Talaşı temizle', 'bitis', true), adim(3, 'Takım boyu', 'hazirlik', true, true)] }), { status: 200 })
        : asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    await ekran();
    const satir = () => document.querySelector<HTMLElement>('.tc-ay1-simdi');
    await waitFor(() => { expect(satir()?.textContent).toContain('ORN aparatı bağla'); }, { timeout: 10000 });
    expect(within(satir()!).getByRole('button', { name: 'Yapıldı' })).toBeTruthy();
    // Eksik madde yalnız "Şimdi" satırındadır; bildirimde ikinci kez yazmaz.
    expect(screen.queryByRole('button', { name: '1 zorunlu madde eksik' })).toBeNull();
    expect(document.querySelector('.tc-ie .tc-ay1-tl-not')).toBeNull();
    await isiBaslat();
    const p = await screen.findByRole('dialog', { name: 'Başlamadan önce' }, { timeout: 10000 });
    expect(within(p).getByRole('listitem').textContent).toBe('ORN aparatı bağla');
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
    fireEvent.change(within(p).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kartı seç' }));
    await waitFor(() => { expect(within(p).getByRole('button', { name: 'İşi başlat' }).matches(':disabled, [data-kilitli]')).toBe(false); });
    fireEvent.click(within(p).getByRole('button', { name: 'İşi başlat' }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    // Sapma kartı a: atlanan madde CORE'da adımın geçmişine yazılır.
    await waitFor(() => { expect(atlama).toEqual([{ eylem: 'baslat', adimIdler: [1], isEmriId: 95 }]); }, { timeout: 10000 });
    expect(satir()?.textContent ?? '').not.toContain('ORN aparatı bağla');
  }, 40000);

  const talimatliIs = (adimlar: unknown[], ortak = true) => {
    const tmi = { ...PAKET, id: 'tmi-ie-96', no: 'UE-DENEME-96', tmi: { emirId: 96, isEmriId: 96 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const atlama: unknown[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      // 3392 a madde 7: kişi güvencesi yalnız ortak (istasyon) cihazda; bu iş ortak cihazda bitirilir.
      if (String(adres).endsWith('/oturum/cihaz')) return new Response(JSON.stringify(ortak ? { ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' } : { ortak: false }), { status: 200 });
      if (String(adres).endsWith('/uretim-emirleri/96/talimat-atlama')) { atlama.push(JSON.parse(String(istek?.body))); return new Response(JSON.stringify({ kayitId: 1 }), { status: 200 }); }
      if (/\/uretim-emirleri\/96(\?isEmriId=\d+)?$/.test(String(adres))) return new Response(JSON.stringify({ adimlar }), { status: 200 });
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    return { istekler, atlama };
  };

  it('"Bitince" zorunlu madde eksikken Başlat sormaz, Bitir sorar; "Yine de işi bitir" bitiş eylemiyle CORE\'a yazar', async () => {
    const { istekler, atlama } = talimatliIs([adim(1, 'ORN aparatı bağla', 'on_hazirlik', true, true), adim(2, 'Talaşı temizle', 'bitis', true)]);
    await ekran();
    const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
    expect(await hazirlikAdimi()).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    expect(screen.queryByRole('dialog', { name: /zorunlu madde eksik/ })).toBeNull();
    await kartlaBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(screen.queryByRole('dialog', { name: /zorunlu madde eksik/ })).toBeNull();
    // Bitir basılı tutulur; yardımcı teknolojinin iki tıklaması aynı yoldan tetikler.
    const bitir = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    // 3392 a madde 7: ortak cihazda Bitir her seferinde kart ister; aynı kişinin kartı bitişi sürdürür.
    expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' })).toBeTruthy();
    kisiKartiOkut(ISTASYONLU.kullanici.id);
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' });
    expect(within(p).getByRole('listitem').textContent).toBe('Talaşı temizle');
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de işi bitir' }));
    await waitFor(() => { expect(atlama).toEqual([{ eylem: 'bitir', adimIdler: [2], isEmriId: 96 }]); }, { timeout: 10000 });
  }, 40000);

  // 3392 a madde 7: kişisel cihazda kart girişi kapalıdır; oturum zaten kişinindir, Bitir kart istemeden sürer.
  it('kişisel cihazda Bitir kart istemez', async () => {
    talimatliIs([adim(2, 'Talaşı temizle', 'bitis', true)], false);
    await ekran();
    const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
    expect(await hazirlikAdimi()).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    await kartlaBaslat();
    const bitir = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    expect(await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull();
  }, 40000);

  // 3392 a madde 7: ortak cihazda ekrana 20 dk dokunulmadıysa hurda da kart ister; dokunulduysa doğrudan açılır.
  it('ortak cihazda 20 dk boşluktan sonra hurda kart ister', async () => {
    talimatliIs([]);
    await ekran();
    const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
    expect(await hazirlikAdimi()).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    await kartlaBaslat();
    await waitFor(() => { expect(grup().getByRole('button', { name: /İşi bitir/ })).toBeTruthy(); }, { timeout: 10000 });
    const hurda = () => screen.getAllByRole('button', { name: /^(Hatalı|Hurda \+1)/ })[0]!;
    fireEvent.pointerDown(window);
    fireEvent.click(hurda());
    expect(screen.queryByRole('dialog', { name: 'Kartınızı okutun' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    const simdi = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(simdi + 21 * 60 * 1000);
    try {
      fireEvent.pointerDown(window);
      fireEvent.click(hurda());
      expect(await screen.findByRole('dialog', { name: 'Kartınızı okutun' })).toBeTruthy();
    } finally { saat.mockRestore(); }
  }, 40000);

  it('işaret CORE reddedince geri alınır ve neden yazar; yanıt gelmeden ikinci dokunuş gitmez', async () => {
    let birak: (r: Response) => void = () => undefined;
    const isaretler: unknown[] = [];
    talimatliIs([adim(1, 'ORN aparatı bağla', 'on_hazirlik', true)]);
    // Yanıtı test bırakır: istek askıdayken madde işaretli görünür.
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).endsWith('/uretim-emirleri/96/adimlar/1/tamamla')
      ? (isaretler.push(JSON.parse(String(istek?.body))), new Promise<Response>((r) => { birak = r; }))
      : asil(adres, istek)));
    await ekran();
    await hazirlikAc();
    fireEvent.click(await screen.findByRole('button', { name: 'ORN aparatı bağla · zorunlu' }, { timeout: 10000 }));
    const isaretli = await screen.findByRole('button', { name: 'ORN aparatı bağla · zorunlu · işareti kaldır' });
    fireEvent.click(isaretli);
    await new Promise((r) => setTimeout(r, 200));
    expect(isaretler).toEqual([{ tamam: true, isEmriId: 96 }]);
    birak(new Response(JSON.stringify({ mesaj: 'Reddedildi' }), { status: 409 }));
    expect(await screen.findByRole('button', { name: 'ORN aparatı bağla · zorunlu' }, { timeout: 10000 })).toBeTruthy();
    expect(await screen.findByText(/^Kaydedilmedi · /)).toBeTruthy();
  }, 40000);
});

describe('A1 Üretim Terminali üst düzen (3338-6 a)', () => {
  const ikinci = { ...PAKET, id: 'pk-deneme-ust', no: 'IE-DENEME-6', part: 'Deneme altıncı parça' };
  const ikiIs = (tesis: unknown = TESIS) => sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }, { kimlik: ikinci.id, surum: 1, govde: ikinci }], kv: [{ kimlik: 'plant', surum: 11, govde: { v: tesis } }] } });
  const telefon = () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
  };
  afterEach(() => { Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight'); });

  // 4637 F: genişte sıra şeridi yok; sağdaki "Sıradaki" sekmesi açık iş sayısını gösterir ve İşler'i açar.
  it('4637 F: sıra şeridi yok; "Sıradaki" sekmesi sayıyla İşler penceresini açar; sıradaki iş işaretli', async () => {
    ikiIs();
    arkonAc('/uretim-terminali');
    await ekran();
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    const isaret = await acilirDugme(/^Sıradaki/);
    await waitFor(() => { expect(isaret.querySelector('em')?.textContent).toBe('2'); }, { timeout: 10000 });
    fireEvent.click(isaret);
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı/ });
    expect(within(p).getByRole('tab', { name: /İşler/ }).getAttribute('aria-selected')).toBe('true');
    expect(isSatirlari(p)).toHaveLength(2);
    expect(within(p).getByText('Sıradaki')).toBeTruthy();
  }, 40000);

  // 4637 D2 Test: işaret yalnız açık işleri sayar; bu vardiyada biten iş listede durur ama sayıya girmez.
  it('4637 F: "Sıradaki" sayısı biten işi saymaz (listede üç iş, sekmede 2)', async () => {
    const bitti = { ...PAKET, id: 'pk-deneme-bitti', no: 'IE-DENEME-7', part: 'Deneme biten parça' };
    sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [PAKET, ikinci, bitti].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 13, govde: { v: TESIS } }],
      results: [{ kimlik: bitti.id, surum: 1, govde: { id: bitti.id, no: bitti.no, state: 'done', good: 20, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }],
    } });
    arkonAc('/uretim-terminali');
    await ekran();
    await islerPenceresi();
    await waitFor(() => { expect(document.querySelector('[role="dialog"]')?.textContent ?? '').toContain('Deneme biten parça'); }, { timeout: 10000 });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const isaret = await acilirDugme(/^Sıradaki/);
    await waitFor(() => { expect(isaret.querySelector('em')?.textContent).toBe('2'); }, { timeout: 10000 });
  }, 40000);

  it('işsiz istasyonda Rota ve iş tuşu yok; iş tablosu sağdaki Sıradaki sekmesinden açılır (3583, 4637 F)', async () => {
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [], kv: [{ kimlik: 'plant', surum: 12, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Sıradaki işler/ })).toBeNull();
    expect(within(await screen.findByRole('navigation', { name: 'Açılır sekmeler' })).queryByRole('button', { name: /^Rota/ })).toBeNull();
    expect(await islerPenceresi()).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog', { name: /^İş ayrıntısı/ })).getAllByRole('button', { name: /Kapat/ })[0]!);
    // 5148: görev ve iş yokken Şimdi satırı, iş düğmesi ve boş tuş çizilmez; bant işsizliği yazar.
    expect(document.querySelector('.tc-ay1-simdi')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Aktif iş emri' })).queryByRole('button', { name: /^Aktif iş/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'İş durumu' })).toBeNull();
  }, 40000);

  // 4294 (sürüm 3 a, 3338-6 a yerine): telefonda sıra şeridi yok; işler İşler sekmesindedir.
  it('telefonda iş kartının başlığı Aktif iş\'i açar; makine kodu ve istasyon üst çubukta, sıra şeridi yok (4610, 4696)', async () => {
    telefon();
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 13, govde: { v: { ...TESIS, mcs: [{ id: 'MK-7', name: 'Deneme makine 7', st: 'IST-1' }] } } }] } });
    arkonAc('/uretim-terminali');
    const satir = await screen.findByRole('button', { name: /^Aktif iş: / }, { timeout: 10000 });
    await waitFor(() => { expect(document.querySelector('.tc-ay1-mobil-ust .tc-ay1-istasyon b')?.textContent).toBe('MK-7'); }, { timeout: 10000 });
    expect(document.querySelector('.tc-ay1-mobil-ust .tc-ay1-istasyon small')?.textContent).toBe('IST-1');
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    fireEvent.click(satir);
    // Karta dokunan işin kendisini sorar: Aktif iş sekmesi açılır, bildirimler zildedir.
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı · / });
    expect(within(p).getByRole('tab', { name: /Aktif iş/ }).getAttribute('aria-selected')).toBe('true');
  }, 40000);

  // 4610: iki makineli istasyonda makine seçilmemişse (plan makinesi yok ya da boş metin) üst çubuktaki kutu "Makine seçilmedi" uyarısıdır ve dokununca seçimi açar.
  for (const [ad, mc] of [['plan makinesi yok', undefined], ['plan makinesi boş metin', '']] as const) {
    it(`telefonda ${ad}: üst çubuktaki kutu uyarı verir, dokununca makine seçimini açar (4610)`, async () => {
      telefon();
      const mcs = [{ id: 'MK-7', name: 'Deneme makine 7', st: 'IST-1' }, { id: 'MK-8', name: 'Deneme makine 8', st: 'IST-1' }];
      sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: { ...PAKET, mc } }], kv: [{ kimlik: 'plant', surum: 13, govde: { v: { ...TESIS, mcs } } }] } });
      arkonAc('/uretim-terminali');
      await screen.findByRole('button', { name: /^Aktif iş: / }, { timeout: 10000 });
      const serit = await screen.findByRole('button', { name: 'Makine seçilmedi, değiştir' }, { timeout: 10000 });
      expect(serit.hasAttribute('data-uyari')).toBe(true);
      expect(serit.querySelector('b')?.textContent).toBe('Makine seçilmedi');
      fireEvent.click(serit);
      const p = await screen.findByRole('dialog', { name: /İstasyon ve makine/ });
      expect(within(p).getByText('MK-8')).toBeTruthy();
    }, 40000);
  }

  // 4675: yenilenen terminal kuyruğun ilk işini etkin yapmaz; ilk +1 başka emre gitmesin.
  it.each([['cihazın son işi', true], ['istasyonun çalışan işi', false]])('yenilenince çalışan iş ekrandadır (%s); kuyruğun ilk işi adına kayıt yazılmaz', async (_ad, sonIsli) => {
    const surenler = sonIsli ? [ikinci, { ...ikinci, id: 'pk-deneme-ust-3', no: 'IE-DENEME-7' }] : [ikinci];
    const beklenen = surenler.at(-1)!;
    window.localStorage.setItem('arkon:station', JSON.stringify('IST-1'));
    if (sonIsli) window.localStorage.setItem('arkon:lastState:IST-1', JSON.stringify({ no: beklenen.no, anahtar: beklenen.id, state: 'running', at: 1000 }));
    const istekler = sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: [PAKET, ...surenler].map((p, i) => ({ kimlik: p.id, surum: 1, govde: { ...p, seq: i + 1 } })), kv: [{ kimlik: 'plant', surum: 11, govde: { v: TESIS } }],
      results: surenler.map((p) => ({ kimlik: p.id, surum: 1, govde: { id: p.id, no: p.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() } })),
    } });
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: new RegExp(beklenen.no) }, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
    const sayimlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: { orderNo?: string }[] }).satirlar ?? []);
    await waitFor(() => { expect(sayimlar().map((x) => x.orderNo)).toEqual([beklenen.no]); }, { timeout: 10000 });
    if (sonIsli) expect(JSON.parse(window.localStorage.getItem('arkon:lastState:IST-1') ?? 'null')).toMatchObject({ anahtar: beklenen.id, at: 1000 });
    await waitFor(() => { expect(istekler.some((i) => i.yol === `/arkon/belgeler/results/${beklenen.id}/yaz`)).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('telefonda iki işte de tam ekranda şerit ve İşlerim yok, Sıradaki rozeti var; iş satırı sırayı ("1 / 2") yazmaz', async () => {
    telefon();
    ikiIs();
    arkonAc('/uretim-terminali');
    const isler = within(await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, { timeout: 10000 })).getByRole('button', { name: /^Sıradaki/ });
    await waitFor(() => { expect(isler.querySelector('em')?.textContent).toBe('2'); }, { timeout: 10000 });
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    expect(screen.queryByRole('button', { name: /İşlerim/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Aktif iş: / }).textContent).not.toMatch(/\d+ \/ \d+/);
  }, 40000);
});

describe('A1 Üretim Terminali rota akışı (3136 a)', () => {
  const ADIMLAR = { emirId: 8, adimlar: [
    { isEmriId: 79, opNo: 10, ad: 'Testere kesim', statu: 'bitti', elle: false, yuzde: 100, nedenler: [], tedarik: [] },
    { isEmriId: 80, opNo: 20, ad: 'CNC torna', statu: 'uretimde', elle: false, yuzde: 40, nedenler: [], tedarik: [] },
  ] };
  const kur = (adimCevabi: () => Response) => {
    // 4168: paket kimliği bu bloğa özgüdür; kart okutma testleri aynı kimlikle isEmriId'siz paket yazar, uygulamadaki paket önbelleği
    // sıraya göre onu getiriyordu.
    const tmi = { ...PAKET, id: 'tmi-ie-80-rota', no: 'UE-DENEME-8', tmi: { emirId: 8, isEmriId: 80 } };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).includes('/adimli-emirler/8/adim-durumu/terminal') ? adimCevabi() : asil(adres, istek)));
  };

  it('bantta operasyona dokununca İş ayrıntısı Rota sekmesi açılır, bu adıma kayar', async () => {
    kur(() => new Response(JSON.stringify(ADIMLAR), { status: 200 }));
    arkonAc('/uretim-terminali');
    await ekran();
    expect(screen.queryByRole('region', { name: 'Rota' })).toBeNull();
    const isaret = await screen.findByRole('button', { name: /^Operasyon .* rotayı aç$/ }, { timeout: 10000 });
    expect(document.querySelector('.tc-ay1-ds')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Emrin adımları' })).toBeNull();
    // jsdom kaydırmayı bilmez; açılan listede bu adıma kaydırma çağrısı düşmesin.
    const kaydir = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: kaydir });
    try {
      fireEvent.click(isaret);
      const pencere = await screen.findByRole('dialog', { name: /^İş ayrıntısı · / });
      expect(within(pencere).getByRole('tab', { name: /Rota/ }).getAttribute('aria-selected')).toBe('true');
      expect(within(pencere).getAllByRole('row').length).toBeGreaterThan(2);
      await waitFor(() => { expect(kaydir).toHaveBeenCalled(); });
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  }, 40000);

  it('adımlar okunamazsa Rota sekmesi okunamadığını yazar', async () => {
    kur(() => new Response(JSON.stringify({ hata: 'x' }), { status: 500 }));
    arkonAc('/uretim-terminali');
    await ekran();
    const isaret = await screen.findByRole('button', { name: /^Operasyon .* rotayı aç$/ }, { timeout: 10000 });
    fireEvent.click(isaret);
    expect(await screen.findByText('Rota adımları okunamadı', {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);
});

describe('A1 Üretim Terminali el okuyucu (1337 a)', () => {
  const okut = (kod: string) => { for (const c of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key: c }); };
  let kartOkundu = false;
  const kur = (burada = true) => {
    kartOkundu = false;
    const tmi = { ...PAKET, id: 'tmi-ie-80-rotasiz', no: 'UE-DENEME-8', tmi: { emirId: 8 } };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/arkon/refakat-kartlari')) {
        kartOkundu = true;
        return new Response(JSON.stringify({ kartlar: [
          { id: 4, uretimEmriId: 8, etiket: 'UE-DENEME-8-P4', lotNo: 'LT-1', malzemeKod: null, malzemeAd: null, birim: null, verilen: '10', istasyondaSatirVar: burada, sayilan: null, sinir: null },
          { id: 6, uretimEmriId: 98, etiket: 'UE-DENEME-98-P6', lotNo: 'LT-2', malzemeKod: null, malzemeAd: null, birim: null, verilen: '10', istasyondaSatirVar: true, sayilan: null, sinir: null },
        ] }), { status: 200 });
      }
      return asil(adres, istek);
    });
    return istekler;
  };
  const birSay = async (istekler: Istek[]) => {
    const sayimlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar?: Record<string, unknown>[] }).satirlar ?? []);
    await tusAcilsin();
    fireEvent.click(screen.getAllByRole('button', { name: /İyi \+1/ })[0]!);
    await waitFor(() => { expect(sayimlar()).toHaveLength(1); }, { timeout: 10000 });
    const { kind, delta, refakatPartisiId, kartSistemden } = sayimlar()[0]!;
    return { kind, delta, refakatPartisiId, kartSistemden };
  };

  it('okutulan refakat kartı işi o kartla açar, başlatmaz (1062)', async () => {
    const istekler = kur();
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    okut('RP:4');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
  }, 40000);

  it('4595 a: okutulan üretim etiketi işi emrin lotu eşleşen kaydıyla açar', async () => {
    kur();
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    okut('CM1/MLZ:901/UE:8/ADT:10/LOT:LT-1');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('4595 a, 5511: malzemesi bu istasyonda teslim alınmış işte Başlat etiket sormaz, o kayıtla başlar; sayım kartı terminalin bulduğunu söyler', async () => {
    const istekler = kur(true);
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).find((e) => e.state === 'running')).toMatchObject({ refakatPartisiId: 4, kartSistemden: true });
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull();
    expect(await birSay(istekler)).toEqual({ kind: 'good', delta: 1, refakatPartisiId: 4, kartSistemden: true });
  }, 40000);

  it('3337-2 a: kartla açılmış iş Başlat\'ta kart sormaz, kartıyla başlar; malzemesi burada olmayan işte pencere yalnız bu işin kayıtlarını yazar', async () => {
    const istekler = kur(false);
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    await isiBaslat();
    const pencere = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' });
    expect(within(pencere).getByText((_, el) => el?.tagName === 'P' && /Bu işin malzeme kartları: UE-DENEME-8-P4\./.test(el.textContent ?? ''))).toBeTruthy();
    expect(within(pencere).queryByText(/UE-DENEME-98-P6/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull(); });
    okut('RP:4');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).find((e) => e.state === 'running')).toMatchObject({ refakatPartisiId: 4 });
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull();
    expect(await birSay(istekler)).toEqual({ kind: 'good', delta: 1, refakatPartisiId: 4, kartSistemden: undefined });
  }, 40000);

  it('4675: Başlat penceresinde kamera açıkken okutma arkadaki pencereye gitmez; kamera kapanınca aynı okutma işi başlatır', async () => {
    const istekler = kur(false);
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    await isiBaslat();
    const pencere = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayla okut' }));
    const kamera = (await screen.findByRole('textbox', { name: 'Kod' })).closest('[role="dialog"]') as HTMLElement;
    expect(kamera).not.toBe(pencere);
    okut('RP:4');
    await new Promise((r) => setTimeout(r, 700));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
    expect(kamera.isConnected).toBe(true);
    expect(screen.getByText(/Etiket işlenmedi: önce açık pencereyi kapat/)).toBeTruthy();
    fireEvent.click(within(kamera).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(screen.queryByRole('textbox', { name: 'Kod' })).toBeNull(); });
    okut('RP:4');
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(olaylar(istekler).find((e) => e.state === 'running')).toMatchObject({ refakatPartisiId: 4 });
  }, 40000);

  it('3744: başlamış işte okutulan refakat kartı yeniden başlatmaz, "İş zaten başladı" der', async () => {
    const istekler = kur();
    arkonAc('/uretim-terminali');
    const d = await ekran();
    expect(await within(d).findByRole('heading', { name: /UE-DENEME-8/ })).toBeTruthy();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    okut('RP:4');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    await isiBaslat();
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    const baslatma = olaylar(istekler).filter((e) => e.state === 'running').length;
    okut('RP:4');
    expect(await screen.findByText(/İş zaten başladı: UE-DENEME-8 · ekrana getirildi · sayım kartı P4/, {}, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(olaylar(istekler).filter((e) => e.state === 'running')).toHaveLength(baslatma);
  }, 40000);

  it('kart dışı kod ve bu istasyonun olmayan kart işi açmaz, söyler (reddedilen)', async () => {
    kur();
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    okut('LOT:LT-1');
    expect(await screen.findByText(/Malzeme kartı ya da etiketi değil/, {}, { timeout: 10000 })).toBeTruthy();
    okut('RP:99');
    expect(await screen.findByText(/Bu kart bu istasyondaki işlerin kartı değil/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  // 3155 (3157 a): el okuyucusu olmayan istasyonda aynı okutma "İş kartı okut" düğmesinden, kamera penceresiyle yapılır (3298 adı).
  // 3883 madde 8: kamerayla okutma telefondadır (genişte kart el okuyucuyla okunur); 4870: Sıradaki görünümünde "Malzeme kartı okut".
  const telefonda = () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
  };
  afterEach(() => { Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight'); });
  const pencereyeOkut = async (kod: string) => {
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Terminal görünümleri' })).getByRole('button', { name: /^Sıradaki/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Malzeme kartı okut' }));
    const kutu = within(await screen.findByRole('dialog', { name: 'Malzeme kartını okut' })).getByRole('textbox', { name: 'Kod' });
    fireEvent.change(kutu, { target: { value: kod } });
    fireEvent.submit(kutu.closest('form')!);
  };

  it('"İş kartı okut" düğmesiyle okutulan kart işi o kartla açar, başlatmaz; pencere kapanır', async () => {
    const istekler = kur();
    telefonda();
    arkonAc('/uretim-terminali');
    expect((await screen.findAllByText(/UE-DENEME-8/, {}, { timeout: 10000 })).length).toBeGreaterThan(0);
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    await pencereyeOkut('RP:4');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
  }, 40000);

  it('"İş kartı okut" penceresinde kart dışı kod işi açmaz, sessiz de kalmaz', async () => {
    kur();
    telefonda();
    arkonAc('/uretim-terminali');
    expect((await screen.findAllByText(/UE-DENEME-8/, {}, { timeout: 10000 })).length).toBeGreaterThan(0);
    await waitFor(() => { expect(kartOkundu).toBe(true); }, { timeout: 10000 });
    // Personel kartı biçimindeki kod el okuyucuda yok sayılır (kişi değiştirme yoluna bırakılır); pencerede söylenir.
    await pencereyeOkut('1234567890');
    expect(await screen.findByText(/Malzeme kartı ya da etiketi değil/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Malzeme kartını okut' })).toBeNull();
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  // Düğme iki yerde çizilir (geniş şeritte "İş kartı okut", telefonda Sıradaki görünümünde "Malzeme kartı okut"); ikisi de önizlemede yok.
  it.each([['geniş ekranda', null], ['telefonda', 360]] as const)('önizleme kipinde kart okutma düğmesi yok (%s; önizleme teslim almaz, iş açmaz)', async (_ad, en) => {
    if (en !== null) {
      Object.defineProperty(window, 'innerWidth', { value: en, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    }
    try {
      sunucuKur(YONETICI, sunucu());
      arkonAc('/arkon/onizle/IST-1');
      // Önizleme rozeti yalnız geniş şeritte yazar.
      if (en === null) expect(await screen.findByText('Önizleme · kayıt yapılmaz', {}, { timeout: 10000 })).toBeTruthy();
      // Şerit çizilmiş olmalı; yoksa "düğme yok" boş ekranda da geçerdi. Uzak mod yalnız geniş, dar şerit kendi başlığıyla.
      if (en === null) expect((await screen.findAllByRole('button', { name: 'Uzak mod' }, { timeout: 10000 })).length).toBeGreaterThan(0);
      else await waitFor(() => { expect(document.querySelector('.tc-ay1-mobil-ust')).not.toBeNull(); }, { timeout: 10000 });
      expect(screen.queryByRole('button', { name: 'İş kartı okut' })).toBeNull();
      if (en !== null) {
        // 4294 P1: önizlemede şerit çerçevenin içinde kalır, kabuğun üst çubuğuna taşınmaz.
        expect(document.querySelector('.tc-ay1-kabukta')).toBeNull();
        expect(document.querySelector('.tc-ay1-dar[data-uygulama] > .tc-ay1-mobil-ust')).not.toBeNull();
        const siradaki = within(screen.getByRole('navigation', { name: 'Terminal görünümleri' })).getByRole('button', { name: /^Sıradaki/ });
        fireEvent.click(siradaki);
        expect(siradaki.getAttribute('aria-current')).toBe('page');
        expect(screen.queryByRole('button', { name: 'Malzeme kartı okut' })).toBeNull();
      }
    } finally {
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);
});

// 2928 a, 2933 a: stok.istek olan operatörde okutulan kart önce bu istasyona gelen teslimleri alır; iş yalnız belirsizlik yoksa açılır.
describe('A1 Üretim Terminali kart okutma: teslim al ve iş aç (2928 a)', () => {
  const okut = (kod: string) => { for (const c of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key: c }); };
  const STOKLU: Deneme = { ...ISTASYONLU, kullanici: { ...ISTASYONLU.kullanici, islemler: [...ISTASYONLU.kullanici.islemler, 'stok.istek'] } };
  const paket = (id: string, no: string, emirId: number, opNo: number, ek: Record<string, unknown> = {}) => ({ ...PAKET, id, no, tmi: { emirId, opNo }, ...ek });
  const YOLDA = {
    partiId: null, statuId: null, kaynak: { konumId: 5, kod: 'KABUL', ad: null, istasyonId: null }, uretimEmriId: 8, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null,
    gonderenAd: 'Deneme Depocu', kapatanAd: null, aliciAd: null, gonderim: '2026-11-11T08:00:00Z', kapanis: null, surum: 1,
  };
  const teslim = (malzemeId: number, id = 70, istasyonId = 4, miktar = '5', birim = 'adet') => ({ ...YOLDA, id, no: `TS-0000${id}`, malzemeId, malzemeAd: `Deneme malzeme ${id}`, miktar, birim, hedef: { konumId: 1, kod: `IST-${istasyonId}`, ad: null, istasyonId } });
  const kart = (id: number, emirId: number, etiket: string) => ({ id, qr: `RP:${id}`, etiket, uretimEmriId: emirId });
  const kur = (o: {
    paketler: Record<string, unknown>[]; coz: Record<string, unknown> | (() => Record<string, unknown>); girdiler?: { uretimEmriId: number; opNo: number; malzemeler: { malzemeId: number }[] }[];
    tesAlDurumu?: number | ((id: number) => number | undefined); baslatmaKarti?: Record<string, unknown>; yetkisiz?: boolean;
    // Terminalin elindeki kartlar ve okutmanın bağlantısı: 'yok' istek sunucuya ulaşmaz, sayı sunucunun reddidir.
    kartlar?: Record<string, unknown>[]; cozDurumu?: 'yok' | number;
  }) => {
    const istekler = sunucuKur(o.yetkisiz ? ISTASYONLU : STOKLU, { belgeler: { pkgs: o.paketler.map((x) => ({ kimlik: x.id as string, surum: 1, govde: x })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const cevap = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      if (yol === '/arkon/refakat-kartlari') return cevap(200, { kartlar: o.kartlar ?? [] });
      if (yol === '/stok/teslim-kutusu/kod-coz' && o.cozDurumu === 'yok') throw new TypeError('Failed to fetch');
      if (yol === '/stok/teslim-kutusu/kod-coz' && o.cozDurumu !== undefined) return cevap(o.cozDurumu as number, { kod: 'DOGRULAMA', mesaj: 'ORN kod süresi doldu.' });
      if (yol === '/stok/teslim-kutusu') return cevap(200, { gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 4, kod: 'IST-1', ad: 'Deneme tezgah' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] });
      if (yol === '/stok/teslim-kutusu/is-malzemeleri') return cevap(200, { isler: (o.girdiler ?? []).map((x) => ({ ...x, emirNo: '', adimAd: '', calisiyor: false, kalanAdet: 1, malzemeler: x.malzemeler.map((m) => ({ ...m, kod: null, ad: null, birim: null, birAdet: '1', gereken: '1', istasyonda: '1', eksik: false, yerler: [], istek: null })) })) });
      if (yol === '/stok/teslim-kutusu/kod-coz') { await asil(adres, istek); return cevap(200, typeof o.coz === 'function' ? o.coz() : o.coz); }
      if (yol === '/stok/teslimler/baslatma-karti') return o.baslatmaKarti ? cevap(200, o.baslatmaKarti) : cevap(400, { kod: 'DOGRULAMA', mesaj: 'Bu emrin açık refakat kartı yok.' });
      const al = /^\/stok\/teslimler\/(\d+)\/teslim-al$/.exec(yol);
      if (al) {
        await asil(adres, istek);
        const id = Number(al[1]);
        const durum = typeof o.tesAlDurumu === 'function' ? o.tesAlDurumu(id) : o.tesAlDurumu;
        return durum ? cevap(durum, { kod: 'CAKISMA', mesaj: 'Teslim değişti.' }) : cevap(200, { teslim: teslim(700, id) });
      }
      return asil(adres, istek);
    });
    return istekler;
  };
  const hazir = async (istekler: Istek[]) => {
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/belgeler/pkgs')).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 1200));
  };
  const coz = (k: Record<string, unknown>, malzemeId: number, gelenler = [teslim(malzemeId)], birim = 'adet') => ({ tur: 'malzeme', malzeme: { id: malzemeId, kod: null, ad: null, birim }, parti: null, yerler: [], refakat: k, gelenler, kartSatirlari: [] });

  it('tek işte kart gelen teslimi alır ve işi o kartla açar, başlatmaz', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.find((i) => i.yol === '/stok/teslimler/70/teslim-al')?.govde).toEqual({ surum: 1, alinan: '5' });
    await new Promise((r) => setTimeout(r, 500));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
  }, 40000);

  it('okutmak teslim almaz ve iş açmaz; vazgeçilince hiçbir şey yazılmaz (4870 D1)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
    await hazir(istekler);
    okut('RP:4');
    await teslimKutusu();
    await teslimiOnayla('Vazgeç');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect([istekler.some((i) => i.yol.endsWith('/teslim-al')), screen.queryByText(/İş emri açıldı/)]).toEqual([false, null]);
  }, 40000);

  it('başka pencere açıkken okutulan etiket kutu açmaz, nedeni söylenir (4870 G8)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
    await hazir(istekler);
    act(() => { fireEvent.click(screen.getByRole('button', { name: /^(Yetkili çağır|Çağır)/ })); });
    await screen.findByRole('dialog', {}, { timeout: 10000 });
    okut('RP:4');
    expect(await screen.findByText(/Etiket işlenmedi: önce açık pencereyi kapat/, {}, { timeout: 10000 })).toBeTruthy();
    expect([screen.queryByRole('dialog', { name: 'Teslim alıyor musunuz?' }), istekler.some((i) => i.yol.endsWith('/kod-coz'))]).toEqual([null, false]);
  }, 40000);

  const YER = (istasyonId: number, ad: string) => ({ tur: 'yer', yer: { konumId: istasyonId, kod: ad, ad, istasyonId, tur: 'istasyon' }, satirlar: null });
  const alinanlar = (l: Istek[]) => l.filter((i) => i.yol.endsWith('/teslim-al')).map((i) => i.yol);

  it('istasyonun yer etiketi kutuyu onaylar ve işi açar; başka yerin etiketi ve aynı malzeme etiketi onaylamaz (4870 D2)', async () => {
    const malzeme = coz(kart(4, 8, 'UE-DENEME-8-P4'), 500);
    let c: Record<string, unknown> = malzeme;
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: () => c });
    await hazir(istekler);
    okut('RP:4');
    await teslimKutusu();
    okut('RP:4');
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('zaten listede'); }, { timeout: 10000 });
    c = YER(5, 'IST-5');
    okut('LOC:IST-5');
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('yanlış yer'); }, { timeout: 10000 });
    expect(alinanlar(istekler)).toEqual([]);
    c = YER(4, 'IST-4');
    okut('LOC:IST-4');
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(alinanlar(istekler)).toEqual(['/stok/teslimler/70/teslim-al']);
  }, 40000);

  it('kutu açıkken okutulan ikinci etiket aynı kutuya girer; numune haberi yalnız alınanlarla ve bir kez gider (4870 D5, D6)', async () => {
    let c: Record<string, unknown> = coz(kart(4, 8, 'UE-DENEME-8-P4'), 500);
    const haberler: unknown[] = [];
    const dinle = (e: Event) => { haberler.push((e as CustomEvent).detail); };
    window.addEventListener(NUMUNE_KART_TESLIMI_OLAYI, dinle);
    try {
      const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: () => c, tesAlDurumu: (id) => (id === 73 ? 409 : undefined) });
      await hazir(istekler);
      okut('RP:4');
      await teslimiOnayla('Vazgeç');
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(haberler).toEqual([]);
      okut('RP:4');
      await teslimKutusu();
      c = coz(kart(5, 8, 'UE-DENEME-8-P5'), 501, [teslim(501, 73)]);
      okut('RP:5');
      await waitFor(async () => { expect(within(await teslimKutusu()).getByText(/listeye eklendi/)).toBeTruthy(); }, { timeout: 10000 });
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      await teslimiOnayla();
      await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('Teslim değişti.'); }, { timeout: 10000 });
      fireEvent.click(within(await teslimKutusu()).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
      await waitFor(() => { expect(haberler).toEqual([{ teslimIdler: [70] }]); }, { timeout: 10000 });
      expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
    } finally { window.removeEventListener(NUMUNE_KART_TESLIMI_OLAYI, dinle); }
  }, 40000);

  it('kutu açıkken kişi değişirse kayıtsız kapanır (4870 D9, yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
    await hazir(istekler);
    okut('RP:4');
    await teslimKutusu();
    const ilk = STOKLU.kullanici;
    STOKLU.kullanici = { ...ilk, id: 33 };
    try {
      act(() => { window.dispatchEvent(new Event(OTURUM_BITTI)); });
      await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Teslim alıyor musunuz?' })).toBeNull(); }, { timeout: 10000 });
      expect([alinanlar(istekler), screen.queryByText(/İş emri açıldı/)]).toEqual([[], null]);
    } finally { STOKLU.kullanici = ilk; }
  }, 40000);

  it('kutu açıkken dokunulmasa da Uzak mod açılmaz; kutu kapanınca bekleme sürer (4870 D6)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
    try {
      const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
      await hazir(istekler);
      okut('RP:4');
      await teslimKutusu();
      vi.setSystemTime(Date.now() + 60_000);
      await act(async () => { await new Promise((r) => setTimeout(r, 2500)); });
      expect(screen.queryByRole('dialog', { name: 'Uzak mod' })).toBeNull();
      await teslimiOnayla('Vazgeç');
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      vi.setSystemTime(Date.now() + 60_000);
      expect(await screen.findByRole('dialog', { name: 'Uzak mod' }, { timeout: 10000 })).toBeTruthy();
    } finally { vi.useRealTimers(); }
  }, 40000);

  it('emirsiz malzeme alınır, iş açılmaz ve bu söylenir (4870 D4)', async () => {
    const istekler = kur({
      paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)],
      coz: { tur: 'teslim', kod: 'TS:70', eylem: 'teslim-al', guncel: null, adim: null, teslim: { ...teslim(500), uretimEmriId: null } },
    });
    await hazir(istekler);
    okut('TS:70');
    await teslimiOnayla();
    expect(await screen.findByText(/TS-000070: 5 adet alındı; emirsiz malzeme, iş açılmadı/, {}, { timeout: 10000 })).toBeTruthy();
    expect(alinanlar(istekler)).toEqual(['/stok/teslimler/70/teslim-al']);
  }, 40000);

  it('bağlantı yokken okutulan kart işi yerel karttan açar ve teslim alınmadığını söyler (4870 D7)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: {}, cozDurumu: 'yok', kartlar: [{ id: 4, uretimEmriId: 8, etiket: 'UL-2600004', lotNo: 'ORN-LT-1', malzemeKod: null, malzemeAd: null, birim: null, verilen: '5', istasyondaSatirVar: true, sayilan: null, sinir: null }] });
    await hazir(istekler);
    okut('RP:4');
    expect(await screen.findByText(/^İş emri açıldı: UE-DENEME-8 · UL-2600004 · okutulduğunda bağlantı yoktu, teslim alınmadı/, {}, { timeout: 10000 })).toBeTruthy();
    expect([alinanlar(istekler), screen.queryByRole('dialog')]).toEqual([[], null]);
  }, 40000);

  it('telefonda kamerayla okutulan kart da onay kutusunu açar (4870 D8)', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    try {
      const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
      arkonAc('/uretim-terminali');
      expect((await screen.findAllByText(/UE-DENEME-8/, {}, { timeout: 10000 })).length).toBeGreaterThan(0);
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Terminal görünümleri' })).getByRole('button', { name: /^Sıradaki/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Malzeme kartı okut' }));
      const alan = within(await screen.findByRole('dialog', { name: 'Malzeme kartını okut' })).getByRole('textbox', { name: 'Kod' });
      fireEvent.change(alan, { target: { value: 'RP:4' } });
      fireEvent.submit(alan.closest('form')!);
      await teslimKutusu();
      expect(alinanlar(istekler)).toEqual([]);
      await teslimiOnayla();
      expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    } finally { Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight'); }
  }, 40000);

  // D13: malzeme istasyona teslim al, önceki istasyondan çekme ve mal kabulden alma yollarıyla girer; okutma üçüne de kendiliğinden yazmaz.
  it('hiçbir okutma onaysız stok kaydı yazmaz (4870 D13, Risk 1)', async () => {
    let c: Record<string, unknown> = {};
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: () => c });
    await hazir(istekler);
    const ts = (eylem: string, ek: Record<string, unknown> = {}) => ({ tur: 'teslim', kod: 'TS:70', eylem, guncel: null, adim: { opNo: 20, isEmriId: 80 }, teslim: { ...teslim(500), uretimEmriId: 8, ...ek } });
    const denemeler: [string, Record<string, unknown>][] = [
      ['RP:4', coz(kart(4, 8, 'UE-DENEME-8-P4'), 500)], ['RP:4', coz(kart(4, 8, 'UE-DENEME-8-P4'), 500, [])], ['TS:70', ts('teslim-al')], ['TS:70', ts('isi-ac', { durum: 'teslim' })],
      ['MLZ:500', { ...coz(kart(4, 8, 'x'), 500), refakat: null }], ['CM1/TS:70/UE:8/LOT:UL-2600004', ts('teslim-al')], ['LOC:IST-4', YER(4, 'IST-4')], ['CMD:EVET', {}],
    ];
    for (const [kod, cevap] of denemeler) {
      c = cevap;
      okut(kod);
      await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
      if (screen.queryByRole('dialog', { name: 'Teslim alıyor musunuz?' })) await teslimiOnayla('Vazgeç');
      await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Teslim alıyor musunuz?' })).toBeNull(); });
    }
    expect(yazmalar(istekler).filter((i) => i.yol.startsWith('/stok/')).map((i) => i.yol)).toEqual([]);
  }, 40000);

  it.each([['LOC:IST-4', YER(4, 'IST-4')], ['CMD:EVET', {}]] as [string, Record<string, unknown>][])('onay kutusu kapalıyken %s okutulunca önce malzeme etiketi istenir, kutu açılmaz (4870)', async (kod, coz) => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz });
    await hazir(istekler);
    okut(kod);
    expect(await screen.findByText(/Önce malzeme etiketini okut/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Teslim alıyor musunuz?' })).toBeNull();
  }, 40000);

  it('emrin burada iki işi varsa sorar; en küçük OP önerilir, seçilen iş açılır', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-82', 'UE-DENEME-8 OP20', 8, 20), paket('tmi-ie-83', 'UE-DENEME-8 OP10', 8, 10)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500) });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    const pencere = await screen.findByRole('dialog', { name: 'Hangi iş açılsın?' }, { timeout: 10000 });
    const satirlar = within(pencere).getAllByRole('listitem');
    expect(within(satirlar[0]!).getByText('UE-DENEME-8 OP10')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('Önerilen')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'UE-DENEME-8 OP20 işini aç' }));
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-8 OP20 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('malzeme etiketi yalnız ekrandaki adımın girdisiyle karşılaştırılır, emrin sonraki adımınınkiyle değil (5031)', async () => {
    const istekler = kur({
      paketler: [paket('tmi-ie-80', 'UE-DENEME-8 OP10', 8, 10)], coz: { ...coz(kart(4, 8, 'x'), 500), refakat: null, gelenler: [] },
      girdiler: [{ uretimEmriId: 8, opNo: 10, malzemeler: [{ malzemeId: 700 }] }, { uretimEmriId: 8, opNo: 40, malzemeler: [{ malzemeId: 1 }] }],
    });
    await hazir(istekler);
    okut('MLZ:1');
    expect(await screen.findByText(/^Yanlış malzeme: .* · bu iş Malzeme #700 istiyor$/, {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('montaja gelen alt parça kartı teslimi alır, parçayı kullanan montaj işini önerir; iş kartsız açılır (2933 a)', async () => {
    const istekler = kur({
      paketler: [paket('tmi-ie-90', 'UE-MONTAJ-9', 9, 10, { opType: 'montaj' })], coz: coz(kart(5, 99, 'UE-ALT-99-P1'), 700),
      girdiler: [{ uretimEmriId: 9, opNo: 10, malzemeler: [{ malzemeId: 700 }] }],
    });
    await hazir(istekler);
    okut('RP:5');
    await teslimiOnayla();
    const pencere = await screen.findByRole('dialog', { name: 'Montaj işini aç' }, { timeout: 10000 });
    expect(within(pencere).getByText(/5 adet alındı/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'UE-MONTAJ-9 işini aç' }));
    expect(await screen.findByText(/Montaj işi açıldı: UE-MONTAJ-9 · UE-ALT-99-P1 5 adet alındı/, {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('montajda parçayı kullanan iş yoksa teslim alınır ve "montaj işi bulunamadı" denir', async () => {
    const istekler = kur({
      paketler: [paket('tmi-ie-90', 'UE-MONTAJ-9', 9, 10, { opType: 'montaj' })], coz: coz(kart(5, 99, 'UE-ALT-99-P1'), 700),
      girdiler: [{ uretimEmriId: 9, opNo: 10, malzemeler: [{ malzemeId: 701 }] }],
    });
    await hazir(istekler);
    okut('RP:5');
    await teslimiOnayla();
    expect(await screen.findByText('UE-ALT-99-P1: 5 adet alındı · montaj işi bulunamadı', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 40000);

  it('teslim alınamazsa iş açılmaz ve neden söylenir (reddedilen)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500), tesAlDurumu: 409 });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('Teslim değişti.'); }, { timeout: 10000 });
    fireEvent.click(within(await teslimKutusu()).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  it('yalnız bu istasyona gelen teslim alınır; başka istasyona giden alınmaz (yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500, [teslim(500, 70, 4), teslim(500, 71, 5)]) });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/teslimler/70/teslim-al')).toBe(true);
    expect(istekler.some((i) => i.yol === '/stok/teslimler/71/teslim-al')).toBe(false);
  }, 40000);

  it('iki teslimden biri düşerse alınan alınmış kalır, iş açılmaz; yeniden okutunca kalan alınır ve iş açılır', async () => {
    let ilkOkutma = true;
    const istekler = kur({
      paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)],
      coz: () => coz(kart(4, 8, 'UE-DENEME-8-P4'), 500, ilkOkutma ? [teslim(500, 70), teslim(500, 72)] : [teslim(500, 72)]),
      tesAlDurumu: (id) => (id === 72 && ilkOkutma ? 409 : undefined),
    });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('Teslim değişti.'); }, { timeout: 10000 });
    fireEvent.click(within(await teslimKutusu()).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(await screen.findByText(/UE-DENEME-8-P4: 5 adet alındı, 1 teslim alınamadı; iş açılmadı\. TS-000072/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
    ilkOkutma = false;
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/teslimler/70/teslim-al')).toHaveLength(1);
    expect(istekler.filter((i) => i.yol === '/stok/teslimler/72/teslim-al')).toHaveLength(2);
  }, 40000);

  it('iki teslim birlikte alınınca iletide toplam miktar söylenir', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500, [teslim(500, 70, 4, '10'), teslim(500, 73, 4, '30')]) });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/40 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => /^\/stok\/teslimler\/(70|73)\/teslim-al$/.test(i.yol))).toHaveLength(2);
  }, 40000);

  // 4703: teslim etiketi (TS) terminalde refakat kartıyla aynı işi yapar.
  const etiket = (eylem: string, ek: Record<string, unknown> = {}, ts: Record<string, unknown> = {}) => ({
    tur: 'teslim', kod: 'TS:70', eylem, guncel: null, adim: { opNo: 20, isEmriId: 80 },
    teslim: { ...teslim(500), uretimEmriId: 8, durum: eylem === 'teslim-al' ? 'yolda' : 'teslim', kaynak: { konumId: 2, kod: 'A-01', ad: null, istasyonId: null }, ...ts }, ...ek,
  });

  it('teslim etiketi yoldaki teslimi alır ve emrin işini kartıyla açar (4703)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: etiket('teslim-al'), baslatmaKarti: { refakatPartisiId: 4, etiket: 'UE-DENEME-8-P4', teslimNo: 'TS-000070' } });
    await hazir(istekler);
    okut('TS:70');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.find((i) => i.yol === '/stok/teslimler/70/teslim-al')?.govde).toEqual({ surum: 1, alinan: '5' });
    await new Promise((r) => setTimeout(r, 500));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
  }, 40000);

  it('alınmış teslim etiketi yalnız işi açar; kartı bulunamazsa teslim numarasıyla açılır (4703)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: etiket('isi-ac') });
    await hazir(istekler);
    okut('TS:70');
    expect(await screen.findByText(/^İş emri açıldı: UE-DENEME-8 · TS-000070/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/teslim-al'))).toBe(false);
  }, 40000);

  it('başka istasyona giden, eski ya da alınamayan teslim etiketi iş açmaz, nedeni söylenir (4703, yasak)', async () => {
    let c = etiket('teslim-al', {}, { hedef: { konumId: 9, kod: 'IST-5', ad: null, istasyonId: 5 } });
    let durum: number | undefined;
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: () => c, tesAlDurumu: () => durum });
    await hazir(istekler);
    okut('TS:70');
    expect(await screen.findByText('TS-000070: yolda, hedef IST-5; orada teslim alınır.', {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/teslim-al'))).toBe(false);
    c = etiket('kapandi');
    okut('TS:70');
    expect(await screen.findByText(/Bu etiket eski \(TS-000070 kapandı\)/, {}, { timeout: 10000 })).toBeTruthy();
    c = etiket('teslim-al'); durum = 409;
    okut('TS:70');
    await teslimiOnayla();
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('Teslim değişti.'); }, { timeout: 10000 });
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  it('teslim yetkisi olmayan kişide teslim etiketi hiçbir şey yazmaz, refakat kartı istenir (4703, yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: etiket('teslim-al'), yetkisiz: true });
    await hazir(istekler);
    okut('TS:70');
    expect(await screen.findByText(/Teslim almaya yetkiniz yok; işi açmak için malzeme kartını okutun/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/teslim-al') || i.yol.endsWith('/kod-coz'))).toBe(false);
  }, 40000);

  // 4706: kâğıdı eskimiş üretim lotunda sunucu lotun kartını döner; terminal kart okutulmuş gibi sürer.
  it('eski etiket lotun kartına çözülünce buraya yoldaki teslim alınır ve iş açılır (4706 H9)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UL-2600004'), 500, [teslim(500, 72)]) });
    await hazir(istekler);
    okut('TS:70');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UL-2600004/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i.yol.endsWith('/teslim-al')).map((i) => i.yol)).toEqual(['/stok/teslimler/72/teslim-al']);
  }, 40000);

  it('eski etiketin lotuyla gelen teslim alınamazsa iş açılmaz (4706 H9, yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UL-2600004'), 500, [teslim(500, 72)]), tesAlDurumu: 409 });
    await hazir(istekler);
    okut('TS:70');
    await teslimiOnayla();
    await waitFor(async () => { expect((await teslimKutusu()).textContent).toContain('Teslim değişti.'); }, { timeout: 10000 });
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  const elde = (id: number, etiketi: string) => ({ id, uretimEmriId: 8, etiket: etiketi, lotNo: 'ORN-LT-1', malzemeKod: null, malzemeAd: null, birim: null, verilen: '5', istasyondaSatirVar: true, sayilan: null, sinir: null });
  it('bağlantı yokken etiketteki lot terminalin kartlarında bulunur, iş açılır ve teslim alınmadığı söylenir (4706 H12)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: {}, cozDurumu: 'yok', kartlar: [elde(4, 'UL-2600004'), elde(5, 'UL-2600005')] });
    await hazir(istekler);
    okut('CM1/TS:70/UE:8/LOT:UL-2600005');
    expect(await screen.findByText(/^İş emri açıldı: UE-DENEME-8 · UL-2600005 · okutulduğunda bağlantı yoktu, teslim alınmadı/, {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.some((i) => i.yol.endsWith('/teslim-al'))).toBe(false);
  }, 40000);

  it('bağlantı yokken lotu listede olmayan etiket iş açmaz (4706 H13, yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: {}, cozDurumu: 'yok', kartlar: [elde(4, 'UL-2600004'), elde(5, 'UL-2600005')] });
    await hazir(istekler);
    okut('CM1/TS:70/UE:8/LOT:UL-2600009');
    expect(await screen.findByText('Etiket çözülemedi; bağlantıyı denetle', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  it('sunucu reddedince terminalin listesine düşülmez, sunucunun iletisi görünür (4706 H14, yasak)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: {}, cozDurumu: 400, kartlar: [elde(4, 'UL-2600004')] });
    await hazir(istekler);
    okut('CM1/TS:70/UE:8/LOT:UL-2600004');
    expect(await screen.findByText(/Malzeme alınmadı; iş Sıradaki'den açılabilir\. ORN kod süresi doldu/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/İş emri açıldı/)).toBeNull();
  }, 40000);

  it('ondalıklı teslimlerin toplamı artıksız yazılır (0,1 + 0,2 = 0,3)', async () => {
    const istekler = kur({ paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20)], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500, [teslim(500, 70, 4, '0.1', 'kg'), teslim(500, 73, 4, '0.2', 'kg')], 'kg') });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/0,3 kg alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('kartın kendi emrinin işi montaj adayı sayılmaz; kendi işi kartla açılır', async () => {
    const istekler = kur({
      paketler: [paket('tmi-ie-80', 'UE-DENEME-8', 8, 20, { opType: 'montaj' })], coz: coz(kart(4, 8, 'UE-DENEME-8-P4'), 500),
      girdiler: [{ uretimEmriId: 8, opNo: 20, malzemeler: [{ malzemeId: 500 }] }],
    });
    await hazir(istekler);
    okut('RP:4');
    await teslimiOnayla();
    expect(await screen.findByText(/5 adet alındı · İş emri açıldı: UE-DENEME-8 · UE-DENEME-8-P4/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Montaj işini aç' })).toBeNull();
  }, 40000);
});

// 4059 a: biten iş vardiya bitene kadar listede kalır; önceki vardiyada biten görünmez, vardiya değişince bu vardiyada biten de kalkar.
// Vardiya tanımsızken vardiya başı gece yarısıdır (anlikVardiya); yalnız tarih sahtedir, zamanlayıcılar gerçek akar.
describe('A1 Üretim Terminali biten işler vardiya sonunda kalkar (4059)', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('önceki vardiyada biten listede yok, bu vardiyada biten var; vardiya değişince o da kalkar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
    const simdi = new Date(); simdi.setHours(10, 0, 0, 0);
    vi.setSystemTime(simdi);
    const gece = new Date(simdi).setHours(0, 0, 0, 0);
    const pk = (id: string, part: string) => ({ ...PAKET, id, no: `IE-${id}`, part });
    const paketler = [pk('pk-4059-dun', 'Dünkü parça'), pk('pk-4059-bugun', 'Bugünkü parça'), pk('pk-4059-acik', 'Açık parça')];
    const sonuc = (id: string, state: string, at: number) => ({ kimlik: id, surum: 1, govde: { id, no: `IE-${id}`, state, good: 20, scrap: 0, meas: {}, pins: [], at } });
    sunucuKur(ISTASYONLU, { belgeler: {
      pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
      results: [sonuc('pk-4059-dun', 'done', gece - 3_600_000), sonuc('pk-4059-bugun', 'done', gece + 3_600_000), sonuc('pk-4059-acik', 'queued', gece - 3_600_000)],
    } });
    arkonAc('/uretim-terminali');
    await ekran();
    // 4637 F: istasyonun işleri İşler penceresinde; pencere açık kalır, liste vardiyayla güncellenir.
    await islerPenceresi();
    const isler = () => document.querySelector('[role="dialog"]')?.textContent ?? '';
    await waitFor(() => { expect(isler()).toContain('Bugünkü parça'); }, { timeout: 10000 });
    expect(isler()).toContain('Açık parça');
    expect(isler()).not.toContain('Dünkü parça');
    // Ertesi gün: yeni vardiya başı; bugün biten de kalkar, açık iş kalır.
    vi.setSystemTime(new Date(simdi).setDate(simdi.getDate() + 1));
    await waitFor(() => { expect(isler()).not.toContain('Bugünkü parça'); }, { timeout: 10000 });
    expect(isler()).toContain('Açık parça');
  }, 40000);
});

// 4696: bütün bildirimler rıhtımdaki Bildirim düğmesinin açtığı listededir; düğmenin sayısı listeyle aynıdır.
const rihtimBildirim = () => within(screen.getByRole('navigation', { name: 'Açılır sekmeler' })).getByRole('button', { name: /^Bildirim/ });
const bildirimSayisi = () => rihtimBildirim().querySelector('em')?.textContent ?? null;
const listedekiler = () => Array.from(document.querySelectorAll('ul[aria-label="İşin bildirimleri"] .tc-ay1-bs-metin')).map((b) => b.textContent ?? '');
const yuzenBildirimler = () => Array.from(document.querySelectorAll('.tc-ay1-yuzen-kart')).map((b) => b.getAttribute('aria-label') ?? '');

// 4051: eylemsiz bilgi görevi ve numune şeridi (numune kalitede) yalnız bildirimlerde, tam bir kez; Şimdi yuvasında çizilmez.
describe('A1 Üretim Terminali bilgi görevleri bildirimlerde (4051)', () => {
  it('numune kalitedeyken "Numune kalitede" listede bir kez ve açıklamasıyla, Şimdi satırı yer tutmaz', async () => {
    // Ayrı kimlik: cihaz aynasındaki öteki testlerin sonucu bu işe karışmasın.
    const pk = { ...PAKET, id: 'pk-deneme-4051', plan: [{ id: 1, nom: 'Ø10', freq: 'İlk parça' }, { id: 2, nom: 'L20', freq: 'İlk parça' }] };
    const sonuc = { id: pk.id, no: pk.no, state: 'running', good: 1, scrap: 0, meas: {}, pins: [], at: Date.now() };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }], results: [{ kimlik: pk.id, surum: 1, govde: sonuc }],
      // Kalitede bekleyen numune isteği: terminal açılırken işin son numunesinden kurar.
      requests: [{ kimlik: 'rq-4051', surum: 1, govde: { id: 'rq-4051', pkgId: pk.id, at: Date.now() - 60_000, status: 'waiting', items: [1, 2] } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    fireEvent.click(rihtimBildirim());
    await waitFor(() => { expect(listedekiler().filter((m) => m.startsWith('Numune kalitede · 2 ölçü'))).toHaveLength(1); }, { timeout: 10000 });
    expect(listedekiler().find((m) => m.startsWith('Numune kalitede'))).toMatch(/· Bekleme .* · üretim devam edebilir$/);
    // Görev bildirime taşınınca söylenecek söz kalmaz; boş satır çizilmez (4696).
    expect(document.querySelector('.tc-ay1-simdi')).toBeNull();
  }, 40000);
});

// 4152, 4696: sayacın çevresindeki uyarılar (numune planı, reddedilen işlem) bildirimlerdedir; sayı rıhtımdaki Bildirim düğmesindedir.
describe('A1 Üretim Terminali uyarılar bildirimlerde (4152, 4696)', () => {
  it('numune planı listede ve sayıda; bilgi olduğu için ekranın üstünde yüzmez, üretim sütununda yok', async () => {
    const pk = { ...PAKET, id: 'pk-deneme-4152', plan: [{ id: 1, nom: 'Ø10', freq: 'İlk parça' }] };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(() => { expect(bildirimSayisi()).not.toBeNull(); }, { timeout: 10000 });
    expect(yuzenBildirimler()).not.toContain('İlk parça · Sırası gelmedi');
    expect(document.querySelector('.tc-ie')?.textContent).not.toContain('Sırası gelmedi');
    fireEvent.click(rihtimBildirim());
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı · / });
    expect(within(p).getByRole('tab', { name: /Bildirimler/ }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => { expect(listedekiler()).toContain('İlk parça · Sırası gelmedi'); }, { timeout: 10000 });
    expect(bildirimSayisi()).toBe(String(listedekiler().length));
  }, 40000);

  it('rıhtımdaki sayı 99\'u aşınca "99+" yazar', async () => {
    const samp = Array.from({ length: 120 }, (_, i) => ({ id: `s${String(i)}`, when: 'every', n: 50 + i, who: ['op'], items: 'all' }));
    const pk = { ...PAKET, id: 'pk-deneme-4696-rozet', plan: [{ id: 1, nom: 'ORN-Ø10', freq: 'İlk parça' }], samp };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    await waitFor(() => { expect(bildirimSayisi()).toBe('99+'); }, { timeout: 10000 });
  }, 40000);

  it('sunucunun reddettiği sayım "1 işlem reddedildi" olarak yüzer ve sayı kırmızı; üretim sütununda çip yok; dokununca liste açılır', async () => {
    const pk = { ...PAKET, id: 'pk-deneme-4152-ret' };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
      kayitEkle: (tur, satirlar) => (tur === 'counts'
        ? { eklenen: 0, reddedilen: satirlar.map((x) => ({ cid: x.cid, ileti: 'ORN hedef aşılıyor.' })) }
        : { eklenen: satirlar.length }) });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    await isiBaslat();
    const arti = await screen.findByRole('button', { name: /İyi \+1/ }, { timeout: 10000 });
    await waitFor(() => { expect((arti as HTMLButtonElement).disabled).toBe(false); }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(arti);
    // Tek kart (4749): önce redin kendi nedeni; kapatılınca bekleyen kaydın bildirimi.
    await waitFor(() => { expect(yuzenBildirimler()).toEqual([expect.stringContaining('ORN hedef aşılıyor.')]); }, { timeout: 15000 });
    await waitFor(() => { expect(screen.getByRole('button', { name: /bildirim daha$/ }).getAttribute('data-durum')).toBe('durdu'); }, { timeout: 15000 });
    fireEvent.click(screen.getByRole('button', { name: 'Bildirimi kapat' }));
    await waitFor(() => { expect(yuzenBildirimler()).toEqual(['1 işlem reddedildi']); }, { timeout: 15000 });
    expect(rihtimBildirim().querySelector('em')?.getAttribute('data-durum')).toBe('durdu');
    expect(document.querySelector('.tc-ie .tc-bk-cip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1 işlem reddedildi' }));
    expect(await screen.findByRole('dialog', { name: 'Bekleyen işlemlerim' })).toBeTruthy();
  }, 40000);
});

// 4215 b: numune planı seçilmemiş Kalite Merkezi paketinde terminal ilk parça dahil numune istemez; bağsız eski pakette sıklıktan türetme sürer.
describe('A1 Üretim Terminali numune planı seçilmemiş iş (4215)', () => {
  const kur = (id: string, ek: Record<string, unknown>) => {
    const pk = { ...PAKET, id, plan: [{ id: 1, nom: 'ORN-Ø10', freq: 'İlk parça' }, { id: 2, nom: 'ORN-L20', freq: 'İlk parça' }], ...ek };
    const sonuc = { id: pk.id, no: pk.no, state: 'running', good: 1, scrap: 0, meas: {}, pins: [], at: Date.now() };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }], results: [{ kimlik: pk.id, surum: 1, govde: sonuc }] } });
    arkonAc('/uretim-terminali');
    return istekler;
  };
  it('bağsız eski pakette ölçü sıklığı ilk parça numunesi ister (karşılaştırma)', async () => {
    kur('pk-deneme-4215-eski', {});
    await ekran();
    fireEvent.click(rihtimBildirim());
    await waitFor(() => { expect(listedekiler()).toContain('İlk parça · Zamanı geldi · 2 ölçü'); }, { timeout: 10000 });
    expect(document.querySelector('.tc-ay1-simdi')?.textContent).toContain('Kaliteye gönder');
  }, 40000);
  const numunePenceresi = async () => {
    await ekran();
    const simdi = await waitFor(() => { const x = document.querySelector<HTMLElement>('.tc-ay1-simdi'); expect(x?.textContent).toContain('Kaliteye gönder'); return x!; }, { timeout: 10000 });
    fireEvent.click(within(simdi).getByRole('button', { name: /Kaliteye gönder/ }));
    await screen.findByRole('dialog', { name: /^Kaliteye numune/ }, { timeout: 10000 });
  };
  const okut = (kod: string) => { for (const c of [...kod, 'Enter']) fireEvent.keyDown(document.body, { key: c }); };
  const numuneYazmalari = (l: Istek[]) => l.filter((i) => i.yontem !== 'GET' && i.yol.startsWith('/arkon/belgeler/requests'));
  it('numune penceresinde bu işin malzeme etiketi numuneyi gönderir (4706 H10)', async () => {
    const istekler = kur('pk-deneme-4706-numune', { tmi: { emirId: 8, opNo: 20 } });
    await numunePenceresi();
    okut('CM1/TS:70/UE:8/OP:20/LOT:UL-2600004');
    await waitFor(() => { expect(numuneYazmalari(istekler)).toHaveLength(1); }, { timeout: 10000 });
    expect(JSON.stringify(numuneYazmalari(istekler)[0]!.govde)).toContain('"gonderim":{"yol":"okutma","kart":"UL-2600004"}');
  }, 40000);
  it('numune penceresinde başka işin ya da emri okunamayan etiket numune göndermez (4706 H10, yasak)', async () => {
    const istekler = kur('pk-deneme-4706-numune-ret', { tmi: { emirId: 8, opNo: 20 } });
    await numunePenceresi();
    okut('CM1/TS:70/UE:9/LOT:UL-2600009');
    expect(await screen.findByText('UL-2600009 bu işin kartı değil; numune gönderilmedi. Bu işin malzeme kartını okutun.', {}, { timeout: 10000 })).toBeTruthy();
    okut('TS:70');
    expect(await screen.findByText('Bu kart bu istasyonun işlerinde yok; numune gönderilmedi.', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: /^Kaliteye numune/ })).toBeTruthy();
    expect(numuneYazmalari(istekler)).toEqual([]);
  }, 40000);
  it('Kalite Merkezi paketinde plan seçilmemişse "Numune zamanı" ve ilk parça bildirimi yok', async () => {
    kur('pk-deneme-4215-km', { malzemeNo: 7, samp: [], rules: { q: { firstPiece: true, who: 'quality' } } });
    await ekran();
    await screen.findByRole('button', { name: /^Aktif iş: / }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    fireEvent.click(rihtimBildirim());
    await screen.findByRole('dialog', { name: /^İş ayrıntısı · / });
    expect(listedekiler().filter((m) => /^Numune zamanı|^İlk parça/.test(m))).toEqual([]);
    expect(document.querySelector('.tc-ay1-simdi')?.textContent ?? '').not.toContain('Kaliteye gönder');
  }, 40000);
});

describe('A1 Üretim Terminali CORE reddi bildirimi', () => {
  const RET = 'Bu işte Deneme Kişi de çalışıyor.';
  const reddet = (durum: string, tmiDurum?: string) => (tur: string, satirlar: Record<string, unknown>[]) => {
    const red = tur === 'events' ? satirlar.filter((r) => r.state === durum) : [];
    return { eklenen: satirlar.length - red.length, reddedilen: red.map((r) => ({ cid: r.cid, ileti: RET, ...(tmiDurum ? { tmiDurum } : {}) })) };
  };
  const hazir = async () => {
    expect(await within(await ekran()).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
  };
  // 4696: iletiler yüzen bildirimdedir; kabuğun köşesinde ayrıca yüzmez.
  const bildirimler = () => [
    ...Array.from(document.querySelectorAll('.tc-ay1-yuzen-kart[data-ileti]')).map((e) => e.getAttribute('aria-label')),
    ...Array.from(document.querySelectorAll('.tc-bildirimler .tc-bildirim-mesaj')).map((p) => p.textContent),
  ];

  it('reddedilen duruşta yalnız ekranın ret iletisi kalır: "kaydedildi" ve köprünün aynı reti gösterilmez', async () => {
    // Telefonda Durdur dokunuşla neden sorar (genişte basılı tutulur).
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    try {
      const nedenler = { kimlik: 'reasons', surum: 1, govde: { v: [{ code: 'D-01', l: 'Malzeme bekleniyor', i: 'truck', cat: 'u' }] } };
      sunucuKur(ISTASYONLU, { ...sunucu([nedenler]), kayitEkle: reddet('stopped', 'running') });
      arkonAc('/uretim-terminali');
      const cubuk = () => screen.getByRole('group', { name: 'İş eylemleri' });
      await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 700));
      fireEvent.click(within(cubuk()).getByRole('button', { name: /İşi Başlat/ }));
      fireEvent.click(await within(cubuk()).findByRole('button', { name: /Durdur/ }, { timeout: 10000 }));
      const pencere = await screen.findByRole('dialog', { name: 'Neden durdu?' });
      const neden = await waitFor(() => { const b = pencere.querySelector<HTMLButtonElement>('.tc-dn-karo:not([data-kilitli])'); expect(b?.disabled).toBe(false); return b; });
      fireEvent.click(neden!);
      await waitFor(() => { expect(bildirimler()).toContain(`CORE kabul etmedi · ${RET}`); }, { timeout: 10000 });
      expect(bildirimler().filter((m) => m?.includes(RET))).toHaveLength(1);
      // 4485: darda ret iletisi önde ve kırmızı (alert); bekleyen işlem kartta değil, üst çubuğun çipinde.
      const kart = document.querySelector('.tc-ay1-yuzen-kart[data-ileti]');
      expect(kart?.getAttribute('role')).toBe('alert');
      expect(kart?.getAttribute('data-durum')).toBe('durdu');
      expect(yuzenBildirimler().filter((m) => /işlem (reddedildi|karar bekliyor|bekliyor)|Kesinleşiyor/.test(m))).toEqual([]);
      expect(bildirimler().some((m) => m?.startsWith('Duruş kaydedildi'))).toBe(false);
    } finally {
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);

  it('reddedilen başlatmada yalnız "İş başlamadı" kalır', async () => {
    sunucuKur(ISTASYONLU, { ...sunucu(), kayitEkle: reddet('running') });
    arkonAc('/uretim-terminali');
    await hazir();
    await isiBaslat();
    await waitFor(() => { expect(bildirimler()).toContain(`İş başlamadı · ${RET}`); }, { timeout: 10000 });
    expect(bildirimler()).toEqual([`İş başlamadı · ${RET}`]);
  }, 40000);
});

// 4485, 4696: işlem iletisi kabuğun köşesinde yüzmez; genişte Geri al tuş sütunundadır ve ayrıca kart açılmaz, telefonda karttadır.
describe('A1 Üretim Terminali işlem iletileri (4485, 4696)', () => {
  it('genişte Başlat iletisi yalnız tuş sütununda ve listede; ikinci kez yüzmez, Düzelt tuşlarıyla aynı yuvadadır', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    await isiBaslat();
    const ileti = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ie .tc-ie-geri'); expect(e).not.toBeNull(); return e!; }, { timeout: 10000 });
    expect(ileti.getAttribute('aria-label')).toMatch(/^Geri al: .+ · IE-DENEME-1$/);
    expect(document.querySelectorAll('.tc-ay1-yuzen-kart[data-ileti]')).toHaveLength(0);
    expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(0);
    fireEvent.click(rihtimBildirim());
    const tablo = await screen.findByRole('list', { name: 'İşin bildirimleri' }, { timeout: 10000 });
    fireEvent.click(within(tablo).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(document.querySelector('.tc-ie .tc-ie-geri')).toBeNull(); }, { timeout: 10000 });
  }, 40000);

  it('telefonda ileti Düzelt satırının yerinde Geri al ile durur; üstte kart, köşede bildirim çıkmaz', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    try {
      const istekler = sunucuKur(ISTASYONLU, sunucu());
      arkonAc('/uretim-terminali');
      const cubuk = () => screen.getByRole('group', { name: 'İş eylemleri' });
      await screen.findByRole('group', { name: 'İş eylemleri' }, { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 700));
      fireEvent.click(within(cubuk()).getByRole('button', { name: /İşi Başlat/ }));
      const serit = await waitFor(() => {
        const e = document.querySelector<HTMLElement>('.tc-ie-sayac .tc-ie-geri');
        expect(e).not.toBeNull();
        return e!;
      }, { timeout: 10000 });
      expect(serit.getAttribute('aria-label')).toMatch(/^Geri al: /);
      // İyi +1 ve sayaç örtülmez: aynı ileti ayrıca yüzen kart olmaz.
      expect(document.querySelector('.tc-ay1-yuzen-kart[data-ileti]')).toBeNull();
      expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim')).toHaveLength(0);
      // Bildirimler sekmesinde ileti "İşlem" satırıdır, Geri al eylemiyle; sekmeye geçince köşeye düşmez.
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Terminal görünümleri' })).getByRole('button', { name: /^Bildirim/ }));
      const tablo = await screen.findByRole('list', { name: 'İşin bildirimleri' }, { timeout: 10000 });
      expect(within(tablo).getByRole('img', { name: 'İşlem' })).toBeTruthy();
      expect(document.querySelectorAll('.tc-bildirimler .tc-bildirim, .tc-ay1-yuzen-kart')).toHaveLength(0);
      // Sekmedeki Geri al işi geri alır: iş yeniden bekleyene döner, satır kalkar.
      fireEvent.click(within(tablo).getByRole('button', { name: 'Geri al' }));
      await waitFor(() => { expect(sonuclar(istekler).at(-1)?.state).toBe('queued'); }, { timeout: 10000 });
    } finally {
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);
});

// 4637 F2 a (D5): genişte son işlemin Geri al'ı tuş sütununda da durur; duraklamış işte sayım tuşlarının yerinde büyük Devam et.
describe('A1 Üretim Terminali tuş sütunu (4637 F2)', () => {
  const sag = () => document.querySelector<HTMLElement>('.tc-ie')!;
  it('Başlat sonrası Geri al tuş sütununda; dokununca iş geri alınır ve ileti kalkar', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(sag().querySelector('.tc-ie-geri')).toBeNull();
    await isiBaslat();
    const ileti = await waitFor(() => { const e = sag().querySelector<HTMLElement>('.tc-ie-geri'); expect(e).not.toBeNull(); return e!; }, { timeout: 10000 });
    fireEvent.click(ileti);
    await waitFor(() => { expect(within(screen.getByRole('group', { name: 'İş durumu' })).getByRole('button', { name: /Başlat/ })).toBeTruthy(); }, { timeout: 10000 });
    expect(sag().querySelector('.tc-ie-geri')).toBeNull();
  }, 40000);

  it('duraklamış işte sayım tuşları yerine büyük Devam et; dokununca iş sürer ve İyi +1 döner', async () => {
    const pk = { ...PAKET, id: 'pk-deneme-4637-devam' };
    const sonuc = { id: pk.id, no: pk.no, state: 'paused', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() };
    const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }], results: [{ kimlik: pk.id, surum: 1, govde: sonuc }] } });
    arkonAc('/uretim-terminali');
    await ekran();
    const devam = await waitFor(() => within(sag()).getByRole('button', { name: 'Devam et' }), { timeout: 10000 });
    expect(within(sag()).queryByRole('button', { name: /İyi \+1/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    fireEvent.click(devam);
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    await waitFor(() => { expect(within(sag()).getByRole('button', { name: /İyi \+1/ })).toBeTruthy(); }, { timeout: 10000 });
    expect(within(sag()).queryByRole('button', { name: 'Devam et' })).toBeNull();
  }, 40000);

  // Test D5: SmartES işinde durum terminalden değişmez (3760); duraklamış olsa da büyük Devam et çıkmaz.
  it('SmartES işi duraklamışken tuş sütununda Devam et yok', async () => {
    const pk = { ...PAKET, id: 'tmi-ie-77', no: 'UE-DENEME-77', tmi: { emirId: 77, isEmriId: 770, sayimKaynagi: 'smartes', uretimKaynagi: 'smartes' } };
    const sonuc = { id: pk.id, no: pk.no, state: 'paused', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }], results: [{ kimlik: pk.id, surum: 1, govde: sonuc }] } });
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /UE-DENEME-77/ })).toBeTruthy();
    await waitFor(() => { expect(screen.getByText(/Bu makinede üretim SmartES’ten gelir/)).toBeTruthy(); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    expect(within(sag()).queryByRole('button', { name: 'Devam et' })).toBeNull();
    expect(sag().querySelector('.tc-ie-buyuk')).toBeNull();
  }, 40000);
});

// 4870: işin bildirimleri Bildirim sekmesindedir, üst çubukta zil yok; sistem bildirimleri aynı görünümden açılır.
describe('A1 Üretim Terminali telefonda bildirim (4870)', () => {
  it('üst şeritte zil yok; Bildirim > Sistem bildirimleri çekmece olayını gönderir', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    const olay = vi.fn();
    window.addEventListener('tc:bildirim-cekmecesi-ac', olay);
    try {
      sunucuKur(ISTASYONLU, sunucu());
      arkonAc('/uretim-terminali');
      const gezinme = within(await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, { timeout: 10000 }));
      expect(document.querySelectorAll('.tc-ay1-kisi-serit-zil')).toHaveLength(0);
      fireEvent.click(gezinme.getByRole('button', { name: /^Bildirim/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sistem bildirimleri' }));
      expect(olay).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('tc:bildirim-cekmecesi-ac', olay);
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);
});

// 4637 D5c, 5114: telefonda sayım alanında yalnız Düzelt kalır; malzeme sayıları iş akışının açtığı görünümdedir.
describe('A1 Üretim Terminali telefonda Düzelt (4637 D5c)', () => {
  it('telefonda Toplu giriş ve Düzelt sayacın altında, malzeme tüpü yok (4696 a)', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
    try {
      const pk = { ...PAKET, id: 'tmi-ie-78', no: 'UE-DENEME-78', tmi: { emirId: 78, isEmriId: 780 } };
      const sonuc = { id: pk.id, no: pk.no, state: 'running', good: 3, scrap: 0, meas: {}, pins: [], at: Date.now() };
      sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: pk.id, surum: 1, govde: pk }], results: [{ kimlik: pk.id, surum: 1, govde: sonuc }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
      arkonAc('/uretim-terminali');
      const grup = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ie-seyrek'); expect(e).not.toBeNull(); return e!; }, { timeout: 10000 });
      expect(within(grup).getByRole('button', { name: /Toplu giriş/ })).toBeTruthy();
      expect(await screen.findByRole('navigation', { name: 'İşin adımları: UE-DENEME-78' })).toBeTruthy();
      expect(document.querySelector('.tc-sp-tup')).toBeNull();
      expect(document.querySelector('.tc-ie-sayac')!.compareDocumentPosition(grup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
    }
  }, 40000);
});

describe('A1 Üretim Terminali vardiya hedefi (4637)', () => {
  it('bekleyen işte hedef satırı yok; iş başlayınca sayının üstünde hedef satırı (vardiya yoksa nedeni) çıkar', async () => {
    sunucuKur(ISTASYONLU, sunucu());
    arkonAc('/uretim-terminali');
    expect(await within(await ekran()).findByRole('heading', { name: /IE-DENEME-1/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(document.querySelector('.tc-ie-not')).toBeNull();
    await isiBaslat();
    const satir = await waitFor(() => { const e = document.querySelector<HTMLElement>('.tc-ie-sayac .tc-ie-not'); expect(e).not.toBeNull(); return e!; }, { timeout: 10000 });
    expect(satir.textContent).toMatch(/^(Vardiya hedefi \d+ \/ \d+|Vardiya dışında hedef verilmez|Çevrim süresi yok)/);
  }, 40000);
});

// 3703: depo istasyonunda adım "Mal kabul (giriş)" modundaysa Kabul +1 sayar, Bitir "Kabulü yaz" penceresini açar; ara stokta Stok'a kayıt yazılmaz.
describe('A1 Üretim Terminali mal kabul adımı (3703)', () => {
  const kabulIsi = (hedef: number, kimlik = 97, ortak = false, fasonDonusu?: boolean) => {
    const tmi = { ...PAKET, id: `tmi-ie-${String(kimlik)}`, no: `UE-DENEME-${String(kimlik)}`, opType: 'depo', st: { mode: 'receive' }, target: hedef, malzemeNo: 305, tmi: { emirId: kimlik, isEmriId: kimlik, ...(fasonDonusu === undefined ? {} : { fasonDonusu }) } };
    const deneme = { ...ISTASYONLU, kullanici: { ...ISTASYONLU.kullanici, islemler: [...ISTASYONLU.kullanici.islemler, 'stok.giris'] } } as Deneme;
    const istekler = sunucuKur(deneme, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const a = String(adres);
      if (a.endsWith('/oturum/cihaz')) return new Response(JSON.stringify(ortak ? { ortak: true, id: 1, ad: 'Deneme tableti', profil: 'istasyon' } : { ortak: false }), { status: 200 });
      if (new RegExp(`/uretim-emirleri/${String(kimlik)}$`).test(a)) return new Response(JSON.stringify({ adimlar: [] }), { status: 200 });
      if (a.endsWith('/stok/acik-siparis-satirlari')) return new Response(JSON.stringify({ satirlar: [] }), { status: 200 });
      if (a.includes('/stok/konumlar')) return new Response(JSON.stringify({ satirlar: [] }), { status: 200 });
      if (a.endsWith('/stok/mal-kabul') && istek?.method === 'POST') {
        istekler.push({ yontem: 'POST', yol: '/stok/mal-kabul', govde: JSON.parse(String(istek.body)) });
        return new Response(JSON.stringify({ belge: { id: 9, no: 'MK-000009', tur: 'diger', irsaliyeNo: null, zaman: '2026-11-25T10:00:00+03:00', kisiAd: 'D', satirSayisi: 1, farkSayisi: 0, duzeltilenId: null, duzeltenId: null }, hareketIdler: [1] }), { status: 200 });
      }
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    return istekler;
  };
  const kartlaBaslat = async () => {
    const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
    fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  };
  const baslat = async () => {
    await ekran();
    const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
    await waitFor(() => { expect(grup().getByRole('button', { name: /Başlat/ })).toBeTruthy(); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    await kartlaBaslat();
    return grup;
  };

  it('Kabul +1 hedefte durur ve nedenini yazar; Bitir Kabulü yaz penceresini açar, ara stokta Stok kaydı yazılmaz ve iş biter', async () => {
    const istekler = kabulIsi(2);
    const grup = await baslat();
    const arti = await screen.findByRole('button', { name: 'Kabul +1' }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(arti);
    expect((await screen.findAllByRole('button', { name: /^Geri al: Kabul \+1 · 1/ })).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Toplanan \+1/)).toBeNull();
    fireEvent.click(arti);
    await waitFor(() => { expect(yuzenBildirimler().some((m) => /Hedef 2 adet; fazlası kabul edilmez/.test(m))).toBe(true); }, { timeout: 10000 });
    const bitir = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    const p = await screen.findByRole('dialog', { name: 'Kabulü yaz' }, { timeout: 10000 });
    // Bitir onaydan önce işi kapatmaz.
    expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(false);
    fireEvent.click(await within(p).findByRole('button', { name: 'Kabulü onayla' }, { timeout: 10000 }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(true); }, { timeout: 10000 });
    expect(istekler.some((i) => i.yol === '/stok/mal-kabul')).toBe(false);
  }, 60000);

  it('fason dönüşünde gönderilmemiş sayım varken kabul yazılmaz; sayım gidince pencere kabule döner (4754)', async () => {
    kabulIsi(2, 99, false, true);
    const grup = await baslat();
    const asil = globalThis.fetch;
    let kopuk = true;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (kopuk && String(adres).includes('/arkon/kayitlar/counts/ekle')) throw new TypeError('Failed to fetch');
      return asil(adres, istek);
    });
    await screen.findByRole('button', { name: 'Kabul +1' }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul +1' }));
    const bitir = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    const p = await screen.findByRole('dialog', { name: 'Kabulü yaz' }, { timeout: 10000 });
    expect(await within(p).findByText(/Son sayım henüz gönderilmedi/, undefined, { timeout: 10000 })).toBeTruthy();
    kopuk = false;
    await waitFor(() => { expect(within(p).queryByText(/Son sayım henüz gönderilmedi/)).toBeNull(); }, { timeout: 15000 });
    expect(within(p).getByText(/fason dönüş satırı bulunamadı/)).toBeTruthy();
  }, 60000);

  it('eksik adette kayıt yazılır ama iş açık kalır; sayaç sıfırlanmaz', async () => {
    const istekler = kabulIsi(5, 98);
    const grup = await baslat();
    const arti = await screen.findByRole('button', { name: 'Kabul +1' }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(arti);
    fireEvent.click(arti);
    const bitir = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(bitir);
    fireEvent.click(bitir);
    const p = await screen.findByRole('dialog', { name: 'Kabulü yaz' }, { timeout: 10000 });
    expect(await within(p).findByText(/Yarım kabul/, undefined, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(await within(p).findByRole('button', { name: 'Kabulü onayla' }, { timeout: 10000 }));
    expect(await screen.findByText(/Kabul edilen: 2 adet/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(olaylar(istekler).some((e) => e.state === 'done')).toBe(false);
  }, 60000);
});

// 3719: iş yüklenirken (istasyonun "iş yok" yer tutucusu varken) seçilen sekme, iş gelince varsayılana sıfırlanmaz.
describe('A1 Üretim Terminali sekme yarışı (3719)', () => {
  it('iş gelmeden seçilen sekme iş yüklenince seçili kalır', async () => {
    const tmi = { ...PAKET, id: 'tmi-ie-301', no: 'UE-DENEME-301', tmi: { emirId: 301, isEmriId: 301 } };
    sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    let ac!: () => void;
    const kapi = new Promise<void>((r) => { ac = r; });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/arkon/belgeler/pkgs') && (istek?.method ?? 'GET') === 'GET') await kapi;
      return asil(adres, istek);
    });
    arkonAc('/uretim-terminali');
    // 3883 madde 1: genişte Adımlar sekmesi yok; aynı kural Talimatlar sekmesinde ölçülür.
    await acilirAc(/^Talimatlar/);
    const adimlar = await screen.findByRole('tab', { name: /^Talimatlar/ }, { timeout: 10000 });
    fireEvent.click(adimlar);
    await waitFor(() => { expect(adimlar.getAttribute('aria-selected')).toBe('true'); });
    ac();
    expect((await screen.findAllByText(/UE-DENEME-301/, {}, { timeout: 10000 })).length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByRole('tab', { name: /^Talimatlar/ }).getAttribute('aria-selected')).toBe('true');
  });
});

// 4320 D4: terminalde Talimatlar'ın üstünde önceki üretimden notlar; önizleme (salt okunur terminal) şeridi çizmez, okumaz, onay yazamaz.
describe('4320 D4 önceki üretimden notlar şeridi', () => {
  const SERIT = { malzemeNo: 12, bilgiSayisi: 0, onaylayabilir: true, uygulanmali: [{
    id: 2, malzemeNo: 12, emirId: 40, emirNo: 'UE-DENEME-40', opNo: 10, kategori: 'fikstur', metin: 'ORN pabucu sık.', etki: 'uygulanmali',
    revizyonKodu: null, yazan: 'Deneme Yazar', zaman: '2026-12-01T08:00:00.000Z', kaldirabilir: false, onay: null,
  }] };
  const kur = (kisi: Deneme, yol: string) => {
    const tmi = { ...PAKET, id: 'tmi-ie-98', no: 'UE-DENEME-98', tmi: { emirId: 98, isEmriId: 980 } };
    sunucuKur(kisi, { belgeler: { pkgs: [{ kimlik: tmi.id, surum: 1, govde: tmi }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const asil = globalThis.fetch;
    const seritIstekleri: string[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).includes('/ders-')) { seritIstekleri.push(String(adres)); return new Response(JSON.stringify(SERIT), { status: 200 }); }
      if (String(adres).includes('/adimli-emirler/98/hazirlik')) return new Response(JSON.stringify({ maddeler: [], muafiyetler: [], isEmirleri: [] }), { status: 200 });
      if (/\/uretim-emirleri\/98(\?isEmriId=\d+)?$/.test(String(adres))) return new Response(JSON.stringify({ adimlar: [] }), { status: 200 });
      return asil(adres, istek);
    });
    arkonAc(yol);
    return seritIstekleri;
  };

  it('terminalde Hazırlık adımında işin adımına ait şerit ve Okudum düğmesi çizilir', async () => {
    const seritIstekleri = kur(ISTASYONLU, '/uretim-terminali');
    await ekran();
    await hazirlikAc();
    const serit = await screen.findByRole('region', { name: 'Önceki üretimden notlar' }, { timeout: 10000 });
    expect(within(serit).getByRole('button', { name: 'Okudum, uygulanacak' })).toBeTruthy();
    expect(seritIstekleri.some((a) => a.endsWith('/uretim-emirleri/98/is-emirleri/980/ders-seridi'))).toBe(true);
  }, 40000);

  it('önizlemede şerit çizilmez, şerit okunmaz ve onay yazılamaz', async () => {
    const seritIstekleri = kur(YONETICI, '/arkon/onizle/tmi-ie-98');
    await ekran();
    await acilirAc(/^Talimatlar/);
    await waitFor(() => { expect(screen.getByRole('tab', { name: /^Talimatlar/ }).getAttribute('aria-selected')).toBe('true'); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 700));
    // Talimatı olmayan işte açılacak tam sayfa da yoktur.
    expect(screen.queryByRole('button', { name: 'Tam sayfa' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Önceki üretimden notlar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Okudum, uygulanacak' })).toBeNull();
    expect(seritIstekleri).toEqual([]);
  }, 40000);
});

describe("4704: kart ekranından gelen iş emri (`?is=`)", () => {
  // Aynı emrin bu istasyonda iki açık adımı; terminal kendiliğinden ilkini seçerdi.
  const kur = () => {
    const paket = (isEmriId: number, no: string) => ({ ...PAKET, id: `tmi-ie-${String(isEmriId)}`, no, tmi: { emirId: 98, isEmriId } });
    const [ilk, ikinci] = [paket(981, 'UE-DENEME-981'), paket(982, 'UE-DENEME-982')];
    return sunucuKur(ISTASYONLU, { belgeler: { pkgs: [ilk, ikinci].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  };
  const baslatmalar = (istekler: Istek[]) => olaylar(istekler).filter((e) => e.state === 'running');

  it('düğmede yazan ikinci adım açılır, ilki değil; iş başlatılmaz', async () => {
    const istekler = kur();
    arkonAc('/uretim-terminali?emir=98&is=982');
    expect(await screen.findByRole('heading', { name: /UE-DENEME-982/ }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 300); });
    expect(screen.queryByRole('heading', { name: /UE-DENEME-981/ })).toBeNull();
    expect(baslatmalar(istekler)).toEqual([]);
  }, 40000);

  it('kartla gelen istek de adımı seçer ve kartı söyler', async () => {
    kur();
    arkonAc('/uretim-terminali?emir=98&is=982&kart=4');
    expect(await screen.findByText(/İş emri açıldı: UE-DENEME-982/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /UE-DENEME-982/ })).toBeTruthy();
  }, 40000);

  it('iş burada açık değilse emrin başka adımı açılmaz, söylenir', async () => {
    kur();
    arkonAc('/uretim-terminali?emir=98&is=999');
    expect(await screen.findByText('Bu iş listede bulunamadı; ekranı yenileyin.', {}, { timeout: 10000 })).toBeTruthy();
  }, 40000);
});
