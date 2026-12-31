import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { sayi, yuvarla } from '../donustur.ts';
import { UyariSaglayici } from '../onaylar/UyariSor.tsx';
import { belge, ornekHamVeri } from '../ornek-ham-veri.ts';
import { YAZAR } from '../plan/test-yardim.tsx';
import { json, sunucuKur, YAZAN, type Istek } from '../test-ortak.tsx';
import { finansiKur } from '../veri.ts';
import { BelgeDuzelt } from './BelgeDuzelt.tsx';
import { degisenler, duzeltOzeti, kdvNotu, duzeltToplami } from './duzelt-ozeti.ts';
import { duzeltHatalari, duzeltIlkDegerleri, duzeltKomutu } from './kurallar-duzelt.ts';
import { tutarHatasi, tutarSayisi } from '../sayi-alani.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type B = ReturnType<typeof belge>;
const V = finansiKur(ornekHamVeri(), '2026-10-15').V;
const GIDER = belge({ id: 90, yon: 'gider', kategori: 'mal_alimi', firmaId: 2, aciklama: 'ORN not' });
const TEVKIFATLI = belge({ id: 91, tutar: '1000.05', tevkifatPay: 5, tevkifatPayda: 10, kdvTutari: '200.01', tevkifatTutari: '100.01', toplam: '1100.05' });
const EUR = belge({ id: 92, paraBirimi: 'EUR', kur: '35.5', tutar: '100.00', kdvTutari: '20.00', toplam: '120.00', firmaId: 3 });
const DUZELT = (b: B) => `/finans/belgeler/${String(b.id)}/duzelt`;
const gidenler = (i: readonly Istek[]) => i.filter((x) => x.yontem === 'POST');

function ac(b: B, yazmalar: Parameters<typeof sunucuKur>[1] = {}, yetki = YAZAR) {
  const ham = ornekHamVeri();
  ham.belgeler = [...ham.belgeler, b];
  const istekler = sunucuKur(YAZAN, { 'GET /finans/butce-birimleri': () => json(200, { birimler: [{ no: 4, ad: 'ORN Bakım' }] }), ...yazmalar }, ham);
  const kapat = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BildirimSaglayici><UyariSaglayici><MemoryRouter><BelgeDuzelt belge={b} finans={finansiKur(ham, '2026-10-15')} yetki={yetki} kapat={kapat} /></MemoryRouter></UyariSaglayici></BildirimSaglayici>
    </QueryClientProvider>,
  );
  const p = within(screen.getByRole('dialog', { name: 'Kaydı düzenle' }));
  const yaz = (ad: RegExp | string, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); };
  return { p, yaz, kapat, giden: () => gidenler(istekler), kaydet: () => { fireEvent.click(p.getByRole('button', { name: /^Kaydet/ })); }, kutu: (ad: RegExp | string) => p.getByLabelText<HTMLInputElement>(ad) };
}

