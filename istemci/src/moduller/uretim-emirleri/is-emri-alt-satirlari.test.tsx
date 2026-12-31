import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { Emir, EmirElle, EmirlerCevabi, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 4659: iş emirleri emir tablosunun alt satırlarıdır (aynı sütunlar, ortak başlık).
async function isSatirlari(): Promise<HTMLElement[]> {
  const tablo = await screen.findByRole('table', { name: 'Üretim emirleri' });
  await waitFor(() => { expect(tablo.querySelectorAll('tr[data-tur~="is-emri"]').length).toBeGreaterThan(0); });
  return [...tablo.querySelectorAll<HTMLElement>('tr[data-tur~="is-emri"]')];
}

const EMIR = {
  id: 1, emirNo: 'EM-1', durum: 'planli', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: { id: 3, ad: 'Deneme Tezgah 1' },
  acan: { id: 7, ad: 'Deneme Planlamaci' }, acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
} satisfies Emir;
const isEmri = (id: number, opNo: number, ad: string, kaynak: string | null, durum: string, adaylar: { id: number; ad: string }[] = []) => ({
  id, opNo, sira: opNo / 10, ad, tip: { id: 1, ad, kod: 'TRN' }, kaynak: kaynak === null ? null : { tur: 'makine', id: id, kod: null, ad: kaynak },
  istasyon: { id: 3, kod: 'IST', ad: 'Deneme Istasyon' }, durum, ayarSuresiDk: null, birimSureDk: null, terminGun: null, fason: null,
  adaylar: adaylar.map((a) => ({ kaynak: { tur: 'makine', id: a.id, kod: null, ad: a.ad }, ayarSuresiDk: null, birimSureDk: null })),
});
const ACIK = { is: null, tur: null, makine: null, adaylar: null };
const BASLADI = 'İş başladı.';
const kilitler = { hepsi: null, teslim: null, oncelik: null, isEmirleri: [{ opNo: 10, ...ACIK, is: BASLADI, tur: BASLADI, makine: BASLADI }, { opNo: 20, ...ACIK }, { opNo: 30, ...ACIK }] };
const ayrinti = { emir: { id: 1, emirNo: 'EM-1', surum: 4, kilitler, isEmirleri: [isEmri(70, 10, 'Tornalama', 'Deneme Tezgah 1', 'calisiyor', [{ id: 82, ad: 'Deneme Tezgah 3' }]), isEmri(71, 20, 'Frezeleme', null, 'bekliyor')] } };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4549/4659 liste satırının altında iş emirleri', () => {
  it('satır açılınca iş emirleri SmartES numarasıyla (emir no + op) gelir; veri yalnız açılınca okunur', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, ayrinti),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(istekler.some((i) => i.yol === '/adimli-emirler/1')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const satirlar = await isSatirlari();
    const hucre = (r: HTMLElement, b: string) => r.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect(satirlar.map((r) => hucre(r, 'Emir / iş emri no'))).toEqual(['EM-1-10', 'EM-1-20']);
    expect(satirlar.map((r) => hucre(r, 'Malzeme / operasyon'))).toEqual(['OP 10TRN Tornalama', 'OP 20TRN Frezeleme']);
    expect([hucre(satirlar[0]!, 'Seçilen makine / kişi'), hucre(satirlar[0]!, 'Durum')]).toEqual(['Deneme Tezgah 1, Deneme Tezgah 3', 'Çalışıyor']);
    expect(hucre(satirlar[1]!, 'Seçilen makine / kişi')).toBe('Bütün istasyon');
    expect(screen.queryByText(/^Sayım /)).toBeNull();
  });

  it('4626: her iş emri satırı sağlam, hurda, hatalı, bekleyen, başlama, bitiş ve süreyi yazar; değeri olmayan hücre çizgidir', async () => {
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      { ...ayrinti.emir.isEmirleri[0]!, baslama: '2026-10-06T08:00:00+00:00', bitis: null, ayarSuresiDk: '30.00', birimSureDk: '4.50', eksik: 3, kararBekliyor: 2,
        sayim: { saglam: 6, hurda: 1, red: 0, hatali: 3, kalitede: 2 } },
      { ...ayrinti.emir.isEmirleri[1]!, sayim: null },
    ] } };
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, veri),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const [ilk, ikinci] = await isSatirlari();
    // "+" içeren başlık seçicide sorun çıkarır; hücre başlığıyla aranır.
    const hucre = (r: HTMLElement | undefined, b: string) => [...(r?.querySelectorAll('td') ?? [])].find((t) => t.dataset['baslik'] === b)?.textContent;
    const basliklar = ['Biten adet', 'Hurda', 'Hatalı', 'Bekleyen', 'Süre (ayar + adet)'];
    expect(basliklar.map((b) => hucre(ilk, b))).toEqual(['6+2 karar', '1', '32 kalitede', '3', '30 dk + 4,5 dk/adet']);
    expect(hucre(ilk, 'Üretim başlangıcı')).not.toBe('—');
    expect(hucre(ilk, 'Üretim bitişi')).toBe('—');
    expect(basliklar.map((b) => hucre(ikinci, b))).toEqual(['—', '—', '—', '—', '—']);
  });

  it('4659: Planlanan plandan salt okunur yazılır, Seçilen ondan farklıysa işaretlenir; emir satırında iki sütun boştur', async () => {
    const plan = (id: number, ad: string) => ({ tur: 'makine', id, kod: null, ad });
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      { ...ayrinti.emir.isEmirleri[0]!, planlanan: plan(70, 'Deneme Tezgah 1') },
      { ...ayrinti.emir.isEmirleri[1]!, planlanan: plan(81, 'Deneme Tezgah 2') },
      { ...isEmri(73, 30, 'Taşlama', 'Deneme Tezgah 3', 'bekliyor'), planlanan: null },
      isEmri(74, 40, 'Kontrol', 'Deneme Tezgah 4', 'bekliyor'),
    ] } };
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, veri),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const satirlar = await isSatirlari();
    const hucre = (r: HTMLElement, b: string) => [...r.querySelectorAll('td')].find((t) => t.dataset['baslik'] === b)?.textContent;
    expect(satirlar.map((r) => hucre(r, 'Planlanan makine / kişi'))).toEqual(['Deneme Tezgah 1', 'Deneme Tezgah 2', 'Planlanmadı', '—']);
    expect(satirlar.map((r) => hucre(r, 'Seçilen makine / kişi'))).toEqual(['Deneme Tezgah 1, Deneme Tezgah 3', 'Bütün istasyonplandan farklı', 'Deneme Tezgah 3', 'Deneme Tezgah 4']);
    const emirSatiri = screen.getByText('EM-1').closest('tr')!;
    expect(['Planlanan makine / kişi', 'Seçilen makine / kişi'].map((b) => hucre(emirSatiri, b))).toEqual(['', '']);
  });

  it('5657: planlanan başlangıç ve bitiş iş emrinin satırında; plansız işte Planlanmadı, dış işte gidiş ve dönüş, iptal ve okunamayan planda çizgi', async () => {
    const [a, b] = ['2026-12-29T06:00:00.000Z', '2026-12-30T09:30:00.000Z'];
    const satir = (id: number, ek: object) => ({ ...isEmri(id, id, 'Tornalama', null, 'bekliyor'), ...ek });
    const FASON = { firma: null, gidis: null, donus: null };
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, { emir: { ...ayrinti.emir, isEmirleri: [
        satir(10, { planBaslangic: a, planBitis: b }), satir(20, { planBaslangic: null, planBitis: null }), satir(30, { fason: FASON, planBaslangic: a, planBitis: null }),
        satir(40, { kontrolDisi: true, planBaslangic: a, planBitis: b }), satir(50, { durum: 'iptal', planBaslangic: null, planBitis: null }), satir(60, {}),
      ] } }),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const hucre = (r: HTMLElement, b2: string) => r.querySelector(`td[data-baslik="${b2}"]`)?.textContent;
    expect((await isSatirlari()).map((r) => [hucre(r, 'Planlanan başlangıç'), hucre(r, 'Planlanan bitiş')])).toEqual([
      ['29.12 09:00', '30.12 12:30'], ['Planlanmadı', 'Planlanmadı'], ['Gidiş 29.12 09:00', '—'], ['Gidiş 29.12 09:00', 'Dönüş 30.12 12:30'], ['—', '—'], ['—', '—'],
    ]);
  });

  it('4669: planda bölünmüş iş payları salt okunur yazılır; seçilen paylardan biriyse plandan farklı sayılmaz; bölünmemişte pay satırı yok', async () => {
    const k = (id: number, ad: string) => ({ tur: 'makine' as const, id, kod: null, ad });
    const paylar = [{ kaynak: k(70, 'Deneme Tezgah 1'), adet: 60 }, { kaynak: k(81, 'Deneme Tezgah 2'), adet: 40 }];
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      { ...ayrinti.emir.isEmirleri[0]!, planlanan: k(70, 'Deneme Tezgah 1'), planPaylari: paylar },
      { ...isEmri(81, 30, 'Taşlama', 'Deneme Tezgah 2', 'bekliyor'), planlanan: k(70, 'Deneme Tezgah 1'), planPaylari: paylar },
      { ...isEmri(74, 40, 'Kontrol', 'Deneme Tezgah 4', 'bekliyor'), planlanan: k(70, 'Deneme Tezgah 1') },
    ] } };
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, veri),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const satirlar = await isSatirlari();
    const hucre = (r: HTMLElement, b: string) => [...r.querySelectorAll('td')].find((t) => t.dataset['baslik'] === b)?.textContent;
    expect(satirlar.map((r) => hucre(r, 'Planlanan makine / kişi'))).toEqual([
      'Planda 2 paya bölündüDeneme Tezgah 1: 60 adetDeneme Tezgah 2: 40 adet', 'Planda 2 paya bölündüDeneme Tezgah 1: 60 adetDeneme Tezgah 2: 40 adet', 'Deneme Tezgah 1',
    ]);
    expect(satirlar.map((r) => hucre(r, 'Seçilen makine / kişi')?.includes('plandan farklı'))).toEqual([false, false, true]);
    expect(screen.queryByRole('button', { name: /pay|böl/i })).toBeNull();
  });

  it('4607: SmartES emrinde durumun yanında sayımın SmartES satırına bağlı olup olmadığı yazılır; CORE emrinde yazılmaz', async () => {
    const veri = { emir: { ...ayrinti.emir, smartesKaynakli: true, isEmirleri: [{ ...ayrinti.emir.isEmirleri[0]!, smartesBagli: true }, { ...ayrinti.emir.isEmirleri[1]!, smartesBagli: false }] } };
    sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, veri),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const satirlar = await isSatirlari();
    expect(satirlar.map((r) => r.querySelector('td[data-baslik="Durum"]')?.textContent)).toEqual(['ÇalışıyorSayım SmartES', 'BekliyorSayım CORE']);
  });
});

