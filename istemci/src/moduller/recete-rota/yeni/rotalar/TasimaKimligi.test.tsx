import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// Sunucu her kayıtta OP numarasını sıradan yeniden dizer (3252 b); gönderilen numara yalnız hangi adım olduğunu söyler ve adıma bağlı
// kayıtlar (yarı mamul, ekipman) onunla gider. Taklit de öyledir: `bag` gövdede gitmez, sunucuda numarayla eşlenir. Veriler uydurmadır.
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });
const BEKLE = { timeout: 4000 };
interface Kayit { bag: string; sure: number }
interface Govde { adimlar: { opNo: number | null; islemSuresiDk: number }[] }

const kur = (taslakta: boolean) => {
  const A: Kayit[] = [{ bag: 'bir', sure: 5 }, { bag: 'iki', sure: 6 }, { bag: 'uc', sure: 7 }];
  const s = { taslak: taslakta ? A : null as Kayit[] | null, kayit: 0, iptal: 0, surum: 1, no: 72, kayitta: null as (() => void) | null };
  const adimlar = (l: Kayit[]) => l.map((x, i) => { const n = (i + 1) * 10; return adimOrnegi({ id: `o${String(n)}`, seq: n, opNo: n, proc: x.sure, ins: [] }); });
  const yazmalar: Record<string, (g: unknown) => Response> = {
    'POST /rota/urunler/11/taslak-ac': () => { s.taslak = A; s.surum = 1; s.no += 1; return json(200, { id: s.no, durum: 'taslak', surum: 1 }); },
  };
  for (let no = 72; no < 76; no++) {
    yazmalar[`POST /rota/revizyonlar/${String(no)}/kaydet`] = (g) => {
      const eski = s.taslak!;
      s.taslak = (g as Govde).adimlar.map((x) => ({ bag: x.opNo === null ? 'yeni' : eski[x.opNo / 10 - 1]!.bag, sure: x.islemSuresiDk }));
      s.kayit += 1; s.surum += 1;
      const f = s.kayitta; s.kayitta = null; f?.();
      return json(200, { id: no, durum: 'taslak', surum: s.surum });
    };
    yazmalar[`POST /rota/revizyonlar/${String(no)}/iptal`] = () => { s.taslak = null; s.iptal += 1; return json(200, { id: no, durum: 'iptal', surum: s.surum + 1 }); };
  }
  sunucuKur(YONETICI, {
    durum: () => json(200, rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, adimlar(A)), ...(s.taslak ? [revizyonOrnegi(String(s.no), 'B', 'taslak', s.surum, adimlar(s.taslak))] : [])])),
    yazmalar,
  });
  return s;
};
const ac = async () => {
  rrAc('/recete-rota/schema?urun=11');
  const b = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  await within(b).findAllByRole('button', { name: 'OP 10 Tornalama' });
  return b;
};
const sec = (b: HTMLElement, op: number) => { fireEvent.click(within(b).getAllByRole('button', { name: `OP ${String(op)} Tornalama` })[0]!); };
const tasi = (b: HTMLElement, yon: 'ArrowLeft' | 'ArrowRight') => { fireEvent.keyDown(within(b).getByRole('group', { name: 'Yatay hat' }), { key: yon, altKey: true, shiftKey: true }); };
const tus = (b: HTMLElement, key: string, ek: object = {}) => { fireEvent.keyDown(within(b).getByRole('group', { name: 'Yatay hat' }), { key, ...ek }); };
const islem = (b: HTMLElement) => within(b).getByLabelText<HTMLInputElement>('İşlem / adet');
const kaydi = async (s: { kayit: number }, n: number) => { await waitFor(() => { expect(s.kayit).toBe(n); }, BEKLE); await sessiz(150); };
const cift = (l: Kayit[] | null) => l?.map((x) => `${x.bag}:${String(x.sure)}`);

