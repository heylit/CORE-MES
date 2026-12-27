import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep, Teklif } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { YAZAN_OTURUM, ekranliBagla, kartGerekcesi, kartGonder, reactYaz, sekme, talebiAc, talepYuklendi, testOturumuYaz } from './test-ekrani.ts';
import { talepEkrana } from './tasiyici.ts';
import { kendiKarariMi, onayaGonderilenleriUnut } from './karar-onayi.ts';
import { evaluate } from './calc.ts';
import { dagilimiTaslagaAktar, gerekceyiYaz, kalemiAta, kalemiDahilEt, kararaDahil, secilemezNedeni, seciliTeklif, secimDurumu, secimiOnayaGonder, taslagiBirak, taslak } from './karar-matrisi.ts';

// 4418 D9 ikinci tur: teklif tablosundaki seçim ve onaya gönderme karar adımının taslağı ve gönderme işlemidir (Test plan bakışı tur 2, 1).
const K1 = '00000000-0000-4000-8000-0000000009c1';
const K2 = '00000000-0000-4000-8000-0000000009c2';
const QA = '00000000-0000-4000-8000-0000000009a1';
const QB = '00000000-0000-4000-8000-0000000009b1';
const QC = '00000000-0000-4000-8000-0000000009d1';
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
  // 4467 D4b: karşılaştırma teklif toplama sayfasındadır (talebe gidiş oraya yönlenir, sayfa yeniden bağlanır).
  await vi.waitFor(() => expect(kok.querySelector('[data-sa-karar-matrisi]')).not.toBeNull(), { timeout: 3000 });
  return { kok, kapat };
}
const yazmalar = (l: Istek[], once: number) => l.slice(once).filter((y) => y.yontem !== 'GET');
// Hareket satırındaki zaman ve istek kimliği her çağrıda değişir; karşılaştırma bunlar dışında yapılır.
const sade = (g: unknown) => JSON.parse(JSON.stringify(g, (k, v: unknown) => (['zaman', 'id', 'istekKimligi', 'guncelleme'].includes(k) && typeof v === 'string' ? '' : v))) as unknown;

