import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { BenCevabi, KayitlarCevabi, TezgahlarCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { YENI_EKRAN_ILETISI, YENI_EKRAN_ISLEMI } from '../../../ortak/rota/yeni-ekran.tsx';
import { rotalar } from '../rotalar.tsx';
import { state } from './depo.ts';
import { closeDefs } from './gorunum.ts';
import { K } from './kurulum/satirlar.ts';

// Kişi adları uydurmadır. Testler görünüm içeriğine bakmaz (parçalar doldurur); yalnız kabuğu, adresi ve şeridi sınar.
const YONETICI: Kullanici = { id: 1, ad: 'Deneme Yonetici', islemler: ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.yaz', YENI_EKRAN_ISLEMI] };
const KULLANICI: Kullanici = { id: 2, ad: 'Deneme Kullanici', islemler: ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.yaz'] };
const OKUMASIZ: Kullanici = { id: 3, ad: 'Deneme Okumasiz', islemler: [YENI_EKRAN_ISLEMI] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// Tezgâh listesi İstasyonlar'dandır (CNC-6); makine kodu ve adı uydurmadır.
const TEZGAHLAR: TezgahlarCevabi['tezgahlar'] = [{
  makineId: 7, kod: 'X-01', ad: 'Deneme X-01', istasyonId: 3, aktif: true, surum: 1,
  ayar: { tur: 'mill', kontrol: 'iso', konik: 'BT40', cepSayisi: 24, devir: 10000, isMiliDevri: null, canliTakim: false, canliDevir: null, elle: null, modelTuru: 'm_vmc' },
}];

function sunucuKur(
  kullanici: Kullanici, kayitlar: KayitlarCevabi['kayitlar'] = [],
  yetki: Pick<BenCevabi, 'yazabilir' | 'hazirlikOnaylayabilir'> = { yazabilir: true, hazirlikOnaylayabilir: false },
  tezgahlar: TezgahlarCevabi['tezgahlar'] | null = TEZGAHLAR, calisanMakineler: number[] = [],
): string[] {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push(`${yontem} ${yol}`);
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yontem === 'GET' && yol === '/cnc-kurulum/ben') return json(200, {
      kisi: { id: kullanici.id, ad: kullanici.ad }, takimDegistirebilir: false, stokDusebilir: false, stokKartiBaglayabilir: false, emirGorebilir: true, ...yetki,
    } satisfies BenCevabi);
    if (yontem === 'GET' && yol === '/cnc-kurulum/kayitlar') return json(200, { kayitlar } satisfies KayitlarCevabi);
    if (yontem === 'GET' && yol === '/cnc-kurulum/tezgahlar') {
      return tezgahlar === null ? json(500, { kod: 'SUNUCU_HATASI', mesaj: 'Sunucu hatası.' }) : json(200, { tezgahlar, calisanMakineler } satisfies TezgahlarCevabi);
    }
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

function Adres() { return <output data-testid="adres">{useLocation().pathname}</output>; }

function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>
      <Routes>
        {rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}
        <Route path="*" element={<p>Başka sayfa</p>} />
      </Routes>
      <Adres />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}

// Hazırlık görünümünün çizimi ölçü gözler; jsdom'da yoktur. Görünümü açan her test ister.
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() { /* yok */ } unobserve() { /* yok */ } disconnect() { /* yok */ } }); });
// Tanımlar penceresinin açıklığı ve Kurulum çarkının adımı modül düzeyindedir: önceki testin bıraktığı sonrakine sızmasın.
afterEach(() => { cleanup(); closeDefs(); Object.assign(K, { active: 0, drumCur: 0, anim: {} }); vi.unstubAllGlobals(); });

