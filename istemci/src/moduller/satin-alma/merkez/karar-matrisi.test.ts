import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep, Teklif } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { YAZAN_OTURUM, acikPencere, bas, dugmesi, ekranliBagla, gonderDugmesi, karsilastirma, onayaGonderBas, reactYaz, secDugmesi, secimCubugu, secimGerekcesi, sekme, talebiAc, talepYuklendi, testOturumuYaz } from './test-ekrani.ts';
import { talepEkrana } from './tasiyici.ts';
import { kendiKarariMi, onayaGonderilenleriUnut } from './karar-onayi.ts';
import { dagilimiTaslagaAktar, firmaninTumunuSec, gerekceyiYaz, gonderim, kalemiSec, onayaGonder, onerilen, onerileriSec, secilemezNedeni, secimiTemizle, seciliTeklif, taslagiBirak, taslak, temizligiGeriAl } from './karar-matrisi.ts';

const K1 = '00000000-0000-4000-8000-0000000009c1';
const K2 = '00000000-0000-4000-8000-0000000009c2';
const QA = '00000000-0000-4000-8000-0000000009a1';
const QB = '00000000-0000-4000-8000-0000000009b1';
const QC = '00000000-0000-4000-8000-0000000009d1';
const QD = '00000000-0000-4000-8000-0000000009e1';
const QE = '00000000-0000-4000-8000-0000000009f1';
const teklif = (id: string, firmaId: number, ad: string, fiyat: string, ek: Partial<Teklif> = {}): Teklif => ({
  id, firmaId, tedarikciAdi: ad, teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
  nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: 12,
  teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: fiyat }, { kalemId: K2, birimFiyat: fiyat }], ...ek,
});
const talep = (ek: Partial<Talep> = {}): Talep => ({
  id: '00000000-0000-4000-8000-000000000901', no: 'ST-ORN-901', baslik: 'ORN talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'ORN kalem 1', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }, { id: K2, katalogId: null, ad: 'ORN kalem 2', ozellik: '', miktar: '5', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [teklif(QA, 3, 'ORN A', '100'), teklif(QB, 4, 'ORN B', '150'), teklif(QC, 5, 'ORN C', '50', { teknikUygun: false })],
  karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z', ...ek,
});
const acilis = (t: Talep): AcilisCevabi => ({
  kullanici: { id: 7, ad: 'ORN Alıcı' }, talepler: [t], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});
type Istek = { yol: string; yontem: string; govde: unknown };

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; taslagiBirak(); onayaGonderilenleriUnut(); });

