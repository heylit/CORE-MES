import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { EskiKayitlarCevabi, EskiKayitSatiri } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { duzelinceNe, paraEtkisi } from './eski-kayit-metni.ts';
import { SistemAyarlari } from './SistemAyarlari.tsx';

const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Değerler uydurmadır (ORN-).
const satir = (x: Partial<EskiKayitSatiri> & Pick<EskiKayitSatiri, 'kimlik' | 'no'>): EskiKayitSatiri => ({
  tur: 'fason', zaman: '2025-12-20T08:00:00.000Z', siparisNo: 'ORN-SA-0042', firma: 'ORN Kaplama', malzeme: 'ORN flanş', birim: 'adet', simdi: '5', dogru: '2',
  siparis: { satirId: 7, miktar: '10', teslim: '7.5' }, kalan: null, faturali: false, kapali: false, elleNedeni: null, ...x,
});
const IKI = satir({ kimlik: 1, no: 'ORN-MK-0118' });
const BIR = satir({ kimlik: 2, no: 'ORN-MK-0121', simdi: '2.5', dogru: '1' });
const URUN = satir({ tur: 'urun', kimlik: 1, no: 'ORN-UE-0301', simdi: '4', siparis: null, siparisNo: 'ORN-SS-0205', kalan: '2' });
const ELLE = satir({ kimlik: 9, no: 'ORN-MK-0133', simdi: '8', dogru: null, elleNedeni: 'Dönen adet bu mal kabulle kesin eşleşmiyor.' });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(listeler: EskiKayitlarCevabi[], duzeltCevabi: { durum: number; govde: unknown } = { durum: 200, govde: { duzelen: 1 } }) {
  const gonderilen: unknown[] = [];
  let okuma = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    if (yol === '/stok/eski-kayitlar') { okuma += 1; return json(200, listeler[Math.min(gonderilen.length, listeler.length - 1)]); }
    if (yol === '/stok/eski-kayitlar/duzelt') { gonderilen.push(JSON.parse(secenek.body ?? 'null')); return json(duzeltCevabi.durum, duzeltCevabi.govde); }
    if (yol === '/ayarlar') return json(200, { ayarlar: [] });
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return { gonderilen, okumalar: () => okuma };
}
function ac(islemler: Islem[] = ['sayfa.ayarlar', 'ayarlar.yaz', 'ayarlar.veri-temizle']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'ORN', islemler });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={['/ayarlar?sekme=eski-kayitlar']}><SistemAyarlari ekranlar={[]} /></MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}
const cevap = (...kayitlar: EskiKayitSatiri[]): EskiKayitlarCevabi => ({ kayitlar, toplam: kayitlar.length });
const satiri = (no: string) => screen.getByText(no).closest('tr')!;
const kutu = (no: string) => within(satiri(no)).getByRole<HTMLInputElement>('checkbox');

