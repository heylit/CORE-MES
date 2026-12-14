import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type { Pkg } from './tipler.ts';

// 4393: takip tablosu emir başına sayfalıdır (sayfada en çok 50 emir; emir ve operasyonları aynı sayfada). Her emrin iki adımı
// (Op 10, Op 20) yayında paketlidir. Adlar ve sayılar uydurmadır (ORN-). Arkon deposu dosya içinde paylaşılır: her test kendi önekiyle.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const TESIS = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'ORN-IST', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const paket = (on: string, emir: number, opNo: number, makine = 'ORN-IST'): Pkg => ({
  id: `tmi-ie-${on}${String(emir)}-${String(opNo)}`, no: `ORN-UE-${on}${String(emir).padStart(3, '0')}`, opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN parça',
  rev: 'A', op: `Op ${String(opNo)}`, machine: makine, target: 10, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [], status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, by: 'ORN', publishedAt: 2,
  tmi: { emirId: emir, isEmriId: emir * 10 + opNo / 10, opNo },
} as Pkg);
// emirMakinesi: her emrin kendi istasyonu (istasyona göre gruplamada da emir sayısı kadar blok kalsın). ozet: hazırlık özeti cevabı.
function kur(on: string, emirSayisi: number, adres = '/arkon/hazirlik', { emirMakinesi = false, ozet = { emirler: [] as unknown[] } } = {}) {
  const pkgs = Array.from({ length: emirSayisi }, (_, i) => {
    const m = emirMakinesi ? `ORN-M${String(i + 1)}` : undefined;
    return [paket(on, i + 1, 10, m), paket(on, i + 1, 20, m)];
  }).flat();
  const belgeler = pkgs.map((p) => ({ kimlik: p.id, surum: 1, govde: p }));
  sunucuKur(YONETICI, {
    belgeler: { pkgs: belgeler, results: [], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }] },
    uclar: { 'GET /adimli-emirler/hazirlik-ozeti': ozet },
  });
  arkonAc(adres);
  return belgeler;
}
// Her emirde CNC programı eksik (emir ve iki iş emri düzeyinde): eksik madde süzgeci bütün emirleri bırakır.
const cncEksik = (emirSayisi: number) => ({
  emirler: Array.from({ length: emirSayisi }, (_, i) => ({
    emirId: i + 1,
    hazirlik: {
      maddeler: [{ madde: 'cnc', durum: 'eksik', muafTutulur: true, isEmriDuzeyi: true }], muafiyetler: [],
      isEmirleri: [10, 20].map((opNo) => ({ isEmriId: (i + 1) * 10 + opNo / 10, opNo, ad: 'ORN', bitti: false, maddeler: [{ madde: 'cnc', durum: 'eksik' }] })),
    },
  })),
});
// Başka sekmeden gelen ilerleme iletisi: ekran paketleri sunucudan yeniden okur.
const iletiGelsin = () => { window.dispatchEvent(new StorageEvent('storage', { key: 'arkon:ping', newValue: JSON.stringify({ type: 'progress', mid: `orn-${String(Date.now())}` }) })); };
const suzgecPaneli = () => {
  const d = screen.getByRole('button', { name: 'Süzgeç ve gruplama' });
  if (d.getAttribute('aria-expanded') !== 'true') fireEvent.click(d);
};
const tablo = async () => {
  const t = await screen.findByRole('table', { name: 'Hazırlık listesi' }, { timeout: 15000 });
  await waitFor(() => { expect(t.querySelector('tr[data-satir^="e:"]')).not.toBeNull(); }, { timeout: 15000 });
  return t;
};
const emirSatirlari = (t: HTMLElement) => [...t.querySelectorAll('tbody tr[data-satir^="e:"]')];
const opSatirlari = (t: HTMLElement) => [...t.querySelectorAll('tbody tr[data-satir^="p:"]')];
const sayfalama = () => screen.queryByRole('navigation', { name: 'Hazırlık listesi sayfaları' });
const ozet = () => { const n = sayfalama(); return n === null ? null : within(n).getByRole('status').textContent; };
const sonraki = () => { fireEvent.click(within(sayfalama()!).getByRole('button', { name: 'Sonraki sayfa' })); };

