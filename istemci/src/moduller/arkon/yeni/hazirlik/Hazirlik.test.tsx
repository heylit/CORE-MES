import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { arkonAc, sunucuKur, YONETICI, type Deneme, type Istek } from '../test-ortak.tsx';
import { DepoPaneli, KalitePaneli, type PanelArayuzu } from './IstasyonPanelleri.tsx';
import { depoModulu } from '../veri/depo.ts';
import { istasyonAyari } from './kurallar.ts';
import type { Order, Pkg } from './tipler.ts';
import { KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';

// Hazırlık ekranı: açılışta yazma yok; izinli kişi düzenler ve yayınlar; yetkisi olmayan yalnız görür (düğmeler yok, alanlar kilitli).
// Paket ve kişi adları uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const HAZIRLIKCI: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 4, ad: 'Deneme Hazirlikci' } };
const PAKET = {
  id: 'tmi-ue-7', no: 'IE-DENEME-1', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target: 20, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'deneme.pdf', size: 2048 }], primary: 'deneme.pdf',
  plan: [{ id: 1, nom: 'Ø20', tol: '±0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'İlk parça', kmBalon: 71 }], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'Deneme',
};
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
// Arkon deposu dosya içinde paylaşılır ve testler karışık sırayla koşar: pakete yazan test PAKET'in kendi kopyasıyla (ayrı kimlik)
// çalışır; PAKET'i okuyan testler onu hep ilk hâliyle görür.
const kopya = (id: string, no: string) => ({ ...PAKET, id, no });
const sunucu = (ek: { kimlik: string; surum: number; govde: unknown }[] = [], paket: { id: string } = PAKET) => ({
  belgeler: { pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...ek] },
});
// Önceki testin kuyrukta kalan paket yazımı sonradan gönderilip bu testin sahte sunucusuna düşebilir; yalnız bu testin
// sunduğu paketlerin yazımı sayılır. Başka her yazma (kayıt, kopyalama) sayılmaya devam eder.
const yazmalar = (l: Istek[], kimlikler: readonly string[]) => l.filter((i) => {
  if (i.yontem === 'GET' || i.yol === '/arkon/iletiler') return false;
  const paket = /^\/arkon\/belgeler\/pkgs\/([^/]+)\/yaz$/.exec(i.yol)?.[1];
  return paket === undefined || kimlikler.includes(decodeURIComponent(paket));
});
const paketYazimi = (l: Istek[], id = PAKET.id) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
const ileti = (l: Istek[], tur: string) => l.some((i) => i.yol === '/arkon/iletiler' && (i.govde as { ileti?: { type?: string } } | null)?.ileti?.type === tur);
const ekran = async () => screen.findByRole('region', { name: 'İş paketi' }, { timeout: 10000 });

// Çizim Merkezi uçları (köprü cevirisi: arkon/cizim-merkezi.test.ts); belge ve dosya uydurmadır, bayt sentetiktir.
const MERKEZ_BELGESI = { id: 3, ad: 'Deneme flans', tur: 'teknik-resim', harf: 'B', tip: 'pdf', dosyaAdi: 'deneme-b.pdf', ozet: 'a'.repeat(64) };
const MERKEZ_EKLE = '/arkon/cizim-merkezi/belgeler/3/ekle';
const jsonCevap = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
function merkezKur(istekler: Istek[]) {
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
    if (yol === '/arkon/cizim-merkezi/belgeler') return jsonCevap({ belgeler: [MERKEZ_BELGESI] });
    if (yol === '/arkon/cizim-merkezi/kontrol') return jsonCevap({ durumlar: [{ belgeId: 3, durum: 'yeni-revizyon', ozet: 'b'.repeat(64) }] });
    if (yol === MERKEZ_EKLE) {
      istekler.push({ yontem: 'POST', yol, govde: null });
      return jsonCevap({ ozet: MERKEZ_BELGESI.ozet, boyut: 3, kayit: { kind: 'pdf', name: 'deneme-b.pdf', merkez: 3, merkezOzet: MERKEZ_BELGESI.ozet } });
    }
    if (yol === `/arkon/dosyalar/${MERKEZ_BELGESI.ozet}`) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    return asil(adres, ayar);
  }));
}
const merkezAc = async (d: HTMLElement) => {
  fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
  fireEvent.click(await within(d).findByRole('button', { name: /Çizim Merkezi’nden ekle/ }, { timeout: 10000 }));
  return screen.findByRole('dialog', { name: "Çizim Merkezi'nden ekle" }, { timeout: 10000 });
};

