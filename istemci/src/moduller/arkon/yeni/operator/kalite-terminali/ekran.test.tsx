import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { ArkonBaglamiKaynagi, type ArkonBaglami } from '../../veri/baglam.ts';
import { KaliteGorunumu } from '../KaliteGorunumu.tsx';
import type { Is } from '../tipler.ts';
import { BASILI_TUT_MS } from './KararKuyrugu.tsx';

// 2196, 2196-1 a, 2196-2 a: kalite istasyonu terminalinde karar kuyruğu ve form. Değerler uydurmadır; uçlar Kalite Merkezi'nindir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KM_ONAY = ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla'];
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });
const ilk = { uretimEmriId: 3, isEmriId: 11, emirNo: 'E-1', parcaNo: 'P-1', parcaAd: 'Deneme', opNo: 20, adet: 5, kararBekleyenAdet: 1 };
const hatali = {
  id: 7, karar: null, adet: 2, aciklama: null, uretimEmri: { emirNo: 'E-2', parcaNo: 'P-2' }, isEmri: { opNo: 30 }, kisi: { ad: 'Op' },
  hurdaNedeni: { ad: 'Çapak' }, hedefEmir: { emirNo: 'E-2' },
};

function sunucu(islemler: string[], g: { ilk?: unknown[]; hatali?: unknown[]; giris?: unknown[]; tpl?: Record<string, unknown>[]; frm?: Record<string, unknown>[]; kurul?: { id: number; bekleyenler: string[] }; oneri?: unknown; kip?: string } = {}) {
  const yazmalar: { yol: string; govde: unknown }[] = [];
  const degisiklikler = [...(g.tpl ?? []).map((k) => ['tpl', k] as const), ...(g.frm ?? []).map((k) => ['frm', k] as const)]
    .map(([koleksiyon, { _id, ...govde }], i) => ({ koleksiyon, kimlik: String(_id), govde, surum: i + 1 }));
  const f = vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if ((istek?.method ?? 'GET') !== 'GET') {
      yazmalar.push({ yol, govde: typeof istek?.body === 'string' ? JSON.parse(istek.body) : null });
      if (yol.includes('/ilk-parca/')) return json({ adet: 1 });
      if (yol.includes('/giris/')) return json({ kayit: { ncrNo: 'NCR-ORN-1' } });
      if (/\/hatali\/\d+\/karar$/.test(yol)) return json({ kayit: hatali, uyari: null, ncrNo: g.kurul || g.oneri ? null : 'NCR-ORN-2', kurul: g.kurul ?? null, oneri: g.oneri });
      return json({ surum: 99, tamam: true });
    }
    if (/\/hatali\/\d+$/.test(yol)) return g.kip === 'okunamadi' ? json({}, 500) : json({ kurulKipleri: { kabul: g.kip ?? 'uyar', rework: g.kip ?? 'uyar' } });
    if (yol === '/oturum') return json({ kullanici: { id: 2, ad: 'Deneme Kalite', islemler } });
    if (yol === '/kalite-merkezi/kimlik') return json({ kisi: { id: 2, ad: 'Deneme Kalite' }, yonetici: false, kisiler: [], onaylayabilir: islemler.includes('kalite-merkezi.onayla') });
    if (yol.startsWith('/kalite-merkezi/degisiklikler')) return json({ surum: degisiklikler.length, degisiklikler });
    if (yol === '/kalite-merkezi/olcu-aletleri') return json({ cihazlar: [] });
    if (yol === '/kalite-merkezi/ilk-parca/bekleyenler') return json({ emirler: g.ilk ?? [] });
    if (yol === '/kalite-merkezi/hatali/bekleyenler') return json({ kayitlar: g.hatali ?? [] });
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json({ kayitlar: g.giris ?? [] });
    return json({ kod: 'YOK', mesaj: yol }, 404);
  });
  vi.stubGlobal('fetch', f);
  return { yazmalar, fetch: f };
}

function ac(istekler: unknown[] = []) {
  const depo = { DB: { all: vi.fn(async () => istekler), get: vi.fn(async () => undefined), put: vi.fn(async () => {}) }, Bus: { on: () => () => {}, send: vi.fn() } };
  const baglam = { depo, kisi: { name: 'Deneme Kalite' }, ayarlar: { hurdaNedenleri: [{ code: 'C', l: 'Çapak' }, { code: 'O', l: 'Ölçü dışı', active: false }] } } as unknown as ArkonBaglami;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sar = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={istemci}><MemoryRouter><ArkonBaglamiKaynagi.Provider value={baglam}>{children}</ArkonBaglamiKaynagi.Provider></MemoryRouter></QueryClientProvider>
  );
  const is = { no: 'IE-2', part: 'Deneme', op: 'Op 40', target: 10, meas: {}, pins: [], empty: true } as unknown as Is;
  const soyle = vi.fn();
  render(<KaliteGorunumu istasyon="KAL" is={is} izinli olcebilir soyle={soyle} />, { wrapper: sar });
  return { soyle, istemci };
}

