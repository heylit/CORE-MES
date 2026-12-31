import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, akisKomutu, bosDegerler, type AkisDegerleri } from './akislar.ts';
import { KayitCekmecesi } from './KayitFormu.tsx';
import { kisaOzet, type KisaOlay } from './kisa-olaylar.ts';
import { belge, ornekHamVeri } from './ornek-ham-veri.ts';
import { json, sunucuKur, YAZAN } from './test-ortak.tsx';
import { finansiKur } from './veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BUGUN = '2026-10-15', HAM = ornekHamVeri();
const alis = (id: number, firmaId: number, paraBirimi: string, kalan: string) => belge({ id, firmaId, yon: 'gider', kategori: 'mal_alimi', paraBirimi, kalan });
HAM.belgeler.push(alis(21, 3, 'EUR', '80.00'), alis(22, 2, 'EUR', '80.00'), alis(23, 3, 'TRY', '900.00'));
const ORNEK = finansiKur(HAM, BUGUN), { V, motor } = ORNEK;
const deger = (tur: KisaOlay, ek: Partial<AkisDegerleri>): AkisDegerleri => ({ ...bosDegerler(tur, BUGUN), ...ek });
const hatalar = (tur: KisaOlay, ek: Partial<AkisDegerleri>) => akisHatalari(tur, deger(tur, ek), V, motor);
const ozet = (tur: KisaOlay, ek: Partial<AkisDegerleri>) => { const o = kisaOzet(tur, deger(tur, ek), hatalar(tur, ek), V); return { sonuc: o.sonuc, satirlar: Object.fromEntries(o.satirlar.map((s) => [s.ad, s.deger])) }; };

