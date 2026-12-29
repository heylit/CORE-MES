import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { RrSaglayici } from '../ReceteRotaYeni.tsx';
import { json, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { anahtarlar, useRrVerisi } from '../veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import type { Adim } from './kurallar.ts';
import { parcayaYaz } from './rotaTablosu.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu, tabloKatalogOrnegi } from './test-veri.ts';
import { useRotaDuzeni, type RotaDuzeni } from './useRotaDuzeni.ts';

// 5566: kayıt rotanın bütün adımlarını yazar. Ekran, yerel değişiklik beklerken başkasının kaydettiğini okursa onun işi silinmemelidir.
// Sahte sunucu sürümü kendisi tutar ve gövdenin sürelerini yazar; veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const BEKLE = { timeout: 4000 };
const k = tabloKatalogOrnegi();
interface Govde { surum: number; aciklama: string | null; adimlar: { ayarSuresiDk: number | null; islemSuresiDk: number | null }[] }

async function ac(ilk: Parameters<typeof adimOrnegi>[0][] = [{}]) {
  const s = { rev: revizyonOrnegi('72', 'B', 'taslak', 4, ilk.map((x) => adimOrnegi(x))), kayit: 0, tut: false, birak: () => undefined as unknown };
  const istekler = sunucuKur(YONETICI, {
    durum: () => json(200, structuredClone(rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), s.rev]))),
    yazmalar: {
      'POST /rota/revizyonlar/72/kaydet': (g) => {
        const v = g as Govde;
        if (v.surum !== s.rev.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });
        v.adimlar.forEach((a, i) => { Object.assign(s.rev.data.steps[i]!, { proc: a.islemSuresiDk, setup: a.ayarSuresiDk }); });
        s.rev.note = v.aciklama ?? '';
        s.rev.surum++; s.kayit++;
        const c = json(200, { id: 72, durum: 'taslak', surum: s.rev.surum });
        return s.tut ? new Promise<Response>((r) => { s.birak = () => { r(c); }; }) as unknown as Response : c;
      },
    },
  });
  const d: { son: RotaDuzeni | null } = { son: null };
  const Kanca = ({ veri }: { veri: NonNullable<ReturnType<typeof useRrVerisi>['data']> }) => { d.son = useRotaDuzeni(veri, useRrYetkisi(), () => undefined, () => undefined); return null; };
  const Bekle = () => { const veri = useRrVerisi().data; return veri ? <Kanca veri={veri} /> : null; };
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter><RrSaglayici>{() => <Bekle />}</RrSaglayici></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
  await waitFor(() => { expect(d.son).not.toBeNull(); }, BEKLE);
  const duzen = () => d.son!;
  const alanYaz = (ek: Partial<Adim>) => { act(() => { duzen().degistir('11', (l) => l.map((a, i) => (i === 0 ? { ...a, ...ek } : a)), 'Alan'); }); };
  // Okunan veri ekrana bir sonraki turda verilir; beklenmezse değişiklik okumadan önceymiş gibi sınanırdı.
  const oku = () => act(async () => { await istemci.invalidateQueries({ queryKey: anahtarlar.veri }); await new Promise((r) => { setTimeout(r, 20); }); });
  const baskasiYazar = (dk: number) => { s.rev.data.steps[0]!.proc = dk; s.rev.surum++; };
  const bekle = () => act(async () => { await new Promise((r) => { setTimeout(r, 1100); }); });
  const sunucuda = () => { const a = s.rev.data.steps[0]!; return [a.setup, a.proc]; };
  const ekranda = () => { const a = duzen().adimlar('11')[0]!; return [a.setup, a.proc]; };
  return { s, istekler, duzen, alanYaz, oku, baskasiYazar, bekle, sunucuda, ekranda };
}

