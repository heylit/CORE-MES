import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { KmKarantinaSorusu, KmOnaylaGovdesi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kayitYazmalari, kmAc, YONETICI, type SunucuSecenegi, type TestKayitlari } from '../test-ortak.tsx';
import { KM_SORGU_ANAHTARI } from '../veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const ACIK = { _id: 'n1', no: 'NCR-2026-0001', tarih: '2026-10-01', durum: 'Açık', parcaNo: 'ORN-P1', lot: 'ORN-L1', tanim: 'Çap ölçü dışı', mrb: 'Karar bekliyor' };
const ADET = 'Serbest bırakılan adet';
const KONUM = 'Serbest bırakılacak konum';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Lot = KmKarantinaSorusu['karantinaPartileri'][number];
const lot = (partiId: number, redMiktar: string, o: Partial<Lot> = {}): Lot => ({ partiId, lotNo: `ORN-L${String(partiId)}`, redMiktar, sayimdaBulunan: null, ...o });
const soru = (mesaj: string) => (...karantinaPartileri: Lot[]) => json(409, { kod: 'ONAY_GEREKLI', mesaj, ayrinti: { karantinaPartileri } satisfies KmKarantinaSorusu });
const DEGISTI = 'Serbest bırakılabilecek adet bu arada değişti, uygunsuzluk kapatılmadı. Yeni adetleri onaylayın.';
const adetIster = soru('Kaç parçanın serbest bırakılacağı bildirilmedi.');
const adetDegisti = soru(DEGISTI);
const eskiSurum = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt sizden sonra değişmiş.', ayrinti: { neden: 'eski-surum' } });
const konumIster = () => json(422, { kod: 'GECERSIZ', mesaj: 'Partinin karantinadan önceki konumu bilinmiyor; serbest bırakılacak konumu seçin.' });
const yazildi = () => json(200, { surum: 9 });

// Kapatma isteklerine sırayla verilen cevaplar; `uc` öteki uçların cevabı.
type Cevap = (istek: KmOnaylaGovdesi) => Response | Promise<Response>;
function sunucu(cevaplar: readonly Cevap[], uc?: SunucuSecenegi['uc']) {
  const istekler: KmOnaylaGovdesi[] = [];
  const secenek: SunucuSecenegi = {
    uc: (yontem, yol, govde) => {
      if (yontem === 'POST' && /^\/kalite-merkezi\/kayitlar\/ncr\/[^/]+\/onayla$/.test(yol)) {
        istekler.push(govde as KmOnaylaGovdesi);
        return cevaplar[istekler.length - 1]!(govde as KmOnaylaGovdesi);
      }
      return uc?.(yontem, yol, govde) ?? null;
    },
  };
  return { istekler, secenek };
}
const yaz = (form: HTMLElement, etiket: string | RegExp, value: string) => fireEvent.change(within(form).getByLabelText(etiket), { target: { value } });
const bas = (kap: HTMLElement, name: string) => fireEvent.click(within(kap).getByRole('button', { name }));
const pencere = (name: string) => screen.findByRole('dialog', { name });

const KAPANDI = `${ACIK.no} kapandı`;
// Kararı verilmiş kaydı açar, "Uygunsuzluğu kapat"a basar.
async function kapat(cevaplar: readonly Cevap[], uc?: SunucuSecenegi['uc'], mrb = 'Tamir (müşteri onaylı)', ek: TestKayitlari = {}) {
  const { istekler, secenek } = sunucu(cevaplar, uc);
  const ekran = kmAc('uygunsuzluklar?ac=n1', YONETICI, { ncr: [{ ...ACIK, durum: 'MRB değerlendirmesinde', mrb, mrbGerekce: 'Müşteri onayı MO-1' }], ...ek }, secenek);
  const adim = await screen.findByRole('region', { name: 'Kapanış' });
  bas(adim, 'Uygunsuzluğu kapat');
  // Kapanış yazılmadıysa kaydın penceresi ve kapanış adımı yerindedir, "kapandı" denmemiştir.
  const yazilmadi = () => {
    expect(within(screen.getByRole('region', { name: 'Kapanış' })).getByRole('button', { name: 'Uygunsuzluğu kapat' })).toBeTruthy();
    expect(screen.queryByText(KAPANDI)).toBeNull();
    expect(screen.queryByRole('dialog', { name: ADET })).toBeNull();
  };
  return { ...ekran, istekler, yazilmadi };
}

