import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { AdetKarariCevabi, AdetOnaylariCevabi, SayimYenidenDeneCevabi, SurenIslerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OnayBekleyenler } from './OnayBekleyenler.tsx';

const ONAYCI: Kullanici = { id: 1, ad: 'Deneme Müdür', islemler: ['sayfa.smartes', 'smartes.adet-onayla'] };
const IZLEYICI: Kullanici = { id: 2, ad: 'Deneme İzleyici', islemler: ['sayfa.smartes'] };
const AN = '2026-11-13T10:00:00.000Z';

type Satir = AdetOnaylariCevabi['satirlar'][number];
const satir = (ek: Partial<Satir>): Satir => ({
  id: 1, smartesId: 11, tur: 'saglam', adet: 40, duzeltme: false, durum: 'bekliyor', dogrudan: false, bekleme: null, hata: null, olusma: AN,
  isEmriNo: 'ORN-IE-1', emirId: 7, emirNo: 'ORN-UE-1', opNo: 20, terminalIsi: null, smartesSaglam: 40, makineSaglam: 40,
  istasyonKodu: 'ORN-IST-1', makineKodu: 'ORN-M01', baslangic: AN, kararVeren: null, kararZamani: null, redNedeni: null, fireAdi: null, smartesKullanici: 'ORN Usta', ...ek,
});
const BEKLEYEN: AdetOnaylariCevabi = { satirlar: [
  satir({}),
  satir({ id: 2, smartesId: 12, isEmriNo: 'ORN-IE-2', emirId: null, emirNo: null, opNo: null, makineSaglam: 45 }),
], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'onayla' } as AdetOnaylariCevabi;
const KARARLAR: AdetOnaylariCevabi = { satirlar: [
  satir({ id: 9, durum: 'reddedildi', kararVeren: 'Deneme Müdür', kararZamani: AN, redNedeni: 'ORN neden' }),
], toplam: 1, sayfa: 1, sayfaBoyu: 50, kip: 'onayla' } as AdetOnaylariCevabi;
const BOS: AdetOnaylariCevabi = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50, kip: 'onayla' } as AdetOnaylariCevabi;

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Cagri { yol: string; yontem: string; govde: unknown }

