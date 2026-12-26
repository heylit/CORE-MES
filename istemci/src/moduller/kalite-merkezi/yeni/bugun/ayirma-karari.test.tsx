import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmAyirma, KmAyirmaAyrintisi, KmAyirmaKarariCevabi, KmAyirmaOnizlemesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { kmAc, MUHENDIS, OKUYAN } from '../test-ortak.tsx';
import { ayirmaSecenekleri } from './AyirmaKarari.tsx';

// 4877 D3c: sınır dışı ölçümle ayrılan parçanın kararı. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const satir = (ek: Partial<KmAyirma> = {}): KmAyirma => ({
  id: 5, uretimEmriId: 7, emirNo: 'ORN-UE-0007', parcaNo: 'ORN-P-01', isEmriId: 70, opNo: 20, makine: { id: 3, ad: 'ORN torna' }, balonNo: 2, nominal: 'Ø20', alt: '19.98', ust: '20.02',
  deger: '20.5', nitel: null, olcumZamani: '2026-03-04T06:35:00Z', kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z', acik: 8, sonradanSayilan: 0, kalan: [{ yer: 'sonraki-adim', adet: 3 }], neden: null, ...ek,
});
const ayrinti = (ek: Partial<KmAyirmaAyrintisi> = {}): KmAyirmaAyrintisi => ({
  ...satir(ek), lotlar: [{ refakatPartisiId: null, etiket: null, adet: 8 }], yerinde: 8, yolda: 0, hataliYolu: 'hatali', hurdaNedenleri: [{ kod: 'ORN-CZ', ad: 'Çizik' }], kararlar: [], adimlar: [], ...ek,
});
const CEVAP: KmAyirmaKarariCevabi = { karar: 'saglam', acik: 0, uyari: null, ncr: null, hedefEmir: null };

interface Sunucu { a: KmAyirmaAyrintisi | null; onizleme?: (yol: string) => KmAyirmaOnizlemesi; yaz?: (govde: unknown) => Response }
function ac(v: Sunucu, k = MUHENDIS) {
  const s = kmAc('', k, {}, {
    uc: (yontem, yol, govde) => {
      if (yontem === 'POST' && yol.startsWith('/kalite-merkezi/ayirmalar/5/')) { s.yazmalar.push({ yol, govde }); return v.yaz!(govde); }
      if (yol === '/kalite-merkezi/ayirmalar') return json(200, { ayirmalar: v.a === null ? [] : [v.a] });
      if (yol === '/kalite-merkezi/ayirmalar/5') return v.a === null ? json(200, ayrinti({ acik: 0, kalan: [], neden: null, lotlar: [], yerinde: 0 })) : json(200, v.a);
      if (yol.startsWith('/kalite-merkezi/ayirmalar/5/onizleme')) return json(200, v.onizleme!(yol));
      return null;
    },
  });
  return s;
}
const satiri = async () => (await within(await screen.findByRole('table', { name: 'Kalite işleri' })).findByText('ORN-UE-0007 · Op 20')).closest('tr')!;
const pencere = async (hazir: string | RegExp = 'Sağlam') => {
  const p = within(await screen.findByRole('dialog', { name: 'Ayrılan parça · ORN-UE-0007 · Op 20' }));
  await p.findByRole('button', { name: hazir });
  return p;
};
const karar = (p: ReturnType<typeof within>, ad: RegExp) => { fireEvent.click(p.getByRole('button', { name: ad })); };
const gonder = async (p: ReturnType<typeof within>, ad: string) => {
  await waitFor(() => { expect(p.getByRole('button', { name: ad })).toHaveProperty('disabled', false); }, { timeout: 3000 });
  fireEvent.click(p.getByRole('button', { name: ad }));
};

