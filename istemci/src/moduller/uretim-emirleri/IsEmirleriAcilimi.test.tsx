import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { Emir, EmirlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR = {
  id: 1, emirNo: 'EM-1', durum: 'planli', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: { id: 3, ad: 'Deneme Tezgah 1' },
  acan: { id: 7, ad: 'Deneme Planlamaci' }, acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
} satisfies Emir;
const isEmri = (id: number, opNo: number, ad: string, kaynak: string | null, durum: string) => ({
  id, opNo, sira: opNo / 10, ad, tip: { id: 1, ad, kod: 'TRN' }, kaynak: kaynak === null ? null : { tur: 'makine', id: id, kod: null, ad: kaynak },
  istasyon: { id: 3, kod: 'IST', ad: 'Deneme Istasyon' }, durum, ayarSuresiDk: null, birimSureDk: null, terminGun: null,
});
const ayrinti = { emir: { id: 1, no: 'EM-1', isEmirleri: [isEmri(70, 10, 'Tornalama', 'Deneme Tezgah 1', 'calisiyor'), isEmri(71, 20, 'Frezeleme', null, 'bekliyor')] } };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4549 liste satırında iş emirleri', () => {
  it('satır açılınca iş emirleri SmartES numarasıyla (emir no + op) gelir; veri yalnız açılınca okunur', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, ayrinti),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(istekler.some((i) => i.yol === '/adimli-emirler/1')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const tablo = await screen.findByRole('table', { name: 'EM-1 iş emirleri' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    const hucre = (r: HTMLElement, b: string) => r.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect(satirlar.map((r) => hucre(r, 'İş emri no'))).toEqual(['EM-1-10', 'EM-1-20']);
    expect([hucre(satirlar[0]!, 'Makine / kişi'), hucre(satirlar[0]!, 'Durum')]).toEqual(['Deneme Tezgah 1', 'Çalışıyor']);
    expect(hucre(satirlar[1]!, 'Makine / kişi')).toMatch(/^—/);
  });
});