describe('Sistem Ayarları, eski kayıtlar', () => {
  it('konu yalnız temizleme işlemi olana görünür, liste onsuz okunmaz', async () => {
    const s = sunucuKur([cevap(IKI)]);
    ac(['sayfa.ayarlar', 'ayarlar.yaz']);
    await screen.findByRole('navigation', { name: 'Ayar bölümleri' });
    expect(screen.queryByRole('button', { name: /^Eski kayıtlar/ })).toBeNull();
    expect(s.okumalar()).toBe(0);
  });

  it('hiçbir satır seçili gelmez; elle bakılacak satır ayrı tabloda, seçimsiz ve nedeniyle; sığmayan kayıt sayısı yazar', async () => {
    sunucuKur([{ kayitlar: [IKI, URUN, ELLE], toplam: 140 }]);
    ac();
    await screen.findByText('ORN-MK-0118');
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').some((x) => x.checked)).toBe(false);
    const elle = satiri('ORN-MK-0133');
    expect(within(elle).queryByRole('checkbox')).toBeNull();
    expect(within(elle).queryByRole('button', { name: /düzelt/ })).toBeNull();
    expect(within(elle).getByText('Dönen adet bu mal kabulle kesin eşleşmiyor.')).toBeTruthy();
    expect(within(satiri('ORN-MK-0118')).getByText('20.12.2025 11:00')).toBeTruthy();
    expect(screen.getByText('137 kayıt daha var; bunlar düzeldikçe listeye gelir.')).toBeTruthy();
  });

  it('aynı siparişin iki satırı onayda birlikte hesaplanır; gövde ekranda görülen miktarları taşır', async () => {
    const s = sunucuKur([cevap(IKI, BIR), cevap()], { durum: 200, govde: { duzelen: 2 } });
    ac();
    await screen.findByText('ORN-MK-0118');
    fireEvent.click(kutu('ORN-MK-0118'));
    fireEvent.click(kutu('ORN-MK-0121'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri düzelt' }));
    const pencere = await screen.findByRole('dialog', { name: '2 kayıt düzeltilsin mi?' });
    expect(within(pencere).getAllByText('Siparişte teslim 7,5 yerine 3 / 10 olur.')).toHaveLength(2);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Düzelt' }));
    await screen.findByText('Düzeltilecek kayıt yok.');
    expect(s.gonderilen).toEqual([{ satirlar: [{ tur: 'fason', kimlik: 1, simdi: '5', dogru: '2' }, { tur: 'fason', kimlik: 2, simdi: '2.5', dogru: '1' }] }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('kayıt bu arada değiştiyse hangisi olduğu işaretlenir ve yalnız onun seçimi kalkar', async () => {
    const yeniIki = { ...IKI, dogru: '3' };
    sunucuKur([cevap(IKI, BIR), cevap(yeniIki, BIR)], { durum: 409, govde: { kod: 'CAKISMA', mesaj: 'Seçilen kayıtlardan bazıları bu arada değişti.', ayrinti: { degisen: [{ tur: 'fason', kimlik: 1, no: 'ORN-MK-0118', dogru: '3' }] } } });
    ac();
    await screen.findByText('ORN-MK-0118');
    fireEvent.click(kutu('ORN-MK-0118'));
    fireEvent.click(kutu('ORN-MK-0121'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri düzelt' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Düzelt' }));
    await waitFor(() => { expect(within(satiri('ORN-MK-0118')).getByText('Değişti, yeniden bakın')).toBeTruthy(); });
    await waitFor(() => { expect([kutu('ORN-MK-0118').checked, kutu('ORN-MK-0121').checked]).toEqual([false, true]); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(satiri('ORN-MK-0121')).queryByText('Değişti, yeniden bakın')).toBeNull();
  });

  it('liste okunamazsa hata ve yenile düğmesi çıkar', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/stok/eski-kayitlar') ? json(500, { kod: 'SUNUCU', mesaj: 'ORN hata' }) : json(200, { ayarlar: [], logo: null }))));
    ac();
    expect(await screen.findByText(/ORN hata/)).toBeTruthy();
  });
});

describe('eski kayıt metinleri', () => {
  it('siparişin durumu eşiği geçince yazar; kapalı sipariş açılmaz; ürün kalanı ve para etkisi', () => {
    const s = (teslim: string, simdi: string, dogru: string, ek: Partial<EskiKayitSatiri> = {}) => satir({ kimlik: 1, no: 'ORN', simdi, dogru, siparis: { satirId: 7, miktar: '10', teslim }, ...ek });
    expect(duzelinceNe(s('10', '10', '4'))).toBe('Siparişte teslim 10 yerine 4 / 10 olur, sipariş yeniden açılır.');
    expect(duzelinceNe(s('6', '6', '12'))).toBe('Siparişte teslim 6 yerine 12 / 10 olur, sipariş tamamlanır.');
    expect(duzelinceNe(s('0.3', '0.1', '0.2'))).toBe('Siparişte teslim 0,3 yerine 0,4 / 10 olur.');
    const kapali = s('10', '10', '4', { kapali: true, faturali: true });
    expect(duzelinceNe(kapali)).toBe('Siparişte teslim 10 yerine 4 / 10 olur.');
    expect(paraEtkisi(kapali)).toMatch(/ödeme planı ve tedarikçi alacağı.*Tedarikçi faturası bağlı/);
    expect([paraEtkisi(s('10', '10', '4')), paraEtkisi(URUN)]).toEqual([null, null]);
    expect([duzelinceNe(URUN), duzelinceNe({ ...URUN, kalan: null })]).toEqual(['Çıkan 2 olur, kalan 2 adet sevke bırakılabilir.', 'Çıkan 2 olur.']);
  });
});
