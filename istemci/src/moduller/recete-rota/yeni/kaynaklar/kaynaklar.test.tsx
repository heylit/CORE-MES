import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { SurelerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { json, OKUYAN, ornekDurum, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';

// R2 bölümleri (Süreler): her yazma kuralı için izinli ve reddedilen. Veriler uydurmadır.
beforeEach(() => { try { window.localStorage.clear(); } catch { /* depo kapalı */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const yazmalar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET');
const bolumAc = async (ad: string) => {
  const bolge = await screen.findByRole('region', { name: ad });
  await waitFor(() => expect(bolge.querySelector('[data-parca="R2"]')).not.toBeNull());
  return bolge;
};
const yaz = (el: HTMLElement, deger: string) => { fireEvent.change(el, { target: { value: deger } }); fireEvent.blur(el); };

/* ---------------- Süreler ---------------- */

function rotaliDurum(): DurumCevabi {
  const d = ornekDurum();
  d.routes = { 11: { base: null, steps: [] } };
  d.routeRevs = [{ id: '7', itemId: '11', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }];
  return d;
}
const SURELER: SurelerCevabi = {
  revizyon: { id: 7, harf: 'A', durum: 'yururlukte', malzemeId: 11 },
  makineId: null,
  adimlar: [{
    adimId: 41, opNo: 10, sira: 1, ad: 'Tornalama', operasyonTipi: { id: 21, kod: 'TOR', ad: 'Tornalama' },
    kaynak: { tur: 'makine', id: 5, kod: 'M-1', ad: 'Torna makinesi', aktif: true, istasyon: { id: 3, kod: 'IST-1', ad: 'Torna istasyonu', aktif: true } },
    teorik: { hazirlikDk: '30', islemDk: '5', degisimDk: '1', degisimOraniYuzde: '20' },
    sonKayit: { hazirlik: null, islem: 9, degisim: null },
    olcum: {
      hazirlik: null, degisim: null,
      islem: { id: 9, sureDk: '4.5', kaynak: 'terminal', isEmriId: null, makineId: null, yazan: { id: 1, ad: null }, zaman: '2026-10-23T08:00:00.000Z' },
    },
    ozet: { hazirlik: null, degisim: null, islem: { n: 1, ortancaDk: '4.5', enAzDk: '4.5', enCokDk: '4.5' } },
    etkin: { hazirlikDk: '30', birimSureDk: '6', islemDk: '5', degisimDk: '1', degisimOraniYuzde: '20' },
    fason: false,
  }],
};
const sureSunucusu = (k: Kullanici) => sunucuKur(k, {
  durum: rotaliDurum(),
  yazmalar: {
    'GET /rota/revizyonlar/7/sureler': () => json(200, SURELER),
    'POST /rota/adimlar/41/gerceklesen-sure': () => json(200, {}),
    'POST /rota/adimlar/41/gerceklesen-sure/kabul': () => json(200, {}),
  },
});

describe('R2 Süreler', () => {
  it('izinli: rota.sure-kabul olan elle ölçüm yazar ve bekleyen ölçümü kabul eder; okunan son satır gider, süreler yeniden okunur', async () => {
    const istekler = sureSunucusu(YONETICI);
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    const hazirlik = await within(bolge).findByRole('textbox', { name: 'Gerçekleşen hazırlık + ayar dakika, MM-0001 OP 10' });
    // 4097: ortak ızgara, tür başına ayrı sütun; kaynak istasyon koduyla, altında istasyon adı ve makine kodu; operasyon yalnız adıyla.
    const tablo = within(bolge).getByRole('table', { name: 'Süreler' });
    expect(within(tablo).getByRole('columnheader', { name: 'Teorik hazırlık+ayar' })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Gerçek işlem' })).toBeTruthy();
    const satir = tablo.querySelector<HTMLElement>('tr[data-satir="41"]') as HTMLElement;
    const hucre = (a: string) => satir.querySelector(`td[data-sutun="${a}"]`)?.textContent;
    expect(hucre('urun')).toContain('Rev A');
    expect(['opNo', 'operasyon', 'kaynak'].map(hucre)).toEqual(['10', 'Tornalama', 'IST-1Torna istasyonu · M-1']);
    expect(['t-islem', 't-hazirlik', 't-degisim', 'degisimOrani'].map(hucre)).toEqual(['5', '30', '1', '%20']);
    yaz(hazirlik, '3,5');
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/rota/adimlar/41/gerceklesen-sure', govde: { tur: 'hazirlik', sureDk: 3.5, makineId: null, okunanId: null } });

    fireEvent.click(within(bolge).getByRole('button', { name: 'İşlem ortancasını kabul et, MM-0001 OP 10' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]).toMatchObject({ yol: '/rota/adimlar/41/gerceklesen-sure/kabul', govde: { tur: 'islem', olcumId: 9, deger: 'ortanca', okunanId: 9, makineId: null } });
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/rota/revizyonlar/7/sureler').length).toBeGreaterThanOrEqual(3));
  });

  it('ROT-4: kabul eski tabandan açılmış taslağa yazıldıysa sahibinin uyarısı kullanıcıya gösterilir', async () => {
    const uyari = 'Ölçüm Rev C taslağına yazıldı; bu taslak yürürlükteki Rev B yerine Rev A üzerinden açıldı.';
    sunucuKur(YONETICI, {
      durum: rotaliDurum(),
      yazmalar: {
        'GET /rota/revizyonlar/7/sureler': () => json(200, SURELER),
        'POST /rota/adimlar/41/gerceklesen-sure/kabul': () => json(200, { taslak: { id: 8, harf: 'C' }, sureler: null, uyari }),
      },
    });
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    fireEvent.click(await within(bolge).findByRole('button', { name: 'İşlem ortancasını kabul et, MM-0001 OP 10' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('reddedilen: geçersiz sayı istek atmaz; rota.sure-kabul olmayan girdi ve kabul düğmesi görmez, ölçüm metin olarak görünür', async () => {
    const istekler = sureSunucusu(YONETICI);
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    yaz(await within(bolge).findByRole('textbox', { name: 'Gerçekleşen değişim dakika, MM-0001 OP 10' }), '-2');
    await screen.findByText('Sıfır ya da sıfırdan büyük bir sayı girin.');
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();

    const okuyan = sureSunucusu(OKUYAN);
    rrAc('/recete-rota/sureler');
    const b2 = await bolumAc('Süreler');
    await within(b2).findByText('4,5');
    expect(within(b2).queryAllByRole('textbox')).toEqual([]);
    expect(within(b2).queryByRole('button', { name: /kabul et/ })).toBeNull();
    expect(yazmalar(okuyan)).toEqual([]);
  });

  it('rota okuma yetkisi yoksa bölüm boş ve iletili; süre okunmaz', async () => {
    const d = ornekDurum();
    d.routes = null;
    const istekler = sunucuKur(OKUYAN, { durum: d });
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    expect(within(bolge).getByText(/rota okuma yetkiniz yok/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('/sureler'))).toBe(false);
  });
});
