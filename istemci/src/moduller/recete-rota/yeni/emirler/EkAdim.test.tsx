import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ekAdimAc, emirSayfasiAc, json, OKUYAN, ornekDurum, sunucuKur, YONETICI } from '../test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 2530 a: emre özel ek operasyon, bölünmemiş emirde de. Kural (yer, başlamışlık, alt parti) Üretim Emirleri'nin ucundadır; burada ekranın
// gönderdiği gövde, ret iletisi ve ek adımın listedeki yeri sınanır. Veriler uydurmadır (test-ortak ornekDurum, UE-0001).
const adim = (id: string, seq: number, opNo: number) => ({
  id, seq, opNo, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
  proc: null, chg: null, cycle: 2, dep: 'bagimli', depQty: null, rejectPct: 0, split: 'tek', minLot: null, resetup: false, alts: [], altTimes: {},
  digerAdaylar: [], ins: [], outs: [],
});
type Ek = NonNullable<NonNullable<ReturnType<typeof ornekDurum>['emirler']>['orders'][number]['ekAdimlar']>[number];
const durum = (ekAdimlar?: Ek[]) => {
  const d = ornekDurum();
  d.routes = { '11': { base: null, steps: [adim('s1', 1, 10), adim('s2', 2, 20)] } } as unknown as typeof d.routes;
  d.emirler = { ...d.emirler!, orders: d.emirler!.orders.map((o) => ({ ...o, status: 'serbest' as const, ...(ekAdimlar ? { ekAdimlar } : {}) })) };
  return d;
};
// Köprü op numarasını sahibinin güncel adımlarından önerir (GET /adimli-emirler/:id).
const isEmri = (sira: number, opNo: number) => ({
  id: 700 + sira, opNo, sira, tip: { id: 21, ad: 'Tornalama', kod: 'TOR' }, ad: 'Tornalama', kaynak: null, istasyon: null, ayarSuresiDk: '10', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], fason: null,
});
const sahip = { emir: { id: 61, isEmirleri: [isEmri(1, 10), isEmri(2, 20)] } };

// 3039: emir Üretim Emirleri'nin emir sayfasında yönetilir; işlemler ve adımlar bu modülün oraya verdiği parçalardır.
const ayrintiAc = async () => {
  emirSayfasiAc(61);
  const a = await screen.findByRole('region', { name: 'Emir sayfası' });
  await within(a).findByRole('list', { name: 'UE-0001 operasyonları' });
  return a;
};
const formAc = async (ilkYer: number | null = null, kapat?: () => void) => {
  ekAdimAc(ilkYer, kapat);
  const f = await screen.findByRole('region', { name: 'Ek adım' });
  await within(f).findByLabelText(/^Operasyon/);
  return f;
};
const adimSatirlari = (liste: HTMLElement) => within(liste).getAllByRole('listitem').filter((li) => li.querySelector('.tc-rr3-op'));

