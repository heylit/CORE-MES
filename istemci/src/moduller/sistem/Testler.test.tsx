import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { SurumlerCevabi } from '#paylasilan/sozlesme/sorun.ts';
import type { DefterDenetimiCevabi, DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Kullanici } from '../../ortak/veri/oturum.ts';
import { Testler } from './Testler.tsx';
import { farkMetni, farkYeri, stokHukmu } from './testler-yorumu.ts';

const SIMDI = Date.parse('2099-10-14T10:00:00.000Z');
const T = new Date(SIMDI - 3_600_000).toISOString();
const YENI = new Date(SIMDI - 1000).toISOString();
const FARK: DefterFarklariCevabi['farklar'][number] = {
  malzemeId: 7, malzemeAd: 'Deneme çubuk', konumId: 3, konumKod: 'A-03', partiId: 12, lotNo: 'L-7', statuId: null, kaliteDurumu: 'serbest', bakiye: '120.000', defter: '118.500',
};
const FARKLI: DefterFarklariCevabi = { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: { id: 1, zaman: T, farkSayisi: 1 }, farklar: [FARK], stokSatiri: 4812 };
const TEMIZ: DefterFarklariCevabi = { kararIzleri: [], isler: null, parcaSahibi: null, karsilastirma: { id: 2, zaman: YENI, farkSayisi: 0 }, farklar: [], stokSatiri: 4812 };
const KOSU: RobotSonucuCevabi['kosular'][number] = { ad: 'robot', commit: 'abcdef1', bitis: T, karar: 'gecti', gecti: 146, dustu: 0, araSira: 0, denenmedi: 0, biten: 1, beklenen: 1, dusenler: [], dusenAdim: 0, buSurum: true };
const ROBOT: RobotSonucuCevabi = { hal: 'var', calisan: 'abcdef1234', kosular: [KOSU] };
const SURUMLER: SurumlerCevabi = { calisan: 'abcdef1234', geriGelen: 0, duzelen: 0, satirlar: [{ commit: 'abcdef1234', yayin: null, ilkAcilis: T, yeniSorun: 0 }] };
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

type Cevap = (tam: string) => Response | Promise<Response>;
function ac(ek: Record<string, Cevap> = {}, islemler: Islem[] = ['sayfa.guvenlik', 'saglik.ayrinti-oku', 'stok.eksi-onayla']): string[] {
  const istekler: string[] = [];
  const cevaplar: Record<string, Cevap> = {
    'GET /stok/defter-farklari': () => json(200, FARKLI), 'GET /saglik/robot': () => json(200, ROBOT), 'GET /saglik/surumler': () => json(200, SURUMLER), ...ek,
  };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const anahtar = `${secenek?.method ?? 'GET'} ${adres.replace('/api', '').split('?')[0] ?? ''}`;
    istekler.push(`${secenek?.method ?? 'GET'} ${adres.replace('/api', '')}`);
    return cevaplar[anahtar]?.(adres) ?? json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, { id: 1, ad: 'Deneme', islemler });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><Testler simdi={SIMDI} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
