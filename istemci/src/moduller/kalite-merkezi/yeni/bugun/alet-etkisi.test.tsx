import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmAletEtkisi, KmAletEtkisiOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-alet-etkisi.ts';
import type { KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi, isAc, isSatiri } from '../test-ortak.tsx';
import { etkiAraligi, etkiOzeti } from './AletEtkisi.tsx';

// 4877 D3a. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const ETKI: KmAletEtkisi = {
  kayitId: 9, aletId: 3, aletNo: 'ORN-KMP-03', aletTuru: 'Kumpas', tarih: '2026-03-01', oncekiUygun: '2026-01-10', sonrakiUygun: null, olcum: 2, aletsiz: 1, izsiz: 4, sonOlcumId: 77, oncekiKarar: null,
};
const olcum = (id: number, aletli: boolean, ek: Partial<KmAletEtkisiOlcumu> = {}): KmAletEtkisiOlcumu => ({
  id, aletli, emirNo: 'ORN-UE-0007', parcaNo: 'ORN-P-01', balonNo: id, nominal: 'Ø10', deger: '10.01', nitel: null, uygun: true, kaynak: 'operator', kisi: 'Deneme Operatör', zaman: '2026-02-04T06:40:00Z', ...ek,
});
interface Sunucu { etkiler: KmAletEtkisi[]; olcumler?: KmAletEtkisiOlcumu[]; kapat?: () => Response }
const ac = (k: TestKullanicisi, v: Sunucu) => kmAc('', k, {}, {
  uc: (yontem, yol) => {
    if (yontem === 'POST') return v.kapat !== undefined && yol === '/kalite-merkezi/alet-etkileri/9/kapat' ? v.kapat() : null;
    if (yol === '/kalite-merkezi/alet-etkileri') return json(200, { etkiler: v.etkiler });
    if (yol === '/kalite-merkezi/alet-etkileri/9') return json(200, { etki: v.etkiler[0] ?? ETKI, olcumler: v.olcumler ?? [olcum(75, true), olcum(77, true, { deger: '10.2', uygun: false }), olcum(76, false)], kirpildi: false });
    return null;
  },
});
const paneliAc = async () => {
  const satir = await isSatiri('Kumpas ORN-KMP-03');
  fireEvent.click(satir);
  return { satir, p: within(await screen.findByRole('dialog', { name: 'Uygunsuz alet · Kumpas ORN-KMP-03' })) };
};