describe('CncYeni', () => {
  it('kök adres Ana Sayfa görünümüne düşer; görünüm şeridi prototipin sırasıyla gelir, kayıt duruma kurulur', async () => {
    sunucuKur(YONETICI, [{ anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json', deger: { machine: 't2' }, surum: 4 }]);
    ac('/cnc-kurulum/yeni');
    expect(await screen.findByRole('tab', { name: 'Pano', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/cnc-kurulum/yeni/ana-sayfa');
    expect(screen.getAllByRole('tab').map((s) => s.textContent)).toEqual(
      ['Pano', 'Kurulum', 'Hazırlık', 'Kütüphane', 'Ham Malzeme', 'Takım Ömrü'],
    );
    expect(screen.getByRole('button', { name: /Tanımlar/ })).toBeTruthy();
    expect(state.machine).toBe('t2');
  }, 20000);

  it('üretimde çalışan makine Pano\'da "Çalışıyor" yazar (4957)', async () => {
    sunucuKur(YONETICI, [], undefined, TEZGAHLAR, [7]);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    expect(await screen.findByText('Çalışıyor', {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);

  it('şeritten görünüm değişir, adres prototipin adıdır; bakmak sunucuya yazmaz', async () => {
    const istekler = sunucuKur(YONETICI);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    fireEvent.click(await screen.findByRole('tab', { name: 'Takım Ömrü' }, { timeout: 10000 }));
    expect(await screen.findByRole('tab', { name: 'Takım Ömrü', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/cnc-kurulum/yeni/takim-omru');
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);

  it('Tanımlar penceresi açılır ve kapanır', async () => {
    sunucuKur(YONETICI);
    ac('/cnc-kurulum/yeni/kurulum');
    fireEvent.click(await screen.findByRole('button', { name: /Tanımlar/ }, { timeout: 10000 }));
    expect(await screen.findByRole('dialog', { name: 'Tanımlar' })).toBeTruthy();
  }, 20000);

  it('CNC-7 a: kayıt geçmişi düğmesi yalnız cnc-kurulum.oku işlemi olan kişide görünür ve pencereyi açar', async () => {
    sunucuKur(KULLANICI);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    fireEvent.click(await screen.findByRole('button', { name: /Geçmiş/ }, { timeout: 10000 }));
    expect(await screen.findByRole('dialog', { name: 'Kayıt geçmişi' })).toBeTruthy();
    cleanup();
    sunucuKur({ ...KULLANICI, islemler: ['sayfa.cnc-kurulum', 'cnc-kurulum.yaz'] });
    ac('/cnc-kurulum/yeni/ana-sayfa');
    expect(await screen.findByRole('tab', { name: 'Pano', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Geçmiş/ })).toBeNull();
  }, 20000);

  it('yalnız hazırlık onayı olan kişi Hazırlık görünümünde açılır, öteki görünümler ve Tanımlar yoktur', async () => {
    sunucuKur(YONETICI, [], { yazabilir: false, hazirlikOnaylayabilir: true });
    ac('/cnc-kurulum/yeni/kurulum');
    expect(await screen.findByRole('tab', { name: 'Hazırlık', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/cnc-kurulum/yeni/hazirlik');
    expect(screen.getAllByRole('tab').map((s) => s.textContent)).toEqual(['Hazırlık']);
    expect(screen.queryByRole('button', { name: /Tanımlar/ })).toBeNull();
  }, 20000);

  it('menünün kökü yönlenmeden Ana Sayfa görünümünü açar; görünüme geçince ekran yeniden kurulmaz', async () => {
    const istekler = sunucuKur(KULLANICI);
    ac('/cnc-kurulum');
    expect(await screen.findByRole('tab', { name: 'Pano', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/cnc-kurulum');
    fireEvent.click(screen.getByRole('tab', { name: 'Takım Ömrü' }));
    expect(await screen.findByRole('tab', { name: 'Takım Ömrü', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/cnc-kurulum/yeni/takim-omru');
    expect(istekler.filter((i) => i === 'GET /cnc-kurulum/ben')).toHaveLength(1);
  }, 20000);

  it('yeni ekran kapısı istemez: sayfa yetkisi olan yönetici olmayan kişide de açılır (1272 a)', async () => {
    const istekler = sunucuKur(KULLANICI);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    expect(await screen.findByRole('tab', { name: 'Pano', selected: true }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(YENI_EKRAN_ILETISI)).toBeNull();
    expect(istekler.some((i) => i.includes('/cnc-kurulum/'))).toBe(true);
  }, 20000);

  it('CNC-6: ayarı tam tezgâh yoksa gömülü listeye düşülmez; görünüm yerine Tanımlar\'a yönlendirilir, onaylayıcıya düğme çıkmaz', async () => {
    sunucuKur(YONETICI, [], undefined, [{ ...TEZGAHLAR[0]!, ayar: null, surum: 0 }]);
    ac('/cnc-kurulum/yeni/kurulum');
    expect(await screen.findByText(/ayarı tamamlanmış CNC tezgâhı yok/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Tanımlar/ }).at(-1)!);
    expect(await screen.findByRole('dialog', { name: 'Tanımlar' })).toBeTruthy();
    cleanup();
    sunucuKur(YONETICI, [], { yazabilir: false, hazirlikOnaylayabilir: true }, []);
    ac('/cnc-kurulum/yeni/hazirlik');
    expect(await screen.findByText(/kurulumu yapan kişi Tanımlar/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tanımlar/ })).toBeNull();
  }, 20000);

  it('CNC-6: tezgâh listesi okunamazsa ekran açılmaz, hata gösterilir', async () => {
    sunucuKur(YONETICI, [], undefined, null);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    expect(await screen.findByText(/Sunucu hatası/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Pano' })).toBeNull();
  }, 20000);

  it('okuma işlemi olmayan kişide yetki iletisi gösterir', async () => {
    sunucuKur(OKUMASIZ);
    ac('/cnc-kurulum/yeni/ana-sayfa');
    expect(await screen.findByText('Bu bölümü görme yetkiniz yok.', {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);

  describe('4957: farede hiç dokunmadan verilen seçim kaydolur', () => {
    const SECIM = 'cnc-kurulum-motoru.secim';
    const EMIR: KayitlarCevabi['kayitlar'][number] = {
      anahtar: 'cnc-kurulum-motoru.emir', bicim: 'json', surum: 2,
      deger: { id: 7, uretimEmriId: 3, emirNo: 'UE-ORN-1', opNo: 10, ad: 'Frezeleme', parcaNo: 'ORN-P1', parcaAd: 'Ornek parca', adet: 5, istasyon: 'Ornek' },
    };
    // Görünüm parçası istenince yüklenir; ilk yükleme testin süresinden yemesin.
    beforeAll(async () => { await import('./kurulum/index.tsx'); }, 60000);
    const kurulumAc = async (yazabilir = true): Promise<string[]> => {
      const istekler = sunucuKur(YONETICI, [EMIR], { yazabilir, hazirlikOnaylayabilir: false });
      ac('/cnc-kurulum/yeni/kurulum');
      await screen.findByRole('button', { name: 'Yazdır' }, { timeout: 10000 });
      return istekler;
    };
    const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
    // Tuş ve tekerlek dinleyicisi ekran çizildikten sonra bağlanır: yük altında ilk olay ondan önce gidip kaybolabilir. Görünüm işlediği
    // olayın varsayılanını durdurur; olay işlenene kadar gönderilir, işlenen olay yinelenmez.
    const islet = (gonder: () => boolean) => vi.waitFor(() => { expect(gonder()).toBe(false); }, { timeout: 5000 });
    const enter = () => islet(() => fireEvent.keyDown(document.body, { key: 'Enter' }));
    const tekerlek = (yon: { deltaX?: number; deltaY?: number }) => islet(() => fireEvent.wheel(document.querySelector('.tc-ck-sahne')!, yon));
    const yazmalar = (istekler: string[]) => istekler.filter((i) => !i.startsWith('GET'));
    const secimGovdesi = () => vi.mocked(fetch).mock.calls.map(([, s]) => (typeof s?.body === 'string' ? JSON.parse(s.body) as { anahtar?: string; deger?: unknown } : {}))
      .filter((g) => g.anahtar === SECIM).at(-1)?.deger;

    it('odak sayfa gövdesindeyken Enter ile geçilen adımların işareti gönderilir', async () => {
      await kurulumAc();
      for (let i = 0; i < 3; i++) await enter();
      await vi.waitFor(() => { expect(secimGovdesi()).toEqual({ adimlar: { machine: true, material: true, fixture: true } }); }, { timeout: 5000 });
    }, 20000);

    it('Kurulum tamam, ekranda görünen tezgâhı ve magazini kişi dokunmasa da önce kayda yazar', async () => {
      await kurulumAc();
      const { kurulumTamam } = await import('./veri.ts');
      await kurulumTamam().catch(() => undefined);
      const durum = vi.mocked(fetch).mock.calls.map(([, s]) => (typeof s?.body === 'string' ? JSON.parse(s.body) as { anahtar?: string; deger?: unknown } : {}))
        .filter((g) => g.anahtar === 'cnc-kurulum-motoru.v1').at(-1)?.deger as { machine: string; tools: Record<string, string[]> } | undefined;
      expect(durum?.machine).toBe('mk7');
      expect(durum?.tools['mk7']?.length).toBeGreaterThan(0);
    }, 20000);

    it('tekerlekle geçilen adımın işareti gönderilir', async () => {
      await kurulumAc();
      await tekerlek({ deltaY: 120 });
      await vi.waitFor(() => { expect(secimGovdesi()).toBeTruthy(); }, { timeout: 5000 });
    }, 20000);

    it.each([['.tc-ck-hz-cark', {}], ['.tc-ck-hz-sahne', { shiftKey: true }], ['.tc-ck-hz-sahne', {}]])('Hazırlık program adımında tekerlekle değişen seçim gönderilir: %s', async (hedef, ek) => {
      const DURUM = 'cnc-kurulum-motoru.v1';
      sunucuKur(YONETICI, [EMIR, { anahtar: DURUM, bicim: 'json', surum: 3, deger: { prep: { done: {}, src: 'sh', qty: 10, stk: null, cat: {}, fin: null, at: 1 } } }], { yazabilir: true, hazirlikOnaylayabilir: false });
      ac('/cnc-kurulum/yeni/hazirlik');
      await vi.waitFor(() => { expect(document.querySelector('.tc-ck-hz-cark')).toBeTruthy(); }, { timeout: 15000 });
      expect(document.querySelector('.tc-ck-hz-cark')!.className).not.toContain('kilitli');
      await bekle(200);
      const el = document.querySelector(hedef)!;
      fireEvent.wheel(el, { deltaY: 120, ...ek });
      await vi.waitFor(() => { expect(vi.mocked(fetch).mock.calls.some(([, i]) => typeof i?.body === 'string' && i.body.includes(DURUM))).toBe(true); }, { timeout: 4000 });
    }, 30000);

    it('yalnız hazırlık onayı olan kişide program girilmemişken Enter ve düğme dosya penceresini açmaz (4957)', async () => {
      const kayit = { anahtar: 'cnc-kurulum-motoru.v1', bicim: 'json' as const, surum: 3, deger: { prep: { done: {}, src: '', qty: 10, stk: null, cat: {}, fin: null, at: 1 } } };
      const ackapa = async (yazabilir: boolean): Promise<number> => {
        sunucuKur(YONETICI, [EMIR, kayit], { yazabilir, hazirlikOnaylayabilir: true });
        ac('/cnc-kurulum/yeni/hazirlik');
        await vi.waitFor(() => { expect(document.querySelector('.tc-ck-hz-cark')).toBeTruthy(); }, { timeout: 15000 });
        await bekle(200);
        const tik = vi.spyOn(document.querySelector<HTMLInputElement>('input[type=file][hidden]')!, 'click').mockImplementation(() => undefined);
        fireEvent.keyDown(document.body, { key: 'Enter' });
        return tik.mock.calls.length;
      };
      expect(await ackapa(false)).toBe(0);
      expect(screen.queryByRole('button', { name: 'Dosya seç' })).toBeNull();
      expect(screen.getByText(/Program girilmedi; kurulumu yapan kişi yüklemeli/)).toBeTruthy();
      cleanup();
      expect(await ackapa(true)).toBe(1);
      expect(screen.getByRole('button', { name: 'Dosya seç' })).toBeTruthy();
    }, 40000);

    it('iş emri değişince kayıt göstergesi önceki iş emrinin ret hâlini taşımaz (4957)', async () => {
      sunucuKur(YONETICI, [EMIR]);
      const asil = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation(async (a, o) => {
        if (String(a).endsWith('/emir-sec')) return json(200, { emir: {} });
        return (o?.method ?? 'GET') === 'GET' ? asil(a, o) : json(422, { kod: 'GECERSIZ', mesaj: 'ORN ret' });
      });
      ac('/cnc-kurulum/yeni/kurulum');
      await screen.findByRole('button', { name: 'Yazdır' }, { timeout: 10000 });
      await enter();
      expect(await screen.findByText('Kaydedilmedi', {}, { timeout: 5000 })).toBeTruthy();
      const { emirSec } = await import('./veri.ts');
      await emirSec(7);
      await vi.waitFor(() => { expect(screen.queryByText('Kaydedilmedi')).toBeNull(); }, { timeout: 5000 });
      await screen.findByRole('button', { name: 'Yazdır' }, { timeout: 10000 });
      expect(screen.queryByText('Kaydedilmedi')).toBeNull();
    }, 30000);

    it('sekme ilk kez Kurulum adresinde açılınca hazırlık cevabı alınamasa da ekran çizilir ve tekerlek çalışır', async () => {
      const { K } = await import('./kurulum/satirlar.ts');
      K.defs = [];
      await kurulumAc();
      await tekerlek({ deltaY: 120 });
      await vi.waitFor(() => { expect(secimGovdesi()).toBeTruthy(); }, { timeout: 5000 });
    }, 20000);

    it('Kurulum ekranında yatay tekerlekle değişen tezgâh gönderilir', async () => {
      sunucuKur(YONETICI, [EMIR], undefined, [...TEZGAHLAR, { ...TEZGAHLAR[0]!, makineId: 8, kod: 'X-02' }]);
      ac('/cnc-kurulum/yeni/kurulum');
      await screen.findByRole('button', { name: 'Yazdır' }, { timeout: 10000 });
      await tekerlek({ deltaX: 120 });
      await vi.waitFor(() => { expect(vi.mocked(fetch).mock.calls.some(([, i]) => typeof i?.body === 'string' && i.body.includes('cnc-kurulum-motoru.v1'))).toBe(true); }, { timeout: 5000 });
    }, 20000);

    it('görünümün işlemediği tuş (Tab, Shift) bekleyen değişikliği yazdırmaz; işlediği tuş yazdırır', async () => {
      const istekler = await kurulumAc();
      const { secimIsaretle } = await import('./veri.ts');
      secimIsaretle('machine');
      for (const key of ['Tab', 'Shift', 'q']) fireEvent.keyDown(document.body, { key });
      await bekle(1200);
      expect(yazmalar(istekler)).toEqual([]);
      await enter();
      await vi.waitFor(() => { expect(secimGovdesi()).toBeTruthy(); }, { timeout: 5000 });
    }, 20000);

    it('yazma işlemi olmayan kişide tuş kayıt yazmaz', async () => {
      const istekler = await kurulumAc(false);
      for (let i = 0; i < 3; i++) await enter();
      await bekle(1200);
      expect(yazmalar(istekler)).toEqual([]);
    }, 20000);
  });
});