describe('taşıma kaydedilince adımın kimliği', () => {
  it('geri alma ve yineleme adımı yeni numarasıyla gönderir: bağlı kayıtlar adımında kalır', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 20); tasi(b, 'ArrowLeft');
    await kaydi(s, 1);
    expect(cift(s.taslak)).toEqual(['iki:6', 'bir:5', 'uc:7']);
    tus(b, 'z', { ctrlKey: true });
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['bir:5', 'iki:6', 'uc:7']);
    tus(b, 'y', { ctrlKey: true });
    await kaydi(s, 3);
    expect(cift(s.taslak)).toEqual(['iki:6', 'bir:5', 'uc:7']);
  }, 20000);

  it('seçim taşınan adımda kalır: kayıttan sonra Delete başka adımı silmez', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 20); tasi(b, 'ArrowLeft');
    await kaydi(s, 1);
    expect(islem(b).value).toBe('6');
    tus(b, 'Delete');
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['bir:5', 'uc:7']);
  }, 20000);

  it('kayıt sürerken panelde yazılan yarım değer ve imleç kalır', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 20); tasi(b, 'ArrowLeft');
    const alan = islem(b);
    alan.focus();
    fireEvent.change(alan, { target: { value: '12' } });
    await kaydi(s, 1);
    expect(document.activeElement).toBe(alan);
    expect(alan.value).toBe('12');
    fireEvent.blur(alan);
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['iki:12', 'bir:5', 'uc:7']);
  }, 20000);

  it('kayıtta silinen adım geri alınınca başka adımın yerine geçmez', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 10); tus(b, 'Delete');
    await kaydi(s, 1);
    tus(b, 'z', { ctrlKey: true });
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['yeni:5', 'iki:6', 'uc:7']);
  }, 20000);

  it('geri alma taslağı silince yineleme yürürlükteki numaralarla yeni taslağa yazar', async () => {
    const s = kur(false);
    const b = await ac();
    sec(b, 20);
    fireEvent.change(islem(b), { target: { value: '9' } }); fireEvent.blur(islem(b));
    await kaydi(s, 1);
    tasi(b, 'ArrowLeft');
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['iki:9', 'bir:5', 'uc:7']);
    tus(b, 'z', { ctrlKey: true }); tus(b, 'z', { ctrlKey: true });
    await waitFor(() => { expect(s.iptal).toBe(1); }, BEKLE);
    await sessiz(150);
    tus(b, 'y', { ctrlKey: true }); tus(b, 'y', { ctrlKey: true });
    await kaydi(s, 3);
    expect(cift(s.taslak)).toEqual(['iki:9', 'bir:5', 'uc:7']);
  }, 20000);

  // Tarayıcı bırakılana dek sürüklenen adımın adını taşır; arada biten kayıt o adı başka adıma vermiş olabilir.
  it('hatta kayıt bitmeden tutulup sonra bırakılan adım kendisidir', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 20); tasi(b, 'ArrowLeft');
    const veri = new Map<string, string>();
    const dataTransfer = { setData: (t: string, v: string) => { veri.set(t, v); }, getData: (t: string) => veri.get(t) ?? '', effectAllowed: '', dropEffect: '' };
    const kart = (sira: number) => [...b.querySelectorAll<HTMLElement>('[draggable="true"]')].filter((x) => x.closest('[role="group"]')?.getAttribute('aria-label') === 'Yatay hat')[sira]!;
    // Hat şimdi iki, bir, uc; "bir" (ortadaki) kayıt gitmeden tutulur.
    fireEvent.dragStart(kart(1), { dataTransfer });
    await kaydi(s, 1);
    expect(cift(s.taslak)).toEqual(['iki:6', 'bir:5', 'uc:7']);
    const uc = kart(2).closest<HTMLElement>('.tc-rr1-hat-hucre')!;
    fireEvent.dragOver(uc, { dataTransfer }); fireEvent.drop(uc, { dataTransfer });
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['iki:6', 'uc:7', 'bir:5']);
  }, 20000);

  it('kayıt sürerken yapılan değişiklik sıradaki kayıtta aynı adıma yazılır', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 20); tasi(b, 'ArrowLeft');
    s.kayitta = () => { fireEvent.change(islem(b), { target: { value: '9' } }); fireEvent.blur(islem(b)); };
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['iki:9', 'bir:5', 'uc:7']);
  }, 20000);

  it('hızlı ekleme: kayıt sürerken yazılan ikinci adım birincinin ardına girer, komşular adımında kalır', async () => {
    const s = kur(true);
    const b = await ac();
    sec(b, 10);
    const k = await within(b).findByRole<HTMLInputElement>('combobox', { name: 'Operasyon ekle' });
    const ekle = (v: string) => { k.focus(); fireEvent.change(k, { target: { value: v } }); fireEvent.keyDown(k, { key: 'Enter' }); };
    ekle('torna 1 1');
    s.kayitta = () => { ekle('torna 2 2'); };
    await kaydi(s, 2);
    expect(cift(s.taslak)).toEqual(['bir:5', 'yeni:1', 'yeni:2', 'iki:6', 'uc:7']);
  }, 20000);

  it('hatta odak taşınan kartta kalır; silinince sonraki karta geçer, tuşlar her kayıttan sonra da işler', async () => {
    const s = kur(true);
    const b = await ac();
    const odakta = (key: string, ek = {}) => { fireEvent.keyDown(document.activeElement ?? document.body, { key, ...ek }); };
    const odakOp = () => document.activeElement?.getAttribute('aria-label') ?? '';
    const kart = within(b).getAllByRole('button', { name: 'OP 10 Tornalama' })[0]!;
    kart.focus();
    fireEvent.click(kart);
    odakta('ArrowRight', { altKey: true, shiftKey: true });
    await kaydi(s, 1);
    expect([cift(s.taslak), odakOp()]).toEqual([['iki:6', 'bir:5', 'uc:7'], 'OP 20 Tornalama']);
    odakta('ArrowRight', { altKey: true, shiftKey: true });
    await kaydi(s, 2);
    odakta('ArrowLeft', { altKey: true, shiftKey: true });
    await kaydi(s, 3);
    expect(cift(s.taslak)).toEqual(['iki:6', 'bir:5', 'uc:7']);
    odakta('Delete');
    await kaydi(s, 4);
    // Silinenin yerine gelen adım odaktadır (eski OP 30, yeni OP 20).
    expect([cift(s.taslak), odakOp()]).toEqual([['iki:6', 'uc:7'], 'OP 20 Tornalama']);
    odakta('z', { ctrlKey: true });
    await kaydi(s, 5);
    expect(s.taslak?.map((x) => x.sure)).toEqual([6, 5, 7]);
  }, 25000);
});