describe('uygunsuz çıkan aletin ölçümleri', () => {
  it('metinler: yalnız aletsiz ölçüm, karardan sonra gelen, uygun kaydı olmayan alet', () => {
    expect(etkiOzeti(ETKI)).toBe('2 ölçüm etkilendi');
    expect(etkiOzeti({ ...ETKI, olcum: 0 })).toBe('Aleti yazılmamış 1 ölçüm');
    expect(etkiOzeti({ ...ETKI, oncekiKarar: { gerekce: 'x', kisi: null, zaman: '2026-03-02T06:00:00Z' } })).toBe('Karardan sonra 2 ölçüm etkilendi');
    expect(etkiAraligi(ETKI)).toBe('10.01.2026 – bugün');
    expect(etkiAraligi({ ...ETKI, sonrakiUygun: '2026-03-03' })).toBe('10.01.2026 – 03.03.2026');
    expect(etkiAraligi({ ...ETKI, oncekiUygun: null })).toBe('Bugüne kadar, daha önce uygun kaydı yok');
    expect(etkiAraligi({ ...ETKI, oncekiUygun: null, sonrakiUygun: '2026-03-03' })).toBe('03.03.2026 gününe kadar, daha önce uygun kaydı yok');
  });

  it('satır listede; panel iki ölçüm grubunu ayrı gösterir; gerekçesiz kapanmaz, görülen son ölçümle kapanır', async () => {
    const v: Sunucu = { etkiler: [ETKI] };
    const s = ac(MUHENDIS, v);
    const { satir, p } = await paneliAc();
    expect(satir.textContent).toMatch(/Ölçü aleti.*uygunsuz çıktı.*2 ölçüm etkilendi/);
    expect(within(await p.findByRole('region', { name: 'Bu aletle ölçülenler' })).getAllByRole('listitem')).toHaveLength(2);
    expect(within(p.getByRole('region', { name: 'Aleti yazılmamış ölçümler' })).getAllByRole('listitem')).toHaveLength(1);
    expect(p.getByText('4 ölçüm, aleti bilinmiyor')).toBeTruthy();
    expect(p.getByRole<HTMLButtonElement>('button', { name: 'Değerlendirildi' }).disabled).toBe(true);
    fireEvent.change(p.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: ' Yeniden ölçüldü ' } });
    v.kapat = () => { v.etkiler = []; return json(200, { tamam: true }); };
    fireEvent.click(p.getByRole('button', { name: 'Değerlendirildi' }));
    expect(await screen.findByText('Kumpas ORN-KMP-03: ölçümler değerlendirildi. Burada bitirilecek başka iş kalmadı.')).toBeTruthy();
    const istek = s.fetch.mock.calls.find(([a]) => String(a).endsWith('/kapat'))![1] as RequestInit;
    expect(JSON.parse(String(istek.body))).toEqual({ sonOlcumId: 77, oncekiUygun: '2026-01-10', gerekce: 'Yeniden ölçüldü' });
    expect(new Headers(istek.headers).get('istek-kimligi')).toBeTruthy();
    expect(screen.queryByText('Kumpas ORN-KMP-03')).toBeNull();
  });

  it('uzun listede ilk on ölçüm görünür, kalanı istenince açılır', async () => {
    ac(MUHENDIS, { etkiler: [ETKI], olcumler: Array.from({ length: 32 }, (_, i) => olcum(i + 1, true)) });
    const { p } = await paneliAc();
    const grup = within(await p.findByRole('region', { name: 'Bu aletle ölçülenler' }));
    expect(grup.getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(grup.getByRole('button', { name: '22 ölçüm daha göster' }));
    expect(grup.getAllByRole('listitem')).toHaveLength(32);
    expect(grup.queryByRole('button')).toBeNull();
  });

  it('arada yeni ölçüm geldiyse nedeni yazar, gerekçe silinmez', async () => {
    ac(MUHENDIS, { etkiler: [ETKI], kapat: () => json(409, { kod: 'CAKISMA', mesaj: 'Bu arada yeni ölçüm geldi; listeye yeniden bakın.' }) });
    const { p } = await paneliAc();
    const alan = await p.findByRole<HTMLTextAreaElement>('textbox', { name: /Gerekçe/ });
    fireEvent.change(alan, { target: { value: 'Yeniden ölçüldü' } });
    fireEvent.click(p.getByRole('button', { name: 'Değerlendirildi' }));
    expect(await p.findByText('Bu arada yeni ölçüm geldi; listeye yeniden bakın.')).toBeTruthy();
    expect(alan.value).toBe('Yeniden ölçüldü');
  });

  it('onay yetkisi olmayan ölçümleri görür, kapatamaz', async () => {
    ac(OKUYAN, { etkiler: [ETKI] });
    const { p } = await paneliAc();
    expect(await p.findByText('Bu işi kalite onay yetkisi olan kişi kapatır.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Değerlendirildi' })).toBeNull();
  });
});

it('ileri tarihli kayıt eksi gün beklemez: bugünkü kaydın arkasına düşmez', async () => {
  ac(MUHENDIS, { etkiler: [{ ...ETKI, tarih: '2026-03-06' }, { ...ETKI, kayitId: 10, aletNo: 'ORN-KMP-04', tarih: '2026-03-04' }] });
  await isSatiri('ORN-KMP-04');
  const sira = within(screen.getByRole('table', { name: 'Kalite işleri' })).getAllByRole('row').map((r) => /ORN-KMP-0\d/.exec(r.textContent)?.[0]).filter(Boolean);
  expect(sira).toEqual(['ORN-KMP-03', 'ORN-KMP-04']);
});

