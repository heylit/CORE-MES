import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api.ts';
import { baglantiDonusunuDinle, baglantiDonusunuSeyrekDinle, baglantiDurumu, baglantiSifirla, bildirimiKapat, kuyrukKaynagi } from './baglanti.ts';

const KIMLIK = '0b8e4a3c-6f1d-4c2a-9e7b-3d5f1a2b4c6d';

const agKopuk = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
const sunucuCevapVerir = (durum = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: durum })));

beforeEach(() => { baglantiSifirla(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('baglanti durumu', () => {
  it('ulasilamayan okuma kopuk yapar ama belirsiz yazma saymaz', async () => {
    agKopuk();
    await api.get('/x').catch(() => undefined);
    expect(baglantiDurumu()).toEqual({ kopuk: true, bilinmeyenYazma: 0, kuyrukta: 0, kuyrukSilinir: 'yok', ulasan: 0, geriGeldi: false });
  });

  it('ulasilamayan yazma sonucu bilinmeyen sayilir', async () => {
    agKopuk();
    await api.post('/x', {}).catch(() => undefined);
    expect(baglantiDurumu().bilinmeyenYazma).toBe(1);
  });

  it('hata cevabi da baglantinin dondugunu gosterir', async () => {
    agKopuk();
    await api.get('/x').catch(() => undefined);
    sunucuCevapVerir(503);
    await api.get('/x').catch(() => undefined);
    expect(baglantiDurumu()).toMatchObject({ kopuk: false, geriGeldi: true });
  });

  it('sunucu kapaliyken vekilin cevabi (JSON olmayan 5xx) baglantiyi kopuk tutar, yazmayi belirsiz sayar', async () => {
    agKopuk();
    await api.get('/x').catch(() => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await api.get('/x').catch(() => undefined);
    await api.post('/x', {}).catch(() => undefined);
    expect(baglantiDurumu()).toEqual({ kopuk: true, bilinmeyenYazma: 1, kuyrukta: 0, kuyrukSilinir: 'yok', ulasan: 0, geriGeldi: false });
  });

  it('ayni kimlikle yeniden gonderilip cevap alan yazma belirsizlikten duser', async () => {
    agKopuk();
    await api.post('/x', {}, { istekKimligi: KIMLIK }).catch(() => undefined);
    expect(baglantiDurumu().bilinmeyenYazma).toBe(1);
    sunucuCevapVerir();
    await api.post('/x', {}, { istekKimligi: KIMLIK });
    expect(baglantiDurumu().bilinmeyenYazma).toBe(0);
  });

  it('kimliksiz yazma baska bir cevapla dusmez, kullanici kapatinca duser', async () => {
    agKopuk();
    await api.post('/x', {}).catch(() => undefined);
    sunucuCevapVerir();
    await api.post('/x', {});
    expect(baglantiDurumu().bilinmeyenYazma).toBe(1);
    bildirimiKapat();
    expect(baglantiDurumu()).toEqual({ kopuk: false, bilinmeyenYazma: 0, kuyrukta: 0, kuyrukSilinir: 'yok', ulasan: 0, geriGeldi: false });
  });

  it('suresi dolan yazma belirsizdir, baglantiyi kopuk saymaz; cagiranin iptali saymaz', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_y: string, s: RequestInit) => new Promise((_c, reddet) => {
      s.signal?.addEventListener('abort', () => { reddet(new DOMException('aborted', 'AbortError')); });
    })));
    const sure = api.post('/x', {}, { zamanAsimiMs: 100 }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(100);
    await sure;
    expect(baglantiDurumu()).toMatchObject({ kopuk: false, bilinmeyenYazma: 1 });

    const kesici = new AbortController();
    const iptal = api.post('/x', {}, { sinyal: kesici.signal }).catch(() => undefined);
    kesici.abort();
    await iptal;
    expect(baglantiDurumu().bilinmeyenYazma).toBe(1);
  });

  it('donus dinleyicisi yalniz kopuktan donuste cagrilir', async () => {
    const donunce = vi.fn();
    const birak = baglantiDonusunuDinle(donunce);
    sunucuCevapVerir();
    await api.get('/x');
    expect(donunce).not.toHaveBeenCalled();
    agKopuk();
    await api.get('/x').catch(() => undefined);
    sunucuCevapVerir();
    await api.get('/x');
    await api.get('/x');
    expect(donunce).toHaveBeenCalledTimes(1);
    birak();
  });

  it('seyrek donus dinleyicisi: kismi ulasilamazlikta kopuk-donus salinimi aralikta bir kez isler, sonuncuyu kaybetmez', async () => {
    vi.useFakeTimers();
    const donunce = vi.fn();
    const birak = baglantiDonusunuSeyrekDinle(donunce, 10_000);
    const salinim = async () => { agKopuk(); await api.get('/x').catch(() => undefined); sunucuCevapVerir(); await api.get('/y'); };
    await salinim();
    expect(donunce).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) await salinim();
    expect(donunce).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(donunce).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(donunce).toHaveBeenCalledTimes(2);
    birak();
  });

  it('arka plan yazmasi ulasilamazsa kopuk yapar ama belirsiz saymaz; her yeniden deneme de saymaz', async () => {
    agKopuk();
    for (let i = 0; i < 3; i++) await api.post('/x', {}, { arkaPlan: true }).catch(() => undefined);
    expect(baglantiDurumu()).toMatchObject({ kopuk: true, bilinmeyenYazma: 0 });
  });

  it('modul kuyrugu bekleyeni sayar, dusen bekleyen ulasan olur, kapatinca sifirlanir', () => {
    const k = kuyrukKaynagi('arkon');
    k.bildir(3);
    expect(baglantiDurumu()).toMatchObject({ kuyrukta: 3, ulasan: 0 });
    k.bildir(1);
    k.bildir(0);
    expect(baglantiDurumu()).toMatchObject({ kuyrukta: 0, ulasan: 3 });
    bildirimiKapat();
    expect(baglantiDurumu().ulasan).toBe(0);
  });

  it('ayni kaynagi bildiren iki parca kuyrugu iki kez saymaz; birakmak ulasan sayilmaz', () => {
    const a = kuyrukKaynagi('arkon');
    const b = kuyrukKaynagi('arkon');
    a.bildir(2);
    b.bildir(2);
    expect(baglantiDurumu().kuyrukta).toBe(2);
    a.birak();
    expect(baglantiDurumu().kuyrukta).toBe(2);
    b.birak();
    expect(baglantiDurumu()).toMatchObject({ kuyrukta: 0, ulasan: 0 });
  });

  it('silinecek bilgisi bekleyeni olan bildirimlerin en agiridir; bekleyen bitince kalkar (4754)', () => {
    const a = kuyrukKaynagi('arkon');
    const b = kuyrukKaynagi('baska');
    a.bildir(1, 'belge');
    expect(baglantiDurumu().kuyrukSilinir).toBe('belge');
    b.bildir(1, 'hepsi');
    expect(baglantiDurumu().kuyrukSilinir).toBe('hepsi');
    b.bildir(0, 'hepsi');
    expect(baglantiDurumu().kuyrukSilinir).toBe('belge');
    a.bildir(2);
    expect(baglantiDurumu().kuyrukSilinir).toBe('yok');
  });
});
