import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI, type Deneme, type Istek, type SahteSunucu } from '../test-ortak.tsx';
import type { Pkg } from './tipler.ts';

// 3111: takip tablosu. Emir 7'nin üç adımı: OP 10 yayında ve başlamamış, OP 20 yayında ve çalışıyor, OP 30'un paketi yok.
// Arkon deposu dosya içinde paylaşılır: her test kendi kimlikleriyle. Adlar ve sayılar uydurmadır (ORN-).

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); sade = false; });
// 4487: tablo sade sütunlarla açılır. Ayrıntı sütunlarını ölçen testler 4487 öncesi varsayılan seçimi (kullanıcının seçici ile açtığı) kurar;
// sade = true varsayılanı ölçer.
const GIZLI = 'tmi.hazirlik.gizli-sutunlar.2';
let sade = false;

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (id: string, no: string, opNo: number, isEmriId: number): Pkg => ({
  id, no, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça', rev: 'A', op: `Op ${String(opNo)}`, machine: 'ORN-IST', target: 40, cycle: 30,
  due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status: 'published', version: 1, dirty: false,
  createdAt: 1, updatedAt: 2, by: 'ORN', publishedAt: 2, tmi: { emirId: 7, isEmriId, opNo },
} as Pkg);
function kur(d: Deneme, ek: string, perms?: unknown, ozet?: unknown, ekA: Partial<Pkg> = {}, { hurdasiz, ...kayit }: Pick<SahteSunucu, 'kayitlar' | 'kayitHatasi' | 'kayitBekle'> & { hurdasiz?: boolean } = {}) {
  const a = { ...paket(`tmi-ie-${ek}1`, `ORN-UE-${ek}`, 10, 1), ...ekA } as Pkg, b = paket(`tmi-ie-${ek}2`, `ORN-UE-${ek}`, 20, 2);
  const istekler = sunucuKur(d, {
    ...kayit,
    belgeler: {
      pkgs: [a, b].map((p) => ({ kimlik: p.id, surum: 1, govde: p })),
      results: [{ kimlik: b.id, surum: 1, govde: { id: b.id, no: b.no, state: 'running', good: 12, scrap: hurdasiz ? 0 : 1, meas: {}, pins: [], at: 1_700_000_000_000 } }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...(perms ? [{ kimlik: 'perms', surum: 1, govde: { v: perms } }] : [])],
    },
    uclar: {
      'GET /adimli-emirler/hazirlik-ozeti': ozet ?? { emirler: [{ emirId: 7, hazirlik: { maddeler: [{ madde: 'cnc', durum: 'eksik', muafTutulur: true, isEmriDuzeyi: true }, { madde: 'rota', durum: 'tamam', muafTutulur: false, isEmriDuzeyi: false }], muafiyetler: [], isEmirleri: [
        { isEmriId: 1, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: 'eksik' }] }, { isEmriId: 2, opNo: 20, ad: 'Freze', bitti: false, maddeler: [] },
        { isEmriId: 3, opNo: 30, ad: 'Taşlama', bitti: false, maddeler: [] },
      ] } }] },
    },
  });
  if (!sade) window.localStorage.setItem(GIZLI, JSON.stringify(['planBas', 'fason', 'takim', 'aparat', 'olcu']));
  arkonAc('/arkon/hazirlik');
  return { istekler, a, b };
}
const yazim = (l: Istek[], id: string) => l.filter((i) => i.yol === `/arkon/belgeler/pkgs/${id}/yaz`).map((i) => (i.govde as { govde: Pkg }).govde);
// Liste paketler okunmadan da çizilir: ilk paket satırı gelene kadar beklenir.
const tablo = async () => {
  const t = await screen.findByRole('table', { name: 'Hazırlık listesi' }, { timeout: 10000 });
  await waitFor(() => { expect(t.querySelector('[data-satir^="p:"]')).not.toBeNull(); }, { timeout: 10000 });
  return t;
};

