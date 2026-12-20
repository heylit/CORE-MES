import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4213-3: terminalin kendi sorduğu üç engel (B2 hedef aşımı, B7 hedefe ulaşmadan bitirme, B8 zorunlu talimat) Çalışma kurallarındaki
// kipe göre durdurur, sorar ya da sorulmadan geçer. Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = (target: number) => ({
  id: 'tmi-ie-79', no: 'UE-DENEME-79', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 79, isEmriId: 790 },
});
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const SECENEKLER = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }, { deger: 'gec', etiket: 'Direkt geç' }];
const HEDEF = 'uretim-emirleri.terminal-hedef-asimi';
const BITIRME = 'uretim-emirleri.terminal-eksik-bitirme';
const TALIMAT = 'uretim-emirleri.terminal-talimat-eksigi';
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar?: { state?: string }[] }).satirlar ?? []);
const adim = (id: number, ad: string, asama: string) => ({
  id, sira: id, ad, aciklama: null, asama, zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null,
});

// Sayı düzeltme (prod.fix) operatörün varsayılanındadır (4491); duzeltir=false testleri de varsayılanla koşar.
const YETKI = { kimlik: 'perms', surum: 1, govde: { v: { operator: ['page.op', 'prod.run', 'prod.fix', 'logi.req'] } } };

// kipler null: kurallar okunamaz (sunucu hatası), terminal 4213 öncesi davranışta kalır.
function kur(kipler: Record<string, string> | null, target: number, talimat: unknown[] = [], duzeltir = false): { istekler: Istek[]; atlama: unknown[]; gecisler: unknown[] } {
  const p = paket(target);
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: p.id, surum: 1, govde: p }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, ...(duzeltir ? [YETKI] : [])] } });
  const asil = globalThis.fetch;
  const atlama: unknown[] = [];
  const gecisler: unknown[] = [];
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (a.endsWith('/uretim-emirleri/79/terminal-gecis')) { gecisler.push(JSON.parse(String(istek?.body))); return new Response(JSON.stringify({ kayitId: 1 }), { status: 200 }); }
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) {
      if (kipler === null) return new Response(JSON.stringify({ hata: { kod: 'IC_HATA', mesaj: 'x' } }), { status: 500 });
      const ayarlar = Object.entries(kipler).map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: SECENEKLER }, guncelleyen: null, zaman: null }));
      return new Response(JSON.stringify({ ayarlar, maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 }), { status: 200 });
    }
    if (a.endsWith('/oturum/cihaz')) return new Response(JSON.stringify({ ortak: false }), { status: 200 });
    if (a.endsWith('/uretim-emirleri/79/talimat-atlama')) { atlama.push(JSON.parse(String(istek?.body))); return new Response(JSON.stringify({ kayitId: 1 }), { status: 200 }); }
    if (/\/uretim-emirleri\/79$/.test(a)) return new Response(JSON.stringify({ adimlar: talimat }), { status: 200 });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  return { istekler, atlama, gecisler };
}

const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
async function baslat(istekler: Istek[]): Promise<void> {
  expect(await screen.findByRole('heading', { name: /UE-DENEME-79/ }, { timeout: 10000 })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 300));
  fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
  const k = await screen.findByRole('dialog', { name: 'Malzeme etiketini okut' }, { timeout: 10000 });
  fireEvent.change(within(k).getByLabelText(/^Malzeme etiketi$/), { target: { value: 'RP:5' } });
  fireEvent.click(within(k).getByRole('button', { name: /Etiketle başlat/ }));
  await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
}
async function bitir(): Promise<void> {
  const b = await waitFor(() => grup().getByRole('button', { name: /Bitir/ }), { timeout: 10000 });
  fireEvent.click(b);
  fireEvent.click(b);
}
const arti = () => screen.getByRole('button', { name: 'İyi +1' });
// Sayım iletisi "İyi parça +1 · <toplam>" sayının ekrana girdiğini söyler.
const sayildi = async (n: number) => { expect(await screen.findByText(new RegExp(`\\+1 · ${String(n)}$`), undefined, { timeout: 10000 })).toBeTruthy(); };

