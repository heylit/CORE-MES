import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  EpostaOlayKopyalaCevabi, EpostaOzelSablonu, EpostaSablonlariCevabi, EpostaTetikleyicileriCevabi, EpostaTetikleyiciSatiri,
} from '#paylasilan/sozlesme/bildirim-eposta.ts';
import { EPOSTA_OLAY_SABLONLARI } from '#paylasilan/sozlesme/eposta-olay-sablonlari.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { EpostaSablonlari } from './EpostaAyarlari.tsx';

// 4686 T28: olay şablonları ekranı. Sunucu durumu taklitte tutulur: kopya ve geri dönüş atamayı yalnız istenen olayda değiştirir.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// Listenin ilk olayı; ekran onunla açılır.
const ILK = 'satin-alma.planlama-onayi-bekliyor';
const ONAY = 'satin-alma.talep-onay-bekliyor';
const SIPARIS = 'satin-alma.siparis-bekliyor';
const ONAY_OLAYI = /^Satın alma talebi açıldı, onay bekliyor/;
const DUZEN = { ustBant: null, onemRozeti: true, altSatir: null, tabloAdlari: {}, dugmeRengi: 'koyu' } as const;
const ICERIK = {
  simge: 'cart', konuKalibi: '[CORE MES] {olay}', baslikKalibi: null, govde: 'Merhaba {alici_adi}', tabloAlanlari: [], dugmeYazisi: null, onayDugmesi: true,
  altBilgi: null, serit: 'onem', logo: false, duzen: DUZEN,
} as const;
const ozelSablon = (id: number, ad: string): EpostaOzelSablonu => ({
  id, ad, ...ICERIK, tabloAlanlari: [], duzen: { ...DUZEN }, olaySayisi: 1, surum: 1, degistirildi: '2026-12-22T09:00:00.000+03:00',
});
const satir = (tur: EpostaTetikleyiciSatiri['tur'], ek: Partial<EpostaTetikleyiciSatiri> = {}): EpostaTetikleyiciSatiri => ({
  tur, baslik: tur, onem: 'uyari', sinif: 'gorev', konu: 'satin-alma', eposta: true, zaman: 'hemen', tekrarGun: 2, tekrarEnCok: 3, yukseltGun: 1,
  yukseltRolIdleri: [2], yukseltKisiIdleri: [], sablonId: null, surum: 4, ...ek,
});

