import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PLANLANAMAMA_NEDENLERI, type PlanlanamamaNedeni } from '#paylasilan/sozlesme/planlanamama-sabitleri.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { PlanVerisi } from '../tipler.ts';
import { AdimNedeni } from './AdimNedeni.tsx';
import { ADIM_NEDENLERI_YOLU, AdimNedenleriSaglayici, kaynaksizYazisi, kokpitNedenleri, useAdimNedeniOkumasi, type AdimNedeniKaydi } from './adim-nedenleri.ts';
import type { KokpitModeli } from './kurallar.ts';

// 5525 dilim 2b. Veriler uydurmadır.
const kayit = (ek: Partial<AdimNedeniKaydi> = {}): AdimNedeniKaydi => ({
  uretimEmriId: 7, emirNo: 'ORN-7', opNo: 10, motorOpNo: 10, kaynakTuru: 'makine', neden: 'ORN istasyonunda aktif makine yok.', nedenKodu: 'makine-yok', hedef: { tur: 'istasyon', id: 3, ad: 'ORN' }, ...ek,
});
type D = Pick<PlanVerisi, 'siparisler' | 'urunler'>;
const veri = (siparisler: unknown[], urunler: unknown[]): D => ({ siparisler, urunler }) as unknown as D;
const rota = (...k: string[]) => k.map((x) => ({ k: x }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('sunucunun nedeni Kokpit adımına bağlanır', () => {
  const emirler = { orders: [{ id: '7', itemId: 'u1', status: 'acik', dugumler: [{ dugum: '0.1', itemId: 'u2', adimlar: [{ opNo: 1010, kaynakOpNo: 20, durum: 'bekliyor' }] }] }], opStatus: {} };
  const rotalar = { u1: { steps: [{ seq: 2, opNo: 20 }, { seq: 1, opNo: 10 }] }, u2: { steps: [{ seq: 1, opNo: 10 }, { seq: 2, opNo: 20 }] } };
  const veriler = veri([{ id: '7', urun: 'u1' }, { id: '7-Y1', urun: 'u2', dugum: '0.1' }, { id: '8', urun: 'u1' }], [{ id: 'u1', rota: rota('1', '2') }, { id: 'u2', rota: rota('1', '2') }]);
  const idler = (l: AdimNedeniKaydi[], d = veriler) => [...kokpitNedenleri(l, d, emirler, rotalar).keys()];

  it('kökte motorun numarası okunur: emirde 30 olan adım rotada 20 ise 20 numaralı adıma yazılır, başka adıma yazılmaz', () => {
    expect(idler([kayit()])).toEqual(['7.1']);
    expect(idler([kayit({ opNo: 30, motorOpNo: 20 })])).toEqual(['7.2']);
    expect(idler([kayit({ opNo: 10, motorOpNo: null })])).toEqual([]);
    expect(idler([kayit({ uretimEmriId: 99 })])).toEqual([]);
  });
  it('alt düğümün adımı emirdeki numarasıyla kendi siparişinin adımıdır', () => {
    expect(idler([kayit({ opNo: 1010, motorOpNo: 1010 })])).toEqual(['7-Y1.2']);
  });
  it('eski rotalı emirde numara adımın kendisindedir', () => {
    const eski = veri([{ id: '7', urun: 'u1~4' }], [{ id: 'u1~4', asil: 'u1', rota: [{ k: '5', opNo: 20 }, { k: '6', opNo: 10 }] }]);
    expect(idler([kayit({ motorOpNo: 20 })], eski)).toEqual(['7.5']);
  });
});

describe('neden okuması', () => {
  const D = veri([{ id: '7', urun: 'u1' }], [{ id: 'u1', rota: rota('1') }]);
  const durum = { emirler: { orders: [{ id: '7', itemId: 'u1', status: 'acik' }], opStatus: {} }, routes: { u1: { steps: [{ seq: 1, opNo: 10 }] } } };
  const model = (yerli: boolean) => ({ emirler: [{ id: '7', adimlar: [{ id: '7.1' }] }], isler: yerli ? { '7.1': {} } : {} }) as unknown as KokpitModeli;
  function Deneme({ m, okur = true, veri: v = durum }: { m: KokpitModeli; okur?: boolean; veri?: typeof durum }) {
    const l = useAdimNedeniOkumasi(m, D, v, okur);
    return <output>{l.get('7.1')?.neden ?? 'motorun nedeni'}</output>;
  }
  const yazi = () => screen.getByRole('status').textContent;

  it('yalnız yerleşmeyen adım varken ve yetki varken istek atar', () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ adimlar: [] });
    render(<Deneme m={model(true)} />); render(<Deneme m={model(false)} okur={false} />);
    expect(get).not.toHaveBeenCalled();
  });
  it('okunana kadar ve hata olunca motorun nedeni kalır; sayfaya dönünce yeniden okur, düzelen neden kalkar', async () => {
    let cevap: Promise<unknown> = Promise.reject(new Error('yok'));
    const get = vi.spyOn(api, 'get').mockImplementation(() => cevap as Promise<never>);
    render(<Deneme m={model(false)} />);
    const don = async () => { await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve(); }); };
    await waitFor(() => { expect(get).toHaveBeenCalledWith(ADIM_NEDENLERI_YOLU); });
    expect(yazi()).toBe('motorun nedeni');
    cevap = Promise.resolve({ adimlar: [kayit()] });
    await don();
    await waitFor(() => { expect(yazi()).toBe('ORN istasyonunda aktif makine yok.'); });
    cevap = Promise.resolve({ adimlar: [] });
    await don();
    await waitFor(() => { expect(yazi()).toBe('motorun nedeni'); });
    expect(get).toHaveBeenCalledTimes(3);
  });
  it('plan verisi yenilenince neden yeniden okunur', async () => {
    let neden = 'İlk neden.';
    const get = vi.spyOn(api, 'get').mockImplementation(() => Promise.resolve({ adimlar: [kayit({ neden })] }) as Promise<never>);
    const m = model(false), r = render(<Deneme m={m} />);
    await waitFor(() => { expect(yazi()).toBe('İlk neden.'); });
    r.rerender(<Deneme m={m} />);
    expect(get).toHaveBeenCalledTimes(1);
    neden = 'Yeni neden.';
    r.rerender(<Deneme m={m} veri={{ ...durum }} />);
    await waitFor(() => { expect(yazi()).toBe('Yeni neden.'); });
  });
  it('geç gelen eski cevap yenisinin üstüne yazmaz', async () => {
    const bekleyen: ((v: unknown) => void)[] = [];
    vi.spyOn(api, 'get').mockImplementation(() => new Promise<never>((t) => { bekleyen.push(t as (v: unknown) => void); }));
    render(<Deneme m={model(false)} />);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => { bekleyen[1]!({ adimlar: [] }); await Promise.resolve(); bekleyen[0]!({ adimlar: [kayit()] }); await Promise.resolve(); await Promise.resolve(); });
    expect(yazi()).toBe('motorun nedeni');
  });
});