describe('ölçüm panelinde alet seçimi', () => {
  const IS: KmOlcumIsi = {
    numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', ilkParca: false, neden: 'Her 20 parça',
    parcaSayisi: 40, kritik: false, isteyen: null, istendi: '2026-03-04T06:35:00Z', emirBitti: false, beklenen: 2, girilen: 0, sinirDisi: 0,
  };
  const olcu = (no: number): KmIsOlcusu => ({ balonId: 100 + no, no, nominal: `Ø${String(no * 10)}`, alt: '9.95', ust: '10.05', kritik: false, son: null, yanlislar: [] });
  const alet = (id: number, no: string, ek: object = {}) => ({ id, no, tur: 'Kumpas', periyotGun: 365, sonKalibrasyon: '2026-02-01', kullanimDisi: false, ...ek });
  let gecen = 0;
  const panel = async (k: TestKullanicisi) => {
    vi.spyOn(performance, 'now').mockImplementation(() => (gecen += 10_000));
    const s = kmAc('', k, {}, {
      uc: (yontem, yol) => {
        if (yontem === 'POST') return /\/olcumler\/yaz$/.test(yol) ? json(200, { olcumler: [] }) : null;
        if (yol === '/kalite-merkezi/olcum-isleri') return json(200, { isler: [IS] });
        if (yol === '/kalite-merkezi/olcum-isleri/41') return json(200, { is: IS, olculer: [olcu(1), olcu(2)], sonOlcumId: null });
        if (yol === '/olcu-aletleri') return json(200, { aletler: [alet(3, 'ORN-KMP-03'), alet(4, 'ORN-KMP-04', { sonKalibrasyon: '2024-01-01' }), alet(5, 'ORN-KMP-05', { kullanimDisi: true })] });
        return null;
      },
    });
    await isAc();
    const p = within(await screen.findByRole('dialog', { name: 'Ölçüm · ORN-UE-0007 · Op 20' }));
    await p.findByText('Ø10');
    const giden = () => s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcumler/yaz')).map(([, i]) => (JSON.parse(String((i as RequestInit).body)) as { olcumler: unknown }).olcumler);
    const gir = async () => {
      const alan = await p.findByRole('textbox', { name: /Ölçülen|Değer/ });
      fireEvent.change(alan, { target: { value: '10,01' } });
      fireEvent.click(p.getByRole('button', { name: /^Kaydet/ }));
    };
    return { p, giden, gir };
  };

  it('geçerli aletler seçilir; seçilmeden ölçü yine yazılır, seçilince sonraki ölçüye aletin kimliği gider', async () => {
    const { p, giden, gir } = await panel({ ...MUAYENECI, kullanici: { ...MUAYENECI.kullanici, islemler: [...MUAYENECI.kullanici.islemler, 'kalibrasyon.oku'] } });
    const secim = await p.findByRole<HTMLSelectElement>('combobox', { name: /Ölçü aleti/ });
    expect([...secim.options].map((o) => o.textContent)).toEqual(['Seçilmedi', 'ORN-KMP-03 · Kumpas']);
    fireEvent.click(p.getByRole('button', { name: 'Ölç' }));
    await gir();
    await waitFor(() => { expect(giden()).toEqual([[{ balonId: 101, deger: '10.01' }]]); });
    fireEvent.change(secim, { target: { value: 'tmi-alet-3' } });
    await gir();
    await waitFor(() => { expect(giden()[1]).toEqual([{ balonId: 102, deger: '10.01', aletId: 3 }]); });
  });

  it('ölçü aletlerini görme yetkisi olmayanda alan çıkmaz, ölçü yazılır', async () => {
    const { p, giden, gir } = await panel(MUAYENECI);
    expect(p.queryByRole('combobox', { name: /Ölçü aleti/ })).toBeNull();
    fireEvent.click(p.getByRole('button', { name: 'Ölç' }));
    await gir();
    await waitFor(() => { expect(giden()).toHaveLength(1); });
  });
});
