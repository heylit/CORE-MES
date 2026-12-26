import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import type * as kokpitteModulu from './kokpitte.ts';
import { kokpitteGoster } from './kokpitte.ts';
import { ornekCalisma, ornekDeger } from './maliyet/test-verisi.ts';
import { CALISMA_DEGERI } from './siparis/test-veri.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from './test-ortak.tsx';
import { saatiSabitle } from './test-saati.ts';
import { PLANLAMA_ANAHTARI } from './veri.ts';

// 4246: Planlama ekranlarındaki Kokpit geçişleri. Her geçiş iki şeyle ölçülür: adres Kokpit'tir (/plan; Motor /plan/plan olurdu) ve
// sipariş verilen geçişte Kokpit'e o siparişin kimliği gider. Kimlik Kokpit'in seçimine `kokpitteGoster` ile yazılır (kokpitte.test.ts);
// burada ekranın ona hangi kimliği verdiği, gerçek işlevi saran casusla okunur. Plan şeridindeki nabız geçişi Motor.test.tsx'tedir. Veri uydurmadır.
vi.mock('./kokpitte.ts', async (gercek) => {
  const m = await gercek<typeof kokpitteModulu>();
  return { ...m, kokpitteGoster: vi.fn(m.kokpitteGoster) };
});
const casus = vi.mocked(kokpitteGoster);

const BEKLE = { timeout: 10000 };
const PLANLAMACI = { ...MALIYETSIZ, islemler: [...MALIYETSIZ.islemler, 'plan.yaz' as Islem] };
const siparisKaydi = (deger: unknown = CALISMA_DEGERI) => [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json' as const, deger, surum: 9 }];
const maliyetKaydi = () => [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json' as const, deger: ornekDeger(), surum: 4 }];

// Tembel sekme parçaları önceki testin yarım kalan yüklemesinden yarım modül almasın diye önce yüklenir (4246 D2 tuzağı).
beforeAll(async () => {
  await Promise.all([import('./bolumlu-sayfalar.tsx'), import('./siparis/index.tsx'), import('./maliyet/index.tsx'), import('./kokpit/index.tsx')]);
}, 30000);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); casus.mockClear(); });

const parca = async (ad: string) => waitFor(() => { const e = document.querySelector<HTMLElement>(`[data-parca="${ad}"]`); expect(e).not.toBeNull(); return e!; }, BEKLE);
const kokpitte = async () => { await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE); };
// Son çağrının sipariş bağımsız değişkeni; siparişsiz çağrıda undefined.
const verilenSiparis = () => casus.mock.calls.at(-1)?.[1];

describe("4246 Kokpit geçişleri", () => {
  it("Siparişler: açılımdaki S1 Kokpit'te seçeneği Kokpit'i S1 seçili açar", async () => {
    sunucuKur(YONETICI, siparisKaydi());
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    fireEvent.click(screen.getAllByRole('button', { name: /^S1, / })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^S1 Kokpit'te/ }));
    expect(verilenSiparis()).toBe('S1');
    await kokpitte();
  }, 30000);

  it("Siparişler: plan eskiyken başlıktaki Planı Kokpit'te güncelle Kokpit'i siparişsiz açar", async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    deger.dataVer = deger.plan.dataVer + 1;
    sunucuKur(YONETICI, siparisKaydi(deger));
    ac('/plan/siparisler?eski=ysiparis');
    const kap = await parca('ysiparis');
    fireEvent.click(within(kap).getByRole('button', { name: "Planı Kokpit'te güncelle" }));
    expect(casus).toHaveBeenCalledTimes(1);
    expect(verilenSiparis()).toBeUndefined();
    await kokpitte();
  }, 30000);

  it("Termin ve kâr: açılımdaki S1 Kokpit'te seçeneği Kokpit'i S1 seçili açar", async () => {
    sunucuKur(YONETICI, siparisKaydi());
    ac('/plan/siparisler?eski=denge');
    await parca('denge');
    fireEvent.click((await screen.findAllByRole('button', { name: /^S1, / }, BEKLE))[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^S1 Kokpit'te/ }));
    expect(verilenSiparis()).toBe('S1');
    await kokpitte();
  }, 30000);

  it("Malzeme ve fason terminleri: kalemin açılımındaki S1 Kokpit'te seçeneği kalemi bekleyen siparişi seçili açar", async () => {
    sunucuKur(YONETICI, siparisKaydi());
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    fireEvent.click(screen.getAllByRole('button', { name: /^S1\.a2, / })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^S1 Kokpit'te/ }));
    expect(verilenSiparis()).toBe('S1');
    await kokpitte();
  }, 30000);

});

// Maliyet ve fason ekranları uydurma çalışmanın gününe bakar; saat o güne sabitlenir (maliyet.test.tsx ile aynı).
describe('4246 Kokpit geçişleri (maliyet verisi)', () => {
  saatiSabitle(() => ornekCalisma());

  it("Maliyetler: hücre açılımındaki S1 Kokpit'te seçeneği Kokpit'i S1 seçili açar", async () => {
    sunucuKur(YONETICI, maliyetKaydi());
    ac('/plan/maliyet');
    fireEvent.click(await screen.findByRole('button', { name: /^S1, Tezgâh: / }, BEKLE));
    fireEvent.click(within(screen.getByRole('region', { name: 'S1 · Tezgâh' })).getByRole('button', { name: /^S1 Kokpit'te/ }));
    expect(verilenSiparis()).toBe('S1');
    await kokpitte();
  }, 30000);

  it("Fason: fasoncu günü açılımındaki S1 Kokpit'te seçeneği Kokpit'i S1 seçili açar", async () => {
    sunucuKur(PLANLAMACI, maliyetKaydi());
    ac('/plan/malzeme?eski=fasonplan');
    fireEvent.click(await screen.findByRole('button', { name: /^Deneme kaplama, 05\.01 Pzt: 1 iş fasoncuda/ }, BEKLE));
    fireEvent.click(within(screen.getByRole('region', { name: 'Deneme kaplama · 05.01 Pzt' })).getByRole('button', { name: /^S1 Kokpit'te/ }));
    expect(verilenSiparis()).toBe('S1');
    await kokpitte();
  }, 30000);
});
