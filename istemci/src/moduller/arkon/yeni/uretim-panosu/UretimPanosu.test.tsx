import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';
import { depoModulu } from '../veri/depo.ts';
import { haliUnut } from './donus.ts';
import { ornekCevap } from './ornek.ts';
import { sahteHesap } from '../../../../ortak/veri/gorunum-test-ortak.ts';

// 4714: Üretim > Tablo ekranı. Sayılar sunucudan gelir; ekran yalnız okur. Veri uydurmadır (ornek.ts).
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); window.localStorage.clear(); haliUnut(); });

const ac = async (c: UretimPanosuCevabi = ornekCevap(), adres = '/arkon/uretim?bolum=tablo&sutunlar=ozet', sunucu: Parameters<typeof sunucuKur>[1] = {}, kisi: Deneme = YONETICI) => {
  const istekler = sunucuKur(kisi, { ...sunucu, uclar: { 'GET /arkon/uretim-panosu': c, ...sunucu?.uclar } });
  arkonAc(adres);
  const b = await screen.findByRole('region', { name: 'Üretim tablosu' }, { timeout: 15000 });
  const tablo = await within(b).findByRole('table', { name: 'Üretim' }, { timeout: 15000 });
  return { b, tablo, istekler };
};
// İlk sütun ortak tablonun aç/kapa düğmesidir ("Ayrıntı").
const basliklar = (t: HTMLElement) => within(t).getAllByRole('columnheader').map((h) => h.textContent.trim()).slice(1);
// Satırın ilk hücresi: dalın kodu ya da işin emri.
const satirAdlari = (t: HTMLElement) => [...t.querySelectorAll('.tc-up-ad')].map((x) => x.textContent);
const kutu = (b: HTMLElement, ad: RegExp) => within(within(b).getByRole('group', { name: 'Üretim özeti' })).getByRole('button', { name: ad });

