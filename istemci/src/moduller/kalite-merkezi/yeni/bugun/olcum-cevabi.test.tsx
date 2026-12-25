import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmCevapBekleyen } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import type { KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi } from '../test-ortak.tsx';

// 4877 D3b. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const BEKLEYEN: KmCevapBekleyen = {
  olcumId: 90, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 20, parcaNo: 'ORN-P-01', balonNo: 2, nominal: 'Ø20', alt: '19.98', ust: '20.02', deger: '20.5', nitel: null,
  kaynak: 'operator', kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z', yanlisSayisi: 0, emirKapandi: false, cevaplayabilir: true,
};
const IS: KmOlcumIsi = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: false, isteyen: null, istendi: '2026-03-04T06:35:00Z', emirBitti: false, beklenen: 1, girilen: 1, sinirDisi: 1,
};
const son = (ek: Partial<NonNullable<KmIsOlcusu['son']>> = {}): KmIsOlcusu['son'] => ({
  deger: '20.5', nitel: null, uygun: false, kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z', kaynak: 'operator', olcumId: 90, cevap: 'bekliyor', cevaplayabilir: true, ...ek,
});
const olcu = (ek: Partial<KmIsOlcusu> = {}): KmIsOlcusu => ({ balonId: 102, no: 2, nominal: 'Ø20', alt: '19.98', ust: '20.02', kritik: false, son: son(), yanlislar: [], ...ek });

interface Sunucu { olcumler?: KmCevapBekleyen[]; olculer?: KmIsOlcusu[]; cevapla?: () => Response }
const ac = (k: TestKullanicisi, v: Sunucu) => {
  const s = kmAc('', k, {}, {
    uc: (yontem, yol) => {
      if (yontem === 'POST') return v.cevapla !== undefined && yol === '/kalite-merkezi/olcum-cevaplari/90' ? v.cevapla() : null;
      if (yol === '/kalite-merkezi/olcum-cevaplari') return json(200, { olcumler: v.olcumler ?? [] });
      if (yol === '/kalite-merkezi/olcum-isleri') return json(200, { isler: v.olculer ? [IS] : [] });
      if (yol === '/kalite-merkezi/olcum-isleri/41') return json(200, { is: IS, olculer: v.olculer, sonOlcumId: 90 });
      return null;
    },
  });
  const giden = () => s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcum-cevaplari/90')).map(([, i]) => JSON.parse(String((i as RequestInit).body)) as unknown);
  return { giden };
};
const tablo = async () => within(await screen.findByRole('table', { name: 'Kalite işleri' }));

