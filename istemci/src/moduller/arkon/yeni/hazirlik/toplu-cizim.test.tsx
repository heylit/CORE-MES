import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';
import type { Pkg } from './tipler.ts';
import { GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';

// 4526: dosyasız CORE paketine malzemenin yayındaki çizimi toplu gönderimde de konur. Belge, bayt ve adlar uydurmadır (ORN-).
// Çizim işleme (PDF sayfası, 3B model) sahtedir: kaç kez işlendiği sayılır (aynı dosyalı paketler bir kez işlenir).
const cizim = vi.hoisted(() => ({
  // Gerçek işleyici gibi kaydı terminalin aradığı anahtarla döner.
  pdf: vi.fn(async (b: Uint8Array, sayfa: number, cfg: unknown) => {
    const [m, p] = await Promise.all([import('../../../../ortak/cizim/model.ts'), import('../../../../ortak/cizim/pdf-hazir.ts')]);
    return { [p.pdfKaydiAnahtari(await m.dosyaOzeti(b), sayfa, cfg as never)]: { w: 1, h: 1, png: {} } };
  }),
  model: vi.fn(async () => ({ kind: 'STEP', fa: 2, V: { islendi: true }, D: { svg: '<g></g>', w: 1, h: 1, balloons: [] } })),
}));
vi.mock('../../../../ortak/cizim/pdf-hazir.ts', async (asil) => ({ ...(await asil<object>()), pdfHazirla: cizim.pdf }));
vi.mock('../../../../ortak/cizim/model.ts', async (asil) => ({ ...(await asil<object>()), modelIsle: cizim.model }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); cizim.pdf.mockClear(); cizim.model.mockClear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const PLAN = [{ id: 1, nom: '10', lsl: 9.9, usl: 10.1, freq: 'İlk parça', crit: true, kmBalon: 71 }];
const paket = (id: string, no: string, opNo: number, isEmriId: number, ek: Partial<Pkg> = {}): Pkg => ({
  id, no, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'B', op: `Op ${String(opNo)}`, machine: 'ORN-IST', target: 40, cycle: 30,
  due: '', priority: 'normal', material: '', note: '', files: [], primary: 'r.pdf', plan: PLAN, steps: [{ id: 's1', t: 'Bağla', d: '', r: false }],
  status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN', malzemeNo: 7, tmi: { emirId: 7, isEmriId, opNo }, ...ek,
} as Pkg);
function kur(d: Deneme, paketler: Pkg[], belgeler: { kimlik: string; surum: number; govde: unknown }[] = [], kv: { kimlik: string; surum: number; govde: unknown }[] = [], etki?: 'durdur' | 'sor' | 'gec') {
  belgeler.push(...paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p as unknown })));
  const istekler = sunucuKur(d, {
    belgeler: {
      pkgs: belgeler,
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...kv],
    },
    uclar: {
      'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] },
      ...(etki ? { 'GET /arkon/gonderme-kurallari': { etkiler: Object.fromEntries(GONDERME_MADDELERI.map((m) => [m, etki])) } } : {}),
    },
  });
  arkonAc('/arkon/hazirlik');
  return istekler;
}
const yazim = (l: Istek[], id: string) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
// Liste paketler okunmadan da çizilir: ilk paket satırı gelene kadar beklenir.
const tablo = async () => {
  const t = await screen.findByRole('table', { name: 'Hazırlık listesi' }, { timeout: 10000 });
  await waitFor(() => { expect(t.querySelector('[data-satir^="p:"]')).not.toBeNull(); }, { timeout: 10000 });
  // 4487: Seç sütunu toplu seçimde açılır.
  fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
  return t;
};

