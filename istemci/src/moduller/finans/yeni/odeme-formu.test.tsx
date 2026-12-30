import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { akisHatalari, akisKomutu, bosDegerler, type AkisDegerleri } from './akislar.ts';
import { KayitCekmecesi } from './KayitFormu.tsx';
import { odemeOzeti } from './odeme-ozeti.ts';
import { odemePlani, planOzeti } from './odeme-plani.ts';
import { belge, ornekHamVeri } from './ornek-ham-veri.ts';
import { json, sunucuKur, YAZAN } from './test-ortak.tsx';
import { finansiKur, type FinansVerisi } from './veri.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BUGUN = '2026-10-15';
type Satir = Partial<ReturnType<typeof belge>>;
const acik = (id: number, paraBirimi: string, kalan: string, ek: Satir = {}) => belge({ id, firmaId: 1, belgeNo: `ORN-${String(id)}`, paraBirimi, toplam: kalan, toplamTl: kalan, kalan, vade: `2026-10-${String(id)}`, ...ek });
const kur = (belgeler: ReturnType<typeof belge>[]): FinansVerisi => finansiKur({ ...ornekHamVeri(), belgeler, odemeler: [], dagitimlar: [], mahsuplar: [] }, BUGUN);
type Tur = 'tahsilat' | 'odeme' | 'cekal' | 'cekver';
function kurgu(belgeler: ReturnType<typeof belge>[], ek: Partial<AkisDegerleri>, tur: Tur = 'tahsilat') {
  const { V, motor } = kur(belgeler), d: AkisDegerleri = { ...bosDegerler(tur, BUGUN), party: V.etiket.get(1)!, hesap: '1', ...ek }, plan = odemePlani('gelir', d, V, motor), h = akisHatalari(tur, d, V, motor);
  const s = akisKomutu(tur, d, V, motor);
  return { h, cumle: planOzeti(plan, V), ozet: odemeOzeti(d, h, plan, V, true), govde: 'komutlar' in s ? s.komutlar[0]!.govde as Record<string, unknown> : null };
}
const satir = (o: ReturnType<typeof odemeOzeti>, ad: string) => o.satirlar.find((x) => x.ad === ad);

describe('tahsilat, ödeme ve çek: cümle ve özet yazılan dağıtımdır (5502)', () => {
  it('kuruş farkı gizlenmez: 999,70 kısmen kapatır, 1000,30 kapatır ve 0,30 avans bırakır', () => {
    const b = [acik(11, 'TRY', '1000.00')], eksik = kurgu(b, { amount: '999,70' }), fazla = kurgu(b, { amount: '1000,30' });
    expect(eksik.cumle).toBe('Toplam ₺999,70, en eski vadeden: 1 fatura kısmen kapanacak (kalan ₺0,30).');
    expect(eksik.govde).toMatchObject({ tutar: 999.7, dagitimlar: [{ belgeId: 11, belgeTutari: 999.7 }] });
    expect(fazla.cumle).toBe('Toplam ₺1.000,30, en eski vadeden: 1 fatura tamamen kapanacak, ₺0,30 hiçbir faturayla eşleşmedi, avans olarak kaydedilecek.');
    expect([satir(fazla.ozet, 'Kapanan')?.deger, satir(fazla.ozet, 'Avans')?.deger]).toEqual(['1 fatura tamamen', '₺0,30']);
    expect(satir(eksik.ozet, 'Avans')).toBeUndefined();
  });

  it('ödeme birimi yazar, ₺ demez; TL faturanın kalanı kendi biriminde kalır', () => {
    expect(kurgu([acik(11, 'EUR', '100.00')], { hesap: '3', amount: '40' }).cumle).toBe('Toplam 40,00 EUR, en eski vadeden: 1 fatura kısmen kapanacak (kalan 60,00 EUR).');
    const tl = kurgu([acik(11, 'TRY', '5000.00')], { hesap: '3', amount: '100', capraz: '0,025' });
    expect(tl.cumle).toBe('Toplam 100,00 EUR, en eski vadeden: 1 fatura kısmen kapanacak (kalan ₺1.000,00).');
    expect(tl.govde).toMatchObject({ paraBirimi: 'EUR', dagitimlar: [{ belgeId: 11, belgeTutari: 4000, caprazKur: 0.025 }] });
  });

  it('tutar boşsa seçilenlerin kalanı gider, faturanın tamamı değil; özet nereden geldiğini yazar', () => {
    const b = [acik(11, 'TRY', '1200.00', { kalan: '500.25', kapanan: '699.75' }), acik(12, 'TRY', '100.00')];
    const k = kurgu(b, { secili: ['b11', 'b12'] });
    expect(k.govde).toMatchObject({ tutar: 600.25, dagitimlar: [{ belgeId: 11, belgeTutari: 500.25 }, { belgeId: 12, belgeTutari: 100 }] });
    expect(satir(k.ozet, 'Tutar')).toMatchObject({ deger: '₺600,25', varsayilan: 'faturalardan' });
    expect(satir(kurgu(b, { amount: '600,25' }).ozet, 'Tutar')?.varsayilan).toBeUndefined();
  });

  it('eksikler birlikte çıkar; çapraz kur yalnız tutar dövizli faturaya ulaşınca istenir', () => {
    expect(Object.keys(kurgu([], { party: '', hesap: '', date: '' }).h)).toEqual(['party', 'amount', 'hesap', 'date']);
    const b = [acik(11, 'TRY', '40.00'), acik(12, 'EUR', '100.00')];
    expect(kurgu(b, { amount: '40' }).h).toEqual({});
    expect(kurgu(b, { amount: '41' }).h).toEqual({ capraz: 'Çapraz kuru yazın: 1 EUR kaç TRY?' });
    const bekleyen = kurgu(b, { secili: ['b11', 'b12'] });
    expect(bekleyen.h).toEqual({ capraz: 'Çapraz kuru yazın: 1 EUR kaç TRY?' });
    expect(bekleyen.ozet.sonuc).toBe('Çapraz kur eksik');
  });

  it('seçili fatura bu arada kapandıysa sessizce avans yazılmaz', () => {
    const kapali = acik(11, 'TRY', '100.00', { kalan: '0.00', kapanan: '100.00', durum: 'kapandi' });
    expect(kurgu([kapali], { secili: ['b11'] }).h.amount).toContain('kapanmış');
    expect(kurgu([kapali], { secili: ['b11'], amount: '100' }).cumle).toContain('avans olarak kaydedilecek');
  });

  it('dövizli hesabın kuru yoksa hesapta durur; çek kendi kurunu ister', () => {
    expect(kurgu([], { hesap: '4', amount: '10' }).h.hesap).toContain('GBP için kur yok');
    expect(kurgu([], { method: 'cek', pb: 'EUR', amount: '10' }, 'cekal').h).toEqual({ pbKur: 'Kuru yazın.' });
  });
});