describe('R3 Üretim emirleri: emre özel ek operasyon (2530 a)', () => {
  it('bölünmemiş emre ek adım: seçilen adımın arkasına, op numarası komşuların ortasından, emrin ekrandaki sürümüyle gider (izinli)', async () => {
    const istekler = sunucuKur(YONETICI, {
      durum: durum(),
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, sahip), 'POST /adimli-emirler/61/ek-adim': () => json(200, sahip) },
    });
    const kapat = vi.fn();
    const p = await formAc(null, kapat);
    // Rework hatalı parçanın kalite kararıyla açılır, ek adım türü değildir.
    expect([...(within(p).getByLabelText('Tür') as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Tamir', 'Ek adım']);
    fireEvent.change(within(p).getByLabelText('Tür'), { target: { value: 'tamir' } });
    fireEvent.change(within(p).getByLabelText(/^Yeri/), { target: { value: '10' } });
    fireEvent.change(within(p).getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.change(within(p).getByLabelText('Açıklama'), { target: { value: 'Çapak al' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/adimli-emirler/61/ek-adim')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/adimli-emirler/61/ek-adim')?.govde).toEqual({
      oncekiOpNo: 10, opNo: 15, tur: 'tamir', ad: 'Tornalama', operasyonTipiId: 21, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null,
      aciklama: 'Çapak al', surum: 1,
    });
    await waitFor(() => { expect(kapat).toHaveBeenCalledOnce(); });
  });

  it('emrin başına konan adım ilk adımdan önceki numarayı, sona konan son adımdan 10 sonrasını alır', async () => {
    for (const [yer, beklenen] of [['0', { oncekiOpNo: null, opNo: 5 }], ['20', { oncekiOpNo: 20, opNo: 30 }]] as const) {
      const istekler = sunucuKur(YONETICI, {
        durum: durum(),
        yazmalar: { 'GET /adimli-emirler/61': () => json(200, sahip), 'POST /adimli-emirler/61/ek-adim': () => json(200, sahip) },
      });
      const p = await formAc();
      fireEvent.change(within(p).getByLabelText(/^Yeri/), { target: { value: yer } });
      fireEvent.change(within(p).getByLabelText(/^Operasyon/), { target: { value: '21' } });
      fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
      await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/61/ek-adim')?.govde).toMatchObject(beklenen); });
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it('5453: basılan yer seçilen partide yoksa yer boş gelir ve sorulur, adım emrin başına kaymaz (reddedilen)', async () => {
    const istekler = sunucuKur(YONETICI, { durum: durum(), yazmalar: { 'GET /adimli-emirler/61': () => json(200, sahip), 'POST /adimli-emirler/61/ek-adim': () => json(200, sahip) } });
    const p = await formAc(40);
    const yer = within(p).getByLabelText(/^Yeri/) as HTMLSelectElement;
    expect(yer.value).toBe('');
    fireEvent.change(within(p).getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    expect(within(p).getByText('Adımın yerini seçin.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(yer, { target: { value: '0' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/61/ek-adim')?.govde).toMatchObject({ oncekiOpNo: null }); });
  });

  it('operasyon seçilmeden gönderilmez, hata alanın yanında durur; sahibinin reddi iletisiyle görünür, form açık kalır (reddedilen)', async () => {
    const ileti = 'Alt partisi olan kolun adımları ve birleşme planı değişmez; önce alt partileri birleştirin.';
    const istekler = sunucuKur(YONETICI, {
      durum: durum(),
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, sahip), 'POST /adimli-emirler/61/ek-adim': () => json(409, { kod: 'CAKISMA', mesaj: ileti }) },
    });
    const kapat = vi.fn();
    const p = await formAc(null, kapat);
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    expect(within(p).getByText('Operasyonu seçin.')).toBeTruthy();
    const op = within(p).getByLabelText(/^Operasyon/);
    await waitFor(() => { expect(document.activeElement).toBe(op); });
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(op, { target: { value: '21' } });
    expect(within(p).queryByText('Operasyonu seçin.')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    expect(await within(p).findByText(new RegExp(ileti))).toBeTruthy();
    expect((within(p).getByLabelText(/^Operasyon/) as HTMLSelectElement).value).toBe('21');
    expect(kapat).not.toHaveBeenCalled();
  });

  it('ek adım op sırasıyla rota adımlarının arasında türüyle görünür; başlamamış olan onayla kaldırılır, okuyan kaldıramaz', async () => {
    const ekler: Ek[] = [{ opNo: 15, tur: 'rework', ad: 'Tekrar tornalama', opId: '21', durum: 'bekliyor', saglam: null }];
    const istekler = sunucuKur(YONETICI, { durum: durum(ekler), yazmalar: { 'POST /adimli-emirler/61/ek-adim-kaldir': () => json(200, sahip) } });
    await ayrintiAc();
    const liste = await screen.findByRole('list', { name: 'UE-0001 operasyonları' });
    const satirlar = adimSatirlari(liste);
    expect(satirlar.map((li) => li.querySelector('.tc-rr3-op')?.textContent)).toEqual(['10', '15', '20']);
    expect(satirlar[1]?.textContent).toContain('Rework · rotada yok');
    const cop = within(liste).getByRole('button', { name: 'OP 15 ek adımını kaldır' });
    expect(cop.getAttribute('title')).toBe('Başlamamış ek adımı emirden kaldır');
    // Satırın ızgarası dört hücredir (op, ad, sağlam, durum); düğme durum hücresindedir, dar panelde yeni satıra düşmez.
    expect(satirlar[1]?.children.length).toBe(4);
    expect(cop.closest('li > *')).toBe(within(satirlar[1]!).getByText('Bekliyor').closest('li > *'));
    fireEvent.click(cop);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/61/ek-adim-kaldir')?.govde).toEqual({ opNo: 15, surum: 1 }); });

    cleanup();
    vi.unstubAllGlobals();
    sunucuKur(OKUYAN, { durum: durum(ekler) });
    const okuyan = await ayrintiAc();
    await screen.findByRole('list', { name: 'UE-0001 operasyonları' });
    expect(within(okuyan).queryByRole('button', { name: 'OP 15 ek adımını kaldır' })).toBeNull();
    expect(within(okuyan).queryByRole('button', { name: 'Buraya adım ekle' })).toBeNull();
  });

  it('3039: "Buraya adım ekle" yalnız başlamamış adımın üstündedir; yeri adrese yazar, form yer seçili açılır ve gövde o yeri taşır', async () => {
    const d = durum();
    d.emirler = { ...d.emirler!, opStatus: { '61|root|1': 'calisiyor' } };
    const istekler = sunucuKur(YONETICI, {
      durum: d,
      yazmalar: { 'GET /adimli-emirler/61': () => json(200, sahip), 'POST /adimli-emirler/61/ek-adim': () => json(200, sahip) },
    });
    const liste = within(await ayrintiAc()).getByRole('list', { name: 'UE-0001 operasyonları' });
    const girisler = within(liste).getAllByRole('button', { name: 'Buraya adım ekle' });
    expect(girisler).toHaveLength(1);
    expect(girisler[0]?.getAttribute('title')).toBe('OP 10 ile OP 20 arasına');
    fireEvent.click(girisler[0]!);
    expect(screen.getByLabelText('Adres sorgusu').textContent).toBe('?islem=ek&yer=10');
    cleanup();
    const p = await formAc(10);
    expect((within(p).getByLabelText(/^Yeri/) as HTMLSelectElement).value).toBe('10');
    fireEvent.change(within(p).getByLabelText(/^Operasyon/), { target: { value: '21' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Ek adımı ekle' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/61/ek-adim')?.govde).toMatchObject({ oncekiOpNo: 10, opNo: 15 }); });
  });
});