describe('kalite terminali sekmeleri', () => {
  it('yalnız okuyan kişide sekme yoktur; kuyruk istenmez', async () => {
    const { fetch } = sunucu(['kalite-merkezi.oku']);
    ac();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await screen.findByText('Bekleyen numune yok');
    expect(screen.queryByRole('tablist', { name: 'Kalite istasyonu' })).toBeNull();
    expect(fetch.mock.calls.some(([a]) => String(a).includes('/bekleyenler'))).toBe(false);
  });

  it('düşen listenin sayısı 0 değil "alınamadı" yazar; "Karar bekleyen kayıt yok" denmez (5178)', async () => {
    const { fetch } = sunucu(KM_ONAY, { ilk: [ilk] });
    const asil = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (a: string, i?: RequestInit) => (a.endsWith('/hatali/bekleyenler') ? json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500) : asil(a, i)));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Karar kuyruğu · alınamadı' }));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(expect.arrayContaining(['İlk parça · 1', 'Hatalı · alınamadı', 'Giriş · 0', 'Form onayı · 0']));
    expect(screen.getByRole('alert').textContent).toContain('Alınamadı: Hatalı parça kararları.');
    cleanup();
    fetch.mockImplementation(async (a: string, i?: RequestInit) => (/bekleyenler$|degisiklikler/.test(a) ? json({ kod: 'YETKI', mesaj: 'ORN' }, 403) : asil(a, i)));
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Karar kuyruğu · alınamadı' }));
    expect(screen.getByRole('alert').textContent).toContain('Görme yetkiniz yok: İlk parça kararları, Hatalı parça kararları, Giriş kararları, Form onayları.');
    expect(screen.queryByText('Karar bekleyen kayıt yok.')).toBeNull();
  });

  it('ilk parça numunesi kuyruğa yönlendirir; onay iş emri adımıyla Kalite Merkezi ucuna gider (2196-1 a)', async () => {
    const { yazmalar } = sunucu(KM_ONAY, { ilk: [ilk] });
    const { soyle } = ac([{ id: 'n1', pkgId: 'p', no: 'IE-2', part: 'D', machine: 'TOR', at: 1, status: 'waiting', results: {}, kaliteIstasyonu: 'KAL', numuneTeslimAlindi: { at: 1, kisi: 'K', yol: 'okutma' }, ilkParca: true }]);
    // Not önce "Kalite Merkezi'nde" çizilir; kuyruk yetkisi oturumdan gelince "karar kuyruğunda" olur (sıra bağımlı yarış).
    await screen.findByRole('note');
    await waitFor(() => expect(screen.getByRole('note').textContent).toContain('İlk parça kararı karar kuyruğunda'));
    const not = screen.getByRole('note');
    fireEvent.click(within(not).getByRole('button', { name: 'Kuyruğu aç' }));
    await screen.findByText('E-1 · OP20 · ilk parça');
    expect(screen.getByRole('tab', { name: /Karar kuyruğu · 1/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /Onay/ }));
    fireEvent.click(screen.getByRole('button', { name: /Onay · yaz/ }));
    await waitFor(() => expect(yazmalar.find((y) => y.yol === '/kalite-merkezi/ilk-parca/3/karar')?.govde).toEqual({ karar: 'onay', isEmriId: 11 }));
    await waitFor(() => expect(soyle).toHaveBeenCalledWith('İlk parça onaylandı: 1 adet', 'ok'));
  });

  it('4901: ölçüsü tam olmayan ilk parçada onay gerekçe adımından geçer; ciddiyet sorulmaz', async () => {
    const olcu = { durum: 'eksik', beklenen: 5, girilen: 3, sinirDisi: 0, gerekceGerekli: true, olcen: null };
    const { yazmalar } = sunucu(KM_ONAY, { ilk: [{ ...ilk, olcu }] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    expect(await screen.findByText('3/5 ölçü')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Onay/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(screen.queryByRole('radiogroup', { name: 'Ciddiyet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Çapak' })).toBeNull();
    const yaz = screen.getByRole('button', { name: /Onay · yaz/ }) as HTMLButtonElement;
    expect(yaz.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kalan ölçüler CMM sırasında' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Gerekçe notu' }), { target: { value: 'yarın' } });
    fireEvent.click(yaz);
    await waitFor(() => expect(yazmalar.find((y) => y.yol === '/kalite-merkezi/ilk-parca/3/karar')?.govde).toEqual({ karar: 'onay', isEmriId: 11, gerekce: 'Kalan ölçüler CMM sırasında · yarın' }));
  });

  it('4901: periyodik kararı bekleyen ilk parçada karar düğmesi yoktur, nedeni yazar', async () => {
    sunucu(KM_ONAY, { ilk: [{ ...ilk, bekledigi: 'periyodik' }] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    expect(await screen.findByText('Periyodik numune kararını bekliyor')).toBeTruthy();
    expect(screen.getByText(/"Numune ve lot" sekmesinde verilir/)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Onay|Red/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Kararı yaz/ })).toBeNull();
  });

  it('şartlı kabul gerekçe adımında şart ister; kusur listesi istasyonun etkin hurda nedenleridir', async () => {
    sunucu(KM_ONAY, { hatali: [hatali] });
    const { soyle } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Şartlı kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(screen.getByRole('status').textContent).toMatch(/şart/);
    expect(screen.getByRole('button', { name: 'Çapak' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ölçü dışı' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Müşteri sapma izniyle' }));
    expect(screen.queryByRole('status')).toBeNull();
    // 4871: kabulde yeni etiket çıkmaz; kalite eski hatalı etiketini söker.
    fireEvent.pointerDown(screen.getByRole('button', { name: /Şartlı kabul · basılı tut/ }), { button: 0 });
    await waitFor(() => expect(soyle).toHaveBeenCalledWith(expect.stringMatching(/^E-2: \d+ adet şartlı kabul edildi, .* açıldı · Parçadaki hatalı etiketini sökün/), 'ok'), { timeout: 4000 });
  });

  it('4877: majör karar kurula gider; sökme uyarısı ve numara yazılmaz, kurul imzasındaki kayıt kuyruğa gelmez', async () => {
    const liste: unknown[] = [hatali, { ...hatali, id: 8, uretimEmri: { emirNo: 'E-3', parcaNo: 'P-3' }, kurul: { karar: 'kabul', ciddiyet: 'Kritik' } }];
    const { yazmalar } = sunucu(KM_ONAY, { hatali: liste, kurul: { id: 4, bekleyenler: ['Üretim', 'Müdür'] } });
    const { soyle } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    expect(screen.queryByText(/E-3/)).toBeNull();
    fireEvent.click(await screen.findByRole('radio', { name: /Olduğu gibi kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(await screen.findByText('Kurul imzası toplanacak: Kalite kontrol, Üretim; son imza Müdür. Karar, kurul imzaları tamamlanınca uygulanır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Minör' }));
    expect(screen.getByText('Tek imza yeter: karar hemen uygulanır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Majör' }));
    fireEvent.click(screen.getByRole('button', { name: /Olduğu gibi kabul · yaz/ }));
    await waitFor(() => expect(soyle).toHaveBeenCalledWith('E-2: 2 adet kabul kararı kurula gönderildi; imza bekleyen: Üretim, Müdür', 'ok'));
    expect(yazmalar[0]!.govde).toMatchObject({ karar: 'kabul', ciddiyet: 'Majör' });
  });

  it('5453: rework planlamaya önerilir; kurul önce imzalar, öneride bekleyen kayıt kuyruğa gelmez', async () => {
    const liste: unknown[] = [hatali, { ...hatali, id: 8, uretimEmri: { emirNo: 'E-3', parcaNo: 'P-3' }, oneri: { durum: 'bekliyor' } }];
    sunucu(KM_ONAY, { hatali: liste, oneri: { durum: 'bekliyor' } });
    const { soyle } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    expect(screen.queryByText(/E-3/)).toBeNull();
    fireEvent.click(await screen.findByRole('radio', { name: /Rework.*Planlamaya önerilir/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(await screen.findByText(/son imza Müdür\. Önce kurul imzası, sonra planlama onayı gerekir\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Minör' }));
    expect(screen.getByText('Tek imza yeter; planlama onaylayınca uygulanır.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Rework · yaz/ }));
    await waitFor(() => expect(soyle).toHaveBeenCalledWith('E-2: 2 adet için rework önerildi, planlama onayını bekliyor', 'ok'));
  });

  it('4877: ayar Geç ise terminal kararın hemen uygulanacağını yazar', async () => {
    sunucu(KM_ONAY, { hatali: [hatali], kip: 'gec' });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Olduğu gibi kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(await screen.findByText(/son imza Müdür\. Karar hemen uygulanır ve geri alınamaz; kurul imzaları sonra toplanır\./)).toBeTruthy();
  });

  it('4877: kurul ayarı okunamadıysa terminal kararın ne zaman uygulanacağını söylemez', async () => {
    const { fetch } = sunucu(KM_ONAY, { hatali: [hatali], kip: 'okunamadi' });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Olduğu gibi kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    await waitFor(() => { expect(fetch.mock.calls.some(([yol]) => String(yol).endsWith('/hatali/7'))).toBe(true); });
    expect(await screen.findByText('Kurul imzası toplanacak: Kalite kontrol, Üretim; son imza Müdür.')).toBeTruthy();
  });

  it('4877: karar ekranda görülen adetle gider; reddedilince liste yenilenir ve kalan adede karar verilir', async () => {
    // 5'lik partinin 3'üne masadan karar verildi; terminal hâlâ 5 gösteriyor.
    const bekleyen: Record<string, unknown>[] = [{ ...hatali, adet: 5 }];
    let sunucudakiAdet = 5;
    const { fetch } = sunucu(KM_ONAY, { hatali: bekleyen });
    const kararlar: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      if (!adres.endsWith('/kalite-merkezi/hatali/7/karar')) return fetch(adres, istek);
      const govde = JSON.parse(String(istek?.body)) as Record<string, unknown>;
      kararlar.push(govde);
      if (govde['beklenenAdet'] !== sunucudakiAdet) return json({ kod: 'CAKISMA', mesaj: 'Karar bekleyen adet değişti' }, 409);
      bekleyen.length = 0;
      return json({ ncrNo: 'NCR-1' });
    }));
    const basiliTut = async () => {
      const once = kararlar.length;
      const orb = screen.getByRole('button', { name: /Şartlı kabul · basılı tut/ });
      fireEvent.pointerDown(orb, { pointerId: 1, button: 0 });
      await waitFor(() => expect(kararlar.length).toBe(once + 1), { timeout: BASILI_TUT_MS * 3 });
      fireEvent.pointerUp(orb, { pointerId: 1, button: 0 });
    };
    const { soyle } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Şartlı kabul/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Müşteri sapma izniyle' }));
    expect(screen.getByText('E-2 · OP30 · 5 hatalı')).toBeTruthy();
    bekleyen[0] = { ...hatali, adet: 2 };
    sunucudakiAdet = 2;
    await basiliTut();
    await waitFor(() => expect(soyle).toHaveBeenCalledWith('Karar bekleyen adet değişti', 'stop'));
    expect(await screen.findByText('E-2 · OP30 · 2 hatalı')).toBeTruthy();
    await basiliTut();
    expect(await screen.findByText('Karar bekleyen kayıt yok.')).toBeTruthy();
    expect(kararlar.map((k) => k['beklenenAdet'])).toEqual([5, 2]);
    expect(kararlar.every((k) => !('adet' in k))).toBe(true);
  }, 20_000);
  // 4829: iade edilenin yenisi beklensin mi, eldivenle basılacak iki tuşla sorulur.
  it('girişin Ret kararında "Yenisi beklenir mi?" Evet seçili sorulur, Hayır gövdeyle gider; hatalı parça kararında sorulmaz', async () => {
    const giris = { malKabulSatirId: 41, gkkNo: 'GKK-ORN-1', gkkTuru: 'hammadde', malKabulNo: 'MK-ORN-1', malzemeKod: 'ORN-1', malzemeAd: 'ORN çubuk', birim: 'adet', miktar: '7', partiEtiketi: 'LT-ORN', tedarikciAdi: 'ORN Tedarik',
      siparisNo: 'ORN-SA-1', durum: 'karar_bekliyor', kabulMiktar: '4', hataliMiktar: '3', zaman: '2026-03-04T08:00:00.000Z', gkkZaman: '2026-03-04T09:00:00.000Z', not: null,
      iadeLotu: { siparisMiktari: '7', siparisNeti: '7', lotNeti: '7', lotStogu: '7', birim: 'adet', engel: null } };
    const { yazmalar } = sunucu(KM_ONAY, { giris: [giris] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click(await screen.findByRole('radio', { name: /Ret|Red/ }));
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    const soru = within(screen.getByRole('radiogroup', { name: 'Yenisi beklenir mi?' }));
    expect(soru.getByRole('radio', { name: 'Evet' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Siparişte 3 adet yeniden beklenir\. Sonradan değişmez\./)).toBeTruthy();
    fireEvent.click(soru.getByRole('radio', { name: 'Hayır' }));
    fireEvent.click(screen.getByRole('button', { name: 'Çapak' }));
    // Red basılı tutulur; yardımcı teknolojinin iki tıklaması aynı yoldan tetikler.
    const redTusu = screen.getByRole('button', { name: /basılı tutun/ });
    fireEvent.click(redTusu);
    fireEvent.click(redTusu);
    await waitFor(() => expect(yazmalar.find((y) => y.yol === '/kalite-merkezi/giris/41/karar')?.govde).toMatchObject({ karar: 'red', not: 'Çapak', yenisiBeklenir: false }));
    cleanup();
    sunucu(KM_ONAY, { hatali: [hatali] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    fireEvent.click((await screen.findAllByRole('radio')).at(-1)!);
    fireEvent.click(screen.getByRole('button', { name: /Gerekçeye geç/ }));
    expect(screen.queryByText('Yenisi beklenir mi?')).toBeNull();
  });
});

describe('kalite terminali formu (2196-2 a)', () => {
  it('işaretli şablon akışta doldurulur; "Hayır" açıklama ister; onaya istasyon ve işle gider', async () => {
    const { yazmalar } = sunucu(KM_ONAY, { tpl: [
      { _id: 't1', kod: 'KF-40', ad: 'Son kontrol', rev: '01', dsl: '# Yüzey\n? Çapak yok', terminal: true },
      { _id: 't2', kod: 'KF-41', ad: 'Masa formu', rev: '00', dsl: '# A\n? B' },
    ] });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Formlar' }));
    expect(screen.queryByRole('button', { name: /KF-41/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /KF-40 · Son kontrol/ }));
    expect(screen.getByText('Çapak yok')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Hayır/ }));
    expect((screen.getByRole('button', { name: /Özete geç/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Uygunsuzluk var' }));
    fireEvent.click(screen.getByRole('button', { name: /Özete geç/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Onaya gönder/ }));
    await waitFor(() => expect(yazmalar.some((y) => /\/kayitlar\/frm\//.test(y.yol))).toBe(true));
    const y = yazmalar.find((x) => /\/kayitlar\/frm\//.test(x.yol))!;
    expect(JSON.stringify(y.govde)).toContain('"durum":"Onay bekliyor"');
    expect(JSON.stringify(y.govde)).toContain('"bolum":"KAL · IE-2 Op 40"');
    expect(JSON.stringify(y.govde)).toContain('"0_0":"Uygunsuzluk var"');
  });

  // 4060-3 a: bütün bölümler açık akar; zorunlu alan denetimi tek tek kiptekiyle aynı; tuş takımı yalnız seçili sayı alanının altında.
  const AKIS_DSL = '# Genel\nVardiya * | seçim: 1, 2\n# Kontrol\n? Tezgah temiz\n? Takım ömrü uygun\n# Ölçüm\nÇap * | sayı\nBoy * | sayı';
  async function akisAc(frm?: Record<string, unknown>[]) {
    sunucu(KM_ONAY, { tpl: [{ _id: 't1', kod: 'ORN-KF-07', ad: 'Proses kontrol', rev: '02', dsl: AKIS_DSL, terminal: true }], ...(frm ? { frm } : {}) });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Formlar' }));
    fireEvent.click((await screen.findAllByRole('button', { name: frm ? /ORN-KF-07 · Proses kontrol.*Taslak/ : /ORN-KF-07 · Proses kontrol.*adım/ }))[0]!);
  }
  const bolumTusu = (ad: RegExp) => within(screen.getByRole('navigation', { name: 'Form bölümleri' })).getByRole('button', { name: ad });
  const vardiya = (v: string) => within(screen.getByRole('group', { name: 'Vardiya' })).getByRole('button', { name: v });
  const tus = (alan: string, t: string) => fireEvent.click(within(screen.getByRole('group', { name: `${alan} tuşları` })).getByRole('button', { name: t }));
  const ozeteGec = () => screen.getByRole('button', { name: /Özete geç/ }) as HTMLButtonElement;

  it('akışta bütün bölümler aynı anda açıktır; yan liste bölümleri ve eksik sayısını gösterir', async () => {
    await akisAc();
    expect(screen.getByRole('radio', { name: 'Akış' }).getAttribute('aria-checked')).toBe('true');
    for (const ad of ['Genel', 'Kontrol', 'Ölçüm']) expect(screen.getByRole('region', { name: ad })).toBeTruthy();
    expect(screen.getByText('Tezgah temiz')).toBeTruthy();
    expect(screen.getByText('Takım ömrü uygun')).toBeTruthy();
    const yan = screen.getByRole('navigation', { name: 'Form bölümleri' });
    expect(within(yan).getByRole('button', { name: /Kontrol.*2 eksik/ })).toBeTruthy();
    expect(within(yan).getByRole('button', { name: /Ölçüm.*2 eksik/ })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/^5 eksik · Genel: Vardiya zorunlu/);
    fireEvent.click(within(yan).getByRole('button', { name: /Ölçüm/ }));
    expect(within(yan).getByRole('button', { name: /Ölçüm/ }).getAttribute('aria-current')).toBe('step');
  });

  it('akışta "Özete geç" bütün zorunlular dolana kadar kapalıdır (tek tek kiptekiyle aynı denetim)', async () => {
    await akisAc();
    fireEvent.click(vardiya('1'));
    const [ilk, ikinci] = screen.getAllByRole('radiogroup', { name: /Tezgah temiz|Takım ömrü uygun/ });
    fireEvent.click(within(ilk!).getByRole('radio', { name: /Evet/ }));
    fireEvent.click(within(ikinci!).getByRole('radio', { name: /Hayır/ }));
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    for (const t of ['2', '4']) tus('Çap', t);
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    tus('Boy', '9');
    expect(ozeteGec().disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Takım ömrü uygun');
    fireEvent.click(screen.getByRole('button', { name: 'Uygunsuzluk var' }));
    expect(ozeteGec().disabled).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(ozeteGec());
    expect(await screen.findByRole('button', { name: /Onaya gönder/ })).toBeTruthy();
  });

  it('tuş takımı baştan kapalıdır; yalnız dokunulan sayı alanının altında açılır, başka alana dokununca oraya geçer', async () => {
    await akisAc();
    expect(screen.queryAllByRole('group', { name: /tuşları$/ })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    expect(screen.getAllByRole('group', { name: /tuşları$/ })).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Çap tuşları' })).toBeTruthy();
    tus('Çap', '7');
    expect(screen.getByRole('button', { name: 'Çap: 7' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    expect(screen.queryByRole('group', { name: 'Çap tuşları' })).toBeNull();
    tus('Boy', '5');
    expect(screen.getByRole('button', { name: 'Boy: 5' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Çap: 7' })).toBeTruthy();
  });

  it('"Tek tek sor" bugünkü adım adım kipi açar; yanıtlar kipler arasında korunur', async () => {
    await akisAc();
    fireEvent.click(vardiya('2'));
    fireEvent.click(screen.getByRole('radio', { name: 'Tek tek sor' }));
    expect(screen.queryByRole('navigation', { name: 'Form bölümleri' })).toBeNull();
    expect(screen.getByText('1 / 5')).toBeTruthy();
    expect(vardiya('2').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Sonraki/ }));
    expect(screen.getByText('Tezgah temiz')).toBeTruthy();
    expect(screen.queryByText('Takım ömrü uygun')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Akış' }));
    expect(screen.getByText('Takım ömrü uygun')).toBeTruthy();
  });

  it('yan listede bölüm durumu: eksikte boş, tamamda "ok", "Hayır" yanıtlıda "nok"', async () => {
    await akisAc();
    expect(bolumTusu(/Kontrol/).getAttribute('data-durum')).toBeNull();
    const [ilk, ikinci] = screen.getAllByRole('radiogroup', { name: /Tezgah temiz|Takım ömrü uygun/ });
    fireEvent.click(within(ilk!).getByRole('radio', { name: /Evet/ }));
    fireEvent.click(within(ikinci!).getByRole('radio', { name: /Evet/ }));
    expect(bolumTusu(/Kontrol/).getAttribute('data-durum')).toBe('ok');
    fireEvent.click(within(ikinci!).getByRole('radio', { name: /Hayır/ }));
    expect(bolumTusu(/Kontrol/).getAttribute('data-durum')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Uygunsuzluk var' }));
    expect(bolumTusu(/Kontrol/).getAttribute('data-durum')).toBe('nok');
    expect(bolumTusu(/Genel/).getAttribute('data-durum')).toBeNull();
  });

  it('"Eksiğe git" ilk eksiğin bölümünü etkin yapar; dokunulan bölüm de etkin olur', async () => {
    await akisAc();
    fireEvent.click(vardiya('1'));
    for (const y of screen.getAllByRole('radiogroup', { name: /Tezgah temiz|Takım ömrü uygun/ })) fireEvent.click(within(y).getByRole('radio', { name: /Evet/ }));
    expect(screen.getByRole('status').textContent).toMatch(/^2 eksik · Ölçüm/);
    fireEvent.click(screen.getByRole('button', { name: /Eksiğe git/ }));
    expect(bolumTusu(/Ölçüm/).getAttribute('aria-current')).toBe('step');
    fireEvent.pointerDown(screen.getByText('Tezgah temiz'));
    expect(bolumTusu(/Kontrol/).getAttribute('aria-current')).toBe('step');
  });

  it('taslaktan açılan form da akışla başlar; özette kip seçimi yoktur', async () => {
    await akisAc([{ _id: 'f1', kod: 'ORN-KF-07', ad: 'Proses kontrol', durum: 'Taslak', dolduran: 'Deneme Kalite', tarih: '2026-12-02', veri: { '0_0': '2' }, liste: {}, listeNot: {} }]);
    expect(screen.getByRole('radio', { name: 'Akış' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Form bölümleri' })).toBeTruthy();
    expect(vardiya('2').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getAllByRole('radiogroup', { name: /Tezgah temiz/ })[0]!.querySelector('[role="radio"]')!);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /Takım ömrü uygun/ })).getByRole('radio', { name: /Evet/ }));
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    tus('Çap', '7');
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    tus('Boy', '8');
    fireEvent.click(ozeteGec());
    await screen.findByRole('button', { name: /Onaya gönder/ });
    expect(screen.queryByRole('radiogroup', { name: 'Form düzeni' })).toBeNull();
  });

  // 5376: taslak masada da açılır; terminal eski kopyayı başkasının yazdığının üstüne yazmaz.
  const TASLAK = { _id: 'f1', kod: 'KF-40', ad: 'Son kontrol', durum: 'Taslak', dolduran: 'Deneme Kalite', tarih: '2026-12-02', veri: {}, liste: { '0_0': 'Evet' }, listeNot: {} };
  async function degisenTaslak(masadaki: Record<string, unknown>) {
    const tpl = [{ _id: 't1', kod: 'KF-40', ad: 'Son kontrol', rev: '01', dsl: '# Yüzey\n? Çapak yok', terminal: true }];
    const { fetch } = sunucu(KM_ONAY, { tpl, frm: [TASLAK] });
    const asil = fetch.getMockImplementation()!;
    const gidenler: { surum: unknown; govde: Record<string, unknown> }[] = [];
    let degisti = false;
    fetch.mockImplementation(async (a: string, i?: RequestInit) => {
      if (degisti && a.includes('/degisiklikler')) {
        const { _id, ...govde } = TASLAK;
        return json({ surum: 9, degisiklikler: [{ koleksiyon: 'frm', kimlik: _id, govde: { ...govde, ...masadaki }, surum: 9 }] });
      }
      if (!a.includes('/kayitlar/frm/')) return asil(a, i);
      const g = JSON.parse(String(i?.body)) as (typeof gidenler)[number];
      gidenler.push(g);
      return g.surum === 9 ? json({ surum: 10 }) : json({ kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }, 409);
    });
    ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Formlar' }));
    fireEvent.click(await screen.findByRole('button', { name: /KF-40 · Son kontrol.*Taslak/ }));
    fireEvent.click(screen.getByRole('radio', { name: /UD/ }));
    fireEvent.click(ozeteGec());
    degisti = true;
    fireEvent.click(await screen.findByRole('button', { name: /Taslak bırak/ }));
    await screen.findByRole('alert');
    return gidenler;
  }

  it('taslağı masadan başkası değiştirdiyse yazılmaz, yazılan ekranda durur; "Güncel taslağı aç" ile onunki gelir ve kaydedilir (5376)', async () => {
    const gidenler = await degisenTaslak({ liste: { '0_0': 'Hayır' }, listeNot: { '0_0': 'ORN masadan' } });
    expect(screen.queryByText(/Sayfayı yenileyip/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Adımlara dön/ }));
    expect(screen.getByRole('radio', { name: /UD/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(await screen.findByRole('button', { name: 'Güncel taslağı aç' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('radio', { name: /Hayır/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(ozeteGec());
    fireEvent.click(await screen.findByRole('button', { name: /Taslak bırak/ }));
    await waitFor(() => expect(gidenler).toHaveLength(2));
    expect(gidenler.map((g) => g.surum)).toEqual([2, 9]);
    expect(gidenler[1]!.govde).toMatchObject({ listeNot: { '0_0': 'ORN masadan' } });
    expect(gidenler[1]!.govde).not.toHaveProperty('_surum');
  });

  it('değişmiş taslağın kutusu her reddedilen denemede görünür yere kayar (5376)', async () => {
    const kayan: string[] = [];
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value(this: Element) { kayan.push(this.className); }, configurable: true, writable: true });
    try {
      const gidenler = await degisenTaslak({ listeNot: { '0_0': 'ORN masadan' } });
      const kutu = () => kayan.filter((x) => x.includes('tc-kt-degismis')).length;
      await waitFor(() => expect(kutu()).toBe(1));
      fireEvent.click(await screen.findByRole('button', { name: /Taslak bırak/ }));
      await waitFor(() => expect(gidenler).toHaveLength(2));
      await waitFor(() => expect(kutu()).toBe(2));
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('taslak masadan onaya gönderildiyse "Güncel taslağı aç" çıkmaz, nedeni yazar (5376)', async () => {
    await degisenTaslak({ durum: 'Onay bekliyor' });
    expect(await screen.findByText(/artık açık değil/)).toBeTruthy();
    expect(screen.queryByText(/Sayfayı yenileyip/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Güncel taslağı aç' })).toBeNull();
  });

  it('yeni formun cevabı kaybolup yeniden gönderilince ikinci kayıt açılmaz (5376)', async () => {
    const { fetch, yazmalar } = sunucu(KM_ONAY, { tpl: [{ _id: 't1', kod: 'KF-40', ad: 'Son kontrol', rev: '01', dsl: '# Yüzey\n? Çapak yok', terminal: true }] });
    const asil = fetch.getMockImplementation()!;
    let kaybolacak = 1;
    fetch.mockImplementation(async (a: string, i?: RequestInit) => {
      const cevap = await asil(a, i);
      if (a.includes('/kayitlar/frm/') && kaybolacak-- > 0) throw new TypeError('Failed to fetch');
      return cevap;
    });
    const { soyle } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: 'Formlar' }));
    fireEvent.click(await screen.findByRole('button', { name: /KF-40 · Son kontrol/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Evet/ }));
    fireEvent.click(ozeteGec());
    fireEvent.click(await screen.findByRole('button', { name: /Taslak bırak/ }));
    await waitFor(() => expect(soyle).toHaveBeenCalledWith(expect.stringContaining('ulaşılamıyor'), 'stop'));
    fireEvent.click(screen.getByRole('button', { name: /Taslak bırak/ }));
    await waitFor(() => expect(soyle).toHaveBeenCalledWith('KF-40 taslak bırakıldı', 'ok'));
    const yollar = yazmalar.map((y) => y.yol).filter((y) => y.includes('/kayitlar/frm/'));
    expect(yollar).toHaveLength(2);
    expect(new Set(yollar).size).toBe(1);
  });

  it('karar kuyruğundaki form bu arada değişirse seçilen karar sıfırlanır (5376)', async () => {
    const kayit = { ...TASLAK, durum: 'Onay bekliyor' };
    const { fetch } = sunucu(KM_ONAY, { frm: [kayit] });
    const { istemci } = ac();
    fireEvent.click(await screen.findByRole('tab', { name: /Karar kuyruğu · 1/ }));
    const onay = () => screen.getByRole('radio', { name: /^Onay/ });
    await screen.findByRole('radiogroup', { name: 'Karar' });
    fireEvent.click(onay());
    expect(onay().getAttribute('aria-checked')).toBe('true');
    const asil = fetch.getMockImplementation()!;
    const { _id, ...govde } = kayit;
    fetch.mockImplementation(async (a: string, i?: RequestInit) => (a.includes('/degisiklikler')
      ? json({ surum: 9, degisiklikler: [{ koleksiyon: 'frm', kimlik: _id, govde: { ...govde, liste: { '0_0': 'Hayır' } }, surum: 9 }] }) : asil(a, i)));
    await istemci.invalidateQueries();
    await waitFor(() => expect(onay().getAttribute('aria-checked')).toBe('false'));
  });

  // 4060-3-3: jsdom yerleşim ölçmez; çubuğun ve tuş takımının kutusu verilir, sayfanın kaydırması izlenir.
  function yerlesim(tusAlt: number, cubukUst: number, tusUst = tusAlt - 320, kapUst = 0) {
    const gorunur = vi.fn();
    const kaydir = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: gorunur, configurable: true, writable: true });
    const kok = document.scrollingElement ?? document.documentElement;
    Object.defineProperty(kok, 'scrollBy', { value: kaydir, configurable: true, writable: true });
    const kutu = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const ust = this.classList.contains('tc-kt-akis-alt') ? cubukUst : this.classList.contains('tc-kt-tuslar') ? tusUst : this.hasAttribute('data-kap') ? kapUst : 0;
      const alt = this.classList.contains('tc-kt-tuslar') ? tusAlt : ust + 60;
      return { top: ust, bottom: alt, left: 0, right: 0, width: 0, height: alt - ust, x: 0, y: ust, toJSON: () => ({}) } as DOMRect;
    });
    onTestFinished(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      delete (kok as { scrollBy?: unknown }).scrollBy;
      kutu.mockRestore();
    });
    return { gorunur, kaydir };
  }

  it('açılan tuş takımı görünür yere kayar; form açılışta kaymaz', async () => {
    const { gorunur, kaydir } = yerlesim(400, 700);
    await akisAc();
    expect(gorunur).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    await waitFor(() => expect(gorunur).toHaveBeenCalledWith({ block: 'nearest' }));
    expect(gorunur.mock.contexts.at(-1)).toBe(screen.getByRole('group', { name: 'Boy tuşları' }));
    expect(kaydir).not.toHaveBeenCalled();
  });

  it('alttaki yapışık çubuk tuş takımını örtüyorsa sayfa örttüğü kadar daha kayar (son tuş satırı çubuğun üstünde kalır)', async () => {
    const { kaydir } = yerlesim(587, 401);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    await waitFor(() => expect(kaydir).toHaveBeenCalledWith({ top: 587 - 401 }));
  });

  it('çubuk örtse de tuş takımının üst satırı ekranın üstünden çıkacak kadar kaydırılmaz (büyük yazılı telefon)', async () => {
    const { kaydir } = yerlesim(587, 401, 120);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    await waitFor(() => expect(kaydir).toHaveBeenCalledWith({ top: 120 }));
  });

  it('kaba sığmayan tuş takımında üst satırı kesikse geri kaydırılır', async () => {
    const { kaydir } = yerlesim(359, 434, -57);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    await waitFor(() => expect(kaydir).toHaveBeenCalledWith({ top: -57 }));
  });

  it('tuş takımı açıkken alttaki çubuk sıkışık (tek satır) olur; kapalıyken değil', async () => {
    await akisAc();
    const cubuk = () => screen.getByRole('button', { name: /Özete geç/ }).closest('.tc-kt-akis-alt')!;
    expect(cubuk().hasAttribute('data-sikisik')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    expect(cubuk().hasAttribute('data-sikisik')).toBe(true);
  });

  it('iç kaydırma kabında üst sınır kabın üst kenarıdır; kaydırılan o kaptır', async () => {
    const { kaydir: sayfa } = yerlesim(587, 401, 252, 132);
    await akisAc();
    const kap = screen.getByRole('region', { name: /ORN-KF-07/ });
    kap.setAttribute('data-kap', '');
    kap.style.overflowY = 'auto';
    Object.defineProperty(kap, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(kap, 'clientHeight', { value: 400, configurable: true });
    const kapKaydir = vi.fn();
    Object.defineProperty(kap, 'scrollBy', { value: kapKaydir, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    await waitFor(() => expect(kapKaydir).toHaveBeenCalledWith({ top: 120 }));
    expect(sayfa).not.toHaveBeenCalled();
  });

  it('tuş takımı açıkken çubukta iki düğme: "N eksik" (Eksiğe git) ve "Özete geç"; uzun açıklama yalnız ekran okuyucuda', async () => {
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    const eksik = screen.getByRole('button', { name: 'Eksiğe git: 5 eksik' });
    expect(eksik.textContent).toBe('5 eksik');
    expect(screen.getByRole('status').className).toBe('tc-gizli-etiket');
    const cubuk = eksik.closest('.tc-kt-akis-alt')!;
    expect(cubuk.querySelector('.tc-kt-bosluk')).toBeNull();
    expect([...cubuk.querySelectorAll('button')].map((d) => d.textContent)).toEqual(['5 eksik', 'Özete geç']);
  });

  it('eksik yokken tuş takımı açık çubukta yalnız "Özete geç" vardır', async () => {
    await akisAc();
    fireEvent.click(vardiya('1'));
    for (const y of screen.getAllByRole('radiogroup', { name: /Tezgah temiz|Takım ömrü uygun/ })) fireEvent.click(within(y).getByRole('radio', { name: /Evet/ }));
    fireEvent.click(screen.getByRole('button', { name: /Çap: boş/ }));
    tus('Çap', '7');
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    tus('Boy', '8');
    const cubuk = screen.getByRole('button', { name: /Özete geç/ }).closest('.tc-kt-akis-alt')!;
    expect([...cubuk.querySelectorAll('button')].map((d) => d.textContent)).toEqual(['Özete geç']);
  });

  it('tuş takımı açıkken Eksiğe git: ilk eksik sayı alanıysa onun tuş takımı açılır ve yeniden görünür kılınır', async () => {
    const { gorunur } = yerlesim(400, 700);
    await akisAc();
    fireEvent.click(vardiya('1'));
    for (const y of screen.getAllByRole('radiogroup', { name: /Tezgah temiz|Takım ömrü uygun/ })) fireEvent.click(within(y).getByRole('radio', { name: /Evet/ }));
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    await waitFor(() => expect(gorunur).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Eksiğe git: 2 eksik' }));
    expect(screen.getByRole('group', { name: 'Çap tuşları' })).toBeTruthy();
    await waitFor(() => expect(gorunur.mock.contexts.at(-1)).toBe(screen.getByRole('group', { name: 'Çap tuşları' })));
    gorunur.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Eksiğe git: 2 eksik' }));
    await waitFor(() => expect(gorunur).toHaveBeenCalledWith({ block: 'nearest' }));
  });

  it('tuş takımı açıkken Eksiğe git: ilk eksik sayı alanı değilse tuş takımı kapanır, sonra bölüme gidilir', async () => {
    const { gorunur } = yerlesim(400, 700);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    gorunur.mockClear();
    const sikisikken: boolean[] = [];
    gorunur.mockImplementation(() => { sikisikken.push(document.querySelector('.tc-kt-akis-alt')?.hasAttribute('data-sikisik') ?? true); });
    fireEvent.click(screen.getByRole('button', { name: 'Eksiğe git: 5 eksik' }));
    expect(screen.queryAllByRole('group', { name: /tuşları$/ })).toHaveLength(0);
    await waitFor(() => expect(gorunur).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' }));
    // Bölüme kaydırma, çubuk iki satıra döndükten sonra olur; sıkışık çubukla ölçülen kaydırma hedefi kaydırır.
    expect(sikisikken).toEqual([false]);
    expect(gorunur.mock.contexts.at(-1)).toBe(screen.getByRole('region', { name: 'Genel' }));
    expect(bolumTusu(/Genel/).getAttribute('aria-current')).toBe('step');
  });
  it('tuş takımı açıkken yan listeden bölüme gidince tuş takımı kapanır, sonra bölüme gidilir', async () => {
    const { gorunur } = yerlesim(400, 700);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    gorunur.mockClear();
    const sikisikken: boolean[] = [];
    gorunur.mockImplementation(() => { sikisikken.push(document.querySelector('.tc-kt-akis-alt')?.hasAttribute('data-sikisik') ?? true); });
    fireEvent.click(bolumTusu(/Genel/));
    expect(screen.queryAllByRole('group', { name: /tuşları$/ })).toHaveLength(0);
    await waitFor(() => expect(gorunur).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' }));
    expect(sikisikken).toEqual([false]);
    expect(gorunur.mock.contexts.at(-1)).toBe(screen.getByRole('region', { name: 'Genel' }));
    expect(bolumTusu(/Genel/).getAttribute('aria-current')).toBe('step');
  });
  it('tuş takımı açık alana yeniden dokununca tuş takımı yeniden görünür yere kayar', async () => {
    const { kaydir } = yerlesim(720, 500);
    await akisAc();
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    await waitFor(() => expect(kaydir).toHaveBeenCalled());
    kaydir.mockClear();
    // Kullanıcı formu elle kaydırmış, tuş takımı yine çubuğun altında kalmış olsun.
    fireEvent.click(screen.getByRole('button', { name: /Boy: boş/ }));
    expect(screen.getAllByRole('group', { name: /tuşları$/ })).toHaveLength(1);
    await waitFor(() => expect(kaydir).toHaveBeenCalledTimes(1));
  });
});
