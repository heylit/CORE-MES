import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EMIR_SEC_OLAYI, type EmirSecimiPenceresi } from '../../../../../../arkon/web/src/data/emir-secimi.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4213-3: terminalin kendi sorduğu üç engel (B2 hedef aşımı, B7 hedefe ulaşmadan bitirme, B8 zorunlu talimat) Çalışma kurallarındaki
// kipe göre durdurur, sorar ya da sorulmadan geçer. Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const paket = (target: number) => ({
  id: 'tmi-ie-79', no: 'UE-DENEME-79', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
  target, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '',
  plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 79, isEmriId: 790, opNo: 10 } as { emirId: number; isEmriId: number; opNo?: number },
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
function kur(kipler: Record<string, string> | null, target: number, talimat: unknown[] = [], duzeltir = false, ek: ReturnType<typeof paket>[] = []): { istekler: Istek[]; atlama: unknown[]; gecisler: unknown[] } {
  const p = paket(target);
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [p, ...ek].map((x) => ({ kimlik: x.id, surum: 1, govde: x })), kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }, ...(duzeltir ? [YETKI] : [])] } });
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
    if (/\/uretim-emirleri\/79(\?isEmriId=\d+)?$/.test(a)) return new Response(JSON.stringify({ adimlar: talimat }), { status: 200 });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  return { istekler, atlama, gecisler };
}

// 4695 D2: bitişi geri alma ucu; ret verilirse 409 döner.
function geriAlUcu(ret: string | null = null): string[] {
  const gelen: string[] = [];
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const a = String(adres);
    if (!a.endsWith('/bitisi-geri-al')) return once(adres, istek);
    gelen.push(a.replace(/^.*\/adimli-emirler/, ''));
    return ret === null ? new Response(JSON.stringify({ emir: { id: 79 }, uyari: null }), { status: 200 })
      : new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: ret }), { status: 409 });
  });
  return gelen;
}

const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
async function baslat(istekler: Istek[]): Promise<void> {
  expect(await screen.findByRole('heading', { name: /UE-DENEME-79/ }, { timeout: 10000 })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 300));
  fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
  const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
  fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
  fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
  await tusAcilsin();
}
// Büyük tuşun işi değişince kısa süre basılmaz (5148).
const tusAcilsin = () => waitFor(() => { expect(document.querySelector('.tc-ie-ana > :not([data-kilitli], :disabled)')).not.toBeNull(); }, { timeout: 5000 });
async function bitir(): Promise<void> {
  await tusAcilsin();
  const b = await waitFor(() => grup().getByRole('button', { name: /[Bb]itir/ }), { timeout: 10000 });
  fireEvent.click(b);
  fireEvent.click(b);
}
const HEDEF_DOLDU = /^Hedef doldu, işi bitir/;
// Fazla sayım Düzelt'in içindedir.
const duzeltAc = async () => {
  const d = screen.queryByRole('button', { name: 'Düzelt' });
  if (d === null) return;
  fireEvent.click(d);
  await waitFor(() => { expect(document.querySelector('[data-duzelt]:not(:has([data-kilitli]))')).not.toBeNull(); });
};
const fazla = async () => { await duzeltAc(); return screen.getByRole('button', { name: 'Fazla +1' }); };
const arti = () => screen.getByRole('button', { name: 'İyi +1' });
// Geri al tuşunun adı "Geri al: İyi parça +1 · <toplam> · <iş>" sayının ekrana girdiğini söyler.
const sayildi = async (n: number) => { expect(await screen.findByRole('button', { name: new RegExp(`^Geri al: .*\\+1 · ${String(n)} · `) }, { timeout: 10000 })).toBeTruthy(); };

describe('4213-3 B7 hedefe ulaşmadan bitirme', () => {
  it('Direkt geç: pencere açılmadan biter', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20);
    await baslat(istekler);
    await bitir();
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hedefe ulaşılmadı' })).toBeNull();
    // 4695: sorulmadan biten eksik iş, bitiş özetinde eksiğini söyler.
    expect(screen.getByText('Eksik').parentElement?.textContent).toContain('20');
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
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle işi bitir' }));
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
    expect(grup().getByRole('button', { name: /İşi bitir/ })).toBeTruthy();
  }, 40000);

  it('kurallar okunamazsa bugünkü gibi sorar', async () => {
    const { istekler } = kur(null, 20);
    await baslat(istekler);
    await bitir();
    expect(await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);
});

describe('4695 D2 eksik bitirilen işe devam', () => {
  const eksikBitir = async (istekler: Istek[]) => {
    await baslat(istekler);
    await bitir();
    await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 });
    await waitFor(() => { expect(olaylar(istekler).at(-1)?.state).toBe('done'); }, { timeout: 10000 });
  };

  it('bitiş özetindeki "Devam et" bitişi CORE\'da geri alır ve işi sürdürür; duraklama kaydı terminalden gitmez', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20);
    const gelen = geriAlUcu();
    await eksikBitir(istekler);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Devam et · 20 adet eksik' }));
    await waitFor(() => { expect(olaylar(istekler).map((e) => e.state)).toEqual(['running', 'done', 'running']); }, { timeout: 10000 });
    expect(gelen).toEqual(['/79/is-emirleri/790/bitisi-geri-al']);
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    await tusAcilsin();
    fireEvent.click(arti());
    await sayildi(1);
  }, 40000);

  it('özet kapatılınca "Devam et" tuş sütununda kalır; CORE reddederse iş bitmiş kalır ve neden yazar', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20);
    const gelen = geriAlUcu('Üretim emri tamamlandı; adım yeniden açılmaz.');
    await eksikBitir(istekler);
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await tusAcilsin();
    fireEvent.click(await waitFor(() => grup().getByRole('button', { name: 'Devam et · 20 adet eksik' }), { timeout: 10000 }));
    expect(await screen.findByText(/adım yeniden açılmaz/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(gelen).toHaveLength(1);
    expect(olaylar(istekler).map((e) => e.state)).toEqual(['running', 'done']);
    expect(grup().getByRole('button', { name: 'Sıradaki işi aç' })).toBeTruthy();
  }, 40000);

  it('adedi tamam işte "Devam et" yoktur', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await sayildi(1);
    const b = await screen.findByRole('button', { name: HEDEF_DOLDU }, { timeout: 10000 });
    await tusAcilsin();
    fireEvent.click(b); fireEvent.click(b);
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Devam et/ })).toBeNull();
  }, 40000);
});