// Beklenen gövdeler formun özetli düzene geçmeden önceki komutundan alınmıştır (aynı girdi, o günkü sayı kutusunun yazımıyla).
const GOVDELER: readonly [string, KisaOlay, Partial<AkisDegerleri>, Record<string, unknown>[]][] = [
  ['maaş', 'sabit', { hesap: '1', amount: '1.250,50', desc: 'Ekim' },
    [{ yon: 'gider', tur: 'faturasiz', kategori: 'personel', firmaId: null, aciklama: 'Ekim', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 1250.5, kdvOrani: 0, butceBirimNo: null, butceKalemi: null, pesin: { yontem: 'banka', hesapId: 1, tarih: '2026-10-15' } }]],
  ['kira, birim ve kalemle', 'sabit', { hesap: '1', cat: 'Kira', amount: '1250,5', birim: '3', kalem: 'kira' },
    [{ yon: 'gider', tur: 'faturasiz', kategori: 'kira', firmaId: null, aciklama: 'Kira', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 1250.5, kdvOrani: 0, butceBirimNo: 3, butceKalemi: 'kira', pesin: { yontem: 'banka', hesapId: 1, tarih: '2026-10-15' } }]],
  ['dövizli hesaptan kira', 'sabit', { hesap: '3', cat: 'Kira', amount: '10' },
    [{ yon: 'gider', tur: 'faturasiz', kategori: 'kira', firmaId: null, aciklama: 'Kira', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'EUR', kur: 36.1, tutar: 10, kdvOrani: 0, butceBirimNo: null, butceKalemi: null, pesin: { yontem: 'banka', hesapId: 3, tarih: '2026-10-15' } }]],
  ['kredi taksiti', 'sabit', { hesap: '1', cat: 'kredi', principal: '1.000,25', interest: '100' },
    [{ yon: 'gider', tur: 'faturasiz', kategori: 'kredi_anapara', firmaId: null, aciklama: 'Kredi taksiti (anapara)', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 1000.25, kdvOrani: 0, butceBirimNo: null, butceKalemi: null, pesin: { yontem: 'banka', hesapId: 1, tarih: '2026-10-15' } }, { yon: 'gider', tur: 'faturasiz', kategori: 'faiz', firmaId: null, aciklama: 'Kredi taksiti (faiz)', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 100, kdvOrani: 0, butceBirimNo: null, butceKalemi: null, pesin: { yontem: 'banka', hesapId: 1, tarih: '2026-10-15' } }]],
  ['yalnız faiz', 'sabit', { hesap: '1', cat: 'kredi', interest: '100,10' },
    [{ yon: 'gider', tur: 'faturasiz', kategori: 'faiz', firmaId: null, aciklama: 'Kredi taksiti (faiz)', belgeTarihi: '2026-10-15', vade: '2026-10-15', paraBirimi: 'TRY', kur: 1, tutar: 100.1, kdvOrani: 0, butceBirimNo: null, butceKalemi: null, pesin: { yontem: 'banka', hesapId: 1, tarih: '2026-10-15' } }]],
  ['eksi bakiye', 'banka', { hesap: '1', gercek: '-1.500,75', aciklama: 'Ekstre' },
    [{ tarih: '2026-10-15', gercekBakiye: -1500.75, neden: 'Ekstre' }]],
  ['sıfır bakiye', 'banka', { hesap: '2', gercek: '0', aciklama: 'Ekstre' },
    [{ tarih: '2026-10-15', gercekBakiye: 0, neden: 'Ekstre' }]],
  ['aktarım', 'virman', { kaynak: '1', hedef: '2', amount: '99,90', aciklama: 'Kasa' },
    [{ kaynakHesapId: 1, hedefHesapId: 2, tarih: '2026-10-15', tutar: 99.9, aciklama: 'Kasa' }]],
  ['mahsup', 'mahsup', { satis: '3', alis: '21', satisTutari: '10,5' },
    [{ firmaId: 3, satisBelgeId: 3, alisBelgeId: 21, satisTutari: 10.5, tarih: '2026-10-15' }]],
  ['mahsup, iki para birimi', 'mahsup', { satis: '3', alis: '23', satisTutari: '10', alisTutari: '355,5' },
    [{ firmaId: 3, satisBelgeId: 3, alisBelgeId: 23, satisTutari: 10, alisTutari: 355.5, tarih: '2026-10-15' }]],
  ['avans', 'avans', { odeme: '4', belge: '2', amount: '100,5' },
    [{ tarih: '2026-10-15', dagitimlar: [{ belgeId: 2, belgeTutari: 100.5 }] }]],
  ['avans, iki para birimi', 'avans', { odeme: '4', belge: '22', amount: '5', capraz: '42,125' },
    [{ tarih: '2026-10-15', dagitimlar: [{ belgeId: 22, belgeTutari: 5, caprazKur: 42.125 }] }]],
];