const makine = (id: number, kod: string, ad: string) => ({ id, kod, ad, aktif: true });
const MAKINELER = { makineler: [makine(70, 'DNM-T1', 'Deneme Tezgah 1'), makine(81, 'DNM-T2', 'Deneme Tezgah 2'), makine(82, 'DNM-T3', 'Deneme Tezgah 3'), { ...makine(83, 'DNM-T4', 'Deneme Tezgah 4'), aktif: false }] };
const tip = (id: number, kod: string, ad: string, aktif = true) => ({ id, kod, ad, aktif, surum: 1 });
const TIPLER = { operasyonTipleri: [tip(1, 'TRN', 'Tornalama'), tip(2, 'FRZ', 'Frezeleme'), tip(3, 'ESK', 'Eski tur', false)] };
const bekleyen = { emir: { ...ayrinti.emir, isEmirleri: [ayrinti.emir.isEmirleri[0]!, { ...isEmri(72, 20, 'Frezeleme', 'Deneme Tezgah 1', 'bekliyor'), kaynak: { tur: 'makine', id: 70, kod: null, ad: 'Deneme Tezgah 1' } }] } };

async function pencereAc(kullanici: Parameters<typeof sunucuKur>[0], veri: unknown, yollar: Record<string, (g: unknown) => Response> = {}, no = 'EM-1-20') {
  const istekler = sunucuKur(kullanici, {
    'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
    'GET /adimli-emirler/1': () => json(200, veri),
    'GET /makineler': () => json(200, MAKINELER),
    'GET /operasyon-tipleri': () => json(200, TIPLER),
    ...yollar,
  });
  ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
  await screen.findByText('EM-1');
  fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
  await isSatirlari();
  fireEvent.click(screen.getByRole('button', { name: `${no} düzenle` }));
  const pencere = await screen.findByRole('dialog');
  await within(pencere).findByLabelText('DNM-T2 · Deneme Tezgah 2');
  return { istekler, pencere };
}

