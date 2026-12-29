import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { RrSaglayici } from '../ReceteRotaYeni.tsx';
import { json, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { anahtarlar, useRrVerisi } from '../veri.ts';
import { useRrYetkisi } from '../yetki.ts';
import type { Adim } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { useRotaDuzeni, type RotaDuzeni } from './useRotaDuzeni.ts';

// 5566: kayıt rotanın bütün adımlarını yazar. Ekran, yerel değişiklik beklerken başkasının kaydettiğini okursa onun işi silinmemelidir.
// Sahte sunucu sürümü kendisi tutar ve gövdenin sürelerini yazar; veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const BEKLE = { timeout: 4000 };
interface Govde { surum: number; aciklama: string | null; adimlar: { ayarSuresiDk: number | null; islemSuresiDk: number | null }[] }

async function ac(ilk: Parameters<typeof adimOrnegi>[0][] = [{}]) {
  const s = { rev: revizyonOrnegi('72', 'B', 'taslak', 4, ilk.map((x) => adimOrnegi(x))), kayit: 0, tut: false, dus: false, ek: [] as ReturnType<typeof revizyonOrnegi>[], birak: () => undefined as unknown };
  const istekler = sunucuKur(YONETICI, {
    durum: () => json(200, structuredClone(rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3), s.rev, ...s.ek]))),
    yazmalar: {
      'POST /rota/urunler/11/taslak-ac': () => { s.ek = [revizyonOrnegi('73', 'C', 'taslak', 1, [adimOrnegi({ proc: 99 })])]; return json(200, { id: 73, durum: 'taslak', surum: 1 }); },
      'POST /rota/revizyonlar/72/kaydet': (g) => {
        const v = g as Govde;
        if (v.surum !== s.rev.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });
        v.adimlar.forEach((a, i) => { Object.assign(s.rev.data.steps[i]!, { proc: a.islemSuresiDk, setup: a.ayarSuresiDk }); });
        s.rev.note = v.aciklama ?? '';
        s.rev.surum++; s.kayit++; if (s.dus) { s.dus = false; throw new TypeError('Failed to fetch'); }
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


describe('5566 ek: kişinin kendi işi yersiz çakışma saymaz, başkasınınki yine korunur', () => {
  it('cevabı kaybolan kayıttan sonra yapılan ikinci değişiklik de kaydolur', async () => {
    const { s, alanYaz, oku, bekle, sunucuda } = await ac();
    s.dus = true;
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    await bekle();
    alanYaz({ setup: 60 });
    await oku();
    await bekle();
    expect(sunucuda()).toEqual([60, 5]);
    expect(document.body.textContent).not.toContain('Rota başka yerde değişti');
  }, 20000);

  it('cevap kaybolduktan sonra başkası yazdıysa onun işi durur', async () => {
    const { s, alanYaz, oku, bekle, sunucuda, baskasiYazar } = await ac();
    s.dus = true;
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    await bekle();
    baskasiYazar(77);
    alanYaz({ setup: 60 });
    await oku();
    await bekle();
    expect(sunucuda()).toEqual([45, 77]);
    expect(document.body.textContent).toContain('Rota başka yerde değişti');
  }, 20000);

  it('yalnız açıklaması değişen taslağın üstüne yazılmaz', async () => {
    const { s, alanYaz, oku, bekle, sunucuda } = await ac();
    alanYaz({ setup: 45 });
    s.rev.note = 'Başkasının açıklaması';
    s.rev.surum++;
    await oku();
    await bekle();
    expect(s.rev.note).toBe('Başkasının açıklaması');
    expect(sunucuda()).toEqual([30, 5]);
  }, 20000);

  it('eski revizyondan kendi açtığı taslak başkasının değişikliği diye bildirilmez', async () => {
    const { s, alanYaz, oku, bekle, duzen } = await ac();
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    await bekle();
    s.rev.status = 'yururlukte' as never;
    await oku();
    await act(async () => { await duzen().yeniTaslak('11', revizyonOrnegi('71', 'A', 'yururlukte', 3)); });
    await bekle();
    expect(s.ek).toHaveLength(1);
    expect(duzen().geriAlinabilir('11')).toBe(false);
    expect(document.body.textContent).not.toContain('Rota başka yerde değişti');
  }, 20000);

  it('kayıt sürerken başkası da yazdıysa bekleyen ikinci değişiklik onun üstüne yazılmaz', async () => {
    const { s, alanYaz, bekle, sunucuda, baskasiYazar } = await ac();
    s.tut = true;
    alanYaz({ setup: 45 });
    await waitFor(() => { expect(s.kayit).toBe(1); }, BEKLE);
    alanYaz({ setup: 60 });
    baskasiYazar(77);
    s.tut = false;
    await act(async () => { s.birak(); await Promise.resolve(); });
    await bekle();
    await bekle();
    expect(sunucuda()).toEqual([45, 77]);
    expect(document.body.textContent).toContain('Rota başka yerde değişti');
  }, 20000);
});
