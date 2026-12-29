import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { okunus } from './okunus.ts';
import { sesAdi } from './ses-adi.ts';
import { seslendiriciKur, sesDosyalari } from './ses.ts';
import { tumGosterimler } from './tanim.ts';

// jsdom ses çalmaz: çalan öğenin yerine, ne istendiğini tutan bir karşılık konur.
class SahteSes {
  static son: SahteSes | null = null;
  static izin = true;
  src = ''; currentTime = 0; playbackRate = 1; defaultPlaybackRate = 1; calar = false;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { SahteSes.son = this; }
  play(): Promise<void> {
    if (!SahteSes.izin) return Promise.reject(new DOMException('dokunuş yok', 'NotAllowedError'));
    this.calar = true;
    return Promise.resolve();
  }
  pause(): void { this.calar = false; }
  bitir(): void { this.calar = false; this.onended?.(); }
}
const kurulu = () => { const s = SahteSes.son; if (s === null) throw new Error('ses öğesi kurulmadı'); return s; };
let istenen: string[] = [], engel = 0;
const kur = () => seslendiriciKur(() => { engel += 1; }, (m) => (m === 'dosyasız' ? null : `/assets/${m}.mp3`));
const yerles = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  SahteSes.son = null;
  SahteSes.izin = true;
  istenen = [];
  engel = 0;
  vi.stubGlobal('Audio', SahteSes);
  vi.stubGlobal('fetch', (yol: string) => { istenen.push(yol); return Promise.resolve(yol.includes('bozuk') ? new Response(null, { status: 404 }) : new Response('ses')); });
  let sayi = 0;
  URL.createObjectURL = () => `blob:${String(sayi += 1)}`;
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('seslendirici', () => {
  it('kapalıyken dosya istemez, adımı bekletmez', async () => {
    const s = kur();
    s.cumle('bir');
    await yerles();
    expect(istenen).toEqual([]);
    expect(s.okuyor()).toBe(false);
  });

  it('açılınca balondaki cümleyi okur, cümle bitince adım geçer; kapanınca susar', async () => {
    const s = kur();
    s.cumle('bir');
    s.acikYap(true);
    expect(s.okuyor()).toBe(true);
    await yerles();
    expect(istenen).toEqual(['/assets/bir.mp3']);
    expect(kurulu().calar).toBe(true);
    kurulu().bitir();
    expect(s.okuyor()).toBe(false);
    s.cumle('iki');
    await yerles();
    expect(kurulu()).toMatchObject({ calar: true, src: 'blob:2' });
    s.acikYap(false);
    expect(kurulu().calar).toBe(false);
    expect(s.okuyor()).toBe(false);
  });

  it('duraklayınca ses durur ve kaldığı yerden sürer; hız sese işler', async () => {
    const s = kur();
    s.acikYap(true);
    s.cumle('bir');
    await yerles();
    s.akis(false, 1.5);
    expect(kurulu()).toMatchObject({ calar: false, playbackRate: 1.5 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.okuyor()).toBe(true);
    s.akis(true, 1.5);
    expect(kurulu()).toMatchObject({ calar: true, src: 'blob:1' });
  });

  it('duraklıyken gelen dosya kendiliğinden çalmaz', async () => {
    const s = kur();
    s.acikYap(true);
    s.akis(false, 1);
    s.cumle('bir');
    await yerles();
    expect(kurulu().calar).toBe(false);
    s.akis(true, 1);
    expect(kurulu().calar).toBe(true);
  });

  it('adım değişince eski cümle kesilir, geç gelen eski dosya çalmaz', async () => {
    const s = kur();
    s.acikYap(true);
    s.cumle('bir');
    s.cumle('iki');
    await yerles();
    expect(kurulu().src).toBe('blob:1');
    s.cumle(null);
    expect(kurulu().calar).toBe(false);
    expect(s.okuyor()).toBe(false);
  });

  it('dosya yoksa, inmezse ya da ses takılırsa gösterim beklemez', async () => {
    const s = kur();
    s.acikYap(true);
    s.cumle('dosyasız');
    expect(s.okuyor()).toBe(false);
    s.cumle('bozuk');
    await yerles();
    expect(s.okuyor()).toBe(false);
    s.cumle('takılan');
    await yerles();
    expect(s.okuyor()).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    kurulu().currentTime = 1;
    expect(s.okuyor()).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.okuyor()).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.okuyor()).toBe(false);
    expect(engel).toBe(0);
  });

  it('tarayıcı izin vermezse haber verir, adım bekletilmez', async () => {
    const s = kur();
    SahteSes.izin = false;
    s.acikYap(true);
    s.cumle('bir');
    await yerles();
    expect(engel).toBe(1);
    expect(s.okuyor()).toBe(false);
  });
});

describe('ses dosyaları', () => {
  const cumleler = [...new Set(tumGosterimler.flatMap((g) => g.bolumler.flatMap((b) => b.adimlar.map((a) => a.metin))))];

  it('her cümlenin sesi vardır, artık dosya yoktur (eksikse: ses-uret.ts)', () => {
    expect(new Set(cumleler.map(sesAdi)).size).toBe(cumleler.length);
    expect(cumleler.filter((m) => !sesDosyalari.includes(sesAdi(m)))).toEqual([]);
    expect(sesDosyalari.filter((d) => !cumleler.some((m) => sesAdi(m) === d))).toEqual([]);
  });

  it('motora giden yazıda okunmayan işaret kalmaz', () => {
    expect(okunus('İyi +1’e bir kez dokunun.')).toBe('İyi artı 1’e bir kez dokunun.');
    expect(okunus('Sağ üstteki çarpıya (Kapat) dokunun.')).toBe('Sağ üstteki çarpıya Kapat’a dokunun.');
    expect(okunus('Yeni talep’e dokunun (artı simgeli düğme).')).toBe('Yeni talep’e dokunun, artı simgeli düğme.');
    expect(okunus('Yazın: TRN 30 6, BM 10 2, ISI fason 5.')).toBe('Yazın: te re ne 30 6, be me 10 2, ısı fason 5.');
    expect(okunus('Malzemeyi tek satırda yazın: 6082 T6 Ø70x3000.')).toBe('Malzemeyi tek satırda yazın: 6082 T6 çap 70, boy 3000.');
    expect(okunus('Rafı seçin: ORN-DEP · ORN-A-01.')).toBe('Rafı seçin: ORN-DEP, ORN-A-01.');
    expect(cumleler.map(okunus).filter((m) => /Ø|[^\p{L}\p{N} .,:;?’-]/u.test(m))).toEqual([]);
  });
});
