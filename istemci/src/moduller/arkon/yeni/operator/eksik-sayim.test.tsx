import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { BitisEksigi } from '../../../../../../arkon/web/src/data/bitis-eksigi.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 5479: sonraki operasyonun aldığı parça bu operasyonda sayılmadıysa bitirmeden önce sorulur. Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const SECENEKLER = ['durdur', 'sor', 'gec'].map((deger) => ({ deger, etiket: deger }));
const EKSIK: BitisEksigi = { adet: 2, opNo: 20, sonrakinde: 10, burada: 8 };
type Kip = 'durdur' | 'sor' | 'gec';
type Cevap = { durum?: number; govde: unknown };
interface Sayarak { sayim: Record<string, unknown>; bitis: Record<string, unknown>; adet: number }

interface Kurulum { no: number; hedef?: number; iyi?: number; kip?: Kip; eksik?: BitisEksigi | null; soru?: Cevap | 'asili'; evet?: Cevap[]; sayimGecikmesi?: number }
function kur({ no, hedef = 10, iyi = 8, kip = 'gec', eksik = EKSIK, soru, evet = [], sayimGecikmesi = 0 }: Kurulum) {
  const id = `tmi-ie-${String(no)}`, emirNo = `UE-DENEME-${String(no)}`;
  const h = { sorulan: [] as string[], evetler: [] as Sayarak[], gecisler: [] as Record<string, unknown>[], sira: [] as string[] };
  const paket = {
    id, no: emirNo, opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
    target: hedef, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
    status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: no, isEmriId: no, opNo: 10, saglam: iyi, hatali: 0 },
  };
  const istekler: Istek[] = sunucuKur(ISTASYONLU, {
    belgeler: {
      pkgs: [{ kimlik: id, surum: 1, govde: paket }],
      results: [{ kimlik: id, surum: 1, govde: { id, no: emirNo, state: 'running', good: iyi, scrap: 0, meas: {}, pins: [], at: 1 } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
    },
    kayitEkle: (tur, satirlar) => { h.sira.push(tur); return { eklenen: satirlar.length }; },
  });
  const cevap = ({ govde, durum = 200 }: Cevap) => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const url = new URL(String(adres), 'http://tmi.yerel'), yol = url.pathname.replace(/^\/api/, '');
    if (yol === '/uretim-emirleri/terminal-kurallari') {
      const ayar = { anahtar: 'uretim-emirleri.terminal-eksik-bitirme', tur: 'secim', deger: kip, baslik: 'B', aciklama: 'A', secenekler: SECENEKLER };
      return cevap({ govde: { ayarlar: [{ ayar, guncelleyen: null, zaman: null }], maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 } });
    }
    if (yol === '/arkon/bitis-eksigi') {
      h.sorulan.push(url.search);
      h.sira.push('soru');
      if (soru === 'asili') return new Promise<Response>(() => {});
      return cevap(soru ?? { govde: { eksik } });
    }
    if (yol === '/arkon/sayarak-bitir') {
      h.evetler.push(JSON.parse(String(istek?.body)) as Sayarak);
      return cevap(evet[h.evetler.length - 1] ?? { govde: { sonuc: 'yazildi', uyari: null } });
    }
    if (yol === `/uretim-emirleri/${String(no)}/terminal-gecis`) { h.gecisler.push(JSON.parse(String(istek?.body)) as Record<string, unknown>); return cevap({ govde: { kayitId: 1 } }); }
    if (sayimGecikmesi > 0 && yol === '/arkon/kayitlar/counts/ekle') await bekle(sayimGecikmesi);
    return asil(adres, istek);
  });
  const satirlar = (tur: string) => istekler.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`).flatMap((i) => (i.govde as { satirlar?: Record<string, unknown>[] }).satirlar ?? []);
  return Object.assign(h, {
    bitisler: () => satirlar('events').filter((s) => s.state === 'done'),
    sayimlar: () => satirlar('counts'),
    ac: async () => {
      arkonAc('/uretim-terminali');
      expect(await screen.findByRole('heading', { name: new RegExp(`${emirNo}\\b`) }, { timeout: 30000 })).toBeTruthy();
      await waitFor(() => { expect(document.querySelector('.tc-ie-sayi > b')?.textContent).toBe(String(iyi)); }, { timeout: 10000 });
    },
  });
}
const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
async function bitir(): Promise<void> {
  await waitFor(() => { expect(document.querySelector('.tc-ie-ana > :not([data-kilitli], :disabled)')).not.toBeNull(); }, { timeout: 5000 });
  const b = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
  fireEvent.click(b);
  fireEvent.click(b);
}
const soruPenceresi = async (n = 2) => within(await screen.findByRole('dialog', { name: `${String(n)} parça burada sayılmadı` }, { timeout: 10000 }));
const soruYok = () => { expect(screen.queryByRole('dialog', { name: /burada sayılmadı/ })).toBeNull(); };
const tamamlandi = async (ms = 10000) => { expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: ms })).toBeTruthy(); };
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('5479 bitirmeden önce sayılmamış parça sorusu', () => {
  it('"Evet" eksik adedi ve bitişi tek istekte yollar; ekran kendi sayımını ve bitişini ayrıca yazmaz', async () => {
    const h = kur({ no: 601 });
    await h.ac();
    await bitir();
    const p = await soruPenceresi();
    expect(h.sorulan).toHaveLength(1);
    expect(h.sorulan[0]).toContain('tmi-ie-601');
    const ozet = Array.from(document.querySelectorAll('.tc-ay1-bitir-ozet > div')).map((d) => `${d.querySelector('dt')?.textContent ?? ''} ${d.querySelector('dd')?.textContent ?? ''}`);
    expect(ozet).toEqual(['Burada iyi 8', 'OP 20 işlenen 10', 'Eksik 2']);
    const evet = p.getByRole('button', { name: 'Evet, 2 say ve bitir' });
    fireEvent.click(evet);
    fireEvent.click(evet);
    await tamamlandi();
    await bekle(800);
    expect(h.evetler).toHaveLength(1);
    const [istek] = h.evetler;
    expect(istek).toMatchObject({ adet: 2, sayim: { kind: 'good', delta: 2, pkgId: 'tmi-ie-601' }, bitis: { state: 'done', pkgId: 'tmi-ie-601' } });
    expect(istek?.sayim.cid).not.toBe(istek?.bitis.cid);
    expect(h.sayimlar()).toEqual([]);
    expect(h.bitisler()).toEqual([]);
    expect(h.gecisler).toEqual([]);
    expect(document.querySelector('.tc-ie-sayi > b')?.textContent).toBe('10');
  }, 60000);

  it('"Hayır" her ayarda gerekçe ister, gerekçe yazılınca eklemeden bitirir', async () => {
    const h = kur({ no: 602, kip: 'gec' });
    await h.ac();
    await bitir();
    fireEvent.click((await soruPenceresi()).getByRole('button', { name: 'Hayır, eklemeden bitir' }));
    const g = within(await screen.findByRole('dialog', { name: 'Eklemeden bitir' }));
    fireEvent.change(g.getByLabelText(/Gerekçe/), { target: { value: 'ORN parça ayrı yerde' } });
    fireEvent.click(g.getByRole('button', { name: /işi bitir/i }));
    await tamamlandi();
    expect(h.gecisler).toEqual([expect.objectContaining({ isEmriId: 602, kural: 'eksik-bitirme', eylem: 'bitir', gerekce: 'ORN parça ayrı yerde', eklenmedi: true })]);
    await waitFor(() => { expect(h.bitisler()).toHaveLength(1); }, { timeout: 5000 });
    expect(h.evetler).toEqual([]);
    expect(h.sayimlar()).toEqual([]);
  }, 60000);

  it('"Vazgeç" hiçbir şey yazmaz, iş çalışır kalır', async () => {
    const h = kur({ no: 603 });
    await h.ac();
    await bitir();
    fireEvent.click((await soruPenceresi()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(soruYok);
    await bekle(500);
    expect([h.evetler, h.gecisler, h.bitisler(), h.sayimlar()]).toEqual([[], [], [], []]);
    expect(grup().getByRole('button', { name: /[Bb]itir/ })).toBeTruthy();
  }, 60000);

  it('Durdurur: "Hayır" yoktur, eksik eklenince hedef dolar ve biter', async () => {
    const h = kur({ no: 604, kip: 'durdur' });
    await h.ac();
    await bitir();
    const p = await soruPenceresi();
    expect(p.queryByRole('button', { name: /Hayır/ })).toBeNull();
    expect(p.getByText(/^Geçmediyse iş bitirilemez/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    await tamamlandi();
    expect(h.evetler).toHaveLength(1);
  }, 60000);

  it('Durdurur: eklenince de hedefe varılmıyorsa sorulmaz, bugünkü engel çıkar', async () => {
    const h = kur({ no: 605, kip: 'durdur', hedef: 20 });
    await h.ac();
    await bitir();
    expect((await screen.findAllByText(/ayar gereği bitirilemez/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    soruYok();
    expect([h.evetler, h.bitisler()]).toEqual([[], []]);
  }, 60000);

  it('Gerekçeyle geç: eklenince hedefe kalan varsa "Evet" gerekçe ister, sonra sayıp bitirir', async () => {
    const h = kur({ no: 606, kip: 'sor', hedef: 20 });
    await h.ac();
    await bitir();
    fireEvent.click((await soruPenceresi()).getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    const g = within(await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }));
    expect(h.evetler).toEqual([]);
    fireEvent.change(g.getByLabelText(/Gerekçe/), { target: { value: 'ORN malzeme bitti' } });
    fireEvent.click(g.getByRole('button', { name: /2 say ve bitir/ }));
    await tamamlandi();
    expect(h.gecisler).toHaveLength(1);
    expect(h.gecisler[0]).not.toHaveProperty('eklenmedi');
    expect(h.evetler).toHaveLength(1);
  }, 60000);

  it('sayılar bu arada değiştiyse yeni adetle yeniden sorar, yeni kimlikle yollar', async () => {
    const h = kur({ no: 607, evet: [{ govde: { sonuc: 'degisti', eksik: { adet: 1, opNo: 20, sonrakinde: 10, burada: 9 } } }] });
    await h.ac();
    await bitir();
    fireEvent.click((await soruPenceresi()).getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    const p = await soruPenceresi(1);
    expect(p.getByText(/Hiçbir şey yazılmadı/)).toBeTruthy();
    expect(h.bitisler()).toEqual([]);
    fireEvent.click(p.getByRole('button', { name: 'Evet, 1 say ve bitir' }));
    await tamamlandi();
    expect(h.evetler.map((e) => e.adet)).toEqual([2, 1]);
    expect(h.evetler[1]?.sayim.cid).not.toBe(h.evetler[0]?.sayim.cid);
  }, 60000);

  it('eksik bu arada sayıldıysa pencere kapanır, iş bitmez', async () => {
    const h = kur({ no: 608, evet: [{ govde: { sonuc: 'degisti', eksik: null } }] });
    await h.ac();
    await bitir();
    fireEvent.click((await soruPenceresi()).getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    await waitFor(soruYok, { timeout: 5000 });
    await bekle(500);
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    expect(h.bitisler()).toEqual([]);
  }, 60000);

  it('yazılamayan "Evet" pencereyi açık tutar; yeniden basınca aynı kimliklerle gider', async () => {
    const h = kur({ no: 609, evet: [{ durum: 500, govde: { hata: { kod: 'IC_HATA', mesaj: 'ORN yazılamadı' } } }] });
    await h.ac();
    await bitir();
    const p = await soruPenceresi();
    fireEvent.click(p.getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    expect(await p.findByText('Bitirilmedi', undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Evet, 2 say ve bitir' }));
    await tamamlandi();
    expect(h.evetler).toHaveLength(2);
    expect([h.evetler[1]?.sayim.cid, h.evetler[1]?.bitis.cid]).toEqual([h.evetler[0]?.sayim.cid, h.evetler[0]?.bitis.cid]);
    expect(h.bitisler()).toEqual([]);
  }, 60000);

  it.each([
    ['eksik yoksa', 610, { eksik: null }],
    ['okunamazsa', 611, { soru: { durum: 500, govde: { hata: { kod: 'IC_HATA', mesaj: 'x' } } } }],
    ['cevap gelmezse', 612, { soru: 'asili' as const }],
  ])('%s sorulmadan bugünkü gibi biter', async (_ad, no, ek) => {
    const h = kur({ no, ...ek });
    await h.ac();
    await bitir();
    await tamamlandi(15000);
    soruYok();
    expect(h.sorulan).toHaveLength(1);
    expect(h.evetler).toEqual([]);
    await waitFor(() => { expect(h.bitisler()).toHaveLength(1); }, { timeout: 5000 });
  }, 60000);

  it('bekleyen sayım önce gönderilir, eksik sonra sorulur', async () => {
    const h = kur({ no: 613, iyi: 7, sayimGecikmesi: 1500 });
    await h.ac();
    const arti = await waitFor(() => { const b = screen.getByRole('button', { name: /^İyi \+1$/ }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 });
    fireEvent.click(arti);
    await waitFor(() => { expect(document.querySelector('.tc-ie-sayi > b')?.textContent).toBe('8'); }, { timeout: 5000 });
    await bitir();
    // Beklenirken ekran neyi beklediğini söyler.
    await screen.findByText('Sonraki operasyonun aldığı adede bakılıyor', {}, { timeout: 1400 });
    await soruPenceresi();
    expect(h.sira.indexOf('counts')).toBeGreaterThanOrEqual(0);
    expect(h.sira.indexOf('counts')).toBeLessThan(h.sira.indexOf('soru'));
  }, 60000);
});