async function ac(t: Talep, istekler: Istek[], matris = true, cevap?: (yol: string) => unknown): Promise<{ kok: HTMLElement; kapat: () => void }> {
  vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
    istekler.push({ yol: String(yol), yontem: init?.method ?? 'GET', govde: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(cevap?.(String(yol)) ?? acilis(t)), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
  await vi.waitFor(() => expect(talepYuklendi(t.id)).toBe(true));
  talebiAc(t.id);
  if (!matris) return { kok, kapat };
  await vi.waitFor(() => expect(sekme(kok, 'compare')).not.toBeNull());
  sekme(kok, 'compare')!.click();
  // Talebe gidiş teklif toplama sayfasına yönlenir, sayfa yeniden bağlanır.
  await vi.waitFor(() => expect(karsilastirma(kok)).not.toBeNull(), { timeout: 3000 });
  return { kok, kapat };
}
const yazmalar = (l: Istek[], once: number) => l.slice(once).filter((y) => y.yontem !== 'GET');
const ac2 = async (t: Talep, istekler: Istek[] = [], cevap?: (yol: string) => unknown) => { const k = await ac(t, istekler, true, cevap); return { ...k, r: S.requests[t.id]! }; };
const bekle = () => new Promise((x) => { setTimeout(x, 50); });

describe('seçim (5448)', () => {
  it('öneri işaretlidir ama seçili gelmez; sonradan gelen ya da silinen teklif de kendiliğinden seçmez', async () => {
    const { kok, kapat, r } = await ac2(talep());
    expect(onerilen(r)).toEqual({ [K1]: QA, [K2]: QA });
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2)]).toEqual([null, null]);
    expect(kok.querySelectorAll('.tk-kutu[data-oneri]')).toHaveLength(2);
    expect(kok.querySelectorAll('.tk-kutu[data-secili]')).toHaveLength(0);
    expect(gonderDugmesi(kok)!.disabled).toBe(true);
    expect(secimCubugu(kok)!.textContent).toContain('Kalemlere tedarikçi seçin');
    const ucuz = talepEkrana(talep({ guncelleme: '2026-10-12T09:00:00.000Z', teklifler: [teklif(QA, 3, 'ORN A', '100'), teklif(QB, 4, 'ORN B', '90')] }));
    expect(onerilen(ucuz)[K1]).toBe(QB);
    expect(taslak(ucuz).atama).toEqual({});
    expect(taslak(talepEkrana(talep({ guncelleme: '2026-10-12T10:00:00.000Z', teklifler: [teklif(QB, 4, 'ORN B', '150')] }))).atama).toEqual({});
    kapat();
  });

  it('daire seçer, ikinci basış kaldırır; pahalı seçim gerekçe ister ve karar gövdesi seçimi, gerekçeyi, öneriyi taşır', async () => {
    const l: Istek[] = [];
    const { kok, kapat } = await ac2(talep(), l);
    bas(secDugmesi(kok, 'ORN kalem 1', 'ORN A')!);
    await vi.waitFor(() => expect(secDugmesi(kok, 'ORN kalem 1', 'ORN A')!.getAttribute('aria-pressed')).toBe('true'));
    bas(secDugmesi(kok, 'ORN kalem 1', 'ORN A')!);
    await vi.waitFor(() => expect(secDugmesi(kok, 'ORN kalem 1', 'ORN A')!.getAttribute('aria-pressed')).toBe('false'));
    bas(secDugmesi(kok, 'ORN kalem 1', 'ORN B')!);
    bas(secDugmesi(kok, 'ORN kalem 2', 'ORN A')!);
    await vi.waitFor(() => expect(secimGerekcesi(kok)).not.toBeNull());
    expect(gonderDugmesi(kok)!.textContent).toContain('Hepsini onaya gönder');
    expect(gonderDugmesi(kok)!.disabled).toBe(true);
    reactYaz(secimGerekcesi(kok)!, 'ORN gerekçe');
    await vi.waitFor(() => expect(gonderDugmesi(kok)!.disabled).toBe(false));
    const once = l.length;
    onayaGonderBas(kok);
    await vi.waitFor(() => expect(yazmalar(l, once)).toHaveLength(1));
    const g = yazmalar(l, once)[0]!.govde as Talep;
    expect(g.durum).toBe('onayda');
    expect(g.karar).toMatchObject({ mod: 'bolunmus', gerekce: 'ORN gerekçe', oneriler: expect.arrayContaining([{ kalemId: K1, teklifId: QA }, { kalemId: K2, teklifId: QA }]) as unknown });
    expect(g.karar!.bolunme).toEqual(expect.arrayContaining([{ kalemId: K1, teklifId: QB }, { kalemId: K2, teklifId: QA }]));
    kapat();
  });

  it('"Önerileri seç" yalnız boş kalemleri doldurur; Temizle geri alınır; firmanın tümü yalnız verebildiği kalemlerdir', async () => {
    const { kapat, r } = await ac2(talep({ teklifler: [teklif(QA, 3, 'ORN A', '100'), teklif(QB, 4, 'ORN B', '150', { fiyatlar: [{ kalemId: K1, birimFiyat: '150' }] })] }));
    kalemiSec(r, K1, QB);
    gerekceyiYaz(r, 'ORN gerekçe');
    onerileriSec(r, onerilen(r));
    expect(taslak(r)).toMatchObject({ atama: { [K1]: QB, [K2]: QA }, gerekce: 'ORN gerekçe' });
    secimiTemizle(r);
    expect(taslak(r).atama).toEqual({});
    temizligiGeriAl(r);
    expect(taslak(r).atama).toEqual({ [K1]: QB, [K2]: QA });
    expect(taslak(r).temizlenen).toBeUndefined();
    firmaninTumunuSec(r, QA);
    firmaninTumunuSec(r, QB);
    expect(taslak(r).atama).toEqual({ [K1]: QB, [K2]: QA });
    kapat();
  });

  it('artık seçilemeyen seçim kalkar ve nedeni yazar; geçerli kalan seçim durur, kişi yeniden seçince neden silinir', async () => {
    const { kapat, r } = await ac2(talep());
    kalemiSec(r, K1, QA); kalemiSec(r, K2, QB);
    const eski = teklif(QA, 3, 'ORN A', '100', { fiyatlar: [{ kalemId: K1, birimFiyat: '100', talepDegisimi: 'fiyat' }, { kalemId: K2, birimFiyat: '100' }] });
    const yeni = talepEkrana(talep({ guncelleme: '2026-10-12T09:00:00.000Z', teklifler: [eski, teklif(QB, 4, 'ORN B', '150')] }));
    expect(taslak(yeni).atama).toEqual({ [K2]: QB });
    expect(taslak(yeni).kalkan).toEqual(['ORN A seçimi kalktı: talep değişti; fiyatı yenileyin']);
    const silinmis = talepEkrana(talep({ guncelleme: '2026-10-12T10:00:00.000Z', teklifler: [teklif(QA, 3, 'ORN A', '100')] }));
    expect(taslak(silinmis).atama).toEqual({});
    expect(taslak(silinmis).kalkan).toContain('ORN B seçimi kalktı: teklif silindi');
    kalemiSec(silinmis, K1, QA);
    expect(taslak(silinmis).kalkan).toBeUndefined();
    kapat();
  });

  it('seçilemeyen teklifin nedeni: teknik uygun değil, fiyat yok, eski fiyat, kuru yok; yalnız tarihi değişen seçilir', async () => {
    const eski = teklif(QA, 3, 'ORN A', '100', { fiyatlar: [{ kalemId: K1, birimFiyat: '100', talepDegisimi: 'fiyat' }, { kalemId: K2, birimFiyat: '100', talepDegisimi: 'termin' }] });
    const { kok, kapat, r } = await ac2(talep({ teklifler: [eski, teklif(QB, 4, 'ORN B', '150', { fiyatlar: [{ kalemId: K1, birimFiyat: '150' }] }), teklif(QC, 5, 'ORN C', '50', { teknikUygun: false }), teklif(QD, 6, 'ORN D', '1', { paraBirimi: 'GBP' })] }));
    expect(secilemezNedeni(r, K1, QC)).toBe('Teknik şartlara uygun değil');
    expect(secilemezNedeni(r, K1, 'yok')).toBe('Teklif yok');
    expect(secilemezNedeni(r, K2, QB)).toBe('Bu kalem için fiyat yok');
    expect(secilemezNedeni(r, K1, QA)).toBe('Talep değişti; fiyatı yenileyin');
    expect(secilemezNedeni(r, K1, QD)).toBe('GBP kuru yok');
    expect(secilemezNedeni(r, K2, QA)).toBeNull();
    for (const q of [QC, QA, QD]) kalemiSec(r, K1, q);
    expect(seciliTeklif(r, K1)).toBeNull();
    // Kuru bilinmeyen teklif ne kadar ucuz görünürse görünsün önerilmez.
    expect(onerilen(r)).toEqual({ [K1]: QB, [K2]: QA });
    expect(dugmesi(kok, 'ORN kalem 1: ORN C seçilemez, Teknik şartlara uygun değil')!.disabled).toBe(true);
    kapat();
  });

  it('siparişi verilmiş talepte seçim kilitli: seçim ve gönderme etkisiz', async () => {
    const l: Istek[] = [];
    const t = talep({ durum: 'siparis_verildi', karar: { mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararTarihi: '2026-10-12', ogrenilenler: '', sabitKurlar: [], siparisler: [], kurKilidi: null } as unknown as Talep['karar'] });
    const k = await ac(t, l, false);
    const r = S.requests[t.id]!;
    expect(secilemezNedeni(r, K1, QB)).toBe('Seçim kilitli');
    const once = l.length;
    kalemiSec(r, K1, QB);
    onayaGonder(r);
    await bekle();
    expect(yazmalar(l, once)).toEqual([]);
    k.kapat();
  });

  it('Karara aktar kişinin seçimidir; yazılmış gerekçe kalır', async () => {
    const { kapat, r } = await ac2(talep());
    gerekceyiYaz(r, 'ORN gerekçe');
    dagilimiTaslagaAktar(r, { [K1]: QB, [K2]: QB });
    expect(taslak(r)).toMatchObject({ atama: { [K1]: QB, [K2]: QB }, gerekce: 'ORN gerekçe' });
    kapat();
  });
});