describe('sınır dışı ölçünün cevabı listeden', () => {
  it('satır değeri ve bekleme süresini gösterir; yanlış yazım cevabı gider, satır düşer', async () => {
    const v: Sunucu = { olcumler: [{ ...BEKLEYEN, yanlisSayisi: 2 }] };
    const { giden } = ac(MUHENDIS, v);
    const satir = (await (await tablo()).findByText('Sınır dışı ölçü')).closest('tr')!;
    expect(within(satir).getByText('Balon 2: 20,5')).toBeTruthy();
    expect(within(satir).getByText('20 dk bekliyor')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Cevapla' }));
    const p = within(await screen.findByRole('dialog', { name: 'Sınır dışı ölçü · ORN-UE-0007 · Op 20' }));
    expect(p.getByText('19,98 – 20,02')).toBeTruthy();
    expect(p.getByText('Bu ölçüde 2 kez yanlış yazıldı denildi')).toBeTruthy();
    v.cevapla = () => { v.olcumler = []; return json(200, { tamam: true }); };
    fireEvent.click(p.getByRole('button', { name: 'Yanlış yazıldı' }));
    expect(await screen.findByText('ORN-UE-0007 · Op 20, balon 2: değer düşürüldü, yeniden ölçülecek. Burada bitirilecek başka iş kalmadı.')).toBeTruthy();
    expect(giden()).toEqual([{ cevap: 'yanlis-yazim' }]);
  });

  it('kapanmış emirde yalnız "Değer doğru" vardır', async () => {
    const v: Sunucu = { olcumler: [{ ...BEKLEYEN, emirKapandi: true }] };
    const { giden } = ac(MUHENDIS, v);
    const satir = (await (await tablo()).findByText('Emir kapandı')).closest('tr')!;
    fireEvent.click(within(satir).getByRole('button', { name: 'Cevapla' }));
    const p = within(await screen.findByRole('dialog', { name: /Sınır dışı ölçü/ }));
    expect(p.queryByRole('button', { name: 'Yanlış yazıldı' })).toBeNull();
    expect(p.getByText('Emir kapandı: değer artık düşürülemez.')).toBeTruthy();
    v.cevapla = () => { v.olcumler = []; return json(200, { tamam: true }); };
    fireEvent.click(p.getByRole('button', { name: 'Değer doğru' }));
    expect(await screen.findByText(/değerin doğru olduğu yazıldı/)).toBeTruthy();
    expect(giden()).toEqual([{ cevap: 'dogru' }]);
  });

  it('kişinin cevaplayamayacağı ölçü listede satır olmaz', async () => {
    ac(OKUYAN, { olcumler: [{ ...BEKLEYEN, cevaplayabilir: false }, { ...BEKLEYEN, olcumId: 91, balonNo: 3 }] });
    const t = await tablo();
    expect(await t.findByText('Balon 3: 20,5')).toBeTruthy();
    expect(t.queryByText('Balon 2: 20,5')).toBeNull();
  });
});

describe('ölçüm panelinde sınır dışı ölçü', () => {
  const panel = async (k: TestKullanicisi, v: Sunucu) => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const s = ac(k, v);
    fireEvent.click(await (await tablo()).findByRole('button', { name: 'Aç' }));
    return { ...s, p: within(await screen.findByRole('dialog', { name: 'Ölçüm · ORN-UE-0007 · Op 20' })) };
  };

  it('değerin altında sorulur; yanlış yazım denince değer düşer, eskisi görünür kalır ve ölçü girişi açılır', async () => {
    const v: Sunucu = { olculer: [olcu()] };
    const { p, giden } = await panel(MUAYENECI, v);
    const soru = within(await p.findByRole('group', { name: 'Balon 2 sınır dışı, değer doğru mu?' }));
    v.cevapla = () => { v.olculer = [olcu({ son: null, yanlislar: [{ deger: '20.5', nitel: null, kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z' }] })]; return json(200, { tamam: true }); };
    fireEvent.click(soru.getByRole('button', { name: 'Yanlış yazıldı' }));
    expect(await p.findByText('Ölçülmedi')).toBeTruthy();
    expect(p.getByText(/^Yanlış yazım: 20,5 · Deneme Operatör/)).toBeTruthy();
    expect(await p.findByLabelText('Ölçülen değer')).toBeTruthy();
    expect(p.queryByRole('group', { name: /değer doğru mu/ })).toBeNull();
    expect(giden()).toEqual([{ cevap: 'yanlis-yazim' }]);
  });

  it('cevaplanamadıysa nedeni yazar, soru kalır', async () => {
    const { p } = await panel(MUAYENECI, { olculer: [olcu()], cevapla: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu ölçüm cevap beklemiyor: cevabı ya da kararı verilmiş.' }) });
    fireEvent.click(await p.findByRole('button', { name: 'Değer doğru' }));
    expect(await screen.findByText('Bu ölçüm cevap beklemiyor: cevabı ya da kararı verilmiş.')).toBeTruthy();
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: 'Değer doğru' }).disabled).toBe(false); });
  });

  it('başkasının ölçüsünde düğme yok, bekleyen cevap yazar; doğru denilen değer satırında yazar', async () => {
    const { p } = await panel(OKUYAN, { olculer: [olcu({ son: son({ cevaplayabilir: false }) }), olcu({ balonId: 103, no: 3, son: son({ olcumId: 91, cevap: 'dogru' }) })] });
    expect(await p.findByText('Sınır dışı; doğru mu, ölçenin ya da kalitenin cevabı bekleniyor.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Değer doğru' })).toBeNull();
    expect(p.getByText(/, değer doğru denildi$/)).toBeTruthy();
  });
});
