import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { AdimDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { AdimTablosu, type EklemeYuvasi, type TabloSatiri } from './AdimTablosu.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// 4678: emrin adımları uygulamanın ortak tablosudur; hazırlığın yanında iş emrinin değerleri de sütundur. Veriler uydurmadır.
const adim = (opNo: number, ad: string, durum: 'tamam' | 'bekliyor') => ({
  isEmriId: 50 + opNo / 10, opNo, ad, durum, calisma: null, bagimlilik: 'bekleyen', fason: false, hedef: 40, yapilan: 0, yuzde: 0,
  sistemStatusu: durum === 'tamam' ? 'bitti' : 'program', nedenler: [], maddeler: [{ madde: 'cnc', hal: 'eksik', ham: 'eksik' }], elle: null, onaylar: [], elleEksikler: [],
  gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [],
} as const);
const DURUM = {
  emirId: 5, emirNo: 'ORN-0005', urun: { kod: 'ORN-005', ad: 'Örnek flanş' }, adet: 40, teslim: null, durum: 'basladi', rotaYuzde: 50,
  hazirlik: { maddeler: [], muafiyetler: [], isEmirleri: [] }, yetki: { sablon: false }, adimlar: [adim(10, 'Torna', 'tamam'), adim(20, 'Freze', 'bekliyor')],
} as unknown as AdimDurumuCevabi;
const makine = (id: number, ad: string) => ({ tur: 'makine', id, kod: null, ad });
const isEmri = (opNo: number, ek: object) => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Adım ${String(opNo)}`, tur: 'rota', ekAciklama: null, kaynak: makine(4, 'ORN Tezgah 1'),
  istasyon: { id: 2, kod: 'IS-1', ad: 'ORN İstasyon' }, ayarSuresiDk: null, birimSureDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null,
  durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, ...ek,
});
const ADIMLI = { id: 5, emirNo: 'ORN-0005', surum: 4, isEmirleri: [
  isEmri(10, { planlanan: makine(4, 'ORN Tezgah 1'), sayim: { saglam: 38, hurda: 1, red: 0, hatali: 2 }, ayarSuresiDk: '30', birimSureDk: '4.5', baslama: '2026-10-06T08:00:00+00:00' }),
  isEmri(20, { planlanan: makine(9, 'ORN Tezgah 9') }),
] };
const SMARTES = { emirler: [{
  emirId: 5, devreye: null, toplam: { durum: 'durdu', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 20, neden: 'ORN neden' },
  adimlar: [{ isEmriId: 52, opNo: 20, ad: 'Freze', durum: 'durdu', gonderilmez: null, smartesNo: null, neden: 'ORN neden', yazilamayan: null }],
}] } satisfies SmartesEmirDurumlariCevabi;
const yollar = {
  'GET /adimli-emirler/5/adim-durumu': () => json(200, DURUM),
  'GET /adimli-emirler/5': () => json(200, { emir: ADIMLI }),
  'GET /smartes/emir-durumlari': () => json(200, SMARTES),
};
const SATIRLAR: TabloSatiri[] = [10, 20].map((op) => ({
  opNo: op, ad: `Adım ${String(op)}`, adMetni: `Adım ${String(op)}`, fason: false, ekEtiketi: null, yer: 'ORN İstasyon · ORN Tezgah 1', baslangic: null, yedek: null,
  ekle: { yer: op - 10, baslik: `OP ${String(op)} önüne` },
}));
const AYRINTILAR = ['Planlanan makine / kişi', 'Seçilen makine / kişi', 'Sağlam', 'Hurda', 'Hatalı', 'Bekleyen', 'Süre (ayar + adet)', 'Üretim başlangıcı', 'Üretim bitişi'];

const kur = async (o: { ustKayit?: boolean; ekleme?: EklemeYuvasi; satirlar?: TabloSatiri[]; islemler?: Kullanici['islemler']; adres?: string } = {}) => {
  sunucuKur({ ...OKUYUCU, ...(o.islemler ? { islemler: o.islemler } : {}) }, yollar);
  ac([{ yol: '/', ekran: () => <AdimTablosu emirId={5} satirlar={o.satirlar ?? SATIRLAR} {...(o.ekleme ? { ekleme: o.ekleme } : {})} ustKayit={o.ustKayit ?? false} /> }], o.adres ?? '/');
  const tablo = await screen.findByRole('table', { name: 'Adımlar ve hazırlık' });
  await waitFor(() => { expect(within(tablo).queryByText('Okunuyor…')).toBeNull(); });
  return tablo;
};
const basliklar = (tablo: HTMLElement) => [...tablo.querySelectorAll('thead th[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
const hucre = (tablo: HTMLElement, op: number, sutun: string) => tablo.querySelector<HTMLElement>(`tr[data-satir="${String(op)}"] td[data-sutun="${sutun}"]`);
const sira = (tablo: HTMLElement) => [...tablo.querySelectorAll('tbody tr[data-satir]')].map((r) => r.getAttribute('data-satir'));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); tabloTercihleriniSifirla(); });

describe('4678 emirde adımlar ortak tabloda', () => {
  it('4694: Hatalı sütunu kalitede bekleyeni ayrı yazar; hepsinin kararı verilmişse yalnız toplam kalır', async () => {
    const ie = (kalitede: number) => ({ ...ADIMLI, isEmirleri: [isEmri(10, { sayim: { saglam: 8, hurda: 0, red: 0, hatali: 2, kalitede } }), isEmri(20, {})] });
    const metin = async (kalitede: number) => {
      sunucuKur(OKUYUCU, { ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: ie(kalitede) }) });
      ac([{ yol: '/', ekran: () => <AdimTablosu emirId={5} satirlar={SATIRLAR} ustKayit={false} /> }], '/');
      const tablo = await screen.findByRole('table', { name: 'Adımlar ve hazırlık' });
      await waitFor(() => { expect(hucre(tablo, 10, 'hatali')?.textContent).toMatch(/^2/); });
      const m = hucre(tablo, 10, 'hatali')?.textContent;
      cleanup();
      return m;
    };
    expect([await metin(2), await metin(0)]).toEqual(['22 kalitede', '2']);
  });

  it('4694: telefon kartında kararı bekleyen hatalı parça durumun yanında yazar; bekleyen yoksa yazmaz', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const ie = { ...ADIMLI, isEmirleri: [isEmri(10, { sayim: { saglam: 8, hurda: 0, red: 0, hatali: 2, kalitede: 2 } }), isEmri(20, { sayim: { saglam: 1, hurda: 0, red: 0, hatali: 1, kalitede: 0 } })] };
    sunucuKur(OKUYUCU, { ...yollar, 'GET /adimli-emirler/5': () => json(200, { emir: ie }) });
    ac([{ yol: '/', ekran: () => <AdimTablosu emirId={5} satirlar={SATIRLAR} ustKayit={false} /> }], '/');
    // Hatalı sütunu telefon kartında gizlidir (data-kart-gizli); sayı durum hücresinde okunur.
    const tablo = await screen.findByRole('table', { name: 'Adımlar ve hazırlık' });
    await waitFor(() => { expect(hucre(tablo, 10, 'durum')?.textContent).toMatch(/2 kalitede$/); });
    expect(hucre(tablo, 10, 'hatali')?.hasAttribute('data-kart-gizli')).toBe(true);
    expect(hucre(tablo, 20, 'durum')?.textContent).not.toMatch(/kalitede/);
  });

  it('her sütunun genişliği tutamağından ayarlanır, düzen bu tablonun adıyla saklanır; sütun gizleme ve CSV seçeneklerdedir', async () => {
    const tablo = await kur();
    const tutamak = within(tablo).getByRole('separator', { name: 'Makine · istasyon sütun genişliği' });
    fireEvent.keyDown(tutamak, { key: 'ArrowRight' });
    await waitFor(() => { expect(Object.entries(localStorage).some(([k, v]) => k.includes('uretim-emri-adimlari') && String(v).includes('yer'))).toBe(true); });
    expect(hucre(tablo, 20, 'yer')?.textContent).toBe('ORN İstasyon · ORN Tezgah 1');
    fireEvent.click(screen.getByTitle('Tablo seçenekleri'));
    expect(screen.getByRole('button', { name: 'CSV dışa aktar' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Başlangıç' }));
    expect(basliklar(tablo)).not.toContain('baslangic');
  });

  it('iş emrinin değerleri sütundur: planlanan, seçilen, sayılar, süre ve başlama; değeri olmayan hücre çizgi', async () => {
    const tablo = await kur();
    await waitFor(() => { expect(hucre(tablo, 10, 'saglam')?.textContent).toBe('38'); });
    expect([...tablo.querySelectorAll('td[data-sutun]')].filter((t) => t.closest('tr')?.getAttribute('data-satir') === '10').map((t) => t.getAttribute('data-baslik'))).toEqual(expect.arrayContaining(AYRINTILAR));
    expect(['planlanan', 'secilen', 'hurda', 'hatali', 'sure'].map((k) => hucre(tablo, 10, k)?.textContent)).toEqual(['ORN Tezgah 1', 'ORN Tezgah 1', '1', '2', '30 dk + 4,5 dk/adet']);
    expect(hucre(tablo, 10, 'baslama')?.textContent).not.toBe('—');
    expect(hucre(tablo, 20, 'planlanan')?.textContent).toContain('ORN Tezgah 9');
    expect(['saglam', 'baslama', 'bitis'].map((k) => hucre(tablo, 20, k)?.textContent?.charAt(0))).toEqual(['—', '—', '—']);
  });

  it('emri okuma yetkisi yoksa ve üst kayıtta iş emri sütunları yoktur', async () => {
    const yetkisiz = basliklar(await kur({ islemler: ['sayfa.adim-durumu'] }));
    expect(yetkisiz).toEqual(['op', 'adim', 'durum', 'hazirlik', 'yer', 'baslangic']);
    cleanup();
    const ust = basliklar(await kur({ ustKayit: true }));
    expect(ust).not.toContain('saglam');
    expect(ust).not.toContain('planlanan');
  });

  it('ekleme kipi komşu adıma göre yer gösterir: açılınca sıralama kalkar, sonra sıralanırsa yerler gizlenir', async () => {
    const acilan = vi.fn();
    const tablo = await kur({ ekleme: { acik: null, ac: acilan, panel: null } });
    const sirala = () => { fireEvent.click(within(tablo).getByRole('button', { name: /^OP(?! \d).*sırala|^OP$/ })); };
    sirala(); sirala();
    expect(sira(tablo)).toEqual(['20', '10']);
    fireEvent.click(screen.getByRole('button', { name: 'Adım ekle' }));
    expect(sira(tablo)).toEqual(['10', '20']);
    const yerler = within(tablo).getAllByRole('button', { name: /^Buraya ekle: / });
    expect(yerler).toHaveLength(2);
    expect(yerler[1]!.closest('tr')?.nextElementSibling?.getAttribute('data-satir')).toBe('20');
    fireEvent.click(yerler[1]!);
    expect(acilan).toHaveBeenCalledWith(10);
    sirala();
    expect(within(tablo).queryByRole('button', { name: /^Buraya ekle: / })).toBeNull();
  });

  const ekle = { acik: null, ac: vi.fn(), panel: null };
  const yerler = (tablo: HTMLElement) => within(tablo).queryAllByRole('button', { name: /^Buraya ekle: / });
  it('ekleme kipi durum sayacı süzgecini kaldırır; kip açıkken süzülürse ekleme yerleri gizlenir', async () => {
    const tablo = await kur({ ekleme: ekle });
    await screen.findByRole('list', { name: 'Adım özeti' });
    const bitti = () => { fireEvent.click(within(screen.getByRole('list', { name: 'Adım özeti' })).getByText('Bitti').closest('button')!); };
    bitti();
    expect(sira(tablo)).toEqual(['10']);
    fireEvent.click(screen.getByRole('button', { name: 'Adım ekle' }));
    expect(sira(tablo)).toEqual(['10', '20']);
    expect(yerler(tablo)).toHaveLength(2);
    bitti();
    expect(sira(tablo)).toEqual(['10']);
    expect(yerler(tablo)).toHaveLength(0);
  });

  it('ekleme kipi sütun süzgecini kaldırır; kip açıkken sütun süzülürse ekleme yerleri gizlenir', async () => {
    const tablo = await kur({ ekleme: ekle });
    const suz = () => {
      if (screen.queryByRole('checkbox', { name: /^Adım 20/ }) === null) fireEvent.click(within(tablo).getByRole('button', { name: 'Adım sütunu' }));
      fireEvent.click(screen.getByRole('checkbox', { name: /^Adım 20/ }));
    };
    suz();
    expect(sira(tablo)).toEqual(['10']);
    fireEvent.click(screen.getByRole('button', { name: 'Adım ekle' }));
    expect(sira(tablo)).toEqual(['10', '20']);
    expect(yerler(tablo)).toHaveLength(2);
    suz();
    expect(sira(tablo)).toEqual(['10']);
    expect(yerler(tablo)).toHaveLength(0);
  });

  it('açık ekleme yerinde form o adımın hemen üstünde çizilir, öteki yerde düğme kalır', async () => {
    const tablo = await kur({ ekleme: { ...ekle, acik: 10, panel: <p>ORN ekleme formu</p> } });
    const form = within(tablo).getByText('ORN ekleme formu');
    expect(form.closest('tr')?.nextElementSibling?.getAttribute('data-satir')).toBe('20');
    expect(yerler(tablo).map((d) => d.getAttribute('aria-label'))).toEqual(['Buraya ekle: OP 10 önüne']);
  });

  it('hiçbir adımın önüne eklenemiyorsa "Adım ekle" çıkmaz', async () => {
    await kur({ ekleme: ekle, satirlar: SATIRLAR.map((s) => ({ ...s, ekle: null })) });
    expect(screen.queryByRole('button', { name: 'Adım ekle' })).toBeNull();
    cleanup();
    await kur({ ekleme: ekle, satirlar: SATIRLAR.map((s, i) => (i === 0 ? { ...s, ekle: null } : s)) });
    expect(screen.getByRole('button', { name: 'Adım ekle' })).toBeTruthy();
  });

  it('çip satırı o maddeye açar; satırın oku hangi madde açık olursa olsun kapatır', async () => {
    const tablo = await kur();
    fireEvent.click(await within(tablo).findByRole('button', { name: /^OP 20 .*Ayrıntıyı aç$/ }));
    expect(await screen.findByRole('region', { name: 'OP 20 Adım 20 ayrıntısı' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'OP 20 iş emri' }), 'geniş tabloda değerler sütundadır').toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'Kapat: OP 20' }));
    expect(screen.queryByRole('region', { name: 'OP 20 Adım 20 ayrıntısı' })).toBeNull();
  });

  it('adresteki op ile gelen satır açıktır', async () => {
    await kur({ adres: '/?op=20' });
    expect(await screen.findByRole('region', { name: 'OP 20 Adım 20 ayrıntısı' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'OP 10 Adım 10 ayrıntısı' })).toBeNull();
  });

  it('4714: biten adımın açılımından iş paketi açılır; bitmeyen, terminale gitmeyen adımda (madde açık olsa da) ve paketi açamayan kişide bağlantı yoktur', async () => {
    const yayin = (ham: 'tamam' | 'gerekmez') => ({ maddeler: [{ madde: 'yayin', hal: ham, ham }] });
    // OP 10'da madde şablonda kapalı, OP 30'da (muayene) açıktır: bağlantıyı madde değil adımın kendisi belirler.
    const adimlar = [
      { ...adim(10, 'Torna', 'tamam'), ...yayin('gerekmez'), terminal: 'gonderildi' as const }, { ...adim(20, 'Freze', 'bekliyor'), ...yayin('tamam'), terminal: 'gonderildi' as const },
      { ...adim(30, 'Kaplama', 'tamam'), ...yayin('tamam'), terminal: null },
    ];
    const baglanti = async (op: number, islemler: Kullanici['islemler']) => {
      sunucuKur({ ...OKUYUCU, islemler }, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, { ...DURUM, adimlar }) });
      const satirlar = [10, 20, 30].map((o) => ({ ...SATIRLAR[0]!, opNo: o, ad: `Adım ${String(o)}`, adMetni: `Adım ${String(o)}` }));
      ac([{ yol: '/', ekran: () => <AdimTablosu emirId={5} satirlar={satirlar} ustKayit={false} /> }], `/?op=${String(op)}`);
      await screen.findByRole('region', { name: `OP ${String(op)} Adım ${String(op)} ayrıntısı` });
      const href = screen.queryByRole('link', { name: 'İş paketini aç' })?.getAttribute('href') ?? null;
      cleanup();
      return href;
    };
    const hazirlikci: Kullanici['islemler'] = [...OKUYUCU.islemler, 'sayfa.arkon', 'arkon.hazirlik'];
    expect(await baglanti(10, hazirlikci)).toBe('/arkon/hazirlik/tmi-ie-51');
    expect(await baglanti(20, hazirlikci)).toBeNull();
    expect(await baglanti(30, hazirlikci)).toBeNull();
    expect(await baglanti(10, OKUYUCU.islemler)).toBeNull();
    expect(await baglanti(10, [...OKUYUCU.islemler, 'sayfa.arkon', 'arkon.amir'])).toBeNull();
    // Telefon profilinde sayfa.arkon düşer: paket sayfası açılmaz, bağlantısı da çizilmez.
    expect(await baglanti(10, [...OKUYUCU.islemler, 'sayfa.kuyruk', 'arkon.hazirlik'])).toBeNull();
  });

  it('telefon kartında başlık OP ve adım adıdır; duran SmartES gönderimi durumun yanında, iş emri değerleri açılan ayrıntıda', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const tablo = await kur();
    expect(hucre(tablo, 20, 'op')?.textContent).toBe('20Adım 20');
    expect(await within(hucre(tablo, 20, 'durum')!).findByText('SmartES: Durdu')).toBeTruthy();
    expect(within(hucre(tablo, 10, 'durum')!).queryByText(/SmartES/)).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: /^Aç: .*10/ }));
    const kutu = await screen.findByRole('region', { name: 'OP 10 iş emri' });
    expect([...kutu.querySelectorAll('dt')].map((x) => x.textContent)).toEqual(AYRINTILAR);
    expect([...kutu.querySelectorAll('dd')].slice(0, 4).map((x) => x.textContent)).toEqual(['ORN Tezgah 1', 'ORN Tezgah 1', '38', '1']);
  });

  it('4761: adımın yazılamayan sayımı SmartES bilgisinin altında, açılan ayrıntıda ve telefon kartında durumun altında nedeniyle yazar', async () => {
    const yazilamayan = { saglam: 281, hatali: 0, duzeltme: 0, satir: 2, nedenler: [{ kisa: 'ORN kısa', metin: 'ORN kısa; 281 eksik.' }] };
    const cevap = { emirler: [{ ...SMARTES.emirler[0]!, adimlar: [
      { ...SMARTES.emirler[0]!.adimlar[0]!, isEmriId: 51, opNo: 10, durum: null, gonderilmez: 'core-adimi', neden: null, yazilamayan }, SMARTES.emirler[0]!.adimlar[0]!,
    ] }] } satisfies SmartesEmirDurumlariCevabi;
    const kurTakili = async () => {
      sunucuKur(OKUYUCU, { ...yollar, 'GET /smartes/emir-durumlari': () => json(200, cevap) });
      ac([{ yol: '/', ekran: () => <AdimTablosu emirId={5} satirlar={SATIRLAR} ustKayit={false} /> }], '/');
      const tablo = await screen.findByRole('table', { name: 'Adımlar ve hazırlık' });
      await screen.findAllByRole('note');
      return tablo;
    };
    const METIN = 'Yazılamayan sayım: 281 adetORN kısa; 281 eksik.';
    let tablo = await kurTakili();
    expect(hucre(tablo, 10, 'smartes')?.textContent).toBe(`CORE'da sayılır${METIN}`);
    expect(within(hucre(tablo, 20, 'smartes')!).queryByRole('note')).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: /^Aç: .*10/ }));
    expect(within(await screen.findByRole('region', { name: 'OP 10 durum' })).getByRole('note').textContent).toBe(METIN);
    cleanup();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    tablo = await kurTakili();
    expect(within(hucre(tablo, 10, 'durum')!).getByRole('note').textContent).toBe(METIN);
  });
});