describe('Kaydı düzenle: tutar, özet ve denetim (5502)', () => {
  it('özetteki toplam belgenin kayıtlı toplamıdır: tevkifat düşülür, döviz kendi biriminde yazar', () => {
    for (const b of [GIDER, TEVKIFATLI, EUR]) expect(duzeltToplami(b, duzeltIlkDegerleri(V, b)), String(b.id)).toMatchObject({ kdv: b.kdvTutari, tevkifat: b.tevkifatTutari, toplam: b.toplam });
    const o = (b: B) => { const d = duzeltIlkDegerleri(V, b); return duzeltOzeti(b, d, d, {}); };
    expect(o(TEVKIFATLI).satirlar.slice(-4).map((x) => [x.ad, x.deger])).toEqual([['Tutar', '₺1.000,05'], ['KDV %20', '₺200,01'], ['Tevkifat 5/10', '−₺100,01'], ['Toplam', '₺1.100,05']]);
    expect(o(EUR).sonuc).toBe('Toplam 120,00 EUR');
    expect(JSON.stringify(o(EUR))).not.toContain('₺');
    const not = (b: typeof GIDER) => kdvNotu(b, duzeltIlkDegerleri(V, b));
    expect([not(TEVKIFATLI), not(EUR), not({ ...GIDER, kdvOrani: '0' })]).toEqual(['KDV ₺200,01, tevkifat −\u2060₺100,01', 'KDV 20,00 EUR', null]);
  });

  it('tutar gövdesi eski formla aynıdır: sayı kutusunun verdiği her değer aynı kuruşa gider', () => {
    for (const [eski, yeni] of [['1000', '1000'], ['12.5', '12,5'], ['12.5', '12.5'], ['1250.5', '1.250,50'], ['1500.255', '1500,255'], ['0.01', '0,01'], ['1234567.89', '1.234.567,89'], ['0.125', '0.125']] as const) {
      expect(tutarHatasi(yeni), yeni).toBeNull();
      expect(yuvarla(tutarSayisi(yeni)), yeni).toBe(yuvarla(sayi(eski)));
      const s = duzeltKomutu(V, GIDER, { ...duzeltIlkDegerleri(V, GIDER), amount: yeni });
      expect('komut' in s && (s.komut.govde as { tutar: number }).tutar, yeni).toBe(yuvarla(sayi(eski)));
    }
    for (const x of ['', 'abc', '0', '0,001', '-5', '1.250', '1e3']) expect(tutarHatasi(x), x).not.toBeNull();
    expect(tutarHatasi('1.250')).toContain('Nokta belirsiz');
    expect(duzeltIlkDegerleri(V, { ...GIDER, tutar: '1.13' }).amount).toBe('1,13');
  });

  it('eksikler birlikte çıkar ve komut aynı denetimden geçer', () => {
    const bozuk = { ...duzeltIlkDegerleri(V, GIDER), party: 'ORN Yok', date: '', amount: '0', no: '1'.repeat(17) };
    expect(Object.keys(duzeltHatalari(V, GIDER, bozuk))).toEqual(['party', 'date', 'amount', 'no']);
    expect(duzeltKomutu(V, GIDER, bozuk)).toMatchObject({ alan: 'party' });
    expect(duzeltHatalari(V, EUR, { ...duzeltIlkDegerleri(V, EUR), amount: 'abc' })).toEqual({});
  });

  it('değişen değere göre sayılır: 100 ile 100,00 ve boş vade ile belge tarihi aynıdır', () => {
    const ilk = duzeltIlkDegerleri(V, { ...GIDER, vade: GIDER.belgeTarihi });
    expect(degisenler(GIDER, ilk, { ...ilk, amount: '1.000,00', due: '', desc: ' ORN not ' })).toEqual([]);
    expect(degisenler(GIDER, ilk, { ...ilk, amount: '1000,01', date: '2026-09-11', kalem: 'yatirim' })).toEqual(['belge tarihi', 'bütçe kalemi', 'tutar']);
    expect(degisenler(EUR, duzeltIlkDegerleri(V, EUR), { ...duzeltIlkDegerleri(V, EUR), amount: '5' })).toEqual([]);
  });
});

