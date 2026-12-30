import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, akisKomutu, bosDegerler, type AkisDegerleri, type OlayTuru } from './akislar.ts';
import { faturaOzeti, faturaTutari, iadeOzeti } from './fatura-ozeti.ts';
import { KayitCekmecesi } from './KayitFormu.tsx';
import { ornekHamVeri } from './ornek-ham-veri.ts';
import { kurHatasi, tutarSayisi } from './sayi-alani.ts';
import { json, sunucuKur, YAZAN } from './test-ortak.tsx';
import { finansiKur } from './veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BUGUN = '2026-10-15', ORNEK = finansiKur(ornekHamVeri(), BUGUN), { V, motor } = ORNEK;
const M = V.etiket.get(1)!, T = V.etiket.get(2)!;
const deger = (tur: OlayTuru, ek: Partial<AkisDegerleri>): AkisDegerleri => ({ ...bosDegerler(tur, BUGUN), ...ek });

// Beklenen gövdeler formun özetli düzene geçmeden önceki komutundan alınmıştır (aynı girdi, o günkü sayı kutusunun yazımıyla).
const GOVDELER: readonly [string, OlayTuru, Partial<AkisDegerleri>, Record<string, unknown>][] = [
  ['satış, vadeli, kuruşlu', 'satis', { party: M, desc: ' ORN not ', fno: ' ORN-1 ', amount: '1.000,05' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: 'ORN-1', aciklama: 'ORN not', belgeTarihi: '2026-10-15', vade: '2026-11-14', paraBirimi: 'TRY', kur: 1, tutar: 1000.05, kdvOrani: 20 }],
  ['satış, KDV dahil', 'satis', { party: M, incl: true, amount: '122,4' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-11-14', paraBirimi: 'TRY', kur: 1, tutar: 102, kdvOrani: 20 }],
  ['satış, dövizli ve tevkifatlı', 'satis', { party: M, pb: 'EUR', tevk: '5/10', amount: '100,50', pbKur: '42,125' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-11-14', paraBirimi: 'EUR', kur: 42.125, tutar: 100.5, kdvOrani: 20, tevkifatPay: 5, tevkifatPayda: 10 }],
  ['satış, peşin; gizlenen vade gitmez', 'satis', { party: M, method: 'pesin', hesap: '2', due: '2027-01-01', amount: '50' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 50, kdvOrani: 20, pesin: { yontem: 'nakit', hesapId: 2, tarih: '2026-10-15' } }],
  ['satış, çekle', 'satis', { party: M, method: 'cek', cbank: 'ORN Banka', cno: '7', cdue: '2026-12-01', hesap: '1', amount: '50,00' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 50, kdvOrani: 20, cek: { tur: 'cek', banka: 'ORN Banka', seriNo: '7', vade: '2026-12-01' } }],
  ['satış, vadesi boş senetle', 'satis', { party: M, method: 'cek', ckind: 'Senet', cdue: '', amount: '50' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 50, kdvOrani: 20, cek: { tur: 'senet', banka: null, seriNo: null, vade: '2026-11-14' } }],
  ['satış, sipariş ve sevk', 'satis', { party: M, siparis: '3', sevk: '11', date: '2026-10-01', amount: '1.250,50' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-01', vade: '2026-11-14', paraBirimi: 'TRY', kur: 1, tutar: 1250.5, kdvOrani: 20, siparisId: 3, sevkiyatIsiId: 11 }],
  ['satış, sipariş ve firmanın aldığı kalem', 'satis', { party: M, siparis: '3', sevk: 'k12', amount: '1' },
    { yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: 1, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-11-14', paraBirimi: 'TRY', kur: 1, tutar: 1, kdvOrani: 20, siparisId: 3, sevkKalemiId: 12 }],
  ['alış, birim ve kalemle; vadesi boş', 'alis', { party: T, cat: 'Kira', birim: '4', kalem: 'egitim', due: '', amount: '500' },
    { yon: 'gider', tur: 'fatura', kategori: 'kira', firmaId: 2, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 500, kdvOrani: 20, butceBirimNo: 4, butceKalemi: 'egitim' }],
  ['alış, üç ondalık yuvarlanır', 'alis', { party: T, kdv: '1', amount: '1500,255' },
    { yon: 'gider', tur: 'fatura', kategori: 'mal_alimi', firmaId: 2, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-11-14', paraBirimi: 'TRY', kur: 1, tutar: 1500.26, kdvOrani: 1, butceBirimNo: null, butceKalemi: null }],
  ['müşteri iadesi, dövizli', 'iadesat', { asil: '3', fno: 'ORN-I', aciklama: ' ORN ', amount: '40,5' },
    { yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', firmaId: 3, iadeBelgeId: 3, belgeNo: 'ORN-I', aciklama: 'ORN', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'EUR', kur: 35.5, tutar: 40.5, kdvOrani: 20 }],
  ['müşteri iadesi, tevkifatlı', 'iadesat', { asil: '8', date: '2026-10-12', amount: '100' },
    { yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', firmaId: 1, iadeBelgeId: 8, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-12', vade: '2026-10-12', paraBirimi: 'TRY', kur: 1, tutar: 100, kdvOrani: 20, tevkifatPay: 5, tevkifatPayda: 10 }],
  ['tedarikçiye iade', 'iadealis', { asil: '2', amount: '0,01' },
    { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', firmaId: 2, iadeBelgeId: 2, belgeNo: null, aciklama: null, belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 0.01, kdvOrani: 20 }],
];

describe('satış, alış ve iade: komut ve özet (5502)', () => {
  it.each(GOVDELER)('gövde eski formla aynıdır: %s', (_, tur, ek, govde) => {
    const s = akisKomutu(tur, deger(tur, ek), V, motor);
    expect('komutlar' in s && s.komutlar.map((k) => k.govde)).toEqual([govde]);
  });

  it('eksikler birlikte çıkar; gizli alan sorulmaz; komut aynı denetimden geçer', () => {
    const bozuk = deger('alis', { party: 'ORN Yok', date: '', amount: '1.250', kdv: '', pb: 'EUR', pbKur: '', method: 'pesin', hesap: '' });
    expect(Object.keys(akisHatalari('alis', bozuk, V, motor))).toEqual(['party', 'date', 'amount', 'kdv', 'pbKur', 'hesap']);
    expect(akisKomutu('alis', bozuk, V, motor)).toMatchObject({ alan: 'party' });
    expect(akisHatalari('alis', { ...bozuk, party: T, date: BUGUN, amount: '1', kdv: '20', pb: 'TRY', method: 'vadeli' }, V, motor)).toEqual({});
    expect(akisHatalari('satis', deger('satis', { party: M, amount: '0,15', incl: true }), V, motor)).toEqual({ amount: expect.stringContaining('kuruşa uymuyor') as string });
    expect(Object.keys(akisHatalari('iadesat', deger('iadesat', { date: '' }), V, motor))).toEqual(['asil', 'amount', 'date']);
  });

  it('kur virgülle okunur; formun kendi yazdığı kur belirsiz sayılmaz, elle yazılan noktalı kur sorulur', () => {
    expect([kurHatasi('42,125'), tutarSayisi('42,125'), kurHatasi('42.5')]).toEqual([null, 42.125, null]);
    expect(kurHatasi('42.125')).toContain('virgülle');
    for (const x of ['', '0', '-1', 'abc']) expect(kurHatasi(x), x).not.toBeNull();
  });

  const satirlar = (d: AkisDegerleri, kaynak: string | null = null) => faturaOzeti(d, akisHatalari('satis', d, V, motor), V, true, kaynak);
  it('özetteki dört satır belgenin tutarlarıdır: tevkifat düşülür, sipariş ve Logo karşılaştırması KDV dahil tutarla kalır', () => {
    const d = deger('satis', { party: M, amount: '100,05', tevk: '5/10' });
    expect(satirlar(d).sonuc).toBe('Toplam ₺110,05');
    expect(satirlar(d).satirlar.slice(2, 6).map((x) => [x.ad, x.deger])).toEqual([['Tutar', '₺100,05'], ['KDV %20', '₺20,01'], ['Tevkifat 5/10', '−₺10,01'], ['Toplam', '₺110,05']]);
    expect(faturaTutari(d)).toMatchObject({ net: '100.05', dahil: 120.06, kdv: '20.01', tevkifat: '10.01', toplam: '110.05' });
    expect(faturaTutari({ ...d, amount: '122,40', incl: true, tevk: '' })).toMatchObject({ net: '102.00', dahil: 122.4 });
    expect(satirlar({ ...d, amount: '' }).sonuc).toBe('Tutar yazılmadı');
  });

  it('ödeme satırı paranın ne zaman, hangi hesaptan geçeceğini yazar', () => {
    const d = deger('satis', { party: M, amount: '100', hesap: '1' }), son = (ek: Partial<AkisDegerleri>, kaynak: string | null = null) => satirlar({ ...d, ...ek }, kaynak).satirlar.at(-1);
    expect(son({}, 'firma kartından')).toMatchObject({ ad: 'Vade', varsayilan: 'firma kartından' });
    expect(son({ due: '' })).toMatchObject({ varsayilan: 'fatura tarihi' });
    expect(son({ method: 'pesin' })).toMatchObject({ ad: 'Paranın girdiği hesap', deger: 'Ana banka, 15 Eki' });
    expect(son({ method: 'pesin', hesap: '' })).toMatchObject({ deger: null, zorunlu: true, git: 'hesap' });
    expect(son({ method: 'cek', ckind: 'Senet', cdue: '' })).toMatchObject({ ad: 'Senet vadesi', varsayilan: 'fatura tarihinden 30 gün sonra' });
  });

  it('iade özeti asıl faturanın birimi, KDV ve tevkifatıyla yazar', () => {
    const o = (ek: Partial<AkisDegerleri>) => { const d = deger('iadesat', ek); return iadeOzeti(d, akisHatalari('iadesat', d, V, motor), V); };
    expect(o({ asil: '3', amount: '40,5' }).sonuc).toBe('İade toplamı 48,60 EUR');
    expect(o({ asil: '8', amount: '100' }).satirlar.slice(-3).map((x) => x.deger)).toEqual(['₺20,00', '−₺10,00', '₺110,00']);
    expect(o({ amount: '100' })).toMatchObject({ sonuc: 'Fatura seçilmedi', satirlar: [{ deger: null }, { deger: '100' }, {}] });
  });
});

describe('satış, alış ve iade pencereleri (5502)', () => {
  const VADE = { 'GET /musteri-tedarikci/firmalar/1': () => json(200, { firma: { id: 1, vadeGunu: 45 }, adresler: [] }) };
  function ac(tur: OlayTuru, yollar: Record<string, (govde: unknown) => Response> = {}, ilk?: Partial<AkisDegerleri>) {
    const istekler = sunucuKur(YAZAN, { ...VADE, 'GET /finans/satis-siparisleri': () => json(200, { siparisler: [] }), ...yollar }), kapat = vi.fn(), sec = vi.fn();
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><KayitCekmecesi acik tur={tur} ilk={ilk} finans={ORNEK} kapat={kapat} sec={sec} /></BildirimSaglayici></QueryClientProvider>);
    const p = within(screen.getByRole('dialog'));
    const yaz = (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); };
    return { p, yaz, kapat, sec, kaydet: () => { fireEvent.click(p.getByRole('button', { name: /kaydet/ })); }, giden: () => istekler.filter((x) => x.yontem === 'POST').map((x) => x.govde as Record<string, unknown>), kutu: (ad: RegExp) => p.getByLabelText<HTMLInputElement>(ad) };
  }
  const EKLE = 'POST /finans/belgeler/ekle';
  const kimlikler = () => vi.mocked(globalThis.fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => new Headers(s?.headers).get('istek-kimligi'));

  it('eksikler alanlarında birlikte yazar, istek gitmez', async () => {
    const { p, yaz, kaydet, kutu, giden } = ac('alis');
    yaz(/^Fatura tarihi/, ''); yaz(/^Tutar/, '1.250');
    kaydet();
    for (const ad of [/^Tedarikçi/, /^Fatura tarihi/, /^Tutar/]) expect(kutu(ad).getAttribute('aria-invalid')).toBe('true');
    expect(p.getByText('Nokta belirsiz: 1250 ya da 1,25 gibi yazın.')).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(kutu(/^Tedarikçi/)); });
    expect(giden()).toEqual([]);
  });

  it('kuruşa uymayan KDV dahil toplam yazılırken söylenir', () => {
    const { p, yaz } = ac('satis');
    yaz(/^Tutar/, '0,15');
    expect(p.queryByText(/kuruşa uymuyor/)).toBeNull();
    fireEvent.click(p.getByLabelText('Girdiğim tutar KDV dahil'));
    expect(p.getByText(/kuruşa uymuyor/)).toBeTruthy();
  });

  it('para birimi seçilince kur virgülle dolar ve dokunulmadan gider', async () => {
    const { yaz, kaydet, giden, kutu } = ac('satis', { [EKLE]: () => json(200, {}) });
    yaz(/^Müşteri/, M); yaz(/^Tutar/, '100'); yaz(/^Para birimi/, 'EUR');
    expect(kutu(/^Kur /).value).toBe('36,1');
    kaydet();
    await waitFor(() => { expect(giden()).toMatchObject([{ paraBirimi: 'EUR', kur: 36.1 }]); });
  });

  it('vadenin nereden geldiği yazar: kart okununca "firma kartından", kişi değiştirince yazmaz', async () => {
    const { p, yaz } = ac('satis'), ozet = within(p.getByRole('complementary', { name: 'Özet' }));
    expect(ozet.getByText('varsayılan')).toBeTruthy();
    yaz(/^Müşteri/, M);
    expect(ozet.queryByText('firma kartından')).toBeNull();
    expect(await ozet.findByText('firma kartından')).toBeTruthy();
    yaz(/^Vade tarihi/, '2026-12-31');
    expect(ozet.queryByText('firma kartından')).toBeNull();
  });

  it('cevap gelmezse yazılmış olabileceğini söyler; aynısı aynı kimlikle gider; değiştirilen yazılmaz ve nedeni söylenir', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 200 });
    try {
      let dussun = true;
      const { p, yaz, kaydet, kutu, kapat } = ac('satis', { [EKLE]: () => (dussun ? json(503, { kod: 'SUNUCU', mesaj: 'Meşgul.' }) : json(422, { kod: 'GECERSIZ', mesaj: 'Bu istek kimliği başka bir istekte kullanılmış.' })) });
      yaz(/^Müşteri/, M); yaz(/^Tutar/, '100');
      act(() => { const f = kutu(/^Tutar/).closest('form')!; f.requestSubmit(); f.requestSubmit(); });
      expect(await p.findByText(/kayıt yazılmış olabilir/, {}, { timeout: 8000 })).toBeTruthy();
      dussun = false;
      yaz(/^Tutar/, '200');
      kaydet();
      expect(await p.findByText(/ilk deneme yazılmış; yeni kayıt açılmadı/)).toBeTruthy();
      expect(p.queryByText(/istek kimliği/)).toBeNull();
      expect(kutu(/^Tutar/).value).toBe('200');
      expect(kapat).not.toHaveBeenCalled();
      expect(new Set(kimlikler()).size).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it('"Olay seç" yazılmış formda sorar, dokunulmamış formda sormaz', () => {
    const { p, yaz, sec } = ac('iadesat');
    fireEvent.click(p.getByRole('button', { name: 'Olay seç' }));
    expect(sec).toHaveBeenCalledTimes(1);
    yaz(/^İade tutarı/, '5');
    fireEvent.click(p.getByRole('button', { name: 'Olay seç' }));
    expect(sec).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(sec).toHaveBeenCalledTimes(2);
  });

  it('iadede sunucunun reddi tutarın altında yazar, yazılanlar durur', async () => {
    const { p, yaz, kaydet, kutu } = ac('iadesat', { [EKLE]: () => json(409, { kod: 'CAKISMA', mesaj: 'ORN iade toplamı aşıyor.', alan: 'tutar' }) });
    yaz(/^İade edilen/, '1'); yaz(/^İade tutarı/, '5000');
    kaydet();
    expect(await p.findByText('ORN iade toplamı aşıyor.')).toBeTruthy();
    expect([kutu(/^İade tutarı/).getAttribute('aria-invalid'), kutu(/^İade tutarı/).value]).toEqual(['true', '5000']);
  });
});
