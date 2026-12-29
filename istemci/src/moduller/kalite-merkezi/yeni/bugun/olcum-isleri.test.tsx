import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmIlkParcaOlculeriCevabi, KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi } from '../test-ortak.tsx';
import { beklemeMetni, gosterilenOlcumIsleri, numuneKararlari, olculenMetni, olcumSatiri, olcuSiniri, sonrakiEksik } from './olcum-kurallari.ts';

// 4877 D1. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const IS: KmOlcumIsi = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: true, isteyen: 'Deneme Operatör', istendi: '2026-03-04T06:35:00Z', emirBitti: false, beklenen: 2, girilen: 2, sinirDisi: 0,
};
const olcu = (no: number, deger: string | null, uygun = true): KmIsOlcusu => ({
  balonId: 100 + no, no, nominal: `Ø${String(no * 10)}`, alt: '9.95', ust: '10.05', kritik: no === 1,
  son: deger === null ? null : { deger, nitel: null, uygun, kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z', kaynak: 'operator', olcumId: 900 + no, cevap: null, cevaplayabilir: false },
  yanlislar: [],
});
const EMIR: KmIlkParcaBekleyenCevabi['emirler'][number] = {
  uretimEmriId: 7, isEmriId: 70, opNo: 20, emirNo: 'ORN-UE-0007', parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', adet: 20, kararBekleyenAdet: 6,
  olcu: { durum: 'tam', beklenen: 2, girilen: 2, sinirDisi: 0, gerekceGerekli: false, olcen: 'Deneme Operatör', sonOlcumId: 90 },
};

// Ortak ölçü girişi çift basışı 400 ms'lik aralıkla eler; testte her okuma ilerler.
let gecen = 0;
const basisiAyir = () => { vi.spyOn(performance, 'now').mockImplementation(() => (gecen += 10_000)); };

interface Sunucu { yaz?: () => Response | Promise<Response>; isler?: KmOlcumIsi[]; olculer?: KmIsOlcusu[]; bitti?: boolean; emirler?: typeof EMIR[]; ilk?: KmIlkParcaOlculeriCevabi; karar?: () => Response; iste?: () => Promise<Response> }
function ac(k: TestKullanicisi, v: Sunucu) {
  return kmAc('', k, {}, {
    uc: (yontem, yol) => {
      if (yontem === 'POST' && v.yaz !== undefined && /\/olcumler\/yaz$/.test(yol)) return v.yaz();
      if (yontem === 'POST' && v.iste !== undefined && /\/numuneler\/iste$/.test(yol)) return v.iste();
      if (yontem === 'POST') return v.karar !== undefined && /\/karar$/.test(yol) ? v.karar() : null;
      if (yol === '/kalite-merkezi/olcum-isleri') return json(200, { isler: v.isler ?? [] });
      if (yol === '/kalite-merkezi/olcum-isleri/41') {
        return v.bitti ? json(404, { kod: 'BULUNAMADI', mesaj: 'Bu iş bitti: kararı verilmiş ya da emri kapanmış.' }) : json(200, { is: v.isler![0], olculer: v.olculer ?? [olcu(1, '10.01'), olcu(2, '9.98')], sonOlcumId: 90 });
      }
      if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json(200, { emirler: v.emirler ?? [] });
      if (yol === '/kalite-merkezi/ilk-parca/7/olculer?isEmriId=70') return json(200, v.ilk ?? { malzemeNo: 5, opNo: 20, numuneId: 41, olculer: [olcu(1, '10.01'), olcu(2, '9.98')], sonOlcumId: 90 });
      return null;
    },
  });
}
const tablo = async () => screen.findByRole('table', { name: 'Kalite işleri' });

describe('ölçüm işi kuralları', () => {
  it('karar düğmeleri ölçüye göre: eksikte onay yok, sınır dışında yalnız sapma, ilk parçada karar ilk parça satırındadır', () => {
    const d = (ek: Partial<KmOlcumIsi>, y = true) => numuneKararlari({ ...IS, ...ek }, y).dugmeler.map((x) => x.karar);
    expect(d({ girilen: 0 })).toEqual([]);
    expect(d({ girilen: 1 })).toEqual(['ret']);
    expect(d({})).toEqual(['ret', 'onay']);
    expect(d({ sinirDisi: 1 })).toEqual(['ret', 'sapma']);
    expect(d({}, false)).toEqual([]);
    expect(d({ ilkParca: true })).toEqual([]);
    expect(d({ ilkParca: true, emirBitti: true })).toEqual(['ret', 'onay']);
  });

  it('aynı adımın ilk parça satırı varsa numunesi ikinci satır olmaz; başka adımınki ve periyodik numune kalır', () => {
    const isler = [{ ...IS, numuneId: 1, ilkParca: true }, { ...IS, numuneId: 2, ilkParca: true, opNo: 30 }, { ...IS, numuneId: 3 }];
    expect(gosterilenOlcumIsleri(isler, [EMIR]).map((i) => i.numuneId)).toEqual([2, 3]);
    expect(gosterilenOlcumIsleri(isler, [])).toHaveLength(3);
  });

  it('sıradaki eksik ölçü: ölçülenden sonra, sonra baştan; kaydı süren ölçü atlanır; mastar nitel yazılır', () => {
    const l = [olcu(1, null), olcu(2, '10'), olcu(3, null), olcu(4, null)];
    expect([sonrakiEksik(l, null, new Set()), sonrakiEksik(l, 101, new Set()), sonrakiEksik(l, 104, new Set()), sonrakiEksik(l, 101, new Set([103])), sonrakiEksik([olcu(1, null)], 101, new Set())])
      .toEqual([101, 103, 101, 104, null]);
    expect(olcumSatiri(olcu(1, null), { v: 10.01, ok: true })).toEqual({ balonId: 101, deger: '10.01' });
    expect(olcumSatiri({ ...olcu(1, null), alt: null, ust: null }, { v: 'NOK', ok: false })).toEqual({ balonId: 101, nitel: 'gecmez' });
  });

  it('metinler: sınır, ölçülen, bekleme', () => {
    expect(olcuSiniri({ alt: '9.95', ust: '10.05' })).toBe('9,95 – 10,05');
    expect(olcuSiniri({ alt: null, ust: null })).toBe('Geçer / geçmez');
    expect(olculenMetni(null)).toBe('Ölçülmedi');
    expect(olculenMetni({ deger: null, nitel: 'gecmez' })).toBe('Geçmez');
    expect([beklemeMetni('2026-03-04T06:35:00Z', SABIT_AN), beklemeMetni('2026-03-04T02:00:00Z', SABIT_AN), beklemeMetni('2026-03-01T02:00:00Z', SABIT_AN)])
      .toEqual(['25 dk bekliyor', '5 sa bekliyor', '3 gün bekliyor']);
  });
});

describe('bekleyen ölçüm satırı', () => {
  it('listede görünür; panel ölçülen değerleri gösterir, onay görülen son ölçüyle gider ve satır düşer', async () => {
    const v: Sunucu = { isler: [IS] };
    const s = ac(MUHENDIS, v);
    const t = await tablo();
    const satir = (await within(t).findByText('ORN-UE-0007 · Op 20')).closest('tr')!;
    expect(within(satir).getByText('Her 20 parça')).toBeTruthy();
    expect(within(satir).getByText('2/2 ölçü')).toBeTruthy();
    expect(within(satir).getByText('25 dk bekliyor')).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Aç' }));
    const p = within(await screen.findByRole('dialog', { name: 'Ölçüm · ORN-UE-0007 · Op 20' }));
    expect(await p.findByText('10,01')).toBeTruthy();
    v.karar = () => { s.yazmalar.push({ yol: 'karar', govde: null }); v.isler = []; return json(200, { numune: {} }); };
    fireEvent.click(p.getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText('ORN-UE-0007 · Op 20: Numune onaylandı. Burada bitirilecek başka iş kalmadı.')).toBeTruthy();
    const istek = s.fetch.mock.calls.find(([a]) => String(a).endsWith('/studyo/numuneler/41/karar'))![1] as RequestInit;
    expect(JSON.parse(String(istek.body))).toEqual({ karar: 'onay', sonOlcumId: 90 });
    await waitFor(() => { expect(screen.queryByText('ORN-UE-0007 · Op 20')).toBeNull(); });
  });

  it('ret gerekçesiz gitmez; başkası bitirdiyse panel "Bu iş bitti" der ve karar sunmaz', async () => {
    const v: Sunucu = { isler: [IS], karar: () => { v.bitti = true; return json(409, { kod: 'CAKISMA', mesaj: 'Bu numunenin kararı verilmiş.' }); } };
    const s = ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Aç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Reddet' }));
    expect(await p.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(s.fetch.mock.calls.some(([a]) => String(a).endsWith('/karar'))).toBe(false);
    fireEvent.change(p.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'Çap büyük' } });
    fireEvent.click(p.getByRole('button', { name: 'Reddet' }));
    expect(await p.findByText(/^Bu iş bitti/)).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Reddet' })).toBeNull();
  });

  it('yazan ama onaylamayan ölçer, karar düğmesi görmez; yalnız okuyan "Ölç" görmez', async () => {
    const v: Sunucu = { isler: [{ ...IS, girilen: 1 }], olculer: [olcu(1, '10.2', false), olcu(2, null)] };
    ac(MUAYENECI, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Ölç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    expect(await p.findByRole('button', { name: 'Ölç' })).toBeTruthy();
    expect(p.getByText('Kararı kalite onay yetkisi olan kişi verir.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Reddet' })).toBeNull();
    cleanup();
    ac(OKUYAN, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Aç' }));
    const q = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    expect(await q.findByText('Ölçülmedi')).toBeTruthy();
    expect(q.queryByRole('button', { name: 'Ölç' })).toBeNull();
  });
});

describe('ölçü satırından giriş', () => {
  it('"Ölç" ilk eksik ölçüyü açar; kayıt numuneyle gider, sıradaki eksik açılır; kaydı dönmeden karar verilmez', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [{ ...IS, girilen: 0 }], olculer: [olcu(1, null), olcu(2, null)] };
    v.yaz = () => { v.isler = [{ ...IS, girilen: 1 }]; v.olculer = [olcu(1, '10.01'), olcu(2, null)]; return json(200, { olcumler: [] }); };
    const s = ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Ölç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,01' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(p.getByRole('button', { name: /Ø20/ }).getAttribute('aria-expanded')).toBe('true');
    expect(await p.findByText(/Deneme Operatör \(operatör\)/)).toBeTruthy();
    const istek = s.fetch.mock.calls.find(([a]) => String(a).endsWith('/olcumler/yaz'))![1] as RequestInit;
    expect(JSON.parse(String(istek.body))).toEqual({ uretimEmriId: 7, numuneId: 41, olcumler: [{ balonId: 101, deger: '10.01' }] });
    await waitFor(() => { expect((p.getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(false); });
  });

  it('sınır dışı değer sorulmadan gitmez; kaydedilemeyen değer satırda kalır, karar kapanır ve yeniden gönderilir', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [IS], yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme reddi.' }) };
    const s = ac(MUHENDIS, v);
    const yazilan = () => s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcumler/yaz')).length;
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Aç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: /Ø20/ }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,2' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(yazilan()).toBe(0);
    // Soru açıkken görülen değer kayıtlı değildir: karar verilmez, panel sormadan kapanmaz.
    for (const ad of ['Reddet', 'Onayla']) expect((p.getByRole('button', { name: ad }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(p.getByRole('button', { name: 'Kapat' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Ölçü kaydedilmedi' })).getByRole('button', { name: 'Geri dön' }));
    fireEvent.click(p.getByRole('button', { name: 'Doğru, kaydet' }));
    expect(await p.findByText('Kaydedilmedi. Deneme reddi.')).toBeTruthy();
    expect(p.getByText('10,2')).toBeTruthy();
    expect((p.getByRole('button', { name: 'Onayla' }) as HTMLButtonElement).disabled).toBe(true);
    expect(p.getByText('Kaydedilmemiş ölçü var: 1')).toBeTruthy();
    v.yaz = () => { v.isler = [{ ...IS, sinirDisi: 1 }]; v.olculer = [olcu(1, '10.01'), olcu(2, '10.2', false)]; return json(200, { olcumler: [] }); };
    fireEvent.click(p.getByRole('button', { name: 'Yeniden kaydet' }));
    expect(((await p.findByRole('button', { name: 'Sapmayla onayla' })) as HTMLButtonElement).disabled).toBe(false);
    expect(p.queryByText(/Kaydedilmedi/)).toBeNull();
  });
});

describe('ölçü satırından giriş: sıra ve kapanış', () => {
  it('cevabı geç gelen ölçü başka ölçünün yenilemesinde zaten görünmüşse karar düğmeleri kapalı kalmaz', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [{ ...IS, girilen: 0 }], olculer: [olcu(1, null), olcu(2, null)] };
    let birak = (): void => undefined;
    v.yaz = () => new Promise<Response>((r) => { birak = () => { r(json(200, { olcumler: [] })); }; });
    ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Ölç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    const yaz = (deger: string) => { fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: deger } }); fireEvent.click(p.getByRole('button', { name: 'Kaydet' })); };
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    yaz('10,01');
    await waitFor(() => { expect(p.getByRole('button', { name: /Ø20/ }).getAttribute('aria-expanded')).toBe('true'); });
    await new Promise((r) => { setTimeout(r, 50); });
    v.yaz = () => { v.isler = [IS]; v.olculer = [olcu(1, '10.01'), olcu(2, '10.02')]; return json(200, { olcumler: [] }); };
    yaz('10,02');
    await waitFor(() => { expect(p.getAllByText(/Deneme Operatör \(operatör\)/)).toHaveLength(2); });
    birak();
    await waitFor(() => { expect((p.getByRole('button', { name: 'Onayla' }) as HTMLButtonElement).disabled).toBe(false); });
  });

  it('kapatma sorusu, kayıt bitip kalktıktan sonra yeni ölçü yazılırken kendiliğinden yeniden çıkmaz', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [{ ...IS, girilen: 0 }], olculer: [olcu(1, null), olcu(2, null)] };
    let birak = (): void => undefined;
    v.yaz = () => new Promise<Response>((r) => { birak = () => { v.olculer = [olcu(1, '10.01'), olcu(2, null)]; r(json(200, { olcumler: [] })); }; });
    ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Ölç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,01' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await new Promise((r) => { setTimeout(r, 50); });
    fireEvent.click(p.getByRole('button', { name: /Kapat/ }));
    expect(await screen.findByRole('button', { name: 'Kaydetmeden kapat' })).toBeTruthy();
    birak();
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Kaydetmeden kapat' })).toBeNull(); });
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '1' } });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(screen.queryByRole('button', { name: 'Kaydetmeden kapat' })).toBeNull();
  });

  it('panel kapandıktan sonra kaydedilemeyen ölçü söylenir', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [{ ...IS, girilen: 0 }], olculer: [olcu(1, null), olcu(2, null)] };
    let birak = (): void => undefined;
    v.yaz = () => new Promise<Response>((r) => { birak = () => { r(json(409, { kod: 'CAKISMA', mesaj: 'Deneme reddi.' })); }; });
    ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Ölç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,01' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await new Promise((r) => { setTimeout(r, 50); });
    fireEvent.click(p.getByRole('button', { name: /Kapat/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: /^Ölçüm/ })).toBeNull(); });
    birak();
    expect(await screen.findByText(/Deneme reddi/)).toBeTruthy();
  });

  it('kaydı süren ölçü varken karar kapalıdır, o ölçü yeniden yazılmaz ve sıradaki eksik sayılmaz', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [IS], olculer: [olcu(1, null), olcu(2, null)], yaz: () => new Promise<Response>(() => undefined) };
    const s = ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Aç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    const yaz = (deger: string) => { fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: deger } }); fireEvent.click(p.getByRole('button', { name: 'Kaydet' })); };
    const acikMi = (ad: RegExp) => p.getByRole('button', { name: ad }).getAttribute('aria-expanded');
    fireEvent.click(await p.findByRole('button', { name: /Ø20/ }));
    expect((p.getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(false);
    yaz('10,02');
    expect(acikMi(/Ø10/)).toBe('true');
    expect((p.getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(true);
    yaz('10,01');
    expect([acikMi(/Ø10/), acikMi(/Ø20/)]).toEqual(['false', 'false']);
    await waitFor(() => { expect(s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcumler/yaz'))).toHaveLength(2); });
    fireEvent.click(p.getByRole('button', { name: /Ø20/ }));
    yaz('10,03');
    expect(p.getByText('Önceki değer kaydediliyor.')).toBeTruthy();
    expect(s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcumler/yaz'))).toHaveLength(2);
  });

  it('sınır dışı ölçüden sonra sıradaki açılmaz; "Vazgeç" kaydedilemeyen değeri bırakır ve kararı açar', async () => {
    basisiAyir();
    const v: Sunucu = { isler: [IS], olculer: [olcu(1, null), olcu(2, null)], yaz: () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme reddi.' }) };
    ac(MUHENDIS, v);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Aç' }));
    const p = within(await screen.findByRole('dialog', { name: /^Ölçüm/ }));
    fireEvent.click(await p.findByRole('button', { name: /Ø10/ }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,2' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    fireEvent.click(p.getByRole('button', { name: 'Doğru, kaydet' }));
    expect(p.getByRole('button', { name: /Ø20/ }).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(await p.findByRole('button', { name: 'Vazgeç' }));
    expect(p.queryByText(/Kaydedilmedi/)).toBeNull();
    expect(p.queryByText('10,2')).toBeNull();
    expect((p.getByRole('button', { name: 'Reddet' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('ilk parça paneli', () => {
  it('numunesi ayrı satır olmaz; satırdan onay ve panelden ret görülen son ölçüyle gider', async () => {
    const s = ac(MUHENDIS, { isler: [{ ...IS, ilkParca: true, neden: 'İlk parça' }], emirler: [EMIR] });
    const t = await tablo();
    await within(t).findByText('ORN-UE-0007 · Op 20');
    expect(within(t).getAllByText('ORN-UE-0007 · Op 20')).toHaveLength(1);
    fireEvent.click(within(t).getByRole('button', { name: /ilk parça ölçülerini aç/ }));
    const p = within(await screen.findByRole('dialog', { name: 'İlk parça · ORN-UE-0007 · Op 20' }));
    expect(await p.findByText('9,98')).toBeTruthy();
    expect(p.getByText(/Onayla 6 parça sağlam olur; ölçüler yalnız ilk parçanındır/)).toBeTruthy();
    fireEvent.change(p.getByRole('textbox', { name: /Gerekçe/ }), { target: { value: ' Çap büyük ' } });
    fireEvent.click(p.getByRole('button', { name: 'Reddet' }));
    await waitFor(() => { expect(s.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'ret', isEmriId: 70, gerekce: 'Çap büyük', sonOlcumId: 90 } }); });
    cleanup();
    const s2 = ac(MUHENDIS, { emirler: [EMIR] });
    fireEvent.click(await within(await tablo()).findByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(s2.yazmalar).toContainEqual({ yol: '/kalite-merkezi/ilk-parca/7/karar', govde: { karar: 'onay', isEmriId: 70, sonOlcumId: 90 } }); });
  });

  it('ölçüsü tanımlı olmayan parçada söyler ve onay gerekçe ister', async () => {
    const s = ac(MUHENDIS, {
      emirler: [{ ...EMIR, olcu: { ...EMIR.olcu!, durum: 'plansiz', beklenen: 0, girilen: 0, gerekceGerekli: true, olcen: null, sonOlcumId: null } }],
      ilk: { malzemeNo: 5, opNo: 20, numuneId: null, olculer: [], sonOlcumId: null, onaydaAyrilacak: 4 },
    });
    const t = await tablo();
    fireEvent.click(await within(t).findByRole('button', { name: /ilk parça ölçülerini aç/ }));
    expect(within(t).queryByRole('button', { name: 'Onayla' })).toBeNull();
    const p = within(await screen.findByRole('dialog', { name: /^İlk parça/ }));
    expect(await p.findByText('Bu parçanın ölçüsü tanımlı değil.')).toBeTruthy();
    expect(p.getByText(/^4 adet sağlam sayılmaz; sınır dışı ölçüm aralığında/)).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Gerekçeyle onayla' }));
    expect(await p.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
  });

  it('numunesiz ilk parçada art arda girilen iki ölçü tek numune ister ve ikisi de o numuneye yazılır', async () => {
    basisiAyir();
    let birak = (): void => undefined;
    const v: Sunucu = { emirler: [EMIR], ilk: { malzemeNo: 5, opNo: 20, numuneId: null, olculer: [olcu(1, null), olcu(2, null)], sonOlcumId: null } };
    v.iste = () => new Promise<Response>((r) => { birak = () => { r(json(200, { numune: { id: 55 } })); }; });
    v.yaz = () => json(200, { olcumler: [] });
    const s = ac(MUHENDIS, v);
    const giden = (son: string) => s.fetch.mock.calls.filter(([a]) => String(a).endsWith(son)).map(([, i]) => JSON.parse(String((i as RequestInit).body)) as unknown);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: /ilk parça ölçülerini aç/ }));
    const p = within(await screen.findByRole('dialog', { name: /^İlk parça/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    for (const deger of ['10,01', '10,02']) {
      fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: deger } });
      fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    }
    await waitFor(() => { expect(giden('/numuneler/iste')).toHaveLength(1); });
    expect(giden('/olcumler/yaz')).toEqual([]);
    birak();
    await waitFor(() => { expect(giden('/olcumler/yaz')).toHaveLength(2); });
    expect(giden('/numuneler/iste')).toEqual([{ uretimEmriId: 7, opNo: 20, balonlar: [101, 102], neden: 'İlk parça' }]);
    expect(giden('/olcumler/yaz')).toEqual([
      { uretimEmriId: 7, isEmriId: 70, numuneId: 55, olcumler: [{ balonId: 101, deger: '10.01' }] },
      { uretimEmriId: 7, isEmriId: 70, numuneId: 55, olcumler: [{ balonId: 102, deger: '10.02' }] },
    ]);
  });

  it('numune isteği başarısızsa ölçü "Kaydedilmedi" kalır; yeniden kaydet numuneyi yeniden ister', async () => {
    basisiAyir();
    const v: Sunucu = { emirler: [EMIR], ilk: { malzemeNo: 5, opNo: 20, numuneId: null, olculer: [olcu(1, null), olcu(2, null)], sonOlcumId: null } };
    v.iste = async () => Promise.resolve(json(409, { kod: 'CAKISMA', mesaj: 'Numune açılamadı.' }));
    v.yaz = () => json(200, { olcumler: [] });
    const s = ac(MUHENDIS, v);
    const yazilan = () => s.fetch.mock.calls.filter(([a]) => String(a).endsWith('/olcumler/yaz')).map(([, i]) => JSON.parse(String((i as RequestInit).body)) as unknown);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: /ilk parça ölçülerini aç/ }));
    const p = within(await screen.findByRole('dialog', { name: /^İlk parça/ }));
    fireEvent.click(await p.findByRole('button', { name: 'Ölç' }));
    fireEvent.change(p.getByLabelText('Ölçülen değer'), { target: { value: '10,01' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    expect(await p.findByText('Kaydedilmedi. Numune açılamadı.')).toBeTruthy();
    expect(yazilan()).toEqual([]);
    v.iste = async () => Promise.resolve(json(200, { numune: { id: 56 } }));
    fireEvent.click(p.getByRole('button', { name: 'Yeniden kaydet' }));
    await waitFor(() => { expect(yazilan()).toEqual([{ uretimEmriId: 7, isEmriId: 70, numuneId: 56, olcumler: [{ balonId: 101, deger: '10.01' }] }]); });
  });
});