describe('Kaydı düzenle penceresi (5502)', () => {
  it('eksikler alanlarında birlikte yazar, ilkine gidilir, istek gitmez', async () => {
    const { p, yaz, kaydet, kutu, giden } = ac(GIDER);
    yaz(/^Tedarikçi/, 'ORN Yok'); yaz(/^Belge tarihi/, ''); yaz(/^Tutar/, 'abc');
    kaydet();
    for (const ad of [/^Tedarikçi/, /^Belge tarihi/, /^Tutar/]) expect(kutu(ad).getAttribute('aria-invalid')).toBe('true');
    expect(p.getByText('Örnek: 12.500,50')).toBeTruthy();
    await waitFor(() => { expect(document.activeElement).toBe(kutu(/^Belge tarihi/)); });
    expect(giden()).toEqual([]);
  });

  it('boş vade özette belge tarihi diye yazar ve belge tarihiyle gider', async () => {
    const { p, yaz, kaydet, giden } = ac(GIDER, { [`POST ${DUZELT(GIDER)}`]: () => json(200, {}) });
    expect(within(p.getByRole('complementary', { name: 'Özet' })).getByText('yok')).toBeTruthy();
    yaz(/^Vade tarihi/, '');
    expect(within(p.getByRole('complementary', { name: 'Özet' })).getAllByText('belge tarihi').length).toBeGreaterThan(0);
    kaydet();
    await waitFor(() => { expect(giden()).toMatchObject([{ govde: { vade: '2026-09-10', tutar: 1000, surum: 1 } }]); });
  });

  it('kilitli tutar değişmeden gider; döviz etiketi birimi yazar', async () => {
    const { yaz, kaydet, giden, kutu } = ac(EUR, { [`POST ${DUZELT(EUR)}`]: () => json(200, {}) });
    expect(kutu(/^Tutar \(KDV hariç, EUR\)/).disabled).toBe(true);
    yaz('Açıklama', 'ORN');
    kaydet();
    await waitFor(() => { expect(giden()).toMatchObject([{ govde: { tutar: 100, kur: 35.5, paraBirimi: 'EUR' } }]); });
  });

  it('sunucunun uyarısı sorulur; vazgeçince yazılanlar durur ve yeniden kaydedilir', async () => {
    const { p, yaz, kaydet, giden, kutu, kapat } = ac(EUR, { [`POST ${DUZELT(EUR)}`]: (g) => ((g as { onaylananUyarilar?: string[] }).onaylananUyarilar
      ? json(200, {}) : json(400, { kod: 'DOGRULAMA', mesaj: 'Kur farklı.', alan: 'onaylananUyarilar', ayrinti: { uyarilar: [{ anahtar: 'kur:1', ileti: 'ORN kur farklı' }] } })) });
    yaz(/^Belge tarihi/, '2026-09-12');
    kaydet();
    await screen.findByText('ORN kur farklı');
    fireEvent.click(screen.getByRole('button', { name: 'Geri dön' }));
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: /^Kaydet/ }).disabled).toBe(false); });
    expect(kutu(/^Belge tarihi/).value).toBe('2026-09-12');
    expect(kapat).not.toHaveBeenCalled();
    kaydet();
    await waitFor(() => { expect(giden()).toHaveLength(2); });
  });

  it('sunucunun reddi alanı belliyse alanında, değilse formda yazar; yazılanlar durur', async () => {
    const cevaplar = [json(400, { kod: 'DOGRULAMA', mesaj: 'Bu ay kapalı.', alan: 'belgeTarihi' }), json(409, { kod: 'CAKISMA', mesaj: 'İade toplamı aşıldı.' })];
    const { p, yaz, kaydet, kutu } = ac(GIDER, { [`POST ${DUZELT(GIDER)}`]: () => cevaplar.shift()! });
    yaz('Açıklama', 'Benim notum');
    kaydet();
    await waitFor(() => { expect(kutu(/^Belge tarihi/).getAttribute('aria-invalid')).toBe('true'); });
    kaydet();
    expect((await p.findByRole('alert')).textContent).toContain('İade toplamı aşıldı.');
    expect(kutu('Açıklama').value).toBe('Benim notum');
  });

  it('cevap gelmezse yazılmış olabileceğini söyler; aynı anda iki gönderim tek istektir', async () => {
    const { p, kutu, giden } = ac(GIDER, { [`POST ${DUZELT(GIDER)}`]: () => json(503, { kod: 'SUNUCU', mesaj: 'Meşgul.' }) });
    const form = kutu('Açıklama').closest('form')!;
    act(() => { form.requestSubmit(); form.requestSubmit(); });
    expect(await p.findByText(/değişiklik yazılmış olabilir/)).toBeTruthy();
    expect(giden()).toHaveLength(1);
  });
});