describe('kalem kalem gönderme (5448)', () => {
  const kopya = (t: Talep, yeniId: string) => ({ ...t, id: yeniId, no: 'ST-ORN-901-2', kalemler: [t.kalemler[1]!],
    teklifler: [{ ...t.teklifler[0]!, id: QD }, { ...t.teklifler[1]!, id: QE }].map((q) => ({ ...q, fiyatlar: q.fiyatlar.filter((f) => f.kalemId === K2) })) });
  const AYRILAN = '00000000-0000-4000-8000-000000000913';

  it('satırdan gönderilen kalem gider; kalanın seçimi ayrılan talebin yeni teklifine çevrilir, bitmeden ikinci istek çıkmaz', async () => {
    const l: Istek[] = [], t = talep({ id: '00000000-0000-4000-8000-000000000914' });
    const { kok, kapat, r } = await ac2(t, l, (yol) => (yol.includes('/parcali-onaya-gonder') ? { kaynak: { ...t, kalemler: [t.kalemler[0]!], durum: 'onayda' }, ayrilan: kopya(t, AYRILAN) } : undefined));
    kalemiSec(r, K1, QA); kalemiSec(r, K2, QB);
    const once = l.length;
    await vi.waitFor(() => expect(dugmesi(kok, 'ORN kalem 1: yalnız bunu onaya gönder')?.disabled).toBe(false));
    bas(dugmesi(kok, 'ORN kalem 1: yalnız bunu onaya gönder')!);
    expect(acikPencere()!.textContent).toContain('Kalan 1 kalem aynı numaranın ekiyle burada kalır');
    bas(dugmesi(acikPencere()!, 'Onaya gönder')!);
    expect(gonderim(r, [K2]).neden).toBe('Kalemler onaya gönderiliyor.');
    onayaGonder(r, [K2]);
    await vi.waitFor(() => expect(S.requests[AYRILAN]).toBeDefined());
    const gidenler = yazmalar(l, once);
    expect(gidenler.map((y) => y.yol.split('/').at(-1))).toEqual(['parcali-onaya-gonder']);
    expect(gidenler[0]!.govde).toMatchObject({ kalanKalemIdleri: [K2], karar: { teklifId: QA } });
    expect(taslak(S.requests[AYRILAN]!).atama).toEqual({ [K2]: QE });
    kapat();
  });

  it('ayırma reddedilirse seçim durur ve yeniden gönderilebilir', async () => {
    const t = talep({ id: '00000000-0000-4000-8000-000000000915' });
    const { kapat, r } = await ac2(t);
    kalemiSec(r, K1, QA);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kod: 'GECERSIZ', mesaj: 'ORN ret' }), { status: 422, headers: { 'content-type': 'application/json' } })));
    onayaGonder(r);
    expect(gonderim(r).neden).toBe('Kalemler onaya gönderiliyor.');
    await vi.waitFor(() => expect(gonderim(r).neden).toBeNull());
    expect(seciliTeklif(r, K1)).toBe(QA);
    kapat();
  });

  // Kararı başkası vermiş görünse de (ya da boş) bu oturumda gönderen kişi için karar "kendi kararı"dır; sunucu cevabı kararVerenId taşımaz.
  it('4661 D2: bu oturumda onaya gönderen için karar kendi kararıdır (tek ve parçalı gönderim)', async () => {
    for (const [id, parcali] of [['00000000-0000-4000-8000-000000000911', false], ['00000000-0000-4000-8000-000000000912', true]] as const) {
      const l: Istek[] = [], t = talep({ id });
      const { kapat, r } = await ac2(t, l, (yol) => (yol.includes('/parcali-onaya-gonder') ? { kaynak: { ...t, durum: 'onayda' }, ayrilan: kopya(t, AYRILAN) } : undefined));
      const baskasinin = () => ({ ...S.requests[id]!, award: { ...(S.requests[id]!.award ?? {}), kararVerenId: 'u9' } }) as typeof r;
      expect(kendiKarariMi(baskasinin(), '7')).toBe(false);
      kalemiSec(r, K1, QA);
      if (!parcali) kalemiSec(r, K2, QA);
      onayaGonder(r);
      await vi.waitFor(() => expect(l.some((y) => y.yontem !== 'GET' && (!parcali || y.yol.includes('/parcali-onaya-gonder')))).toBe(true));
      await vi.waitFor(() => expect(kendiKarariMi(baskasinin(), '7')).toBe(true));
      // İşaret gönderen kişiye bağlıdır; aynı sekmede başka kişi için kendi kararı sayılmaz.
      expect(kendiKarariMi(baskasinin(), '8')).toBe(false);
      kapat(); document.body.innerHTML = ''; taslagiBirak();
    }
  });

  it('gerekçe tek tek ve toplu gönderimde aynı kurala bakar: öneri olan kalem istemez, pahalı seçilen ister', async () => {
    const { kapat, r } = await ac2(talep());
    kalemiSec(r, K1, QB); kalemiSec(r, K2, QA);
    expect([gonderim(r).gerekceIster, gonderim(r, [K1]).gerekceIster, gonderim(r, [K2]).gerekceIster]).toEqual([true, true, false]);
    kapat();
  });
});

describe('5497: onaya gidecek kişi', () => {
  it('ödenecek tutardan bulunur, vade düşülmüş tutardan değil (sunucu da böyle bakar)', async () => {
    const { r, kapat } = await ac2(talep());
    S.settings = { ...S.settings, approvalLimits: [{ max: 1490, role: 'ORN Şef' }, { max: null, role: 'ORN Müdür' }] } as typeof S.settings;
    kalemiSec(r, K1, QA); kalemiSec(r, K2, QA);
    const g = gonderim(r);
    expect(g.odenecek).toBe(1500);
    expect(g.tutar).toBeLessThan(1490);
    expect(g.onaylayan).toBe('ORN Müdür');
    kapat();
  });
});