describe('4213-3 B8 zorunlu talimat maddesi', () => {
  const ONCE = [adim(1, 'ORN aparatı bağla', 'on_hazirlik')];
  it('Direkt geç: sormadan başlar, atlanan madde CORE\'a yine yazılır', async () => {
    const { istekler, atlama } = kur({ [TALIMAT]: 'gec' }, 20, ONCE);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-simdi')?.textContent).toContain('ORN aparatı bağla'); }, { timeout: 10000 });
    await baslat(istekler);
    expect(screen.queryByRole('dialog', { name: /zorunlu madde eksik/ })).toBeNull();
    await waitFor(() => { expect(atlama).toEqual([{ eylem: 'baslat', adimIdler: [1], isEmriId: 790 }]); }, { timeout: 10000 });
  }, 40000);

  // 5428: emrin sıradaki operasyonu değişince ekrandaki işin talimatı değişmez. Sahte sunucu, iş emri göndermeyen isteğe gerçeği gibi
  // sıradaki operasyonun maddelerini verir.
  it('operasyon bitince ekranda kendi maddeleri kalır; sonraki operasyonunki ne listede ne "Şimdi"de, sayfa yenilenince de', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec', [TALIMAT]: 'sor' }, 20);
    const biten = [{ ...adim(1, 'ORN aparatı bağla', 'on_hazirlik'), tamam: true }, { ...adim(2, 'ORN talaşı temizle', 'bitis'), tamam: true }];
    const sonraki = [adim(3, 'ORN kutula', 'on_hazirlik'), adim(4, 'ORN etiketle', 'bitis')];
    const istenen: string[] = [];
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const m = /\/uretim-emirleri\/79(?:\?isEmriId=(\d+))?$/.exec(String(adres));
      if (m === null) return asil(adres, istek);
      istenen.push(m[1] ?? 'yok');
      const bitti = olaylar(istekler).some((e) => e.state === 'done');
      return new Response(JSON.stringify({ adimlar: m[1] === '790' || (m[1] === undefined && !bitti) ? biten : sonraki }), { status: 200 });
    });
    const denetle = async (acikMadde: string) => {
      const akis = within(await screen.findByRole('navigation', { name: /^İşin adımları: / }, { timeout: 10000 }));
      fireEvent.click(await akis.findByRole('button', { name: /^Hazırlık/ }, { timeout: 10000 }));
      expect(await screen.findByText(acikMadde, undefined, { timeout: 10000 })).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/ORN kutula|ORN etiketle/);
      expect(screen.getAllByRole('button', { name: /işareti kaldır/ }).length).toBeGreaterThan(0);
    };
    await baslat(istekler);
    await bitir();
    await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 });
    fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    await waitFor(() => { expect(olaylar(istekler).at(-1)?.state).toBe('done'); }, { timeout: 10000 });
    await denetle('ORN talaşı temizle');
    cleanup();
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: /UE-DENEME-79/ }, { timeout: 10000 })).toBeTruthy();
    // Sahte sunucu işin sonucunu saklamaz: yenilenen ekranda iş başlamamış görünür, "Başlamadan önce" grubu açıktır.
    await denetle('ORN aparatı bağla');
    expect(new Set(istenen)).toEqual(new Set(['790']));
  }, 60000);

  it('Durdur: pencerede "Yine de başlat" yok, iş başlamaz', async () => {
    const { istekler, atlama } = kur({ [TALIMAT]: 'durdur' }, 20, ONCE);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-simdi')?.textContent).toContain('ORN aparatı bağla'); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const p = await screen.findByRole('dialog', { name: 'Başlamadan önce' }, { timeout: 10000 });
    expect(within(p).getByRole('button', { name: 'Zorunlu maddeleri işaretle' })).toBeTruthy();
    expect(within(p).getByText(/işaretlenmeden iş başlamaz/)).toBeTruthy();
    expect(within(p).getByRole('button', { name: 'Talimatlara dön' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 500));
    expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(false);
    expect(atlama).toEqual([]);
  }, 40000);

  // 4273 madde 6 (Test O4, O4b): Gerekçeyle geç'te talimat penceresi gerekçe ister; gövde kural ve eylemi taşır.
  it('Gerekçeyle geç: başlatırken gerekçe ister, gerekçe CORE\'a yazılınca başlar (talimat-eksigi, baslat)', async () => {
    const { istekler, atlama, gecisler } = kur({ [TALIMAT]: 'sor' }, 20, ONCE);
    await waitFor(() => { expect(document.querySelector('.tc-ay1-simdi')?.textContent).toContain('ORN aparatı bağla'); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
    const p = await screen.findByRole('dialog', { name: 'Başlamadan önce' }, { timeout: 10000 });
    fireEvent.change(within(p).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Kartı seç' }));
    expect(await within(p).findByRole('button', { name: 'Gerekçe yaz' })).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/^Eksik maddeyle/), { target: { value: 'ORN aparat başka tezgahta' } });
    await waitFor(() => { expect(within(p).getByRole('button', { name: 'İşi başlat' }).matches(':disabled, [data-kilitli]')).toBe(false); });
    expect(gecisler).toEqual([]);
    fireEvent.click(within(p).getByRole('button', { name: 'İşi başlat' }));
    await waitFor(() => { expect(olaylar(istekler).some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
    expect(gecisler).toEqual([{ isEmriId: 790, kural: 'talimat-eksigi', eylem: 'baslat', gerekce: 'ORN aparat başka tezgahta', ayrinti: 'ORN aparatı bağla' }]);
    expect(atlama).toEqual([{ eylem: 'baslat', adimIdler: [1], isEmriId: 790 }]);
  }, 40000);

  it('Gerekçeyle geç: bitirirken eksik "Bitince" maddesi gerekçe ister (talimat-eksigi, bitir)', async () => {
    const { istekler, gecisler } = kur({ [TALIMAT]: 'sor', [BITIRME]: 'gec' }, 20, [adim(2, 'ORN talaşı temizle', 'bitis')]);
    await baslat(istekler);
    await bitir();
    const p = await screen.findByRole('dialog', { name: '1 zorunlu madde eksik' }, { timeout: 10000 });
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN temizlik sonraki vardiyada' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle işi bitir' }));
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(gecisler).toEqual([{ isEmriId: 790, kural: 'talimat-eksigi', eylem: 'bitir', gerekce: 'ORN temizlik sonraki vardiyada', ayrinti: 'ORN talaşı temizle' }]);
  }, 40000);
});

describe('4755 işlenecek parçası kalmayan iş', () => {
  const PARCA_YOK = /^Parça kalmadı, işi bitir/;
  it.each([['durdur', false], ['sor', true]] as const)('hedef 0, kip %s: İyi +1 yerine işi bitirme gelir, vardiya hedefi yazmaz', async (kip, fazla) => {
    const { istekler } = kur({ [HEDEF]: kip }, 0);
    await baslat(istekler);
    expect(await screen.findByRole('button', { name: PARCA_YOK }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İyi +1' })).toBeNull();
    expect(screen.queryByText(/^Vardiya hedefi/)).toBeNull();
    expect(screen.getByText('Önceki adımdan sağlam parça gelmedi')).toBeTruthy();
    expect(screen.queryByText(/0 kaldı/)).toBeNull();
    await duzeltAc();
    const f = screen.queryByRole('button', { name: 'Fazla +1' });
    expect(f !== null).toBe(fazla);
    if (f === null) return;
    fireEvent.click(f);
    expect(await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('Durdur: toplu girişte ve sayı düzeltmede sağlam yazılamaz', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur' }, 0, [], true);
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '1' } });
    expect((g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(g.getByText(/en çok 0/)).toBeTruthy();
    const d = await duzeltmeAc();
    tuslaYaz(d, '1');
    expect(d.getByRole('status').textContent).not.toContain('1');
  }, 40000);

  it('Direkt geç: toplu giriş ve sayı düzeltme hedefi aştığını söyler', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 0, [], true);
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '1' } });
    fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
    expect(g.getByRole('alert').textContent).toContain('Hedef 0, bu girişle 1 adet fazla olur.');
    const d = await duzeltmeAc();
    tuslaYaz(d, '1');
    fireEvent.click(d.getByRole('button', { name: 'Onayla' }));
    expect(d.getByText(/Hedef 0, bu girişle 1 adet fazla olur/)).toBeTruthy();
  }, 40000);
});

