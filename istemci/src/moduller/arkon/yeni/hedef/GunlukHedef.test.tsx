import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { GunlukHedefCevabi, IsHedefi, KaynakHedefi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';

// 4640: Raporlar > Günlük hedef. Sayılar sunucudan gelir; ekran yalnız gösterir ve okur (yazmaz). Adlar uydurmadır (ORN-).

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const is = (o: Partial<IsHedefi> = {}): IsHedefi => ({
  isEmriId: 11, emirNo: 'ORN-UE-1', parcaNo: 'ORN-P-1', parcaAd: 'ORN Parça', opNo: 10, opAd: 'Freze',
  planBaslangic: '2026-12-21T05:00:00.000Z', planBitis: '2026-12-21T14:00:00.000Z', durum: 'calisiyor', baslama: '2026-12-21T06:00:00.000Z',
  planlanan: 96, kesin: 84, yapilan: 2, planaGore: -4, planDisi: false, neden: null, ...o,
});
const kaynak = (o: Partial<KaynakHedefi> = {}): KaynakHedefi => ({
  tur: 'makine', id: 1, kod: 'ORN-M1', ad: 'ORN Makine 1', istasyon: 'ORN İst', isMerkeziId: 1, vardiya: '08:00–17:00', vardiyaDk: 510,
  planlanan: 96, kesin: 84, yapilan: 2, planaGore: -4, doluluk: 100, makineler: [], isler: [is()], neden: null, ...o,
});
const CEVAP: GunlukHedefCevabi = {
  tarih: '2026-12-21', an: '2026-12-21T07:00:00.000Z', hesap: 'canli',
  kaynaklar: [
    kaynak(),
    kaynak({ id: 2, kod: 'ORN-M2', ad: 'ORN Makine 2', vardiya: null, vardiyaDk: null, planlanan: null, kesin: null, yapilan: 0, planaGore: null, doluluk: null, isler: [], neden: 'Vardiya tanımlı değil' }),
    kaynak({ tur: 'kisi', id: 7, kod: 'ORN-7', ad: 'ORN Kişi', istasyon: null, makineler: ['ORN-M1'], planaGore: 3, isler: [is({ planaGore: 3 })] }),
  ],
};
const bolum = async (ad: string) => screen.findByRole('region', { name: ad }, { timeout: 10000 });

describe('Günlük hedef (4640)', () => {
  it('makine satırında hedef, yapılan ve plana göre; vardiyasız makinede neden; okur, yazmaz', async () => {
    const istekler = sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': CEVAP } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    const tablo = await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(within(tablo).getByText('ORN-M1')).toBeTruthy();
    expect(within(tablo).getByText('84')).toBeTruthy();
    expect(within(tablo).getByText('Kesin · plan 96')).toBeTruthy();
    expect(within(tablo).getByText('4 geride')).toBeTruthy();
    expect(within(tablo).getByText('Vardiya tanımlı değil')).toBeTruthy();
    expect(within(tablo).queryByText('ORN Kişi')).toBeNull();
    // Özet seçili görünümün satırlarından: vardiyasız makinenin null'ı toplama girmez.
    const ozet = b.querySelector<HTMLElement>('.tc-gh-ozet')!;
    const deger = (dt: string) => within(ozet).getByText(dt).nextElementSibling?.textContent;
    expect([deger('Planlanan'), deger('Kesin hedef'), deger('Yapılan'), deger('Geride kalan makine')]).toEqual(['96', '84', '2', '1']);
    const hedefOkuma = istekler.filter((i) => i.yol === '/arkon/gunluk-hedefler');
    expect(hedefOkuma.length).toBeGreaterThan(0);
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/arkon/gunluk'))).toEqual([]);
  }, 20000);

  it('4965: bir iş başlayınca makinenin hedefi yalnız ona düşmez; bekleyen işin planlananı da hedeftedir', async () => {
    const isler = [is({ planlanan: 10, kesin: 10, yapilan: 3, planaGore: 0 }), is({ isEmriId: 12, emirNo: 'ORN-UE-2', durum: 'bekliyor', baslama: null, planlanan: 125, kesin: null, yapilan: 0, planaGore: null })];
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': { ...CEVAP, kaynaklar: [kaynak({ planlanan: 135, kesin: 10, yapilan: 3, planaGore: 0, isler })] } } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const tablo = await within(await bolum('Günlük hedef')).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(tablo.querySelector('.tc-gh-hedef')?.textContent).toBe('13510 kesin · plan 135');
  }, 20000);

  it('4953: plan dışı işin adedi hedefle karşılaştırılmaz, satırda ve özette ayrı yazılır; hedefi yalnız iş listesindedir', async () => {
    const disi = is({ isEmriId: 12, emirNo: 'ORN-UE-2', planBaslangic: null, planBitis: null, planlanan: null, kesin: 95, yapilan: 90, planaGore: 40, planDisi: true });
    const cevap = { ...CEVAP, kaynaklar: [kaynak({ kesin: 179, yapilan: 92, planaGore: 36, isler: [is(), disi] }), kaynak({ id: 3, kod: 'ORN-M3', planlanan: null, kesin: 95, yapilan: 90, planaGore: 40, isler: [disi] })] };
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': cevap } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    const tablo = await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    const satir = (kod: string) => within(tablo).getByText(kod).closest('tr')!;
    expect(satir('ORN-M1').querySelector('.tc-gh-hedef')?.textContent).toBe('84Kesin · plan 96');
    expect(satir('ORN-M1').querySelector('.tc-gh-yapilan')?.textContent).toBe('290 plan dışı');
    expect(within(satir('ORN-M1')).getByText('4 geride')).toBeTruthy();
    expect(satir('ORN-M3').querySelector('.tc-gh-hedef')?.textContent).toBe('—');
    expect(satir('ORN-M3').querySelector('.tc-gh-yapilan')?.textContent).toBe('90 plan dışı');
    const yapilan = within(b.querySelector<HTMLElement>('.tc-gh-ozet')!).getByText('Yapılan').parentElement!;
    expect([...yapilan.querySelectorAll('dd')].map((d) => d.textContent)).toEqual(['2', '180 plan dışı']);
    expect(within(b.querySelector<HTMLElement>('.tc-gh-ozet')!).getByText('Geride kalan makine').parentElement!.querySelector('dd')!.textContent).toBe('1');
  }, 20000);

  // Test bakışı (D3): gün seçimi ucu yeni tarihle okur; plana göre 0 "Planda"dır, geride sayılmaz.
  it('Bugün, Yarın ve tarih seçimi ucu o günün tarihiyle okur', async () => {
    // Yalnız tarih sabit (tesis saatiyle 2026-12-21 10:00); zamanlayıcılar gerçek kalır, bekleyişler çalışır.
    vi.useFakeTimers({ now: new Date('2026-12-21T07:00:00Z'), toFake: ['Date'] });
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': CEVAP } });
    const tarihler = () => vi.mocked(fetch).mock.calls.map(([a]) => new URL(String(a), 'http://tmi.yerel'))
      .filter((u) => u.pathname.endsWith('/arkon/gunluk-hedefler')).map((u) => u.searchParams.get('tarih'));
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(tarihler()).toContain('2026-12-21');
    fireEvent.click(within(b).getByRole('button', { name: /Yarın/ }));
    await waitFor(() => { expect(tarihler()).toContain('2026-12-22'); });
    fireEvent.change(within(b).getByLabelText('Tarih'), { target: { value: '2026-11-03' } });
    await waitFor(() => { expect(tarihler()).toContain('2026-11-03'); });
    expect(tarihler().every((t) => t !== null)).toBe(true);
  }, 20000);

  it('plana göre 0 olan satır "Planda" görünür ve geride sayılmaz', async () => {
    const cevap = { ...CEVAP, kaynaklar: [...CEVAP.kaynaklar, kaynak({ id: 3, kod: 'ORN-M3', ad: 'ORN Makine 3', planaGore: 0, isler: [is({ isEmriId: 13, planaGore: 0 })] })] };
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': cevap } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    const tablo = await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(within(tablo).getByText('Planda')).toBeTruthy();
    const ozet = b.querySelector<HTMLElement>('.tc-gh-ozet')!;
    expect(within(ozet).getByText('Geride kalan makine').nextElementSibling?.textContent).toBe('1');
  }, 20000);

  it('Kişiler görünümü kişi satırını ve makine üzerinden notunu gösterir', async () => {
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': CEVAP } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    fireEvent.click(within(b).getAllByRole('button', { name: /Kişiler/ })[0]!);
    const tablo = await within(b).findByRole('table', { name: 'Kişi hedefleri' });
    expect(within(tablo).getByText('ORN Kişi')).toBeTruthy();
    expect(within(tablo).getByText('3 önde')).toBeTruthy();
    expect(within(b).getByText('Kişi toplamına atandığı makinelerin işleri de girer.')).toBeTruthy();
  }, 20000);

  it('hiçbir satırda hedef yoksa özet boş gösterir, sıfır yazmaz', async () => {
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': { ...CEVAP, kaynaklar: [CEVAP.kaynaklar[1]!] } } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    const ozet = b.querySelector<HTMLElement>('.tc-gh-ozet')!;
    expect(within(ozet).getByText('Planlanan').nextElementSibling?.textContent).toBe('—');
    expect(within(ozet).getByText('Kesin hedef').nextElementSibling?.textContent).toBe('—');
  }, 20000);

  it('geçmiş gün kayıttan gelir: ekran kaydın ne olduğunu yazar', async () => {
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': { ...CEVAP, hesap: 'kayit' } } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    const t = await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(within(b).getByText(/Kayıtlı gün: planlanan gün başındaki plandan, kesin hedef işin ilk başlamasındaki hedeftir/)).toBeTruthy();
    // Geçmiş günde "şu an" sütunu ve canlı plan notu yok.
    expect(within(t).queryByRole('columnheader', { name: /Şu an/ })).toBeNull();
    expect(within(b).queryByText(/Planlanan: canlı plan/)).toBeNull();
  }, 20000);

  it('canlı günde "Şu an" sütunu ve canlı plan notu var, kayıt notu yok', async () => {
    sunucuKur(YONETICI, { uclar: { 'GET /arkon/gunluk-hedefler': CEVAP } });
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    const t = await within(b).findByRole('table', { name: 'Makine hedefleri' }, { timeout: 10000 });
    expect(within(t).getByRole('columnheader', { name: /Şu an/ })).toBeTruthy();
    expect(within(b).getByText(/Planlanan: canlı plan/)).toBeTruthy();
    expect(within(b).queryByText(/Kayıtlı gün/)).toBeNull();
  }, 20000);

  it('okuma hatasında hata kutusu; sayı uydurulmaz', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/raporlar?bolum=hedef');
    const b = await bolum('Günlük hedef');
    await waitFor(() => { expect(within(b).getByText('Günlük hedef okunamadı.')).toBeTruthy(); }, { timeout: 10000 });
    expect(within(b).queryByRole('table')).toBeNull();
  }, 20000);

  it('Pano yetkisi olmayan sekmeyi görmez', async () => {
    const KUYRUKCU: Deneme = { rol: 'operator', kullanici: { id: 8, ad: 'Deneme Kuyrukcu', islemler: ['sayfa.kuyruk', YENI_EKRAN_ISLEMI] } };
    const istekler = sunucuKur(KUYRUKCU, { uclar: { 'GET /arkon/gunluk-hedefler': CEVAP } });
    arkonAc('/arkon/uretim?bolum=hedef');
    const b = await bolum('Üretim');
    await waitFor(() => { expect(b.querySelector('[data-bolum]')?.getAttribute('data-bolum')).toBe('is-panosu'); }, { timeout: 10000 });
    expect(within(b).queryByRole('region', { name: 'Günlük hedef' })).toBeNull();
    expect(istekler.filter((i) => i.yol === '/arkon/gunluk-hedefler')).toEqual([]);
  }, 20000);
});
