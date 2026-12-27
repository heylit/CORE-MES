import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { HataliCevabi, HataliIptalAdayiCevabi, HataliIptalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 5339: hedefte duran hatalı parça sağlam çıkmaz; büyük tuş, iş akışı, toplu giriş ve bitirme aynı "hedef doldu" kuralına bakar.
// Paket ve adlar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); Reflect.deleteProperty(window, 'innerWidth'); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const SECENEKLER = ['durdur', 'sor', 'gec'].map((deger) => ({ deger, etiket: deger }));
const HEDEF_ASIMI = 'uretim-emirleri.terminal-hedef-asimi', EKSIK_BITIRME = 'uretim-emirleri.terminal-eksik-bitirme';
const HEDEF_DOLDU = /^Hedef doldu, işi bitir/;

interface Kurulum {
  no: number; hedef: number; iyi: number; tmi?: Record<string, unknown>; kipler?: Record<string, string>; pay?: number; opType?: string;
  // Kayıttan sonra sunucunun paketi; yoksa paket eski kalır.
  sonra?: { hedef: number; tmi: Record<string, unknown> };
  geriAlinca?: { hedef: number; tmi: Record<string, unknown> };
}
function kur({ no, hedef, iyi, tmi = {}, kipler = {}, pay, opType = 'cnc', sonra, geriAlinca }: Kurulum) {
  const id = `tmi-ie-${String(no)}${pay === undefined ? '' : `-p${String(pay)}`}`, emirNo = `UE-DENEME-${String(no)}`;
  const h = { surum: 1, hedef, iyi, tmi: { hatali: 0, ...tmi } as Record<string, unknown>, okunmaz: false, hatali: [] as unknown[], okuma: 0, iptal: 0, sonra };
  const paket = () => ({
    id, no: emirNo, opType, st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1',
    target: h.hedef, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
    status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: no, isEmriId: no, opNo: 10, saglam: h.iyi, ...h.tmi },
  });
  const istekler: Istek[] = sunucuKur(ISTASYONLU, {
    belgeler: {
      get pkgs() { return [{ kimlik: id, surum: h.surum, govde: paket() }]; },
      get results() { return [{ kimlik: id, surum: h.surum, govde: { id, no: emirNo, state: 'running', good: h.iyi, scrap: 0, meas: {}, pins: [], at: 1 } }]; },
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'scraps', surum: 1, govde: { v: [{ code: 'TK', l: 'Takım kırılması' }] } }],
    },
    kayitEkle: (tur, satirlar) => {
      if (tur === 'counts') { h.iyi += (satirlar as { kind?: string; delta?: number }[]).reduce((t, s) => t + (s.kind === 'good' ? s.delta ?? 0 : 0), 0); h.surum++; }
      return { eklenen: satirlar.length };
    },
  });
  const cevap = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });
  const asil = globalThis.fetch;
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    const yol = new URL(String(adres), 'http://tmi.yerel').pathname.replace(/^\/api/, ''), yontem = istek?.method ?? 'GET';
    if (yontem === 'GET' && yol.startsWith('/arkon/belgeler/pkgs')) {
      h.okuma++;
      if (h.okunmaz) return cevap({ hata: { kod: 'IC_HATA', mesaj: 'Okunamadı' } }, 500);
    }
    if (yol === '/uretim-emirleri/terminal-kurallari') {
      const ayarlar = Object.entries(kipler).map(([anahtar, deger]) => ({ ayar: { anahtar, tur: 'secim', deger, baslik: 'B', aciklama: 'A', secenekler: SECENEKLER }, guncelleyen: null, zaman: null }));
      return cevap({ ayarlar, maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 });
    }
    if (yol === `/uretim-emirleri/${String(no)}/hatali` && yontem === 'POST') {
      h.hatali.push(JSON.parse(String(istek?.body)));
      if (h.sonra !== undefined) { h.hedef = h.sonra.hedef; h.tmi = h.sonra.tmi; h.surum++; }
      return cevap({ kayitId: 5, hedefEmir: { id: 900, emirNo: `${emirNo}-K1` }, kolAcildi: true, uyari: null, karantinaLotu: null, saglamLotu: null } satisfies HataliCevabi);
    }
    if (yol === `/uretim-emirleri/${String(no)}/hatali-kayitlari/iptal-adayi`) {
      const var_ = geriAlinca !== undefined && h.iptal === 0;
      return cevap((var_ ? { kayit: { id: 31, adet: 1, hurdaNedeni: { kod: 'TK', ad: 'Takım kırılması' }, zaman: new Date().toISOString() }, engel: null, bitis: new Date(Date.now() + 600_000).toISOString() } // saat-serbest: yalnız geri alma süresinin dolmadığını söyler
        : { kayit: null, engel: null, bitis: null }) satisfies HataliIptalAdayiCevabi);
    }
    if (yol === `/uretim-emirleri/${String(no)}/hatali-kayitlari/31/iptal`) {
      h.iptal++;
      if (geriAlinca !== undefined) { h.hedef = geriAlinca.hedef; h.tmi = geriAlinca.tmi; h.surum++; }
      return cevap({ kayitId: 31, karantinaLotu: null } satisfies HataliIptalCevabi);
    }
    return asil(adres, istek);
  });
  return Object.assign(h, { istekler, emirNo, ac: async () => {
    arkonAc('/uretim-terminali');
    expect(await screen.findByRole('heading', { name: new RegExp(`${emirNo}\\b`) }, { timeout: 10000 })).toBeTruthy();
    await waitFor(() => { expect(sayac()).toBe(String(h.iyi)); }, { timeout: 10000 });
  } });
}
const sayac = () => document.querySelector('.tc-ie-sayi > b')?.textContent;
const adet = (tur: 'hatali' | 'kalan' | 'toplam') => document.querySelector(`.tc-ie-adetler > [data-tur="${tur}"] > dd`)?.textContent;
const adetler = () => [adet('hatali'), adet('kalan'), adet('toplam')];
const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
const doldu = () => waitFor(() => { expect(grup().getByRole('button', { name: HEDEF_DOLDU })).toBeTruthy(); }, { timeout: 10000 });
const akis = () => screen.getByRole('navigation', { name: /^İşin adımları: / }).textContent ?? '';
const acik = async (ad: RegExp) => waitFor(() => { const b = screen.getByRole('button', { name: ad }) as HTMLButtonElement; expect(b.disabled).toBe(false); return b; }, { timeout: 10000 });
async function hataliAyir(n = 1) {
  fireEvent.click(await acik(/^Hatalı$/));
  const p = within(await screen.findByRole('dialog', { name: 'Hatalı parça' }));
  fireEvent.click(p.getByRole('radio', { name: /Takım kırılması/ }));
  fireEvent.change(p.getByLabelText('Hatalı adet'), { target: { value: String(n) } });
  fireEvent.click(p.getByRole('button', { name: /Kaliteye ayır/ }));
  await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Hatalı parça' })).toBeNull(); }, { timeout: 10000 });
}
// Büyük tuşun işi değişince kısa süre basılmaz (5148).
const tusAcilsin = () => waitFor(() => { expect(document.querySelector('.tc-ie-ana > :not([data-kilitli], :disabled)')).not.toBeNull(); }, { timeout: 5000 });
const iyiArti = async () => {
  const once = Number(sayac());
  await tusAcilsin();
  fireEvent.click(await acik(/^İyi \+1$/));
  await waitFor(() => { expect(sayac()).toBe(String(once + 1)); }, { timeout: 5000 });
};
const bitir = async () => { await tusAcilsin(); const b = grup().getByRole('button', { name: HEDEF_DOLDU }); fireEvent.click(b); fireEvent.click(b); };
const topluAc = async () => { fireEvent.click(await acik(/^Toplu giriş$/)); return within(await screen.findByRole('group', { name: 'Toplu giriş' }, { timeout: 10000 })); };