describe('4213-3 B2 hedefi aşan sağlam sayım', () => {
  // 4695: hedef dolunca +1'in yerine "Hedef doldu, işi bitir" gelir; Durdurur'da fazla sayım tuşu hiç çizilmez.
  it('Durdur: hedefe varınca +1 kalkar, yerine "Hedef doldu, işi bitir" gelir ve işi bitirir', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur', [BITIRME]: 'gec' }, 1);
    await baslat(istekler);
    expect(screen.queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
    fireEvent.click(arti());
    const b = await screen.findByRole('button', { name: HEDEF_DOLDU }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: 'İyi +1' })).toBeNull();
    await duzeltAc();
    expect(screen.queryByRole('button', { name: 'Fazla +1' })).toBeNull();
    expect(grup().getByRole('button', { name: /^(Hatalı|Hurda \+1)$/ })).toBeTruthy();
    await tusAcilsin();
    fireEvent.click(b, { detail: 1 });
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    fireEvent.click(b);
    fireEvent.click(b);
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText('Eksik')).toBeNull();
  }, 40000);

  it('sayım geri alınınca İyi +1 geri gelir', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await screen.findByRole('button', { name: HEDEF_DOLDU }, { timeout: 10000 });
    await duzeltAc();
    fireEvent.click(screen.getByRole('button', { name: 'İyi parça eksi bir' }));
    await waitFor(() => { expect(arti()).toBeTruthy(); }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
  }, 40000);

  it('Gerekçeyle geç: hedefte bir kez sorulur; gerekçeyle sayar, ikinci kez sorulmaz', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await sayildi(1);
    expect((await fazla() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(await fazla());
    const p = await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN fazla parça istendi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle say' }));
    await sayildi(2);
    expect(gecisler).toEqual([expect.objectContaining({ kural: 'hedef-asimi', eylem: 'sayim', gerekce: 'ORN fazla parça istendi' })]);
    fireEvent.click(await fazla());
    await sayildi(3);
    expect(screen.queryByRole('dialog', { name: 'Hedef adede ulaşıldı' })).toBeNull();
  }, 40000);

  it('Direkt geç: hedef aşılırken sorulmadan sayar', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 1);
    await baslat(istekler);
    fireEvent.click(arti());
    await sayildi(1);
    expect(screen.getByRole('button', { name: HEDEF_DOLDU })).toBeTruthy();
    fireEvent.click(await fazla());
    await sayildi(2);
    expect(screen.queryByRole('dialog', { name: 'Hedef adede ulaşıldı' })).toBeNull();
  }, 40000);
});

// DEVIR 4213-3 madde 2: Direkt geç'te toplu giriş ve sayı düzeltmede hedef üst sınırı kalkar; Durdur'da sınır kalır.
async function topluGrup(): Promise<ReturnType<typeof within>> {
  const g = screen.queryByRole('group', { name: 'Toplu giriş' });
  if (g) return within(g);
  fireEvent.click(await screen.findByRole('button', { name: 'Toplu giriş' }, { timeout: 10000 }));
  return within(await screen.findByRole('group', { name: 'Toplu giriş' }, { timeout: 10000 }));
}
async function duzeltmeAc(): Promise<ReturnType<typeof within>> {
  fireEvent.click(await screen.findByRole('button', { name: /sayıyı düzelt/ }, { timeout: 10000 }));
  return within(await screen.findByRole('dialog', { name: 'İyi parça sayısını düzelt' }, { timeout: 10000 }));
}
const tuslaYaz = (d: ReturnType<typeof within>, rakamlar: string) => { for (const r of rakamlar) fireEvent.click(d.getByRole('button', { name: r })); };

// 4694: ilk istekte lotu sorar, seçilen lotla yazar. bekle verilirse ilk cevap o çözülene kadar gelmez.
const lotSoranUc = (bekle?: Promise<void>) => {
  const hatali: { adet?: number; refakatPartisiId?: number }[] = [];
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!String(adres).endsWith('/uretim-emirleri/79/hatali')) return once(adres, istek);
    const govde = JSON.parse(String(istek?.body)) as { adet?: number; refakatPartisiId?: number };
    hatali.push(govde);
    if (govde.refakatPartisiId === undefined) {
      await bekle;
      return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN lot seçin', ayrinti: { neden: 'lot-secilmeli', lotlar: [{ id: 40, lotNo: 'ORN-L-7', kalan: 8 }, { id: 39, lotNo: 'ORN-L-6', kalan: 1 }] } }), { status: 409 });
    }
    return new Response(JSON.stringify({ kayitId: 1, hedefEmir: { id: 80, emirNo: 'UE-DENEME-79-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null }), { status: 200 });
  });
  return hatali;
};
const hataliPenceresi = () => screen.findByRole('dialog', { name: 'Hatalı parça' }, { timeout: 10000 });

describe('4694 toplu girişteki hatalının lotu', () => {
  it('toplu girişteki hatalının lotu belli değilse Hatalı parça penceresi girilen neden ve adetle açılır', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 20);
    const hatali = lotSoranUc();
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu hatalı'), { target: { value: '3' } });
    fireEvent.click(g.getByRole('button', { name: 'Hatalı nedenini seç' }));
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
    const lotlu = await hataliPenceresi();
    expect((within(lotlu).getByLabelText('Hatalı adet') as HTMLInputElement).value).toBe('3');
    expect(within(lotlu).getByRole('alert').textContent).toMatch(/Hatalı parça hangi lottan\?.*Takım kırılması/);
    expect(within(lotlu).getByRole('radio', { name: /ORN-L-7/ })).toBeTruthy();
    expect(hatali).toHaveLength(1);
    expect(gecisler).toEqual([]);
  }, 60000);

  it('cevap gelmeden başka işe geçildiyse lot sorusu o işte açılmaz, kaydedilmediği söylenir', async () => {
    const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 1, tmi: { emirId: 81, isEmriId: 810 } };
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20, [], false, [baska]);
    let coz = () => undefined as void;
    const hatali = lotSoranUc(new Promise((r) => { coz = r; }));
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu hatalı'), { target: { value: '3' } });
    fireEvent.click(g.getByRole('button', { name: 'Hatalı nedenini seç' }));
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
    await waitFor(() => { expect(hatali).toHaveLength(1); }, { timeout: 10000 });
    (window as EmirSecimiPenceresi).__tmiIsSec = 810;
    fireEvent(window, new Event(EMIR_SEC_OLAYI));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    coz();
    expect(await screen.findByText(/CORE kabul etmedi · ORN lot seçin/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull();
  }, 60000);
});

