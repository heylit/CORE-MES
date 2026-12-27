import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { GunPlaniCevabi, PlanRotasi, SoforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bugun, gunKaydir } from './bicim.ts';
import { SeferSatiri } from './SeferSatiri.tsx';
import { GUN_PLANI } from './test-verisi.ts';

const BUGUN = bugun(), ARAC = GUN_PLANI.araclar.find((a) => a.id === 1)!;
const A = { id: 7, ad: 'ORN Şoför A', uyari: null };
interface Istek { yol: string; govde: unknown }
function ac(rota: Partial<PlanRotasi>, { onayli = false, yetkiler = ['sevkiyat.plan-yaz', 'sevkiyat.onayla'], plan = {}, sonSoforler = [] }: { onayli?: boolean; yetkiler?: string[]; plan?: Partial<GunPlaniCevabi>; sonSoforler?: SoforlerCevabi['sonSoforler'] } = {}) {
  const veri: GunPlaniCevabi = { ...GUN_PLANI, tarih: BUGUN, onaylandi: onayli ? '2026-10-08T07:00:00.000+03:00' : null, rotalar: GUN_PLANI.rotalar.map((r) => (r.aracId === 1 ? { ...r, ...rota } : r)), ...plan };
  const yazilan: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', ''), json = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
    if (ayar?.method === 'POST') { yazilan.push({ yol, govde: JSON.parse(String(ayar.body)) }); return json(veri); }
    if (yol === '/oturum') return json({ kullanici: { id: 3, ad: 'ORN Kişi', islemler: yetkiler } });
    if (yol.startsWith('/sevkiyat/soforler?')) return json({ soforler: [{ id: 7, ad: 'ORN Şoför A', yok: false }, { id: 8, ad: 'ORN Şoför B', yok: true }, { id: 10, ad: 'ORN Şoför C', yok: false }], sonSoforler } satisfies SoforlerCevabi);
    return json(veri);
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><SeferSatiri veri={veri} arac={ARAC} kapali={false} /></BildirimSaglayici></QueryClientProvider>);
  return yazilan;
}
const sofor = () => screen.findByRole<HTMLButtonElement>('button', { name: `${ARAC.ad} şoförü` }), saat = () => screen.getByLabelText<HTMLInputElement>(`${ARAC.ad} çıkış saati`);
const yol = (son: string) => `/sevkiyat/planlar/${BUGUN}/araclar/1/${son}`;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Araç seferi satırı (5104 D3)', () => {
  it('şoför seçilince yazılır, girilmiş çıkış saati korunur; o gün izinli olan yalnız "o gün yok" diye işaretlidir', async () => {
    const yazilan = ac({ cikisSaati: '10:30' });
    fireEvent.click(await sofor());
    fireEvent.click(await screen.findByRole('option', { name: /ORN Şoför B\s*o gün yok/ }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: yol('sofor'), govde: { surum: GUN_PLANI.surum, soforKisiId: 8, cikisSaati: '10:30' } }]); });
  });

  it('5276: şoför yazarak aranır; aracın son şoförü "son şoför" notuyla en üsttedir ama kendiliğinden yazılmaz', async () => {
    const yazilan = ac({}, { sonSoforler: [{ aracId: 2, kisiId: 7 }, { aracId: 1, kisiId: 10 }] });
    expect((await sofor()).textContent).toBe('Şoför seçin');
    fireEvent.click(await sofor());
    const secenekler = () => screen.getAllByRole('option').map((o) => o.textContent);
    await waitFor(() => { expect(secenekler()).toEqual(['Şoför seçin', 'ORN Şoför Cson şoför', 'ORN Şoför A', 'ORN Şoför Bo gün yok']); });
    fireEvent.change(screen.getByPlaceholderText('Ad yazın'), { target: { value: 'şoför a' } });
    expect(secenekler()).toEqual(['ORN Şoför A']);
    expect(yazilan, 'açmak ve aramak yazmaz').toEqual([]);
    fireEvent.click(screen.getByRole('option', { name: 'ORN Şoför A' }));
    await waitFor(() => { expect(yazilan.map((y) => y.govde)).toEqual([{ surum: GUN_PLANI.surum, soforKisiId: 7, cikisSaati: null }]); });
  });

  it('5276: taslakta şoför boşaltılır; hiç yola çıkmamış araçta liste olduğu sıradadır', async () => {
    const yazilan = ac({ sofor: A });
    fireEvent.click(await sofor());
    await waitFor(() => { expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Şoför seçin', 'ORN Şoför A', 'ORN Şoför Bo gün yok', 'ORN Şoför C']); });
    fireEvent.click(screen.getByRole('option', { name: 'Şoför seçin' }));
    await waitFor(() => { expect(yazilan.map((y) => (y.govde as { soforKisiId: number | null }).soforKisiId)).toEqual([null]); });
  });

  it('çıkış saati yazarken değil kutudan çıkınca gider; boşaltınca yeniden hesaplanır', async () => {
    const yazilan = ac({ sofor: A, cikisSaati: '10:30' });
    await sofor();
    fireEvent.change(saat(), { target: { value: '11:15' } });
    expect(yazilan).toEqual([]);
    fireEvent.blur(saat());
    await waitFor(() => { expect(yazilan.map((y) => y.govde)).toEqual([{ surum: GUN_PLANI.surum, soforKisiId: 7, cikisSaati: '11:15' }]); });
    await waitFor(() => { expect(saat().disabled).toBe(false); });
    fireEvent.click(screen.getByRole('button', { name: `${ARAC.ad} çıkış saatini boşalt` }));
    await waitFor(() => { expect(yazilan[1]?.govde).toEqual({ surum: GUN_PLANI.surum, soforKisiId: 7, cikisSaati: null }); });
  });

  it('depo çıkışı bekleyen kalem varken "Yola çıktı" kapalıdır ve sayıyı yazar; kalmayınca basılır', async () => {
    ac({ sofor: A, depoBekleyen: 2 }, { onayli: true });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: '2 kalem depodan çıkacak' })).disabled).toBe(true);
    cleanup();
    const yazilan = ac({ sofor: A }, { onayli: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Yola çıktı' }));
    await waitFor(() => { expect(yazilan).toEqual([{ yol: yol('yola-cikti'), govde: { surum: GUN_PLANI.surum } }]); });
  });

  it('günü gelmemiş araçta "Yola çıktı" kapalıdır', async () => {
    ac({ sofor: A }, { onayli: true, plan: { tarih: gunKaydir(BUGUN, 1) } });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Yola çıktı' })).disabled).toBe(true);
    expect(screen.getByText(/^Araç .* yola çıkar$/)).toBeTruthy();
  });

  it('fabrikanın konumu yokken saat hesaplanmaz, elle yazılacağı söylenir', async () => {
    ac({ cikisSaati: null }, { plan: { fabrika: null } });
    await sofor();
    expect(screen.getByText('Saat hesaplanamıyor, elle yazın')).toBeTruthy();
  });

  it('yoldaki araçta şoför ve saat değişmez, kimin çıkardığı yazar; sonuç girilmişse yola çıkış geri alınmaz', async () => {
    const yolda = { sofor: A, cikisSaati: '10:30', yolaCikis: '2026-10-08T07:42:00.000Z', yolaCikaran: 'ORN Ofis' };
    ac(yolda, { onayli: true });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Çıkışı geri al' })).disabled).toBe(false);
    expect(screen.getByRole('status').textContent).toMatch(/Yola çıktı .*10:42 · ORN Ofis/);
    expect(screen.queryByRole('button', { name: `${ARAC.ad} şoförü` })).toBeNull();
    cleanup();
    const isId = GUN_PLANI.rotalar.find((r) => r.aracId === 1)!.ogeler.flatMap((o) => ('isId' in o ? [o.isId] : []))[0]!;
    ac(yolda, { onayli: true, plan: { sonuclar: [{ aracId: 1, isId, sonuc: 'tamamlandi', not: null }] } });
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Çıkışı geri al' })).disabled).toBe(true);
    cleanup();
    ac({ sofor: A, cikisSaati: '10:30' }, { onayli: true, plan: { sonuclar: [{ aracId: 1, isId, sonuc: 'yapilamadi', not: null }] } });
    await sofor();
    expect(saat().disabled).toBe(true);
  });

  it('onaylı araçta şoförü yalnız onaylayan değiştirir, şoförsüz bırakamaz; sonradan pasif olan yazar', async () => {
    ac({ sofor: A }, { onayli: true, yetkiler: ['sevkiyat.plan-yaz'] });
    expect(await screen.findByText('ORN Şoför A')).toBeTruthy();
    expect(screen.queryByRole('button', { name: `${ARAC.ad} şoförü` })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yola çıktı' })).toBeNull();
    cleanup();
    ac({ sofor: { ...A, id: 9, ad: 'ORN Ayrılan', uyari: 'pasif' } }, { onayli: true });
    expect((await sofor()).textContent).toContain('ORN Ayrılan');
    fireEvent.click(await sofor());
    expect(screen.queryByRole('option', { name: 'Şoför seçin' })).toBeNull();
    expect(screen.getByText('ORN Ayrılan artık pasif; başka şoför seçin.')).toBeTruthy();
  });

  describe('aynı gün ikinci sefer (5104 D3c)', () => {
    const donen = { sofor: A, yolaCikis: '2026-10-08T07:42:00.000Z', yolaCikaran: 'ORN Ofis', dondu: true };
    const ilkSefer = { aracId: 1, seferNo: 1, sofor: 'ORN Şoför A', yolaCikis: '2026-10-08T05:10:00.000Z', isler: [{ isId: 1, sonuc: 'tamamlandi' as const }, { isId: 2, sonuc: 'tamamlandi' as const }, { isId: 3, sonuc: 'yapilamadi' as const }] };
    it('dönen araçta "Yeni sefer" açar; yoldayken, geçmiş günde ve plan yetkisi yokken düğme yoktur', async () => {
      const yazilan = ac(donen);
      const yeniSefer = await screen.findByRole('button', { name: 'Yeni sefer' });
      expect(screen.getByRole('status').textContent).toMatch(/döndü$/);
      fireEvent.click(yeniSefer);
      await waitFor(() => { expect(yazilan).toEqual([{ yol: yol('yeni-sefer'), govde: { surum: GUN_PLANI.surum } }]); });
      const yok: [Partial<PlanRotasi>, Parameters<typeof ac>[1]][] = [[{ ...donen, dondu: false }, {}], [donen, { plan: { tarih: gunKaydir(BUGUN, -1) } }], [donen, { yetkiler: ['sevkiyat.onayla'] }], [donen, { onayli: true }]];
      for (const [rota, ek] of yok) {
        cleanup(); ac(rota, ek);
        await screen.findByRole('button', { name: 'Çıkışı geri al' });
        expect(screen.queryByRole('button', { name: 'Yeni sefer' })).toBeNull();
      }
    });
    it('çıkış plan günündeyse yalnız saat, başka gündeyse gün de yazar', async () => {
      ac({ sofor: A, seferNo: 2, ogeler: [] }, { plan: { oncekiSeferler: [ilkSefer], tarih: '2026-10-08' } });
      expect((await screen.findByText(/^1\. sefer/)).textContent).toContain('A · 08:10 ·');
    });
    it('önceki sefer kimin çıktığı ve kaç işin yapıldığıyla yazar; boş yeni sefer kaldırılır, iş varken kaldırılmaz', async () => {
      const yeni = { sofor: A, seferNo: 2, ogeler: [] }, plan = { oncekiSeferler: [ilkSefer, { ...ilkSefer, aracId: 2, sofor: 'ORN Başka' }] };
      const yazilan = ac(yeni, { plan });
      expect((await screen.findByText(/^1\. sefer/)).textContent).toMatch(/^1\. sefer · ORN Şoför A · 08\.10 08:10 · 2 iş yapıldı · 1 yapılamadı$/);
      expect(screen.getByText('2. sefer')).toBeTruthy();
      expect(screen.queryByText(/ORN Başka/)).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: 'Yeni seferi kaldır' }));
      await waitFor(() => { expect(yazilan).toEqual([{ yol: yol('yeni-seferi-kaldir'), govde: { surum: GUN_PLANI.surum } }]); });
      cleanup();
      ac({ sofor: A, seferNo: 2 }, { plan });
      await sofor();
      expect(screen.queryByRole('button', { name: 'Yeni seferi kaldır' })).toBeNull();
      cleanup();
      ac({ sofor: A, ogeler: [] });
      await sofor();
      expect(screen.queryByRole('button', { name: 'Yeni seferi kaldır' })).toBeNull();
    });
  });

  it('onaylanamayan aracın nedeni düğmenin altında yazar', async () => {
    ac({ onayEngelleri: [`${ARAC.ad}: şoför seçilmedi.`] });
    expect(await screen.findByText('Onaylanmaz: şoför seçilmedi.')).toBeTruthy();
  });
});