function kur({ satirlar = [satir(ONAY), satir(SIPARIS)], ozel = [], kopyaDurumu = 200 }: { satirlar?: EpostaTetikleyiciSatiri[]; ozel?: EpostaOzelSablonu[]; kopyaDurumu?: number } = {}) {
  let tetik = satirlar;
  let sablonlar = ozel;
  const yazilanlar: { yol: string; govde: unknown }[] = [];
  const cevap = (): EpostaSablonlariCevabi => ({ satirlar: [{ konu: 'satin-alma', ...ICERIK, tabloAlanlari: [], duzen: { ...DUZEN }, olaySayisi: 2, surum: null, degistirildi: null }], ozel: sablonlar });
  const tetikCevabi = (): EpostaTetikleyicileriCevabi => ({ satirlar: tetik, roller: [], kisiler: [] });
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { method?: string; body?: string } = {}) => {
    const yol = adres.replace('/api', '');
    if (secenek.method === 'POST') {
      const govde = JSON.parse(secenek.body ?? '{}') as { tur?: string; sablonId?: number | null };
      yazilanlar.push({ yol, govde });
      if (yol === '/bildirimler/eposta/olay-sablonlari/kopyala') {
        if (kopyaDurumu !== 200) return json(kopyaDurumu, { kod: 'ESKI_SURUM', mesaj: 'Kayıt siz ekrandayken değişti.' });
        sablonlar = [...sablonlar, ozelSablon(21, 'ORN kopya')];
        tetik = tetik.map((t) => (t.tur === govde.tur ? { ...t, sablonId: 21, surum: 5 } : t));
        return json(200, { sablonId: 21, sablonlar: cevap() } satisfies EpostaOlayKopyalaCevabi);
      }
      const tur = /tetikleyiciler\/(.+)\/degistir$/.exec(yol)?.[1];
      tetik = tetik.map((t) => (t.tur === tur ? { ...t, sablonId: govde.sablonId ?? null } : t));
      return json(200, tetikCevabi());
    }
    if (yol.startsWith('/bildirimler/eposta/olay-sablonlari/onizle?')) {
      const q = new URL(yol, 'http://x').searchParams;
      return json(200, { konu: `Konu ${q.get('tur') ?? ''}#${q.get('varyant') ?? ''}`, html: `<!doctype html><p>Sunucu gövdesi ${q.get('varyant') ?? 'yok'}</p>` });
    }
    if (yol === '/bildirimler/eposta/sablonlar') return json(200, cevap());
    if (yol === '/bildirimler/eposta/tetikleyiciler') return json(200, tetikCevabi());
    if (yol === '/kurum-logosu') return json(200, { logo: null });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><EpostaSablonlari /></BildirimSaglayici></QueryClientProvider>);
  return { yazilanlar };
}
const olaySec = async (ad: RegExp) => { fireEvent.click(await screen.findByRole('button', { name: ad, hidden: true })); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Olay şablonları (4686 T28)', () => {
  it('her olay şablonu tam bir grupta listelenir', async () => {
    kur();
    const bolum = await screen.findByRole('region', { name: 'Olay şablonları' });
    const gruplar = ['Satın alma, mal kabul ve GKK', 'Satış', 'Üretim emri', 'Malzeme kartı'];
    const sayilar = gruplar.map((g) => within(within(bolum).getByRole('list', { name: g, hidden: true })).getAllByRole('button', { hidden: true }).length);
    expect(sayilar.reduce((a, b) => a + b, 0)).toBe(EPOSTA_OLAY_SABLONLARI.length);
    const satis = within(bolum).getByRole('list', { name: 'Satış', hidden: true });
    expect(within(satis).getByRole('button', { name: /Satış siparişi iptal edildi/, hidden: true })).toBeTruthy();
    // Ad yer tutucu taşımaz.
    expect(within(bolum).getByRole('button', { name: /^GKK kararı\s*Haber/, hidden: true })).toBeTruthy();
  });

  it('ön izleme sunucunun ürettiği konu ve gövdedir, varyantla istenir', async () => {
    kur();
    expect(await screen.findByText(`Konu ${ILK}#`)).toBeTruthy();
    await olaySec(ONAY_OLAYI);
    expect(await screen.findByText(`Konu ${ONAY}#talep`)).toBeTruthy();
    expect(screen.getByTitle('E-posta ön izlemesi').getAttribute('srcdoc')).toContain('Sunucu gövdesi talep');
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    expect(await screen.findByText(`Konu ${SIPARIS}#`)).toBeTruthy();
  });

  it('"Kopyala ve düzenle" özel şablonu yalnız o olaya atar ve düzenleyicisini açar', async () => {
    const { yazilanlar } = kur();
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    const dugme = await screen.findByRole('button', { name: 'Kopyala ve düzenle' });
    await waitFor(() => { expect((dugme as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(dugme);
    expect(((await screen.findByRole('textbox', { name: 'Şablon adı' })) as HTMLInputElement).value).toBe('ORN kopya');
    expect(yazilanlar).toEqual([{ yol: '/bildirimler/eposta/olay-sablonlari/kopyala', govde: { tur: SIPARIS, varyant: null, surum: 4 } }]);
    await waitFor(() => { expect(screen.getAllByText(/özel şablonlu$/)).toHaveLength(1); });
  });

  it('birden çok e-postası olan olayda önce hangilerinin değişeceği sorulur; vazgeçilince yazılmaz', async () => {
    const { yazilanlar } = kur();
    await olaySec(ONAY_OLAYI);
    await screen.findByText(`Konu ${ONAY}#talep`);
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala ve düzenle' }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toMatch(/Tedarikçi teklifi alındı, onay bekliyor; Satın alma siparişi onay bekliyor; Sipariş değişikliği onay bekliyor/);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    expect(yazilanlar).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala ve düzenle' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kopyala ve düzenle' }));
    await waitFor(() => { expect(yazilanlar).toEqual([{ yol: '/bildirimler/eposta/olay-sablonlari/kopyala', govde: { tur: ONAY, varyant: 'talep', surum: 4 } }]); });
  });

  it('özel şablonu olan olay hazır şablona döner; olayın öteki e-posta ayarları aynen yazılır', async () => {
    const { yazilanlar } = kur({ satirlar: [satir(ONAY), satir(SIPARIS, { sablonId: 9, zaman: 'ozet' })], ozel: [ozelSablon(9, 'ORN Acil')] });
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    expect(await screen.findByText(/Bu olaya "ORN Acil" şablonu atanmış/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kopyala ve düzenle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hazır şablona dön' }));
    expect(await screen.findByRole('button', { name: 'Kopyala ve düzenle' })).toBeTruthy();
    expect(yazilanlar).toEqual([{
      yol: `/bildirimler/eposta/tetikleyiciler/${SIPARIS}/degistir`,
      govde: { eposta: true, zaman: 'ozet', tekrarGun: 2, tekrarEnCok: 3, yukseltGun: 1, yukseltRolIdleri: [2], yukseltKisiIdleri: [], sablonId: null, surum: 4 },
    }]);
  });

  it('"Özel şablonu düzenle" atanan şablonun düzenleyicisini açar, bir şey yazmaz', async () => {
    const { yazilanlar } = kur({ satirlar: [satir(ONAY), satir(SIPARIS, { sablonId: 9 })], ozel: [ozelSablon(8, 'ORN Başka'), ozelSablon(9, 'ORN Acil')] });
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    fireEvent.click(await screen.findByRole('button', { name: 'Özel şablonu düzenle' }));
    expect(((await screen.findByRole('textbox', { name: 'Şablon adı' })) as HTMLInputElement).value).toBe('ORN Acil');
    expect(yazilanlar).toEqual([]);
  });

  it('eski sürümde kopya açılmaz, hata söylenir ve olayın ekranında kalınır', async () => {
    kur({ kopyaDurumu: 409 });
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    const dugme = await screen.findByRole('button', { name: 'Kopyala ve düzenle' });
    await waitFor(() => { expect((dugme as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(dugme);
    expect(await screen.findByText(/siz ekrandayken değişti/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Şablon adı' })).toBeNull();
  });

  it('konu şablonunda yalnız metnini kullanan olay sayılır; hazır şablonlu olay görünümü buradan alır', async () => {
    kur({ satirlar: [satir(ONAY), satir('satin-alma.hatirlatma-teslim-yaklasiyor')] });
    fireEvent.click(await screen.findByRole('button', { name: /^Satın alma\s*Sistem şablonu/ }));
    const metin = (await screen.findByText(/Bu şablonu kullanan olaylar:/)).textContent;
    expect(metin).toContain('hazır olay şablonları logo, üst bant ve alt bilgiyi buradan alır');
    expect(metin).toContain('kullanan olaylar: satin-alma.hatirlatma-teslim-yaklasiyor.');
  });

  it('dar ekranda seçilen olayın ayrıntısı görünür yere kayar; ilk açılışta ve ayrıntı görünürken kaymaz', async () => {
    let ust = 2000;
    const kaydir = vi.fn();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top: ust }) as DOMRect);
    HTMLElement.prototype.scrollIntoView = kaydir;
    kur();
    await screen.findByText(`Konu ${ILK}#`);
    expect(kaydir).not.toHaveBeenCalled();
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    expect(kaydir).toHaveBeenCalledTimes(1);
    ust = 10;
    await olaySec(/Talebin sipariş edildi/);
    expect(kaydir).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('e-postası kapalı ve günlük özetli olay bunu söyler', async () => {
    kur({ satirlar: [satir(ILK, { eposta: false }), satir(SIPARIS, { zaman: 'ozet' })] });
    expect(await screen.findByText(/Bu olay e-posta göndermiyor/)).toBeTruthy();
    await olaySec(/Teklif onaylandı, sipariş bekliyor/);
    expect(await screen.findByText(/Günlük özette her kayıt tek satırdır/)).toBeTruthy();
  });
});