// 4695: CORE bitirmeyi kayıttan önce 409 ile ya da kayıttan sonra "reddedilen" listesiyle reddedebilir; iki yolda da iş bitmiş kalmaz.
const bitirmeyiReddet = (yol: '409' | 'liste', bekle?: Promise<void>) => {
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!String(adres).endsWith('/arkon/kayitlar/events/ekle')) return once(adres, istek);
    const satir = (JSON.parse(String(istek?.body)) as { satirlar: { cid: string; state: string }[] }).satirlar[0]!;
    const cevap = await once(adres, istek);
    if (satir.state !== 'done') return cevap;
    await bekle;
    return yol === '409' ? new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN parti gelmedi' }), { status: 409 })
      : new Response(JSON.stringify({ eklenen: 1, reddedilen: [{ cid: satir.cid, ileti: 'ORN parti gelmedi', tmiDurum: 'running' }] }), { status: 200 });
  });
};
const sonucDurumlari = (istekler: Istek[], paketId: string) => istekler.filter((i) => i.yontem === 'POST' && i.yol === `/arkon/belgeler/results/${paketId}/yaz`)
  .map((i) => (i.govde as { govde: { state: string } }).govde.state);

describe('4695 reddedilen bitirme', () => {
  for (const yol of ['409', 'liste'] as const) {
    it(`iş çalışıyor kalır, "tamamlandı" ekranı kapanır, neden yazılır, sonuç "bitti" yazılmaz (${yol})`, async () => {
      const { istekler } = kur({ [BITIRME]: 'gec' }, 20);
      bitirmeyiReddet(yol);
      await baslat(istekler);
      await bitir();
      expect(await screen.findByText('İş bitmedi · ORN parti gelmedi', undefined, { timeout: 10000 })).toBeTruthy();
      expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
      // Köprünün aynı reti için verdiği genel bildirim kalkar.
      await waitFor(() => { expect(screen.getAllByText(/ORN parti gelmedi/)).toHaveLength(1); });
      expect((await waitFor(() => grup().getByRole('button', { name: /İşi bitir/ })) as HTMLButtonElement).disabled).toBe(false);
      await waitFor(() => { expect(sonucDurumlari(istekler, 'tmi-ie-79').at(-1)).toBe('running'); }, { timeout: 10000 });
      expect(sonucDurumlari(istekler, 'tmi-ie-79')).not.toContain('done');
      // Geri dönüş CORE'a yeni durum kaydı yazmaz.
      expect(olaylar(istekler).map((e) => e.state)).toEqual(['running', 'done']);
    }, 40000);
  }

  it('cevap gelmeden sıradaki işe geçildiyse ileti işin numarasını yazar, sonuç belgesi eski hâline yazılır', async () => {
    const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 1, tmi: { emirId: 81, isEmriId: 810 } };
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20, [], false, [baska]);
    let coz = () => undefined as void;
    bitirmeyiReddet('409', new Promise((r) => { coz = r; }));
    await baslat(istekler);
    await bitir();
    fireEvent.click(await screen.findByRole('button', { name: /Sıradaki işe geç/ }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    await waitFor(() => { expect(sonucDurumlari(istekler, 'tmi-ie-79').at(-1)).toBe('done'); }, { timeout: 10000 });
    coz();
    expect(await screen.findByText('İş bitmedi · UE-DENEME-79 · ORN parti gelmedi', undefined, { timeout: 10000 })).toBeTruthy();
    await waitFor(() => { expect(sonucDurumlari(istekler, 'tmi-ie-79').at(-1)).toBe('running'); }, { timeout: 10000 });
  }, 40000);
});

describe('5031 sıradaki iş önceki adımı bekliyorsa atlanmaz', () => {
  // Emrin 10. adımı ekranda, 20. adımı fasonda, 40. adımı yine bu istasyonda.
  const is40 = { ...paket(20), id: 'tmi-ie-794', op: 'Op 40 · Torna', publishedAt: 5, tmi: { emirId: 79, isEmriId: 794, opNo: 40 } };
  const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 4, tmi: { emirId: 81, isEmriId: 810, opNo: 10 } };
  const panoKur = () => {
    const once = globalThis.fetch;
    const adim = (isEmriId: number, opNo: number, ad: string, durum: string, fason = false) => ({ isEmriId, opNo, ad, durum, fason });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).includes('/arkon/is-takibi') ? new Response(JSON.stringify({
      an: '2026-12-24T10:00:00.000Z', malzemeOkunur: false,
      isler: [{ isEmriId: 790, emirId: 79, sutun: 'simdi' }, { isEmriId: 794, emirId: 79, sutun: 'onceki' }, { isEmriId: 810, emirId: 81, sutun: 'baslayabilir' }],
      emirler: [{ emirId: 79, adimlar: [adim(790, 10, 'Torna', 'calisiyor'), adim(792, 20, 'Kaplama', 'bekliyor', true), adim(794, 40, 'Torna', 'bekliyor')] }],
    }), { status: 200 }) : once(adres, istek)));
  };

  it('başka uygun iş yoksa ekran değişmez, beklenen fason adım yazılır', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20, [], false, [is40]);
    panoKur();
    await baslat(istekler);
    await bitir();
    fireEvent.click(await screen.findByRole('button', { name: /Sıradaki işe geç/ }, { timeout: 10000 }));
    expect((await screen.findAllByText(/^Op 20 Kaplama \(fason\) bekleniyor · UE-DENEME-79$/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(screen.queryByText('Op 40 · Torna')).toBeNull();
    expect(screen.getByText('Sıradaki iş bekliyor')).toBeTruthy();
  }, 40000);

  it('sırası gelmiş başka iş varsa o açılır', async () => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20, [], false, [is40, baska]);
    panoKur();
    await baslat(istekler);
    await bitir();
    fireEvent.click(await screen.findByRole('button', { name: /Sıradaki işe geç/ }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
  }, 40000);
});

describe('5031 terminal açılınca kuyruğun başı önceki adımı bekliyorsa', () => {
  const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 4, tmi: { emirId: 81, isEmriId: 810, opNo: 10 } };
  const pano = () => {
    const once = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => (String(adres).includes('/arkon/is-takibi') ? new Response(JSON.stringify({
      an: '2026-12-24T10:00:00.000Z', malzemeOkunur: false,
      isler: [{ isEmriId: 790, emirId: 79, sutun: 'onceki' }, { isEmriId: 810, emirId: 81, sutun: 'baslayabilir' }],
      emirler: [{ emirId: 79, adimlar: [{ isEmriId: 789, opNo: 5, ad: 'Kaplama', durum: 'bekliyor', fason: true }, { isEmriId: 790, opNo: 10, ad: 'Torna', durum: 'bekliyor', fason: false }] }],
    }), { status: 200 }) : once(adres, istek)));
  };

  it('sırası gelmiş iş ekrana gelir; operatör bekleyen işi listeden açarsa ekran değişmez, uyarı yazar', async () => {
    kur({ [BITIRME]: 'gec' }, 20, [], false, [baska]);
    pano();
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sıradaki/ }));
    const p = await screen.findByRole('dialog', { name: /^İş ayrıntısı/ }, { timeout: 10000 });
    fireEvent.click(within(p).getAllByRole('row').find((r) => (r.textContent ?? '').includes('UE-DENEME-79'))!);
    fireEvent.click(within(p).getByRole('button', { name: 'Bu işe geç' }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-79/ }, { timeout: 10000 })).toBeTruthy();
    expect((await screen.findAllByText(/Önceki adım bitmedi · Op 5 Kaplama \(fason\)/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
  }, 40000);

  it('sırası gelmiş iş yoksa ekrandaki iş kalır ve beklediği adım yazılır', async () => {
    kur({ [BITIRME]: 'gec' }, 20);
    pano();
    expect((await screen.findAllByText(/Önceki adım bitmedi · Op 5 Kaplama \(fason\)/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: /UE-DENEME-79/ })).toBeTruthy();
  }, 40000);
});

