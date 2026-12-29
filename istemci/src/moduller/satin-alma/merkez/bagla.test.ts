import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S, V, persistUndoable, scheduleRender, UNDO } from './store.ts';
import { acikPencereOku, openModal, toast } from './ui.ts';
import { YENILEME_MS, acilisOku, ayrintidanDon, hedefAdres, merkezAc, merkezAdresi, merkeziBagla, sayfaYolu } from './bagla.ts';
import { go } from './ui.ts';
import { render } from './views.ts';
import { ekranliBagla } from './test-ekrani.ts';
import { SIPARIS_PENCERESI, siparisVerKapat } from './siparis-penceresi.ts';

const talep = (id: string, no: string): Talep => ({
  id, no, baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null,
  notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000c1', katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '2', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
});
const acilis = (talepler: Talep[]): AcilisCevabi => ({
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler, tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const ILK = '00000000-0000-4000-8000-000000000101';
const IKINCI = '00000000-0000-4000-8000-000000000102';
const YENI = '00000000-0000-4000-8000-000000000102';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('Merkez bağlama', () => {
  // Karar 102 a: Ctrl K yalnız kabuğun ortak paletidir; satın alma tuşu almaz, kendi arama kutusu yerinde kalır.
  it('Ctrl K kabuğa bırakılır: tuş durdurulmaz, odak satın alma aramasına geçmez; arama kutusu yerinde', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    const icerik = kok.querySelector<HTMLElement>('#main')!;
    for (const ayar of [{ ctrlKey: true }, { metaKey: true }]) {
      const tus = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...ayar });
      icerik.dispatchEvent(tus);
      expect(tus.defaultPrevented).toBe(false);
    }
    expect(document.activeElement?.id).not.toBe('gsearch');
    expect(kok.querySelector('#gsearch')).not.toBeNull();
    kapat();
  });

  // 3573: yapışkan öğe yalnız akıştaki yerinden sonra yapışır; ekranın altındaki şerit uzun ayrıntıda içeriğin ortasında çiziliyordu.
  it('kimlik şeridi üst çubuğun hemen altında, ekranın önündedir', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    const sira = [...kok.querySelector('.mainwrap')!.children].map((e) => e.id || e.className);
    expect(sira.slice(0, 3)).toEqual(['topbar', 'sa-serit', 'sa-ekran']);
    kapat();
  });
  it('ekran yeniden açılınca başka sayfada açılan talep sunucudan alınır; yenileme düşerse eldeki talepler kalır', async () => {
    const cevaplar = [() => json(200, acilis([talep(ILK, 'ST-2026-001')])), () => json(200, acilis([talep(ILK, 'ST-2026-001'), talep(YENI, 'ST-2026-002')])),
      () => json(500, { hata: { kod: 'SUNUCU', ileti: 'x' } })];
    // Onaylı liste (3279 a) ve onay bütçesi (4947) ayrı isteklerdir; sayım yalnız açılış isteğini sayar.
    const ayri = (adres: string) => adres.includes('/satin-alma-onayli-liste') || adres.includes('/satin-alma-onay-butcesi');
    const f = vi.fn(async (adres: string) => (ayri(adres) ? json(200, {}) : cevaplar.shift()!()));
    const acilisSayisi = () => f.mock.calls.filter(([adres]) => !ayri(adres)).length;
    vi.stubGlobal('fetch', f);
    const ac = () => {
      const kok = document.createElement('div');
      document.body.append(kok);
      return merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    };
    let kapat = ac();
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    kapat();
    // Ana sayfadan ya da Taleplerim'den talep açıldı; kullanıcı satın almaya döner.
    kapat = ac();
    await vi.waitFor(() => expect(Object.keys(S.requests).sort()).toEqual([ILK, YENI]));
    kapat();
    kapat = ac();
    await vi.waitFor(() => expect(acilisSayisi()).toBe(3));
    await new Promise((r) => setTimeout(r, 0));
    expect(Object.keys(S.requests).sort()).toEqual([ILK, YENI]);
    expect(document.querySelector('[data-sa-merkez] #main')?.textContent).not.toContain('Sunucuya bağlanılamadı');
    kapat();
  });

  it('açık ekran başkasının açtığı talebi kendiliğinden alır; kullanıcı yazarken ya da pencere açıkken yenilemez; kapanınca durur', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let talepler = [talep(ILK, 'ST-2026-001')];
    const f = vi.fn(async () => json(200, acilis(talepler)));
    vi.stubGlobal('fetch', f);
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    // Bir yükleme açılış ve onaylı liste olmak üzere iki istektir; ilk yükleme bitmeden sayılırsa sonuç önceki testin bıraktığı
    // duruma (ilk bağlama mı, yeniden bağlama mı) bağlı kalır. Yalnız açılış istekleri sayılır, ilk yüklemenin bitmesi beklenir.
    const acilisSayisi = () => f.mock.calls.filter((c) => String((c as unknown[])[0]).includes('/satin-alma-acilis')).length;
    await vi.waitFor(() => expect(f.mock.calls.some((c) => String((c as unknown[])[0]).includes('/satin-alma-onayli-liste'))).toBe(true));
    const once = acilisSayisi();
    talepler = [...talepler, talep(YENI, 'ST-2026-002')];
    // Kullanıcı arama kutusuna yazıyor: yenileme beklenir.
    const ara = kok.querySelector<HTMLInputElement>('#gsearch')!;
    ara.focus();
    vi.advanceTimersByTime(YENILEME_MS);
    expect(acilisSayisi()).toBe(once);
    ara.blur();
    // Pencere açık: yenileme beklenir.
    const pencere = document.querySelector('#modal-root')!;
    pencere.append(document.createElement('div'));
    vi.advanceTimersByTime(YENILEME_MS);
    expect(acilisSayisi()).toBe(once);
    pencere.innerHTML = '';
    vi.advanceTimersByTime(YENILEME_MS);
    await vi.waitFor(() => expect(Object.keys(S.requests).sort()).toEqual([ILK, YENI]));
    expect(acilisSayisi()).toBe(once + 1);
    kapat();
    vi.advanceTimersByTime(YENILEME_MS * 3);
    expect(acilisSayisi()).toBe(once + 1);
  });

  // 1237: Ctrl K sonucu talebi adresle açar. 2405 a: eski yeni talep adresi merkezde pencere açmaz.
  // 4417 T7c: "Bugün" kalktı; merkezin ana adımı satın almacıda ve talep edende Talepler'e, onaylayanda Onaylar'a gider.
  it('4417 T7c: ana adım (dash) satın almacıyı Talepler\'e, onaylayanı Onaylar\'a götürür; talep ayrıntısı geldiği yolda kalır', () => {
    expect([sayfaYolu('dash', 'buyer'), sayfaYolu('dash', 'requester'), sayfaYolu('dash', 'approver')]).toEqual(['/satin-alma/talepler', '/satin-alma/talepler', '/satin-alma/onaylar']);
    expect(hedefAdres('dash', null, 'buyer', '/satin-alma/talepler')).toBe('/satin-alma/talepler');
    expect(hedefAdres('request', 'a&b', 'buyer', '/satin-alma/talepler')).toBe('/satin-alma/talepler?talep=a%26b');
  });

  it('açılış adresi: talep ayrıntısı bölümüyle açılır; bilinmeyen bölüm yok sayılır; yeni talep adresi yok sayılır', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    expect(acilisOku(new URLSearchParams(''))).toBeNull();
    expect(acilisOku(new URLSearchParams(`talep=${ILK}&bolum=boyle-yok`))).toEqual({ talep: ILK, bolum: null });
    expect(acilisOku(new URLSearchParams('yeni=talep'))).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    const gidilen: [string, boolean][] = [];
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: (y, yerine) => { gidilen.push([y, yerine === true]); } });
    merkezAc(acilisOku(new URLSearchParams(`talep=${ILK}&bolum=order`))!);
    // 4467, 4681: veri gelmeden açılış bekler; talep sipariş verilecek durumda değilse veri gelince talebin sayfasına gider. Adres
    // geçmişte yerine yazılır: geri tuşu yönlendiren adrese dönmez.
    await vi.waitFor(() => expect(gidilen).toContainEqual([`/satin-alma/talepler?talep=${ILK}`, true]));
    expect(kok.querySelector('.sa-adim-govde, .sa-sade-talep')).toBeNull();
    expect(kok.querySelector('[data-act="new-request"]')).toBeNull();
    kapat();
  });

  it('4443: Siparişler sayfasında adresteki talep sipariş adımıyla, Teklifler sayfasında teklif toplamayla açılır', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    let kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'orders', yol: '/satin-alma/siparisler', git: () => {} });
    merkezAdresi(acilisOku(new URLSearchParams(`talep=${ILK}&bolum=order`)));
    // 4467 D4b: sipariş verilmemiş talep Siparişler'de açılmaz; talebin sayfasına (Talepler) gider.
    await vi.waitFor(() => expect(window.location.pathname + window.location.search).toBe(`/satin-alma/talepler?talep=${ILK}`));
    kapat();
    kok.innerHTML = '';
    kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'rfqs', yol: '/satin-alma/teklifler', git: () => {} });
    merkezAdresi(acilisOku(new URLSearchParams(`talep=${ILK}&bolum=quotes`)));
    await vi.waitFor(() => expect(kok.querySelector('.sa-teklif-toplama')).not.toBeNull());
    expect([V.page, V.id]).toEqual(['request', ILK]);
    expect(kok.querySelector('#sa-ekran')?.textContent).toContain('ST-2026-001');
    expect(kok.querySelector('#main .sa-adim-govde')).toBeNull();
    kapat();
  });

  it('4763, 5237: Logo belgesinin adresi (?logo=) ve listenin araması yenilemede ve merkezin çiziminde korunur; başka adres listeye düzeltilir', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    for (const [adres, beklenen] of [['/satin-alma/siparisler?logo=701', []], ['/satin-alma/siparisler?ara=ORN', []], ['/satin-alma/siparisler?logo=701&ara=ORN&onayli-ara=B', []],
      ['/satin-alma/siparisler?ara=ORN&baska=1', ['/satin-alma/siparisler']], ['/satin-alma/siparisler?baska=1', ['/satin-alma/siparisler']]] as const) {
      window.history.replaceState(null, '', adres);
      S.requests = {};
      const kok = document.createElement('div');
      document.body.append(kok);
      const gidilen: string[] = [];
      const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'orders', yol: '/satin-alma/siparisler', git: (y) => { gidilen.push(y); } });
      await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
      scheduleRender();
      await new Promise((r) => { setTimeout(r, 50); });
      expect([...new Set(gidilen)]).toEqual(beklenen);
      kapat();
    }
    window.history.replaceState(null, '', '/');
  });

  // 2412: talep ayrıntısı adreste durur; tarayıcının geri tuşu listeye döner, ileri tuşu ve yenileme ayrıntıyı yeniden açar.
  // 4681: Talepler'deki talep React sayfasıdır; merkezin yerinde açtığı talep Teklifler'dedir (teklif toplama).
  it('talep ayrıntısı adrese ?talep= ile yazılır; geri tuşu ve geri düğmesi listeye döner; adresle açılış ayrıntıyı açar', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', '/satin-alma/teklifler');
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001'), talep(IKINCI, 'ST-2026-002')]))));
    const gidilen: [string, boolean][] = [];
    const git = (y: string, yerine?: boolean) => { gidilen.push([y, yerine === true]); if (yerine) window.history.replaceState(null, '', y); else window.history.pushState(null, '', y); };
    let kok = document.createElement('div');
    document.body.append(kok);
    let kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'rfqs', yol: '/satin-alma/teklifler', git });
    await vi.waitFor(() => expect(Object.keys(S.requests).sort()).toEqual([ILK, IKINCI]));
    go('request', ILK);
    expect(gidilen.at(-1)).toEqual([`/satin-alma/teklifler?talep=${ILK}`, false]);
    await vi.waitFor(() => expect(kok.querySelector('.tc-sbaslik-geri')?.textContent).toContain('Tekliflere dön'));
    // Bölüm değişince geçmişe kayıt eklenmez.
    const kayit = gidilen.length;
    go('request', ILK, 'log');
    expect(gidilen.length).toBe(kayit);
    // Tarayıcının geri tuşu: adreste talep kalmaz, liste açılır.
    window.history.replaceState(null, '', '/satin-alma/teklifler');
    merkezAdresi(null);
    expect([V.page, V.id]).toEqual(['rfqs', null]);
    // İleri tuşu: adresteki talep yeniden açılır.
    window.history.replaceState(null, '', `/satin-alma/teklifler?talep=${ILK}`);
    merkezAdresi({ talep: ILK, bolum: null });
    expect([V.page, V.id]).toEqual(['request', ILK]);
    // Adresle açılan ayrıntının geri düğmesi geçmişe değil listeye gider.
    const geri = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    ayrintidanDon();
    expect(geri).not.toHaveBeenCalled();
    expect(V.page).toBe('rfqs');
    // İçeriden açılan ayrıntının geri düğmesi tarayıcı geçmişinde bir adım döner.
    go('request', ILK);
    ayrintidanDon();
    expect(geri).toHaveBeenCalledTimes(1);
    // Talepten talebe geçilince "Tekliflere dön" önceki talebe değil listeye gider.
    window.history.replaceState(null, '', '/satin-alma/teklifler');
    merkezAdresi(null);
    go('request', ILK);
    go('request', IKINCI);
    ayrintidanDon();
    expect(geri).toHaveBeenCalledTimes(1);
    expect(V.page).toBe('rfqs');
    kapat();
    // Yenileme: adreste talep varken ekran ayrıntıyla açılır.
    window.history.replaceState(null, '', `/satin-alma/teklifler?talep=${ILK}`);
    V.page = 'rfqs'; V.id = null;
    kok = document.createElement('div');
    document.body.append(kok);
    kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'rfqs', yol: '/satin-alma/teklifler', git });
    expect([V.page, V.id]).toEqual(['request', ILK]);
    kapat();
    window.history.replaceState(null, '', '/');
  });

  it('menüden başka sayfaya geçilirken gelen çizim kişiyi açık talebe geri döndürmez', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', `/satin-alma/teklifler?talep=${ILK}`);
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const git = vi.fn();
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'rfqs', yol: '/satin-alma/teklifler', git });
    await vi.waitFor(() => expect(S.requests[ILK]).toBeDefined());
    git.mockClear();
    window.history.replaceState(null, '', '/satin-alma/talepler');
    render();
    expect(git).not.toHaveBeenCalled();
    kapat();
    window.history.replaceState(null, '', '/');
  });

  // 4681: Siparişler'deki adres (sipariş, sipariş penceresi) talebin durumuna göre çözülür; geri tuşu yönlendiren adrese dönmez.
  const TEKLIF = '00000000-0000-4000-8000-0000000000e1';
  const kararli = (durum: 'onayda' | 'siparis_verildi'): Talep => ({
    ...talep(ILK, 'ST-2026-001'), durum,
    teklifler: [{ id: TEKLIF, firmaId: 41, firmaAdi: 'Deneme Tedarik', tarih: '2026-10-13', gecerlilik: null, paraBirimi: 'TRY', fiyatlar: [{ kalemId: '00000000-0000-4000-8000-0000000000c1', birimFiyat: '10' }] } as never],
    karar: { mod: 'tek', teklifId: TEKLIF, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'Deneme Alıcı', kararTarihi: '2026-10-14', ogrenilenler: '', sabitKurlar: [], siparisler: [], kurKilidi: null } as never,
    onaylar: [{ id: 1, onaylayanKisiId: 9, onaylayanAdi: 'Deneme Onaycı', sonuc: 'onay', not: '', zaman: '2026-10-15T08:00:00.000Z' } as never],
  });
  const siparislerdeAc = async (t: Talep, adres: string) => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    // Önceki testin açık talebi kalmasın: ekran adresten açılır.
    V.page = 'orders'; V.id = null; V.tab = null; V.siparis = null;
    window.history.replaceState(null, '', adres);
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([t]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    const gidilen: [string, boolean][] = [];
    const git = (y: string, yerine?: boolean) => { gidilen.push([y, yerine === true]); window.history.replaceState(null, '', y); };
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'orders', yol: '/satin-alma/siparisler', git });
    merkezAdresi(acilisOku(new URLSearchParams(window.location.search)));
    await vi.waitFor(() => expect(S.requests[ILK]).toBeDefined());
    return { gidilen, kapat: () => { kapat(); window.history.replaceState(null, '', '/'); } };
  };

  it('4681: adresteki sipariş duruyorsa siparişin sayfası açık kalır; artık yoksa talebin sayfasına düşer', async () => {
    const duran = await siparislerdeAc(kararli('siparis_verildi'), `/satin-alma/siparisler?talep=${ILK}&siparis=${TEKLIF}`);
    await new Promise((r) => setTimeout(r, 0));
    expect([V.page, V.id, V.siparis]).toEqual(['request', ILK, TEKLIF]);
    expect(duran.gidilen).toEqual([]);
    duran.kapat();
    const olmayan = await siparislerdeAc(kararli('siparis_verildi'), `/satin-alma/siparisler?talep=${ILK}&siparis=00000000-0000-4000-8000-0000000000e9`);
    await vi.waitFor(() => expect(olmayan.gidilen).toContainEqual([`/satin-alma/talepler?talep=${ILK}`, true]));
    olmayan.kapat();
  });

  it('4681: adresten açılan sipariş penceresinde adres listeninkiyle yerine yazılır; geri tuşu pencereyi yeniden açmaz', async () => {
    const { gidilen, kapat } = await siparislerdeAc(kararli('onayda'), `/satin-alma/siparisler?talep=${ILK}&bolum=order`);
    await vi.waitFor(() => expect(SIPARIS_PENCERESI.talepId).toBe(ILK));
    await vi.waitFor(() => expect(gidilen.at(-1)).toEqual(['/satin-alma/siparisler', true]));
    expect(gidilen.filter(([, yerine]) => !yerine)).toEqual([]);
    expect([V.page, V.id]).toEqual(['orders', null]);
    siparisVerKapat();
    kapat();
  });

  // 2422: onay ekranı da Onaylar yolunda ?talep= ile durur; geri düğmesi Onaylar listesine döner.
  it('onaylayanın ayrıntısı /satin-alma/onaylar?talep= adresinde; geri tuşu listeye döner', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', '/satin-alma/onaylar');
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const gidilen: string[] = [];
    const git = (y: string, yerine?: boolean) => { gidilen.push(y); if (yerine) window.history.replaceState(null, '', y); else window.history.pushState(null, '', y); };
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'approver', sayfa: 'dash', yol: '/satin-alma/onaylar', git });
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    go('request', ILK);
    expect(gidilen.at(-1)).toBe(`/satin-alma/onaylar?talep=${ILK}`);
    await vi.waitFor(() => expect(kok.querySelector('[data-act="ayrinti-geri"]')?.textContent).toContain('Onay bekleyenlere dön'));
    window.history.replaceState(null, '', '/satin-alma/onaylar');
    merkezAdresi(null);
    expect([V.page, V.id]).toEqual(['dash', null]);
    kapat();
    window.history.replaceState(null, '', '/');
  });

  // 2165: pencere ortak pencerenin yapısıyla, bildirim ve geri al kabuğun ortak bildirimiyle çizilir.
  it('pencere ortak pencere bölmeleriyle açılır; kapat düğmesi ve perde kapatır, yapışkan perde kapatmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    // Kök ortak pencere gibi gövdededir: kabuğun üst çubuğu perdenin altında kalır.
    expect(document.querySelector('#modal-root')!.parentElement).toBe(document.body);
    expect(kok.querySelector('#modal-root')).toBeNull();
    openModal('<div class="mh"><h2>Deneme</h2></div><div class="mb"><input id="ilk"></div><div class="mf"><button data-act="close">Vazgeç</button></div>', true);
    const pencere = document.querySelector<HTMLElement>('#modal-root > .tc-perde > .tc-pencere.tc-pencere-orta.sa-pencere-dar')!;
    expect(pencere.getAttribute('role')).toBe('dialog');
    expect(pencere.querySelector('.mh')!.classList.contains('tc-pencere-ust')).toBe(true);
    expect(pencere.querySelector('.mb')!.classList.contains('tc-pencere-govde')).toBe(true);
    expect(pencere.querySelector('.mf')!.classList.contains('tc-pencere-alt')).toBe(true);
    const baslik = pencere.querySelector('h2')!;
    expect(baslik.classList.contains('tc-pencere-baslik')).toBe(true);
    expect(pencere.getAttribute('aria-labelledby')).toBe(baslik.id);
    expect(document.activeElement?.id).toBe('ilk');
    pencere.querySelector<HTMLElement>('.tc-pencere-kapat')!.click();
    expect(document.querySelector('#modal-root')!.innerHTML).toBe('');
    openModal('<div class="mh"><h2>Yapışkan</h2></div><div class="mb"></div>', false, true);
    document.querySelector<HTMLElement>('.tc-perde')!.click();
    expect(document.querySelector('.tc-pencere')).not.toBeNull();
    openModal('<div class="mh"><h2>Serbest</h2></div><div class="mb"></div>', 'wide');
    expect(document.querySelector('.tc-pencere.sa-pencere-genis')).not.toBeNull();
    document.querySelector<HTMLElement>('.tc-perde')!.click();
    expect(document.querySelector('#modal-root')!.innerHTML).toBe('');
    // Merkez çözülürken açık kalan pencere de kalkar; kalan izi "kaydedilmedi" diye sordurmaz.
    openModal('<div class="mh"><h2>Yarım</h2></div><div class="mb"></div>');
    expect(acikPencereOku()?.baslik).toBe('Yarım');
    kapat();
    expect(document.querySelector('#modal-root')).toBeNull();
    expect(acikPencereOku()).toBeNull();
  });

  it('bildirim ve geri al ortak bildirime gider; Geri al eylemi işlemi geri alır, eski iskelet alanları yok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, acilis([talep(ILK, 'ST-2026-001')]))));
    const bildirimler: { ton: string; mesaj: string; eylem?: { etiket: string; yap: () => void } }[] = [];
    const kaldirilan: number[] = [];
    const bildirim = {
      bildir: (ton: 'tamam' | 'bilgi' | 'hata', mesaj: string, secenek?: { eylem?: { etiket: string; yap: () => void } }) => { bildirimler.push({ ton, mesaj, eylem: secenek?.eylem }); return bildirimler.length; },
      kaldir: (no: number) => { kaldirilan.push(no); },
    };
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = merkeziBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, bildirim });
    await vi.waitFor(() => expect(Object.keys(S.requests)).toEqual([ILK]));
    expect(kok.querySelector('#toast')).toBeNull();
    expect(kok.querySelector('#undo')).toBeNull();
    persistUndoable('requests', ILK, null, 'Talep silindi');
    expect(S.requests[ILK]).toBeUndefined();
    const geriAl = bildirimler.at(-1)!;
    expect([geriAl.ton, geriAl.mesaj, geriAl.eylem?.etiket]).toEqual(['tamam', 'Talep silindi', 'Geri al']);
    geriAl.eylem!.yap();
    expect(UNDO.pending).toBeNull();
    expect(S.requests[ILK]).toBeDefined();
    expect(kaldirilan).toEqual([bildirimler.indexOf(geriAl) + 1]);
    expect(bildirimler.at(-1)).toMatchObject({ ton: 'tamam', mesaj: 'Geri alındı' });
    toast('Tedarikçi seçin.');
    expect(bildirimler.at(-1)).toMatchObject({ ton: 'bilgi', mesaj: 'Tedarikçi seçin.' });
    kapat();
    toast('Bağlı değilken');
    expect(bildirimler.at(-1)!.mesaj).toBe('Tedarikçi seçin.');
  });
});
