import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { dosyaOzeti } from '../../../../ortak/cizim/model.ts';
import { ayarDuzelt, ayarImzasi, MODEL_ANAHTARLARI } from '../../../../ortak/cizim/kurallar.ts';
import { pdfKaydiAnahtari } from '../../../../ortak/cizim/pdf-hazir.ts';
import { arkonAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import type { Pkg } from './tipler.ts';
import { HAZIR_ISLEYICI_SURUMU as iv } from './kurallar.ts';

// 4214 ortak çizim: yayın, terminalin aradığı anahtarla (dosya özeti + okuma ayarı) sunucuya sorar; aynı dosya ve ayarın kaydı başka
// paketin yayınında hazırlandıysa yeniden işlenmez. Ana modelin resmi gerekiyorsa resimsiz kayıt kullanılmaz. Paket ve bayt uydurmadır.
const cizim = vi.hoisted(() => ({
  pdf: vi.fn(async () => ({ 'pdf:islenen#1': { w: 1, h: 1, png: {} } })),
  model: vi.fn(async () => ({ kind: 'STEP', fa: 2, V: { islendi: true }, D: { svg: '<g></g>', w: 1, h: 1, balloons: [] } })),
}));
vi.mock('../../../../ortak/cizim/pdf-hazir.ts', async (asil) => ({ ...(await asil<object>()), pdfHazirla: cizim.pdf }));
vi.mock('../../../../ortak/cizim/model.ts', async (asil) => ({ ...(await asil<object>()), modelIsle: cizim.model }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); cizim.pdf.mockClear(); cizim.model.mockClear(); });