// Biten adımın paketini sunucu artık vermez; başlamamış işin paketi de geri çekilebilir. İkisinde de yenilenen liste ekrandaki işi taşımaz.
describe('5031 ekrandaki iş yenilenen listede yoksa', () => {
  const is40 = { ...paket(20), id: 'tmi-ie-794', op: 'Op 40 · Torna', publishedAt: 5, tmi: { emirId: 79, isEmriId: 794, opNo: 40 } };
  const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 4, tmi: { emirId: 81, isEmriId: 810, opNo: 10 } };
  const yenile = async (kalan: ReturnType<typeof paket>[], biter: boolean) => {
    const { istekler } = kur({ [BITIRME]: 'gec' }, 20, [], false, kalan);
    const once = globalThis.fetch;
    let dustu = false;
    let okuma = 0;
    let iletiler: unknown[] = [];
    const adim = (isEmriId: number, opNo: number, ad: string, durum: string, fason = false) => ({ isEmriId, opNo, ad, durum, fason });
    const cevap = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      const a = String(adres);
      if (a.includes('/arkon/is-takibi')) {
        return cevap({
          an: '2026-12-24T10:00:00.000Z', malzemeOkunur: false,
          isler: [...(dustu ? [] : [{ isEmriId: 790, emirId: 79, sutun: 'simdi' }]), { isEmriId: 794, emirId: 79, sutun: 'onceki' }, { isEmriId: 810, emirId: 81, sutun: 'baslayabilir' }],
          emirler: [{ emirId: 79, adimlar: [adim(790, 10, 'Torna', dustu && biter ? 'tamam' : 'calisiyor'), adim(792, 20, 'Kaplama', 'bekliyor', true), adim(794, 40, 'Torna', 'bekliyor')] }],
        });
      }
      if (a.includes('/arkon/iletiler') && (istek?.method ?? 'GET') === 'GET') { const l = iletiler; iletiler = []; return cevap({ son: 5, iletiler: l }); }
      if (dustu && /\/arkon\/belgeler\/pkgs(\?|$)/.test(a) && ++okuma > 0) return cevap({ belgeler: kalan.map((x) => ({ kimlik: x.id, surum: 99999999, govde: x })) });
      return once(adres, istek);
    });
    if (biter) {
      await baslat(istekler);
      await bitir();
      await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 });
      fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
    } else expect(await screen.findByText('Op 10 · Torna', undefined, { timeout: 10000 })).toBeTruthy();
    dustu = true;
    iletiler = [{ type: '$db', store: 'pkgs', id: '', plan: true }];
    await waitFor(() => { expect(okuma).toBeGreaterThan(0); }, { timeout: 15000 });
    await new Promise((r) => setTimeout(r, 1000));
  };

  it('biten iş ekranda kalır; sıradaki işe geçiş sırası gelmiş işi açar', async () => {
    await yenile([is40, baska], true);
    expect(screen.getByText('Op 10 · Torna')).toBeTruthy();
    expect(screen.queryByText('Op 40 · Torna')).toBeNull();
    fireEvent.click(grup().getByRole('button', { name: 'Sıradaki işi aç' }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
  }, 60000);

  it('biten işin ardındaki adım fasonu bekliyorsa ekran değişmez', async () => {
    await yenile([is40], true);
    fireEvent.click(grup().getByRole('button', { name: 'Sıradaki işi aç' }));
    expect((await screen.findAllByText(/^Op 20 Kaplama \(fason\) bekleniyor · UE-DENEME-79$/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
    expect(screen.getByText('Op 10 · Torna')).toBeTruthy();
    expect(screen.queryByText('Op 40 · Torna')).toBeNull();
  }, 60000);

  it('paketi geri çekilen işin yerine sırası gelmiş iş gelir', async () => {
    await yenile([is40, baska], false);
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 15000 })).toBeTruthy();
  }, 60000);
});

describe('4213-3 B2 hedef üst sınırı (toplu giriş, sayı düzeltme)', () => {
  it('Durdur: toplu girişte kalandan fazla sağlam kaydedilemez', async () => {
    const { istekler } = kur({ [HEDEF]: 'durdur' }, 2);
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    expect((g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(g.getByText(/en çok 2$/)).toBeTruthy();
  }, 40000);

  // 4695: aşan toplu giriş önce söyler ve kalanı önerir; ikinci Kaydet yazar.
  it('Direkt geç: toplu girişte kalandan fazla sağlam uyarır, kalanı önerir, ikinci kayıtta yazılır', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 2);
    await baslat(istekler);
    const g = await topluGrup();
    expect(g.queryByText(/Sağlam en çok/)).toBeNull();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    const k = g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement;
    expect(k.disabled).toBe(false);
    fireEvent.click(k);
    expect(g.getByRole('alert').textContent).toContain('Hedef 2, bu girişle 3 adet fazla olur.');
    fireEvent.click(g.getByRole('button', { name: 'Kalan 2 adedi yaz' }));
    expect((g.getByLabelText('Toplu sağlam') as HTMLInputElement).value).toBe('2');
    expect(g.queryByRole('alert')).toBeNull();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    fireEvent.click(g.getByRole('button', { name: 'Doğru, kaydet' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":5'))).toBe(true); }, { timeout: 10000 });
  }, 40000);

  // 4695 b: Gerekçeyle geç'te toplu giriş ve sayı düzeltme de gerekçeyle yazılır; gerekçe yazılmadan sayım gitmez.
  it('Gerekçeyle geç: toplu girişte fazla sağlam gerekçe ister, ardından tamamı yazılır; ikincisinde yine sorar', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 2);
    await baslat(istekler);
    const yazilan = (n: number) => istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes(`"delta":${String(n)}`)).length;
    const gir = async (n: string) => {
      const g = await topluGrup();
      fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: n } });
      expect(g.getByRole('button', { name: /Kalan 2 adedi yaz/ })).toBeTruthy();
      fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
      return screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
    };
    const p = await gir('5');
    expect(p.textContent).toContain('Bu girişle 3 adet fazla olur');
    await new Promise((r) => setTimeout(r, 500));
    expect(yazilan(5)).toBe(0);
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN yedek parça istendi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle say' }));
    await waitFor(() => { expect(yazilan(5)).toBe(1); }, { timeout: 10000 });
    expect(gecisler).toEqual([expect.objectContaining({ kural: 'hedef-asimi', eylem: 'sayim', gerekce: 'ORN yedek parça istendi', ayrinti: '0 / 2 adet sayıldı; bu girişle 3 fazla.' })]);
    const g2 = await topluGrup();
    fireEvent.change(g2.getByLabelText('Toplu sağlam'), { target: { value: '4' } });
    fireEvent.click(g2.getByRole('button', { name: /Kaydet/ }));
    expect(await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 })).toBeTruthy();
  }, 40000);

  it('Gerekçeyle geç: toplu giriş penceresinde "Kalan N adedi yaz" gerekçesiz yalnız kalanı yazar; hedef dolunca pencere "İşi bitir" der', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 2);
    await baslat(istekler);
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
    fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
    const p = await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
    fireEvent.click(within(p).getByRole('button', { name: 'Kalan 2 adedi yaz' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":2'))).toBe(true); }, { timeout: 10000 });
    expect(gecisler).toEqual([]);
    await screen.findByRole('button', { name: HEDEF_DOLDU }, { timeout: 10000 });
    fireEvent.click(await fazla());
    expect(within(await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' })).getByRole('button', { name: 'İşi bitir' })).toBeTruthy();
  }, 40000);

  it('Gerekçeyle geç: sayı düzeltmede fazla değer gerekçeyle yazılır; hedef dolmamışken pencere bitirmeyi değil kalanı önerir', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 2, [], true);
    await baslat(istekler);
    const d = await duzeltmeAc();
    tuslaYaz(d, '9');
    fireEvent.click(d.getByRole('button', { name: 'Onayla' }));
    const p = await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
    expect(within(p).getByRole('button', { name: 'Kalan 2 adedi yaz' })).toBeTruthy();
    expect(within(p).queryByRole('button', { name: 'İşi bitir' })).toBeNull();
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN yedek parça istendi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle say' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":9'))).toBe(true); }, { timeout: 10000 });
    expect(gecisler).toHaveLength(1);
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
    expect(d.getByText(/Hedef 2, bu girişle 7 adet fazla olur/)).toBeTruthy();
    fireEvent.click(d.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/arkon/kayitlar/counts/ekle' && JSON.stringify(i.govde).includes('"delta":9'))).toBe(true); }, { timeout: 10000 });
  }, 40000);
});