describe('tahsilat, ödeme ve çek pencereleri (5502)', () => {
  function ac(tur: Tur, belgeler: ReturnType<typeof belge>[]) {
    const istekler = sunucuKur(YAZAN, { 'POST /finans/cekler/ekle': () => json(200, {}), 'POST /finans/odemeler/ekle': () => json(200, {}) }), finans = kur(belgeler);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><KayitCekmecesi acik tur={tur} ilk={{ party: finans.V.etiket.get(1)! }} finans={finans} kapat={vi.fn()} sec={vi.fn()} /></BildirimSaglayici></QueryClientProvider>);
    const p = within(screen.getByRole('dialog'));
    return { p, yaz: (ad: RegExp, value: string) => { fireEvent.change(p.getByLabelText(ad), { target: { value } }); }, kaydet: () => { fireEvent.click(p.getByRole('button', { name: /kaydet/ })); }, giden: () => istekler.filter((x) => x.yontem === 'POST').map((x) => x.govde) };
  }

  it('fatura işaretlenince cümle ve özet dolar, kayıt o dağıtımla gider', async () => {
    const { p, kaydet, giden } = ac('tahsilat', [acik(11, 'TRY', '1200.60'), acik(12, 'TRY', '100.00')]);
    expect(p.getByText('₺1.200,60')).toBeTruthy();
    expect(p.queryByText(/^Toplam ₺/)).toBeNull();
    expect(p.getByText('Tutar boşsa seçilen faturaların toplamı yazılır.')).toBeTruthy();
    fireEvent.click(p.getAllByRole('checkbox')[1]!);
    expect(p.getByText('Toplam ₺100,00: 1 fatura tamamen kapanacak.')).toBeTruthy();
    kaydet();
    await waitFor(() => { expect(giden()).toMatchObject([{ tutar: 100, hesapId: 1, dagitimlar: [{ belgeId: 12, belgeTutari: 100 }] }]); });
  });

  it('çek faturadan başka birimdeyse çapraz kur kutusu çıkar, yazınca kayıt gider (5712)', async () => {
    const { p, yaz, kaydet, giden } = ac('cekal', [acik(11, 'TRY', '3610.00')]);
    yaz(/^Para birimi/, 'EUR'); yaz(/^Gelen tutar/, '100');
    kaydet();
    const kutu = p.getByLabelText(/^Çapraz kur \(1 TRY = \? EUR\)/);
    expect(kutu.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => { expect(document.activeElement).toBe(kutu); });
    expect(giden()).toEqual([]);
    yaz(/^Çapraz kur/, '0,0277');
    kaydet();
    await waitFor(() => { expect(giden()).toMatchObject([{ tur: 'cek', paraBirimi: 'EUR', kur: 36.1, tutar: 100, dagitimlar: [{ belgeId: 11, belgeTutari: 3610, caprazKur: 0.0277 }] }]); });
  });
});
