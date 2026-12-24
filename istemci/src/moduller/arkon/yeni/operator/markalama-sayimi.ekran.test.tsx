import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme } from '../test-ortak.tsx';

// 4959: hatalı markalamanın hurdasını sunucu yazar; terminal aynı parçayı kendi sayım kaydıyla ikinci kez göndermez. Adlar uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ARA = { timeout: 10000 };
const EMIR = 5;
const ADIM = 9;
const ISTASYON = 'MS-1';

it('hatalı markalamada terminal sayım kaydı göndermez, sağlamda bir kez gönderir', async () => {
  const paket = {
    id: `tmi-ie-${String(ADIM)}`, no: 'UE-DENEME-59', opType: 'mark', st: {}, partNo: 'ORN-A', part: 'Deneme parça', rev: 'A', op: 'Op 40 · Lazer', machine: ISTASYON,
    target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [], status: 'published', version: 1, dirty: false,
    createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', malzemeNo: 11, tmi: { emirId: EMIR, isEmriId: ADIM, opNo: 40, saglam: 0, hatali: 0 },
  };
  const kisi: Deneme = { ...OPERATOR, istasyon: ISTASYON, kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'terminal.uret', 'markalama.seri-ver'] } };
  const tanim = { id: 7, malzemeId: 11, malzemeKodu: 'ORN-A', opNo: 40, seriSablonu: '{PARCA}-{SEQ:5}', dogrulama: false, aktif: true, model: null, surum: 1, alanlar: [] };
  let sira = 0;
  const istekler = sunucuKur(kisi, {
    belgeler: {
      pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }],
      results: [{ kimlik: paket.id, surum: 1, govde: { id: paket.id, no: paket.no, good: 0, scrap: 0, state: 'running' } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'MRK', name: 'Deneme merkez' }], sts: [{ id: ISTASYON, name: 'Deneme lazer', wc: 'MRK', t: 'mark' }], mcs: [] } } }],
    },
    uclar: {
      'GET /istasyonlar/secim': { gruplar: [{ isMerkeziId: 1, isMerkeziKod: 'MRK', isMerkeziAd: 'Deneme', istasyonlar: [{ id: 21, kod: ISTASYON, ad: 'Deneme lazer', isMerkeziId: 1, tip: 'markalama', aktif: true }] }] },
      'GET /markalama/emirler/5/tanim': { durum: 'bulundu', tanim, emir: { id: EMIR, emirNo: paket.no, malzemeId: 11, malzemeKodu: 'ORN-A', adet: 10, durum: 'basladi', cizimRevizyonKodu: null } },
      'GET /markalama/tanimlar/7/onizleme': { numaralar: ['ORN-A-00001', 'ORN-A-00002'] },
      'GET /markalama/emirler/5/ozet': {
        uretimEmriId: EMIR, sayilar: { saglam: 0, red: 0, rework: 0, hurda: 0 }, dogrulanan: 0,
        sinir: { emirAdedi: 10, giren: 10, ilkAdim: true, onayBekleyen: 0, verilen: 0, iyi: 0, kalan: 10 },
      },
      'GET /markalama/birimler': { birimler: [] },
      'GET /hurda-nedenleri': { nedenler: [{ id: 9, kod: 'H-01', ad: 'Deneme hurda', aktif: true, sira: 1, surum: 1 }], onerilenKod: 'H-02' },
    },
  });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!adres.endsWith('/markalama/birimler/markala')) return asil(adres, istek);
    sira += 1;
    const hatali = (JSON.parse(String(istek?.body)) as { sonuc: string }).sonuc === 'hatali';
    return new Response(JSON.stringify({
      id: 30 + sira, seriNo: `ORN-A-0000${String(sira)}`, tanimId: 7, malzemeId: 11, uretimEmriId: EMIR, istasyonId: 21, durum: hatali ? 'hurda' : 'saglam', dogrulamaZamani: null, surum: 1,
      zaman: '2026-12-24T09:00:00Z', uyari: null,
    }), { status: 200 });
  });
  const sayimlar = () => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').flatMap((i) => (i.govde as { satirlar: Record<string, unknown>[] }).satirlar);

  arkonAc('/uretim-terminali');
  expect(await screen.findByRole('heading', { name: /UE-DENEME-59/ }, ARA)).toBeTruthy();
  fireEvent.click((await screen.findAllByRole('button', { name: 'Markalama' }, ARA)).at(-1)!);
  const hatali = await screen.findByRole('button', { name: 'Hatalı markalama' }, ARA);
  await waitFor(() => { expect((hatali as HTMLButtonElement).disabled).toBe(false); }, ARA);
  fireEvent.click(hatali);
  fireEvent.click(await screen.findByRole('button', { name: /^Hurda/ }, ARA));
  fireEvent.click(await screen.findByRole('button', { name: 'Deneme hurda' }, ARA));
  fireEvent.click(screen.getByRole('button', { name: /Numarayı yak/ }));
  await waitFor(() => { expect(screen.queryByRole('button', { name: /Numarayı yak/ })).toBeNull(); }, ARA);
  await waitFor(() => { expect(document.body.textContent).toContain('Son: ORN-A-00001 hatalı, emrin hurdasına yazıldı'); }, ARA);
  // Sağlam, hatalıdan sonra: hurda ikinci kez gitmez, sağlam bir kez gider.
  const iyi = screen.getByRole('button', { name: 'Markalandı' });
  await waitFor(() => { expect((iyi as HTMLButtonElement).disabled).toBe(false); }, ARA);
  fireEvent.click(iyi);
  await waitFor(() => { expect(sayimlar().length).toBeGreaterThan(0); }, ARA);
  expect(sayimlar().map((x) => [x['kind'], x['delta']])).toEqual([['good', 1]]);
}, 60000);