// 4695 D5: adıma giren sınırını CORE verir (giren-siniri); aşan sayım gerekçeyle geçer, aşmayan ya da sınırı bilinmeyen sorulmaz.
describe('4695 D5 adıma girenden fazla sayım', () => {
  const sayimlar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').length;
  // CORE gibi: yazılmış sayım sayılana eklenir.
  const sinirUcu = (istekler: Istek[], c: { giren: number | null; sayilan: number; kesin: boolean; ilkAdim?: true }) => {
    const sinir = { ...c };
    const durum = { okuma: 0, sinir };
    const once = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/79/is-emirleri/790/giren-siniri')) return once(adres, istek);
      durum.okuma += 1;
      return new Response(JSON.stringify({ ...durum.sinir, sayilan: durum.sinir.sayilan + sayimlar(istekler) }), { status: 200 });
    });
    return durum;
  };
  const pencere = () => screen.findByRole('dialog', { name: 'Adıma girenden fazla' }, { timeout: 10000 });
  const okundu = async (d: { okuma: number }) => { await waitFor(() => { expect(d.okuma).toBeGreaterThan(0); }, { timeout: 10000 }); await new Promise((r) => setTimeout(r, 50)); };

  it('eşitte sorulmaz, bir fazlada sorulur; Vazgeç hiçbir şey yazmaz; gerekçe izi girenle yazılır, sonraki aşımda hazır gelir', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 20);
    const d = sinirUcu(istekler, { giren: 11, sayilan: 10, kesin: true });
    await baslat(istekler);
    await okundu(d);
    fireEvent.click(arti());
    await sayildi(1);
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
    fireEvent.click(arti());
    const p = await pencere();
    expect(p.textContent).toContain('Adıma giren 11, sayılan 12 olur.');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull(); });
    await waitFor(() => { expect(sayimlar(istekler)).toBe(1); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 1800));
    expect(sayimlar(istekler)).toBe(1);
    expect(gecisler).toEqual([]);
    fireEvent.click(arti());
    const p2 = await pencere();
    fireEvent.change(within(p2).getByLabelText(/Gerekçe/), { target: { value: 'ORN çubuk eksik yazılmış' } });
    fireEvent.click(within(p2).getByRole('button', { name: 'Gerekçeyle say' }));
    await sayildi(2);
    expect(gecisler).toEqual([{ isEmriId: 790, kural: 'hedef-asimi', eylem: 'sayim', gerekce: 'ORN çubuk eksik yazılmış', ayrinti: 'Adıma giren 11, sayılan 12 olur.', girenAsimi: true }]);
    fireEvent.click(arti());
    const p3 = await pencere();
    expect((within(p3).getByLabelText(/Gerekçe/) as HTMLTextAreaElement).value).toBe('ORN çubuk eksik yazılmış');
  }, 60000);

  it('önceki adım sürüyorsa iş başına bir kez sorulur; giren bilinmiyorsa hiç sorulmaz', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'durdur' }, 20);
    const d = sinirUcu(istekler, { giren: 3, sayilan: 3, kesin: false });
    await baslat(istekler);
    await okundu(d);
    fireEvent.click(arti());
    const p = await pencere();
    expect(p.textContent).toContain('Giren daha artabilir.');
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN önceki adım geç yazıyor' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle say' }));
    await sayildi(1);
    // Durdurur'da da gerekçe izi yazılır; hedef sınırı ayrıca durur.
    expect(gecisler).toHaveLength(1);
    fireEvent.click(arti());
    await sayildi(2);
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
  }, 60000);

  it('ilk sınır okuması yanıtsız kalırsa kısa sürede yeniden okunur, aşan sayım yine sorulur', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    const d = sinirUcu(istekler, { giren: 11, sayilan: 11, kesin: true });
    const once = globalThis.fetch;
    let dusen = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (dusen > 0 || !String(adres).endsWith('/giren-siniri')) return once(adres, istek);
      dusen += 1;
      throw new TypeError('bağlantı yok');
    });
    await baslat(istekler);
    await okundu(d);
    expect(dusen).toBe(1);
    fireEvent.click(arti());
    expect((await pencere()).textContent).toContain('Adıma giren 11, sayılan 12 olur.');
  }, 60000);

  it('ilk operasyonda hatalı da teslim alınan hammaddeden düşer: aşan hatalı gerekçesiz kaliteye gitmez', async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 20);
    const d = sinirUcu(istekler, { giren: 11, sayilan: 10, kesin: true, ilkAdim: true });
    const once = globalThis.fetch;
    const hatali: { adet?: number }[] = [];
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/79/hatali')) return once(adres, istek);
      hatali.push(JSON.parse(String(istek?.body)) as { adet?: number });
      return new Response(JSON.stringify({ kayitId: 1, hedefEmir: { id: 80, emirNo: 'UE-DENEME-79-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null }), { status: 200 });
    });
    await baslat(istekler);
    await okundu(d);
    fireEvent.click(screen.getByRole('button', { name: /^Hatalı$/ }));
    const h = await screen.findByRole('dialog', { name: 'Hatalı parça' });
    fireEvent.click(within(h).getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(within(h).getByLabelText('Hatalı adet'), { target: { value: '2' } });
    fireEvent.click(within(h).getByRole('button', { name: /Kaliteye ayır/ }));
    const p = await pencere();
    expect(p.textContent).toContain('Adıma giren 11, sayılan 12 olur.');
    expect(hatali).toEqual([]);
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN çubuk eksik yazılmış' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle ayır' }));
    await waitFor(() => { expect(hatali).toHaveLength(1); }, { timeout: 10000 });
    expect(hatali[0]?.adet).toBe(2);
    expect(gecisler).toHaveLength(1);
  }, 60000);

  const ayir = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: /Kaliteye ayır/ })); };
  const adetYaz = (p: HTMLElement, n: string) => { fireEvent.change(within(p).getByLabelText('Hatalı adet'), { target: { value: n } }); };
  // Giren 11, sayılan 10: iki hatalı gerekçe ister, ardından sunucu lotu sorar.
  const lotSorusunaGel = async () => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 20);
    const d = sinirUcu(istekler, { giren: 11, sayilan: 10, kesin: true, ilkAdim: true });
    const hatali = lotSoranUc();
    await baslat(istekler);
    await okundu(d);
    fireEvent.click(screen.getByRole('button', { name: /^Hatalı$/ }));
    const h = await hataliPenceresi();
    fireEvent.click(within(h).getByRole('radio', { name: /Takım kırılması/ }));
    adetYaz(h, '2');
    fireEvent.change(within(h).getByLabelText('Not'), { target: { value: 'ORN çapak' } });
    ayir(h);
    const p = await pencere();
    fireEvent.change(within(p).getByLabelText(/Gerekçe/), { target: { value: 'ORN çubuk eksik yazılmış' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Gerekçeyle ayır' }));
    const lotlu = await hataliPenceresi();
    fireEvent.click(within(lotlu).getByRole('radio', { name: /ORN-L-7/ }));
    return { lotlu, hatali, gecisler };
  };

  it('gerekçeden sonra sorulan lot: pencere girilen adet ve notla açılır, gerekçe yeniden istenmez', async () => {
    const { lotlu, hatali, gecisler } = await lotSorusunaGel();
    expect((within(lotlu).getByLabelText('Hatalı adet') as HTMLInputElement).value).toBe('2');
    expect((within(lotlu).getByLabelText('Not') as HTMLTextAreaElement).value).toBe('ORN çapak');
    ayir(lotlu);
    await waitFor(() => { expect(hatali).toHaveLength(2); }, { timeout: 10000 });
    expect(hatali[1]).toMatchObject({ adet: 2, refakatPartisiId: 40, aciklama: 'ORN çapak' });
    expect(gecisler).toHaveLength(1);
  }, 60000);

  it('lot sorusunda adet artırılırsa gerekçe yeni adetle yeniden istenir', async () => {
    const { lotlu, hatali } = await lotSorusunaGel();
    adetYaz(lotlu, '3');
    ayir(lotlu);
    expect((await pencere()).textContent).toContain('Adıma giren 11, sayılan 13 olur.');
    expect(hatali).toHaveLength(1);
  }, 60000);

  it('giren bilinmiyorsa sorulmaz; Uyarır\'da pencere yok, ileti gireni yazar', async () => {
    const { istekler } = kur({ [HEDEF]: 'gec' }, 20);
    const d = sinirUcu(istekler, { giren: null, sayilan: 9, kesin: false });
    await baslat(istekler);
    await okundu(d);
    const once = d.okuma;
    d.sinir = { giren: 9, sayilan: 9, kesin: true };
    fireEvent.click(arti());
    await sayildi(1);
    // Sayım CORE'a ulaşıp durulunca sınır kendiliğinden yeniden okunur.
    await waitFor(() => { expect(d.okuma).toBeGreaterThan(once); }, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 50));
    fireEvent.click(arti());
    expect(await screen.findByRole('button', { name: /^Geri al: .*\+1 · 2 · Adıma giren 9, sayılan 11 olur\./ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
  }, 60000);
});

// 4988: önceki operasyonda sayılmamış parça ayrılırken nedeni sunucu sorar; terminal kendisi önceden sormaz.
describe('4988 önceki operasyonda sayılmamış hatalı', () => {
  interface Giden { adet?: number; sayilmayanNedeni?: string; refakatPartisiId?: number; saglamdan?: boolean }
  const SORU = { neden: 'onceki-operasyonda-sayilmadi', adet: 2, opNo: 20, gelmedi: false };
  // CORE gibi: önce lot (istenirse), sonra neden; nedeni olan kayıt yazılır. once: hatalı istek geldiğinde yazılmış sayım.
  const soranUc = (istekler: Istek[], ek: { lot?: boolean; soru?: Partial<typeof SORU> } = {}) => {
    const hatali: Giden[] = [];
    const sayimOnce: number[] = [];
    const once = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/uretim-emirleri/79/hatali')) return once(adres, istek);
      const g = JSON.parse(String(istek?.body)) as Giden;
      hatali.push(g);
      sayimOnce.push(istekler.filter((i) => i.yol === '/arkon/kayitlar/counts/ekle').length);
      const ret = (ayrinti: unknown) => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN ret', ayrinti }), { status: 409 });
      if (ek.lot === true && g.refakatPartisiId === undefined) return ret({ neden: 'lot-secilmeli', lotlar: [{ id: 40, lotNo: 'ORN-L-7', kalan: 8 }, { id: 39, lotNo: 'ORN-L-6', kalan: 5 }] });
      if (g.sayilmayanNedeni === undefined) return ret({ ...SORU, ...ek.soru });
      return new Response(JSON.stringify({ kayitId: 1, hedefEmir: { id: 80, emirNo: 'UE-DENEME-79-K1' }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null }), { status: 200 });
    });
    return { hatali, sayimOnce };
  };
  const soru = () => screen.findByRole('dialog', { name: 'Önceki operasyonda sayılmadı' }, { timeout: 10000 });
  const hataliyiGonder = async (adet: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^Hatalı$/ }));
    const h = await hataliPenceresi();
    fireEvent.click(within(h).getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.change(within(h).getByLabelText('Hatalı adet'), { target: { value: adet } });
    fireEvent.click(within(h).getByRole('button', { name: /Kaliteye ayır/ }));
  };
  const topluYaz = async (saglam: string, hurda: string) => {
    const g = await topluGrup();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: saglam } });
    fireEvent.change(g.getByLabelText('Toplu hatalı'), { target: { value: hurda } });
    fireEvent.click(g.getByRole('button', { name: 'Hatalı nedenini seç' }));
    fireEvent.click(screen.getByRole('radio', { name: /Takım kırılması/ }));
    fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
  };
  const nedenYaz = (p: HTMLElement, metin: string) => { fireEvent.change(within(p).getByLabelText(/^Neden/), { target: { value: metin } }); };
  const ayirTusu = (p: HTMLElement) => within(p).getByRole('button', { name: 'Gerekçeyle ayır' }) as HTMLButtonElement;

  it.each(['sor', 'gec', 'durdur'])('K1, K2, K6: "%s" ayarında da soruyu yalnız sunucu açar; kısa neden yetmez, iz terminalden yazılmaz, sonraki kayıtta neden hazır gelir', async (kip) => {
    const { istekler, gecisler } = kur({ [HEDEF]: kip }, 20);
    const { hatali } = soranUc(istekler);
    await baslat(istekler);
    await hataliyiGonder('2');
    const p = await soru();
    expect(p.textContent).toContain('OP 20 sayımında yok: 2 adet.');
    expect(hatali).toEqual([expect.not.objectContaining({ sayilmayanNedeni: expect.anything() })]);
    nedenYaz(p, 'ORN kısa ');
    expect(ayirTusu(p).disabled).toBe(true);
    nedenYaz(p, ' ORN sayım geç girildi ');
    fireEvent.click(ayirTusu(p));
    await waitFor(() => { expect(hatali).toHaveLength(2); }, { timeout: 10000 });
    expect(hatali[1]).toMatchObject({ adet: 2, sayilmayanNedeni: 'ORN sayım geç girildi' });
    expect(await screen.findByText(/2 adet kaliteye ayrıldı/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Önceki operasyonda sayılmadı' })).toBeNull();
    expect(gecisler).toEqual([]);
    await hataliyiGonder('1');
    expect((within(await soru()).getByLabelText(/^Neden/) as HTMLTextAreaElement).value).toBe('ORN sayım geç girildi');
  }, 60000);

  it('Vazgeç hiçbir şey yazmaz; gelmeyen parçada "gelmedi" der', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    const { hatali } = soranUc(istekler, { soru: { gelmedi: true } });
    await baslat(istekler);
    await hataliyiGonder('2');
    const p = await soru();
    expect(p.textContent).toContain('OP 20 adımından gelmedi: 2 adet.');
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Önceki operasyonda sayılmadı' })).toBeNull(); });
    expect(hatali).toHaveLength(1);
    expect(screen.queryByText(/hatalı yazılmadı/)).toBeNull();
  }, 60000);

  it('K10: önce lot, sonra neden sorulur; seçilen lot ve not nedenle birlikte gider', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    const { hatali } = soranUc(istekler, { lot: true });
    await baslat(istekler);
    await hataliyiGonder('2');
    const lotlu = await hataliPenceresi();
    fireEvent.click(await within(lotlu).findByRole('radio', { name: /ORN-L-7/ }, { timeout: 10000 }));
    fireEvent.change(within(lotlu).getByLabelText('Not'), { target: { value: 'ORN çapak' } });
    fireEvent.click(within(lotlu).getByRole('button', { name: /Kaliteye ayır/ }));
    const p = await soru();
    nedenYaz(p, 'ORN sayım geç girildi');
    fireEvent.click(ayirTusu(p));
    await waitFor(() => { expect(hatali).toHaveLength(3); }, { timeout: 10000 });
    expect(hatali[2]).toMatchObject({ adet: 2, refakatPartisiId: 40, aciklama: 'ORN çapak', sayilmayanNedeni: 'ORN sayım geç girildi' });
  }, 60000);

  it('K27: toplu girişte sağlam önce gider; neden iptal edilirse sağlamın kaldığı söylenir', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    const { hatali, sayimOnce } = soranUc(istekler, { soru: { adet: 1 } });
    await baslat(istekler);
    await topluYaz('2', '1');
    const p = await soru();
    expect(hatali).toHaveLength(1);
    expect(sayimOnce).toEqual([1]);
    fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText(/2 sağlam yazıldı, hatalı yazılmadı/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(hatali).toHaveLength(1);
  }, 60000);

  it.each([['tek hatalı', 0], ['toplu', 1]] as const)('sonraki operasyonda sınır aşılsa da terminal önceden sormaz, soruyu sunucu açar (%s)', async (_ad, saglam) => {
    const { istekler, gecisler } = kur({ [HEDEF]: 'sor' }, 20);
    const { hatali } = soranUc(istekler);
    const once = globalThis.fetch;
    let okuma = 0;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (!String(adres).endsWith('/adimli-emirler/79/is-emirleri/790/giren-siniri')) return once(adres, istek);
      okuma += 1;
      return new Response(JSON.stringify({ giren: 11, sayilan: 10, kesin: true }), { status: 200 });
    });
    await baslat(istekler);
    await waitFor(() => { expect(okuma).toBeGreaterThan(0); }, { timeout: 10000 });
    await new Promise((r) => { setTimeout(r, 50); });
    if (saglam === 0) await hataliyiGonder('2'); else await topluYaz(String(saglam), '2');
    expect((await soru()).textContent).toContain('OP 20 sayımında yok: 2 adet.');
    expect(screen.queryByRole('dialog', { name: 'Adıma girenden fazla' })).toBeNull();
    expect([hatali.length, gecisler]).toEqual([1, []]);
  }, 60000);

  it('K27: sunucu hatalıyı başka nedenle reddederse yazılmış sağlam da söylenir', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    soranUc(istekler, { soru: { neden: 'ORN başka' } });
    await baslat(istekler);
    await topluYaz('2', '1');
    expect(await screen.findByText(/2 sağlam yazıldı, hatalı yazılmadı · CORE kabul etmedi · ORN ret/, undefined, { timeout: 10000 })).toBeTruthy();
  }, 60000);

  it('soru açıkken başka işe geçilince kapanır, neden o işe yazılmaz', async () => {
    const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 1, tmi: { emirId: 81, isEmriId: 810 } };
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20, [], false, [baska]);
    const { hatali } = soranUc(istekler);
    await baslat(istekler);
    await hataliyiGonder('2');
    await soru();
    (window as EmirSecimiPenceresi).__tmiIsSec = 810;
    fireEvent(window, new Event(EMIR_SEC_OLAYI));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Önceki operasyonda sayılmadı' })).toBeNull();
    expect(hatali).toHaveLength(1);
  }, 60000);

  it('K27: sağlam gönderilemediyse hatalı da gönderilmez ve söylenir', async () => {
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20);
    const { hatali } = soranUc(istekler, { soru: { adet: 1 } });
    await baslat(istekler);
    const tut = globalThis.fetch;
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
      if (String(adres).endsWith('/arkon/kayitlar/counts/ekle')) throw new TypeError('ORN bağlantı yok');
      return tut(adres, istek);
    });
    await topluYaz('2', '1');
    expect(await screen.findByText(/Sağlam gönderilmeyi bekliyor, hatalı yazılmadı/, undefined, { timeout: 15000 })).toBeTruthy();
    expect(hatali).toEqual([]);
  }, 60000);

  it('başka işe geçildiyse soru o işte açılmaz; ret söylenir', async () => {
    const baska = { ...paket(20), id: 'tmi-ie-810', no: 'UE-DENEME-81', publishedAt: 1, tmi: { emirId: 81, isEmriId: 810 } };
    const { istekler } = kur({ [HEDEF]: 'sor' }, 20, [], false, [baska]);
    const { hatali } = soranUc(istekler);
    const tut = globalThis.fetch;
    let birak = () => undefined as void;
    const bekle = new Promise<void>((r) => { birak = r; });
    vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => { if (String(adres).endsWith('/uretim-emirleri/79/hatali')) await bekle; return tut(adres, istek); });
    await baslat(istekler);
    await hataliyiGonder('2');
    (window as EmirSecimiPenceresi).__tmiIsSec = 810;
    fireEvent(window, new Event(EMIR_SEC_OLAYI));
    fireEvent.click(await screen.findByRole('button', { name: 'Devam etsin, geç' }, { timeout: 10000 }));
    expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
    birak();
    await waitFor(() => { expect(hatali).toHaveLength(1); }, { timeout: 10000 });
    expect(await screen.findByText(/CORE kabul etmedi · ORN ret/, undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Önceki operasyonda sayılmadı' })).toBeNull();
  }, 60000);
});