describe('faturasız ödeme, bakiye, aktarım, mahsup, avans: komut ve özet (5502)', () => {
  it.each(GOVDELER)('gövde eski formla aynıdır: %s', (_, tur, ek, govdeler) => {
    const s = akisKomutu(tur, deger(tur, ek), V, motor);
    expect('komutlar' in s && s.komutlar.map((k) => k.govde)).toEqual(govdeler);
  });

  it('boş formun eksikleri birlikte çıkar', () => {
    const alanlar = (tur: KisaOlay, ek: Partial<AkisDegerleri> = {}) => Object.keys(hatalar(tur, { hesap: '', date: '', ...ek }));
    expect(alanlar('sabit')).toEqual(['amount', 'date', 'hesap']);
    expect(alanlar('banka')).toEqual(['hesap', 'gercek', 'aciklama']);
    expect(alanlar('virman')).toEqual(['kaynak', 'hedef', 'date', 'amount']);
    expect(alanlar('mahsup')).toEqual(['satis', 'alis', 'satisTutari', 'date']);
    expect(alanlar('avans')).toEqual(['odeme', 'belge', 'amount', 'date']);
  });

  it('kredi: ikisi boş ya da biri okunmuyorsa durur, öteki tek başına gitmez', () => {
    expect(Object.keys(hatalar('sabit', { hesap: '1', cat: 'kredi' }))).toEqual(['principal']);
    expect(Object.keys(hatalar('sabit', { hesap: '1', cat: 'kredi', principal: '0', interest: '0' }))).toEqual(['principal']);
    expect(Object.keys(hatalar('sabit', { hesap: '1', cat: 'kredi', principal: '1000', interest: 'abc' }))).toEqual(['interest']);
    expect(ozet('sabit', { hesap: '1', cat: 'kredi', principal: '1000', interest: '100,5' })).toMatchObject({ sonuc: 'Toplam ₺1.100,50', satirlar: { Anapara: '₺1.000,00', Faiz: '₺100,50' } });
  });

  it('dövizli hesabın kuru yoksa ödeme hesapta durur', () => {
    expect(hatalar('sabit', { hesap: '4', amount: '10' }).hesap).toContain('GBP için kur yok');
  });

  it('bakiye: boş durur, sıfır ve eksi geçer; özet farkı yazar', () => {
    expect(Object.keys(hatalar('banka', { hesap: '1', aciklama: 'Ekstre' }))).toEqual(['gercek']);
    for (const gercek of ['0', '-5', '-1.500,75']) expect(hatalar('banka', { hesap: '1', gercek, aciklama: 'Ekstre' }), gercek).toEqual({});
    expect(ozet('banka', { hesap: '2', gercek: '-100', aciklama: 'Ekstre' })).toMatchObject({ sonuc: 'Fark −₺2.600,50', satirlar: { Sistemdeki: '₺2.500,50', Gerçek: '−₺100,00', Fark: '−₺2.600,50' } });
    expect(ozet('banka', { hesap: '2', gercek: '2.500,50' }).sonuc).toBe('Fark yok');
  });

  it('mahsup: iki firma ve farklı para biriminde boş alış tutarı durur', () => {
    expect(hatalar('mahsup', { satis: '3', alis: '2', satisTutari: '10', alisTutari: '355' })).toEqual({ alis: 'İki fatura aynı firmanın olmalı.' });
    expect(Object.keys(hatalar('mahsup', { satis: '3', alis: '23', satisTutari: '10' }))).toEqual(['alisTutari']);
    expect(hatalar('mahsup', { satis: '3', alis: '21', satisTutari: '10' })).toEqual({});
  });

  it('avans: farklı para biriminde boş kur durur; özet faturanın kalanını yazar', () => {
    expect(Object.keys(hatalar('avans', { odeme: '4', belge: '22', amount: '5' }))).toEqual(['capraz']);
    expect(ozet('avans', { odeme: '4', belge: '22', amount: '5', capraz: '42,125' }).satirlar).toMatchObject({ Kapanan: '5,00 EUR', 'Faturanın kalanı': '75,00 EUR', 'Çapraz kur': '42,125' });
  });

  it('aktarım aynı hesaba yapılmaz', () => {
    expect(hatalar('virman', { kaynak: '1', hedef: '1', amount: '5' })).toEqual({ hedef: 'Para aynı hesaba aktarılmaz.' });
  });
});

describe('kısa kayıt pencereleri (5502)', () => {
  const ac = (tur: KisaOlay, ilk: Partial<AkisDegerleri>) => {
    sunucuKur(YAZAN, {});
    render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><KayitCekmecesi acik tur={tur} ilk={ilk} finans={ORNEK} kapat={vi.fn()} sec={vi.fn()} /></BildirimSaglayici></QueryClientProvider>);
    return within(screen.getByRole('dialog'));
  };

  it('uyuşmayan iki seçim kaydetmeyi beklemeden alanında yazar', () => {
    const p = ac('mahsup', { satis: '3', alis: '21' });
    expect(p.queryByText('İki fatura aynı firmanın olmalı.')).toBeNull();
    fireEvent.change(p.getByLabelText(/^Alış faturası/), { target: { value: '2' } });
    expect(p.getByText('İki fatura aynı firmanın olmalı.')).toBeTruthy();
    expect(p.getByText('Alış faturası (firma farklı)')).toBeTruthy();
    expect(p.getByRole('button', { name: 'Mahsup et (3 eksik)' })).toBeTruthy();
    cleanup();
    expect(ac('virman', { kaynak: '1', hedef: '1' }).getByText('Para aynı hesaba aktarılmaz.')).toBeTruthy();
  });

  it('eksi bakiyede işaret para simgesinin önündedir', () => {
    expect(ac('banka', { hesap: '2', gercek: '-1.500,75' }).getByText(/^Gerçek\s−\u2060₺1\.500,75 · Sistemdeki\s₺2\.500,50 · Fark\s−\u2060₺4\.001,25$/)).toBeTruthy();
  });
});