describe('4393 Hazırlık listesi sayfalı', () => {
  it('sayfalı: 120 emirde sayfada 50 emir; özet ve sayfa yeri; emir bölünmez, operasyonları emriyle aynı sayfada', async () => {
    kur('S', 120);
    const t = await tablo();
    expect(emirSatirlari(t)).toHaveLength(50);
    expect(ozet()).toBe('120 kayıttan 1–50');
    expect(within(sayfalama()!).getByText('1 / 3')).toBeTruthy();
    // 4487: operasyonlar açık gelir.
    await waitFor(() => { expect(opSatirlari(t)).toHaveLength(100); });
    // Her operasyon satırının emri bu sayfada ve hemen üstündeki emir bloğunda.
    const sira = [...t.querySelectorAll('tbody tr[data-satir]')].map((tr) => tr.getAttribute('data-satir')!);
    expect(sira[0]).toMatch(/^e:/);
    expect(sira.slice(1, 3)).toEqual(['p:tmi-ie-S1-10', 'p:tmi-ie-S1-20']);
    expect(sira.filter((x) => x.startsWith('e:'))).toHaveLength(50);
    expect(sira.at(-1)).toBe('p:tmi-ie-S50-20');
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    // Açık operasyonlar sayfa değişince açık kalır.
    expect(opSatirlari(t)).toHaveLength(100);
    expect(opSatirlari(t)[0]!.getAttribute('data-satir')).toBe('p:tmi-ie-S51-10');
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 101–120'); });
    expect(emirSatirlari(t)).toHaveLength(20);
    expect(screen.getByRole('button', { name: 'Operasyonları kapat' })).toBeTruthy();
  }, 60000);

  it('sayfasız: 50 emir ve altında sayfalama yok, liste bugünkü gibi; ipucu "Bütün operasyonları aç"', async () => {
    kur('Z', 50);
    const t = await tablo();
    expect(emirSatirlari(t)).toHaveLength(50);
    expect(sayfalama()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Operasyonları kapat' }));
    expect(screen.getByRole('button', { name: 'Bütün operasyonları aç' }).getAttribute('title')).toBe('Bütün operasyonları aç');
  }, 60000);

  it('hepsini aç sayfalı listede bütün sayfaları açar, yalnız bulunulan sayfa çizilir; ipucu bunu söyler', async () => {
    kur('H', 51);
    const t = await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Operasyonları kapat' }));
    await waitFor(() => { expect(opSatirlari(t)).toHaveLength(0); });
    const dugme = screen.getByRole('button', { name: 'Bütün operasyonları aç' });
    expect(dugme.getAttribute('title')).toBe('Bütün sayfalardaki operasyonları açar');
    fireEvent.click(dugme);
    await waitFor(() => { expect(opSatirlari(t)).toHaveLength(100); });
    sonraki();
    await waitFor(() => { expect(emirSatirlari(t)).toHaveLength(1); });
    expect(opSatirlari(t).map((tr) => tr.getAttribute('data-satir'))).toEqual(['p:tmi-ie-H51-10', 'p:tmi-ie-H51-20']);
  }, 60000);

  it('süzgeç değişince ilk sayfaya dönülür; toplam süzülmüş emir sayısıdır', async () => {
    kur('F', 120);
    const t = await tablo();
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    fireEvent.click(within(t).getByRole('button', { name: 'Emir · adım sütunu' }));
    const kutu = screen.getByRole('searchbox', { name: 'Emir · adım süzgeci' });
    fireEvent.change(kutu, { target: { value: 'ORN-UE-F1' } });
    fireEvent.keyDown(kutu, { key: 'Enter' });
    // ORN-UE-F1xx ve ORN-UE-F001..F019 değil: no üç haneye tamamlanır, "F1" ile başlayanlar F100-F120 (21 emir).
    await waitFor(() => { expect(sayfalama()).toBeNull(); });
    expect(emirSatirlari(t)).toHaveLength(21);
    fireEvent.click(within(t).getByRole('button', { name: 'Emir · adım sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Emir · adım süzgeci' }), { target: { value: 'ORN-UE-F' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Emir · adım süzgeci' }), { key: 'Enter' });
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 1–50'); });
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    // Durum çipi de süzgeçtir; başka çipe gidip aynı süzgece dönmek de eski sayfayı geri getirmez.
    const cipler = screen.getByRole('group', { name: 'İş durumu' });
    fireEvent.click(within(cipler).getByRole('button', { name: /^Biten/ }));
    await waitFor(() => { expect(ozet()).toBeNull(); });
    fireEvent.click(within(cipler).getByRole('button', { name: /^Tümü/ }));
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 1–50'); });
  }, 60000);

  it('açık paketin emri başka sayfadaysa o sayfaya gidilir; kullanıcı sayfa değiştirince geri çekilmez', async () => {
    kur('A', 120, '/arkon/hazirlik/tmi-ie-A110-20');
    const t = await tablo();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 101–120'); }, { timeout: 15000 });
    await waitFor(() => { expect(t.querySelector('tr[data-satir="p:tmi-ie-A110-20"]')?.getAttribute('data-tur')).toBe('op guncel'); });
    fireEvent.click(within(sayfalama()!).getByRole('button', { name: 'İlk sayfa' }));
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 1–50'); });
    await new Promise((r) => { setTimeout(r, 300); });
    expect(ozet()).toBe('120 kayıttan 1–50');
  }, 60000);

  it('seçim sayfalar arasında korunur; çubuk toplam seçili işi yazar', async () => {
    kur('C', 60);
    const t = await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Toplu seç' }));
    await waitFor(() => { expect(opSatirlari(t)).toHaveLength(100); });
    fireEvent.click(within(opSatirlari(t)[0]! as HTMLElement).getByRole('checkbox'));
    expect(await screen.findByText('1 iş seçili')).toBeTruthy();
    sonraki();
    await waitFor(() => { expect(emirSatirlari(t)).toHaveLength(10); });
    fireEvent.click(within(opSatirlari(t)[0]! as HTMLElement).getByRole('checkbox'));
    expect(await screen.findByText('2 iş seçili')).toBeTruthy();
    fireEvent.click(within(sayfalama()!).getByRole('button', { name: 'Önceki sayfa' }));
    await waitFor(() => { expect(emirSatirlari(t)).toHaveLength(50); });
    expect((within(opSatirlari(t)[0]! as HTMLElement).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('2 iş seçili')).toBeTruthy();
  }, 60000);

  it('eksik madde seçilince ilk sayfaya dönülür', async () => {
    kur('X', 120, undefined, { ozet: cncEksik(120) });
    await tablo();
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    suzgecPaneli();
    fireEvent.change(screen.getByRole('combobox', { name: /Eksik madde/ }), { target: { value: 'cnc' } });
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 1–50'); });
  }, 60000);

  it('gruplama değişince ilk sayfaya dönülür', async () => {
    kur('G', 120, undefined, { emirMakinesi: true });
    await tablo();
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    suzgecPaneli();
    fireEvent.click(within(screen.getByRole('group', { name: 'İşleri grupla' })).getByRole('button', { name: 'İstasyon' }));
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 1–50'); });
  }, 60000);

  it('aynı süzgeçte emir sayısı azalınca son sayfanın ötesinde kalınmaz', async () => {
    const belgeler = kur('K', 120);
    const t = await tablo();
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 51–100'); });
    sonraki();
    await waitFor(() => { expect(ozet()).toBe('120 kayıttan 101–120'); });
    belgeler.splice(120);
    iletiGelsin();
    await waitFor(() => { expect(ozet()).toBe('60 kayıttan 51–60'); }, { timeout: 10000 });
    expect(emirSatirlari(t)).toHaveLength(10);
  }, 60000);
});
