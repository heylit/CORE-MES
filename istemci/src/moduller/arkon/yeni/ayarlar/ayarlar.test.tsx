import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { depoModulu } from '../veri/depo.ts';
import { arkonAc, OPERATOR, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';

// kv belgeleri depoda { v } zarfıyla durur (store.ts). Ayarlar ve çağrı bandı: rol başına görünen kartlar, yazma yalnız kural kaydıdır, bant çağrıyı gösterir ve üstlenir. Kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const bolum = async () => screen.findByRole('region', { name: 'Ayarlar' }, { timeout: 10000 });
const altSekmeler = async (b: HTMLElement) =>
  within(await within(b).findByRole('tablist', { name: 'Ayarlar bölümleri' }, { timeout: 10000 })).getAllByRole('tab').map((t) => t.textContent);
const ileti = (i: { yontem: string; yol: string; govde: unknown }, tur: string) =>
  i.yontem === 'POST' && i.yol === '/arkon/iletiler' && (i.govde as { ileti?: { type?: string } } | null)?.ileti?.type === tur;
const yazmalar = (l: { yontem: string; yol: string }[]) => l.filter((i) => i.yontem !== 'GET' && i.yol !== '/arkon/iletiler');

describe('A6 Ayarlar', () => {
  it('yönetici bütün bölümleri görür; açılışta yazma yok; salt okunur listeler kilit notuyla gelir', async () => {
    const istekler = sunucuKur(YONETICI, {
      belgeler: {
        kv: [
          { kimlik: 'shifts', surum: 1, govde: { v: [{ name: 'A', start: '08:00', end: '16:00', breaks: [{ at: '12:00', min: 30 }] }] } },
          { kimlik: 'plant', surum: 1, govde: { v: { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme istasyon', wc: 'TAL', t: 'cnc' }], mcs: [] } } },
        ],
      },
    });
    arkonAc('/arkon/ayarlar');
    const b = await bolum();
    expect(await altSekmeler(b)).toEqual(['Genel', 'Tesis', 'Kişiler ve yetkiler', 'Üretim', 'Sistem']);
    expect(b.querySelector('.tc-ay-bant .tc-ay-saat')?.textContent, 'saat ve vardiya eski yerinde').toMatch(/^\d\d:\d\d\S/);
    expect(within(b).getByRole('heading', { name: 'Ekran modülleri' })).toBeTruthy();
    expect(within(b).getByText('Performans modu')).toBeTruthy();
    // 4965: yeni terminalin okumadığı anahtarlar gösterilmez.
    expect(within(b).queryByText(/İş mili yükü|Otomatik parça sayımı/)).toBeNull();
    expect(within(b).getByRole('button', { name: /Çizim stüdyosunu aç/ })).toBeTruthy();

    fireEvent.click(within(b).getByRole('tab', { name: 'Tesis' }));
    expect(await within(b).findByText('IST-1')).toBeTruthy();
    expect(within(b).getByText(/İstasyonlar sayfasından değiştirilir/)).toBeTruthy();

    fireEvent.click(within(b).getByRole('tab', { name: 'Kişiler ve yetkiler' }));
    expect(await within(b).findByText('Deneme Yonetici')).toBeTruthy();
    expect(within(b).getByText(/Roller sayfasından değiştirilir/)).toBeTruthy();
    expect(within(b).queryByRole('button', { name: /Kaydet|Kişi ekle|Düzenle/ })).toBeNull();

    fireEvent.click(within(b).getByRole('tab', { name: 'Üretim' }));
    expect(await within(b).findByText('08:00 – 16:00')).toBeTruthy();
    expect(within(b).getByRole('heading', { name: 'Çalışma kuralları' })).toBeTruthy();
    expect(within(b).getByRole('button', { name: 'Kaydet' }).hasAttribute('disabled')).toBe(true);
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);

  it('çalışma kuralı kaydedilince kv/policy yazılır ve öteki ekranlara duyurulur', async () => {
    // 4713: eski kayıttaki onay ayarı ekranda yoktur ve kaydedilince kayıttan düşer.
    const istekler = sunucuKur(YONETICI, { belgeler: { kv: [{ kimlik: 'policy', surum: 1, govde: { v: { approval: true, idleLock: 12 } } }] } });
    window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
    arkonAc('/arkon/ayarlar');
    const b = await bolum();
    await altSekmeler(b);
    const anahtar = await within(b).findByRole('switch', { name: 'Vardiya değişince oturumu kapat' });
    expect(within(b).queryByRole('switch', { name: /kalite onayı/i })).toBeNull();
    const cubuk = within(b).getByRole('region', { name: 'Kaydedilmemiş kurallar' });
    expect(cubuk.textContent).toContain('Değişiklik yok.');
    fireEvent.click(anahtar);
    expect(cubuk.textContent).toContain('1 değişiklik kaydedilmedi');
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Vazgeç' }));
    expect(cubuk.textContent).toContain('Değişiklik yok.');
    expect(within(cubuk).getByRole('button', { name: 'Kaydet' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(anahtar);
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/arkon/belgeler/kv/policy/yaz')).toBe(true); }, { timeout: 10000 });
    const yaz = istekler.find((i) => i.yol === '/arkon/belgeler/kv/policy/yaz');
    const yazilan = (yaz?.govde as { govde: { v: Record<string, unknown> } }).govde.v;
    expect(yazilan).toMatchObject({ shiftLogout: false, idleLock: 12 });
    expect(yazilan).not.toHaveProperty('approval');
    await waitFor(() => {
      expect(istekler.some((i) => ileti(i, 'cfg'))).toBe(true);
    }, { timeout: 10000 });
  }, 30000);

  it('4471: "Gönderilemez işi gerekçeyle gönderme" anahtarı kalktı (Üretim kuralları Gönderirken satırlarına taşındı)', async () => {
    sunucuKur(YONETICI);
    window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
    arkonAc('/arkon/ayarlar');
    const b = await bolum();
    await altSekmeler(b);
    await within(b).findByRole('switch', { name: 'Vardiya değişince oturumu kapat' });
    expect(within(b).queryByRole('switch', { name: 'Gönderilemez işi gerekçeyle gönderme' })).toBeNull();
  }, 30000);

  // 3968 a: Üretim Terminali ayarı "Talimat okundu" maddesinin açık/kapalısıdır; varsayılan kapalı, yazan hazırlık ayarı yetkisidir.
  it('Üretim › Üretim Terminali: talimat onayı anahtarı kapalı gelir, açınca madde açık yazılır; yetkisizde kilitli', async () => {
    sunucuKur(YONETICI);
    const asil = globalThis.fetch;
    const yazilan: unknown[] = [];
    let yazabilir = true;
    let acik = false;
    const madde = (acik: boolean, surum: number) => ({ kod: 'talimat-okundu', ad: 'Talimat okundu', kisa: 'Talimat okundu', sira: 280, acik, sistem: true, durduran: false, sahip: 'Terminal', isEmriDuzeyi: true, surum, elle: false });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).endsWith('/hazirlik-maddeleri')) return new Response(JSON.stringify({ maddeler: [acik ? madde(true, 2) : madde(false, 1)], yazabilir }), { status: 200 });
      if (String(adres).endsWith('/hazirlik-maddeleri/talimat-okundu/degistir')) { yazilan.push(JSON.parse(String(istek?.body))); acik = true; return new Response(JSON.stringify({ maddeler: [madde(true, 2)], yazabilir }), { status: 200 }); }
      return asil(adres, istek);
    });
    window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
    arkonAc('/arkon/ayarlar');
    const b = await bolum();
    await altSekmeler(b);
    const anahtar = await within(b).findByRole('switch', { name: 'Başlatmadan önce talimat onayı iste' });
    await waitFor(() => { expect(anahtar.hasAttribute('disabled')).toBe(false); }, { timeout: 10000 });
    expect(anahtar.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(anahtar);
    await waitFor(() => { expect(yazilan).toEqual([{ ad: 'Talimat okundu', kisa: 'Talimat okundu', sira: 280, acik: true, surum: 1 }]); }, { timeout: 10000 });
    await waitFor(() => { expect(anahtar.getAttribute('aria-checked')).toBe('true'); }, { timeout: 10000 });
    cleanup();
    yazabilir = false;
    arkonAc('/arkon/ayarlar');
    const b2 = await bolum();
    await altSekmeler(b2);
    expect(await within(b2).findByText('Değiştirmek için hazırlık ayarı yetkisi gerekir.')).toBeTruthy();
    expect(within(b2).getByRole('switch', { name: 'Başlatmadan önce talimat onayı iste' }).hasAttribute('disabled')).toBe(true);
  }, 30000);

  it('operatör yalnız Genel\'i görür; kural, yetki ve günlük kartı yoktur (reddedilen)', async () => {
    window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim'));
    const istekler = sunucuKur(OPERATOR);
    arkonAc('/arkon/ayarlar');
    const b = await bolum();
    expect(await altSekmeler(b)).toEqual(['Genel']);
    expect(within(b).queryByRole('heading', { name: 'Çalışma kuralları' })).toBeNull();
    expect(within(b).queryByRole('button', { name: /Çizim stüdyosunu aç/ })).toBeNull();
    expect(within(b).getByRole('heading', { name: 'Deneme Operator' })).toBeTruthy();
    expect(yazmalar(istekler)).toEqual([]);
  }, 30000);
});

describe('A6 Çağrı bandı', () => {
  it('ekibine gelen çağrıyı gösterir; Üstlen kaydı gönderir, "aldı" iletisini sunucuya bırakır', async () => {
    const istekler = sunucuKur(YONETICI);
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_000, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
    const bant = await screen.findByRole('region', { name: 'Açık çağrılar' });
    expect(within(bant).getByText(/IST-9 · Kalite/)).toBeTruthy();
    fireEvent.click(within(bant).getByRole('button', { name: 'Üstlen' }));
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull(); });
    await waitFor(() => {
      expect(istekler.some((i) => ileti(i, 'call-ack'))).toBe(false);
      expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/arkon/kayitlar/calls/ekle')).toBe(true);
    }, { timeout: 10000 });
  }, 30000);

  it('üstlenme yetkisi olmayan operatöre çağrı görünmez', async () => {
    sunucuKur(OPERATOR);
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_001, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull();
  }, 30000);

  it('4911: ekip listesi okununca depo malzeme çağrısını görür ve üstlenir, başka ekibin çağrısını görmez', async () => {
    const istekler = sunucuKur(OPERATOR, { uclar: { 'GET /bildirimler/cagri-yonlendirme/benim': { ekipler: ['malzeme'] } } });
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/bildirimler/cagri-yonlendirme/benim')).toBe(true); });
    await waitFor(() => {
      act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_011, k: 'malzeme', l: 'Malzeme', machine: 'IST-9', by: 'Deneme Op' }); });
      expect(screen.queryByText(/IST-9 · Malzeme/)).not.toBeNull();
    });
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_012, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
    expect(screen.queryByText(/IST-9 · Kalite/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Üstlen' }));
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull(); }, { timeout: 5000 });
  }, 30000);

  it.each([true, false])('4911: Arkon rolü kalite olan kişi bakım çağrısını yalnız amirse görür (amir: %s)', async (cagriAmiri) => {
    const istekler = sunucuKur({ rol: 'quality', kullanici: { ...YONETICI.kullanici, id: cagriAmiri ? 31 : 32 }, cagriAmiri }, { uclar: { 'GET /bildirimler/cagri-yonlendirme/benim': { ekipler: ['kalite'] } } });
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/bildirimler/cagri-yonlendirme/benim')).toBe(true); });
    await waitFor(() => { expect(depo.Auth.current()?.id).toBe(cagriAmiri ? '31' : '32'); }, { timeout: 5000 });
    // Kendi ekibinin çağrısı görününce liste okunmuştur.
    await waitFor(() => {
      act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_041, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
      expect(screen.queryByText(/IST-9 · Kalite/)).not.toBeNull();
    });
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_042, k: 'bakim', l: 'Bakım', machine: 'IST-9', by: 'Deneme Op' }); });
    expect(screen.queryByText(/IST-9 · Bakım/) !== null).toBe(cagriAmiri);
  }, 30000);

  it('4911: reddedilen üstlenmede çağrı bantta kalır, neden yazılır, bakım arızası açılmaz; kabulde satır düşer ve arıza açılır', async () => {
    const istekler = sunucuKur(YONETICI);
    let cevap: () => Promise<Response> = async () => new Response(JSON.stringify({ kod: 'YETKI', mesaj: 'Bu çağrı başka ekibe gitti.' }), { status: 403 });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).endsWith('/arkon/kayitlar/calls/ekle') ? cevap() : asil(adres, istek)));
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    const cagri = { type: 'call', t0: 1_700_000_000_021, k: 'bakim', l: 'Bakım', machine: 'IST-9', by: 'Deneme Op' };
    act(() => { depo.Bus.yerel(cagri); });
    const arizaYazildi = () => istekler.some((i) => i.yontem === 'POST' && i.yol.startsWith('/arkon/belgeler/maint/'));
    fireEvent.click(await screen.findByRole('button', { name: 'Üstlen' }));
    expect(await screen.findByText(/Çağrı üstlenilemedi: Bu çağrı başka ekibe gitti/, {}, { timeout: 5000 })).toBeTruthy();
    expect((await screen.findByRole('button', { name: 'Üstlen' }) as HTMLButtonElement).disabled).toBe(false);
    expect(arizaYazildi()).toBe(false);
    let birak: (r: Response) => void = () => undefined;
    cevap = () => new Promise((c) => { birak = c; });
    fireEvent.click(screen.getByRole('button', { name: 'Üstlen' }));
    // Yeniden denenen üstlenmenin eski ret bildirimi kalkar.
    await waitFor(() => { expect(screen.queryByText(/Çağrı üstlenilemedi/)).toBeNull(); });
    // Cevap yoldayken çağrı yükseltilirse satır yenilenir ama üstlenme yolda kalır.
    act(() => { depo.Bus.yerel({ ...cagri, esc: true }); });
    expect((await screen.findByRole('button', { name: 'Gönderiliyor' }) as HTMLButtonElement).disabled).toBe(true);
    expect(arizaYazildi()).toBe(false);
    act(() => { birak(new Response(JSON.stringify({ eklenen: 1 }), { status: 200 })); });
    await waitFor(() => { expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull(); }, { timeout: 5000 });
    await waitFor(() => { expect(arizaYazildi()).toBe(true); }, { timeout: 5000 });
  }, 30000);

  it('4911: kuyrukta bekleyen üstlenme bağlantı gelince reddedilirse düğme geri gelir', async () => {
    sunucuKur(YONETICI);
    let bagli = false;
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/arkon/kayitlar/calls/ekle')) return asil(adres, istek);
      if (!bagli) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ kod: 'YETKI', mesaj: 'Bu çağrı başka ekibe gitti.' }), { status: 403 });
    });
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_051, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
    fireEvent.click(await screen.findByRole('button', { name: 'Üstlen' }));
    await screen.findByRole('button', { name: 'Gönderiliyor' });
    const { local } = depo as unknown as { local: { all(s: string): Promise<unknown[]> } };
    await waitFor(async () => { expect((await local.all('outbox')).length).toBe(1); });
    bagli = true;
    await act(async () => { await depo.Server.flush(); });
    expect(await screen.findByRole('button', { name: 'Üstlen' }, { timeout: 5000 })).toBeTruthy();
    expect(await local.all('outbox')).toEqual([]);
  }, 30000);

  it('4911: bağlantı yokken üstlenme bekler; o arada başkası üstlenirse satır düşer', async () => {
    sunucuKur(YONETICI);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).endsWith('/arkon/kayitlar/calls/ekle')) throw new TypeError('Failed to fetch');
      return asil(adres, istek);
    });
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    act(() => { depo.Bus.yerel({ type: 'call', t0: 1_700_000_000_031, k: 'kalite', l: 'Kalite', machine: 'IST-9', by: 'Deneme Op' }); });
    fireEvent.click(await screen.findByRole('button', { name: 'Üstlen' }));
    expect(await screen.findByRole('button', { name: 'Gönderiliyor' })).toBeTruthy();
    act(() => { depo.Bus.yerel({ type: 'call-ack', t0: 1_700_000_000_031, machine: 'IST-9', who: 'Deneme B' }); });
    expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull();
  }, 30000);

  it('4876: çağrının mesajı bantta görünür; üstlenene gelen mesaj yeniden üstlenme istemez, Tamam ile kalkar; başkasına üstlenilen görünmez', async () => {
    const istekler = sunucuKur(YONETICI);
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    const depo = await depoModulu();
    const kisiId = depo.Auth.current()?.id;
    const mesaj = { type: 'call-msg', k: 'kalite', machine: 'IST-9', by: 'Deneme Op', text: 'Acil · makine durdu', at: Date.now() };
    act(() => { depo.Bus.yerel({ ...mesaj, t0: 1, alici: ['baskasi'] }); });
    expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull();
    act(() => { depo.Bus.yerel({ ...mesaj, t0: 2, alici: [] }); });
    const bant = await screen.findByRole('region', { name: 'Açık çağrılar' });
    expect(within(bant).getByText(/^Acil · makine durdu/)).toBeTruthy();
    expect(within(bant).getByRole('button', { name: 'Üstlen' })).toBeTruthy();
    act(() => { depo.Bus.yerel({ ...mesaj, t0: 2, alici: [String(kisiId)], text: 'Malzeme / parça getir' }); });
    expect(within(bant).getByText(/^Malzeme/)).toBeTruthy();
    expect(within(bant).queryByRole('button', { name: 'Üstlen' })).toBeNull();
    fireEvent.click(within(bant).getByRole('button', { name: 'Tamam' }));
    expect(screen.queryByRole('region', { name: 'Açık çağrılar' })).toBeNull();
    expect(istekler.some((i) => ileti(i, 'call-ack'))).toBe(false);
  }, 30000);

  // 4807: bant cihazın bağına değil ekranda açılan istasyona bakar; bağ, bant yeniden kurulmadan değişebilir.
  it('terminalde açılan istasyonun kendi çağrısı görünmez, bağlı ama açılmayanınki görünür; bağ değişince karar da değişir', async () => {
    const tesis = { wcs: [{ id: 'W', name: 'ORN' }], sts: [{ id: 'ORN-F1', name: 'ORN 1', wc: 'W', t: 'cnc' }, { id: 'ORN-F2', name: 'ORN 2', wc: 'W', t: 'cnc' }], mcs: [] };
    const bagla = (st: string) => { window.localStorage.setItem('arkon:station', JSON.stringify(st)); };
    const cagri = async (t0: number, machine: string) => {
      const depo = await depoModulu();
      act(() => { depo.Bus.yerel({ type: 'call', t0, k: 'kalite', l: 'Kalite', machine, by: 'Deneme Op' }); });
      await act(() => new Promise<void>((r) => { setTimeout(r, 50); }));
      return screen.queryByRole('region', { name: 'Açık çağrılar' })?.textContent ?? '';
    };
    const ustlenen: Deneme = { rol: 'quality', istasyon: 'ORN-F1', kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'arkon.kalite'] } };
    sunucuKur(ustlenen, { belgeler: { kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }] } });
    bagla('ORN-F2');
    arkonAc('/uretim-terminali');
    await waitFor(() => { expect(document.querySelector('.tc-ay1-ust')?.textContent).toContain('ORN-F1'); }, { timeout: 10000 });
    expect(await cagri(1_700_000_000_002, 'ORN-F1')).toBe('');
    expect(await cagri(1_700_000_000_003, 'ORN-F2')).toContain('ORN-F2');
    // Çağrının mesajı da çağrıyla aynı istasyona bakar.
    const mesaj = async (t0: number, machine: string, text: string) => {
      const depo = await depoModulu();
      act(() => { depo.Bus.yerel({ type: 'call-msg', t0, k: 'kalite', machine, by: 'Deneme Op', text, at: Date.now(), alici: [] }); });
      await act(() => new Promise<void>((r) => { setTimeout(r, 50); }));
      return screen.queryByRole('region', { name: 'Açık çağrılar' })?.textContent ?? '';
    };
    expect(await mesaj(1_700_000_000_007, 'ORN-F1', 'Kendi istasyonu')).not.toContain('Kendi istasyonu');
    expect(await mesaj(1_700_000_000_008, 'ORN-F2', 'Öteki istasyon')).toContain('Öteki istasyon');
    cleanup();
    // İstasyon yönetimi olan kişide açılan istasyon bağdır; terminal bağı değiştirir, bant kurulu kalır.
    sunucuKur(YONETICI, { belgeler: { kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }] } });
    bagla('ORN-F2');
    arkonAc('/uretim-terminali');
    await waitFor(() => { expect(document.querySelector('.tc-ay1-ust')?.textContent).toContain('ORN-F2'); }, { timeout: 10000 });
    bagla('ORN-F1');
    expect(await cagri(1_700_000_000_004, 'ORN-F1')).toBe('');
    expect(await cagri(1_700_000_000_005, 'ORN-F2')).toContain('ORN-F2');
    cleanup();
    // Terminal dışındaki sayfada kendi istasyonunun çağrısı da görünür.
    sunucuKur(YONETICI, { belgeler: { kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }] } });
    bagla('ORN-F1');
    arkonAc('/arkon/ayarlar');
    await altSekmeler(await bolum());
    expect(await cagri(1_700_000_000_006, 'ORN-F1')).toContain('ORN-F1');
  }, 40000);
});