describe('kredi taksiti penceresi (5502)', () => {
  const EKLE = 'POST /finans/belgeler/ekle';
  function ac(cevap: (kategori: string) => Response) {
    sunucuKur(YAZAN, { [EKLE]: (g) => cevap((g as { kategori: string }).kategori) });
    const kapat = vi.fn(), istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><KayitCekmecesi acik tur="sabit" ilk={{ cat: 'kredi', hesap: '1' }} finans={ORNEK} kapat={kapat} sec={vi.fn()} /></BildirimSaglayici></QueryClientProvider>);
    const p = within(screen.getByRole('dialog')), kutu = (ad: RegExp) => p.getByLabelText<HTMLInputElement>(ad);
    const giden = () => vi.mocked(globalThis.fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => ({ kategori: (JSON.parse(s!.body as string) as { kategori: string }).kategori, kimlik: new Headers(s!.headers).get('istek-kimligi') }));
    return { p, kapat, kutu, giden, yaz: (ad: RegExp, value: string) => { fireEvent.change(kutu(ad), { target: { value } }); }, kaydet: () => { fireEvent.click(p.getByRole('button', { name: /^(Ödemeyi|Faizi) kaydet$/ })); } };
  }

  it('faiz reddedilirse ne yazıldığı söylenir, yazılan kilitlenir; yeniden basış yalnız faizi yollar', async () => {
    let red = true;
    const { p, kapat, kutu, giden, yaz, kaydet } = ac((k) => (k === 'faiz' && red ? json(400, { kod: 'GECERSIZ', mesaj: 'Kasada yeterli para yok.', alan: 'tutar' }) : json(200, {})));
    yaz(/^Anapara/, '1000'); yaz(/^Faiz/, '100');
    kaydet();
    expect(await p.findByText('Anapara yazıldı, faiz yazılmadı. Kasada yeterli para yok.')).toBeTruthy();
    expect([kutu(/^Anapara/).disabled, kutu(/^Ödeme tarihi/).disabled, kutu(/^Hesap/).disabled, kutu(/^Faiz/).disabled]).toEqual([true, true, true, false]);
    expect(p.getByRole<HTMLFieldSetElement>('group', { name: 'Ödeme türü' }).disabled).toBe(true);
    expect(p.getByRole('button', { name: 'Faizi kaydet' })).toBeTruthy();
    red = false;
    kaydet();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(giden().map((x) => x.kategori)).toEqual(['kredi_anapara', 'faiz', 'faiz']);
    expect(giden()[1]!.kimlik).toBe(giden()[2]!.kimlik);
    expect(giden()[0]!.kimlik).not.toBe(giden()[1]!.kimlik);
  });

  it('yarım kalan taksitten çıkarken hangi belgenin yazıldığı söylenir', async () => {
    const { p, kapat, yaz, kaydet } = ac((k) => (k === 'faiz' ? json(400, { kod: 'GECERSIZ', mesaj: 'Kasada yeterli para yok.', alan: 'tutar' }) : json(200, {})));
    yaz(/^Anapara/, '1000'); yaz(/^Faiz/, '100');
    kaydet();
    await p.findByText(/^Anapara yazıldı, faiz yazılmadı/);
    fireEvent.click(p.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText('Kredi taksitinin yalnız anapara belgesi yazıldı.')).toBeTruthy();
    expect(kapat).toHaveBeenCalled();
  });

  it('anapara reddedilirse faiz gönderilmez; yalnız faize çevrilince anaparanın kimliğini kullanmaz', async () => {
    const { p, kapat, giden, yaz, kaydet } = ac((k) => (k === 'kredi_anapara' ? json(400, { kod: 'GECERSIZ', mesaj: 'Tutar çok büyük.', alan: 'tutar' }) : json(200, {})));
    yaz(/^Anapara/, '1000'); yaz(/^Faiz/, '100');
    kaydet();
    expect(await p.findByText('Tutar çok büyük.')).toBeTruthy();
    expect(giden().map((x) => x.kategori)).toEqual(['kredi_anapara']);
    yaz(/^Anapara/, '');
    kaydet();
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(giden().map((x) => x.kategori)).toEqual(['kredi_anapara', 'faiz']);
    expect(giden()[0]!.kimlik).not.toBe(giden()[1]!.kimlik);
  });

  // Türü değişen ya da öteki kutuya taşınan tutar başka kimlikle gider: yazılmış olabilecek ödeme ikinci kez yazılırdı.
  it.each([['principal', /^Anapara/, /^Faiz/], ['interest', /^Faiz/, /^Anapara/]] as const)('cevapsız kalan %s taşınamaz ve türü değişmez; ret gelince açılır', async (_, dolu, bos) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 200 });
    try {
      let cevap = () => json(503, { kod: 'SUNUCU', mesaj: 'Meşgul.' });
      const { p, kapat, kutu, giden, yaz, kaydet } = ac(() => cevap());
      const kilitler = () => [p.getByRole<HTMLFieldSetElement>('group', { name: 'Ödeme türü' }).disabled, kutu(dolu).disabled, kutu(bos).disabled];
      yaz(dolu, '1000');
      expect(kilitler()).toEqual([false, false, false]);
      kaydet();
      expect(await p.findByText(/^Cevap gelmedi; kayıt yazılmış olabilir/, {}, { timeout: 8000 })).toBeTruthy();
      expect(kilitler()).toEqual([true, true, false]);
      // Oturum reddi ilk denemenin yazılıp yazılmadığını söylemez.
      cevap = () => json(403, { kod: 'YETKI_YOK', mesaj: 'ORN yetki yok.' });
      kaydet();
      expect(await p.findByText(/ORN yetki yok\./)).toBeTruthy();
      expect(kilitler()).toEqual([true, true, false]);
      cevap = () => json(400, { kod: 'GECERSIZ', mesaj: 'Kasada yeterli para yok.', alan: 'tutar' });
      kaydet();
      expect(await p.findByText('Kasada yeterli para yok.')).toBeTruthy();
      expect(kilitler()).toEqual([false, false, false]);
      cevap = () => json(200, {});
      kaydet();
      await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
      expect(new Set(giden().map((x) => x.kimlik)).size).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it('faize cevap gelmezse söyler; yeniden basış aynı kimlikle yalnız faizi yollar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 200 });
    try {
      let dussun = true;
      const { p, kapat, giden, yaz, kaydet } = ac((k) => (k === 'faiz' && dussun ? json(503, { kod: 'SUNUCU', mesaj: 'Meşgul.' }) : json(200, {})));
      yaz(/^Anapara/, '1000'); yaz(/^Faiz/, '100');
      kaydet();
      expect(await p.findByText(/^Anapara yazıldı\. Faiz için cevap gelmedi/, {}, { timeout: 8000 })).toBeTruthy();
      dussun = false;
      kaydet();
      await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
      const faizler = giden().filter((x) => x.kategori === 'faiz');
      expect(giden().filter((x) => x.kategori === 'kredi_anapara')).toHaveLength(1);
      expect(new Set(faizler.map((x) => x.kimlik)).size).toBe(1);
    } finally { vi.useRealTimers(); }
  });
});
