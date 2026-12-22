import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';
import { gonderParametresiOku, isinGonderilecekleri } from './toplu.ts';
import type { Pkg, Result } from './tipler.ts';

// 4711: Hazırlık listesindeki "Terminale gönder" `/arkon/hazirlik?gonder=<iş emri kimliği>` ile gelir. Adlar uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, isEmriId: number, ek: Partial<Pkg> = {}): Pkg => ({
  id, no: `ORN-UE-${id}`, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'ORN-IST', target: 10, cycle: 30, due: '', priority: 'normal',
  material: '', note: '', files: [], primary: null, plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: false }], status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'ORN',
  tmi: { emirId: isEmriId, isEmriId, opNo: 10 }, ...ek,
} as Pkg);
function kur(adres: string, paketler: Pkg[], kisi: Deneme = YONETICI, kv: { kimlik: string; surum: number; govde: unknown }[] = []) {
  const istekler = sunucuKur(kisi, {
    belgeler: { pkgs: paketler.map((p) => ({ kimlik: p.id, surum: 1, govde: p })), results: [], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...kv] },
    uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } },
  });
  arkonAc(adres);
  return istekler;
}
const adres = () => `${screen.getByTestId('adres').textContent ?? ''}${screen.getByTestId('adres-sorgu').textContent ?? ''}`;
const HAZIRLIKCI: Deneme = { rol: 'prep', kullanici: { id: 7, ad: 'Deneme Hazırlıkçı', islemler: ['sayfa.arkon', 'arkon.hazirlik', YENI_EKRAN_ISLEMI] } };
const GONDERMESIZ = { kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep', 'pkg.edit'] } } };

describe('4711 işle açılan gönderme penceresi', () => {
  it('değer yalnız pozitif tam sayı; işin gönderilebilir paketleri, bölünmüş işte hepsi, bitmiş ve başka iş dışında', () => {
    expect(['11', '0', '-1', '1.5', 'x', '', null].map(gonderParametresiOku)).toEqual([11, null, null, null, null, null, null]);
    const l = [paket('a', 11), paket('b', 11), paket('c', 12), paket('d', 11, { status: 'published', dirty: false }), paket('e', 11)];
    expect(isinGonderilecekleri(l, { e: { state: 'done' } as unknown as Result }, 11).map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('pencere yalnız o işle açılır, parametre adresten silinir; kendiliğinden gönderilmez', async () => {
    const istekler = kur('/arkon/hazirlik?gonder=61', [paket('G1', 61), paket('G2', 62)]);
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' }, { timeout: 15000 });
    expect(within(p).getAllByText(/ORN-UE-G1/).length).toBeGreaterThan(0);
    expect(within(p).queryByText(/ORN-UE-G2/)).toBeNull();
    await waitFor(() => { expect(adres()).toBe('/arkon/hazirlik'); });
    expect(istekler.filter((i) => /\/yayinla|\/pkgs\/G1\/yaz/.test(i.yol) && JSON.stringify(i.govde).includes('"published"'))).toEqual([]);
  });

  it('gönderme yetkisi olmayana pencere açılmaz, söylenir', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G5', 61)], HAZIRLIKCI, [GONDERMESIZ]);
    expect(await screen.findByText('Terminale gönderme yetkiniz yok', {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
  });

  it('gönderilecek paketi olmayan iş söylenir; geçersiz değer yok sayılır; ikisinde de pencere açılmaz', async () => {
    kur('/arkon/hazirlik?gonder=61', [paket('G3', 61, { status: 'published', dirty: false, version: 1, publishedAt: 2 })]);
    expect(await screen.findByText(/Bu işin gönderilecek paketi yok/, {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
    cleanup();
    kur('/arkon/hazirlik?gonder=hepsi', [paket('G4', 61)]);
    await waitFor(() => { expect(adres()).toBe('/arkon/hazirlik'); }, { timeout: 15000 });
    expect(screen.queryByRole('dialog', { name: /^Terminale gönder/ })).toBeNull();
  });
});
