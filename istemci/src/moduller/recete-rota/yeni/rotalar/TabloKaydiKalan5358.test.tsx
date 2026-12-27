import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { RrSaglayici } from '../ReceteRotaYeni.tsx';
import { json, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { useRrVerisi } from '../veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import type { Adim } from './kurallar.ts';
import { parcayaYaz, type SatirYazisi } from './rotaTablosu.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu, tabloKatalogOrnegi, TABLO_KATALOGU } from './test-veri.ts';
import { useRotaDuzeni, type RotaDuzeni } from './useRotaDuzeni.ts';

// Geri alma, kayıtta kayan numara, başka yerde değişen rota ve onay: tabloya yazılan hiçbirinde sessizce kaybolmaz ya da yanlış adıma geçmez.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const BEKLE = { timeout: 4000 };
const k = tabloKatalogOrnegi();
interface Govde { surum: number; adimlar: { operasyonTipiId: number; islemSuresiDk: number | null; ayarSuresiDk: number | null }[] }
type Rev = ReturnType<typeof revizyonOrnegi>;

async function ac(durum13: Rev['status'] = 'taslak') {
  const s: Record<'72' | '82', Rev> = { 72: revizyonOrnegi('72', 'B', 'taslak', 4), 82: { ...revizyonOrnegi('82', 'B', durum13, 4), itemId: '13' } };
  // Sunucu gibi: her kayıtta numara ve kimlik sıradan yeniden verilir.
  const kaydet = (id: '72' | '82') => (g: unknown) => {
    const v = g as Govde;
    const r = s[id];
    if (v.surum !== r.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });
    r.data.steps = v.adimlar.map((a, i) => adimOrnegi({
      id: `o${String((i + 1) * 10)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId: String(a.operasyonTipiId), name: TABLO_KATALOGU.opdefs.find((o) => o.id === String(a.operasyonTipiId))!.name,
      proc: a.islemSuresiDk, setup: a.ayarSuresiDk, ins: [],
    }));
    r.surum++;
    return json(200, { id: Number(id), durum: r.status, surum: r.surum });
  };
  const istekler: Istek[] = sunucuKur(YONETICI, {
    durum: () => json(200, structuredClone({ ...rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), s[72], s[82]]), opdefs: TABLO_KATALOGU.opdefs, items: TABLO_KATALOGU.items })),
    yazmalar: {
      'POST /rota/revizyonlar/72/kaydet': kaydet('72'), 'POST /rota/revizyonlar/82/kaydet': kaydet('82'),
      'POST /rota/revizyonlar/72/onaya-gonder': () => json(200, { id: 72, durum: 'onay', surum: 9 }),
    },
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const d: { son: RotaDuzeni | null } = { son: null };
  const Kanca = ({ veri }: { veri: NonNullable<ReturnType<typeof useRrVerisi>['data']> }) => { d.son = useRotaDuzeni(veri, useRrYetkisi(), () => undefined, () => undefined); return null; };
  const Bekle = () => { const veri = useRrVerisi().data; return veri ? <Kanca veri={veri} /> : null; };
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter><RrSaglayici>{() => <Bekle />}</RrSaglayici></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  await waitFor(() => { expect(d.son).not.toBeNull(); }, BEKLE);
  const duzen = () => d.son!;
  const yaz = (l: Record<string, (ilk: Adim) => SatirYazisi>) => {
    let sonuc = { yazildi: false, yazilamayan: [] as string[] };
    act(() => {
      sonuc = duzen().topluYaz(Object.entries(l).map(([id, f]) => {
        const adimlar = duzen().tabloAdimlari(id);
        return { id, ...parcayaYaz(k, id, { adimlar, bekleyen: duzen().bekleyen(id) }, [f(adimlar[0]!)], { elle: true }) };
      }), 'Tablo');
    });
    return sonuc;
  };
  const hucre = (hucreler: Record<string, string>) => (a: Adim): SatirYazisi => ({ hedef: { tur: 'adim', adimId: a.id }, hucreler });
  const sure = (id: string) => duzen().tabloAdimlari(id).map((a) => a.proc);
  const kaydoldu = async (id: '72' | '82', surum: number) => { await waitFor(() => { expect(s[id].surum).toBe(surum); expect(duzen().topluKayit().kalan).toBe(0); expect(duzen().taslakVar(s[id].itemId)).toBe(false); }, BEKLE); };
  return { s, istekler, istemci, duzen, yaz, hucre, sure, kaydoldu };
}

describe('5358 tablo yazısının geri kalan yolları', () => {
  it('geri alınmış yazı çakışmada kaydolmayan sayılmaz', async () => {
    const { s, duzen, yaz, hucre } = await ac();
    yaz({ 11: hucre({ haz: '45' }) });
    yaz({ 11: hucre({ isl: '7' }) });
    act(() => { duzen().geriAl('11', 'geri'); });
    s[72].surum++;
    await waitFor(() => { expect(duzen().dusenYazilar('11').map((x) => x.hucreler)).toEqual([{ haz: '45' }]); }, BEKLE);
    // Kaydolmayan yazı dururken sayfa sessizce kapanmaz.
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  }, 20000);

  it('kayıtta numarası kayan adımın bekleyen hücresi adımıyla gider, geri alınca da onunladır', async () => {
    const { duzen, yaz, hucre, kaydoldu } = await ac();
    yaz({ 11: hucre({ haz: 'abc' }) });
    yaz({ 11: () => ({ hedef: { tur: 'yeni', kimlik: 'y-basa', sonraId: null }, hucreler: { op: 'TAS' } }) });
    await kaydoldu('72', 5);
    expect(duzen().tabloAdimlari('11').map((a) => [a.id, a.name])).toEqual([['o10', 'Taşlama'], ['o20', 'Tornalama']]);
    expect(Object.keys(duzen().bekleyen('11').hucreler)).toEqual(['o20|haz']);
    expect(duzen().dusenYazilar('11')).toEqual([]);
    act(() => { duzen().geriAl('11', 'geri'); });
    expect(Object.keys(duzen().bekleyen('11').hucreler)).toEqual(['o20|haz']);
    act(() => { duzen().geriAl('11', 'geri'); });
    expect(duzen().bekleyenSayisi('11')).toBe(0);
    act(() => { duzen().geriAl('11', 'ileri'); });
    expect(duzen().bekleyenSayisi('11')).toBe(1);
  }, 20000);

  it('yalnız kırmızı hücre varken rota başka yerde değişirse hücre başka adıma geçmez, listeye alınır', async () => {
    const { s, istemci, duzen, yaz, hucre } = await ac();
    yaz({ 11: hucre({ haz: 'abc' }) });
    s[72].data.steps = [adimOrnegi({ opId: '27', name: 'Taşlama' }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20 })];
    s[72].surum++;
    await act(async () => { await istemci.invalidateQueries(); });
    await waitFor(() => { expect(duzen().dusenYazilar('11').map((x) => x.hucreler)).toEqual([{ haz: 'abc' }]); }, BEKLE);
    expect(duzen().bekleyenSayisi('11')).toBe(0);
    expect(screen.getByText(/listeye alındı/)).toBeTruthy();
  }, 20000);

  it('birlikte yazılan iki parçadan birinde sonradan iş varsa öteki tek başına geri alınmaz', async () => {
    const { duzen, yaz, hucre, sure } = await ac();
    yaz({ 11: hucre({ isl: '7' }), 13: hucre({ isl: '7' }) });
    yaz({ 11: hucre({ isl: '9' }) });
    act(() => { duzen().geriAl('13', 'geri'); });
    expect([sure('11'), sure('13')]).toEqual([[9], [7]]);
    expect(screen.getByText(/MM-0001 ile birlikte yapıldı/)).toBeTruthy();
    act(() => { duzen().geriAl('11', 'geri'); });
    act(() => { duzen().geriAl('13', 'geri'); });
    expect([sure('11'), sure('13')]).toEqual([[5], [5]]);
  }, 20000);

  it('onaydaki parçaya toplu yazma ulaşmaz ve adı söylenir; ötekine yazılır', async () => {
    const { duzen, yaz, hucre, sure } = await ac('onay');
    expect(yaz({ 11: hucre({ isl: '7' }), 13: hucre({ isl: '7' }) })).toEqual({ yazildi: true, yazilamayan: ['13'] });
    expect([sure('11'), sure('13'), duzen().taslakVar('13')]).toEqual([[7], [5], false]);
  }, 20000);

  it('yazılmayan hücresi olan ürünün üstüne rota kopyalanmaz, hücre durur', async () => {
    const { duzen, yaz, hucre, sure } = await ac('yururlukte');
    yaz({ 13: hucre({ haz: 'abc' }) });
    let oldu = true;
    act(() => { oldu = duzen().kopyala('11', '13'); });
    expect([oldu, duzen().bekleyenSayisi('13'), sure('13')]).toEqual([false, 1, [5]]);
    expect(screen.getByText(/kopyalamadan önce düzelt/)).toBeTruthy();
  }, 20000);

  it('kırmızı hücre varken rota sekmesi değişmez', async () => {
    const { duzen, yaz, hucre } = await ac();
    yaz({ 11: hucre({ haz: 'abc' }) });
    let oldu = true;
    act(() => { oldu = duzen().rotaSec('11', '5'); });
    expect([oldu, duzen().bekleyenSayisi('11')]).toEqual([false, 1]);
  }, 20000);

  it('onaya gönderirken kayıt çakışırsa rota kaydolmayan yazı olmadan onaya gitmez', async () => {
    const { s, istekler, duzen, yaz, hucre } = await ac();
    yaz({ 11: hucre({ isl: '7' }) });
    s[72].surum++;
    let gitti = true;
    await act(async () => { gitti = await duzen().revEylemi('gonder', '11', '72'); });
    expect(gitti).toBe(false);
    expect(istekler.filter((x) => x.yol.endsWith('/onaya-gonder'))).toEqual([]);
    expect(duzen().dusenYazilar('11').map((x) => x.hucreler)).toEqual([{ isl: '7' }]);
  }, 20000);
});
