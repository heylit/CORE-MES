import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmIlkParcaBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmIlkParcaOlculeriCevabi, KmIsOlcusu, KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kmAc, MUAYENECI, MUHENDIS, OKUYAN, type TestKullanicisi } from '../test-ortak.tsx';
import { beklemeMetni, gosterilenOlcumIsleri, numuneKararlari, olculenMetni, olcuSiniri } from './olcum-kurallari.ts';

// 4877 D1. Saat sabit (4155); kayıtlar ve adlar sentetiktir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const IS: KmOlcumIsi = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0007', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: true, isteyen: 'Deneme Operatör', istendi: '2026-03-04T06:35:00Z', emirBitti: false, beklenen: 2, girilen: 2, sinirDisi: 0,
};
const olcu = (no: number, deger: string | null, uygun = true): KmIsOlcusu => ({
  balonId: 100 + no, no, nominal: `Ø${String(no * 10)}`, alt: '9.95', ust: '10.05', kritik: no === 1,
  son: deger === null ? null : { deger, nitel: null, uygun, kisi: 'Deneme Operatör', zaman: '2026-03-04T06:40:00Z', kaynak: 'operator' },
});
const EMIR: KmIlkParcaBekleyenCevabi['emirler'][number] = {
  uretimEmriId: 7, isEmriId: 70, opNo: 20, emirNo: 'ORN-UE-0007', parcaNo: 'ORN-P-01', parcaAd: 'Deneme burç', adet: 20, kararBekleyenAdet: 6,
  olcu: { durum: 'tam', beklenen: 2, girilen: 2, sinirDisi: 0, gerekceGerekli: false, olcen: 'Deneme Operatör', sonOlcumId: 90 },
};

interface Sunucu { isler?: KmOlcumIsi[]; olculer?: KmIsOlcusu[]; bitti?: boolean; emirler?: typeof EMIR[]; ilk?: KmIlkParcaOlculeriCevabi; karar?: () => Response }
function ac(k: TestKullanicisi, v: Sunucu) {
  return kmAc('', k, {}, {
    uc: (yontem, yol) => {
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

  it('metinler: sınır, ölçülen, bekleme', () => {
    expect(olcuSiniri({ alt: '9.95', ust: '10.05' })).toBe('9,95 – 10,05');
    expect(olcuSiniri({ alt: null, ust: null })).toBe('Geçer / geçmez');
    expect(olculenMetni(null)).toBe('Ölçülmedi');
    expect(olculenMetni({ deger: null, nitel: 'gecmez', uygun: false, kisi: null, zaman: '', kaynak: 'cmm' })).toBe('Geçmez');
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
    expect(await screen.findByText('ORN-UE-0007 · Op 20: Numune onaylandı')).toBeTruthy();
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
      ilk: { malzemeNo: 5, opNo: 20, numuneId: null, olculer: [], sonOlcumId: null },
    });
    const t = await tablo();
    fireEvent.click(await within(t).findByRole('button', { name: /ilk parça ölçülerini aç/ }));
    expect(within(t).queryByRole('button', { name: 'Onayla' })).toBeNull();
    const p = within(await screen.findByRole('dialog', { name: /^İlk parça/ }));
    expect(await p.findByText('Bu parçanın ölçüsü tanımlı değil.')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Gerekçeyle onayla' }));
    expect(await p.findByText('Gerekçe yazın.')).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
  });
});