const denetleDugmesi = () => screen.getByRole('button', { name: 'Şimdi denetle' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Testler', () => {
  it('uyuşmayan satırı farkıyla gösterir; satır açılınca o lotun hareketleri ve ne yapılacağı gelir', async () => {
    const istekler = ac({ 'GET /stok/hareketler': () => json(200, { satirlar: [{ id: 5, zaman: T, tur: 'cikis', malzemeId: 7, kaynakKonumKod: 'A-03', hedefKonumKod: null, miktar: '1.500', kisiAd: 'Deneme Kişi' }], toplam: 1, sayfa: 1, sayfaBoyu: 10 }) });
    const tablo = await screen.findByRole('table', { name: 'Uyuşmayan stok sayıları' });
    expect(within(tablo).getByText('+1,5')).toBeTruthy();
    expect(within(tablo).getByText('118,5')).toBeTruthy();
    expect(within(tablo).getByText('Raf A-03 · Lot L-7')).toBeTruthy();
    expect(screen.getByText(/4\.812 stok satırı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Uyuşmazlığı aç: Deneme çubuk' }));
    const hareketler = await screen.findByRole('table', { name: 'Son hareketler' });
    expect(within(hareketler).getByText('Çıkış')).toBeTruthy();
    expect(screen.getByText(/Sayım stoğu doğrular ama bu farkı kapatmaz/)).toBeTruthy();
    expect(istekler.find((i) => i.startsWith('GET /stok/hareketler'))).toBe('GET /stok/hareketler?malzemeId=7&konumId=3&sayfaBoyu=10&partiId=12');
  });

  it('"Şimdi denetle" bitene kadar son sonuç durur, yeni sonuç yerine geçer', async () => {
    let bitir: (c: Response) => void = () => undefined;
    let son = FARKLI;
    ac({ 'POST /stok/defter-farklari/denetle': () => new Promise<Response>((r) => { bitir = r; }), 'GET /stok/defter-farklari': () => json(200, son) });
    await screen.findByText('1 uyuşmazlık');
    fireEvent.click(denetleDugmesi());
    expect(await screen.findByText('Denetleniyor')).toBeTruthy();
    expect(screen.getByText('1 uyuşmazlık')).toBeTruthy();
    son = TEMIZ;
    bitir(json(200, { ...TEMIZ, kostu: true } satisfies DefterDenetimiCevabi));
    expect(await screen.findByText('Tutuyor')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Uyuşmayan stok sayıları' })).toBeNull();
    expect(screen.getByText('Stok sayıları denetlendi.')).toBeTruthy();
  });

  it('cevap yolda kaybolursa aynı kimlikle yeniden istenir: denetim ikinci kez koşmaz', async () => {
    let sayi = 0;
    ac({ 'POST /stok/defter-farklari/denetle': () => { sayi += 1; if (sayi === 1) throw new TypeError('ağ koptu'); return json(200, { ...TEMIZ, kostu: true } satisfies DefterDenetimiCevabi); } });
    await screen.findByText('1 uyuşmazlık');
    fireEvent.click(denetleDugmesi());
    expect(await screen.findByText('Stok sayıları denetlendi.', undefined, { timeout: 4000 })).toBeTruthy();
    const kimlikler = vi.mocked(fetch).mock.calls.filter(([, s]) => s?.method === 'POST').map(([, s]) => new Headers(s?.headers).get(ISTEK_KIMLIGI_BASLIGI));
    expect(kimlikler).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), kimlikler[0]]);
  });

  it('K12: denetim bitmezse nedenini yazar, eski sonuç yerinde kalır', async () => {
    ac({ 'POST /stok/defter-farklari/denetle': () => json(409, { kod: 'CAKISMA', mesaj: 'Denetim bitmedi: ayrılan süre doldu.' }) });
    await screen.findByText('1 uyuşmazlık');
    fireEvent.click(denetleDugmesi());
    expect(await screen.findByText('Denetim bitmedi: ayrılan süre doldu.')).toBeTruthy();
    expect(screen.getByText('1 uyuşmazlık')).toBeTruthy();
    await waitFor(() => { expect((denetleDugmesi() as HTMLButtonElement).disabled).toBe(false); });
  });

  it('K23: stok yetkisi yoksa kart, adım ve istek yoktur', async () => {
    const istekler = ac({}, ['sayfa.guvenlik', 'saglik.ayrinti-oku']);
    expect(await screen.findByRole('table', { name: 'Bu sürümün robot denemeleri' })).toBeTruthy();
    expect(screen.queryByText(/[Ss]tok sayıları/)).toBeNull();
    expect(istekler.filter((i) => i.includes('/stok/'))).toEqual([]);
  });

  it('K13: başka sürümün koşusu tabloya girmez, kendi sürümüyle yazılır; dosya yoksa ne yapılacağı yazar', async () => {
    ac({ 'GET /saglik/robot': () => json(200, { ...ROBOT, kosular: [{ ...KOSU, commit: '9999999', buSurum: false }] }) });
    expect(await screen.findByText('Bu sürüm için robot sonucu yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Bu sürümün robot denemeleri' })).toBeNull();
    expect(screen.getByText('9999999')).toBeTruthy();
    cleanup();
    ac({ 'GET /saglik/robot': () => json(200, { hal: 'yok', calisan: null, kosular: [] }) });
    expect(await screen.findByText(/Kurulum paketi robot sonucu taşımıyor/)).toBeTruthy();
  });

  it('T16: başarısız ve yarım koşu geçti yazmaz, düşen adım adıyla görünür', async () => {
    ac({ 'GET /saglik/robot': () => json(200, { ...ROBOT, kosular: [
      { ...KOSU, karar: 'kaldi', dustu: 4, dusenler: ['Sevk / Sevki bitir'], dusenAdim: 3 }, { ...KOSU, ad: 'telefon', karar: 'tamamlanmadi', biten: 1, beklenen: 3 },
    ] }) });
    const tablo = await screen.findByRole('table', { name: 'Bu sürümün robot denemeleri' });
    expect(within(tablo).queryByText('Geçti')).toBeNull();
    expect(within(tablo).getByText('Başarısız')).toBeTruthy();
    expect(within(tablo).getByText('Sevk / Sevki bitir')).toBeTruthy();
    expect(within(tablo).getByText('2 adım daha var.')).toBeTruthy();
    expect(within(tablo).getByText('3 senaryodan 1 bitti; kalanı denenmedi.')).toBeTruthy();
  });

  it('kurulumdan önceki ve hiç olmayan denetim yeşil değildir; fark ikilik artık taşımaz', () => {
    expect(stokHukmu(TEMIZ, T, SIMDI).ton).toBe('tamam');
    expect(stokHukmu({ ...TEMIZ, karsilastirma: { id: 1, zaman: T, farkSayisi: 0 } }, YENI, SIMDI)).toMatchObject({ ton: 'uyari', hukum: 'Yineleyin' });
    expect(stokHukmu({ ...TEMIZ, karsilastirma: null }, null, SIMDI).ton).toBe('uyari');
    expect(farkMetni({ bakiye: '0.300', defter: '0.100' })).toBe('+0,2');
    expect(farkMetni({ bakiye: '1.000', defter: '3.000' })).toBe('-2');
  });

  it('aynı raf ve lotun statüsü ya da kalitesi ayrı satırları ayırt edilir', () => {
    expect(farkYeri({ ...FARK, statuId: 4, kaliteDurumu: 'red' })).toBe('Raf A-03 · Lot L-7 · Statülü (4) · Red');
  });
});