const PDF = [37, 80, 68, 70, 4, 2, 1, 4];
const STEP = [73, 83, 79, 45, 49, 48, 51, 4, 2, 1, 4];
const ta = (b: number[]) => ({ $ta: 'u8', b: btoa(String.fromCharCode(...b)) });
const paket = (id: string, files: unknown[], primary: string) => ({
  id, no: 'IE-DENEME-' + id, opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files, primary,
  plan: [{ id: 1, nom: 'Ø20', tol: '±0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'İlk parça', kmBalon: 71 }], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'Deneme',
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const yayini = (l: Istek[], id: string) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde).find((p) => p.status === 'published');

async function yayinla(p: ReturnType<typeof paket>, kayitlar: Record<string, unknown> | 'hata'): Promise<{ istekler: Istek[]; yayin: Pkg }> {
  const istekler = sunucuKur(YONETICI, {
    belgeler: { pkgs: [{ kimlik: p.id, surum: 1, govde: p }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
    uclar: kayitlar === 'hata' ? {} : { 'POST /arkon/hazir-veri/bul': { kayitlar } },
  });
  if (kayitlar === 'hata') {
    const sahte = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, ayar?: RequestInit) => (String(adres).includes('/hazir-veri/bul')
      ? new Response(JSON.stringify({ kod: 'SUNUCU_HATASI' }), { status: 500 }) : sahte(adres, ayar)));
  }
  arkonAc(`/arkon/hazirlik/${p.id}`);
  await screen.findByRole('heading', { level: 1 }, { timeout: 10000 });
  const d = screen.getByRole('region', { name: 'İş paketi' });
  fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
  fireEvent.click(await within(d).findByRole('button', { name: 'Terminale gönder' }));
  await waitFor(() => { expect(yayini(istekler, p.id)).toBeDefined(); }, { timeout: 10000 });
  return { istekler, yayin: yayini(istekler, p.id)! };
}

describe('Hazırlık yayını ortak hazır veri (4214)', () => {
  it('PDF ve model kaydı sunucuda varsa yeniden işlenmez, kayıt pakete aynen girer', async () => {
    const cfg = ayarDuzelt(undefined);
    const pdfA = pdfKaydiAnahtari(await dosyaOzeti(new Uint8Array(PDF)), 1, cfg);
    const modelA = (await dosyaOzeti(new Uint8Array(STEP))) + ayarImzasi(cfg, MODEL_ANAHTARLARI);
    const kayitlar = { [pdfA]: { w: 4, h: 2, png: {}, iv }, [modelA]: { kind: 'STEP', fa: 1, V: { ortak: true }, D: { svg: '<g></g>', w: 2, h: 2, balloons: [] }, iv } };
    const p = paket('tmi-ue-17', [{ kind: 'pdf', name: 'a.pdf', size: PDF.length, bytes: ta(PDF) }, { kind: 'model', name: 'a.step', size: STEP.length, bytes: ta(STEP) }], 'a.step');
    const { istekler, yayin } = await yayinla(p, kayitlar);
    expect(istekler.find((i) => i.yol === '/arkon/hazir-veri/bul')?.govde).toEqual({ anahtarlar: [pdfA, modelA] });
    expect(cizim.pdf).not.toHaveBeenCalled();
    expect(cizim.model).not.toHaveBeenCalled();
    expect(yayin.derived).toEqual(kayitlar);
  }, 40000);

  it('ana modelin kaydında resim yoksa model işlenir; sunucuda olmayan PDF işlenir', async () => {
    const cfg = ayarDuzelt(undefined);
    const modelA = (await dosyaOzeti(new Uint8Array(STEP))) + ayarImzasi(cfg, MODEL_ANAHTARLARI);
    const p = paket('tmi-ue-18', [{ kind: 'pdf', name: 'b.pdf', size: PDF.length, bytes: ta(PDF) }, { kind: 'model', name: 'b.step', size: STEP.length, bytes: ta(STEP) }], 'b.step');
    const { yayin } = await yayinla(p, { [modelA]: { kind: 'STEP', fa: 1, V: { ortak: true }, iv } });
    expect(cizim.pdf).toHaveBeenCalledTimes(1);
    expect(cizim.model).toHaveBeenCalledTimes(1);
    expect((yayin.derived as Record<string, { V?: unknown }>)[modelA]?.V).toEqual({ islendi: true });
  }, 40000);

  it('Risk 1: işleyici sürümü olmayan (eski) kayıt kullanılmaz; yeni işlenen kayıt sürümle damgalanır', async () => {
    const cfg = ayarDuzelt(undefined);
    const modelA = (await dosyaOzeti(new Uint8Array(STEP))) + ayarImzasi(cfg, MODEL_ANAHTARLARI);
    const p = paket('tmi-ue-19', [{ kind: 'model', name: 'c.step', size: STEP.length, bytes: ta(STEP) }], 'c.step');
    const { yayin } = await yayinla(p, { [modelA]: { kind: 'STEP', fa: 1, V: { eski: true }, D: { svg: '<g></g>', w: 1, h: 1, balloons: [] } } });
    expect(cizim.model).toHaveBeenCalledTimes(1);
    expect((yayin.derived as Record<string, { V?: unknown; iv?: unknown }>)[modelA]).toMatchObject({ V: { islendi: true }, iv });
  }, 40000);

  it('sunucu araması hata verirse (500) yayın durmaz, dosyalar bugünkü gibi işlenir', async () => {
    const p = paket('tmi-ue-21', [{ kind: 'pdf', name: 'e.pdf', size: PDF.length, bytes: ta(PDF) }, { kind: 'model', name: 'e.step', size: STEP.length, bytes: ta(STEP) }], 'e.step');
    await yayinla(p, 'hata');
    expect(cizim.pdf).toHaveBeenCalledTimes(1);
    expect(cizim.model).toHaveBeenCalledTimes(1);
  }, 40000);

  it('Risk 3: 20 anahtardan fazlası parça parça sorulur', async () => {
    const dosyalar = [...Array.from({ length: 20 }, (_, i) => ({ kind: 'pdf', name: `p${String(i)}.pdf`, size: PDF.length + 1, bytes: ta([...PDF, i]) })),
      { kind: 'model', name: 'd.step', size: STEP.length, bytes: ta(STEP) }];
    const { istekler } = await yayinla(paket('tmi-ue-20', dosyalar, 'd.step'), {});
    expect(istekler.filter((x) => x.yol === '/arkon/hazir-veri/bul').map((x) => (x.govde as { anahtarlar: string[] }).anahtarlar.length)).toEqual([20, 1]);
  }, 40000);
});