describe('teklif tablosundan seçim karar adımıyla aynı (4418 D9)', () => {
  // 4438: tek sayfada katlı karar tablosunun çubuğu yok; karar tablosundaki hücre seçimi + seçim kartındaki gerekçe ve gönderim
  // (tıklamayla) ile tablonun işlevleri aynı yazmayı yapar.
  it('Test 1: tablodaki seç + gerekçe + Onaya gönder, karar tablosundaki tıklamalarla aynı yazmayı aynı gövdeyle yapar', async () => {
    const a: Istek[] = [];
    const ka = await ac(talep(), a);
    const onceA = a.length;
    ka.kok.querySelector<HTMLButtonElement>(`.sa-kr-genis [data-act="kr-ata"][data-item="${K1}"][data-qid="${QB}"]`)!.click();
    await vi.waitFor(() => expect(kartGonder(ka.kok)?.getAttribute('aria-disabled')).toBe('true'));
    reactYaz(kartGerekcesi(ka.kok) as unknown as HTMLInputElement, 'ORN gerekçe');
    await vi.waitFor(() => expect(kartGonder(ka.kok)?.getAttribute('aria-disabled')).toBeNull());
    kartGonder(ka.kok)!.click();
    await vi.waitFor(() => expect(yazmalar(a, onceA).length).toBeGreaterThan(0));
    ka.kapat(); document.body.innerHTML = ''; taslagiBirak();

    const b: Istek[] = [];
    const kb = await ac(talep(), b);
    const onceB = b.length;
    const r = S.requests[talep().id]!;
    kalemiAta(r, K1, QB);
    expect(secimDurumu(r).neden).toBe('Önerilen seçim değiştirildi; gerekçe yazın.');
    gerekceyiYaz(r, 'ORN gerekçe');
    secimiOnayaGonder(r);
    await vi.waitFor(() => expect(yazmalar(b, onceB).length).toBeGreaterThan(0));
    kb.kapat();
    const ya = yazmalar(a, onceA), yb = yazmalar(b, onceB);
    expect(yb.map((x) => x.yol)).toEqual(ya.map((x) => x.yol));
    expect(sade(yb[0]!.govde)).toEqual(sade(ya[0]!.govde));
    expect(JSON.stringify(yb[0]!.govde)).toContain('ORN gerekçe');
  });

  it('parçalı gönderme: tablodaki "Onaya dahil" ve gönderme karar adımının geri alınamaz penceresini açar, aynı komutu yollar', async () => {
    const l: Istek[] = [];
    const k = await ac(talep(), l);
    const r = S.requests[talep().id]!;
    kalemiDahilEt(r, K2, false);
    expect(kararaDahil(r, K2)).toBe(false);
    expect(secimDurumu(r).etiket).toBe('Seçilenleri onaya gönder (1/2)');
    const once = l.length;
    secimiOnayaGonder(r);
    expect(document.querySelector('[data-kr-pencere]')?.textContent).toContain('geri alınamaz');
    expect(yazmalar(l, once)).toEqual([]);
    document.querySelector<HTMLElement>('[data-act="kr-gonder-evet"]')!.click();
    await vi.waitFor(() => expect(l.some((y) => y.yol.includes('/parcali-onaya-gonder'))).toBe(true));
    expect((l.find((y) => y.yol.includes('/parcali-onaya-gonder'))!.govde as { kalanKalemIdleri: string[] }).kalanKalemIdleri).toEqual([K2]);
    k.kapat();
  });

  // 4661 D2 madde 5: kararı başkası vermiş görünse de (ya da boş) bu oturumda Onaya gönder'e basan kişi için karar "kendi kararı"dır;
  // Onayla kendi penceresini açar, dört gözde hiç çıkmaz. Tek ve parçalı gönderim ikisi de işaretler (sunucu cevabı kararVerenId taşımaz).
  it('4661 D2: bu oturumda onaya gönderen için karar kendi kararıdır (tek ve parçalı gönderim)', async () => {
    for (const [id, parcali] of [['00000000-0000-4000-8000-000000000911', false], ['00000000-0000-4000-8000-000000000912', true]] as const) {
      const l: Istek[] = [];
      const t = talep({ id, karar: null });
      const ayrilan = { ...t, id: '00000000-0000-4000-8000-000000000913', no: 'ST-ORN-913' };
      const k = await ac(t, l, true, (yol) => (yol.includes('/parcali-onaya-gonder') ? { kaynak: { ...t, durum: 'onayda' }, ayrilan } : undefined));
      const r = S.requests[id]!;
      expect(kendiKarariMi({ ...r, award: { ...(r.award ?? {}), kararVerenId: 'u9' } } as typeof r, '7')).toBe(false);
      if (parcali) kalemiDahilEt(r, K2, false);
      secimiOnayaGonder(r);
      if (parcali) document.querySelector<HTMLElement>('[data-act="kr-gonder-evet"]')!.click();
      await vi.waitFor(() => expect(l.some((y) => y.yontem !== 'GET' && (!parcali || y.yol.includes('/parcali-onaya-gonder')))).toBe(true));
      await vi.waitFor(() => expect(kendiKarariMi({ ...S.requests[id]!, award: { ...(S.requests[id]!.award ?? {}), kararVerenId: 'u9' } } as typeof r, '7')).toBe(true));
      // İşaret gönderen kişiye bağlıdır; aynı sekmede başka kişi için kendi kararı sayılmaz.
      expect(kendiKarariMi({ ...S.requests[id]!, award: { ...(S.requests[id]!.award ?? {}), kararVerenId: 'u9' } } as typeof r, '8')).toBe(false);
      k.kapat(); document.body.innerHTML = ''; taslagiBirak();
    }
  });

  it('seçilemeyen hücrede neden yazar ve atama yapılmaz; karar adımında yapılan seçim tabloda da görünür', async () => {
    const l: Istek[] = [];
    const k = await ac(talep(), l);
    const r = S.requests[talep().id]!;
    expect(secilemezNedeni(r, K1, QA)).toBeNull();
    expect(secilemezNedeni(r, K1, QC)).toBe('Teknik şartlara uygun değil');
    expect(secilemezNedeni(r, K1, 'yok')).toBe('Teklif yok');
    kalemiAta(r, K1, QC);
    expect(seciliTeklif(r, K1)).toBe(QA);
    k.kok.querySelector<HTMLButtonElement>(`.sa-kr-genis [data-act="kr-ata"][data-item="${K2}"][data-qid="${QB}"]`)!.click();
    expect(seciliTeklif(r, K2)).toBe(QB);
    k.kapat();
  });

  it('5124: talebi değişen kalemin eski fiyatı seçilemez; yalnız tarih değiştiyse seçilir', async () => {
    const l: Istek[] = [];
    const eski = teklif(QA, 3, 'ORN A', '100', { fiyatlar: [{ kalemId: K1, birimFiyat: '100', talepDegisimi: 'fiyat' }, { kalemId: K2, birimFiyat: '100', talepDegisimi: 'termin' }] });
    const t = talep({ karar: null, teklifler: [eski, teklif(QB, 4, 'ORN B', '150')] });
    const k = await ac(t, l);
    const r = S.requests[t.id]!;
    expect(secilemezNedeni(r, K1, QA)).toBe('Talep değişti; fiyatı yenileyin');
    expect(secilemezNedeni(r, K2, QA)).toBeNull();
    expect(secilemezNedeni(r, K1, QB)).toBeNull();
    // Kendiliğinden gelen seçim eski fiyata dayanıyorsa onaya gönderilmez.
    expect(seciliTeklif(r, K1)).toBe(QA);
    expect(secimDurumu(r).neden).toContain('Fiyatı yenileyin');
    secimiOnayaGonder(r);
    expect(l.filter((x) => x.yontem !== 'GET')).toEqual([]);
    kalemiAta(r, K1, QB);
    expect(secimDurumu(r).neden).not.toContain('Fiyatı yenileyin');
    // "Tümünü ver" eski fiyatlı kalemi atlar; verdiği kalem kişinin seçimidir, öneri değişince yerinde kalır.
    k.kok.querySelector<HTMLButtonElement>(`.sa-kr-genis [data-act="kr-tek"][data-qid="${QA}"]`)!.click();
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2)]).toEqual([QB, QA]);
    expect(taslak(r, evaluate(r)).oneri[K2]).toBeUndefined();
    k.kapat();
  });

  it('fiyatı olmayan kalem "Bu kalem için fiyat yok"; tek teklifli talepte Onaya dahil yok sayılır', async () => {
    const l: Istek[] = [];
    const t = talep({ teklifler: [teklif(QA, 3, 'ORN A', '100'), teklif(QB, 4, 'ORN B', '150', { fiyatlar: [{ kalemId: K1, birimFiyat: '150' }] })] });
    const k = await ac(t, l);
    const r = S.requests[t.id]!;
    expect(secilemezNedeni(r, K2, QB)).toBe('Bu kalem için fiyat yok');
    k.kapat();
  });

  it('siparişi verilmiş talepte seçim kilitli: neden "Seçim kilitli", atama ve gönderme etkisiz (onaydaki talepte tablo seçimi göstermez, ekran testi)', async () => {
    const l: Istek[] = [];
    const t = talep({ durum: 'siparis_verildi', karar: { mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararTarihi: '2026-10-12', ogrenilenler: '', sabitKurlar: [], siparisler: [], kurKilidi: null } as unknown as Talep['karar'] });
    // 4467 D4b: siparişi verilmiş talep siparişin sayfasına gider; kilit karar matrisinin işlevlerinde denenir.
    const k = await ac(t, l, false);
    const r = S.requests[t.id]!;
    expect(secilemezNedeni(r, K1, QB)).toBe('Seçim kilitli');
    const once = l.length;
    kalemiAta(r, K1, QB);
    secimiOnayaGonder(r);
    await new Promise((x) => setTimeout(x, 50));
    expect(yazmalar(l, once)).toEqual([]);
    k.kapat();
  });

  // 4921 SA-5: öneri taslağa ilk açılışta yazılıp kalıyordu; sonradan gelen ucuz teklif kararda görünmüyordu.
  it('4921: sonradan gelen daha iyi teklif, kişinin seçmediği kalemde öneriyi yeniler; elle seçilen kalem korunur', async () => {
    const QD = '00000000-0000-4000-8000-0000000009e1';
    const pahali = talep({ teklifler: [teklif(QB, 4, 'ORN B', '150')] });
    const l: Istek[] = [];
    const k = await ac(pahali, l, false);
    const r = S.requests[pahali.id]!;
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2)]).toEqual([QB, QB]);
    kalemiAta(r, K2, QB);
    const yeni = talepEkrana(talep({ guncelleme: '2026-10-12T09:00:00.000Z', teklifler: [teklif(QB, 4, 'ORN B', '150'), teklif(QD, 3, 'ORN D', '100')] }));
    expect([seciliTeklif(yeni, K1), seciliTeklif(yeni, K2)]).toEqual([QD, QB]);
    // Öneri yeniden değişir (teklif geri çekildi): seçilmemiş kalem yine bugünkü öneridedir.
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2)]).toEqual([QB, QB]);
    // Kişi yeni önerideki teklifi kendisi seçerse artık onun seçimidir.
    kalemiAta(yeni, K1, QB);
    expect(seciliTeklif(yeni, K1)).toBe(QB);
    k.kapat();
  });

  it('4921 K3: Uygula ve Karara aktar kişinin seçimidir; Geri al önerinin öneri olduğunu da geri getirir', async () => {
    const bolunur = talep({ teklifler: [
      teklif(QA, 3, 'ORN A', '100', { fiyatlar: [{ kalemId: K1, birimFiyat: '100' }, { kalemId: K2, birimFiyat: '300' }] }),
      teklif(QB, 4, 'ORN B', '100', { fiyatlar: [{ kalemId: K1, birimFiyat: '180' }, { kalemId: K2, birimFiyat: '100' }] }),
    ] });
    const l: Istek[] = [];
    const k = await ac(bolunur, l);
    const r = S.requests[bolunur.id]!;
    const oneri = () => ({ ...taslak(r, evaluate(r)).oneri });
    const bas = (act: string) => { k.kok.querySelector<HTMLElement>(`[data-act="${act}"]`)!.click(); };
    const ilk = oneri();
    expect(Object.keys(ilk).sort()).toEqual([K1, K2].sort());
    bas('kr-uygula');
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2), oneri()]).toEqual([QA, QB, {}]);
    await vi.waitFor(() => expect(k.kok.querySelector('[data-act="kr-geri-al"]')).not.toBeNull());
    bas('kr-geri-al');
    expect(oneri()).toEqual(ilk);
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2)]).toEqual([ilk[K1], ilk[K2]]);
    dagilimiTaslagaAktar(r, { [K1]: QB, [K2]: QB });
    expect([seciliTeklif(r, K1), seciliTeklif(r, K2), oneri()]).toEqual([QB, QB, {}]);
    k.kapat();
  });
});