describe('4549 D3-D4 iş emri düzenleme penceresi', () => {
  it('okuyucu kalemi görmez; adaylar ana makinenin ardından yazılır', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, ayrinti) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const [ilk] = await isSatirlari();
    expect(within(ilk!).getByText('Deneme Tezgah 1, Deneme Tezgah 3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /düzenle$/ })).toBeNull();
  });

  it('bekleyen iş emrinde aday seçilip kaydedilir: yalnız adim-adaylari, istek kimliğiyle; ana makine değişmeyince adim-kaynagi gitmez', async () => {
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, { 'POST /adimli-emirler/1/adim-adaylari': () => json(200, bekleyen) });
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-adaylari']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, adaylar: [{ tur: 'makine', id: 81 }], surum: 4 });
    expect(yazilar[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ana makine değişince önce adim-kaynagi, adaylar onun döndürdüğü sürümle gider; aday olan makine ana olunca aday listesinden düşer', async () => {
    const adayli = { emir: { ...bekleyen.emir, isEmirleri: [bekleyen.emir.isEmirleri[0]!, { ...bekleyen.emir.isEmirleri[1]!, adaylar: ayrinti.emir.isEmirleri[0]!.adaylar }] } };
    const yeni = { emir: { ...adayli.emir, surum: 5 } };
    const { istekler, pencere } = await pencereAc(YAZAR, adayli, {
      'POST /adimli-emirler/1/adim-kaynagi': () => json(200, yeni),
      'POST /adimli-emirler/1/adim-adaylari': () => json(200, yeni),
    });
    expect((within(pencere).getByLabelText('DNM-T3 · Deneme Tezgah 3') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Ana makine'), { target: { value: '82' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-kaynagi', '/adimli-emirler/1/adim-adaylari']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, kaynak: { tur: 'makine', id: 82 }, surum: 4 });
    expect(yazilar[1]!.govde).toEqual({ opNo: 20, adaylar: [], surum: 5 });
    expect(yazilar.every((i) => typeof i.kimlik === 'string')).toBe(true);
  });

  it('çalışan iş emrinde ana makine seçilemez, adaylar değişir; ret pencerede yazılır; değişmeyen aday listesi gönderilmez', async () => {
    const { pencere } = await pencereAc(YAZAR, ayrinti, {
      'POST /adimli-emirler/1/adim-adaylari': () => json(409, { kod: 'CAKISMA', mesaj: 'Emir değişti.' }),
    }, 'EM-1-10');
    expect(within(pencere).getByRole('group', { name: 'Ana makine' }).textContent).toBe('Deneme Tezgah 1');
    expect(within(pencere).queryByRole('combobox', { name: 'Ana makine' })).toBeNull();
    expect((within(pencere).getByLabelText('DNM-T3 · Deneme Tezgah 3') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('Emir değişti.');
  });

  it('kişi adayı pencerede görünmez ama kayıtta korunur; pasif makine aday olarak sunulmaz', async () => {
    const kisiAdayi = { kaynak: { tur: 'kisi', id: 9, kod: null, ad: 'Deneme Operator' }, ayarSuresiDk: null, birimSureDk: null };
    const veri = { emir: { ...bekleyen.emir, isEmirleri: [bekleyen.emir.isEmirleri[0]!, { ...bekleyen.emir.isEmirleri[1]!, adaylar: [kisiAdayi] }] } };
    const { istekler, pencere } = await pencereAc(YAZAR, veri, { 'POST /adimli-emirler/1/adim-adaylari': () => json(200, veri) });
    expect(within(pencere).queryByLabelText('DNM-T4 · Deneme Tezgah 4')).toBeNull();
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ opNo: 20, adaylar: [{ tur: 'makine', id: 81 }, { tur: 'kisi', id: 9 }], surum: 4 });
  });

  it('kalem yalnız bekleyen ya da çalışan, fason olmayan iş emrinde', async () => {
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      isEmri(70, 10, 'Tornalama', 'Deneme Tezgah 1', 'tamam'),
      { ...isEmri(71, 20, 'Kaplama', 'Deneme Tezgah 2', 'bekliyor'), fason: { firma: { id: 5, ad: 'Deneme Fason' } } },
      { ...isEmri(72, 30, 'Frezeleme', 'Deneme Tezgah 3', 'bekliyor'), kaynak: { tur: 'makine', id: 82, kod: null, ad: 'Deneme Tezgah 3' } },
    ] } };
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, veri) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    await isSatirlari();
    expect(screen.getAllByRole('button', { name: /^EM-1-\d+ düzenle$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['EM-1-30 düzenle']);
  });

  it('bekleyen iş emrinde yalnız değişen iş alanları is-emri-duzenle ile gider; adaylar onun sürümüyle', async () => {
    const yeni = { emir: { ...bekleyen.emir, surum: 5 } };
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, {
      'POST /adimli-emirler/1/is-emri-duzenle': () => json(200, yeni),
      'POST /adimli-emirler/1/adim-adaylari': () => json(200, yeni),
    });
    const tur = within(pencere).getByLabelText('Operasyon türü') as HTMLSelectElement;
    expect(Array.from(tur.options).map((o) => o.value)).toEqual(['1', '2']);
    fireEvent.change(within(pencere).getByLabelText('Birim süre (dk)'), { target: { value: '2,5' } });
    fireEvent.change(tur, { target: { value: '2' } });
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/is-emri-duzenle', '/adimli-emirler/1/adim-adaylari']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, operasyonTipiId: 2, birimSureDk: '2.5', surum: 4 });
    expect(yazilar[1]!.govde).toEqual({ opNo: 20, adaylar: [{ tur: 'makine', id: 81 }], surum: 5 });
    expect(yazilar.every((i) => typeof i.kimlik === 'string')).toBe(true);
  });

  it('istasyonda başka makine yoksa aday kutusu bunu yazar', async () => {
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, bekleyen),
      'GET /makineler': () => json(200, { makineler: [makine(70, 'DNM-T1', 'Deneme Tezgah 1')] }),
      'GET /operasyon-tipleri': () => json(200, TIPLER),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    fireEvent.click(await screen.findByRole('button', { name: 'EM-1-20 düzenle' }));
    const pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText('Bu istasyonda başka makine yok.')).toBeTruthy();
    expect(within(pencere).queryByRole('checkbox')).toBeNull();
  });

  it('hiçbir şey değişmeden ya da ad boşken Kaydet kapalıdır', async () => {
    const { pencere } = await pencereAc(YAZAR, bekleyen);
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: 'Kaba' } });
    expect(kaydet.disabled).toBe(false);
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: ' ' } });
    expect(kaydet.disabled).toBe(true);
  });

  it('ad kırpılarak, ayar süresi kendi alanıyla gider', async () => {
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, { 'POST /adimli-emirler/1/is-emri-duzenle': () => json(200, bekleyen) });
    fireEvent.change(within(pencere).getByLabelText('Ad'), { target: { value: '  Kaba frezeleme  ' } });
    fireEvent.change(within(pencere).getByLabelText('Ayar süresi (dk)'), { target: { value: '12' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([{ opNo: 20, ad: 'Kaba frezeleme', ayarSuresiDk: '12', surum: 4 }]);
  });

  it('ilk yazı geçip sonraki reddedilince emir yeniden okunur, ileti pencerede kalır', async () => {
    const yeni = { emir: { ...bekleyen.emir, surum: 5 } };
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, {
      'POST /adimli-emirler/1/is-emri-duzenle': () => json(200, yeni),
      'POST /adimli-emirler/1/adim-adaylari': () => json(409, { kod: 'CAKISMA', mesaj: 'Emir değişti.' }),
    });
    const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/adimli-emirler/1').length;
    const once = okuma();
    fireEvent.change(within(pencere).getByLabelText('Birim süre (dk)'), { target: { value: '3' } });
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('Emir değişti.');
    await waitFor(() => { expect(okuma()).toBe(once + 1); });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('çalışan iş emrinde iş alanları kapalıdır ve is-emri-duzenle gitmez', async () => {
    const { istekler, pencere } = await pencereAc(YAZAR, ayrinti, { 'POST /adimli-emirler/1/adim-adaylari': () => json(200, ayrinti) }, 'EM-1-10');
    for (const e of ['Ad', 'Operasyon türü', 'Ayar süresi (dk)', 'Birim süre (dk)']) expect(within(pencere).getByRole('group', { name: e })).toBeTruthy();
    expect(within(pencere).queryByRole('textbox')).toBeNull();
    expect(within(pencere).getByText('İş başladı. Ad, tür, süre ve ana makine değişmez; yalnız öteki makineler değişir.')).toBeTruthy();
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-adaylari']);
  });

  it('adım yazma yetkisi olmayan düzenleyici yalnız makineleri değiştirir; ötekiler nedeniyle kilitlidir', async () => {
    const DUZENLEYICI = { ...YAZAR, islemler: YAZAR.islemler.filter((i) => i !== 'uretim-emirleri.adim-yaz') };
    const { istekler, pencere } = await pencereAc(DUZENLEYICI, bekleyen);
    expect(within(pencere).queryByRole('combobox', { name: 'Operasyon türü' })).toBeNull();
    expect(within(pencere).getByRole('group', { name: 'Ad', description: 'Bu alanı değiştirme yetkiniz yok.' }).textContent).toBe('Frezeleme');
    expect((within(pencere).getByLabelText('Ana makine') as HTMLSelectElement).disabled).toBe(false);
    expect(istekler.some((i) => i.yol === '/operasyon-tipleri')).toBe(false);
  });

  it("SmartES'ten açılan emirde düzenleme düğmeleri yoktur", async () => {
    const veri = { emir: { ...bekleyen.emir, durum: 'planli', arsiv: false, smartesKaynakli: true } };
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, veri) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    await isSatirlari();
    expect(screen.queryByRole('button', { name: /düzenle$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Emri düzenle' })).toBeNull();
  });

  it('4639: makinesi seçilmemiş iş emri "Bütün istasyon" yazar ve kalemi vardır; ana makine seçilince yalnız adim-kaynagi gider', async () => {
    const { istekler, pencere } = await pencereAc(YAZAR, ayrinti, { 'POST /adimli-emirler/1/adim-kaynagi': () => json(200, ayrinti) });
    const satir = screen.getByRole('button', { name: 'EM-1-20 düzenle' }).closest('tr')!;
    expect(within(satir).getByText('Bütün istasyon')).toBeTruthy();
    const ana = within(pencere).getByLabelText('Ana makine') as HTMLSelectElement;
    expect(ana.value).toBe('');
    expect((within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2') as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(ana, { target: { value: '81' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-kaynagi']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, kaynak: { tur: 'makine', id: 81 }, surum: 4 });
  });

  it('4639: makinesiz fason ve istasyonsuz iş emrinde "Bütün istasyon" ve kalem yoktur; fason yazılır', async () => {
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      { ...isEmri(71, 20, 'Kaplama', null, 'bekliyor'), istasyon: null, fason: { firma: { id: 5, ad: 'Deneme Fason' } } },
      { ...isEmri(72, 30, 'Frezeleme', null, 'bekliyor'), istasyon: null },
      isEmri(73, 40, 'Taşlama', null, 'bekliyor'),
    ] } };
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, veri) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const satirlar = await isSatirlari();
    const hucre = (r: HTMLElement) => r.querySelector('td[data-baslik="Seçilen makine / kişi"]')?.textContent;
    expect(satirlar.map(hucre)).toEqual(['Fason', '', 'Bütün istasyon']);
    expect(screen.getAllByRole('button', { name: /^EM-1-\d+ düzenle$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['EM-1-40 düzenle']);
  });

  it('4639: ana makine "Seçilmedi" yapılınca adim-kaynagi null gider, öteki makineler boşalır ve kapanır; adim-adaylari gitmez', async () => {
    const adayli = { emir: { ...bekleyen.emir, isEmirleri: [bekleyen.emir.isEmirleri[0]!, { ...bekleyen.emir.isEmirleri[1]!, adaylar: ayrinti.emir.isEmirleri[0]!.adaylar }] } };
    const { istekler, pencere } = await pencereAc(YAZAR, adayli, { 'POST /adimli-emirler/1/adim-kaynagi': () => json(200, adayli) });
    fireEvent.change(within(pencere).getByLabelText('Ana makine'), { target: { value: '' } });
    const aday = within(pencere).getByLabelText('DNM-T3 · Deneme Tezgah 3') as HTMLInputElement;
    expect(aday.checked).toBe(false);
    expect(aday.disabled).toBe(true);
    expect(within(pencere).getByText(/bütün makinelerinde sıradaki iştir/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-kaynagi']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, kaynak: null, surum: 4 });
  });
});

describe('4549 D4 emri düzenle', () => {
  const emirVerisi = (ek: object = {}) => ({ emir: { ...bekleyen.emir, urun: { id: 501, kod: 'DNM-001', ad: 'Deneme mil' }, adet: 10, oncelik: 3, emirTuru: 'seri', durum: 'planli', arsiv: false, baslangic: '2027-01-05', teslim: '2027-01-15', aciklama: null, teslimBagli: false, ...ek } });
  async function emirPenceresi(veri: unknown, yollar: Record<string, (g: unknown) => Response> = {}) {
    const istekler = sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, veri), ...yollar });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    fireEvent.click(await screen.findByRole('button', { name: 'Emri düzenle' }));
    return { istekler, pencere: await screen.findByRole('dialog') };
  }

  it('yalnız değişen alanlar istek kimliğiyle gider', async () => {
    const veri = emirVerisi();
    const { istekler, pencere } = await emirPenceresi(veri, { 'POST /adimli-emirler/1/duzenle': () => json(200, veri) });
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Teslim'), { target: { value: '2027-01-20' } });
    fireEvent.change(within(pencere).getByLabelText('Açıklama'), { target: { value: '  ORN not  ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazi = istekler.find((i) => i.yontem === 'POST')!;
    expect(yazi.yol).toBe('/adimli-emirler/1/duzenle');
    expect(yazi.govde).toEqual({ teslim: '2027-01-20', aciklama: 'ORN not', surum: 4 });
    expect(yazi.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('siparişe bağlı teslim kapalıdır; başlangıç teslimden sonra olunca kaydedilmez', async () => {
    const { pencere } = await emirPenceresi(emirVerisi({ kilitler: { ...kilitler, teslim: 'Sipariş terminine bağlı; termin önerisinden değişir.' } }));
    expect(within(pencere).getByRole('group', { name: 'Teslim', description: 'Sipariş terminine bağlı; termin önerisinden değişir.' }).textContent).toBe('15 Oca 2027');
    fireEvent.change(within(pencere).getByLabelText('Başlangıç'), { target: { value: '2027-02-01' } });
    expect(within(pencere).getByText('Başlangıç teslimden sonra olamaz.')).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // 4710: adet penceresi emir sayfasındadır; listeden de aynı yere gidilir.
  it('listede "Değiştir" emrin sayfasını adet penceresiyle açar', async () => {
    const adres = () => { const l = useLocation(); return <p>{l.pathname + l.search}</p>; };
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, emirVerisi()),
      'GET /adimli-emirler/1/adet-onizleme': () => json(200, { surum: 4, adet: 10, engel: null, ihtiyac: [], uyarilar: [], planBayat: false, serbestKalan: [] }),
    });
    ac([{ yol: '/uretim-emirleri', ekran: () => <UretimEmirleri emirAcma={{ acabilir: true, ustDugmeler: null, sar: (i) => i, yeniEmir: () => null, isAcma: {} }} /> }, { yol: '/uretim-emirleri/:id', ekran: adres }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    fireEvent.click(await screen.findByRole('button', { name: 'Emri düzenle' }));
    const degistir = await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Değiştir' });
    await waitFor(() => { expect((degistir as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(degistir);
    expect(await screen.findByText('/uretim-emirleri/1?islem=adet')).toBeTruthy();
  });

  it('arşivdeki ya da biten emirde Emri düzenle yoktur', async () => {
    for (const ek of [{ arsiv: true }, { durum: 'bitti' }]) {
      sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, emirVerisi(ek)) });
      ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
      await screen.findByText('EM-1');
      fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
      await isSatirlari();
      expect(screen.queryByRole('button', { name: 'Emri düzenle' })).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
  });
});

describe('5656 Durum ve Son durum listede yazılır', () => {
  const ZAMAN = '2026-12-19T08:00:00+00:00';
  const ELLE: EmirElle = { id: 9, statu: 'malzeme', not: null, kisiAdi: 'ORN-Kişi', zaman: ZAMAN };
  const NOT = { id: 4, metin: 'Takım yarın', etiket: null, kisiAdi: 'ORN-Kişi', zaman: ZAMAN };
  const adim = (isEmriId: number, opNo: number, ad: string, sistemStatusu: string, ek: object = {}) =>
    ({ isEmriId, opNo, ad, durum: 'bekliyor', hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu, elle: null, sonDurum: null, sablondanFark: 0, maddeler: [], ...ek });
  const MATRIS = { yazabilir: true, emirler: [{ emirId: 1, emirNo: 'EM-1', urun: { kod: 'DNM-001', ad: 'Deneme mil' }, durum: 'planli', teslim: null, adet: 10, revizyon: null, sonGuncelleme: null, sonDurum: null,
    adimlar: [adim(70, 10, 'Tornalama', 'uretimde'), adim(71, 20, 'Frezeleme', 'baslayabilir', { sonDurum: NOT, elle: { ...ELLE, statu: 'cizim' } })] }] };
  const YAZAN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.adim-durumu-yaz' as const] };
  const kur = (emir: IzlemeEmri, kullanici = YAZAN, matris: () => Response = () => json(200, MATRIS)) => sunucuKur(kullanici, {
    'GET /uretim-emirleri': () => json(200, { emirler: [emir] } satisfies IzlemeListeCevabi), 'GET /adimli-emirler/1': () => json(200, ayrinti),
    'GET /adimli-emirler/adim-matrisi': matris, 'GET /uretim-emirleri/1/elle-statu': () => json(200, { emirDurumu: 'planli', elle: null, gecmis: [] }),
  });
  const hucre = (r: Element, b: string) => r.querySelector<HTMLElement>(`td[data-baslik="${b}"]`)!;
  const acil = async () => {
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    return isSatirlari();
  };

  it('emirde ve adımda iki hücre de düğmedir; adım satırı kendi statüsünü ve notunu yazar; basmak emri açmaz', async () => {
    kur({ ...EMIR, emirElle: ELLE, bekletme: null, rotaBekliyor: true });
    const [ilk, ikinci] = await acil();
    await waitFor(() => { expect(hucre(ikinci!, 'Son durum').textContent).toContain('Takım yarın'); });
    expect([hucre(ilk!, 'Durum').textContent, hucre(ilk!, 'Son durum').textContent]).toEqual(['Üretimde', 'Yaz']);
    expect(hucre(ikinci!, 'Durum').textContent).toContain('elle · ORN-KişiOtomatik: Başlayabilir');
    const emir = screen.getByText('EM-1').closest('tr')!;
    // Elle durum emrin uyarısını örtmez.
    expect(hucre(emir, 'Durum').textContent).toBe('Malzemeelle · ORN-KişiOtomatik: PlanlıRota bekliyor');
    fireEvent.click(within(hucre(emir, 'Durum')).getByRole('button', { name: /durum Malzeme bekliyor, elle, değiştir/ }));
    expect(await screen.findByRole('dialog', { name: 'EM-1 · Durum' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(hucre(ikinci!, 'Son durum')).getByRole('button'));
    expect(await screen.findByRole('dialog', { name: 'EM-1 · OP 20 Frezeleme · Son durum' })).toBeTruthy();
    expect(screen.queryByText('Başka sayfa')).toBeNull();
  });

  it('beklemedeki emrin durumuna yazılmaz, notuna yazılır; yazma yetkisi yoksa düğme yoktur', async () => {
    kur({ ...EMIR, bekletme: { neden: 'malzeme', not: null, kisi: { id: 7, ad: 'ORN-Kişi' }, zaman: ZAMAN } });
    await acil();
    const emir = screen.getByText('EM-1').closest('tr')!;
    expect([hucre(emir, 'Durum').textContent, within(hucre(emir, 'Durum')).queryByRole('button')]).toEqual(['Planlı Beklemede', null]);
    expect(within(hucre(emir, 'Son durum')).getByRole('button')).toBeTruthy();
    cleanup();
    kur({ ...EMIR, emirElle: ELLE }, OKUYUCU);
    const satirlar = await acil();
    await waitFor(() => { expect(hucre(satirlar[0]!, 'Durum').textContent).toBe('Üretimde'); });
    for (const r of [screen.getByText('EM-1').closest('tr')!, ...satirlar]) expect(within(hucre(r, 'Durum')).queryByRole('button')).toBeNull();
  });

  it('adım durumu okunamazsa iş emrinin kendi durumu yazılır, düğme çıkmaz', async () => {
    kur(EMIR, YAZAN, () => json(500, { kod: 'SUNUCU', mesaj: 'x' }));
    const [ilk] = await acil();
    expect([hucre(ilk!, 'Durum').textContent, within(hucre(ilk!, 'Durum')).queryByRole('button')]).toEqual(['Çalışıyor', null]);
  });
});

describe('5765 alt parçalı emrin alt satırları', () => {
  it('her parça kendi satırıyla gelir, işler rotadaki numarayla altındadır; iş numarası değişmez', async () => {
    const dal = (ad: string, kaynakOpNo: number | null) => ({ ad, malzeme: { id: 9, kod: `DNM-${ad}`, ad: `Deneme ${ad}` }, kaynakOpNo });
    const parcali = { emir: { ...ayrinti.emir, isEmirleri: [
      { ...isEmri(70, 10, 'Montaj', null, 'bekliyor'), sira: 4, tur: 'rota', dal: null }, { ...isEmri(71, 1010, 'Tornalama', null, 'tamam'), sira: 1, tur: 'rota', dal: dal('K1', 10) },
      { ...isEmri(72, 1020, 'Frezeleme', null, 'bekliyor'), sira: 2, tur: 'rota', dal: dal('K1', 20) }, { ...isEmri(73, 1030, 'Tornalama', null, 'bekliyor'), sira: 3, tur: 'rota', dal: dal('K2', 10) }, { ...isEmri(74, 1035, 'Çapak', null, 'bekliyor'), sira: 3.5, tur: 'ek', dal: dal('K2', null) },
    ] } };
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, parcali) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    await isSatirlari();
    const satirlar = [...screen.getByRole('table', { name: 'Üretim emirleri' }).querySelectorAll('tr[data-alt-satir]')];
    const yaz = (b: string) => satirlar.map((r) => r.querySelector(`td[data-baslik="${b}"]`)?.textContent);
    expect(yaz('Emir / iş emri no')).toEqual(['K1', 'EM-1-1010', 'EM-1-1020', 'K2', 'EM-1-1030', 'EM-1-1035', 'Mamul', 'EM-1-10']);
    expect(yaz('Malzeme / operasyon')).toEqual(['DNM-K1Deneme K1', 'OP 10TRN Tornalama', 'OP 20TRN Frezeleme', 'DNM-K2Deneme K2', 'OP 10TRN Tornalama', 'iş 1035TRN Çapak', 'DNM-001Deneme mil', 'OP 10TRN Montaj']);
    expect(yaz('Durum').filter((_, n) => [0, 3, 6].includes(n))).toEqual(['Üretimde1/2 işlem bitti', 'Bekliyor0/2 işlem bitti', 'Bekliyor0/1 işlem bitti']);
  });
});