describe('5566: aynı taslakta başkasının kaydettiği silinmez', () => {
  it('değişiklik beklerken ekran başkasının kaydını okursa kayıt gitmez, güncel rota gösterilir ve söylenir', async () => {
    const { s, alanYaz, oku, baskasiYazar, bekle, sunucuda, ekranda, duzen } = await ac();
    alanYaz({ setup: 45 });
    baskasiYazar(77);
    await oku();
    await bekle();
    expect(sunucuda()).toEqual([30, 77]);
    expect(s.kayit).toBe(0);
    expect(ekranda()).toEqual([30, 77]);
    expect(duzen().taslakVar('11')).toBe(false);
    expect(screen.getByText(/Değişikliğin kaydedilmedi\. Rota başka yerde değişti/)).toBeTruthy();
    // Güncel rotada yeniden yapılan değişiklik olağan kaydolur.
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(sunucuda()).toEqual([45, 77]); }, BEKLE);
  }, 20000);

  it('tabloya yazılan, yeniden uygulanacaklar listesine geçer', async () => {
    const { duzen, oku, baskasiYazar, bekle, sunucuda } = await ac();
    act(() => {
      const adimlar = duzen().tabloAdimlari('11');
      const x = parcayaYaz(k, '11', { adimlar, bekleyen: duzen().bekleyen('11') }, [{ hedef: { tur: 'adim', adimId: adimlar[0]!.id }, hucreler: { haz: '45' } }], { elle: true });
      duzen().topluYaz([{ id: '11', ...x }], 'Tablo');
    });
    baskasiYazar(77);
    await oku();
    await bekle();
    expect(sunucuda()).toEqual([30, 77]);
    expect(duzen().dusenYazilar('11').map((x) => x.hucreler)).toEqual([{ haz: '45' }]);
  }, 20000);

  it('yalnız sürüm ilerlediyse (ekipman, şartname) değişiklik kaydolur', async () => {
    const { s, alanYaz, oku, sunucuda } = await ac();
    alanYaz({ setup: 45 });
    s.rev.surum++;
    await oku();
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    expect(sunucuda()).toEqual([45, 5]);
  }, 20000);

  it('kayıt sürerken yazılan ikinci değişiklik, ilk kayda dayanır: araya başkası yazdıysa onu silmez', async () => {
    const { s, alanYaz, oku, baskasiYazar, bekle, sunucuda } = await ac();
    s.tut = true;
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    alanYaz({ setup: 60 });
    s.tut = false;
    await act(async () => { s.birak(); await Promise.resolve(); });
    baskasiYazar(77);
    await oku();
    await bekle();
    expect(sunucuda()).toEqual([45, 77]);
  }, 20000);

  it('kayıt sürerken yazılan ikinci değişiklik, araya kimse girmediyse kaydolur', async () => {
    const { s, alanYaz, bekle, sunucuda } = await ac();
    s.tut = true;
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    alanYaz({ setup: 60 });
    s.tut = false;
    await bekle();
    await act(async () => { s.birak(); await Promise.resolve(); });
    await waitFor(() => { expect(sunucuda()).toEqual([60, 5]); }, BEKLE);
  }, 20000);

  it('başkasının yazdığı okununca eski geri alma düşer ve onun yazdığı durur', async () => {
    const { s, alanYaz, oku, baskasiYazar, bekle, sunucuda, duzen } = await ac();
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    await waitFor(() => { expect(duzen().taslakVar('11')).toBe(false); }, BEKLE);
    expect(duzen().geriAlinabilir('11')).toBe(true);
    baskasiYazar(77);
    await oku();
    expect(duzen().geriAlinabilir('11')).toBe(false);
    act(() => { duzen().geriAl('11', 'geri'); });
    await bekle();
    expect(sunucuda()).toEqual([45, 77]);
    expect(screen.getByText(/önceki değişikliklerin artık geri alınamaz/)).toBeTruthy();
  }, 20000);

  it('değişikliği çakışan rota onaya gönderilmez', async () => {
    const { alanYaz, oku, baskasiYazar, istekler, duzen } = await ac();
    alanYaz({ setup: 45 });
    baskasiYazar(77);
    await oku();
    let sonuc = true;
    await act(async () => { sonuc = await duzen().revEylemi('gonder', '11', '72'); });
    expect(sonuc).toBe(false);
    expect(istekler.filter((x) => x.yontem === 'POST').map((x) => x.yol)).toEqual([]);
  }, 20000);

  it('dal yeri onayı beklerken rota değiştiyse eski hesapla taşınmaz', async () => {
    const { oku, baskasiYazar, bekle, sunucuda, duzen } = await ac([
      {}, { id: 'o20', seq: 20, opNo: 20, ins: [] }, { id: 'o30', seq: 30, opNo: 30, ins: [], dal: 'A' }, { id: 'o40', seq: 40, opNo: 40, ins: [], birlesen: ['A'] }, { id: 'o50', seq: 50, opNo: 50, ins: [] },
    ]);
    act(() => { duzen().tasi('11', (l) => [l[0]!, l[2]!, l[1]!, l[3]!, l[4]!].map((a, i) => ({ ...a, seq: (i + 1) * 10 })), 'OP 30 taşındı'); });
    expect(duzen().tasimaOnayi).not.toBeNull();
    baskasiYazar(77);
    await oku();
    act(() => { duzen().tasimaKarari(true); });
    await bekle();
    expect(sunucuda()).toEqual([30, 77]);
    expect(duzen().adimlar('11').map((a) => a.id)).toEqual(['o10', 'o20', 'o30', 'o40', 'o50']);
    expect(screen.getByText(/Adım taşınmadı/)).toBeTruthy();
  }, 20000);
});