describe('AdimNedeni', () => {
  const ciz = (n: AdimNedeniKaydi, acabilir: (i: string) => boolean = () => true) => render(
    <MemoryRouter><AdimNedenleriSaglayici.Provider value={{ nedenler: new Map([['7.1', n]]), acabilir }}><AdimNedeni id="7.1" /></AdimNedenleriSaglayici.Provider></MemoryRouter>);
  const kisi = { tur: 'kisi', id: 12, ad: 'Çalışan' } as const, ist = { tur: 'istasyon', id: 3, ad: 'ORN' } as const, mak = { tur: 'makine', id: 5, ad: 'T5' } as const;
  // Her kodun adresi; null: düzeltilecek sayfa bilerek yok.
  const ADRES: Record<PlanlanamamaNedeni, [AdimNedeniKaydi['hedef'], string | null]> = {
    'sure-bos': [ist, '/recete-rota/sureler'], 'istasyon-yok': [null, '/recete-rota/schema'], 'istasyon-pasif': [ist, '/istasyonlar'], 'makine-yok': [ist, '/istasyonlar'], 'makine-pasif': [mak, '/istasyonlar'],
    'kisi-pasif': [kisi, '/istasyonlar/personel?kisi=12'], 'yetkin-kisi-yok': [ist, '/istasyonlar/yetkinlik'], 'kisi-vardiyasiz': [kisi, '/istasyonlar/personel?kisi=12'], 'takvim-yok': [mak, '/vardiya'],
    'insanli-makine': [mak, '/recete-rota/schema'], malzeme: [null, '/stok/malzemeler'], oncul: [null, null], ufuk: [mak, '/plan/ayarlar?yer=motor'], 'rotada-yok': [null, '/recete-rota/schema'], bolunmus: [null, '/plan'],
    'elle-sirali': [null, '/plan'], 'ek-adaysiz': [null, '/plan'], 'bagli-parti': [null, null], 'yetki-disi': [null, null], bilinmiyor: [null, null], 'emir-beklemede': [null, null], 'hedef-yok': [null, null],
    'is-merkezi-kapali': [{ tur: 'is-merkezi', id: 2, ad: 'M' }, '/vardiya'], 'is-emri-yok': [null, null],
  };
  it.each(PLANLANAMAMA_NEDENLERI)('%s: cümle ve düzeltme yeri; sayfa yetkisi yoksa yalnız cümle', (kod) => {
    const [hedef, adres] = ADRES[kod], n = kayit({ nedenKodu: kod, hedef, neden: `Neden ${kod}.` });
    ciz(n);
    expect(screen.getByText(`Neden ${kod}.`)).toBeTruthy();
    expect(screen.queryByRole('link')?.getAttribute('href') ?? null).toBe(adres);
    cleanup();
    ciz(n, () => false);
    expect(screen.getByText(`Neden ${kod}.`)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('istasyonun kişilerinin vardiyası Personel sayfasında, motorun tezgâh nedeni vardiya personelinde düzelir', () => {
    ciz(kayit({ nedenKodu: 'kisi-vardiyasiz', hedef: ist }));
    expect(screen.getByRole('link', { name: 'Personel' }).getAttribute('href')).toBe('/istasyonlar/personel');
    cleanup();
    ciz(kayit({ nedenKodu: 'kisi-vardiyasiz', hedef: mak }));
    expect(screen.getByRole('link').getAttribute('href')).toBe('/vardiya/personel');
  });
  it('nedeni olmayan adımda hiçbir şey çizmez; yazı kaynağın türünü söyler', () => {
    render(<AdimNedeni id="7.1" />);
    expect(document.querySelector('[data-adim-nedeni]')).toBeNull();
    expect([undefined, kayit(), kayit({ kaynakTuru: 'kisi' })].map(kaynaksizYazisi)).toEqual(['Uygun kaynak yok', 'Uygun makine yok', 'Uygun kişi yok']);
    expect((['sure-bos', 'yetki-disi', 'rotada-yok', 'emir-beklemede'] as const).map((nedenKodu) => kaynaksizYazisi(kayit({ nedenKodu })))).toEqual(['Süresi girilmemiş', 'Yerleşmedi', 'Yerleşmedi', 'Yerleşmedi']);
  });
});