describe('ayrılan parçanın kararı', () => {
  it('seçenek bekleyen parçaya ve ayrılmayana göre çıkar; kapanmış emirde yeniden ayrılmaz', () => {
    const ad = (ek: Partial<KmAyirmaAyrintisi>) => ayirmaSecenekleri(ayrinti(ek)).flatMap((g) => g.secenekler.map((x) => x.deger));
    expect(ad({ kalan: [] })).toEqual(['saglam', 'hatali']);
    expect(ad({})).toEqual(['saglam', 'hatali', 'ayir', 'incelendi']);
    expect(ad({ acik: 0, kalan: [], neden: 'emirKapandi' })).toEqual(['incelendi']);
    expect(ad({ acik: 0, kalan: [] })).toEqual([]);
  });

  it('şeritteki İşler sayısı ayrılan parçayı da sayar: listedeki satır sayısıyla aynıdır', async () => {
    const s = ac({ a: ayrinti() });
    await satiri();
    const n = within(screen.getByRole('table', { name: 'Kalite işleri' })).getAllByRole('row').length - 1;
    await waitFor(() => { expect(s.serit.sayaclar).toMatchObject({ today: n }); });
  });

  it('satır adedi, ölçüyü ve ayrılmayanı yazar; onay yetkisi olmayandan liste istenmez', async () => {
    ac({ a: ayrinti() });
    const s = within(await satiri());
    expect([s.getByText('Ayrılan parça'), s.getByText('8 parça ayrıldı'), s.getByText('Balon 2: 20,5'), s.getByText('20 dk bekliyor'), s.getByText(/3 adet sonraki adımda/)].length).toBe(5);
    cleanup();
    const o = ac({ a: ayrinti() }, OKUYAN);
    await screen.findByText(/Bekleyen iş yok/);
    expect(o.fetch.mock.calls.some(([a]) => String(a).includes('/ayirmalar'))).toBe(false);
  });

  it('adedin bir kısmı sağlam denir, kalanı aynı pencerede bekler; hatalı için neden ister', async () => {
    const v: Sunucu = { a: ayrinti({ kalan: [] }) };
    const s = ac(v);
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    let p = await pencere(/^Sağlam/);
    expect(p.getByText('Ne yapılacağını seçin.')).toBeTruthy();
    karar(p, /^Sağlam/);
    fireEvent.change(p.getByLabelText('Adet'), { target: { value: '9' } });
    expect(p.getByText('1 ile 8 arasında tam sayı yazın.')).toBeTruthy();
    fireEvent.change(p.getByLabelText('Adet'), { target: { value: '5' } });
    expect(p.getByText('5 adet sağlam sayılır, sonraki adıma geçebilir. Kalan 3 adet karar bekler.')).toBeTruthy();
    v.yaz = () => { v.a = ayrinti({ kalan: [], acik: 3, yerinde: 3, lotlar: [{ refakatPartisiId: null, etiket: null, adet: 3 }] }); return json(200, { ...CEVAP, acik: 3 }); };
    await gonder(p, 'Sağlam: 5 adet');
    expect(await screen.findByText('ORN-UE-0007 · Op 20: 5 adet sağlam, üretime döndü; 3 adet karar bekliyor')).toBeTruthy();
    p = await pencere(/^Hatalı/);
    karar(p, /^Hatalı/);
    expect(p.getByText('Hatanın nedenini seçin.')).toBeTruthy();
    fireEvent.change(p.getByRole('combobox', { name: /Hatanın nedeni/ }), { target: { value: 'ORN-CZ' } });
    v.yaz = () => { v.a = null; return json(200, { ...CEVAP, karar: 'hatali', hedefEmir: { id: 71, emirNo: 'ORN-UE-0007-K1' } }); };
    await gonder(p, 'Hatalı: 3 adet');
    expect(await screen.findByText(/3 adet hatalı; kararı Hatalı parça işinde verilir\. Burada/)).toBeTruthy();
    expect(s.yazmalar.map((y) => y.govde)).toEqual([{ karar: 'saglam', adet: 5 }, { karar: 'hatali', hurdaNedeniKodu: 'ORN-CZ', adet: 3 }]);
  });

  it('birden çok lotta bir kısmına karar verirken lot ister; ilerleyen parça hatalı yazılamaz', async () => {
    const v: Sunucu = { a: ayrinti({ kalan: [], lotlar: [{ refakatPartisiId: 41, etiket: 'ORN-L1', adet: 5 }, { refakatPartisiId: null, etiket: null, adet: 3 }], yerinde: 2, hataliYolu: 'red' }) };
    const s = ac(v);
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Sağlam/);
    expect(p.getByText('6 adet sonraki adıma geçmiş ya da taşınmış')).toBeTruthy();
    karar(p, /^Sağlam/);
    fireEvent.change(p.getByLabelText('Adet'), { target: { value: '4' } });
    expect(p.getByText('Lotu seçin.')).toBeTruthy();
    karar(p, /^Hatalı/);
    fireEvent.change(p.getByLabelText('Lot'), { target: { value: '41' } });
    fireEvent.change(p.getByRole('combobox', { name: /Hatanın nedeni/ }), { target: { value: 'ORN-CZ' } });
    expect(p.getByLabelText<HTMLInputElement>('Adet').value).toBe('2');
    expect(p.getByText('2 adet reddedilir, uygunsuzluk açılır. Kalan 6 adet karar bekler.')).toBeTruthy();
    v.yaz = () => json(200, { ...CEVAP, karar: 'red', acik: 6, ncr: { kimlik: 'ncr-1', no: 'NCR-2026-0007' } });
    await gonder(p, 'Hatalı: 2 adet');
    expect(await screen.findByText('ORN-UE-0007 · Op 20: 2 adet reddedildi, uygunsuzluk NCR-2026-0007 açıldı; 6 adet karar bekliyor')).toBeTruthy();
    expect(s.yazmalar.map((y) => y.govde)).toEqual([{ karar: 'hatali', hurdaNedeniKodu: 'ORN-CZ', adet: 2, refakatPartisiId: 41 }]);
  });

  it('ayrılmayan gerekçeyle kapatılır', async () => {
    const v: Sunucu = { a: ayrinti({ acik: 0, lotlar: [], yerinde: 0 }) };
    const s = ac(v);
    expect(within(await satiri()).getByText('Ayrılmayan parça')).toBeTruthy();
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Ayrılmayanı kapat/);
    expect(p.queryByRole('button', { name: /^Sağlam/ })).toBeNull();
    karar(p, /^Ayrılmayanı kapat Bakıldı/);
    expect(p.getByText('Gerekçe yazın.')).toBeTruthy();
    fireEvent.change(p.getByLabelText(/Gerekçe/), { target: { value: 'ORN sonraki adımda ölçüldü' } });
    v.yaz = () => { v.a = null; return json(200, { ...CEVAP, karar: 'incelendi' }); };
    await gonder(p, 'Ayrılmayanı kapat');
    expect(await screen.findByText(/ayrılmayan parça kapatıldı\. Burada/)).toBeTruthy();
    expect(s.yazmalar.map((y) => y.govde)).toEqual([{ karar: 'incelendi', gerekce: 'ORN sonraki adımda ölçüldü' }]);
  });

  it('makinesi bilinmeyen ölçümde makine seçilir, ön izlenen adet ayrılır; pencere kalan kararla sürer', async () => {
    const v: Sunucu = {
      a: ayrinti({ acik: 0, lotlar: [], yerinde: 0, kalan: [], neden: 'makine', makine: null, adimlar: [{ isEmriId: 70, opNo: 20, ad: 'Tornalama', makineler: [{ id: 3, ad: 'ORN torna' }, { id: 4, ad: 'ORN freze' }] }] }),
      onizleme: () => ({ ayrilacak: 6, kalan: [], neden: null, yerler: [{ yer: 'ORN raf', adet: 6 }], baskaMakine: true }),
    };
    const s = ac(v);
    expect(within(await satiri()).getByText('Ayrılamadı')).toBeTruthy();
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Yeniden ayır/);
    karar(p, /^Yeniden ayır/);
    expect(p.getByText('İş emrini ve makineyi seçin.')).toBeTruthy();
    fireEvent.change(p.getByLabelText('Makine'), { target: { value: '4' } });
    expect(await p.findByText('ORN raf: 6 adet')).toBeTruthy();
    expect(s.fetch.mock.calls.some(([a]) => String(a).endsWith('/onizleme?isEmriId=70&makineId=4'))).toBe(true);
    v.yaz = () => { v.a = ayrinti({ acik: 6, kalan: [] }); return json(200, v.onizleme!('')); };
    await gonder(p, '6 parçayı ayır');
    expect(await screen.findByText('ORN-UE-0007 · Op 20: 6 parça ayrıldı')).toBeTruthy();
    await pencere(/^Sağlam/);
    expect(s.yazmalar.map((y) => y.govde)).toEqual([{ isEmriId: 70, makineId: 4, gorulen: { ayrilacak: 6, kalan: [] } }]);
  });

  it('pencere açıkken ayrılan parça ölçülmemiştir: karara kendiliğinden girmez, azalan adet iner', async () => {
    const v: Sunucu = { a: ayrinti({ kalan: [] }), yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'ORN çakışma' }) };
    const s = ac(v);
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Sağlam/);
    karar(p, /^Sağlam/);
    v.a = ayrinti({ kalan: [], acik: 10, yerinde: 10, lotlar: [{ refakatPartisiId: null, etiket: null, adet: 10 }] });
    await gonder(p, 'Sağlam: 8 adet');
    expect(await p.findByText('Pencere açıkken 2 adet daha ayrıldı, bu karara girmez')).toBeTruthy();
    expect(p.getByText('8 adet sağlam sayılır, sonraki adıma geçebilir. Kalan 2 adet karar bekler.')).toBeTruthy();
    v.a = ayrinti({ kalan: [], acik: 6, yerinde: 6, lotlar: [{ refakatPartisiId: null, etiket: null, adet: 6 }] });
    await gonder(p, 'Sağlam: 8 adet');
    expect(await p.findByRole('button', { name: 'Sağlam: 6 adet' })).toBeTruthy();
    v.a = ayrinti({ kalan: [], acik: 9, yerinde: 9, lotlar: [{ refakatPartisiId: null, etiket: null, adet: 9 }] });
    await gonder(p, 'Sağlam: 6 adet');
    expect(await p.findByText('Pencere açıkken 3 adet daha ayrıldı, bu karara girmez')).toBeTruthy();
    expect(s.yazmalar.map((y) => y.govde)).toEqual([{ karar: 'saglam', adet: 8 }, { karar: 'saglam', adet: 8 }, { karar: 'saglam', adet: 6 }]);
  });

  it('yoldaki parçanın kararı teslim alınınca verilir', async () => {
    const v: Sunucu = { a: ayrinti({ kalan: [], yerinde: 5, yolda: 3 }) };
    ac(v);
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Sağlam/);
    expect(p.getByText('3 adet, kararı teslim alınınca verilir')).toBeTruthy();
    expect(p.queryByText(/sonraki adıma geçmiş/)).toBeNull();
    karar(p, /^Sağlam/);
    expect(p.getByRole('button', { name: 'Sağlam: 5 adet' })).toBeTruthy();
  });

  it('karar reddedilince neden yazar, yazılan silinmez; kararı başkası verdiyse söyler', async () => {
    const v: Sunucu = { a: ayrinti({ kalan: [] }) };
    ac(v);
    fireEvent.click(within(await satiri()).getByRole('button', { name: 'Karar ver' }));
    const p = await pencere(/^Sağlam/);
    karar(p, /^Sağlam/);
    fireEvent.change(p.getByLabelText('Gerekçe'), { target: { value: 'ORN mastarla bakıldı' } });
    v.yaz = () => json(409, { kod: 'CAKISMA', mesaj: 'Karar bekleyen 3 adet var; 8 adede karar verilemez.' });
    await gonder(p, 'Sağlam: 8 adet');
    expect(await p.findByText('Karar bekleyen 3 adet var; 8 adede karar verilemez.')).toBeTruthy();
    expect(p.getByLabelText<HTMLTextAreaElement>('Gerekçe').value).toBe('ORN mastarla bakıldı');
    v.a = null;
    await gonder(p, 'Sağlam: 8 adet');
    expect(await p.findByText('Bu iş bitti: karar bekleyen parça kalmadı')).toBeTruthy();
  });
});