describe('4213-3 B7 hedefe ulaşmadan bitirme', () => {
  it('Direkt geç: pencere açılmadan biter', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20);
    await baslat(istekler);
    await bitir();
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hedefe ulaşılmadı' })).toBeNull();
  }, 40000);

  // 4273 madde 6: Gerekçeyle geç gerekçe ister; gerekçe CORE'a yazılınca iş biter.
  it('Gerekçeyle geç: "Hedefe ulaşılmadı" gerekçe ister, gerekçe CORE\'a yazılınca bitirir', async () => {
    const { istekler, gecisler } = kur({ [BITIRME]: 'sor' }, 20);
    await baslat(istekler);
    await bitir();
    const p = await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, { timeout: 10000 });
    // 4637 F2 a: Bitir özeti iyi, hatalı (hurda) ve eksik adedi ayrı yazar.
    const ozet = Array.from(p.querySelectorAll('.tc-ay1-bitir-ozet > div')).map((d) => `${d.querySelector('dt')?.textContent ?? ''} ${d.querySelector('dd')?.textContent ?? ''}`);
    // Hatalı sayısı sunucudan okunmadıysa "—" (sıfır uydurulmaz).
    expect(ozet).toEqual(['İyi 0', 'Hatalı —', 'Eksik 20']);
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN parti yarıda kesildi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle bitir' }));
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(gecisler).toEqual([expect.objectContaining({ isEmriId: 790, kural: 'eksik-bitirme', eylem: 'bitir', gerekce: 'ORN parti yarıda kesildi' })]);
  }, 40000);

  it('Durdur: bitirilmez, ne pencere ne bitiş', async () => {
    const { istekler } = kur({ [BITIRME]: 'durdur' }, 20);
    await baslat(istekler);
    await bitir();
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByRole('dialog', { name: 'Hedefe ulaşılmadı' })).toBeNull();
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    expect(grup().getByRole('button', { name: /Bitir/ })).toBeTruthy();
  }, 40000);

  it('kurallar okunamazsa bugünkü gibi sorar', async () => {
    const { istekler } = kur(null, 20);
    await baslat(istekler);
    await bitir();
    expect(await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);
});