function ac(kullanici: Kullanici, bekleyen: AdetOnaylariCevabi = BEKLEYEN, yazilamayan: AdetOnaylariCevabi = BOS, cakisan: AdetOnaylariCevabi = BOS, adres = '/smartes/onay-bekleyenler') {
  const cagrilar: Cagri[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/smartes/adet-onaylari?gorunum=bekliyor')) return json(200, bekleyen);
    if (yol.startsWith('/smartes/adet-onaylari?gorunum=karar')) return json(200, KARARLAR);
    if (yol.startsWith('/smartes/adet-onaylari?gorunum=yazilamayan')) return json(200, yazilamayan);
    if (yol.startsWith('/smartes/adet-onaylari?gorunum=cakisan')) return json(200, cakisan);
    if (yol === '/smartes/suren-isler') return json(200, { toplam: 0, satirlar: [] } satisfies SurenIslerCevabi);
    if (yol === '/smartes/adet-onaylari/yeniden-dene') return json(200, { yazilan: 1, bekleyen: 0, hatali: 1 } satisfies SayimYenidenDeneCevabi);
    if (yol === '/smartes/adet-onaylari/onayla') return json(200, { islenen: 1, hatalar: [] } satisfies AdetKarariCevabi);
    if (yol === '/smartes/adet-onaylari/reddet') return json(200, { islenen: 1, hatalar: [] } satisfies AdetKarariCevabi);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MemoryRouter initialEntries={[adres]}><BildirimSaglayici><OnayBekleyenler /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
  return cagrilar;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SmartES Onay bekliyor (3173 b)', () => {
  it('onaylayan tek kaydı onaylar; eşleşmeyen emir onaylanamaz; makine sayacı farkı görünür', async () => {
    const cagrilar = ac(ONAYCI);
    const tablo = await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    await waitFor(() => { expect(within(tablo).getAllByRole('button', { name: 'Onayla' })).toHaveLength(2); });
    const [birinci, ikinci] = within(tablo).getAllByRole('button', { name: 'Onayla' });
    expect((ikinci as HTMLButtonElement).disabled).toBe(true);
    expect(within(tablo).getByText(/CORE iş emriyle eşleşmedi/)).toBeTruthy();
    expect(within(tablo).getByText('Makine sayacı 45')).toBeTruthy();
    fireEvent.click(birinci!);
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/smartes/adet-onaylari/onayla')).toBe(true); });
    expect(cagrilar.find((c) => c.yol === '/smartes/adet-onaylari/onayla')?.govde).toEqual({ idler: [1], turler: { 1: 'saglam' } });
    expect(await screen.findByText(/1 kayıt onaylandı ve üretim emrine işlendi/)).toBeTruthy();
  });

  it('4969: bilgisayarda yana kayan tablodur, dar ekranda karar düğmeleri kartta kalır', async () => {
    for (const genis of [true, false]) {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: genis && q.includes('min-width: 1024px'), addEventListener: () => {}, removeEventListener: () => {} }));
      ac(ONAYCI);
      const tablo = await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
      expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(genis);
      cleanup();
    }
  });

  it('red nedeni yazılmadan reddedilmez; nedenle reddedilir; son kararlar görünür', async () => {
    const cagrilar = ac(ONAYCI);
    expect(await screen.findByText('ORN neden', { exact: false })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-1 · Op 20 40 sağlam kaydını reddet' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    expect(cagrilar.some((c) => c.yol === '/smartes/adet-onaylari/reddet')).toBe(false);
    fireEvent.change(within(pencere).getByLabelText(/Red nedeni/), { target: { value: '  ORN sayım hatalı ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/smartes/adet-onaylari/reddet')?.govde).toEqual({ idler: [1], neden: 'ORN sayım hatalı' }); });
  });

  it('3760 (Risk): toplu onayda sayım düzeltmesi varsa önce sorulur; görülen tür onayla gider', async () => {
    const cagrilar = ac(ONAYCI, { satirlar: [
      satir({}),
      satir({ id: 3, smartesId: 13, tur: 'sayim-duzeltme', adet: 2, fireAdi: 'ORN Fazla M30', emirNo: 'ORN-UE-3' }),
    ], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'onayla' } as AdetOnaylariCevabi);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seç: ORN-UE-1 · Op 20' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: ORN-UE-3 · Op 20' }));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Onay bekleyen SmartES kayıtları: toplu işlem' })).getByRole('button', { name: /Seçilenleri onayla/ }));
    expect(await screen.findByText(/1 satır sağlamdan düşer, toplam −2 adet/)).toBeTruthy();
    expect(cagrilar.some((c) => c.yol === '/smartes/adet-onaylari/onayla')).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yol === '/smartes/adet-onaylari/onayla')?.govde).toEqual({ idler: [1, 3], turler: { 1: 'saglam', 3: 'sayim-duzeltme' } });
    });
  });

  it('4851: terminal işiyle çakışan adet iki işi söyler; iki düğme tek dokunuşla karar verir; toplu onayda önce sorulur', async () => {
    const bekleyen = { satirlar: [
      satir({ id: 31, adet: 5, dogrudan: true, bekleme: 'terminal-isi', emirNo: 'ORN-UE-31', terminalIsi: { emirNo: 'ORN-UE-90', opNo: 10 } }),
      satir({ id: 32, adet: 2, dogrudan: true, bekleme: 'terminal-isi', emirNo: 'ORN-UE-32', terminalIsi: { emirNo: 'ORN-UE-90', opNo: 10 } }),
    ], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan' } as AdetOnaylariCevabi;
    const cagrilar = ac(ONAYCI, bekleyen);
    const tablo = await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    expect(within(tablo).getAllByText('Bu sırada tezgâhta terminalden başlatılan ORN-UE-90 · Op 10 çalışıyordu. Parçalar hangi işin?')).toHaveLength(2);
    expect(within(tablo).queryByText('Onayla')).toBeNull();
    fireEvent.click(await within(tablo).findByRole('button', { name: 'ORN-UE-31 · Op 20 5 sağlam: yazma, terminalde sayıldı' }));
    await waitFor(() => { expect(cagrilar.find((c) => c.yol === '/smartes/adet-onaylari/reddet')?.govde).toEqual({ idler: [31], neden: 'Terminalde sayıldı' }); });
    const yaz = within(tablo).getByRole('button', { name: 'ORN-UE-32 · Op 20 2 sağlam: SmartES\'teki işe yaz' });
    await waitFor(() => { expect((yaz as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(yaz);
    const onaylar = () => cagrilar.filter((c) => c.yol === '/smartes/adet-onaylari/onayla');
    await waitFor(() => { expect(onaylar().map((c) => c.govde)).toEqual([{ idler: [32], turler: { 32: 'saglam' } }]); });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seç: ORN-UE-31 · Op 20' }));
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Onay bekleyen SmartES kayıtları: toplu işlem' })).getByRole('button', { name: /Seçilenleri onayla/ }));
    expect(await screen.findByText(/1 satırın adedi terminalde de sayılmış olabilir/)).toBeTruthy();
    expect(screen.queryByText(/sağlamdan düşer, toplam/)).toBeNull();
    expect(onaylar()).toHaveLength(1);
  });

  it('4874: aktarım kapalıyken aynı adıma girilen adet, başka terminal işi gibi gösterilmez', async () => {
    ac(ONAYCI, { satirlar: [
      satir({ id: 33, adet: 5, dogrudan: true, bekleme: 'terminal-isi', emirNo: 'ORN-UE-33', opNo: 20, terminalIsi: { emirNo: 'ORN-UE-33', opNo: 20 } }),
    ], toplam: 1, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan' } as AdetOnaylariCevabi);
    expect(await screen.findByText('SmartES sayım aktarımı kapalıyken bu adıma CORE’da da adet girildi. Aynı parçalarsa yazmayın.')).toBeTruthy();
    expect(screen.queryByText(/terminalden başlatılan/)).toBeNull();
  });

  it('yetkisi olmayan listeyi görür, karar düğmesi görmez', async () => {
    ac(IZLEYICI);
    await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    expect(await screen.findByText(/Onaylamak için “SmartES adetlerini onaylama” yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('4277: Doğrudan kipte açıklama kipe göre; bekleyen satır nedenini söyler; yazılamayanlar kartı nedenle görünür, Yeniden dene dener', async () => {
    const bekleyen = { satirlar: [
      satir({ id: 4, smartesId: 14, tur: 'hurda', adet: 2, dogrudan: true, bekleme: 'fire-eslenmedi', fireAdi: 'ORN Kırık', emirNo: 'ORN-UE-4' }),
      satir({ id: 5, smartesId: 15, adet: -11, duzeltme: true, dogrudan: true, bekleme: 'eksi-fark', emirNo: 'ORN-UE-5' }),
    ], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan', sayimIslenisi: 'ORN işleniş cümlesi.' } as AdetOnaylariCevabi;
    const yazilamayan = { satirlar: [
      satir({ id: 6, smartesId: 16, adet: 5, dogrudan: true, durum: 'hata', hata: 'Bu adım çalışmıyor; önce başlatın.', emirNo: 'ORN-UE-6' }),
      satir({ id: 7, smartesId: 17, adet: 3, dogrudan: true, bekleme: 'kisi-eslenmedi', emirNo: 'ORN-UE-7' }),
    ], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan' } as AdetOnaylariCevabi;
    const cagrilar = ac(ONAYCI, bekleyen, yazilamayan);
    expect(await screen.findByText(/^ORN işleniş cümlesi\. Burada yalnız onaylı kipte gelmiş eski kayıtlar/)).toBeTruthy();
    const onay = await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    expect(within(onay).getByText(/Fire adı eşlenmedi; Eşlemeler > Fire’de eşlenince kendiliğinden yazılır/)).toBeTruthy();
    expect(within(onay).getByText(/SmartES sayacı düştü; onaylanırsa sağlamdan düşer/)).toBeTruthy();
    const tablo = await screen.findByRole('table', { name: 'Yazılamayan SmartES sayımları' });
    expect(within(tablo).getByText('Bu adım çalışmıyor; önce başlatın.')).toBeTruthy();
    expect(within(tablo).getByText(/SmartES kullanıcısı CORE kişisine eşlenmedi/)).toBeTruthy();
    const yazilamayanOkuma = () => cagrilar.filter((c) => c.yol.startsWith('/smartes/adet-onaylari?gorunum=yazilamayan') && c.yontem === 'GET').length;
    const once = yazilamayanOkuma();
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/smartes/adet-onaylari/yeniden-dene' && c.yontem === 'POST')).toBe(true); });
    expect(await screen.findByText(/1 kayıt yazıldı; 0 kayıt eşleme bekliyor, 1 kayıt yine yazılamadı/)).toBeTruthy();
    await waitFor(() => { expect(yazilamayanOkuma()).toBeGreaterThan(once); }, { timeout: 2000 });
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN-UE-6 · Op 20 5 sağlam kaydını reddet' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('4676: yazılamayan satırda SmartES kullanıcısının adı görünür; elle girişle çakışan sayım kendi kartında, yoksa kart yok', async () => {
    const yazilamayan = { satirlar: [
      satir({ id: 7, adet: 3, dogrudan: true, bekleme: 'kisi-eslenmedi', smartesKullanici: 'ORN Usta Yok' }),
      satir({ id: 8, adet: 1, dogrudan: true, bekleme: 'kisi-eslenmedi', emirNo: 'ORN-UE-8', smartesKullanici: null }),
    ], toplam: 2, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan' } as AdetOnaylariCevabi;
    const cakisan = { ...BOS, satirlar: [satir({ id: 21, adet: 10, dogrudan: true, durum: 'yazildi', kararZamani: AN, emirNo: 'ORN-UE-21', smartesKullanici: 'ORN Usta Geç' })], toplam: 1 } as AdetOnaylariCevabi;
    ac(ONAYCI, BEKLEYEN, yazilamayan, cakisan);
    const tablo = await screen.findByRole('table', { name: 'Yazılamayan SmartES sayımları' });
    expect(within(tablo).getByRole('columnheader', { name: 'Kullanıcı' })).toBeTruthy();
    expect(within(tablo).getByText('ORN Usta Yok')).toBeTruthy();
    const kart = await screen.findByRole('table', { name: 'Elle girişle çakışabilecek SmartES sayımları' });
    expect(within(kart).getByText('ORN-UE-21 · Op 20')).toBeTruthy();
    expect(within(kart).getByText('10 sağlam')).toBeTruthy();
    expect(within(kart).getByText('ORN Usta Geç')).toBeTruthy();
    cleanup();
    ac(ONAYCI, BEKLEYEN, yazilamayan);
    await screen.findByRole('table', { name: 'Yazılamayan SmartES sayımları' });
    expect(screen.queryByText('Elle girişle çakışabilecek sayımlar')).toBeNull();
  });

  it('4277: yetkisiz kişi yazılamayanları görür, Yeniden dene pasif ve nedeni yazılı; Onayla kipinde boşsa kart yok', async () => {
    const yazilamayan = { satirlar: [satir({ id: 6, adet: 5, dogrudan: true, durum: 'hata', hata: 'ORN ret' })], toplam: 1, sayfa: 1, sayfaBoyu: 50, kip: 'dogrudan' } as AdetOnaylariCevabi;
    ac(IZLEYICI, { ...BEKLEYEN, kip: 'dogrudan' } as AdetOnaylariCevabi, yazilamayan);
    await screen.findByRole('table', { name: 'Yazılamayan SmartES sayımları' });
    expect((screen.getByRole('button', { name: 'Yeniden dene' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Yeniden denemek ve reddetmek için “SmartES adetlerini onaylama” yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /kaydını reddet/ })).toBeNull();
    cleanup();
    ac(ONAYCI);
    await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    expect(screen.queryByText('Yazılamayan sayımlar')).toBeNull();
    // Onayla kipinde de yazılamayan satır varsa kart görünür (Doğrudan'dan kalan satırlar).
    cleanup();
    ac(ONAYCI, BEKLEYEN, { ...yazilamayan, kip: 'onayla' } as AdetOnaylariCevabi);
    const kart = await screen.findByRole('table', { name: 'Yazılamayan SmartES sayımları' });
    expect(within(kart).getByText('ORN ret')).toBeTruthy();
  });

  it('4761: ?emir= ile yazılamayanlar o emre süzülür ve ilk sırada durur; "Tümünü göster" süzgeci kaldırır; geçersiz emir süzmez', async () => {
    const yazilamayan = { ...BOS, kip: 'dogrudan', satirlar: [satir({ id: 21, dogrudan: true, durum: 'hata', hata: 'ORN neden.' })], toplam: 1 } as AdetOnaylariCevabi;
    const cagrilar = ac(ONAYCI, { ...BOS, kip: 'dogrudan' } as AdetOnaylariCevabi, yazilamayan, BOS, '/smartes/onay-bekleyenler?emir=7');
    expect(await screen.findByText('Yalnız ORN-UE-1')).toBeTruthy();
    const kartlar = () => screen.getAllByRole('heading').map((h) => h.textContent).filter((x) => x === 'Yazılamayan sayımlar' || x === 'Onay bekliyor');
    expect(kartlar()).toEqual(['Yazılamayan sayımlar', 'Onay bekliyor']);
    const yazilamayanYollari = () => cagrilar.map((c) => c.yol).filter((y) => y.includes('gorunum=yazilamayan'));
    expect(yazilamayanYollari()).toEqual(['/smartes/adet-onaylari?gorunum=yazilamayan&sayfaBoyu=200&emir=7']);
    fireEvent.click(screen.getByRole('button', { name: 'Tümünü göster' }));
    await waitFor(() => { expect(kartlar()).toEqual(['Onay bekliyor', 'Yazılamayan sayımlar']); });
    expect(screen.queryByText('Yalnız ORN-UE-1')).toBeNull();
    expect(yazilamayanYollari().at(-1)).toBe('/smartes/adet-onaylari?gorunum=yazilamayan&sayfaBoyu=200');
    cleanup();
    const gecersiz = ac(ONAYCI, BEKLEYEN, BOS, BOS, '/smartes/onay-bekleyenler?emir=7%26x');
    await screen.findByRole('table', { name: 'Onay bekleyen SmartES kayıtları' });
    expect(gecersiz.some((c) => c.yol.includes('emir='))).toBe(false);
  });

  it('4761: süzülen emirde yazılamayan kalmadıysa kart bunu söyler', async () => {
    ac(IZLEYICI, BOS, BOS, BOS, '/smartes/onay-bekleyenler?emir=7');
    expect(await screen.findByText('Bu emirde yazılamayan sayım yok.')).toBeTruthy();
    expect(screen.getByText('Yalnız seçilen emir')).toBeTruthy();
  });
});