describe('Soruda vazgeçilen kapanış (5365)', () => {
  it('uygunsuzluk açık kalırken müşteri talebi de kapanmaz, "kapandı" denmez', async () => {
    const talep = { _id: 'v1', no: 'VIR-2026-0001', ncrRef: 'n1', talep: 'Tamir', durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı', musteriYetkili: 'ORN', musteriOnayTarihi: '2026-10-09' };
    const { istekler, yazmalar, yazilmadi } = await kapat([() => adetIster(lot(1, '2'))], undefined, undefined, { vir: [talep] });
    bas(await pencere(ADET), 'Vazgeç');
    expect(await screen.findByText('Kapanış gönderilmedi.')).toBeTruthy();
    yazilmadi();
    expect(istekler).toHaveLength(1);
    expect(yazmalar.filter((y) => y.yol.includes('/kayitlar/vir'))).toEqual([]);
  });
});

describe('5383 kapanış penceresi parçanın önceki hâlini söyler', () => {
  const adetler = (p: HTMLElement) => within(p).queryAllByRole<HTMLInputElement>('textbox').map((g) => g.value);
  const RET = '2 adet ilk parçada reddedildi, kırmızı kalır.';

  it('T27 adedin altında tek satır ipucu: kırmızı kalan, yeniden bekleyen, sayımda bulunan; söylenecek yoksa ipucu yoktur', async () => {
    await kapat([() => adetIster(
      lot(7, '5', { notlar: [RET] }), lot(8, '3', { notlar: ['3 adet ilk parça kararını bekliyordu, yeniden bekler.'] }),
      lot(9, '11', { notlar: ['10 adet giriş kontrolünü bekler.'], sayimdaBulunan: '1' }), lot(10, '4'),
    )]);
    const ipuclari = within(await pencere(ADET)).getAllByRole('textbox').map((g) => document.getElementById(g.getAttribute('aria-describedby') ?? '')?.textContent ?? null);
    expect(ipuclari).toEqual([RET, '3 adet ilk parça kararını bekliyordu, yeniden bekler.', '10 adet giriş kontrolünü bekler. 1 parçası sonradan sayımda bulundu.', null]);
  });

  it('T27 hazır yazan adet sunucunun önerdiğidir, önermediyse en çok adettir; kişi en çoğa kadar yazabilir', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '5', { onerilen: '3' }), lot(8, '3', { onerilen: '0' }), lot(9, '4')), yazildi]);
    const p = await pencere(ADET);
    expect(adetler(p)).toEqual(['3', '0', '4']);
    yaz(p, 'Lot ORN-L7 (en çok 5)', '5');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[1]!.serbestMiktarlar).toEqual([{ partiId: 7, miktar: '5' }, { partiId: 8, miktar: '0' }, { partiId: 9, miktar: '4' }]);
  });

  it('T36 sıfır yazılabilir; eksi, harf, boş ve en çoktan fazlası gönderilmez', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '5')), yazildi]);
    const p = await pencere(ADET);
    within(p).getByText('Kalan miktar kırmızı kalır; hiç bırakmayacaksanız 0 yazın.');
    for (const v of ['-1', 'iki', '', '6']) {
      yaz(p, 'Lot ORN-L7 (en çok 5)', v);
      bas(p, "Uygunsuzluğu kapat");
      expect(screen.getByRole('dialog', { name: ADET }), v).toBe(p);
    }
    expect((await screen.findAllByText('Miktarı 0 ile 5 arasında, en çok üç ondalıkla yazın.')).length).toBeGreaterThan(0);
    expect(istekler).toHaveLength(1);
    yaz(p, 'Lot ORN-L7 (en çok 5)', '0');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[1]!.serbestMiktarlar).toEqual([{ partiId: 7, miktar: '0' }]);
  });

  it('T27 pencere açıkken karar geldiyse kapanmaz, nedenini söyleyip yeni adetle sorar; artık yazılamayan adet silinir', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '7')), () => adetDegisti(lot(7, '5', { onerilen: '4', notlar: [RET] })), yazildi]);
    bas(await pencere(ADET), "Uygunsuzluğu kapat");
    const ikinci = await waitFor(() => { const p = screen.getByRole('dialog', { name: ADET }); within(p).getByText(DEGISTI); return p; });
    within(ikinci).getByText(RET);
    expect(adetler(ikinci)).toEqual(['4']);
    bas(ikinci, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler.map((i) => i.serbestMiktarlar?.map((m) => m.miktar))).toEqual([undefined, ['7'], ['4']]);
  });

  it('T27 lotun bırakılacak parçası kalmadıysa söylenir; kapatınca adetsiz gider', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '3')), () => adetDegisti(), yazildi]);
    bas(await pencere(ADET), "Uygunsuzluğu kapat");
    const ikinci = await waitFor(() => { const p = screen.getByRole('dialog', { name: ADET }); within(p).getByText('Serbest bırakılacak kırmızı parça kalmadı.'); return p; });
    expect(adetler(ikinci)).toEqual([]);
    bas(ikinci, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[2]!.serbestMiktarlar).toEqual([]);
  });
});