describe('4213-3 B8 zorunlu talimat maddesi', () => {
  const ONCE = [adim(1, 'ORN aparatı bağla', 'on_hazirlik')];
  it('Direkt geç: sormadan başlar, atlanan madde CORE\'a yine yazılır', async () => {
    const { istekler, atlama } = kur({ [TALIMAT]: 'gec' }, 20, ONCE);
    expect(await screen.findByRole('button', { name: '1 zorunlu madde eksik' }, { timeout: 10000 })).toBeTruthy();
    await baslat(istekler);
    expect(screen.queryByRole('dialog', { name: /zorunlu madde eksik/ })).toBeNull();
    await waitFor(() => { expect(atlama).toEqual([{ eylem: 'baslat', adimIdler: [1] }]); }, { timeout: 10000 });
  }, 40000);

  it('Durdur: pencerede "Yine de başlat" yok, iş başlamaz', async () => {
    const { istekler, atlama } = kur({ [TALIMAT]: 'durdur' }, 20, ONCE);
    expect(await screen.findByRole('button', { name: '1 zorunlu madde eksik' }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' });
    expect(within(p).queryByRole('button', { name: 'Yine de başlat' })).toBeNull();
    expect(within(p).getByText(/işaretlenmeden iş başlamaz/)).toBeTruthy();
    expect(within(p).getByRole('button', { name: 'Talimatlara dön' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 500));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
    expect(atlama).toEqual([]);
  }, 40000);

  // 4273 madde 6 (Test O4, O4b): Gerekçeyle geç'te talimat penceresi gerekçe ister; gövde kural ve eylemi taşır.
  it('Gerekçeyle geç: başlatırken gerekçe ister, gerekçe CORE\'a yazılınca başlar (talimat-eksigi, baslat)', async () => {
    const { istekler, atlama, gecisler } = kur({ [TALIMAT]: 'sor' }, 20, ONCE);
    expect(await screen.findByRole('button', { name: '1 zorunlu madde eksik' }, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' });
    expect(within(p).queryByRole('button', { name: 'Yine de başlat' })).toBeNull();
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN aparat başka tezgahta' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle başlat' }));
    const k = await screen.findByRole('dialog', { name: 'Malzeme etiketini okut' }, { timeout: 10000 });
    expect(gecisler).toEqual([{ isEmriId: 790, kural: 'talimat-eksigi', eylem: 'baslat', gerekce: 'ORN aparat başka tezgahta', ayrinti: 'ORN aparatı bağla' }]);
    fireEvent.change(within(k).getByLabelText(/^Malzeme etiketi$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(k).getByRole('button', { name: /Etiketle başlat/ }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(atlama).toEqual([{ eylem: 'baslat', adimIdler: [1] }]);
  }, 40000);

  it('Gerekçeyle geç: bitirirken eksik "Bitince" maddesi gerekçe ister (talimat-eksigi, bitir)', async () => {
    const { istekler, gecisler } = kur({ [TALIMAT]: 'sor', [BITIRME]: 'gec' }, 20, [adim(2, 'ORN talaşı temizle', 'bitis')]);
    await baslat(istekler);
    await bitir();
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, { timeout: 10000 });
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN temizlik sonraki vardiyada' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle bitir' }));
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(gecisler).toEqual([{ isEmriId: 790, kural: 'talimat-eksigi', eylem: 'bitir', gerekce: 'ORN temizlik sonraki vardiyada', ayrinti: 'ORN talaşı temizle' }]);
  }, 40000);
});

describe('4213-3 B2 hedefi aşan sağlam sayım', () => {
  it('Durdur: hedefe varınca +1 kapanır', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await waitFor(() => { expect((arti() as HTMLButtonElement).disabled).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('Gerekçeyle geç: hedefte bir kez sorulur; gerekçeyle sayar, ikinci kez sorulmaz', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await sayildi(1);
    expect((arti() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(arti());
    const p = await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN fazla parça istendi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle say' }));
    await sayildi(2);
    expect(gecisler).toEqual([expect.objectContaining({ kural: 'hedef-asimi', eylem: 'sayim', gerekce: 'ORN fazla parça istendi' })]);
    fireEvent.click(arti());
    await sayildi(3);
    expect(screen.queryByRole('dialog', { name: 'Hedef adede ulaşıldı' })).toBeNull();
  }, 40000);

  it('Direkt geç: hedef aşılırken sorulmadan sayar', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    fireEvent.click(arti());
    await sayildi(2);
    expect(screen.queryByRole('dialog', { name: 'Hedef adede ulaşıldı' })).toBeNull();
  }, 40000);
});

// DEVIR 4213-3 madde 2: Direkt geç'te toplu giriş ve sayı düzeltmede hedef üst sınırı kalkar; Durdur'da sınır kalır.
async function topluGrup(): Promise<ReturnType<typeof within>> {
  const g = screen.queryByRole('group', { name: 'Toplu giriş' });
  if (g) return within(g);
  fireEvent.click(await screen.findByRole('button', { name: /Toplu giriş/ }, { timeout: 10000 }));
  return within(await screen.findByRole('group', { name: 'Toplu giriş' }, { timeout: 10000 }));
}
async function duzeltmeAc(): Promise<ReturnType<typeof within>> {
  fireEvent.click(await screen.findByRole('button', { name: /sayıyı düzelt/ }, { timeout: 10000 }));
  return within(await screen.findByRole('dialog', { name: 'İyi parça sayısını düzelt' }, { timeout: 10000 }));
}
const tuslaYaz = (d: ReturnType<typeof within>, rakamlar: string) => { for (const r of rakamlar) fireEvent.click(d.getByRole('button', { name: r })); };

describe('4213-3 B2 hedef üst sınırı (toplu giriş, sayı düzeltme)', () => {
  it('Durdur: toplu girişte kalandan fazla sağlam kaydedilemez', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur' }, 2);
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    expect((g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(g.getByText(/Sağlam en çok 2/)).toBeTruthy();
  }, 40000);

  it('Direkt geç: toplu girişte kalandan fazla sağlam kaydedilir', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 2);
    await baslat(istekler);
    const g = await topluGrup();
    expect(g.queryByText(/Sağlam en çok/)).toBeNull();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    const k = g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement;
    expect(k.disabled).toBe(false);
    fireEvent.click(k);
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":5'))).toBe(true); }, { timeout: 10000 });
  }, 40000);

  it('Durdur: sayı düzeltmede hedeften büyük değer yazılamaz', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur' }, 2, [], true);
    await baslat(istekler);
    const d = await duzeltmeAc();
    tuslaYaz(d, '9');
    expect(d.getByRole('status').textContent).not.toContain('9');
  }, 40000);

  it('Direkt geç: sayı düzeltmede hedeften büyük değer onaylanır', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 2, [], true);
    await baslat(istekler);
    const d = await duzeltmeAc();
    tuslaYaz(d, '9');
    expect(d.getByRole('status').textContent).toContain('9');
    const onay = d.getByRole('button', { name: 'Onayla' }) as HTMLButtonElement;
    expect(onay.disabled).toBe(false);
    fireEvent.click(onay);
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":9'))).toBe(true); }, { timeout: 10000 });
  }, 40000);
});
