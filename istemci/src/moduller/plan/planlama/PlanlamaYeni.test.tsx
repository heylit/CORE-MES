import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ILETISI } from '../../../ortak/rota/yeni-ekran.tsx';
import { MALIYET_ANAHTARLARI, ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import { GORUNUM_KAYITLARI } from './gorunumler.ts';
import { KOKPITTE_KUR_NOTU } from './kokpitte.ts';
import { CALISMA_KAYDI, KAPISIZ, MALIYETSIZ, PLANLAMASIZ, YONETICI, ac, sunucuKur } from './test-ortak.tsx';

// Testler yer tutucu metnine bağlı değildir: görünüm kabın `data-gorunum`'undan, şerit sekmelerden okunur (parça teslim edilince değişmezler).
const MENU = ONERILEN_IKINCI_MENU.gruplar[0].maddeler;
// Ayrı rotalı raporlar dışındaki her madde iskeletin görünümüdür (4246).
const RAPORLAR: readonly string[] = ['raporlar'];
interface Madde { anahtar: string; baslik: string; islem: string; bolumler?: readonly { anahtar: string; islem?: string }[] }
const TUM_MADDELER = ONERILEN_IKINCI_MENU.gruplar.flatMap((g): readonly Madde[] => g.maddeler);
const kap = () => document.querySelector('[data-gorunum]');

// Sekmeli sayfaların bölümleri aynı parçadan yüklenir (Siparişler ve Termin riski siparis/index'ten). Bir test bittiğinde parça hâlâ
// yükleniyorsa sonraki testin aynı parçayı istemesi test koşucusunda (vitest modül yükleyicisi) yarım modül döndürebilir; tarayıcıda olmaz.
// Parçalar testlerden önce bir kez yüklenir.
beforeAll(async () => {
  await Promise.all([import('./bolumlu-sayfalar.tsx'), import('./siparis/index.tsx'), import('./sevkiyat/index.tsx'), import('./malzeme/index.tsx'),
    import('./maliyet/index.tsx'), import('./ufuk/index.tsx')]);
}, 30000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('PlanlamaYeni', () => {
  it('kök adres Planlama motoru görünümüdür; görünüm sırası ikinci menünündür; kayıt varken açılış yalnız okur', async () => {
    const istekler = sunucuKur(YONETICI, [CALISMA_KAYDI]);
    ac('/plan/plan');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('plan'); }, { timeout: 10000 });
    expect(screen.getByTestId('adres').textContent).toBe('/plan/plan');
    // Motor menüde değildir (4246): görünümü menünün sonunda menü dışı kayıttır, adresi yine açılır.
    expect(GORUNUM_KAYITLARI.map((k) => k.baslik)).toEqual([...TUM_MADDELER.filter((m) => !RAPORLAR.includes(m.anahtar)).map((m) => m.baslik), 'Motor tahtası']);
    expect(TUM_MADDELER.map((m) => m.anahtar)).not.toContain('plan');
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
    expect(istekler).toEqual(expect.arrayContaining(['GET /recete-rota/ben', 'GET /recete-rota/kayitlar', 'GET /plan/planlama-kaynagi', 'GET /plan/senaryolar']));
  }, 20000);

  it('görünüm adresle açılır, adres eski ekranın anahtarıdır; /plan/plan eski bağlantı olarak motoru açar', async () => {
    sunucuKur(YONETICI);
    ac('/plan/ayarlar');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('ayarlar'); }, { timeout: 10000 });
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(YONETICI);
    ac('/plan/plan');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('plan'); }, { timeout: 10000 });
  }, 20000);

  it('1395 a: kayıt yoksa açılış yazmaz; yazabilen düğmeyle boş çalışmayı kurdurur ve yeniden okunur; yazamayana düğme çıkmaz', async () => {
    const istekler = sunucuKur(YONETICI);
    ac('/plan/plan');
    const dugme = await screen.findByRole('button', { name: 'Planlama çalışmasını aç' }, { timeout: 10000 });
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
    fireEvent.click(dugme);
    await waitFor(() => { expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual(['POST /plan/planlama-calismasi/olustur']); }, { timeout: 10000 });
    await waitFor(() => { expect(istekler.filter((i) => i === 'GET /plan/planlama-calismasi')).toHaveLength(2); }, { timeout: 10000 });
    cleanup(); vi.unstubAllGlobals();
    const okuyan = sunucuKur(MALIYETSIZ);
    ac('/plan/plan');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('plan'); }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: 'Planlama çalışmasını aç' })).toBeNull();
    expect(okuyan.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);

  it('plan şeridi motor dışındaki her sayfanın üstündedir; ekran sekmesi taşımaz, motorda tek şerit vardır (497/10 a, 3308-2 a)', async () => {
    sunucuKur(YONETICI);
    ac('/plan/malzeme');
    const cubuk = await screen.findByRole('toolbar', { name: 'Plan çubuğu' }, { timeout: 10000 });
    for (const ad of ['Motor', 'Stüdyo', 'Veri', 'Geçmiş']) expect(within(cubuk).queryByRole('button', { name: ad })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(YONETICI);
    ac('/plan/plan');
    await screen.findByRole('toolbar', { name: 'Plan çubuğu' }, { timeout: 10000 });
    expect(screen.getAllByRole('toolbar', { name: 'Plan çubuğu' })).toHaveLength(1);
  }, 20000);

  it('4246: Malzeme ve Maliyet sekmeli maddedir; eski adres yeni sekmesini açar, sekme adresi değiştirir', async () => {
    for (const eski of ['ysiparis', 'sevkiyat', 'malzplan', 'terminler', 'maliyet', 'giderler', 'denge']) expect(MENU.map((m) => m.anahtar as string)).not.toContain(eski);
    sunucuKur(YONETICI);
    ac('/plan/terminler');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/malzeme'); }, { timeout: 10000 });
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('terminler'); }, { timeout: 10000 });
    const sekmeler = await screen.findByRole('tablist', { name: 'Malzeme bölümleri' }, { timeout: 10000 });
    expect(within(sekmeler).getByRole('tab', { name: /Malzeme ve fason terminleri/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /İhtiyaç ve satın alma/ }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/malzeme'); }, { timeout: 10000 });
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('malzplan'); }, { timeout: 10000 });
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(YONETICI);
    ac('/plan/giderler');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('giderler'); }, { timeout: 10000 });
    expect(await screen.findByRole('tablist', { name: 'Maliyet bölümleri' }, { timeout: 10000 })).toBeTruthy();
  }, 30000);

  // 4246: Plan Kokpit'te kurulur; boş sayfalardaki "Planı kur" salt okunur Motor'a değil Kokpit'e gider.
  it("4246: Siparişler, Terminler ve Termin ve kâr'da Planı kur Kokpit'i açar", async () => {
    for (const [adres, parca] of [['/plan/siparisler?eski=ysiparis', 'ysiparis'], ['/plan/malzeme?bolum=terminler', 'terminler'], ['/plan/siparisler?eski=denge', 'denge']] as const) {
      sunucuKur(YONETICI);
      ac(adres);
      const kap_ = await waitFor(() => { const e = document.querySelector<HTMLElement>(`[data-parca="${parca}"]`); expect(e).not.toBeNull(); return e!; }, { timeout: 10000 });
      const kur = within(kap_).getByRole('button', { name: 'Planı kur' });
      // Düğme planı kendisi kurmaz; ipucu Kokpit'e gittiğini söyler (Arayüz D4a).
      expect(kur.getAttribute('title')).toBe(KOKPITTE_KUR_NOTU);
      fireEvent.click(kur);
      await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, { timeout: 10000 });
      await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('kokpit'); }, { timeout: 10000 });
      cleanup(); vi.unstubAllGlobals();
    }
  }, 40000);

  it('3038: Kapasite tek menü maddesidir; eski Ek mesai, Fason, Ufuk ve Yıllık plan adresleri onun bölümünü açar, bölüm sekmeyle değişir', async () => {
    expect(MENU.map((m) => m.anahtar)).toContain('kapasite');
    for (const eski of ['mesaiplan', 'fasonplan', 'ufuk', 'yillik']) expect(MENU.map((m) => m.anahtar as string)).not.toContain(eski);
    sunucuKur(YONETICI, [CALISMA_KAYDI]);
    ac('/plan/mesaiplan');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/kapasite'); }, { timeout: 10000 });
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('mesaiplan'); }, { timeout: 10000 });
    const sekmeler = await screen.findByRole('tablist', { name: 'Kapasite bölümleri' }, { timeout: 10000 });
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /Yük haritası/ }));
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('ufuk'); });
    fireEvent.click(within(sekmeler).getByRole('tab', { name: /Yıllık plan/ }));
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('yillik'); });
  }, 30000);

  it('5121: eski sipariş adresleri Satış siparişleri sayfasına gider; eski ekranlar yalnız "Eski görünüm" adresinde açılır', async () => {
    for (const [eski, basili] of [['/plan/ysiparis', 'Liste'], ['/plan/sevkiyat', 'Takvim'], ['/plan/siparisler?bolum=sevkiyat', 'Takvim'], ['/plan/siparisler?bolum=ysiparis', 'Liste'],
      ['/plan/denge', 'Maliyet'], ['/plan/maliyetler?bolum=denge', 'Maliyet']] as const) {
      sunucuKur(YONETICI, [CALISMA_KAYDI]);
      ac(eski);
      const gecis = await screen.findByRole('group', { name: 'Görünüm' }, { timeout: 10000 });
      expect(within(gecis).getByRole('button', { name: basili }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByTestId('adres').textContent).toBe('/plan/siparisler');
      expect(kap()?.getAttribute('data-gorunum')).toBe('siparisler');
      // Planın durumu sayfanın kendi başlığındadır; üstüne plan çubuğu ve değişiklik şeridi konmaz.
      expect(screen.queryByRole('toolbar', { name: 'Plan çubuğu' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'Değişiklik akışı' })).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
    sunucuKur(YONETICI, [CALISMA_KAYDI]);
    ac('/plan/siparisler?eski=sevkiyat');
    fireEvent.click(await screen.findByRole('link', { name: 'Yeni Satış siparişleri sayfasına dön' }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Satış siparişleri' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('bilinmeyen görünüm adresi kök görünüme döner', async () => {
    sunucuKur(YONETICI);
    ac('/plan/yok');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, { timeout: 10000 });
  }, 20000);

  it('maliyet okuması olmayan kişide maliyet görünümleri şeritte yoktur, adresle açılmaz (izinli ve reddedilen)', async () => {
    sunucuKur(MALIYETSIZ);
    ac('/plan/maliyet');
    expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', {}, { timeout: 10000 })).toBeTruthy();
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan/maliyetler'); }, { timeout: 10000 });
    // Maliyet maddesi ve sekmeleri (4246) maliyet okuması ister; 'denge' yerine geçen sipariş maliyeti (5121) maddesinden dar yetkilidir.
    for (const a of MALIYET_ANAHTARLARI.filter((x) => x !== 'denge')) {
      expect(TUM_MADDELER.find((m) => m.anahtar === a || m.bolumler?.some((b) => b.anahtar === a) === true)?.islem).toBe('finans.maliyet-oku');
    }
    expect(TUM_MADDELER.flatMap((m) => m.bolumler ?? []).find((b) => b.anahtar === 'siparis-maliyeti')?.islem).toBe('finans.maliyet-oku');
    for (const a of ['/plan/denge', '/plan/maliyetler?bolum=denge', '/plan/siparisler?bakis=maliyet', '/plan/siparisler?eski=denge']) {
      cleanup(); vi.unstubAllGlobals(); sunucuKur(MALIYETSIZ, [CALISMA_KAYDI]); ac(a);
      expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', {}, { timeout: 10000 }), a).toBeTruthy();
      expect(screen.queryByRole('group', { name: 'Görünüm' })).toBeNull();
    }
  }, 20000);

  it('planlama okuması olmayan kişi ekranı açamaz ve hiçbir planlama ucunu sormaz', async () => {
    const istekler = sunucuKur(PLANLAMASIZ);
    ac('/plan/plan');
    expect(await screen.findByText('Planlama sayfalarını görme yetkiniz yok.', {}, { timeout: 10000 })).toBeTruthy();
    expect(istekler.filter((i) => i !== 'GET /oturum')).toEqual([]);
  }, 20000);

  it('659 a: ekran yönetici kapısı istemez; planlama işlemi olan kişi açar', async () => {
    sunucuKur(KAPISIZ);
    ac('/plan/plan');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('plan'); }, { timeout: 10000 });
    expect(screen.queryByText(YENI_EKRAN_ILETISI)).toBeNull();
  }, 20000);

  it('zorunlu okuma düşerse hata ve yeniden deneme gösterilir; isteğe bağlı okuma düşerse ekran açılır', async () => {
    sunucuKur(YONETICI, [], { ret: (y) => y === '/recete-rota/kayitlar' });
    ac('/plan/plan');
    expect(await screen.findByText('Bu işlem için yetkiniz yok.', {}, { timeout: 10000 })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(YONETICI, [], { ret: (y) => y === '/plan/senaryolar' });
    ac('/plan/plan');
    await waitFor(() => { expect(kap()?.getAttribute('data-gorunum')).toBe('plan'); }, { timeout: 10000 });
  }, 20000);
});