describe('5398, 5414 adedi kişinin yazacağı parça', () => {
  const YAPILDI = '5 adet ORN-L7 malzemesinden yapıldı.';

  it('uygunsuz malzemeden yapılan ürünün adedi boş gelir, nereden yapıldığı yazar; boş bırakılınca gönderilmez', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '35'), lot(8, '5', { onerilen: '', notlar: [YAPILDI] })), yazildi]);
    const p = await pencere(ADET);
    expect(within(p).getAllByRole<HTMLInputElement>('textbox').map((g) => g.value)).toEqual(['35', '']);
    within(p).getByText(YAPILDI);
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText('Miktarı 0 ile 5 arasında, en çok üç ondalıkla yazın.');
    expect(istekler).toHaveLength(1);
    yaz(p, 'Lot ORN-L8 (en çok 5)', '3');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[1]!.serbestMiktarlar).toEqual([{ partiId: 7, miktar: '35' }, { partiId: 8, miktar: '3' }]);
  });

  it('"Yeniden işle" kararında pencere kontrolü geçen adedi ister; karar değişmeden gider', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '4', { onerilen: '' })), yazildi], undefined, 'Yeniden işle');
    const p = await pencere('Yeniden işlenip kontrolü geçen adet');
    expect(within(p).getByRole<HTMLInputElement>('textbox').value).toBe('');
    yaz(p, 'Lot ORN-L7 (en çok 4)', '3');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[1]).toMatchObject({ govde: { mrb: 'Yeniden işle' }, serbestMiktarlar: [{ partiId: 7, miktar: '3' }] });
  });

  it('kontrol notu istenince nedeni yazılır, kapanış adımı durur, adet sorulmuş sayılmaz', async () => {
    const NOT = 'Yeniden işlenen parçanın ne ile kontrol edildiğini karar gerekçesine yazın (rapor no ya da ölçü aleti).';
    const { yazilmadi } = await kapat([() => adetIster(lot(7, '4', { onerilen: '' })), () => json(400, { kod: 'DOGRULAMA', mesaj: NOT })], undefined, 'Yeniden işle');
    const p = await pencere('Yeniden işlenip kontrolü geçen adet');
    yaz(p, 'Lot ORN-L7 (en çok 4)', '4');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(NOT);
    yazilmadi();
  });
});