describe('5339 hatalı ayrılınca hedef dolar', () => {
  it('11 parçada 10 iyi, sonra 1 hatalı: paket okunamasa da büyük tuş bitirmeyi, akış "Bitirin"i, sayaç dağılımı yazar', async () => {
    const h = kur({ no: 501, hedef: 11, iyi: 10 });
    await h.ac();
    expect(grup().queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
    expect(adetler()).toEqual(['0', '1', '11']);
    h.okunmaz = true;
    await hataliAyir();
    await doldu();
    expect(adetler()).toEqual(['1', '0', '11']);
    expect(screen.getByText('10 sağlam + 1 hatalı · tamam')).toBeTruthy();
    expect(akis()).toContain('Bitirin');
    expect(document.body.textContent).not.toMatch(/\b1 (kaldı|eksik)/);
    expect(h.hatali).toHaveLength(1);
  }, 60000);

  it('önce 1 hatalı, sonra 10 iyi: 9 iyide bitirme önerilmez, 10 iyide önerilir', async () => {
    const h = kur({ no: 502, hedef: 11, iyi: 8, sonra: { hedef: 10, tmi: { hatali: 1 } } });
    await h.ac();
    const once = h.okuma;
    await hataliAyir();
    // Kayıttan sonra işin paketi bildirim beklenmeden yeniden okunur; sayılan adet yerinde kalır.
    await waitFor(() => { expect(h.okuma).toBeGreaterThan(once); }, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 300));
    expect([sayac(), ...adetler()]).toEqual(['8', '1', '2', '11']);
    await iyiArti();
    expect(adetler()).toEqual(['1', '1', '11']);
    expect(grup().queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
    await iyiArti();
    await doldu();
    expect(adetler()).toEqual(['1', '0', '11']);
  }, 60000);

  it('5 parçalık parti: 4 iyi, 1 hatalı dolar; sayfa yeniden açılınca partinin kendi hatalısıyla dolu kalır', async () => {
    const h = kur({ no: 503, pay: 2, hedef: 5, iyi: 4, tmi: { hatali: 0, paydaHatali: 0 }, sonra: { hedef: 5, tmi: { hatali: 1, paydaHatali: 1 } } });
    await h.ac();
    await hataliAyir();
    await doldu();
    await waitFor(() => { expect(adetler()).toEqual(['1', '0', '5']); }, { timeout: 5000 });
    cleanup();
    await h.ac();
    await doldu();
    expect(adetler()).toEqual(['1', '0', '5']);
  }, 60000);

  it('partisi bilinmeyen hatalı bu partinin kalanını düşürmez, sayacın altında söylenir', async () => {
    const h = kur({ no: 504, pay: 1, hedef: 5, iyi: 4, tmi: { hatali: 0, paydaHatali: 0, sahipsizHatali: 1 } });
    await h.ac();
    expect(adetler()).toEqual(['0', '1', '5']);
    expect(screen.getByText('1 hatalının partisi belli değil')).toBeTruthy();
    expect(grup().queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
  }, 60000);

  it('hatalı geri alınınca paket yeniden okunur, 1 parça yine kalır ve büyük tuş sayar', async () => {
    const h = kur({ no: 505, hedef: 10, iyi: 10, tmi: { hatali: 1 }, geriAlinca: { hedef: 11, tmi: { hatali: 0 } } });
    await h.ac();
    await doldu();
    fireEvent.click(await screen.findByRole('button', { name: 'Düzelt', hidden: true }, { timeout: 10000 }));
    await waitFor(() => { expect(document.querySelector('[data-duzelt]:not(:has([data-kilitli]))')).not.toBeNull(); });
    const once = h.okuma;
    fireEvent.click(await acik(/^Hatalı eksi bir, Takım kırılması$/));
    await waitFor(() => { expect(h.iptal).toBe(1); }, { timeout: 5000 });
    await waitFor(() => { expect(h.okuma).toBeGreaterThan(once); }, { timeout: 5000 });
    await waitFor(() => { expect([sayac(), ...adetler()]).toEqual(['10', '0', '1', '11']); }, { timeout: 8000 });
    expect(grup().queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
    await iyiArti();
    await doldu();
  }, 60000);

  it('"Hedefe ulaşmadan bitirme" Durdurur iken 10 iyi 1 hatalı iş sorusuz biter', async () => {
    const h = kur({ no: 506, hedef: 11, iyi: 10, kipler: { [EKSIK_BITIRME]: 'durdur' } });
    await h.ac();
    await hataliAyir();
    await doldu();
    await bitir();
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Hedefe ulaşılmadı' })).toBeNull();
  }, 60000);

  it('parçaların hepsi hatalıysa büyük tuş "Parça kalmadı, işi bitir" der', async () => {
    const h = kur({ no: 507, hedef: 2, iyi: 0 });
    await h.ac();
    await hataliAyir(2);
    await waitFor(() => { expect(grup().getByRole('button', { name: /^Parça kalmadı, işi bitir/ })).toBeTruthy(); }, { timeout: 10000 });
    expect(adetler()).toEqual(['2', '0', '2']);
    expect(screen.getByText('2 parçanın hepsi hatalı')).toBeTruthy();
  }, 60000);

  for (const kip of ['durdur', 'sor', 'gec'] as const) {
    it(`toplu girişte sınır ve öneri kalan sağlamdır: 11 parçada 6 iyi 1 hatalı, 4 (${kip})`, async () => {
      const h = kur({ no: 510 + kip.length, hedef: 11, iyi: 6, kipler: { [HEDEF_ASIMI]: kip } });
      await h.ac();
      h.okunmaz = true;
      await hataliAyir();
      const g = await topluAc();
      fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '5' } });
      if (kip === 'durdur') {
        expect(g.getByText(/Sağlam en çok 4/)).toBeTruthy();
        expect((g.getByRole('button', { name: /Kaydet/ }) as HTMLButtonElement).disabled).toBe(true);
      }
      expect(g.getByRole('button', { name: /Kalan 4 adedi yaz/ })).toBeTruthy();
      if (kip === 'durdur') return;
      fireEvent.click(g.getByRole('button', { name: /Kaydet/ }));
      if (kip === 'gec') expect(g.getByRole('alert').textContent).toContain('Hedef 10, bu girişle 1 adet fazla olur.');
      else {
        const p = await screen.findByRole('dialog', { name: 'Hedef adede ulaşıldı' }, { timeout: 10000 });
        expect(p.textContent).toContain('Bu girişle 1 adet fazla olur');
        fireEvent.click(within(p).getByRole('button', { name: 'Kalan 4 adedi yaz' }));
        await waitFor(() => { expect(h.iyi).toBe(10); }, { timeout: 10000 });
      }
    }, 60000);
  }

  // Kabul, kalite ve SmartES sayımlı işte sayımı sayaç yürütmez; hedefleri hatalıyla değişmez.
  it.each([
    ['sayaçla sayılan işte hatalı düşülmüş hedefi', 520, {}, 'cnc', '10 / 10'],
    ['SmartES sayımlı işte tam hedefi', 521, { sayimKaynagi: 'smartes' }, 'cnc', '10 / 11'],
    ['kalite işinde tam hedefi', 522, {}, 'kalite', '10 / 11'],
  ])('telefonda alttaki iş çubuğu %s yazar', async (_ad, no, tmi, opType, yazi) => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    kur({ no, hedef: 11, iyi: 10, pay: 1, opType, tmi: { hatali: 1, paydaHatali: 1, ...tmi } });
    arkonAc('/uretim-terminali');
    const gezinme = within(await screen.findByRole('navigation', { name: 'Terminal görünümleri' }, { timeout: 10000 }));
    await waitFor(() => { expect(document.body.textContent).toContain('Op 10 · Torna'); }, { timeout: 10000 });
    fireEvent.click(gezinme.getByRole('button', { name: /^Sıradaki/ }));
    const cubuk = await screen.findByRole('group', { name: 'Şimdiki iş' }, { timeout: 10000 });
    expect(cubuk.querySelector('small')?.textContent).toMatch(new RegExp(`^${yazi} · `));
  }, 60000);

  it('hatalı toplamı bilinmeyen işte bugünkü kural sürer', async () => {
    const h = kur({ no: 508, hedef: 11, iyi: 10, tmi: { hatali: undefined } });
    await h.ac();
    expect(adet('kalan')).toBe('1');
    expect(grup().queryByRole('button', { name: HEDEF_DOLDU })).toBeNull();
    await iyiArti();
    await doldu();
  }, 60000);

  it('hatalı kaydından sonraki okuma açık pencereyi ve yazılanı silmez', async () => {
    const h = kur({ no: 509, hedef: 11, iyi: 6, sonra: { hedef: 10, tmi: { hatali: 1 } } });
    await h.ac();
    const once = h.okuma;
    await hataliAyir();
    const g = await topluAc();
    fireEvent.change(g.getByLabelText('Toplu sağlam'), { target: { value: '3' } });
    await waitFor(() => { expect(h.okuma).toBeGreaterThan(once); }, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 700));
    expect((g.getByLabelText('Toplu sağlam') as HTMLInputElement).value).toBe('3');
    expect(screen.getByRole('group', { name: 'Toplu giriş' })).toBeTruthy();
    expect([sayac(), ...adetler()]).toEqual(['6', '1', '4', '11']);
  }, 60000);
});