describe('Üretim tablosu (4714)', () => {
  it('makineler, altlarında işleri; yalnız okur', async () => {
    const { b, tablo, istekler } = await ac();
    expect(satirAdlari(tablo)).toEqual([
      'ORN-M1ORN Makine 1', '1ORN-UE-1OP 10 · Freze', '2ORN-UE-2OP 10 · Freze', '3ORN-UE-1OP 20 · Torna',
      'ORN-M2ORN Makine 2', '1ORN-UE-1OP 20 · Torna', 'ORN-M3ORN Makine 3', 'ORN-S3Makinesi yok', 'ORN-S2Makinesi belli değil', '1ORN-UE-3OP 10 · Freze',
    ]);
    expect(basliklar(tablo)).toEqual(['Makine / iş', 'Durum', 'Dikkat', 'Parça', 'Hedef', 'Yapılan', 'Plana göre', 'Hazırlık', 'İşlem']);
    expect(kutu(b, /Çalışan makine/).textContent).toBe('Çalışan makine1 / 3OEE %50');
    expect(istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/arkon/uretim'))).toEqual([]);
  }, 30000);

  it('kutu tabloyu kendi kümesine süzer, ikinci basış geri açar', async () => {
    const { b, tablo } = await ac();
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', '2ORN-UE-2OP 10 · Freze']);
    expect(kutu(b, /Hazırlığı eksik iş/).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toHaveLength(10);
  }, 30000);

  it('Emir bakışında iş bir kez yazılır, emir satırında hedef ve yapılan boştur; seçim adreste kalır', async () => {
    const { b, tablo } = await ac();
    fireEvent.click(within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Emir' }));
    await waitFor(() => expect(basliklar(tablo)[0]).toBe('Emir / iş'));
    expect(satirAdlari(tablo)).toEqual(['ORN-UE-1ORN Flanş · ORN-P-1', 'OP 10 · FrezeORN-M1', 'OP 20 · TornaORN-M1, ORN-M2', 'ORN-UE-2ORN Mil · ORN-P-1', 'OP 10 · FrezeORN-M1', 'ORN-UE-3ORN Flanş · ORN-P-1', 'OP 10 · FrezeORN-S2']);
    const hucre = (metin: string, sutun: string) => { const tr = [...tablo.querySelectorAll('tbody tr')].find((r) => r.querySelector('.tc-up-ad')?.textContent.startsWith(metin))!; return tr.querySelectorAll('th, td')[basliklar(tablo).indexOf(sutun) + 1]!.textContent; };
    expect([hucre('ORN-UE-1', 'Hedef'), hucre('ORN-UE-1', 'Yapılan')]).toEqual(['—', '—']);
    expect([hucre('OP 20', 'Hedef'), hucre('OP 20', 'Yapılan')]).toEqual(['50', '10']);
  }, 30000);

  it('art arda iki seçimde ilki kaybolmaz: bakış ve sütunlar birlikte değişir', async () => {
    const { b, tablo } = await ac();
    act(() => {
      within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Kişi' }).click();
      const kutusu = within(b).getByRole<HTMLSelectElement>('combobox', { name: 'Sütunlar' });
      kutusu.value = 'plan';
      kutusu.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => expect(basliklar(tablo)).toEqual(expect.arrayContaining(['Kişi / iş', 'Termin'])));
  }, 30000);

  it('bağlantıdaki seçim açılır', async () => {
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=bakim');
    expect(basliklar(tablo)).toEqual(expect.arrayContaining(['Emir / iş', 'Sonraki bakım']));
  }, 30000);

  it('sütun kümesi seçilir: hazırlıkta yalnız bir işte gereken madde sütun açar', async () => {
    const { b, tablo } = await ac();
    fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: 'hazirlik' } });
    await waitFor(() => expect(basliklar(tablo)).toContain('Paket'));
    expect(basliklar(tablo).filter((x) => !['Makine / iş', 'Durum', 'İşlem'].includes(x))).toEqual(['Hazırlık', 'Gönderme', 'Malzeme', 'Kontrol planı', 'İlk parça', 'Paket']);
  }, 30000);

  it('plan kümesinde terminden sonra biten iş işaretlidir, termini tutan iş işaretsiz', async () => {
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=plan');
    const isaret = within(tablo).getAllByTitle('Plan bitişi terminden sonra');
    expect(isaret).toHaveLength(1);
    expect(isaret[0]!.closest('tr')!.textContent).toContain('ORN Mil');
    expect(within(tablo).getAllByText('24.12.2026')).toHaveLength(4);
  }, 30000);

  it('4714: vardiya, makine satırlarının plan kümesinde sütundur', async () => {
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=plan');
    expect(basliklar(tablo)).toContain('Vardiya');
  }, 30000);

  it('işlemi olmayan kişide kapalı bölümün kutusu, kümesi ve sütunu çizilmez', async () => {
    const { b, tablo } = await ac(ornekCevap(['hazirlik', 'bakim', 'hedef', 'sapma']));
    expect(within(within(b).getByRole('group', { name: 'Üretim özeti' })).getAllByRole('button').map((x) => x.querySelector('span')?.textContent)).toEqual(['Çalışan makine', 'Plansız duruş', 'Açık çağrı']);
    expect(basliklar(tablo)).toEqual(['Makine / iş', 'Durum', 'Dikkat', 'Parça', 'İşlem']);
    expect(within(tablo).getAllByText('Yetki dışı: arıza ve bakım, sapma').length).toBeGreaterThan(0);
    expect(within(b).getAllByRole('option').map((x) => x.textContent)).toEqual(expect.arrayContaining(['Özet', 'Plan', 'Bütün sütunlar']));
    expect(within(b).queryByRole('option', { name: 'Hazırlık' })).toBeNull();
    expect(within(b).queryByRole('option', { name: 'Bakım' })).toBeNull();
  }, 30000);

  it('telefonda iki seçim tek düğmededir; işler kapalı gelir, kutu seçilince aranan iş açılır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const { b, tablo } = await ac();
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', 'ORN-M2ORN Makine 2', 'ORN-M3ORN Makine 3', 'ORN-S3Makinesi yok', 'ORN-S2Makinesi belli değil']);
    fireEvent.click(kutu(b, /Hazırlığı eksik iş/));
    expect(satirAdlari(tablo)).toEqual(['ORN-M1ORN Makine 1', '2ORN-UE-2OP 10 · Freze']);
    fireEvent.click(within(b).getByRole('button', { name: /Satırlar ve sütunlar/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sütunlar: Bakım' }));
    await waitFor(() => expect(basliklar(tablo)).toContain('Sonraki bakım'));
  }, 30000);

  it('terminal iletisi tabloyu tazeler; art arda iletiler tek okumadır, ilgisiz ileti okutmaz', async () => {
    const { istekler } = await ac();
    const okuma = () => istekler.filter((i) => i.yol === '/arkon/uretim-panosu').length;
    const { Bus } = (await depoModulu()) as unknown as { Bus: { yerel(m: { type: string }): void } };
    const ilk = okuma();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => { Bus.yerel({ type: 'messages' }); await vi.advanceTimersByTimeAsync(12_000); });
    expect(okuma()).toBe(ilk);
    await act(async () => { for (let i = 0; i < 5; i++) Bus.yerel({ type: 'progress' }); await vi.advanceTimersByTimeAsync(12_000); });
    expect(okuma()).toBe(ilk + 1);
  }, 30000);

  /* ---- D3: işlemler, pencereler, yarın, TV ---- */
  const TESIS = { wcs: [{ id: 'W1', name: 'ORN Hat' }], sts: [{ id: 'ORN-S1', name: 'ORN İstasyon 1', wc: 'W1', t: 'cnc' }, { id: 'ORN-S2', name: 'ORN İstasyon 2', wc: 'W1', t: 'cnc' }], mcs: [1, 2, 3].map((n) => ({ id: `ORN-M${String(n)}`, name: `ORN Makine ${String(n)}`, st: n === 3 ? 'ORN-S2' : 'ORN-S1' })) };
  const ariza = (id: string, mc: string | undefined, title: string) => ({ kimlik: id, surum: 1, govde: { id, type: 'ariza', st: mc === 'ORN-M3' ? 'ORN-S2' : 'ORN-S1', ...(mc === undefined ? {} : { mc }), title, openedAt: 1_797_000_000_000, status: 'open' } });
  // Hazırla ve Gönder, Hazırlık sayfasını açar; paket eksiksiz olmazsa o sayfa test bitmeden çizilirken düşer.
  const paket = (id: string, status: string) => ({ kimlik: id, surum: 1, govde: {
    id, no: 'ORN-UE-1', op: 'Torna', part: 'ORN Flanş', partNo: 'ORN-P-1', machine: 'ORN-S1', status, target: 100, cycle: 60, due: '', priority: 'normal', material: '', note: '', st: {}, files: [], primary: null, plan: [], steps: [], version: 1, dirty: false, createdAt: 1, updatedAt: 1, by: '',
  } });
  const BELGELER = {
    kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }],
    maint: [ariza('a1', 'ORN-M2', 'İş mili sesi'), ariza('a2', 'ORN-M3', 'Başka makinenin arızası'), ariza('a3', undefined, 'İstasyon arızası'),
      { kimlik: 'p1', surum: 1, govde: { id: 'p1', type: 'plan', mc: 'ORN-M3', st: 'ORN-S2', title: 'Yağ değişimi', everyDays: 30, lastAt: 1_790_000_000_000 } }],
    pkgs: [paket('tmi-ie-13-p1', 'published'), paket('tmi-ie-13-p2', 'published'), paket('tmi-ie-130', 'published')],
    results: [{ kimlik: 'tmi-ie-13-p2', surum: 1, govde: { id: 'tmi-ie-13-p2', state: 'running' } }],
  };
  const yazilan = (l: Awaited<ReturnType<typeof ac>>['istekler'], depo: string) => l.filter((i) => i.yontem === 'POST' && i.yol.startsWith(`/arkon/belgeler/${depo}/`)).map((i) => [i.yol.split('/')[4], (i.govde as { govde: Record<string, unknown> }).govde] as const);
  const satir = (t: HTMLElement, ad: string) => [...t.querySelectorAll<HTMLElement>('tbody tr')].find((r) => r.querySelector('.tc-up-ad')?.textContent.startsWith(ad))!;

  it('işin düğmesi: hazırla paketi açar, süren işte düğme yok', async () => {
    // Adres, tembel yüklenen sayfa gelince değişir; ilk yükleme beklemenin süresine girmesin.
    await import('../hazirlik/Hazirlik.tsx');
    const { tablo } = await ac(ornekCevap(), undefined, { belgeler: BELGELER });
    expect(within(satir(tablo, '1ORN-UE-1')).queryByRole('button', { name: /Hazırla|Gönder|Geri çek/ })).toBeNull();
    fireEvent.click(within(satir(tablo, '2ORN-UE-2')).getByRole('button', { name: 'Hazırla: ORN-UE-2 OP 10' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/arkon/hazirlik/tmi-ie-12'));
  }, 30000);

  it('4714: eksik madde hücresi paketi o maddenin sekmesinde açar, "Üretim tablosu" aynı görünüme döner; tamam madde düğme değildir', async () => {
    const c = ornekCevap();
    const m = [{ madde: 'malzeme' as const, hal: 'tamam' as const }, { madde: 'talimat' as const, hal: 'uyari' as const }];
    const { tablo } = await ac({ ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 12 ? { ...h, maddeler: m, eksik: 0, uyari: 1, tamam: 1, gerekli: 2 } : h)) } },
      '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=hazirlik', { belgeler: { ...BELGELER, pkgs: [paket('tmi-ie-12', 'draft')] } });
    const s = [...tablo.querySelectorAll<HTMLElement>('tbody tr')].find((r) => r.textContent.includes('1 / 2 madde'))!;
    expect(s.textContent).toContain('Uyarılı');
    expect(within(s).getAllByRole('button', { name: /paketi aç$/ }).map((x) => x.getAttribute('aria-label'))).toEqual([expect.stringMatching(/^ORN-UE-2 OP 10: .*alimat.*, uyarı, paketi aç$/)]);
    fireEvent.click(within(s).getByRole('button', { name: /paketi aç$/ }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toContain('/arkon/hazirlik/tmi-ie-12'));
    const geri = await screen.findByRole('button', { name: 'Üretim tablosu' }, { timeout: 15000 });
    expect(document.querySelector('.tc-ay2-duzen button[aria-current="step"]')?.textContent).toContain('Talimat ve adımlar');
    fireEvent.click(geri);
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toContain('/arkon/uretim'));
    expect(basliklar(await screen.findByRole('table', { name: 'Üretim' }, { timeout: 15000 }))).toEqual(expect.arrayContaining(['Emir / iş', 'Paket']));
  }, 30000);

  it('4714: terminaldeki sürümü eskiyen iş, Hazırlık hücresinde de söyler', async () => {
    const c = ornekCevap();
    const { tablo } = await ac({ ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 11 ? { ...h, gonderilecek: 'degisti' as const } : h)) } }, '/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=hazirlik');
    expect([...tablo.querySelectorAll('.tc-up-hazirlik')].filter((x) => x.textContent.includes('Değişti, gönderilmedi')).map((x) => x.textContent)).toEqual(['Terminalde1 / 1 maddeDeğişti, gönderilmedi']);
  }, 30000);

  // Bölüm müdürde dolu gelir; düğme ve bağlantıyı kapatan yalnız Hazırlık sayfasının kapısıdır.
  it('4965: müdür hazırlığı ve eksik maddeyi görür; Hazırla, Gönder ve "Hazırlığı aç" çıkmaz', async () => {
    const mudur: Deneme = { rol: 'lead', kullanici: { id: 8, ad: 'Deneme Mudur', islemler: ['sayfa.arkon', 'arkon.amir', 'uretim-emirleri.hazirlik-muaf', YENI_EKRAN_ISLEMI] } };
    const { tablo } = await ac(ornekCevap(), undefined, { belgeler: BELGELER }, mudur);
    const s = satir(tablo, '2ORN-UE-2');
    const hucre = s.querySelectorAll('th, td')[basliklar(tablo).indexOf('Hazırlık') + 1]!;
    expect(hucre.textContent).toMatch(/\d/);
    expect(within(tablo).queryByRole('button', { name: /Hazırla|Gönder/ })).toBeNull();
    fireEvent.click(s);
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-2 OP 10 · Freze' });
    expect(within(p).getByText('Malzeme (girdi stoğu)').closest('li')!.textContent).toContain('Eksik');
    expect(within(p).queryByRole('link', { name: 'Hazırlığı aç' })).toBeNull();
  }, 30000);

  it('4714: hazırlığı okuyup değiştiremeyen müdürde eksik madde hücresi düğme değildir', async () => {
    const mudur: Deneme = { rol: 'lead', kullanici: { id: 8, ad: 'Deneme Mudur', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
    const { tablo } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=hazirlik', {}, mudur);
    expect(satir(tablo, '2ORN-UE-2').textContent).toContain('Eksik');
    expect(within(tablo).queryByRole('button', { name: /paketi aç$/ })).toBeNull();
  }, 30000);

  it('Gönder, işi Hazırlık\'ın gönderme penceresine kimliğiyle taşır', async () => {
    const c = ornekCevap();
    const hazir = { ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 12 ? { ...h, maddeler: [{ madde: 'yayin' as const, hal: 'eksik' as const }], paket: 'draft' as const } : h)) } };
    const { tablo } = await ac(hazir, undefined, { belgeler: { ...BELGELER, pkgs: [], results: [] } });
    fireEvent.click(within(satir(tablo, '2ORN-UE-2')).getByRole('button', { name: 'Gönder: ORN-UE-2 OP 10' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('/arkon/hazirlik'));
    // Hazırlık parametreyi bir kez okur; bu veride işin paketi yoktur, onu söylemesi kimliğin ulaştığını gösterir.
    expect(await screen.findByText(/Bu işin gönderilecek paketi yok/, undefined, { timeout: 15000 })).toBeTruthy();
  }, 30000);

  it('Geri çek: bölünmüş işin yalnız başlamamış parçası, onaydan sonra taslağa yazılır ve tablo yeniden okunur', async () => {
    const { tablo, istekler } = await ac(ornekCevap(), undefined, { belgeler: BELGELER });
    fireEvent.click(within(satir(tablo, '3ORN-UE-1')).getByRole('button', { name: 'Geri çek: ORN-UE-1 OP 20' }));
    const p = await screen.findByRole('dialog', { name: 'Operatörden geri çek' }, { timeout: 10000 });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(yazilan(istekler, 'pkgs')).toEqual([]);
    const okuma = () => istekler.filter((i) => i.yol === '/arkon/uretim-panosu').length;
    const once = okuma();
    fireEvent.click(within(p).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(yazilan(istekler, 'pkgs').map(([k, g]) => [k, g['status']])).toEqual([['tmi-ie-13-p1', 'draft']]), { timeout: 10000 });
    await waitFor(() => expect(okuma()).toBeGreaterThan(once));
  }, 30000);

  it.each([['hazırlığı durmuş iş kendi penceresinden de geri çekilir', true], ['başladıktan sonra duran iş penceresinden çekilmez', undefined]])('5344: %s', async (_ad, hazirlikDurdu) => {
    const y = ornekCevap();
    Object.assign(y.isler.find((i) => i.isEmriId === 13)!, { durum: 'durdu', hazirlikDurdu });
    const { tablo } = await ac(y, undefined, { belgeler: BELGELER });
    fireEvent.click(satir(tablo, '3ORN-UE-1'));
    const p = await screen.findByRole('dialog', { name: /^ORN-UE-1 OP 20/ });
    expect(within(p).queryByRole('button', { name: 'Terminalden geri çek' }) !== null).toBe(hazirlikDurdu === true);
  }, 30000);

  it('Geri çek penceresi açıkken işin bir parçası başlarsa o parça çekilmez, öteki çekilir ve atlandığı yazılır', async () => {
    const belgeler = { ...BELGELER, results: [] as (typeof BELGELER)['results'] };
    const { tablo, istekler } = await ac(ornekCevap(), undefined, { belgeler });
    fireEvent.click(within(satir(tablo, '3ORN-UE-1')).getByRole('button', { name: 'Geri çek: ORN-UE-1 OP 20' }));
    const p = await screen.findByRole('dialog', { name: 'Operatörden geri çek' }, { timeout: 10000 });
    belgeler.results.push(...BELGELER.results);
    fireEvent.click(within(p).getByRole('button', { name: '2 işi geri çek' }));
    expect(await screen.findByText('1 iş geri çekildi · 1 iş bu arada başladığı için atlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(yazilan(istekler, 'pkgs').map(([k, g]) => [k, g['status']])).toEqual([['tmi-ie-13-p1', 'draft']]);
  }, 30000);

  type Sapma = NonNullable<UretimPanosuCevabi['sapma']>;
  const olay = (o: Partial<Sapma['olaylar'][number]>): Sapma['olaylar'][number] => ({
    id: 0, tur: 'gec-giris', isEmriId: 11, uretimEmriId: 1, emirNo: 'ORN-UE-1', opNo: 10, istasyon: { id: 1, ad: 'ORN-S1' }, kaynak: null, planAni: '2026-12-21T05:00:00.000Z', tabanAni: null, tabanDakika: null,
    gercekAni: null, dakika: 95, kokOlayId: null, acilis: '2026-12-21T06:35:00.000Z', kapanis: null, ...o,
  });
  const eksik = (o: Partial<Sapma['eksikIsler'][number]>): Sapma['eksikIsler'][number] => ({
    id: 0, tur: 'geciken-emir', konu: 'uretim_emri', isEmriId: null, uretimEmriId: null, emirNo: null, opNo: null, istasyon: null, kaynak: null, deger: 2, kalanAdet: null, planaGore: false, dayanakAni: null, nedenler: [],
    acilis: '2026-12-21T06:35:00.000Z', kapanis: null, ...o,
  });
  it('Sapan iş kutusu açık sapmaların listesini açar: işe bağlı olmayan plan ve emir olayı da görünür', async () => {
    const c = ornekCevap();
    c.sapma = {
      isler: c.sapma!.isler,
      olaylar: [olay({ id: 1, isEmriId: 11, opNo: 10 }), olay({ id: 2, isEmriId: 12, emirNo: 'ORN-UE-2' })],
      eksikIsler: [
        eksik({ id: 3, tur: 'bayat-plan', konu: 'plan' }), eksik({ id: 4, tur: 'geciken-emir', konu: 'uretim_emri', uretimEmriId: 9, emirNo: 'ORN-UE-9' }),
      ],
    };
    const { b, tablo } = await ac(c);
    expect(within(b).queryByRole('button', { name: /Açık sapmaları listele/ })).toBeNull();
    fireEvent.click(kutu(b, /Sapan iş/));
    fireEvent.click(within(b).getByRole('button', { name: 'Açık sapmaları listele (4)' }));
    const p = await screen.findByRole('dialog', { name: 'Açık sapmalar' });
    const eksikler = within(p).getByRole('region', { name: 'Plan ve kayıt eksikleri (2)' });
    expect(within(eksikler).getByText('Geciken emir')).toBeTruthy();
    expect(within(eksikler).getByText('ORN-UE-9')).toBeTruthy();
    expect(within(eksikler).getByText('Canlı plan')).toBeTruthy();
    expect(within(within(p).getByRole('region', { name: 'Zaman (2)' })).getAllByText('plan 21.12 08:00')).toHaveLength(2);
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));

    // İşin kendi penceresinde yalnız o işin olayları vardır; başlangıç, bitiş ve termin aynı biçimdedir.
    fireEvent.click(satir(tablo, '1ORN-UE-1'));
    const isP = await screen.findByRole('dialog', { name: /ORN-UE-1/ });
    expect(within(within(isP).getByRole('region', { name: 'Açık sapmalar' })).getAllByText('Geç giriş')).toHaveLength(1);
    expect([...isP.querySelectorAll('dl > div')].filter((x) => /^(Başlar|Biter|Termin)/.test(x.textContent)).every((x) => /\d{2}\.\d{2}\.\d{4}/.test(x.textContent))).toBe(true);
  }, 30000);

  it('makineye basınca penceresi açılır: yalnız o makinenin ve istasyonunun arızası; arıza buradan kapanır', async () => {
    const { tablo, istekler } = await ac(ornekCevap(), undefined, { belgeler: BELGELER });
    fireEvent.click(within(satir(tablo, 'ORN-M2')).getByRole('button', { name: 'Arızayı kapat: ORN-M2' }));
    const p = await screen.findByRole('dialog', { name: 'ORN-M2 · ORN Makine 2' });
    const l = within(within(p).getByRole('region', { name: 'Arızalar' }));
    await l.findByText('İş mili sesi');
    expect(l.getByText('İstasyon arızası')).toBeTruthy();
    expect(l.queryByText('Başka makinenin arızası')).toBeNull();
    expect(within(p).queryByText('Yağ değişimi')).toBeNull();
    const kutusu = l.getByText('İş mili sesi').closest<HTMLElement>('.tc-ay3-kutu')!;
    fireEvent.click(within(kutusu).getByRole('button', { name: 'Kapat…' }));
    fireEvent.change(l.getByLabelText('Sebep'), { target: { value: within(kutusu).getAllByRole<HTMLOptionElement>('option')[1]!.value } });
    fireEvent.click(l.getByRole('button', { name: /makine hazır/ }));
    await waitFor(() => expect(yazilan(istekler, 'maint').map(([k, g]) => [k, g['status']])).toEqual([['a1', 'done']]), { timeout: 10000 });
  }, 30000);

  it('makine penceresinden işe geçilir; iş penceresi eksik maddeyi sahibine bağlar, emir satırı pencere açmaz', async () => {
    const { b, tablo } = await ac(ornekCevap(), undefined, { belgeler: BELGELER });
    fireEvent.click(satir(tablo, 'ORN-M1'));
    const m = await screen.findByRole('dialog', { name: 'ORN-M1 · ORN Makine 1' });
    fireEvent.click(within(m).getByRole('button', { name: /ORN-UE-2/ }));
    const p = await screen.findByRole('dialog', { name: 'ORN-UE-2 OP 10 · Freze' });
    expect(screen.queryByRole('dialog', { name: 'ORN-M1 · ORN Makine 1' })).toBeNull();
    expect(within(p).getByText('Malzeme (girdi stoğu)').closest('li')!.textContent).toContain('Eksik');
    expect(within(p).getByRole('link', { name: 'Hazırlığı aç' }).getAttribute('href')).toBe('/arkon/hazirlik/tmi-ie-12');
    expect(within(p).queryByRole('button', { name: 'Terminalden geri çek' })).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Emir' }));
    await waitFor(() => expect(basliklar(tablo)[0]).toBe('Emir / iş'));
    fireEvent.click(satir(tablo, 'ORN-UE-1'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(satirAdlari(tablo)).toHaveLength(5);
  }, 30000);

  it('4714: çağrının notu, açanı ve üstleneni makine penceresinde; makinesiz istasyonun da penceresi açılır', async () => {
    const c = ornekCevap();
    const cagri = c.makine!.cagrilar[0]!;
    const { tablo } = await ac({ ...c, makine: { ...c.makine!, cagrilar: [cagri, { ...cagri, id: 'c2', istasyonId: 3, makineId: null, not: 'ORN kontrol', ustlenildi: true, ustlenen: 'ORN Kişi B', yukseltildi: false }] } });
    fireEvent.click(satir(tablo, 'ORN-M2'));
    const m = within(await screen.findByRole('dialog', { name: 'ORN-M2 · ORN Makine 2' })).getByRole('region', { name: 'Açık çağrılar' });
    expect(within(m).getAllByRole('listitem').map((x) => x.textContent)).toEqual([expect.stringMatching(/ORN takım değişsin.*Açan ORN Kişi A · Üstlenilmedi.*yükseltildi/)]);
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(satir(tablo, 'ORN-S3'));
    const i = await screen.findByRole('dialog', { name: 'ORN-S3 · ORN Montaj' });
    expect(i.textContent).toMatch(/ORN kontrol.*Üstlenen ORN Kişi B/);
    expect(i.textContent).toContain('Bu istasyonda iş yok.');
    expect(within(i).queryByRole('region', { name: 'Şu an' })).toBeNull();
    expect(within(i).queryByRole('region', { name: 'Arızalar' })).toBeNull();
  }, 30000);

  it('4714: yeri belli olmayan kaydın penceresinde iş sırası bölümü yoktur', async () => {
    const c = ornekCevap();
    const { tablo } = await ac({ ...c, makine: { ...c.makine!, cagrilar: [{ ...c.makine!.cagrilar[0]!, istasyonId: null, makineId: null }] } });
    fireEvent.click(satir(tablo, 'Yeri belli değil'));
    const y = within(await screen.findByRole('dialog', { name: /^Yeri belli değil/ }));
    expect(y.getByRole('region', { name: 'Açık çağrılar' }).textContent).toContain('ORN takım değişsin');
    expect(y.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    expect(y.queryByRole('link', { name: /Sırayı değiştir/ })).toBeNull();
  }, 30000);

  it('4714: hiç vardiya tanımlı değilse uyarı çıkar, tanımlıysa çıkmaz', async () => {
    const { b } = await ac();
    expect(within(b).getByText('Vardiya tanımsız', { exact: false })).toBeTruthy();
    cleanup();
    const vardiya = { v: [{ name: 'A', start: '00:00', end: '23:59', breaks: [] }] };
    const dolu = await ac(ornekCevap(), undefined, { belgeler: { kv: [{ kimlik: 'shifts', surum: 1, govde: vardiya }] } });
    await waitFor(() => { expect(within(dolu.b).queryByText('Vardiya tanımsız', { exact: false })).toBeNull(); }, { timeout: 5000 });
  }, 30000);

  it('4804: karar bekleyen adet makine penceresinde kalitenin yanında yazılır; yoksa yalnız yüzde', async () => {
    const c = ornekCevap();
    const kalite = async (kararBekleyen: number) => {
      const { tablo } = await ac({ ...c, makine: { ...c.makine!, oee: { ...c.makine!.oee, makineler: [{ ...c.makine!.oee.makineler[0]!, kalite: 1, kararBekleyen }] } } });
      fireEvent.click(within(tablo).getByText('ORN Makine 1'));
      const p = await screen.findByRole('dialog', { name: 'ORN-M1 · ORN Makine 1' });
      const metin = within(p).getByText('Kalite', { selector: 'dt' }).nextElementSibling!.textContent;
      cleanup();
      return metin;
    };
    expect(await kalite(3)).toBe('%100 · 3 parça karar bekliyor');
    expect(await kalite(0)).toBe('%100');
  }, 30000);

  it('Yarın: hedef yarının okumasından gelir, yapılan ve fark sütunu kalkar', async () => {
    const kaynaklar = ornekCevap().hedef!.kaynaklar.filter((k) => k.id === 1).map((k) => ({ ...k, planlanan: 777, yapilan: 0, planaGore: null, isler: k.isler.slice(0, 1).map((i) => ({ ...i, planlanan: 777, yapilan: 0, planaGore: null })) }));
    const { b, tablo, istekler } = await ac(ornekCevap(), undefined, { uclar: { 'GET /arkon/gunluk-hedefler': { tarih: '2026-12-22', an: ornekCevap().an, hesap: 'canli', kaynaklar } } });
    expect(istekler.some((i) => i.yol.startsWith('/arkon/gunluk-hedefler'))).toBe(false);
    fireEvent.click(within(within(b).getByRole('group', { name: 'Hedef günü' })).getByRole('button', { name: 'Yarın' }));
    await waitFor(() => expect(kutu(b, /Yarının hedefi/).textContent).toBe('Yarının hedefi7772 makine hedefsiz'));
    expect(basliklar(tablo)).toEqual(['Makine / iş', 'Durum', 'Dikkat', 'Parça', 'Hedef', 'Hazırlık', 'İşlem']);
  }, 30000);

  it('4953: plan dışı adet Yapılan sütununda ve makine penceresinde ayrı yazılır', async () => {
    const c = ornekCevap();
    const kaynaklar = c.hedef!.kaynaklar.map((k) => (k.tur === 'makine' && k.id === 2 ? { ...k, isler: k.isler.concat({ ...k.isler[0]!, isEmriId: 12, planlanan: null, kesin: 95, yapilan: 90, planDisi: true }) } : k));
    const { tablo } = await ac({ ...c, hedef: { kaynaklar } });
    const tr = [...tablo.querySelectorAll('tbody tr')].find((r) => r.querySelector('.tc-up-ad')?.textContent.startsWith('ORN-M2'))!;
    const h = (sutun: string) => tr.querySelectorAll('th, td')[basliklar(tablo).indexOf(sutun) + 1]!.textContent;
    expect([h('Hedef'), h('Yapılan')]).toEqual(['30', '690 plan dışı']);
    fireEvent.click(within(tr as HTMLElement).getAllByRole('button', { name: /ORN-M2/ }).at(-1)!);
    expect((await screen.findByRole('dialog')).textContent).toContain('6 / 30 · 90 plan dışı');
  }, 30000);

  it('bakım penceresi ve TV: bakım ve duruşlar bütün makineleri gösterir; TV modu tabloyu ekrana yayar, Escape kapatır', async () => {
    const { b } = await ac(ornekCevap(), '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=bakim', { belgeler: BELGELER });
    const dugme = within(b).getByRole('button', { name: 'Bakım ve planlı duruşlar' });
    expect(dugme.textContent).toBe('Bakım');
    fireEvent.click(dugme);
    const p = await screen.findByRole('dialog', { name: 'Bakım ve planlı duruşlar' });
    await within(p).findByText('Başka makinenin arızası');
    fireEvent.click(within(p).getByRole('button', { name: 'Planlı duruşlar' }));
    expect(within(p).getByRole('button', { name: 'Planlı duruş ekle' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(kutu(b, /Sapan iş/));
    expect(within(b).getByRole('button', { name: /Açık sapmaları listele/ })).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'TV modu' }));
    expect(within(b).queryByRole('button', { name: /Açık sapmaları listele/ })).toBeNull();
    expect(b.closest('.tc-ay-tv-kap')!.hasAttribute('data-tv')).toBe(true);
    expect(document.documentElement.classList.contains('tc-ay-tv')).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.classList.contains('tc-ay-tv')).toBe(false);
  }, 30000);

  /* ---- 4714 D4b-3b: toplu seçim, dönüş, kayıtlı görünüm ---- */
  const GITMEDI = { giden: 0, toplam: 1, an: null, kisi: null, gonderilmedenAcik: false };
  // 11 terminalde ve çalışıyor, 12 eksiği olan taslak, 13 iki makinede ve terminalde bekliyor, 14 hazır taslak.
  const secimli = (): UretimPanosuCevabi => { const c = ornekCevap(); return { ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 14 ? { ...h, paket: 'draft' as const, gonderim: GITMEDI } : h)) } }; };
  const HAZIRLIK = '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=hazirlik';
  const cubugu = (b: HTMLElement) => within(b).queryByRole('toolbar', { name: 'Seçilen işler' });
  const secilenSayi = (b: HTMLElement) => (cubugu(b) === null ? null : within(cubugu(b)!).getByRole('status').textContent);
  const sec = (t: HTMLElement, ad: string) => within(t).getAllByRole<HTMLInputElement>('checkbox', { name: ad });

  it('5560: kutular açık gelir; dal görünen işlerini seçer, iki makinedeki iş bir kez sayılır, seçilemeyen nedenini söyler, seçim kümeyle kaybolmaz', async () => {
    const { b, tablo } = await ac(secimli(), HAZIRLIK);
    expect(cubugu(b)).toBeNull();
    fireEvent.click(sec(tablo, 'ORN-M1: görünen işleri seç')[0]!);
    expect(secilenSayi(b)).toBe('2 iş seçili');
    expect(sec(tablo, 'Seç: ORN-UE-1 OP 20').map((x) => x.checked)).toEqual([true, true]);
    expect(satir(tablo, 'ORN-M2').textContent).toContain('1 seçili');
    expect(within(cubugu(b)!).getByRole('button', { name: '1 işi gönder' })).toBeTruthy();
    // İkinci makineden kaldırılınca birincide de kalkar.
    fireEvent.click(sec(tablo, 'Seç: ORN-UE-1 OP 20')[1]!);
    expect(sec(tablo, 'Seç: ORN-UE-1 OP 20').map((x) => x.checked)).toEqual([false, false]);
    expect(sec(tablo, 'ORN-M1: görünen işleri seç')[0]!.indeterminate).toBe(true);
    const calisan = sec(tablo, 'Seç: ORN-UE-1 OP 10')[0]!;
    expect(calisan.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(calisan);
    expect(await screen.findByText('Başlamış iş toplu çekilmez; işin Hazırlık sayfasından geri çekilir')).toBeTruthy();
    expect(calisan.checked).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(sec(tablo, 'ORN-M3: görünen işleri seç')[0]!);
    expect(await screen.findByText('Burada seçilebilir iş yok')).toBeTruthy();
    for (const kume of ['plan', 'ozet', 'gonderme']) {
      fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: kume } });
      await waitFor(() => expect(within(b).getByRole<HTMLSelectElement>('combobox', { name: 'Sütunlar' }).value).toBe(kume));
      expect([kume, secilenSayi(b)]).toEqual([kume, '1 iş seçili']);
    }
    fireEvent.click(within(cubugu(b)!).getByRole('button', { name: 'Seçimi kaldır' }));
    expect(cubugu(b)).toBeNull();
    expect(sec(tablo, 'Seç: ORN-UE-2 OP 10')[0]!.checked).toBe(false);
  }, 30000);

  it('5560: seçiliyken başkasının gönderdiği iş seçimden düşer; "gönder" düğmesi "geri çek"e dönmez, çekmek için seçilen kalır', async () => {
    const c = secimli();
    const { b, tablo, istekler } = await ac(c, HAZIRLIK);
    const { Bus } = (await depoModulu()) as unknown as { Bus: { yerel(m: { type: string }): void } };
    const okuma = () => istekler.filter((i) => i.yol === '/arkon/uretim-panosu').length;
    const gitti = async (id: number, degisti = false) => {
      const n = okuma();
      Object.assign(c.hazirlik!.isler.find((h) => h.isEmriId === id)!, { paket: 'published', ...(degisti ? { gonderilecek: 'degisti' } : {}) });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await act(async () => { Bus.yerel({ type: 'progress' }); await vi.advanceTimersByTimeAsync(12_000); });
      vi.useRealTimers();
      await waitFor(() => { expect(okuma()).toBeGreaterThan(n); });
    };
    const dugme = (ad: RegExp) => within(cubugu(b)!).queryByRole('button', { name: ad });
    fireEvent.click(within(b).getByRole('button', { name: /Gönderilecekleri seç/ }));
    expect([secilenSayi(b), dugme(/2 işi gönder/) !== null]).toEqual(['2 iş seçili', true]);
    await gitti(12);
    await waitFor(() => { expect(secilenSayi(b)).toBe('1 iş seçili'); });
    expect([dugme(/1 işi gönder/) !== null, dugme(/geri çek/)]).toEqual([true, null]);
    await gitti(14);
    await waitFor(() => { expect(cubugu(b)).toBeNull(); });
    fireEvent.click(sec(tablo, 'Seç: ORN-UE-1 OP 20')[0]!);
    await gitti(11);
    expect([secilenSayi(b), dugme(/1 işi geri çek/) !== null]).toEqual(['1 iş seçili', true]);
    // Çekilmek için seçilen işin planı değişir: düğme yerinde "gönder"e dönmez; göndermek isteyen yeniden seçer.
    await gitti(13, true);
    const yeniden = await within(b).findByRole('button', { name: 'Gönderilecekleri seç (1)' });
    expect([secilenSayi(b), dugme(/1 işi geri çek/) !== null, dugme(/işi gönder/)]).toEqual(['1 iş seçili', true, null]);
    fireEvent.click(yeniden);
    expect([secilenSayi(b), dugme(/1 işi gönder/) !== null, dugme(/1 işi geri çek/)]).toEqual(['1 iş seçili', true, null]);
  }, 40000);

  it('5560: "gönderildi" araması payı eksik işi getirmez, "gönderilecek" getirir; hücre "1/2 pay gönderildi" yazar', async () => {
    const c = secimli();
    (c.hazirlik!.isler.find((h) => h.isEmriId === 14)! as { gonderim: object }).gonderim = { ...GITMEDI, giden: 1, toplam: 2 };
    const { b, tablo } = await ac(c, '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=gonderme');
    const eksik = () => tablo.textContent.includes('1/2 pay gönderildi');
    expect(eksik()).toBe(true);
    const ara = (v: string) => { fireEvent.change(within(b).getByRole('searchbox'), { target: { value: v } }); };
    ara('gönderildi');
    await waitFor(() => { expect(eksik()).toBe(false); });
    expect(satirAdlari(tablo).some((x) => x?.includes('OP'))).toBe(true);
    ara('gönderilecek');
    await waitFor(() => { expect(eksik()).toBe(true); });
  }, 30000);

  it('5560: "Gönderilecekleri seç" yalnız gönderilebilen işleri seçer; "gönderilecek" süzgeci aynı işleri bırakır', async () => {
    const ilk = await ac(secimli(), '/arkon/uretim?bolum=tablo&sutunlar=gonderme');
    fireEvent.click(within(ilk.b).getByRole('button', { name: 'Gönderilecekleri seç (2)' }));
    expect(['ORN-UE-2 OP 10', 'ORN-UE-1 OP 20', 'ORN-UE-3 OP 10'].map((ad) => sec(ilk.tablo, `Seç: ${ad}`)[0]!.checked), 'geri çekilecek iş seçilmez').toEqual([true, false, true]);
    cleanup();
    const c = secimli();
    const degisen = { ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 13 ? { ...h, gonderilecek: 'degisti' as const } : h)) } };
    const { b, tablo } = await ac(degisen, '/arkon/uretim?bolum=tablo&sutunlar=gonderme');
    fireEvent.change(within(b).getByRole('searchbox'), { target: { value: 'gönderilecek' } });
    await waitFor(() => expect(satirAdlari(tablo).filter((x) => x!.includes('OP')).map((x) => /ORN-UE-\d/.exec(x!)![0])).toEqual(['ORN-UE-2', 'ORN-UE-1', 'ORN-UE-1', 'ORN-UE-3']));
    const dugme = within(b).getByRole<HTMLButtonElement>('button', { name: 'Gönderilecekleri seç (3)' });
    fireEvent.click(dugme);
    expect(secilenSayi(b)).toBe('3 iş seçili');
    expect(within(cubugu(b)!).getByRole('button', { name: '3 işi gönder' })).toBeTruthy();
    expect(dugme.disabled).toBe(true);
    fireEvent.change(within(b).getByRole('searchbox'), { target: { value: 'ORN-UE-3' } });
    // Çubuk dururken sayının yanında yazar, yeni işaretlemede kalkar; çubuk kalkınca bildirimle söylenir.
    await waitFor(() => expect(secilenSayi(b)).toBe('1 iş seçili2 iş süzgeç dışında kaldı, seçimden çıktı'));
    expect(screen.getAllByText('2 iş süzgeç dışında kaldı, seçimden çıktı')).toHaveLength(1);
    fireEvent.click(sec(tablo, 'Seç: ORN-UE-3 OP 10')[0]!);
    fireEvent.click(sec(tablo, 'Seç: ORN-UE-3 OP 10')[0]!);
    expect(secilenSayi(b)).toBe('1 iş seçili');
    fireEvent.change(within(b).getByRole('searchbox'), { target: { value: 'ORN-UE-2' } });
    expect(await screen.findByText('1 iş süzgeç dışında kaldı, seçimden çıktı')).toBeTruthy();
    expect(cubugu(b)).toBeNull();
  }, 30000);

  it('5560: gönderebilen kişide sayfa gönderme sütunlarıyla açılır; eski seçim sayılmaz, sonraki seçim hatırlanır, bağlantı bu hakkı harcamaz', async () => {
    const ILK = ['Makine / iş', 'Gönderme', 'Durum', 'Parça', 'İstasyon', 'Operatör', 'Termin', 'Biten / adet', 'İşlem'];
    // Menüden başka sayfaya gidip dönmek: adres sütun taşımaz, açılış hafızadan gelir.
    const donus = async (): Promise<HTMLElement> => {
      const serit = within(screen.getByRole('navigation', { name: 'Deneme şeridi' }));
      fireEvent.click(serit.getByRole('link', { name: 'Raporlar' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Üretim tablosu' })).toBeNull());
      fireEvent.click(serit.getByRole('link', { name: 'Üretim' }));
      fireEvent.click(await screen.findByRole('tab', { name: 'Tablo' }, { timeout: 15000 }));
      return within(await screen.findByRole('region', { name: 'Üretim tablosu' }, { timeout: 15000 })).findByRole('table', { name: 'Üretim' }, { timeout: 15000 });
    };
    const link = await ac(secimli(), HAZIRLIK);
    expect(basliklar(link.tablo)).toContain('Paket');
    window.localStorage.setItem('arkon:uretimTablo', JSON.stringify({ sutunlar: 'plan' }));
    expect(basliklar(await donus())).toEqual(ILK);
    const b = screen.getByRole('region', { name: 'Üretim tablosu' });
    fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: 'ozet' } });
    await waitFor(() => expect(basliklar(within(b).getByRole('table', { name: 'Üretim' }))).toContain('Dikkat'));
    expect(basliklar(await donus())).toContain('Dikkat');
    cleanup();
    const mudur: Deneme = { rol: 'lead', kullanici: { id: 8, ad: 'Deneme Mudur', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
    expect(basliklar((await ac(secimli(), '/arkon/uretim?bolum=tablo', {}, mudur)).tablo)).toContain('Dikkat');
  }, 40000);

  it('4714: süzgeçle gizlenen iş seçili kalmaz; süzgeç kalkınca geri gelmez', async () => {
    const { b, tablo } = await ac(secimli(), HAZIRLIK);
    for (const ad of ['Seç: ORN-UE-2 OP 10', 'Seç: ORN-UE-3 OP 10']) fireEvent.click(sec(tablo, ad)[0]!);
    const cubuk = cubugu(b)!;
    expect(within(cubuk).getByRole('button', { name: '2 işi gönder' })).toBeTruthy();
    const arama = within(b).getByRole('searchbox');
    fireEvent.change(arama, { target: { value: 'ORN-UE-3' } });
    await waitFor(() => expect(secilenSayi(b)).toMatch(/^1 iş seçili/));
    fireEvent.change(arama, { target: { value: '' } });
    expect(secilenSayi(b)).toMatch(/^1 iş seçili/);
  }, 30000);

  it('4714: seçilen işler gönderme penceresine birlikte gider; vazgeçince bakış, küme, arama ve seçim durur', async () => {
    const is = (id: string, isEmriId: number) => { const p = paket(id, 'draft'); return { ...p, govde: { ...p.govde, tmi: { emirId: 1, isEmriId, opNo: 10 } } }; };
    const { b, tablo } = await ac(secimli(), HAZIRLIK, { belgeler: { ...BELGELER, pkgs: [is('tmi-ie-12', 12), is('tmi-ie-14', 14)], results: [] } });
    fireEvent.change(within(b).getByRole('searchbox'), { target: { value: 'ORN-UE' } });
    fireEvent.click(within(within(b).getByRole('group', { name: 'Satırlar' })).getByRole('button', { name: 'Emir' }));
    for (const ad of ['Seç: ORN-UE-2 OP 10', 'Seç: ORN-UE-3 OP 10']) fireEvent.click(sec(tablo, ad)[0]!);
    const cubuk = cubugu(b)!;
    fireEvent.click(within(cubuk).getByRole('button', { name: '2 işi gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 2 iş seçildi' }, { timeout: 15000 });
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    const yeni = await screen.findByRole('table', { name: 'Üretim' }, { timeout: 15000 });
    expect(basliklar(yeni)).toEqual(expect.arrayContaining(['Emir / iş', 'Paket']));
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('ORN-UE');
    expect(within(screen.getByRole('toolbar', { name: 'Seçilen işler' })).getByRole('status').textContent).toBe('2 iş seçili');
  }, 30000);

  it.each(['çubuk', 'satır'])('4714: %s ile gönderilen iş gitmezse paketi açılır; "Üretim tablosu" arama ve seçimiyle aynı tabloya döner', async (yol) => {
    const kayit = paket('tmi-ie-14', 'draft');
    const gitmez = { ...kayit, govde: { ...kayit.govde, no: 'ORN-UE-3', from: 'tmi', malzemeNo: 7, kmResim: { id: 9, surum: 1 }, malzemeCizimleri: [{ belgeId: 41, ad: 'ORN resim', tip: 'pdf' }], steps: [{ id: 's1', t: 'Bağla', d: '', r: false }], tmi: { emirId: 3, isEmriId: 14, opNo: 10 } } };
    const { b, tablo } = await ac(secimli(), HAZIRLIK, { belgeler: { ...BELGELER, pkgs: [gitmez], results: [] } });
    fireEvent.change(within(b).getByRole('searchbox'), { target: { value: 'ORN-UE-3' } });
    if (yol === 'satır') fireEvent.click(within(tablo).getByRole('button', { name: 'Gönder: ORN-UE-3 OP 10' }));
    else {
      fireEvent.click(sec(tablo, 'Seç: ORN-UE-3 OP 10')[0]!);
      const cubuk = cubugu(b)!;
      fireEvent.click(within(cubuk).getByRole('button', { name: '1 işi gönder' }));
    }
    const p = await screen.findByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' }, { timeout: 15000 });
    for (const k of within(p).queryAllByRole<HTMLInputElement>('checkbox')) if (!k.checked) fireEvent.click(k);
    fireEvent.click(within(p).getByRole('button', { name: '1 işi gönder' }));
    expect(await screen.findByRole('heading', { level: 1, name: /ORN-UE-3/ }, { timeout: 15000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Üretim tablosu' }));
    await screen.findByRole('table', { name: 'Üretim' }, { timeout: 15000 });
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('ORN-UE-3');
    if (yol === 'çubuk') expect(within(screen.getByRole('toolbar', { name: 'Seçilen işler' })).getByRole('status').textContent).toBe('1 iş seçili');
  }, 40000);

  it('4714: açık resim notu yalnız varsa sütun açar ve paketi çizim sekmesinde açar; planda olmayan bekleyen iş söylenir', async () => {
    const c = secimli();
    expect(basliklar((await ac(c, HAZIRLIK)).tablo)).not.toContain('Resim notu');
    cleanup();
    const notlu = { ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 13 ? { ...h, acikNot: 2 } : { ...h, planlanmadi: true })) } };
    const { tablo } = await ac(notlu, HAZIRLIK.replace('makine', 'emir'));
    expect(basliklar(tablo)).toContain('Resim notu');
    // 11 çalışıyor: başlamış işte plan uyarısı yazmaz.
    expect(within(tablo).getAllByText('Planlanmadı')).toHaveLength(2);
    const dugme = within(tablo).getAllByRole('button', { name: /açık operatör notu, paketi aç/ });
    expect(dugme.map((x) => x.textContent)).toEqual(['2 açık']);
    fireEvent.click(dugme[0]!);
    await waitFor(() => expect(`${screen.getByTestId('adres').textContent ?? ''}${screen.getByTestId('adres-sorgu').textContent ?? ''}`).toBe('/arkon/hazirlik/tmi-ie-13?sekme=docs'));
  }, 30000);

  it('4714: birden çok iş birlikte geri çekilir, bitince seçim kapanır', async () => {
    const c = secimli();
    const terminalde = { ...c, isler: c.isler.map((i) => (i.isEmriId === 14 ? { ...i, durum: 'bekliyor' as const } : i)), hazirlik: { isler: c.hazirlik!.isler.map((h) => (h.isEmriId === 14 ? { ...h, paket: 'published' as const } : h)) } };
    const { b, tablo, istekler } = await ac(terminalde, HAZIRLIK, { belgeler: { ...BELGELER, pkgs: [...BELGELER.pkgs, paket('tmi-ie-14', 'published')] } });
    for (const ad of ['Seç: ORN-UE-1 OP 20', 'Seç: ORN-UE-3 OP 10']) fireEvent.click(sec(tablo, ad)[0]!);
    const cubuk = cubugu(b)!;
    fireEvent.click(within(cubuk).getByRole('button', { name: '2 işi geri çek' }));
    const p = await screen.findByRole('dialog', { name: 'Operatörden geri çek' }, { timeout: 10000 });
    fireEvent.click(within(p).getByRole('button', { name: '2 işi geri çek' }));
    await waitFor(() => expect(yazilan(istekler, 'pkgs').map(([k, g]) => [k, g['status']])).toEqual([['tmi-ie-13-p1', 'draft'], ['tmi-ie-14', 'draft']]), { timeout: 10000 });
    await waitFor(() => expect(within(b).queryByRole('toolbar', { name: 'Seçilen işler' })).toBeNull());
  }, 30000);

  it('5363: bütün maddeleri kapalı türde satırda "Gönder", gönderilmişte "Geri çek", hücrede işin yeri; gönderemeyende düğme yok', async () => {
    const c = ornekCevap();
    const kapali = { ...c, hazirlik: { isler: c.hazirlik!.isler.map((h) => ({ ...h, maddeler: [{ madde: 'yayin' as const, hal: 'gerekmez' as const }], eksik: 0, uyari: 0, tamam: 0, gerekli: 0, paket: h.isEmriId === 12 ? null : 'published' as const })) } };
    const { tablo } = await ac(kapali, '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=hazirlik');
    const [gonderilmemis, terminalde] = [satir(tablo, '2ORN-UE-2'), satir(tablo, '3ORN-UE-1')];
    expect(within(gonderilmemis).getByRole('button', { name: /Gönder/ })).toBeTruthy();
    expect(within(terminalde).getByRole('button', { name: /Geri çek/ })).toBeTruthy();
    expect([gonderilmemis.textContent, terminalde.textContent].map((m) => [m.includes('Gönderilmedi'), m.includes('Terminalde'), m.includes('0 / 0')])).toEqual([[true, false, false], [false, true, false]]);
    cleanup();
    const mudur: Deneme = { rol: 'lead', kullanici: { id: 8, ad: 'Deneme Mudur', islemler: ['sayfa.arkon', 'arkon.amir', 'uretim-emirleri.hazirlik-muaf', YENI_EKRAN_ISLEMI] } };
    const y = await ac(kapali, '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=hazirlik', {}, mudur);
    expect(within(y.b).queryByRole('button', { name: /^(Gönder|Geri çek):/ })).toBeNull();
    expect(within(y.b).queryByRole('checkbox', { name: /^Seç:/ })).toBeNull();
  }, 30000);

  it('4714: müdürde (salt okur) ve TV kipinde toplu seçim yoktur', async () => {
    const mudur: Deneme = { rol: 'lead', kullanici: { id: 8, ad: 'Deneme Mudur', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
    const { b } = await ac(secimli(), HAZIRLIK, {}, mudur);
    expect(within(b).queryByRole('checkbox', { name: /^Seç:|görünen işleri seç/, hidden: true })).toBeNull();
    cleanup();
    const y = await ac(secimli(), HAZIRLIK);
    fireEvent.click(sec(y.tablo, 'Seç: ORN-UE-3 OP 10')[0]!);
    fireEvent.click(within(y.b).getByRole('button', { name: 'TV modu' }));
    await waitFor(() => expect(cubugu(y.b)).toBeNull());
    expect(within(y.b).queryByRole('checkbox', { name: /^Seç:|görünen işleri seç/, hidden: true })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
  }, 30000);

  it('4714: adlı görünüm Hazırlık kümesinde kaydedilir, uygulanır, silinir; öteki kümede şerit yoktur', async () => {
    const { b } = await ac(secimli(), HAZIRLIK);
    sahteHesap().kur(fetch);
    const arama = () => within(b).getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(arama(), { target: { value: 'ORN Mil' } });
    fireEvent.click(within(b).getByRole('button', { name: 'Görünümü kaydet', hidden: true }));
    const serit = () => within(b).getByRole('group', { name: 'Hazırlık: kayıtlı görünümler' });
    fireEvent.click(within(serit()).getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(within(serit()).getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'ORN görünüm' } });
    fireEvent.click(within(serit()).getByRole('button', { name: 'Kaydet' }));
    await within(serit()).findByRole('button', { name: 'ORN görünüm' });
    fireEvent.click(within(serit()).getByRole('button', { name: 'Tümü' }));
    expect(arama().value).toBe('');
    fireEvent.click(within(serit()).getByRole('button', { name: 'ORN görünüm' }));
    expect(arama().value).toBe('ORN Mil');
    fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: 'plan' } });
    await waitFor(() => expect(within(b).queryByRole('group', { name: 'Hazırlık: kayıtlı görünümler' })).toBeNull());
    fireEvent.change(within(b).getByRole('combobox', { name: 'Sütunlar' }), { target: { value: 'hazirlik' } });
    await waitFor(() => serit());
    fireEvent.click(within(serit()).getByRole('button', { name: 'Görünümü sil: ORN görünüm' }));
    await waitFor(() => expect(within(b).queryByRole('button', { name: 'ORN görünüm' })).toBeNull());
  }, 30000);

  it('4714: dal "uyarılı" derken hangi işin uyarılı olduğu, rozeti Terminalde olan işte de yazar', async () => {
    const { tablo } = await ac(secimli(), HAZIRLIK);
    const hucreler = [...tablo.querySelectorAll('.tc-up-hazirlik')].map((x) => x.textContent);
    expect(hucreler.filter((x) => x.includes('uyarı'))).toEqual(['Terminalde0 / 1 madde1 uyarı', 'Terminalde0 / 1 madde1 uyarı']);
  }, 30000);
});