describe('A2 Hazırlık ekranı', () => {
  it('açılışta yazmaz; paket listede ve düzenleyicide görünür; yayın operatöre gönderir', async () => {
    const P = kopya('tmi-ue-31', 'IE-DENEME-31');
    const istekler = sunucuKur(YONETICI, sunucu([], P));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(within(d).getByRole('heading', { name: /IE-DENEME-31/ })).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Hazırlık listesi' })).getByText('IE-DENEME-31')).toBeTruthy();
    expect(yazmalar(istekler, [P.id])).toEqual([]);
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const gonder = await within(d).findByRole('button', { name: 'Terminale gönder' });
    expect(gonder.hasAttribute('disabled')).toBe(false);
    fireEvent.click(gonder);
    await waitFor(() => { expect(paketYazimi(istekler, P.id).some((p) => p.status === 'published' && p.version === 1 && !p.dirty)).toBe(true); }, { timeout: 10000 });
    await waitFor(() => { expect(ileti(istekler, 'pkg')).toBe(true); }, { timeout: 10000 });
    const yayin = paketYazimi(istekler, P.id).find((p) => p.status === 'published');
    expect(yayin?.history?.length).toBe(1);
    expect(yayin?.yayinImza).toBeTruthy();
    // Okuma ayarı pakete sabitlenir (kart #731): terminal hazır veriyi aynı anahtarla bulur.
    expect(yayin?.readCfg).toMatchObject({ mesh: expect.any(String), ex: expect.any(Object) });
  }, 40000);

  it('4244 E1: gönderimden sonra paket listesi okunurken beklenmez; sonuç hemen söylenir, liste yerinde güncellenir', async () => {
    const P = kopya('tmi-ue-32', 'IE-DENEME-32');
    const istekler = sunucuKur(YONETICI, sunucu([], P));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    // Gönder tıklandıktan sonra paket listesi okuması hiç dönmez: gönderen ekran onu bekliyorsa sonuç söylenmez.
    let tut = false;
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((adres: string, ayar?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      if (tut && (ayar?.method ?? 'GET') === 'GET' && yol === '/arkon/belgeler/pkgs') return new Promise<Response>(() => {});
      return asil(adres, ayar);
    }));
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const gonder = await within(d).findByRole('button', { name: 'Terminale gönder' });
    tut = true;
    fireEvent.click(gonder);
    expect(await screen.findByText(/IE-DENEME-32 · Rev A operatöre gönderildi/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(ileti(istekler, 'pkg')).toBe(true);
    // Liste okuması dönmeden tablo satırı yeni durumu gösterir (yerinde güncelleme).
    const satir = document.querySelector('tr[data-satir="p:tmi-ue-32"]');
    expect(satir?.textContent).toMatch(/Terminalde/);
  }, 40000);

  it('4713: eski onay ayarı açık, paket eskiden geri gönderilmiş olsa da "Terminale gönder" doğrudan gönderir', async () => {
    const P = kopya('tmi-ue-34', 'IE-DENEME-34');
    Object.assign(P, { apReq: { at: 1, by: 'ORN' }, approval: { ok: false, at: 2, by: 'ORN', note: 'ORN not' } });
    const istekler = sunucuKur(YONETICI, sunucu([{ kimlik: 'policy', surum: 1, govde: { v: { approval: true } } }], P));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const gonder = await within(d).findByRole('button', { name: 'Terminale gönder' });
    expect(within(d).queryByText(/Kalite onayı|Onay bekleniyor|geri gönderildi/)).toBeNull();
    fireEvent.click(gonder);
    expect(await screen.findByText(/IE-DENEME-34 · Rev A operatöre gönderildi/, undefined, { timeout: 10000 })).toBeTruthy();
    await waitFor(() => { expect(paketYazimi(istekler, P.id).some((p) => p.status === 'published' && p.version === 1)).toBe(true); }, { timeout: 10000 });
    expect(ileti(istekler, 'pkg-approval')).toBe(false);
  }, 40000);

  it('4244 E1 (Arayüz notu): yayından önce başlayıp geç dönen eski liste okuması yerinde güncellemeyi ezmez', async () => {
    const P = kopya('tmi-ue-33', 'IE-DENEME-33');
    sunucuKur(YONETICI, sunucu([], P));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    // Gerçek sunucu gibi: yazma sürümü artırır, sonraki liste okuması yeni sürümü verir. Liste okuması o anki cevapla alınır, ekrana
    // elle sırayla bırakılır (geç dönen eski okuma).
    let tut = false;
    const kuyruk: (() => void)[] = [];
    let yazilan: { surum: number; govde: unknown } | null = null;
    let sonSurum = 0;
    const asil = globalThis.fetch;
    const jsonCevabi = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      const yontem = ayar?.method ?? 'GET';
      if (yontem === 'POST' && yol === `/arkon/belgeler/pkgs/${P.id}/yaz`) {
        yazilan = { surum: sonSurum + 1, govde: (JSON.parse(String(ayar?.body)) as { govde: unknown }).govde };
        await asil(adres, ayar);
        return jsonCevabi({ sonuc: 'yazildi', surum: yazilan.surum });
      }
      if (!tut || yontem !== 'GET' || yol !== '/arkon/belgeler/pkgs') return asil(adres, ayar);
      const y = yazilan;
      const cevap = y ? Promise.resolve(jsonCevabi({ belgeler: [{ kimlik: P.id, surum: y.surum, govde: { ...(y.govde as object), derived: undefined } }] })) : asil(adres, ayar);
      return new Promise<Response>((coz) => { kuyruk.push(() => { void cevap.then(coz); }); });
    }));
    sonSurum = ((await (await asil('/api/arkon/belgeler/pkgs', {})).json()) as { belgeler: { surum: number }[] }).belgeler[0]!.surum;
    tut = true;
    const satir = () => document.querySelector('tr[data-satir="p:tmi-ue-33"]');
    fireEvent.click(satir()!.querySelector('button')!);
    await waitFor(() => { expect(kuyruk.length).toBe(1); }, { timeout: 10000 });
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    fireEvent.click(await within(d).findByRole('button', { name: 'Terminale gönder' }));
    expect(await screen.findByText(/IE-DENEME-33 · Rev A operatöre gönderildi/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(satir()?.textContent).toMatch(/Terminalde/);
    await waitFor(() => { expect(kuyruk.length).toBe(2); }, { timeout: 10000 });
    kuyruk[0]!();
    await new Promise((r) => setTimeout(r, 300));
    expect(satir()?.textContent).toMatch(/Terminalde/);
    kuyruk[1]!();
    await new Promise((r) => setTimeout(r, 300));
    expect(satir()?.textContent).toMatch(/Terminalde/);
  }, 40000);

  it('4487 B: geniş ekranda paket sağ panelde açılır; tablo daralır ve erişilir kalır (modal ve inert yok), İşler kapatır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1024px'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }));
    const B = kopya('tmi-ue-32', 'IE-DENEME-32');
    sunucuKur(YONETICI, sunucu([], B));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    const liste = screen.getByRole('complementary', { name: 'İş paketleri' });
    expect(liste.hasAttribute('inert')).toBe(false);
    expect(screen.queryByRole('dialog', { name: 'İş paketi' })).toBeNull();
    expect(within(d).getByRole('button', { name: 'İşler' })).toBeTruthy();
    const basliklar = () => within(screen.getByRole('table', { name: 'Hazırlık listesi' })).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(basliklar().length).toBeGreaterThan(2);
    const satir = await waitFor(() => { const r = liste.querySelector<HTMLElement>('tr[data-satir="p:tmi-ue-32"] button.tc-ay2-takip-op'); expect(r).not.toBeNull(); return r!; }, { timeout: 10000 });
    fireEvent.click(satir);
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-32'); }, { timeout: 10000 });
    expect(liste.hasAttribute('inert')).toBe(false);
    // Panel açıkken tablo daralır: yalnız Emir/operasyon ve Durum sütunları; İşler paneli kapatır, sütunlar geri gelir.
    await waitFor(() => { expect(basliklar()).toEqual(['Emir · adım', 'Durum']); });
    fireEvent.click(within(d).getByRole('button', { name: 'İşler' }));
    await waitFor(() => { expect(basliklar().length).toBeGreaterThan(2); }, { timeout: 10000 });
  }, 40000);

  it('4487: adresteki paket yoksa liste açılır ve "Paket bulunamadı" söylenir; panel açılmaz, Kapat bildirimi kaldırır', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik/tmi-ue-yok');
    const bilgi = await screen.findByText(/Paket bulunamadı \(tmi-ue-yok\)/, undefined, { timeout: 10000 });
    expect(screen.getByRole('table', { name: 'Hazırlık listesi' })).toBeTruthy();
    expect(document.querySelector('.tc-ay2')!.hasAttribute('data-duzen')).toBe(false);
    fireEvent.click(within(bilgi.closest('p')!).getByRole('button', { name: 'Kapat' }));
    expect(screen.queryByText(/Paket bulunamadı/)).toBeNull();
  }, 40000);

  it('4487 T13: başlık şeridi (no, parça, operasyon, istasyon, hazırlık ilerlemesi) ve altı sekme; yalnız denetimi dolu sekme tamam işaretlidir', async () => {
    const BOS = { ...kopya('tmi-ue-33', 'IE-DENEME-33'), machine: '' };
    sunucuKur(YONETICI, { belgeler: { pkgs: [PAKET, BOS].map((p) => ({ kimlik: p.id, surum: 1, govde: p })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc(`/arkon/hazirlik/${PAKET.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-1'); }, { timeout: 10000 });
    expect(within(d).getByText('Deneme parça · Op 10 · Torna · IST-1')).toBeTruthy();
    const seritAdlari = () => {
      const l = within(d).getByRole('list', { name: 'Hazırlık adımları' });
      return [...l.querySelectorAll('button')].map((b) => { const k = b.cloneNode(true) as HTMLElement; k.querySelectorAll('.tc-gizli-etiket, em').forEach((x) => x.remove()); return { ad: k.textContent?.trim(), b }; });
    };
    expect(seritAdlari().map((x) => x.ad)).toEqual(['Özet', 'Talimat ve adımlar', 'Çizim ve kontrol planı', 'Numune', 'Kurallar', 'Gönderim']);
    // Denetimi olmayan sekme (Numune, Kurallar) yeşil değildir (4965).
    const isaret = Object.fromEntries(seritAdlari().map((x) => [x.ad, x.b.querySelector('.tc-gizli-etiket')?.textContent]));
    expect([isaret['Numune'], isaret['Kurallar']]).toEqual(['Denetimi yok', 'Denetimi yok']);
    const ozet = (l: ReturnType<typeof seritAdlari>) => l.find((x) => x.ad === 'Özet')!.b;
    expect(ozet(seritAdlari()).hasAttribute('data-tamam')).toBe(true);
    // İstasyonu seçilmemiş pakette (gönderimi durduran eksik) Özet sekmesi eksiktir.
    fireEvent.click(within(d).getByRole('button', { name: 'İşler' }));
    fireEvent.click(await waitFor(() => { const b = document.querySelector<HTMLElement>('tr[data-satir="p:tmi-ue-33"] button.tc-ay2-takip-op'); expect(b).not.toBeNull(); return b!; }, { timeout: 10000 }));
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-33'); }, { timeout: 10000 });
    expect(ozet(seritAdlari()).querySelector('[data-eksik]')).not.toBeNull();
  }, 40000);

  // Test bakışı D3: sekme işareti birleşen sekmede planı da sayar, gizli etiket işaretle aynı.
  const adimlar = (d: HTMLElement) => [...within(d).getByRole('list', { name: 'Hazırlık adımları' }).querySelectorAll('button')].map((b) => {
    const k = b.cloneNode(true) as HTMLElement; k.querySelectorAll('.tc-gizli-etiket, em').forEach((x) => x.remove());
    return { ad: k.textContent?.trim() ?? '', b, etiket: b.querySelector('.tc-gizli-etiket')?.textContent ?? null };
  });
  it('4487 T13 işaret: kontrol planı boş, resmi tam pakette "Çizim ve kontrol planı" Eksik; ikisi de tamken Tamam', async () => {
    // İş şablonu kontrol planını gerekli kılar ve madde gönderimi durdurur: gerekmeyen ya da "uyarıyla geç" madde eksik işaret sayılmaz.
    const PLANSIZ = { ...kopya('tmi-ue-34', 'IE-DENEME-34'), plan: [], tmi: { gonderme: { 'gonderme-plan': true } } };
    sunucuKur(YONETICI, {
      belgeler: { pkgs: [PAKET, PLANSIZ].map((x) => ({ kimlik: x.id, surum: 1, govde: x })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
      uclar: { 'GET /arkon/gonderme-kurallari': { etkiler: { 'gonderme-plan': 'durdur' } } },
    });
    arkonAc(`/arkon/hazirlik/${PLANSIZ.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-34'); }, { timeout: 10000 });
    const olc = () => {
      const l = adimlar(d);
      const cizim = l.find((x) => x.ad === 'Çizim ve kontrol planı')!;
      for (const x of l.filter((y) => y.ad !== 'Gönderim')) expect(x.etiket === 'Tamam', x.ad).toBe(x.b.hasAttribute('data-tamam'));
      return cizim;
    };
    // Gönderme kuralları ayrı okunur; işaret onlar gelince oturur.
    const plansiz = await waitFor(() => { const c = olc(); expect(c.b.hasAttribute('data-tamam')).toBe(false); return c; }, { timeout: 10000 });
    expect(plansiz.etiket).toBe('Eksik');
    fireEvent.click(within(d).getByRole('button', { name: 'İşler' }));
    fireEvent.click(await waitFor(() => { const b = document.querySelector<HTMLElement>(`tr[data-satir="p:${PAKET.id}"] button.tc-ay2-takip-op`); expect(b).not.toBeNull(); return b!; }, { timeout: 10000 }));
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-1'); }, { timeout: 10000 });
    const planli = olc();
    expect(planli.b.hasAttribute('data-tamam')).toBe(true);
    expect(planli.etiket).toBe('Tamam');
  }, 40000);

  it('4487 sekmeler: talaşlı olmayan pakette Numune yok, işin türü sekmesi var; altı sekme', async () => {
    const boya = { ...kopya('tmi-ue-35', 'IE-DENEME-35'), opType: 'boya', plan: [] };
    sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: boya.id, surum: 1, govde: boya }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc(`/arkon/hazirlik/${boya.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-35'); }, { timeout: 10000 });
    const adlar = adimlar(d).map((x) => x.ad);
    expect(adlar).toHaveLength(6);
    expect(adlar).not.toContain('Numune');
    expect(adlar.slice(0, 3)).toEqual(['Özet', 'Talimat ve adımlar', 'Çizim ve kontrol planı']);
    expect(adlar.slice(4)).toEqual(['Kurallar', 'Gönderim']);
  }, 40000);

  it('4487 T14: Kalite Merkezi\'ne bağsız planla gönderirken onay penceresindeki "Kontrol planına git" Çizim ve kontrol planı sekmesini açar', async () => {
    const BAGSIZ = { ...kopya('tmi-ue-37', 'IE-DENEME-37'), plan: [{ id: 1, nom: 'Ø20', tol: '±0.1', min: 19.9, max: 20.1, tool: 'Kumpas', freq: 'İlk parça' }] };
    sunucuKur(YONETICI, sunucu([], BAGSIZ));
    arkonAc(`/arkon/hazirlik/${BAGSIZ.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-37'); }, { timeout: 10000 });
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    fireEvent.click(await within(d).findByRole('button', { name: 'Terminale gönder' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kontrol planı Kalite Merkezi\'ne bağlı değil' }, { timeout: 10000 });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kontrol planına git' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kontrol planı Kalite Merkezi\'ne bağlı değil' })).toBeNull(); });
    expect(adimlar(d).find((x) => x.ad === 'Çizim ve kontrol planı')!.b.getAttribute('aria-current')).toBe('step');
  }, 40000);

  // Test bakışı D3 (T15): Diğer menüsündeki her yazma eylemi kendi yetkisiyle ve paketin durumuyla çizilir.
  const digerMenusu = async (d: HTMLElement) => {
    fireEvent.click(await within(d).findByRole('button', { name: 'Paket için diğer işlemler' }, { timeout: 10000 }));
    const m = await screen.findByRole('menu', { name: 'Paket için diğer işlemler' });
    return within(m).getAllByRole('menuitem').map((x) => x.textContent?.trim() ?? '');
  };
  const yetkili = (yetkiler: readonly string[], paket: { id: string }) => sunucu([{ kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep', ...yetkiler] } } }], paket);
  it('4487 T15 Diğer: taslakta tam yetkiyle Benzer, Paket dosyası ve Sil; Sil Gönderim sekmesine götürür', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc(`/arkon/hazirlik/${PAKET.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-1'); }, { timeout: 10000 });
    expect(await digerMenusu(d)).toEqual(['Benzer paketten al', 'Paket dosyası uygula', 'Paketi dosyaya indir', 'Ağ klasörü bağla', 'Paketi sil']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Paketi sil' }));
    await waitFor(() => { expect(adimlar(d).find((x) => x.ad === 'Gönderim')!.b.getAttribute('aria-current')).toBe('step'); });
  }, 40000);

  it('4487 T15 Diğer: terminaldeki pakette Benzer yok, Operatörden geri çek pkg.publish ile; yetkisiz hazırlıkçıda menü hiç yok', async () => {
    const YAYINDA = { ...kopya('tmi-ue-36', 'IE-DENEME-36'), status: 'published', version: 1, dirty: false };
    sunucuKur(HAZIRLIKCI, yetkili(['pkg.edit', 'pkg.publish'], YAYINDA));
    arkonAc(`/arkon/hazirlik/${YAYINDA.id}`);
    let d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-36'); }, { timeout: 10000 });
    expect(await digerMenusu(d)).toEqual(['Paket dosyası uygula', 'Paketi dosyaya indir', 'Ağ klasörü bağla', 'Operatörden geri çek']);
    cleanup();
    sunucuKur(HAZIRLIKCI, yetkili(['pkg.edit'], YAYINDA));
    arkonAc(`/arkon/hazirlik/${YAYINDA.id}`);
    d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-36'); }, { timeout: 10000 });
    expect(await digerMenusu(d)).toEqual(['Paket dosyası uygula', 'Paketi dosyaya indir']);
    cleanup();
    sunucuKur(HAZIRLIKCI, yetkili([], YAYINDA));
    arkonAc(`/arkon/hazirlik/${YAYINDA.id}`);
    d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-36'); }, { timeout: 10000 });
    expect(await digerMenusu(d)).toEqual(['Paketi dosyaya indir']);
  }, 60000);

  it('4965 madde 31: ağ klasörü ve dosya Gönderim sekmesinde değil Diğer menüsünde; bağlanan klasöre gönderimde de yazılır', async () => {
    const P = kopya('tmi-ue-39', 'IE-DENEME-39');
    sunucuKur(YONETICI, sunucu([], P));
    arkonAc(`/arkon/hazirlik/${P.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-39'); }, { timeout: 10000 });
    const { Folder } = await depoModulu() as unknown as { Folder: Record<string, unknown> };
    const eski = { ...Folder };
    const klasore: string[] = [];
    Object.assign(Folder, {
      supported: true, pick: () => Promise.resolve({ name: 'deneme-klasor' }), ready: () => Promise.resolve(true),
      write: (h: { name: string }, x: Pkg) => { klasore.push(h.name + '/' + x.no); return Promise.resolve(); },
    });
    try {
      fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
      const kanallar = await within(d).findByRole('region', { name: 'İletim kanalları' });
      expect(within(kanallar).queryByText('Ağ klasörü')).toBeNull();
      expect(within(kanallar).queryByRole('button', { name: 'İndir' })).toBeNull();
      expect(within(kanallar).queryByText(/Paket dosyası/)).toBeNull();
      await digerMenusu(d);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Ağ klasörü bağla' }));
      expect(await within(kanallar).findByText(/deneme-klasor/)).toBeTruthy();
      expect(await digerMenusu(d)).toContain('Ağ klasörünü değiştir');
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      fireEvent.click(within(d).getByRole('button', { name: 'Terminale gönder' }));
      await waitFor(() => { expect(klasore).toEqual(['deneme-klasor/IE-DENEME-39']); }, { timeout: 10000 });
    } finally { Object.assign(Folder, eski); }
  }, 60000);

  it('4965 madde 31: "Paketi dosyaya indir" seçili paketi dosya olarak verir, sunucuya yazmaz', async () => {
    const P = { ...kopya('tmi-ue-40', 'IE-DENEME-40'), files: [], primary: null };
    const istekler = sunucuKur(YONETICI, sunucu([], P));
    arkonAc(`/arkon/hazirlik/${P.id}`);
    const d = await ekran();
    await waitFor(() => { expect(within(d).getByRole('heading', { level: 1 }).textContent).toContain('IE-DENEME-40'); }, { timeout: 10000 });
    const inenler: string[] = [];
    const tik = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function indi(this: HTMLAnchorElement) { inenler.push(this.download); });
    const url = { c: URL.createObjectURL, r: URL.revokeObjectURL };
    Object.assign(URL, { createObjectURL: () => 'blob:deneme', revokeObjectURL: () => undefined });
    try {
      await digerMenusu(d);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Paketi dosyaya indir' }));
      await waitFor(() => { expect(inenler).toHaveLength(1); }, { timeout: 10000 });
      expect(inenler[0]).toMatch(/IE-DENEME-40.*\.arkon$/);
      expect(yazmalar(istekler, [P.id])).toEqual([]);
    } finally { tik.mockRestore(); Object.assign(URL, { createObjectURL: url.c, revokeObjectURL: url.r }); }
  }, 60000);

  it('4487 T17: "Çizim ve kontrol planı" sekmesi Dokümanlar ve Kontrol planı içeriğinin ikisini de taşır', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc(`/arkon/hazirlik/${PAKET.id}`);
    const d = await ekran();
    fireEvent.click(within(within(d).getByRole('list', { name: 'Hazırlık adımları' })).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    expect(await within(d).findByText('Paketteki dosyalar', undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).getAllByText('deneme.pdf').length).toBeGreaterThan(0);
    expect(within(d).queryAllByDisplayValue('Ø20').length + within(d).queryAllByText('Ø20').length).toBeGreaterThan(0);
  }, 40000);

  it('kontrol planı olmayan boya işinde uyarı penceresi talaşlı demez; türü söyler (3701)', async () => {
    const boya = { ...PAKET, id: 'tmi-ue-76', no: 'IE-DENEME-76', plan: [], opType: 'boya' };
    sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: boya.id, surum: 1, govde: boya }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    fireEvent.click(await within(d).findByRole('button', { name: 'Terminale gönder' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kontrol planı yok' });
    expect(within(pencere).getByText(/Bu işte \(boya · kaplama\) kontrol noktası yok/)).toBeTruthy();
    expect(within(pencere).queryByText(/talaşlı/)).toBeNull();
    // Test bakışı D3 (T14): "Kontrol planına git" planın bulunduğu "Çizim ve kontrol planı" sekmesini açar.
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kontrol planına git' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kontrol planı yok' })).toBeNull(); });
    expect(adimlar(d).find((x) => x.ad === 'Çizim ve kontrol planı')!.b.getAttribute('aria-current')).toBe('step');
  }, 40000);

  it('3702: boş depo paketi açılınca rotadan dolar ve kayda yazılır; kaynak satırı görünür; elle değişmiş depo paketine dokunulmaz', async () => {
    const oneri = { kaynak: 'ara', mode: 'receive', etiket: 'Rotadan: ara stok (kabul)', items: [{ id: 'rota-1', code: 'ORN-URUN-100', name: 'ORN Flanş', qty: 40, unit: 'adet', loc: '' }] };
    const depo = { ...PAKET, id: 'tmi-ue-74', no: 'IE-DENEME-74', opType: 'depo', st: {}, plan: [], files: [], primary: null, tmi: { emirId: 7, isEmriId: 72, opNo: 10, depoOnerisi: oneri } };
    const el = { ...depo, id: 'tmi-ue-75', no: 'IE-DENEME-75', otoKaynak: { depo: { kaynak: 'el', etiket: oneri.etiket } }, updatedAt: 1 };
    const tesis = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme depo', wc: 'TAL', t: 'depo' }], mcs: [] };
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: depo.id, surum: 1, govde: depo }, { kimlik: el.id, surum: 1, govde: el }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: tesis } }] } });
    const yazim = (kimlik: string) => istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${kimlik}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    await waitFor(() => { expect(yazim(depo.id).length).toBeGreaterThan(0); }, { timeout: 10000 });
    const yazilan = yazim(depo.id).at(-1)!;
    expect(yazilan.st).toMatchObject({ mode: 'receive' });
    expect((yazilan.st as { items: { code: string }[] }).items.map((i) => i.code)).toEqual(['ORN-URUN-100']);
    expect(yazilan.target).toBe(1);
    expect((yazilan as unknown as { otoKaynak: { depo: { kaynak: string } } }).otoKaynak.depo.kaynak).toBe('rota');
    fireEvent.click(within(d).getByRole('button', { name: /Toplama listesi/ }));
    expect(await within(d).findByText('Rotadan: ara stok (kabul)', {}, { timeout: 10000 })).toBeTruthy();
    expect(yazim(el.id)).toEqual([]);
  }, 40000);

  it('1307 b: kontrol planı olmayan talaşlı iş uyarı onayıyla gönderilir; onay yayın geçmişine yazılır, vazgeçince yazma gitmez', async () => {
    // Arkon deposu dosya içinde paylaşılır: önceki testin yayınladığı paketle karışmasın diye ayrı kimlik.
    const planYok = { ...PAKET, id: 'tmi-ue-71', no: 'IE-DENEME-71', plan: [] };
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: planYok.id, surum: 1, govde: planYok }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const yazim = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${planYok.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    expect(await within(d).findByText('Eksik · gönderirken uyarı onayı istenir')).toBeTruthy();
    const gonder = await within(d).findByRole('button', { name: 'Terminale gönder' });
    expect(gonder.hasAttribute('disabled')).toBe(false);

    fireEvent.click(gonder);
    let pencere = await screen.findByRole('dialog', { name: 'Kontrol planı yok' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Kontrol planı yok' })).toBeNull(); });
    expect(yazim(istekler).some((p) => p.status === 'published')).toBe(false);

    fireEvent.click(gonder);
    pencere = await screen.findByRole('dialog', { name: 'Kontrol planı yok' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Uyarıyı onayla ve gönder' }));
    await waitFor(() => { expect(yazim(istekler).some((p) => p.status === 'published')).toBe(true); }, { timeout: 10000 });
    const yayin = yazim(istekler).find((p) => p.status === 'published');
    expect(yayin?.history?.at(-1)).toMatchObject({ v: 1, planYok: true });
  }, 40000);

  // 4471: resim satırı Üretim kuralları'ndan okunur (Gerekçeyle geç = eski eksikle yolu; Durdurur; kurulum Uyarır).
  const resimEtkisi = (etki: 'durdur' | 'sor' | 'gec') => ({ 'GET /arkon/gonderme-kurallari': { etkiler: { 'gonderme-resim': etki } } });
  it('4471: Gerekçeyle geç satırında resimsiz iş "Eksikle gönder…" ile zorunlu gerekçeyle gider; gerekçe ve madde adı geçmişe yazılır', async () => {
    const resimsiz = { ...PAKET, id: 'tmi-ue-4212', no: 'IE-DENEME-4212', files: [], primary: null };
    const istekler = sunucuKur(YONETICI, { ...sunucu([], resimsiz), uclar: resimEtkisi('sor') });
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const eksikle = await within(d).findByRole('button', { name: 'Eksikle gönder…' }, { timeout: 10000 });
    expect(within(d).getByRole('button', { name: 'Terminale gönder' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(eksikle);
    const pencere = await screen.findByRole('dialog', { name: 'Eksikle gönder · IE-DENEME-4212' });
    expect(within(pencere).getByRole('region', { name: 'Aşılacak eksikler' }).textContent).toContain('Teknik resim');
    const gonder = within(pencere).getByRole('button', { name: 'Eksikle gönder' });
    expect(gonder.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(pencere).getByRole('textbox'), { target: { value: '   ' } });
    expect(gonder.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(pencere).getByRole('textbox'), { target: { value: 'ORN resim tezgahta kağıtta' } });
    fireEvent.click(gonder);
    await waitFor(() => { expect(paketYazimi(istekler, resimsiz.id).some((p) => p.status === 'published')).toBe(true); }, { timeout: 10000 });
    expect(paketYazimi(istekler, resimsiz.id).find((p) => p.status === 'published')?.history?.at(-1))
      .toMatchObject({ v: 1, eksikle: { m: ['Teknik resim'], g: 'ORN resim tezgahta kağıtta' } });
  }, 40000);

  it('4471: Durdurur satırında resimsiz işte "Eksikle gönder…" yok, gönder düğmesi kapalı', async () => {
    const resimsiz = { ...PAKET, id: 'tmi-ue-4213', no: 'IE-DENEME-4213', files: [], primary: null };
    sunucuKur(YONETICI, { ...sunucu([], resimsiz), uclar: resimEtkisi('durdur') });
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    await waitFor(() => { expect(within(d).getByRole('button', { name: 'Terminale gönder' }).hasAttribute('disabled')).toBe(true); }, { timeout: 10000 });
    expect(within(d).queryByRole('button', { name: 'Eksikle gönder…' })).toBeNull();
    expect(within(d).getByText(/^Gönderilemez, eksik: Teknik resim/)).toBeTruthy();
  }, 40000);

  it('4471 T17: sunucu bir kaydı reddedince gönderme kuralları yeniden okunur ve ret iletisi görünür', async () => {
    const resimsiz = { ...PAKET, id: 'tmi-ue-4215', no: 'IE-DENEME-4215', files: [], primary: null };
    const istekler = sunucuKur(YONETICI, { ...sunucu([], resimsiz), uclar: resimEtkisi('gec') });
    arkonAc('/arkon/hazirlik');
    await ekran();
    const okuma = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === '/arkon/gonderme-kurallari').length;
    await waitFor(() => { expect(okuma()).toBe(1); }, { timeout: 10000 });
    window.dispatchEvent(new CustomEvent(KAYIT_REDDI_OLAYI, { detail: { msg: 'Gönderilemez, eksik: Teknik resim' } }));
    await waitFor(() => { expect(okuma()).toBe(2); }, { timeout: 10000 });
    expect(await screen.findByText(/Gönderilemez, eksik: Teknik resim/, undefined, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('4471: kurulum Uyarır satırında resimsiz iş gerekçesiz gider; eksikle satırı yazılmaz (iz sunucudan)', async () => {
    const resimsiz = { ...PAKET, id: 'tmi-ue-4214', no: 'IE-DENEME-4214', files: [], primary: null, plan: [{ id: 1, nom: '10', tol: '', min: 9.9, max: 10.1, tool: '', freq: 'İlk parça', kmBalon: 3 }] };
    const istekler = sunucuKur(YONETICI, sunucu([], resimsiz));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const gonder = await within(d).findByRole('button', { name: 'Terminale gönder' });
    // 4471 Test G2: Uyarır satırı eksikken gönder düğmesinin altında gidecek eksik adıyla söylenir; düğme açıktır
    const not = await within(d).findByText(/^Uyarıyla gider, eksik: Teknik resim/, undefined, { timeout: 10000 });
    expect(not.closest('[data-ton]')?.getAttribute('data-ton')).toBe('uyari');
    expect(within(d).queryByText(/^Gönderilemez, eksik/)).toBeNull();
    expect(gonder.hasAttribute('disabled')).toBe(false);
    fireEvent.click(gonder);
    await waitFor(() => { expect(paketYazimi(istekler, resimsiz.id).some((p) => p.status === 'published')).toBe(true); }, { timeout: 10000 });
    expect(paketYazimi(istekler, resimsiz.id).find((p) => p.status === 'published')?.history?.at(-1)).not.toHaveProperty('eksikle');
  }, 40000);

  it('1307 b: kontrol planı olan işte uyarı sorulmaz ve geçmişe planYok yazılmaz', async () => {
    const planli = { ...PAKET, id: 'tmi-ue-72', no: 'IE-DENEME-72' };
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: planli.id, surum: 1, govde: planli }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const yazim = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${planli.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    fireEvent.click(await within(d).findByRole('button', { name: 'Terminale gönder' }));
    await waitFor(() => { expect(yazim(istekler).some((p) => p.status === 'published')).toBe(true); }, { timeout: 10000 });
    expect(screen.queryByRole('dialog', { name: 'Kontrol planı yok' })).toBeNull();
    expect(yazim(istekler).find((p) => p.status === 'published')?.history?.at(-1)).not.toHaveProperty('planYok');
  }, 40000);

  it('"Operatör gözüyle" sayfanın üstünde pencerede açılır, adres değişmez; pencere açıkken yazma CORE\'a gitmez', async () => {
    const istekler = sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Operatör gözüyle/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Operatör gözüyle önizleme' }, { timeout: 10000 });
    expect(within(pencere).getByText(/IST-1 ekranı · kayıt yapılmaz/)).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/arkon/hazirlik');
    const once = yazmalar(istekler, [PAKET.id]).length;
    await new Promise((r) => { setTimeout(r, 300); });
    expect(yazmalar(istekler, [PAKET.id]).length).toBe(once);
    fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Operatör gözüyle önizleme' })).toBeNull(); });
  }, 40000);

  it('üst bant yok; Operatör ekranı kısayolu iş paketleri başlığında, bağlıyken bağlantı rozeti çizilmez; Çizim stüdyosu Ayarlar\'dadır (3815)', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik');
    await ekran();
    expect(document.querySelector('.tc-ay2 .tc-ay-bant')).toBeNull();
    expect(screen.queryByRole('button', { name: /Klasör/ })).toBeNull();
    expect(screen.queryByRole('status', { name: /Sunucuya bağlı/ })).toBeNull();
    const baslik = screen.getByRole('complementary', { name: 'İş paketleri' });
    expect(within(baslik).getByRole('button', { name: 'Operatör ekranı' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Çizim stüdyosu/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Operatör ekranı' }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/uretim-terminali'); });
  }, 40000);

  it('alan değişikliği yarım saniye sonra pakete yazılır; hazır uyarı kural olarak eklenir', async () => {
    const P = kopya('tmi-ue-32', 'IE-DENEME-32');
    const istekler = sunucuKur(YONETICI, sunucu([], P));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.change(within(d).getByPlaceholderText('S355J2'), { target: { value: 'Deneme çelik' } });
    await waitFor(() => { expect(paketYazimi(istekler, P.id).some((p) => p.material === 'Deneme çelik' && p.dirty)).toBe(true); }, { timeout: 10000 });
    fireEvent.click(within(d).getByRole('button', { name: /Kurallar/ }));
    fireEvent.click(await within(d).findByRole('button', { name: /Koruyucu gözlük/ }));
    await waitFor(() => {
      expect(paketYazimi(istekler, P.id).some((p) => (p.rules as { warns?: { t: string }[] } | undefined)?.warns?.some((w) => w.t.startsWith('Koruyucu gözlük')))).toBe(true);
    }, { timeout: 10000 });
  }, 40000);

  it('düzenleme ve yayın yetkisi olmayan kişi yalnız görür: yazma düğmeleri yok, alanlar kilitli, yazma gitmez (reddedilen)', async () => {
    const istekler = sunucuKur(HAZIRLIKCI, sunucu([{ kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }]));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(await within(d).findByText(/düzenleme yetkin yok/)).toBeTruthy();
    expect(within(d).getByPlaceholderText('S355J2').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Yeni paket' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Paket dosyası uygula' })).toBeNull();
    // Gönderme yetkisi yoksa başlıkta Terminale gönder kısayolu yok; Gönderim sekmesi okunur.
    expect(within(d).queryByRole('button', { name: /Terminale gönder/ })).toBeNull();
    fireEvent.click(within(within(d).getByRole('list', { name: 'Hazırlık adımları' })).getByRole('button', { name: /Gönderim/ }));
    await within(d).findByText('Gönderim öncesi kontrol');
    expect(within(d).queryByRole('button', { name: 'Terminale gönder' })).toBeNull();
    expect(within(d).queryByRole('button', { name: /Paketi sil/ })).toBeNull();
    expect(within(d).queryByRole('button', { name: /geri çek/ })).toBeNull();
    expect(within(d).getByRole('button', { name: /Önizle/ })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 700));
    expect(yazmalar(istekler, [PAKET.id])).toEqual([]);
  }, 40000);

  it('Kontrol planı sekmesinde teknik resim açılır (yer tutucu yok)', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    expect(await within(d).findByRole('toolbar', { name: 'Teknik resim araçları' }, { timeout: 10000 })).toBeTruthy();
    expect(within(d).queryByText('Bu bölüm hazırlanıyor')).toBeNull();
  }, 40000);

  it('Çizim Merkezi seçicisi yayındaki belgeyi listeler; seçilen dosya pakete eklenir', async () => {
    const P = kopya('tmi-ue-33', 'IE-DENEME-33');
    const istekler = sunucuKur(YONETICI, sunucu([], P));
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    const pencere = await merkezAc(await ekran());
    fireEvent.click(await within(pencere).findByRole('button', { name: /Deneme flans/ }, { timeout: 10000 }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === MERKEZ_EKLE)).toBe(true); }, { timeout: 10000 });
    await waitFor(() => {
      expect(paketYazimi(istekler, P.id).some((p) => p.primary === 'deneme-b.pdf' && p.files.some((x) => x.merkez === 3) && p.plan.length === 0)).toBe(true);
    }, { timeout: 10000 });
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: "Çizim Merkezi'nden ekle" })).toBeNull(); });
  }, 40000);

  it('merkezden gelen dosyada yeni revizyon rozeti çıkar; Güncelle dosyayı yeniden alır', async () => {
    const MERKEZLI = { ...kopya('tmi-ue-34', 'IE-DENEME-34'), files: [{ kind: 'pdf', name: 'deneme-a.pdf', size: 3, merkez: 3, merkezOzet: 'c'.repeat(64) }], primary: 'deneme-a.pdf' };
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: MERKEZLI.id, surum: 1, govde: MERKEZLI }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    expect(await within(d).findByText('Yeni revizyon var', undefined, { timeout: 10000 })).toBeTruthy();
    // 1 KB altı dosya bayt olarak yazılır ("0 KB" değil).
    expect(within(d).getByText('3 B')).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: /Güncelle/ }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === MERKEZ_EKLE)).toBe(true); }, { timeout: 10000 });
    await waitFor(() => { expect(paketYazimi(istekler, MERKEZLI.id).some((p) => p.primary === 'deneme-b.pdf' && p.files.length === 1)).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('düzenleme yetkisi olmayan kişi Çizim Merkezi\'nden dosya alamaz: kopyalama ve paket yazımı gitmez (reddedilen)', async () => {
    const istekler = sunucuKur(HAZIRLIKCI, sunucu([{ kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }]));
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    const pencere = await merkezAc(await ekran());
    fireEvent.click(await within(pencere).findByRole('button', { name: /Deneme flans/ }, { timeout: 10000 }));
    await new Promise((r) => setTimeout(r, 700));
    expect(istekler.some((i) => i.yol === MERKEZ_EKLE)).toBe(false);
    expect(yazmalar(istekler, [PAKET.id])).toEqual([]);
  }, 40000);

  // Karar 732 a: dosyasız TMI taslağı açılınca malzemenin yayındaki çizimi kendiliğinden gelir; yetkisi olmayan için gitmez.
  const TMI_TASLAGI = { ...PAKET, id: 'tmi-ue-8', no: 'IE-DENEME-2', from: 'tmi', files: [], primary: null, plan: [], malzemeCizimleri: [{ belgeId: 3, ad: 'Deneme flans', tip: 'pdf' }] };
  const tmiSunucusu = (ek: { kimlik: string; surum: number; govde: unknown }[] = [], paket: { id: string } = TMI_TASLAGI) => ({
    belgeler: { pkgs: [{ kimlik: paket.id, surum: 1, govde: paket }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...ek] },
  });
  it('dosyasız CORE taslağı açılınca malzemenin Çizim Merkezi belgesi bir kez pakete gelir; öneri pakete yazılmaz', async () => {
    const istekler = sunucuKur(YONETICI, tmiSunucusu());
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    await ekran();
    await waitFor(() => {
      const yazilan = istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${TMI_TASLAGI.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
      expect(yazilan.some((p) => p.primary === 'deneme-b.pdf' && p.files.some((x) => x.merkez === 3) && p.malzemeCizimleri === undefined)).toBe(true);
    }, { timeout: 10000 });
    expect(istekler.filter((i) => i.yol === MERKEZ_EKLE).length).toBe(1);
  }, 40000);

  // 4488: kendiliğinden gelen büyük dosya pakete yazıldıktan sonra liste paketi baytla değil işaretle taşır (sunucudan okunmuş gibi).
  // Baytlı kopya listede kalınca ortak tablo onu gezip sekmeyi çökertiyordu. Dosya sentetiktir ve belgenin içinde giden dosya
  // sınırının (16 KB) üstündedir; sunucu dosyayı zaten tuttuğunu söyler.
  it('4488: kendiliğinden gelen büyük dosya yazıldıktan sonra paket listesinde dosya baytı yok', async () => {
    // Dosya önbelleği özetle tutulur: öteki testlerin küçük dosyasıyla karışmasın diye belge ve özet bu teste özgüdür.
    const BELGE = { ...MERKEZ_BELGESI, id: 5, dosyaAdi: 'deneme-c.pdf', ozet: 'c'.repeat(64) };
    const P = { ...TMI_TASLAGI, id: 'tmi-ue-88', no: 'IE-DENEME-88', malzemeCizimleri: [{ belgeId: BELGE.id, ad: BELGE.ad, tip: 'pdf' }] };
    const istekler = sunucuKur(YONETICI, { ...tmiSunucusu([], P), uclar: { 'POST /arkon/dosyalar/eksikler': { eksikler: [] } } });
    const buyuk = new Uint8Array(200_000).map((_, i) => i % 251);
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      if (yol === '/arkon/cizim-merkezi/belgeler') return jsonCevap({ belgeler: [BELGE] });
      if (yol === `/arkon/cizim-merkezi/belgeler/${BELGE.id}/ekle`) return jsonCevap({ ozet: BELGE.ozet, boyut: buyuk.length, kayit: { kind: 'pdf', name: BELGE.dosyaAdi, merkez: BELGE.id, merkezOzet: BELGE.ozet } });
      if (yol === `/arkon/dosyalar/${BELGE.ozet}`) return new Response(buyuk.slice(), { status: 200 });
      return asil(adres, ayar);
    }));
    arkonAc('/arkon/hazirlik');
    await ekran();
    await waitFor(() => { expect(paketYazimi(istekler, P.id).some((p) => p.files.some((x) => x.merkez === BELGE.id))).toBe(true); }, { timeout: 10000 });
    const depo = await depoModulu();
    await waitFor(async () => {
      const liste = (await depo.DB.all('pkgs')) as Pkg[];
      const dosya = liste.find((x) => x.id === P.id)?.files[0];
      expect(dosya?.bytes).toEqual(expect.objectContaining({ n: buyuk.length }));
    }, { timeout: 10000 });
    const liste = (await depo.DB.all('pkgs')) as Pkg[];
    expect(liste.flatMap((x) => x.files).some((f) => ArrayBuffer.isView(f.bytes))).toBe(false);
  }, 40000);

  it('sunucunun Kalite Merkezi\'nden kurduğu plan, Çizim Merkezi dosyası gelince silinmez (3701)', async () => {
    const SUNUCU_DOLU = { ...TMI_TASLAGI, id: 'tmi-ue-17', plan: [{ id: 1, kmBalon: 11, nom: 'Ø10', min: 9.95, max: 10.05, gauge: false, freq: 'İlk parça', crit: false, x: 0, y: 0 }], kmResim: { id: 12, surum: 4 } };
    const istekler = sunucuKur(YONETICI, { belgeler: { pkgs: [{ kimlik: SUNUCU_DOLU.id, surum: 1, govde: SUNUCU_DOLU }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    await ekran();
    await waitFor(() => {
      const yazilan = istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${SUNUCU_DOLU.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
      expect(yazilan.some((p) => p.primary === 'deneme-b.pdf' && p.plan.length === 1 && (p.kmResim as { id?: number } | null | undefined)?.id === 12)).toBe(true);
    }, { timeout: 10000 });
  }, 40000);

  // 789, 795 a: TMI emrinin paketinde resim ve balonlar Kalite Merkezi'nden salt okunur gelir; plan maddesi balon kimliğini taşır.
  // Resim, balon ve ölçüler uydurmadır.
  const KM_PAKETI = { ...PAKET, id: 'tmi-ue-9', no: 'IE-DENEME-3', from: 'tmi', malzemeNo: 901, plan: [], files: [], primary: null };
  const KM_BALONU = {
    id: 55, no: 1, nominal: 'Ø30', tolerans: '±0.05', alt: '29.95', ust: '30.05', alet: 'Mikrometre', siklik: null, kritik: true, yontem: 'elle',
    olcuAletiGerekir: false, tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, surum: 1,
  };
  const KM_RESMI = {
    id: 12, malzemeNo: 901, tur: 'resim', merkezBelgeId: 3, ozet: 'd'.repeat(64), ad: 'Deneme flans', revizyon: 'B', aktif: true, surum: 4,
    eklendi: '2026-01-01T00:00:00Z', balonlar: [KM_BALONU],
  };
  const kmSunucusu = () => ({ belgeler: { pkgs: [{ kimlik: KM_PAKETI.id, surum: 1, govde: KM_PAKETI }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
  function kmKur(resimler: unknown[], numunePlanlari: unknown[] = []) {
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      if (/^\/kalite-merkezi\/studyo\/parcalar\/(901|905|906|907)$/.test(yol)) return jsonCevap({ resimler, numunePlanlari });
      return asil(adres, ayar);
    }));
  }
  // Kalite Merkezi'ni okuyabilen roller (yönetici bütün işlemleri taşır; hazırlıkta kalite ve CAM).
  const kmOkur = (d: Deneme): Deneme => ({ ...d, kullanici: { ...d.kullanici, islemler: [...d.kullanici.islemler, 'kalite-merkezi.oku'] } });
  const kmPaketYazimiKimlik = (l: Istek[], id: string) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
  const kmPaketYazimi = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${KM_PAKETI.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);

  it('CORE taslak paketinde Kalite Merkezi resmi ve balonları kendiliğinden gelir, kimlikleriyle; plan salt okunur', async () => {
    const istekler = sunucuKur(kmOkur(YONETICI), kmSunucusu());
    merkezKur(istekler);
    kmKur([KM_RESMI, { ...KM_RESMI, id: 13, ad: 'Kaldırılmış resim', aktif: false }]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    const km = await within(d).findByRole('region', { name: 'Kalite Merkezi’nden' }, { timeout: 10000 });
    expect(await within(km).findByText('Deneme flans', undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(km).queryByText('Kaldırılmış resim')).toBeNull();
    expect(within(d).queryByRole('region', { name: 'Çizim stüdyosundan' })).toBeNull();
    // 3687: taslak paket Kalite Merkezi'nin balonlu resmiyle kendiliğinden kurulur; elle "Pakete al" gerekmez.
    expect(within(km).queryByRole('button', { name: /Pakete al/ })).toBeNull();
    await waitFor(() => {
      const p = kmPaketYazimi(istekler).at(-1);
      expect(p?.primary).toBe('deneme-b.pdf');
      expect(p?.kmResim).toEqual({ id: 12, surum: 4 });
      expect(p?.plan).toMatchObject([{ id: 1, nom: 'Ø30', min: 29.95, max: 30.05, crit: true, m: 'man', kmBalon: 55 }]);
    }, { timeout: 10000 });
    expect(await within(km).findByText('Pakette', undefined, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    expect(await within(d).findByText(/Balonlar Kalite Merkezi’nde düzenlenir/, undefined, { timeout: 10000 })).toBeTruthy();
    expect((within(d).getByRole('button', { name: 'Ø30 sil' }) as HTMLButtonElement).disabled).toBe(true);
  }, 40000);

  it('taslakta elle girilmiş plan kalemi varsa Kalite Merkezi planı kendiliğinden alınmaz; Pakete al ile elle alınır (3687)', async () => {
    const DOLU = { ...KM_PAKETI, id: 'tmi-ue-13', no: 'IE-DENEME-7', plan: PAKET.plan };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: DOLU.id, surum: 1, govde: DOLU }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    const km = await within(d).findByRole('region', { name: 'Kalite Merkezi’nden' }, { timeout: 10000 });
    expect(await within(km).findByRole('button', { name: /Pakete al/ }, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${DOLU.id}/yaz`)).toEqual([]);
  }, 40000);

  it('yayındaki boş CORE paketine kendiliğinden yazılmaz; yalnız "Kalite Merkezi\'nden al" önerilir ve elle alınca yazılır (3701)', async () => {
    const YAYINDA = { ...KM_PAKETI, id: 'tmi-ue-12', no: 'IE-DENEME-6', status: 'published', version: 1, dirty: false, history: [] };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: YAYINDA.id, surum: 1, govde: YAYINDA }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(await within(d).findByText('Kalite Merkezi’nde bu parçanın resmi hazır', undefined, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1000));
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${YAYINDA.id}/yaz`)).toEqual([]);
    fireEvent.click(within(d).getByRole('button', { name: 'Kalite Merkezi’nden al' }));
    await waitFor(() => {
      const p = (istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${YAYINDA.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde)).at(-1);
      expect(p?.kmResim).toEqual({ id: 12, surum: 4 });
      expect(p?.otoKaynak?.plan?.etiket).toMatch(/^Elle alındı/);
    }, { timeout: 10000 });
  }, 40000);

  it('elle eklenmiş PDF dosyası olan taslakta resim kendiliğinden değişmez; öneri çıkar (3701)', async () => {
    const ELLE = { ...KM_PAKETI, id: 'tmi-ue-16', no: 'IE-DENEME-10', files: PAKET.files, primary: PAKET.primary };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: ELLE.id, surum: 1, govde: ELLE }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(await within(d).findByText('Kalite Merkezi’nde bu parçanın resmi hazır', undefined, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1000));
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${ELLE.id}/yaz`)).toEqual([]);
    // Elle alınca elle eklenen dosya paketten çıkmaz; Kalite Merkezi resmi yanına eklenir, ana resim elle konan kalır.
    fireEvent.click(within(d).getByRole('button', { name: 'Kalite Merkezi’nden al' }));
    await waitFor(() => {
      const p = (istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${ELLE.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde)).at(-1);
      expect(p?.files.map((f) => f.name)).toEqual(['deneme.pdf', 'deneme-b.pdf']);
      expect(p?.primary).toBe('deneme.pdf');
      expect(p?.kmResim).toEqual({ id: 12, surum: 4 });
    }, { timeout: 10000 });
  }, 40000);

  it('balonlu birden çok etkin resim varsa plan kendiliğinden alınmaz; paket başında resim seçin uyarısı çıkar ve seçince kapanır (3701)', async () => {
    const SEC = { ...KM_PAKETI, id: 'tmi-ue-14', no: 'IE-DENEME-8' };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: SEC.id, surum: 1, govde: SEC }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI, { ...KM_RESMI, id: 13, ad: 'Deneme kesit' }]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(await within(d).findByText('Kontrol planı için resim seçin', undefined, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${SEC.id}/yaz`)).toEqual([]);
    fireEvent.click(within(d).getByRole('button', { name: /Resimleri göster/ }));
    const km = await within(d).findByRole('region', { name: 'Kalite Merkezi’nden' }, { timeout: 10000 });
    fireEvent.click((await within(km).findAllByRole('button', { name: /Pakete al/ }, { timeout: 10000 }))[1]!);
    await waitFor(() => expect(within(d).queryByText('Kontrol planı için resim seçin')).toBeNull(), { timeout: 10000 });
    await waitFor(() => expect(kmPaketYazimiKimlik(istekler, SEC.id).at(-1)?.kmResim).toEqual({ id: 13, surum: 4 }), { timeout: 10000 });
  }, 40000);

  it('resmi ya da balonu olmayan parçada paket boş kalır ve nedeni paket başında yazar (3701)', async () => {
    const BOS = { ...KM_PAKETI, id: 'tmi-ue-15', no: 'IE-DENEME-9' };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: BOS.id, surum: 1, govde: BOS }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    kmKur([{ ...KM_RESMI, balonlar: [] }]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    expect(await within(d).findByText(/hiçbirinde balon yok/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${BOS.id}/yaz`)).toEqual([]);
  }, 40000);

  it('Kalite Merkezi resmi değişince "Yeni revizyon var" gösterir; düzenleme yetkisi olmayan alamaz (reddedilen)', async () => {
    // Önceki denemenin cihazda kalan paketiyle karışmasın diye ayrı kimlik.
    const BAGLI = { ...KM_PAKETI, id: 'tmi-ue-10', no: 'IE-DENEME-4', kmResim: { id: 12, surum: 3 } };
    const istekler = sunucuKur(kmOkur(HAZIRLIKCI), {
      belgeler: { pkgs: [{ kimlik: BAGLI.id, surum: 1, govde: BAGLI }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }] },
    });
    merkezKur(istekler);
    kmKur([KM_RESMI]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    const km = await within(d).findByRole('region', { name: 'Kalite Merkezi’nden' }, { timeout: 10000 });
    expect(await within(km).findByText('Yeni revizyon var', undefined, { timeout: 10000 })).toBeTruthy();
    // 3688 d4: yetkisizde ana resim uyarısı çizilmez (seçim de kapalı).
    expect(within(d).queryByText(/kontrol planı sıfırlanır/)).toBeNull();
    expect(within(km).queryByRole('button', { name: /Güncelle|Pakete al/ })).toBeNull();
    expect(yazmalar(istekler, [BAGLI.id])).toEqual([]);
  }, 40000);

  // 3895 a (dar yol): Kalite Merkezi okuma işlemi olmayan hazırlıkçı da parçanın planını okur; Kalite Merkezi'nin geri kalanı istenmez.
  it('Kalite Merkezi okuma işlemi olmayan hazırlıkçı parçanın planını ister; yetkisizlik yazılmaz, başka Kalite Merkezi okuması yok', async () => {
    const OKUMAYAN = { ...KM_PAKETI, id: 'tmi-ue-11', no: 'IE-DENEME-5' };
    sunucuKur(HAZIRLIKCI, { belgeler: { pkgs: [{ kimlik: OKUMAYAN.id, surum: 1, govde: OKUMAYAN }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    const km: string[] = [];
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const yol = new URL(adres, 'http://tmi.yerel').pathname.replace(/^\/api/, '');
      if (yol.startsWith('/kalite-merkezi/')) km.push(yol);
      return asil(adres, ayar);
    }));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    const bolum = await within(d).findByRole('region', { name: 'Kalite Merkezi’nden' }, { timeout: 10000 });
    await waitFor(() => { expect(km).toContain('/kalite-merkezi/studyo/parcalar/901'); }, { timeout: 10000 });
    expect(within(bolum).queryByText('Kalite Merkezi’ni okuma yetkin yok.')).toBeNull();
    expect(km.every((y) => y.startsWith('/kalite-merkezi/studyo/parcalar/'))).toBe(true);
  }, 40000);

  // 3689: numune planının sahibi Kalite Merkezi; taslak pakete kendiliğinden gelir, Numune sekmesi salt okunur, plan yoksa Kalite Merkezi'ne bağlanır.
  const KM_NUMUNE = { opNo: 20, surum: 2, kurallar: [{ kimlik: 'k1', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] };
  // Parça sorgusu testler arasında önbellekte kalır; bu iki test kendi malzeme numarasını (905, 906) kullanır.
  it('taslak pakete Kalite Merkezi numune planı gelir; Numune sekmesi salt okunur (3689)', async () => {
    const P = { ...KM_PAKETI, id: 'tmi-ue-21', no: 'IE-DENEME-21', malzemeNo: 905, tmi: { emirId: 21, isEmriId: 210, opNo: 20 } };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: P.id, surum: 1, govde: P }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI], [KM_NUMUNE]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    await waitFor(() => {
      const p = istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${P.id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde).at(-1);
      expect(p?.kmNumune).toEqual({ surum: 2 });
      expect(p?.kmResim).toEqual({ id: 12, surum: 4 });
      expect(p?.samp).toMatchObject([{ id: 'k1', when: 'first', who: ['q'], items: 'all', gate: true }]);
    }, { timeout: 15000 });
    fireEvent.click(within(d).getByRole('button', { name: /Numune$/ }));
    expect(await within(d).findByText(/Numune planı Kalite Merkezi’nden geldi/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).queryByRole('button', { name: /Sıraya ekle/ })).toBeNull();
    expect(within(d).queryByRole('button', { name: /Numune kuralı ekle/ })).toBeNull();
    expect(within(d).queryByRole('button', { name: 'Kuralı sil' })).toBeNull();
    // Risk S1: kuralın bütün alanları kapalı; değişirse paket Kalite Merkezi'nden ayrışırdı.
    const kural = within(d).getByRole('region', { name: '1. numune kuralı' });
    const alanlar = Array.from(kural.querySelectorAll<HTMLElement>('button, input, select, textarea'));
    expect(alanlar.length).toBeGreaterThan(0);
    expect(alanlar.every((a) => (a as HTMLButtonElement).disabled || a.closest('fieldset[disabled]') !== null)).toBe(true);
    expect(kural.querySelector('fieldset')?.disabled).toBe(true);
  }, 40000);

  it('Kalite Merkezi\'nde numune planı yoksa Numune sekmesi bunu söyler ve oraya bağlar (3689)', async () => {
    const P = { ...KM_PAKETI, id: 'tmi-ue-22', no: 'IE-DENEME-22', malzemeNo: 906, tmi: { emirId: 22, isEmriId: 220, opNo: 20 } };
    const istekler = sunucuKur(kmOkur(YONETICI), { belgeler: { pkgs: [{ kimlik: P.id, surum: 1, govde: P }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] } });
    merkezKur(istekler);
    kmKur([KM_RESMI], []);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Numune$/ }));
    expect(await within(d).findByText(/numune planı tanımlı değil/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).getByRole('link', { name: /Kalite Merkezi’nde aç/ }).getAttribute('href')).toBe('/kalite-merkezi/resimler?parca=906');
    expect(within(d).queryByRole('button', { name: /Numune kuralı ekle/ })).toBeNull();
  }, 40000);

  it('düzenleme yetkisi olmayan kişide numune planı kendiliğinden alınmaz ve Güncelle çıkmaz (reddedilen, 3689)', async () => {
    const P = { ...KM_PAKETI, id: 'tmi-ue-23', no: 'IE-DENEME-23', malzemeNo: 907, kmResim: { id: 12, surum: 4 }, tmi: { emirId: 23, isEmriId: 230, opNo: 20 } };
    const istekler = sunucuKur(kmOkur(HAZIRLIKCI), {
      belgeler: { pkgs: [{ kimlik: P.id, surum: 1, govde: P }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }] },
    });
    merkezKur(istekler);
    kmKur([KM_RESMI], [KM_NUMUNE]);
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Numune$/ }));
    expect(await within(d).findByText(/Numune planı Kalite Merkezi’nde hazır; pakete alınmadı/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(d).queryByRole('button', { name: /Pakete al|Güncelle/ })).toBeNull();
    expect(istekler.filter((i) => i.yol === `/arkon/belgeler/pkgs/${P.id}/yaz`)).toEqual([]);
  }, 40000);

  it('3688 d4: Dokümanlar iki kartta; pakettekiler ve ana resim birinde, Çizim Merkezi ve format rehberi (katlı, tam) ötekinde', async () => {
    sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    const paket = await within(d).findByRole('region', { name: 'Paketteki dosyalar' }, { timeout: 10000 });
    expect(within(paket).getByRole('group', { name: 'Teknik resim' }).textContent).toContain('deneme.pdf');
    expect(within(paket).getByRole('group', { name: 'Teknik resim' }).textContent).toContain('Ana resim');
    expect(within(paket).getByRole('group', { name: '3B model' }).textContent).not.toContain('Ana resim');
    expect(within(paket).getByText(/kontrol planı sıfırlanır/)).toBeTruthy();
    const kaynak = within(d).getByRole('region', { name: 'Kaynaktan ekle' });
    expect(within(kaynak).getByRole('button', { name: /Çizim Merkezi’nden ekle/ })).toBeTruthy();
    const rehber = within(kaynak).getByText(/Hangi 3B format/).closest('details');
    expect(rehber?.open).toBe(false);
    expect(rehber?.textContent).toContain('IGES');
    expect(rehber?.textContent).toContain('SLDPRT, IPT, CATPart');
    expect(within(d).queryByRole('region', { name: 'Hangi 3B format?' })).toBeNull();
  }, 40000);

  it('malzemesi olmayan eski pakette Kalite Merkezi okunmaz ve plan düzenlenir', async () => {
    const istekler = sunucuKur(YONETICI, sunucu());
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    await within(d).findByRole('group', { name: 'Teknik resim' }, { timeout: 10000 });
    expect(within(d).queryByRole('region', { name: 'Kalite Merkezi’nden' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/kalite-merkezi/'))).toBe(false);
    fireEvent.click(within(d).getByRole('button', { name: /Çizim ve kontrol planı/ }));
    expect((await within(d).findByRole('button', { name: 'Ø20 sil' }, { timeout: 10000 }) as HTMLButtonElement).disabled).toBe(false);
  }, 40000);

  it('düzenleme yetkisi olmayan kişide malzeme çizimi kendiliğinden alınmaz (reddedilen)', async () => {
    const KENDI = { ...TMI_TASLAGI, id: 'tmi-ue-18', no: 'IE-DENEME-18' };
    const istekler = sunucuKur(HAZIRLIKCI, tmiSunucusu([{ kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }], KENDI));
    merkezKur(istekler);
    arkonAc('/arkon/hazirlik');
    await ekran();
    await new Promise((r) => setTimeout(r, 700));
    expect(istekler.some((i) => i.yol === MERKEZ_EKLE)).toBe(false);
    expect(yazmalar(istekler, [KENDI.id])).toEqual([]);
  }, 40000);

  it('silme iki basış ister; silinen paket duyurulur', async () => {
    const istekler = sunucuKur(YONETICI, sunucu([], kopya('tmi-ue-35', 'IE-DENEME-35')));
    arkonAc('/arkon/hazirlik');
    const d = await ekran();
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    fireEvent.click(await within(d).findByRole('button', { name: 'Paketi sil' }));
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol.includes('/sil'))).toBe(false);
    fireEvent.click(within(d).getByRole('button', { name: /Emin misin/ }));
    await waitFor(() => { expect(ileti(istekler, 'pkg-removed')).toBe(true); }, { timeout: 10000 });
  }, 40000);
  // 2227: hazırlık matrisi Üretim Hazırlık listesinde. Kaynak emir ayrıntısındaki uçtur, tek okumada bütün emirler; yazma yoktur.
  it('2227: listede eksik madde çipi, Yayınla sekmesinde iş emrinin hazırlık satırları', async () => {
    const isPaketi = { ...PAKET, id: 'tmi-ie-730', no: 'IE-DENEME-73', tmi: { emirId: 73, isEmriId: 730, opNo: 20 } };
    const biten = { ...PAKET, id: 'tmi-ie-740', no: 'IE-DENEME-74', tmi: { emirId: 74, isEmriId: 740, opNo: 10, bitti: true } };
    const istekler = sunucuKur(YONETICI, {
      belgeler: { pkgs: [isPaketi, biten].map((g) => ({ kimlik: g.id, surum: 1, govde: g })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
    });
    const asil = globalThis.fetch;
    const sorulan: string[] = [];
    const madde = (m: string, durum: string, isEmriDuzeyi: boolean) => ({ madde: m, durum, muafTutulur: m === 'cnc', isEmriDuzeyi });
    vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
      const url = new URL(adres, 'http://tmi.yerel');
      if (url.pathname.replace(/^\/api/, '') !== '/adimli-emirler/hazirlik-ozeti') return asil(adres, ayar);
      sorulan.push(url.searchParams.get('emirler') ?? '');
      return jsonCevap({ emirler: [{ emirId: 73, hazirlik: {
        maddeler: [madde('cnc', 'tamam', true), madde('cizim', 'eksik', false), madde('rota', 'eksik', false), madde('malzeme', 'tamam', true), madde('takim-omru', 'gerekmez', true), madde('makine', 'tamam', true)],
        muafiyetler: [],
        isEmirleri: [{ isEmriId: 730, opNo: 20, ad: 'Tornalama', bitti: false, maddeler: [
          { madde: 'cnc', durum: 'tamam' }, { madde: 'malzeme', durum: 'tamam' }, { madde: 'takim-omru', durum: 'gerekmez' }, { madde: 'makine', durum: 'tamam' }] }],
      } }] });
    }));
    // 4487: madde sütunları varsayılanda gizli; kullanıcı Çizim rev sütununu açmış.
    window.localStorage.setItem('tmi.hazirlik.gizli-sutunlar.2', JSON.stringify(['planBas', 'fason', 'takim', 'aparat', 'olcu']));
    arkonAc('/arkon/hazirlik');
    const liste = await screen.findByRole('complementary', { name: 'İş paketleri' }, { timeout: 10000 });
    // 3816: emir satırı en kötü hâli söyler; operasyon satırı da (4487: operasyonlar açık gelir).
    expect(await within(liste).findByRole('button', { name: /^IE-DENEME-73 Çizim rev: Çizim revizyonu eksik/ }, { timeout: 10000 })).toBeTruthy();
    expect(within(liste).getByRole('button', { name: /^IE-DENEME-73 Op 20 Çizim rev: Çizim revizyonu eksik/ })).toBeTruthy();
    expect(sorulan).toEqual(['73']);
    const d = await ekran();
    fireEvent.click(within(liste).getAllByRole('row').find((r) => (r.getAttribute('data-satir') ?? '').startsWith('p:'))!);
    fireEvent.click(within(d).getByRole('button', { name: /Terminale gönder/ }));
    const hz = await within(d).findByRole('region', { name: 'Hazırlık' }, { timeout: 10000 });
    expect(within(hz).getByText('Çizim revizyonu')).toBeTruthy();
    expect(within(hz).getAllByText('emir geneli').length).toBe(2);
    expect(yazmalar(istekler, [isPaketi.id, biten.id]).filter((i) => i.yol.startsWith('/adimli-emirler'))).toEqual([]);
  }, 40000);
});

const sahteApi = (paket: Partial<Pkg>, is: Partial<Order> = {}) => {
  const yapilan: { etiket: string; sonuc: Partial<Order> }[] = [];
  const o = { no: 'IE', part: '', op: '', due: '', state: 'running', target: 10, good: 0, scrap: 0, cycle: 0, sr: {}, ...is } as Order;
  const api: PanelArayuzu = {
    is: o, paket: paket as Pkg, ayar: istasyonAyari(paket as Pkg), kayit: (o.sr || {}) as PanelArayuzu['kayit'],
    yap: (etiket, _s, _t, f) => { yapilan.push({ etiket, sonuc: f(o) }); }, sessiz: (f) => { yapilan.push({ etiket: '', sonuc: f(o) }); }, sunucuSaydi: (f) => { yapilan.push({ etiket: '', sonuc: f(o) }); },
    soyle: (m) => { yapilan.push({ etiket: m, sonuc: {} }); }, sonIleti: () => {}, okut: () => {},
  };
  return { api, yapilan };
};

describe('A2 istasyon panelleri', () => {
  it('depo: okutulan kod bir artırır, listede olmayan kod uyarır', () => {
    const { api, yapilan } = sahteApi({ opType: 'depo', st: { mode: 'pick', items: [{ id: 'a', code: 'KOD-1', name: 'Bir', qty: 2, unit: 'adet', loc: 'A-1' }] } });
    render(<BildirimSaglayici><DepoPaneli api={api} /></BildirimSaglayici>);
    const kod = screen.getByRole('textbox', { name: 'Kod' });
    fireEvent.change(kod, { target: { value: 'kod-1' } });
    fireEvent.submit(kod.closest('form')!);
    expect(yapilan[0]?.etiket).toBe('KOD-1 · 1/2 adet');
    expect(yapilan[0]?.sonuc).toEqual({ sr: { picked: { a: 1 } }, good: 0 });
    fireEvent.change(kod, { target: { value: 'YOK-9' } });
    fireEvent.submit(kod.closest('form')!);
    expect(yapilan[1]?.etiket).toBe('Listede yok: YOK-9');
  });

  it('kalite: bütün ölçüler uygunsa parça kabul olarak kaydedilir ve iyi sayısı artar', () => {
    const plan = [{ id: 1, nom: 'Ø20', tol: '±0.1', min: 19.9, max: 20.1, tool: 'Kumpas' }];
    const { api, yapilan } = sahteApi({ opType: 'kalite', st: { lot: 50, n: 2, ac: 0 }, plan }, { sr: { cur: { vals: { 1: 20 } } }, good: 3 });
    render(<BildirimSaglayici><KalitePaneli api={api} /></BildirimSaglayici>);
    fireEvent.click(screen.getByRole('button', { name: /Parça kabul · kaydet/ }));
    expect(yapilan[0]?.etiket).toBe('Parça 1 · KABUL');
    expect(yapilan[0]?.sonuc.good).toBe(4);
  });
});