describe('Kaydı düzenle penceresinde iptal (5502)', () => {
  const IPTAL = `/finans/belgeler/${String(GIDER.id)}/iptal`;
  const askida = () => {
    let coz: (c: Response) => void = () => undefined;
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => { const c = await asil(...a); return String(a[0]).endsWith('/iptal') || String(a[0]).endsWith('/duzelt') ? new Promise<Response>((r) => { coz = r; }) : c; });
    return (c: Response) => act(async () => { coz(c); await Promise.resolve(); });
  };
  const iptaleBas = (p: ReturnType<typeof ac>['p']) => {
    fireEvent.click(p.getByRole('button', { name: /İptal et/ }));
    fireEvent.change(p.getByLabelText('İptal nedeni'), { target: { value: 'ORN neden' } });
  };

  it('neden kutusunda Enter ve Ctrl+Enter yalnız iptal eder, form kaydedilmez; basılı tuş iptal etmez', async () => {
    const { p, giden } = ac(GIDER, { [`POST ${IPTAL}`]: () => json(200, {}), [`POST ${DUZELT(GIDER)}`]: () => json(200, {}) }, { ...YAZAR, iptal: true });
    iptaleBas(p);
    fireEvent.keyDown(p.getByLabelText('İptal nedeni'), { key: 'Enter', repeat: true });
    expect(giden()).toEqual([]);
    fireEvent.keyDown(p.getByLabelText('İptal nedeni'), { key: 'Enter', ctrlKey: true });
    await waitFor(() => { expect(giden().map((x) => x.yol)).toEqual([IPTAL]); });
  });

  it('iptal giderken Kaydet, Kaydet giderken iptal gitmez', async () => {
    const { p, kaydet, giden, kutu } = ac(GIDER, { [`POST ${IPTAL}`]: () => json(200, {}), [`POST ${DUZELT(GIDER)}`]: () => json(200, {}) }, { ...YAZAR, iptal: true });
    const coz = askida();
    iptaleBas(p);
    fireEvent.click(p.getByRole('button', { name: 'İptali onayla' }));
    kaydet();
    act(() => { kutu('Açıklama').closest('form')!.requestSubmit(); });
    await waitFor(() => { expect(giden().map((x) => x.yol)).toEqual([IPTAL]); });
    await coz(json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }));
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: /^Kaydet/ }).disabled).toBe(false); });
    kaydet();
    await waitFor(() => { expect(giden()).toHaveLength(2); });
    expect(kutu('Açıklama').closest('.tc-ozf-ana')!.hasAttribute('inert')).toBe(true);
  });

  it('aynı anda iki iptal ve bir gönderim: yalnız bir iptal gider', async () => {
    const { p, kutu, giden, kapat } = ac(GIDER, { [`POST ${IPTAL}`]: () => json(200, {}), [`POST ${DUZELT(GIDER)}`]: () => json(200, {}) }, { ...YAZAR, iptal: true });
    iptaleBas(p);
    const onayla = p.getByRole('button', { name: 'İptali onayla' }), form = kutu('Açıklama').closest('form')!;
    act(() => { onayla.click(); onayla.click(); form.requestSubmit(); });
    await waitFor(() => { expect(kapat).toHaveBeenCalled(); });
    expect(giden().map((x) => x.yol)).toEqual([IPTAL]);
  });

  it('kaydedilmemiş değişiklik varken iptal açılıştaki sürümle gider; reddedilirse yazılanlar durur', async () => {
    const { p, yaz, giden, kutu, kapat } = ac(GIDER, { [`POST ${IPTAL}`]: () => json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }) }, { ...YAZAR, iptal: true });
    yaz('Açıklama', 'Benim notum');
    iptaleBas(p);
    fireEvent.click(p.getByRole('button', { name: 'İptali onayla' }));
    await waitFor(() => { expect(giden()).toMatchObject([{ yol: IPTAL, govde: { surum: 1, neden: 'ORN neden' } }]); });
    await waitFor(() => { expect(p.queryByLabelText('İptal nedeni')).toBeNull(); });
    expect(kutu('Açıklama').value).toBe('Benim notum');
    expect(kapat).not.toHaveBeenCalled();
  });
});