describe('3111 Hazırlık takip tablosu', () => {
  it('4212: son yayını eksikle giden paketin satırında "Eksikle gönderildi"; öteki pakette yok', async () => {
    kur(YONETICI, 'EK', undefined, undefined, { history: [{ v: 1, rev: 'A', at: 2, by: 'ORN', eksikle: { m: ['Ana teknik resim seçildi'], g: 'ORN gerekçe' } }] });
    const t = await tablo();
    const satirlar = [...t.querySelectorAll('[data-satir^="p:"]')];
    await waitFor(() => { expect(satirlar.map((r) => r.textContent?.includes('Eksikle gönderildi'))).toEqual([true, false]); }, { timeout: 10000 });
  }, 40000);

  it('4965: açılan paketin başlığı listedeki hazırlık sayısını gösterir; gerekmeyen maddeler kapalı gelir', async () => {
    const m = (madde: string, durum: string) => ({ madde, durum, muafTutulur: false, isEmriDuzeyi: true });
    const maddeler = [m('cnc', 'eksik'), m('malzeme', 'tamam'), m('aparat', 'gerekmez'), m('olcu-aleti', 'gerekmez')];
    kur(YONETICI, 'SY', undefined, { emirler: [{ emirId: 7, hazirlik: { maddeler, muafiyetler: [], isEmirleri: [1, 2].map((n) => ({ isEmriId: n, opNo: n * 10, ad: 'ORN', bitti: false, maddeler: maddeler.map(({ madde, durum }) => ({ madde, durum })) })) } }] });
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('[data-satir="p:tmi-ie-SY1"]')!.textContent).toMatch(/1 ?\/ ?2/); }, { timeout: 10000 });
    fireEvent.click(t.querySelector<HTMLElement>('[data-satir="p:tmi-ie-SY1"] button.tc-ay2-takip-op')!);
    const kutu = await waitFor(() => { const k = document.querySelector('.tc-uh-ilerleme'); expect(k).not.toBeNull(); return k!; }, { timeout: 10000 });
    expect(kutu.querySelector('b')?.textContent).toBe('1 / 2');
    fireEvent.click(within(screen.getByRole('list', { name: 'Hazırlık adımları' })).getByRole('button', { name: /Gönderim/ }));
    const kapali = await waitFor(() => { const k = document.querySelector<HTMLDetailsElement>('.tc-ay1-hz-gerekmez'); expect(k).not.toBeNull(); return k!; }, { timeout: 10000 });
    expect([kapali.open, kapali.querySelector('summary')?.textContent, kapali.querySelectorAll('li').length]).toEqual([false, 'Gerekmeyen · 2', 2]);
  }, 40000);

  it('4471 U2: Uyarır ile giden paket satırda "Uyarıyla gönderildi" (eksik adlarıyla); süzgeç yalnız onu gösterir', async () => {
    kur(YONETICI, 'UY', undefined, undefined, { history: [{ v: 1, rev: 'A', at: 2, by: 'ORN', uyari: { m: ['Teknik resim', 'Operasyon adımı'] } }] });
    const t = await tablo();
    const satirlar = [...t.querySelectorAll('[data-satir^="p:"]')];
    await waitFor(() => { expect(satirlar.map((r) => r.textContent?.includes('Uyarıyla gönderildi'))).toEqual([true, false]); }, { timeout: 10000 });
    expect(within(t).getByTitle('Eksik: Teknik resim, Operasyon adımı')).toBeTruthy();
    const g = screen.getByRole('group', { name: 'İş durumu' });
    fireEvent.click(await within(g).findByRole('button', { name: /^Uyarıyla gönderildi 1$/ }, { timeout: 10000 }));
    expect(within(t).getByRole('button', { name: /^Op 10/ })).toBeTruthy();
    expect(within(t).queryByRole('button', { name: /^Op 20/ })).toBeNull();
  }, 40000);

  it('emrin adımları sırasıyla; paketsiz adım satır; ilerleme emir başında', async () => {
    kur(YONETICI, 'A');
    const t = await tablo();
    expect(within(t).getByText('ORN-UE-A')).toBeTruthy();
    expect(await within(t).findByText('0/3 adım tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(within(t).getByText('Paket yok')).toBeTruthy();
    expect(within(t).getByText('Çalışıyor')).toBeTruthy();
  }, 40000);

  it('3816: madde sütunu hâli yazar; emir satırı operasyonların en kötüsü; eksik hücre paketin Terminale gönder sekmesini açar; emir geneli madde "emirle aynı"', async () => {
    kur(YONETICI, 'M');
    const t = await tablo();
    const cip = await within(t).findByRole('button', { name: /^ORN-UE-M Op 10 NC: NC program eksik/ }, { timeout: 10000 });
    expect(cip.textContent).toBe('Eksik');
    expect(within(t).getByRole('button', { name: /^ORN-UE-M NC: NC program eksik/ })).toBeTruthy();
    expect(within(t).queryByRole('button', { name: /Rota yürürlükte/ })).toBeNull();
    expect(within(t).getAllByText('↑ emirle aynı').length).toBeGreaterThan(0);
    expect(within(t).getByText('Eksik · 1/3')).toBeTruthy();
    fireEvent.click(cip);
    const d = await screen.findByRole('region', { name: 'İş paketi' }, { timeout: 10000 });
    expect(within(within(d).getByRole('list', { name: 'Hazırlık adımları' })).getByRole('button', { name: /Gönderim/ }).getAttribute('aria-current')).toBe('step');
  }, 40000);

  it('3795: Kalite Merkezi’ne bağsız planlı paket işaretlenir; işaret "Plan bağsız" süzgecini açar', async () => {
    kur(YONETICI, 'K', undefined, undefined, { malzemeNo: 5, plan: [{ id: 1, nom: '4.7', min: 4.6, max: 4.8 }] } as Partial<Pkg>);
    const t = await tablo();
    const g = screen.getByRole('group', { name: 'İş durumu' });
    expect(await within(g).findByRole('button', { name: /^Plan bağsız 1$/ }, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(within(t).getByRole('button', { name: /^ORN-UE-K Op 10: kontrol planı Kalite Merkezi’ne bağlı değil/ }));
    expect(within(g).getByRole('button', { name: /^Plan bağsız/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(t).getByRole('button', { name: /^Op 10/ })).toBeTruthy();
    expect(within(t).queryByRole('button', { name: /^Op 20/ })).toBeNull();
  }, 40000);

  it('3606-2, 4487: durum çipleri sayılı; Eksik yalnız durduran maddesi eksik işi gösterir', async () => {
    kur(YONETICI, 'D');
    const t = await tablo();
    const g = screen.getByRole('group', { name: 'İş durumu' });
    expect((await within(g).findByRole('button', { name: /^Eksik 1$/ }, { timeout: 10000 }))).toBeTruthy();
    fireEvent.click(within(g).getByRole('button', { name: /^Eksik/ }));
    expect(within(t).getByRole('button', { name: /^Op 10/ })).toBeTruthy();
    expect(within(t).queryByRole('button', { name: /^Op 20/ })).toBeNull();
    expect(within(t).queryByText(/Taşlama/)).toBeNull();
  }, 40000);

  it('3688: okuma bitti ve veri yoksa yer tutucu da şerit de çizilmez (süresiz boş yer kalmaz)', async () => {
    kur(YONETICI, 'Y', undefined, { emirler: [] });
    const t = await tablo();
    await within(t).findByText('ORN-UE-Y', undefined, { timeout: 10000 });
    await waitFor(() => { expect(t.querySelector('[data-yukleniyor]')).toBeNull(); }, { timeout: 10000 });
    expect(within(t).queryAllByRole('button', { name: / eksik, / })).toEqual([]);
  }, 40000);

  it('toplu geri çekme yalnız başlamamış yayındaki işte; onaydan sonra taslağa yazılır, çalışan iş değişmez', async () => {
    const { istekler, a, b } = kur(YONETICI, 'B');
    const t = await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
    const kutuA = within(t).getByRole('checkbox', { name: /Op 10 seç/ });
    const kutuB = within(t).getByRole('checkbox', { name: /Op 20 seç/ });
    expect(kutuB.matches(':disabled')).toBe(true);
    fireEvent.click(kutuA);
    fireEvent.click(screen.getByRole('button', { name: '1 işi geri çek' }));
    const p = await screen.findByRole('dialog', { name: 'Operatörden geri çek' });
    expect(yazim(istekler, a.id)).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => { expect(yazim(istekler, a.id).some((x) => x.status === 'draft' && x.dirty)).toBe(true); }, { timeout: 10000 });
    expect(yazim(istekler, b.id)).toEqual([]);
  }, 40000);

  it('3606-2: seçim çubuğu tek satır; sık işlemler görünür, gerisi Diğer menüsünde; Seçimi kaldır çubuğu kapatır', async () => {
    kur(YONETICI, 'N');
    const t = await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
    fireEvent.click(within(t).getByRole('checkbox', { name: /Op 10 seç/ }));
    const cubuk = screen.getByRole('toolbar', { name: 'Seçilenler' });
    expect(within(cubuk).getByRole('button', { name: '1 işi geri çek' })).toBeTruthy();
    expect(within(cubuk).queryByRole('button', { name: 'Seçimi kaldır' })).toBeNull();
    fireEvent.click(within(cubuk).getByRole('button', { name: 'Seçilenler için diğer işlemler' }));
    const menu = await screen.findByRole('menu', { name: 'Seçilenler için diğer işlemler' });
    expect(within(menu).getByRole('menuitem', { name: 'Kalite Merkezi’nden doldur' })).toBeTruthy();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Seçimi kaldır' }));
    await waitFor(() => { expect(screen.queryByRole('toolbar', { name: 'Seçilenler' })).toBeNull(); });
  }, 40000);

  it('çalışan iş tek tek çekilir ve pencere başladığını söyler; vazgeçince yazma gitmez', async () => {
    const { istekler, b } = kur(YONETICI, 'C');
    const t = await tablo();
    fireEvent.click(within(t).getByRole('button', { name: /Op 20 operatörden geri çek/ }));
    const p = await screen.findByRole('dialog', { name: 'Operatörden geri çek' });
    expect(within(p).getByText(/başlamış durumda/)).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await new Promise((r) => { setTimeout(r, 300); });
    expect(yazim(istekler, b.id)).toEqual([]);
  }, 40000);

  it('yayın yetkisi olmayan kişi tabloyu görür; seçim kutusu ve geri çekme düğmesi yok', async () => {
    const HAZIRLIKCI: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 4, ad: 'ORN Hazirlikci' } };
    kur(HAZIRLIKCI, 'H', { prep: ['page.op', 'page.prep'] });
    const t = await tablo();
    expect(within(t).getAllByText('ORN-UE-H').length).toBeGreaterThan(0);
    expect(within(t).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toplu seç' })).toBeNull();
    expect(within(t).queryByRole('button', { name: /geri çek/ })).toBeNull();
  }, 40000);

  it('3820: Kişi ve İlk parça sütunu paketten; gizli sütunda sorun varsa Sütunlar söyler; sütun açılınca hücre görünür, seçim saklanır', async () => {
    kur(YONETICI, 'P', undefined, undefined, { due: '2026-12-01', tmi: { emirId: 7, isEmriId: 1, opNo: 10, ilkParcaGerekli: true, plan: { canli: true, sira: 1, eslesiyor: true, kaynak: { tur: 'kisi', id: 4, ad: 'ORN Kişi' } }, planSaati: { baslangic: '2026-12-01T20:00:00', bitis: '2026-12-02T03:00:00' } } } as unknown as Partial<Pkg>);
    const t = await tablo();
    const satir = t.querySelector('[data-satir="p:tmi-ie-P1"]')!;
    expect(within(satir as HTMLElement).getByText('ORN Kişi')).toBeTruthy();
    expect(within(satir as HTMLElement).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(t).getByText(/Termin 01\.12\.2026/)).toBeTruthy();
    expect(within(t).queryByRole('columnheader', { name: /Plan başlangıcı/ })).toBeNull();
    const ozet = screen.getByText(/^Sütunlar/).closest('summary')!;
    await waitFor(() => { expect(ozet.textContent).toMatch(/\d+ sütunda sorun/); }, { timeout: 10000 });
    fireEvent.click(ozet);
    fireEvent.click(screen.getByRole('checkbox', { name: /Plan başlangıcı/ }));
    expect(within(t).getByRole('columnheader', { name: /Plan başlangıcı/ })).toBeTruthy();
    expect(within(satir as HTMLElement).getByText('Termin sonrası bitiyor')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(GIZLI) ?? '[]')).not.toContain('planBas');
  }, 40000);

  it('3884: operasyon satırı emir satırıyla aynı sütunlarda; sütun süzgeci operasyonu süzer, emir kalır; görünüm kaydedilir', async () => {
    kur(YONETICI, 'G');
    const t = await tablo();
    const sutunlar = (tr: Element | null) => [...(tr?.querySelectorAll('td[data-sutun]') ?? [])].map((td) => td.getAttribute('data-sutun'));
    const emir = t.querySelector('tr[data-satir^="e:"]');
    const op = t.querySelector('tr[data-satir="p:tmi-ie-G1"]');
    expect(sutunlar(emir).length).toBeGreaterThan(5);
    expect(sutunlar(op)).toEqual(sutunlar(emir));
    expect(sutunlar(t.querySelector('thead tr'))).toEqual([]);
    expect([...t.querySelectorAll('thead tr:first-child th[data-sutun]')].map((th) => th.getAttribute('data-sutun'))).toEqual(sutunlar(emir));
    fireEvent.click(within(t).getByRole('button', { name: 'Emir · adım sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir · adım süzgeci' }), { target: { value: 'op 20' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Emir · adım süzgeci' }), { key: 'Enter' });
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-G1"]')).toBeNull(); });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-G2"]')).not.toBeNull();
    expect(t.querySelector('tr[data-satir^="e:"]')).not.toBeNull();
    // 3962: görünümde açılan operasyona özgü sütun, görünüm uygulanınca yeniden gizlenmez (saklanan seçim sürüm işaretini taşır).
    const baglama = () => screen.getByRole('checkbox', { name: /Bağlama/ });
    fireEvent.click(baglama());
    await waitFor(() => { expect(t.querySelector('th[data-sutun="op:ayna"]')).not.toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: /Görünümü kaydet/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'ORN görünüm' } });
    fireEvent.submit(screen.getByRole('textbox', { name: 'Görünüm adı' }).closest('form')!);
    expect(await screen.findByRole('button', { name: 'ORN görünüm' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-G1"]')).not.toBeNull(); });
    fireEvent.click(baglama());
    await waitFor(() => { expect(t.querySelector('th[data-sutun="op:ayna"]')).toBeNull(); });
    fireEvent.click(screen.getByRole('button', { name: 'ORN görünüm' }));
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-G1"]')).toBeNull(); });
    expect(t.querySelector('th[data-sutun="op:ayna"]')).not.toBeNull();
  }, 40000);

  // 4386: makine adı (altında kod), terminalde son kişi, adetler; süzgeç metni kişi adını okur. Kayıtlar okunamazsa kişi plandan, tablo çizilir.
  const hucre = (t: HTMLElement, satir: string, sutun: string) => t.querySelector<HTMLElement>(`tr[data-satir="${satir}"] td[data-sutun="${sutun}"]`)!;
  it('4386 ayrıntılar: makine adı ve kodu, terminalde son kişi, adet ve hurda; emir satırında biten/hedef; kişi süzgeci', async () => {
    kur(YONETICI, 'A', undefined, undefined, {}, { kayitlar: { events: [
      { id: 'ORN-k1', cid: 'ORN-k1', kind: 'status', pkgId: 'tmi-ie-A2', userName: 'ORN Önceki', at: 1_700_000_000_000 },
      { id: 'ORN-k2', cid: 'ORN-k2', kind: 'status', pkgId: 'tmi-ie-A2', userName: 'ORN Operatör', at: 1_700_000_100_000 },
    ] } });
    const t = await tablo();
    expect(hucre(t, 'p:tmi-ie-A1', 'makine').textContent).toContain('ORN tezgah');
    expect(hucre(t, 'p:tmi-ie-A1', 'makine').textContent).toContain('ORN-IST');
    expect(hucre(t, 'p:tmi-ie-A2', 'uretim').textContent).toMatch(/12 \/ 40 adet/);
    expect(hucre(t, 'p:tmi-ie-A2', 'uretim').textContent).toMatch(/1 hurda/);
    expect(hucre(t, 'p:tmi-ie-A1', 'uretim').textContent).not.toMatch(/hurda/);
    await waitFor(() => { expect(hucre(t, 'p:tmi-ie-A2', 'kisi').textContent).toContain('ORN Operatör'); }, { timeout: 10000 });
    expect(hucre(t, 'p:tmi-ie-A2', 'kisi').textContent).toMatch(/Terminalde ·/);
    expect(hucre(t, 'p:tmi-ie-A1', 'kisi').textContent).not.toMatch(/ORN/);
    const emir = t.querySelector<HTMLElement>('tr[data-satir^="e:"]')!;
    expect(within(emir).getByText(/12 \/ 40 bitti/)).toBeTruthy();
    expect(emir.querySelector('td[data-sutun="uretim"]')!.textContent).toMatch(/1 hurda/);
    expect(emir.querySelector('td[data-sutun="makine"]')!.textContent).toContain('ORN tezgah');
    expect(emir.querySelector('td[data-sutun="kisi"]')!.textContent).toContain('ORN Operatör');
    expect([...t.querySelectorAll('thead tr:first-child th[data-sutun]')].map((th) => th.getAttribute('data-sutun')).filter((a) => a !== 'sec').slice(0, 5)).toEqual(['ad', 'makine', 'kisi', 'uretim', 'rota']);
    fireEvent.click(within(t).getByRole('button', { name: 'Kişi sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Kişi süzgeci' }), { target: { value: 'ORN Operatör' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Kişi süzgeci' }), { key: 'Enter' });
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-A1"]')).toBeNull(); });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-A2"]')).not.toBeNull();
  }, 40000);

  it('4386 kayıtlar okunamazsa kişi yalnız plandan gelir; tablo çizilir, hata gösterilmez', async () => {
    kur(YONETICI, 'Y', undefined, undefined, { tmi: { emirId: 7, isEmriId: 1, opNo: 10, plan: { canli: true, sira: 1, eslesiyor: true, kaynak: { tur: 'kisi', id: 4, ad: 'ORN Planlı' } } } } as unknown as Partial<Pkg>, { kayitHatasi: ['events'] });
    const t = await tablo();
    expect(hucre(t, 'p:tmi-ie-Y1', 'kisi').textContent).toContain('ORN Planlı');
    expect(hucre(t, 'p:tmi-ie-Y2', 'kisi').textContent).not.toMatch(/ORN/);
    expect(hucre(t, 'p:tmi-ie-Y2', 'uretim').textContent).toMatch(/12 \/ 40 adet/);
    expect(screen.queryByRole('alert')).toBeNull();
  }, 40000);

  it('4386 hurda yoksa hurda yazılmaz; makine süzgeci adı okur; kişi bilgisi tablo çizildikten sonra gelince hücre güncellenir', async () => {
    let birak = () => {};
    const bekle = new Promise<void>((r) => { birak = r; });
    kur(YONETICI, 'H', undefined, undefined, {}, { hurdasiz: true, kayitBekle: { events: bekle }, kayitlar: { events: [
      { id: 'ORN-k3', cid: 'ORN-k3', kind: 'status', pkgId: 'tmi-ie-H2', userName: 'ORN Geç Gelen', at: 1_700_000_200_000 },
    ] } });
    const t = await tablo();
    const emir = t.querySelector<HTMLElement>('tr[data-satir^="e:"]')!;
    expect(emir.querySelector('td[data-sutun="uretim"]')!.textContent).toMatch(/12 \/ 40 bitti/);
    expect(emir.querySelector('td[data-sutun="uretim"]')!.textContent).not.toMatch(/hurda/);
    expect(hucre(t, 'p:tmi-ie-H2', 'uretim').textContent).not.toMatch(/hurda/);
    expect(hucre(t, 'p:tmi-ie-H2', 'kisi').textContent).not.toMatch(/ORN/);
    birak();
    await waitFor(() => { expect(hucre(t, 'p:tmi-ie-H2', 'kisi').textContent).toContain('ORN Geç Gelen'); }, { timeout: 10000 });
    expect(emir.querySelector('td[data-sutun="kisi"]')!.textContent).toContain('ORN Geç Gelen');
    fireEvent.click(within(t).getByRole('button', { name: 'Makine sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Makine süzgeci' }), { target: { value: 'ORN tezgah' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Makine süzgeci' }), { key: 'Enter' });
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-H3"], tr[data-satir^="s:"]')).toBeNull(); });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-H1"]')).not.toBeNull();
    expect(t.querySelector('tr[data-satir="p:tmi-ie-H2"]')).not.toBeNull();
  }, 40000);

  // Testler karışık sırayla koşar; her testin harfi (kur'un ek'i) dosyada tektir, yoksa önceki testin paketi bu testinkinin yerine geçer.
  it('3816, 4487: birden çok emirde operasyonlar açık gelir (satır operasyondur); emir satırı kapatır ve açar, "Operasyonları kapat" hepsini kapatır', async () => {
    kur(YONETICI, 'E', undefined, undefined, { no: 'ORN-UE-E8', tmi: { emirId: 8, isEmriId: 1, opNo: 10 } } as Partial<Pkg>);
    const t = await screen.findByRole('table', { name: 'Hazırlık listesi' }, { timeout: 10000 });
    const kapat = await within(t).findByRole('button', { name: 'ORN-UE-E8 operasyonlarını kapat' }, { timeout: 10000 });
    expect(kapat.getAttribute('aria-expanded')).toBe('true');
    expect(t.querySelector('[data-satir="p:tmi-ie-E1"]')).not.toBeNull();
    fireEvent.click(kapat);
    expect(t.querySelector('[data-satir="p:tmi-ie-E1"]')).toBeNull();
    fireEvent.click(within(t).getByRole('button', { name: 'ORN-UE-E8 operasyonlarını aç' }));
    expect(t.querySelector('[data-satir="p:tmi-ie-E1"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Operasyonları kapat' }));
    expect(t.querySelector('[data-satir="p:tmi-ie-E1"]')).toBeNull();
    expect(t.querySelector('[data-satir="p:tmi-ie-E2"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bütün operasyonları aç' }));
    expect(t.querySelector('[data-satir="p:tmi-ie-E2"]')).not.toBeNull();
  }, 40000);

  // 4487 T9-T12: sade tablo (varsayılan sütunlar), satır işlemi, boş durumlar. Ekran Hazırlık'ın İşler sekmesidir.
  const islem = (t: HTMLElement, satir: string) => t.querySelector<HTMLElement>(`tr[data-satir="${satir}"] td[data-sutun="islem"]`)!;
  const hazirOzet = { emirler: [{ emirId: 7, hazirlik: { maddeler: [{ madde: 'cnc', durum: 'tamam', muafTutulur: true, isEmriDuzeyi: true }, { madde: 'yayin', durum: 'eksik', muafTutulur: false, isEmriDuzeyi: false }], muafiyetler: [], isEmirleri: [
    { isEmriId: 1, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: 'tamam' }, { madde: 'yayin', durum: 'eksik' }] }, { isEmriId: 2, opNo: 20, ad: 'Freze', bitti: false, maddeler: [] },
  ] } }] };

  it('T11: varsayılan 6 sütun (Operasyon, Makine, Hazırlık, Durum, Açıklama, İşlem); Seç yalnız toplu seçimde; sütun seçici kalır ve seçim saklanır', async () => {
    sade = true;
    kur(YONETICI, 'V');
    const t = await tablo();
    const basliklar = () => [...t.querySelectorAll('thead tr:first-child th[data-sutun]')].map((th) => th.getAttribute('data-sutun'));
    expect(basliklar()).toEqual(['ad', 'makine', 'hazirlik', 'durum', 'aciklama', 'islem']);
    fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
    expect(basliklar()).toEqual(['ad', 'sec', 'makine', 'hazirlik', 'durum', 'aciklama', 'islem']);
    fireEvent.click(screen.getByRole('button', { name: 'Seçimi bitir' }));
    expect(basliklar()).not.toContain('sec');
    fireEvent.click(screen.getByText(/^Sütunlar/).closest('summary')!);
    fireEvent.click(screen.getByRole('checkbox', { name: /Üretim/ }));
    expect(basliklar()).toContain('uretim');
    expect(JSON.parse(window.localStorage.getItem(GIZLI) ?? '[]')).not.toContain('uretim');
  }, 40000);

  it('T9: satırda tek düğme, işin sıradaki adımı; eksik taslakta Gönder yok, neden Açıklama\'da; paketsiz adımda düğme yok', async () => {
    sade = true;
    kur(YONETICI, 'I', undefined, undefined, { status: 'draft' });
    const t = await tablo();
    // Op 10 taslak ve CNC eksik: Eksik; yalnız Hazırla.
    await waitFor(() => { expect(within(islem(t, 'p:tmi-ie-I1')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hazırla']); }, { timeout: 10000 });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-I1"] td[data-sutun="durum"]')!.textContent).toBe('Eksik');
    expect(t.querySelector('tr[data-satir="p:tmi-ie-I1"] td[data-sutun="aciklama"]')!.textContent).toMatch(/^Eksik: .+\.$/);
    // Op 20 çalışıyor: Terminalde, Geri çek.
    expect(t.querySelector('tr[data-satir="p:tmi-ie-I2"] td[data-sutun="durum"]')!.textContent).toBe('Terminalde');
    expect(within(islem(t, 'p:tmi-ie-I2')).getByRole('button', { name: /Op 20 operatörden geri çek/ })).toBeTruthy();
    // Op 30'un paketi yok: Hazırlanacak, açıklama var, düğme yok.
    const s30 = t.querySelector<HTMLElement>('tr[data-satir^="s:"]')!;
    expect(s30.querySelector('td[data-sutun="durum"]')!.textContent).toBe('Hazırlanacak');
    expect(s30.querySelector('td[data-sutun="aciklama"]')!.textContent).toBe('İş paketi açılmadı.');
    expect(within(s30.querySelector<HTMLElement>('td[data-sutun="islem"]')!).queryByRole('button')).toBeNull();
    // Hazırla paketi açar.
    fireEvent.click(within(islem(t, 'p:tmi-ie-I1')).getByRole('button', { name: 'Hazırla' }));
    expect(await screen.findByRole('region', { name: 'İş paketi' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it.each([
    ['gec', 'Terminalde', 'Terminalde; eksik: NC program; başlatma engellenmez.', 'Geri çek'],
    ['sor', 'Terminalde', 'Terminalde; eksik: NC program; başlatırken gerekçe sorulur.', 'Geri çek'],
    ['durdur', 'Eksik', 'Terminalde ama eksik: NC program; operatör başlatamaz.', 'Hazırla'],
  ])('4960: NC programı eksik gönderilen iş, Ayarlar\'daki değere göre (%s): %s', async (etki, durum, aciklama, dugme) => {
    sade = true;
    const ozet = { emirler: [{ emirId: 7, hazirlik: { maddeler: [{ madde: 'cnc', durum: 'eksik', muafTutulur: true, isEmriDuzeyi: true, etki }], muafiyetler: [], isEmirleri: [
      { isEmriId: 1, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc', durum: 'eksik', etki }] }, { isEmriId: 2, opNo: 20, ad: 'Freze', bitti: false, maddeler: [] },
    ] } }] };
    kur(YONETICI, `E${etki}`, undefined, ozet);
    const t = await tablo();
    const satir = `p:tmi-ie-E${etki}1`;
    await waitFor(() => { expect(t.querySelector(`tr[data-satir="${satir}"] td[data-sutun="aciklama"]`)!.textContent).toBe(aciklama); }, { timeout: 10000 });
    expect(t.querySelector(`tr[data-satir="${satir}"] td[data-sutun="durum"]`)!.textContent).toBe(durum);
    expect(within(islem(t, satir)).getAllByRole('button').map((b) => b.textContent)).toEqual([dugme]);
  }, 40000);

  it('T9: hazır taslakta Gönder açık ve bugünkü gönderme penceresini açar; yazma pencerede onaylanmadan gitmez', async () => {
    sade = true;
    const { istekler, a } = kur(YONETICI, 'R', undefined, hazirOzet, { status: 'draft' });
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-R1"] td[data-sutun="durum"]')!.textContent).toBe('Gönderilmeye hazır'); }, { timeout: 10000 });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-R1"] td[data-sutun="hazirlik"]')!.textContent).toMatch(/1 \/ 1/);
    const gonder = within(islem(t, 'p:tmi-ie-R1')).getByRole('button', { name: /Op 10 terminale gönder/ });
    expect(gonder.matches(':disabled')).toBe(false);
    fireEvent.click(gonder);
    expect(await screen.findByRole('dialog', { name: 'Terminale gönder · 1 iş seçildi' })).toBeTruthy();
    expect(yazim(istekler, a.id)).toEqual([]);
  }, 40000);

  it('T9: pkg.edit ve pkg.publish yoksa satırda yalnız Aç', async () => {
    sade = true;
    const IZLEYICI: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 5, ad: 'ORN Izleyici' } };
    kur(IZLEYICI, 'O', { prep: ['page.op', 'page.prep'] }, undefined, { status: 'draft' });
    const t = await tablo();
    for (const id of ['p:tmi-ie-O1', 'p:tmi-ie-O2']) {
      await waitFor(() => { expect(within(islem(t, id)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Aç']); }, { timeout: 10000 });
    }
  }, 40000);

  it('4713: eskiden onaya gönderilmiş ya da geri gönderilmiş iş hazırlığına göre Gönder alır; Kalite onayı çipi ve Onayla yok', async () => {
    sade = true;
    for (const [e, ek] of [['Q', { apReq: { at: 5, by: 'ORN' } }], ['U', { apReq: { at: 5, by: 'ORN' }, approval: { ok: false, at: 6, by: 'ORN', note: 'ORN not' } }]] as const) {
      kur(YONETICI, e, undefined, hazirOzet, { status: 'draft', ...ek } as Partial<Pkg>);
      const t = await tablo();
      const satir = `p:tmi-ie-${e}1`;
      await waitFor(() => { expect(t.querySelector(`tr[data-satir="${satir}"] td[data-sutun="durum"]`)!.textContent).toBe('Gönderilmeye hazır'); }, { timeout: 10000 });
      expect(within(islem(t, satir)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Gönder']);
      expect(within(screen.getByRole('group', { name: 'İş durumu' })).queryByRole('button', { name: /Kalite onayı/ })).toBeNull();
      cleanup();
      window.localStorage.clear();
    }
  }, 60000);

  it('T12: seçili çipte satır yoksa "Bu durumda iş yok." ve Tümünü göster', async () => {
    sade = true;
    kur(YONETICI, 'W');
    await tablo();
    const g = screen.getByRole('group', { name: 'İş durumu' });
    fireEvent.click(await within(g).findByRole('button', { name: /^Uyarılı 0$/ }, { timeout: 10000 }));
    const bos = await screen.findByText(/^Bu durumda iş yok\./);
    fireEvent.click(within(bos).getByRole('button', { name: 'Tümünü göster' }));
    expect(within(g).getByRole('button', { name: /^Tümü/ }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByRole('table', { name: 'Hazırlık listesi' })).toBeTruthy();
  }, 40000);


  it('T12: hiç paket yoksa "Hazırlanacak iş yok" ve Yeni paket (yalnız düzenleme yetkisiyle)', async () => {
    sunucuKur(YONETICI, { belgeler: { pkgs: [], results: [], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] }, uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } } });
    arkonAc('/arkon/hazirlik');
    const bos = await screen.findByText(/^Hazırlanacak iş yok\./, undefined, { timeout: 10000 });
    expect(within(bos).getByRole('button', { name: 'Yeni paket' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Hazırlık listesi' })).toBeNull();
  }, 40000);

  it('T9 (Test D1): terminalde ve değişikliği olan iş satırında Gönder (yeni sürümü gönderir); Geri çek değil', async () => {
    sade = true;
    kur(YONETICI, 'D', undefined, hazirOzet, { status: 'published', dirty: true });
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-D1"] td[data-sutun="durum"]')!.textContent).toBe('Terminalde'); }, { timeout: 10000 });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-D1"] td[data-sutun="aciklama"]')!.textContent).toBe('Değişiklik var; terminale gönderilmedi.');
    expect(within(islem(t, 'p:tmi-ie-D1')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['ORN-UE-D Op 10 terminale gönder']);
  }, 40000);

  it('4526: çizimsiz terminale gitmiş, değişikliği olmayan iş satırında Gönder ve nedeni', async () => {
    sade = true;
    kur(YONETICI, 'CZ', undefined, hazirOzet, { status: 'published', dirty: false, from: 'tmi', files: [], malzemeCizimleri: [{ belgeId: 77, ad: 'ORN resim', tip: 'pdf' }] });
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-CZ1"] td[data-sutun="durum"]')!.textContent).toBe('Terminalde'); }, { timeout: 10000 });
    expect(t.querySelector('tr[data-satir="p:tmi-ie-CZ1"] td[data-sutun="aciklama"]')!.textContent).toBe('Teknik resim ve 3B model olmadan gitti; Gönder malzemenin çizimini ekler.');
    expect(within(islem(t, 'p:tmi-ie-CZ1')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['ORN-UE-CZ Op 10 terminale gönder']);
  }, 40000);

  it('T9 (Test D3): pkg.publish yoksa hazır işte Gönder yok; pkg.edit varsa Hazırla, yoksa Aç', async () => {
    sade = true;
    const DUZENLER: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 7, ad: 'ORN Duzenler' } };
    kur(DUZENLER, 'H', { prep: ['page.op', 'page.prep', 'pkg.edit'] }, hazirOzet, { status: 'draft' });
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-H1"] td[data-sutun="durum"]')!.textContent).toBe('Gönderilmeye hazır'); }, { timeout: 10000 });
    expect(within(islem(t, 'p:tmi-ie-H1')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hazırla']);
    cleanup();
    window.localStorage.clear();
    const IZLEYICI: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 8, ad: 'ORN Izleyici' } };
    kur(IZLEYICI, 'J', { prep: ['page.op', 'page.prep'] }, hazirOzet, { status: 'draft' });
    const t2 = await tablo();
    await waitFor(() => { expect(t2.querySelector('tr[data-satir="p:tmi-ie-J1"] td[data-sutun="durum"]')!.textContent).toBe('Gönderilmeye hazır'); }, { timeout: 10000 });
    expect(within(islem(t2, 'p:tmi-ie-J1')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Aç']);
  }, 60000);

  it('T9 (Test D5): biten işte düzenleyene de yalnız Aç', async () => {
    sade = true;
    kur(YONETICI, 'B', undefined, hazirOzet, { status: 'done' });
    await tablo();
    fireEvent.click(await within(screen.getByRole('group', { name: 'İş durumu' })).findByRole('button', { name: /^Biten 1$/ }, { timeout: 10000 }));
    const t = await tablo();
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-B1"] td[data-sutun="durum"]')!.textContent).toBe('Biten'); }, { timeout: 10000 });
    expect(within(islem(t, 'p:tmi-ie-B1')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Aç']);
  }, 40000);

  it('T12 (Test D6): hiç paket yokken pkg.edit olmayan kişide Yeni paket yok', async () => {
    const IZLEYICI: Deneme = { rol: 'prep', kullanici: { ...YONETICI.kullanici, id: 9, ad: 'ORN Izleyici' } };
    sunucuKur(IZLEYICI, { belgeler: { pkgs: [], results: [], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'perms', surum: 1, govde: { v: { prep: ['page.op', 'page.prep'] } } }] }, uclar: { 'GET /adimli-emirler/hazirlik-ozeti': { emirler: [] } } });
    arkonAc('/arkon/hazirlik');
    const bos = await screen.findByText(/^Hazırlanacak iş yok\./, undefined, { timeout: 10000 });
    expect(within(bos).queryByRole('button', { name: 'Yeni paket' })).toBeNull();
  }, 40000);

});