const ONERI = [{ belgeId: 41, ad: 'ORN resim', tip: 'pdf' as const }, { belgeId: 42, ad: 'ORN model', tip: 'model' as const }];
const cizimsiz = (id: string, opNo: number, isEmriId: number) => paket(id, 'ORN-UE-C', opNo, isEmriId, { from: 'tmi', files: [], primary: null, kmResim: { id: 9, surum: 1 }, malzemeCizimleri: ONERI });
function merkezSahte(hata: boolean) {
  const alinan: number[] = [];
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
    const belge = /^\/arkon\/cizim-merkezi\/belgeler\/(\d+)\/ekle$/.exec(yol);
    if (belge) {
      const id = Number(belge[1]);
      alinan.push(id);
      if (hata) return new Response(JSON.stringify({ hata: 'ORN' }), { status: 500, headers: { 'content-type': 'application/json' } });
      const ozet = String(id).repeat(32).slice(0, 64), ad = id === 41 ? 'orn-resim.pdf' : 'orn-model.step';
      return new Response(JSON.stringify({ ozet, boyut: 3, kayit: { kind: id === 41 ? 'pdf' : 'model', name: ad, merkez: id, merkezOzet: ozet } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (/^\/arkon\/dosyalar\/\d+$/.test(yol)) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    return asil(adres, ayar);
  }));
  return alinan;
}

describe('4526 toplu gönderimde malzeme çizimi', () => {
  it('dosyasız üç paket PDF ve modelle gider, birincil dosya PDF; aynı belge bir kez alınır', async () => {
    const l = [cizimsiz('tmi-ie-C1', 10, 61), cizimsiz('tmi-ie-C2', 20, 62), cizimsiz('tmi-ie-C3', 30, 63)];
    const istekler = kur(YONETICI, l, [], [], 'durdur');
    const alinan = merkezSahte(false);
    const t = await tablo();
    // Hazırlık ilk paketi açar ve çizimini kendisi alıp kaydeder (karar 732 a); toplu seçim o kayıttan sonra yapılır.
    await waitFor(() => { expect(l.some((x) => yazim(istekler, x.id).some((y) => y.files.length === 2))).toBe(true); }, { timeout: 10000 });
    await new Promise((r) => { setTimeout(r, 500); });
    fireEvent.click(within(t).getByRole('checkbox', { name: 'ORN-UE-C işlerinin hepsini seç' }));
    fireEvent.click(screen.getByRole('button', { name: '3 işi gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 3 iş seçildi' });
    // "Teknik resim" Durdurur'dayken de paket gönderilebilir: pencere çizimin gönderimde ekleneceğini söyler.
    expect(within(p).queryByRole('region', { name: 'Gönderilemez' })).toBeNull();
    // Açılan paketin çizimi zaten kondu; öteki ikisi gönderimde alınacak.
    expect(within(p).getAllByText(/Çizim malzemeden eklenecek/)).toHaveLength(2);
    fireEvent.click(within(p).getByRole('button', { name: '3 işi gönder' }));
    expect(await screen.findByText(/3 iş terminale gönderildi/, undefined, { timeout: 20000 })).toBeTruthy();
    for (const x of l) {
      const yayin = yazim(istekler, x.id).find((y) => y.status === 'published');
      expect(yayin?.files.map((f) => f.merkez)).toEqual([41, 42]);
      expect(yayin?.primary).toBe('orn-resim.pdf');
      expect(yayin?.plan).toHaveLength(1);
      expect(yayin?.malzemeCizimleri).toBeUndefined();
    }
    // Hazırlık ilk paketi açınca kendi alımını yapar; toplu gönderim her belgeyi bir kez daha alır, paket başına değil.
    expect(alinan.filter((x) => x === 41).length).toBeLessThanOrEqual(2);
    expect(alinan.filter((x) => x === 42).length).toBeLessThanOrEqual(2);
    // Aynı dosyalar üç pakette bir kez işlenir; sunucuya hazır veri bir kez sorulur.
    expect(cizim.pdf).toHaveBeenCalledTimes(1);
    expect(cizim.model).toHaveBeenCalledTimes(1);
    expect(istekler.filter((i) => i.yol === '/arkon/hazir-veri/bul').length).toBe(1);
  }, 60000);

  it('çizim alınamazsa paket gönderilmez, sonuçta adıyla sayılır', async () => {
    const l = [cizimsiz('tmi-ie-C4', 10, 64), cizimsiz('tmi-ie-C5', 20, 65)];
    const istekler = kur(YONETICI, l);
    const alinan = merkezSahte(true);
    const t = await tablo();
    fireEvent.click(within(t).getByRole('checkbox', { name: 'ORN-UE-C işlerinin hepsini seç' }));
    fireEvent.click(screen.getByRole('button', { name: '2 işi gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 2 iş seçildi' });
    fireEvent.click(within(p).getByRole('button', { name: '2 işi gönder' }));
    expect(await screen.findByText(/2 iş atlandı: çizim alınamadı \(ORN-UE-C · Op 10, ORN-UE-C · Op 20\)/, undefined, { timeout: 20000 })).toBeTruthy();
    expect(l.flatMap((x) => yazim(istekler, x.id))).toEqual([]);
    // İlk belge alınamayınca ikincisi istenmez ve aynı belge ikinci paket için yeniden istenmez (açılıştaki alım dışında).
    expect(alinan.filter((x) => x === 41).length).toBeLessThanOrEqual(2);
    expect(alinan.filter((x) => x === 42).length).toBeLessThanOrEqual(1);
  }, 60000);
});