describe('5380 uygunsuzluk kapanışında adet ve konum soruları', () => {
  it('sunucu adet isteyince pencere açılır; her lotun adedi yazılarak kapanış yeniden gider', async () => {
    const { istekler, fetch } = await kapat([() => adetIster(lot(7, '10'), lot(8, '2.5')), yazildi]);
    const p = await pencere(ADET);
    expect(fetch.mock.calls.some(([adres]) => adres.includes('/karantina-partileri')), 'soru önceden okunan listeye dayanmaz').toBe(false);
    expect(within(p).getAllByRole('button', { name: 'Kapat' }), 'köşedeki tek "Kapat" vazgeçmedir (KM-10)').toHaveLength(1);
    expect(within(p).getAllByRole<HTMLInputElement>('textbox').map((g) => g.value)).toEqual(['10', '2.5']);
    yaz(p, 'Lot ORN-L7 (en çok 10)', '4,5');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler.map((i) => i.serbestMiktarlar)).toEqual([undefined, [{ partiId: 7, miktar: '4.5' }, { partiId: 8, miktar: '2.5' }]]);
    expect(istekler[1]).toMatchObject({ surum: istekler[0]!.surum, govde: { durum: 'Kapalı', mrb: 'Tamir (müşteri onaylı)' } });
    expect(screen.queryByRole('dialog', { name: ADET })).toBeNull();
  });

  it.each([
    ['bağlantı yokken', () => Promise.reject(new TypeError('Failed to fetch')), /Sunucuya şu an ulaşılamıyor/],
    ['sunucu hata verince', () => json(500, { kod: 'SUNUCU', mesaj: 'Deneme hatası' }), /Deneme hatası/],
    ['kaydı başkası değiştirdiyse', eskiSurum, /Kayıt sizden sonra değişmiş/],
  ] satisfies [string, Cevap, RegExp][])('%s adet sorulmaz, uygunsuzluk kapandı denmez', async (_ad, cevap, ileti) => {
    const { istekler, yazilmadi } = await kapat([cevap]);
    await screen.findByText(ileti);
    yazilmadi();
    expect(istekler).toHaveLength(1);
  });

  it.each(['Vazgeç', 'Kapat'])('adet sorusunda "%s": kapanış gönderilmez, kapanış adımı durur', async (dugme) => {
    const { istekler, yazilmadi } = await kapat([() => adetIster(lot(7, '10'))]);
    bas(await pencere(ADET), dugme);
    await screen.findByText('Kapanış gönderilmedi.');
    yazilmadi();
    expect(istekler).toHaveLength(1);
  });

  it('pencere açıkken başka lot kırmızı olduysa yeniden sorulur; yazılmış adet durur', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '10')), () => adetDegisti(lot(7, '10'), lot(8, '3')), yazildi]);
    const ilk = await pencere(ADET);
    expect(within(ilk).queryByRole('alert')).toBeNull();
    yaz(ilk, 'Lot ORN-L7 (en çok 10)', '4');
    bas(ilk, "Uygunsuzluğu kapat");
    const ikinci = await waitFor(() => { const p = screen.getByRole('dialog', { name: ADET }); within(p).getByLabelText('Lot ORN-L8 (en çok 3)'); return p; });
    expect(within(ikinci).getAllByRole<HTMLInputElement>('textbox').map((g) => g.value)).toEqual(['4', '3']);
    expect(within(ikinci).getByRole('alert').textContent).toBe(DEGISTI);
    bas(ikinci, "Uygunsuzluğu kapat");
    await screen.findByText(KAPANDI);
    expect(istekler[2]!.serbestMiktarlar).toEqual([{ partiId: 7, miktar: '4' }, { partiId: 8, miktar: '3' }]);
  });

  it('eski yer bilinmiyorsa adetten sonra konum sorulur; son istek ikisini de taşır', async () => {
    const { istekler } = await kapat([() => adetIster(lot(7, '10')), konumIster, yazildi],
      (_yontem, yol) => (yol === '/kalite-merkezi/karantina-konumlari' ? json(200, { konumlar: [{ id: 4, kod: 'ORN-A1', ad: null }] }) : null));
    bas(await pencere(ADET), "Uygunsuzluğu kapat");
    const k = await pencere(KONUM);
    yaz(k, /Konum/, '4');
    bas(k, 'Serbest bırak');
    await screen.findByText(KAPANDI);
    expect(istekler[2]).toMatchObject({ serbestMiktarlar: [{ partiId: 7, miktar: '10' }], karantinaHedefKonumId: 4 });
  });

  it('konum listesi okunamazsa boş seçim gösterilmez, nedeni yazılır', async () => {
    const { yazilmadi } = await kapat([() => adetIster(lot(7, '10')), konumIster],
      (_yontem, yol) => (yol === '/kalite-merkezi/karantina-konumlari' ? json(500, { kod: 'SUNUCU', mesaj: 'Konumlar okunamadı.' }) : null));
    bas(await pencere(ADET), "Uygunsuzluğu kapat");
    await screen.findByText('Konumlar okunamadı.');
    yazilmadi();
    expect(screen.queryByRole('dialog', { name: KONUM })).toBeNull();
  });

  // Ekran 15 saniyede bir yenilenir: cevap en yeni sürümle giderse başkasının pencere açıkken yazdığı sessizce ezilir.
  it('pencere açıkken kayıt değişip ekran yenilendiyse cevap ilk isteğin sürümüyle gider ve üstüne yazmaz', async () => {
    let degisti = false;
    const { istekler, istemci, yazilmadi } = await kapat([() => adetIster(lot(7, '10')), (istek) => (istek.surum === 2 ? yazildi() : eskiSurum())],
      (_yontem, yol) => (degisti && yol.startsWith('/kalite-merkezi/degisiklikler')
        ? json(200, { surum: 2, degisiklikler: [{ koleksiyon: 'ncr', kimlik: 'n1', govde: { ...ACIK, _id: undefined, mrb: 'Tamir (müşteri onaylı)', tanim: 'Başkasının yazdığı tanım' }, surum: 2 }] }) : null));
    const p = await pencere(ADET);
    degisti = true;
    await act(() => istemci.refetchQueries({ queryKey: KM_SORGU_ANAHTARI }));
    expect(JSON.stringify(istemci.getQueryData(KM_SORGU_ANAHTARI)), 'ekran yeni hâli okudu').toContain('Başkasının yazdığı tanım');
    bas(p, "Uygunsuzluğu kapat");
    await screen.findByText(/Kayıt sizden sonra değişmiş/);
    expect(istekler.map((i) => i.surum)).toEqual([1, 1]);
    yazilmadi();
  });

  // Talep uygunsuzluktan önce kapanırsa ve uygunsuzluk yazılamazsa kayıt yarım kalır.
  it.each([[true], [false]])('cevabı işlenmiş talep uygunsuzluktan sonra kapanır, kapanış gitmediyse açık kalır (vazgeçildi: %s)', async (vazgecildi) => {
    const { istekler, yazmalar } = await kapat([() => adetIster(lot(7, '10')), yazildi], undefined, undefined,
      { vir: [{ _id: 'v1', no: 'VIR-2026-0001', ncrRef: 'n1', durum: 'Karar geldi', musteriKarari: 'Tamir onaylandı' }] });
    expect(kayitYazmalari(yazmalar, 'vir')).toEqual([]);
    bas(await pencere(ADET), vazgecildi ? 'Vazgeç' : 'Uygunsuzluğu kapat');
    await screen.findByText(vazgecildi ? 'Kapanış gönderilmedi.' : KAPANDI);
    if (!vazgecildi) await waitFor(() => { expect(kayitYazmalari(yazmalar, 'vir')).toHaveLength(1); });
    expect(istekler).toHaveLength(vazgecildi ? 1 : 2);
    expect(kayitYazmalari(yazmalar, 'vir').map((y) => (y.govde as { govde: { durum: string } }).govde.durum)).toEqual(vazgecildi ? [] : ['Kapalı']);
  });
});
