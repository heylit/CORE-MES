import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beklentiTuttuMu, dokun, dosyaKoy, dugmeAdi, enterBas, goster, gozdenCikti, hedefiBul, panoMetni, sec, sonucYeri, yapistir, yaz } from './surucu.ts';

// jsdom öğeleri ölçmez: görünür sayılanın kutusu vardır, `hidden` olanın yoktur.
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function kutu(this: Element) { return this.closest('[hidden]') === null ? new DOMRect(0, 0, 10, 10) : new DOMRect(0, 0, 0, 0); });
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });
const ciz = (html: string) => { document.body.innerHTML = html; };

describe('hedef', () => {
  it('düğme ekran okuyucunun okuduğu adla bulunur; süs, gizli ve kilitli düğme sayılmaz', () => {
    ciz(`<button><svg aria-hidden="true"><text>X</text></svg><b>Teslim</b> al</button><button hidden>Teslim al</button><button disabled>Teslim al</button><button aria-label="Kapat">x</button>`);
    expect(hedefiBul(document, { dugme: 'Teslim al' })).toHaveLength(1);
    expect(dugmeAdi(document.querySelectorAll('button')[3]!)).toBe('Kapat');
  });

  it('pencere istenince yalnız en üstteki açık pencerede aranır', () => {
    ciz('<button>Kaydet</button><div role="dialog"><button>Kaydet</button></div><div role="dialog" id="ust"><button>Kaydet</button></div><div role="dialog" hidden><button>Kaydet</button></div>');
    expect(hedefiBul(document, { dugme: 'Kaydet' })).toHaveLength(3);
    expect(hedefiBul(document, { dugme: 'Kaydet', pencere: true }).map((e) => e.closest('[role=dialog]')?.id)).toEqual(['ust']);
  });

  it('tam ad istenirse başı benzeyen düğme alınmaz', () => {
    ciz('<button>Teslim al</button><button>Teslim al: ORN çubuk</button>');
    expect(hedefiBul(document, { dugme: 'Teslim al', tam: true })).toHaveLength(1);
    expect(hedefiBul(document, { dugme: 'Teslim al' })).toHaveLength(2);
  });
});

it('beklenti: açık pencere sayısı, tam yazı ve geçen söz', () => {
  ciz('<div role="dialog"><p>İş  emri\ntamamlandı</p></div><p hidden>Gizli</p>');
  expect(beklentiTuttuMu(document, { pencere: 1 })).toBe(true);
  expect(beklentiTuttuMu(document, { pencere: 0 })).toBe(false);
  expect(beklentiTuttuMu(document, { secici: 'p', metin: 'İş emri tamamlandı' })).toBe(true);
  expect(beklentiTuttuMu(document, { secici: 'p', metin: 'İş emri' })).toBe(false);
  expect(beklentiTuttuMu(document, { secici: 'p', icerir: 'emri' })).toBe(true);
  expect(beklentiTuttuMu(document, { secici: 'p', icerir: 'Gizli' })).toBe(false);
});

it('dokunuş gerçek parmak gibi bas, bırak ve tıkla olaylarını sırayla verir', () => {
  ciz('<button>İyi +1</button>');
  const d = document.querySelector('button')!;
  const olaylar: string[] = [];
  for (const ad of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) d.addEventListener(ad, () => { olaylar.push(ad); });
  dokun(d);
  expect(olaylar).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
});

it('yazı alanı etiketinin başıyla bulunur; yazılan değeri ekran girişten gelmiş gibi alır', () => {
  ciz('<label for="m">Sayılan miktar <i>*</i></label><input id="m" value="30"><label>İrsaliye no <input disabled></label><input aria-label="Ara"><label>Gerekçe <textarea></textarea></label>');
  expect(hedefiBul(document, { alan: 'İrsaliye no' })).toHaveLength(0);
  expect(hedefiBul(document, { alan: 'Ara' })).toHaveLength(1);
  const e = hedefiBul(document, { alan: 'Sayılan miktar' })[0] as HTMLInputElement;
  const gelen: string[] = [];
  document.body.addEventListener('input', (o) => { gelen.push((o.target as HTMLInputElement).value); });
  yaz(e, '28');
  yaz(hedefiBul(document, { alan: 'Gerekçe' })[0] as HTMLTextAreaElement, 'Çap büyük');
  expect(gelen).toEqual(['28', 'Çap büyük']);
  expect(beklentiTuttuMu(document, { alan: 'Sayılan miktar', deger: '28' })).toBe(true);
  expect(beklentiTuttuMu(document, { alan: 'Sayılan miktar', deger: '30' })).toBe(false);
});

it('`tam` verilen alan yalnız bütün etiketiyle bulunur; zorunlu yıldızı ada sayılmaz', () => {
  document.body.innerHTML = '<input aria-label="ORN ad kodu"><label>ORN ad <span>*</span><input id="ad"></label>';
  expect(hedefiBul(document, { alan: 'ORN ad' })).toHaveLength(2);
  expect(hedefiBul(document, { alan: 'ORN ad', tam: true }).map((e) => e.id)).toEqual(['ad']);
});

it('açılan menünün kenarında yarım kalan hedef kaydırılır; bütünüyle görünen ve kutudan uzun olan kaydırılmaz', () => {
  ciz('<main style="overflow-y: auto" data-kutu="0 140"><div role="menu" style="position: fixed; overflow-y: auto" data-kutu="100 200"><p id="tam" data-kutu="110 150"></p><p id="yarim" data-kutu="160 210"></p><p id="uzun" data-kutu="90 230"></p></div></main>');
  vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function kutu(this: HTMLElement) {
    const [ust = 0, alt = 0] = (this.dataset['kutu'] ?? '').split(' ').map(Number);
    return new DOMRect(0, ust, 10, alt - ust);
  });
  document.elementFromPoint = () => null;
  const kaydirilan: string[] = [];
  Element.prototype.scrollIntoView = function kaydir(this: Element) { kaydirilan.push(this.id); };
  for (const p of document.querySelectorAll('p')) goster(p);
  expect(kaydirilan).toEqual(['yarim']);
});

it('ortaya kaydırılan hedefin solu yapışık sütunun altında kalırsa tablo geri kaydırılır', () => {
  ciz('<div id="tablo" style="overflow-x: auto"><div id="sutun" style="position: sticky" data-kutu="0 120"><b>Kalem</b></div><input id="fiyat" data-kutu="99 229"></div>');
  const tablo = document.querySelector<HTMLElement>('#tablo')!, fiyat = document.querySelector<HTMLElement>('#fiyat')!;
  vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function kutu(this: HTMLElement) {
    const [sol = 0, sag = 0] = (this.dataset['kutu'] ?? '').split(' ').map(Number);
    return new DOMRect(sol, 10, sag - sol, 20);
  });
  Object.defineProperties(tablo, { scrollWidth: { value: 600 }, clientWidth: { value: 328 }, scrollLeft: { value: 100, writable: true } });
  Element.prototype.scrollIntoView = () => undefined;
  // Tablo kayınca sütunun altından çıkar.
  document.elementFromPoint = () => (tablo.scrollLeft > 71 ? tablo.querySelector('b') : fiyat);
  goster(fiyat);
  expect(tablo.scrollLeft).toBe(71);
  goster(fiyat);
  expect(tablo.scrollLeft).toBe(71);
});

it('ortada bildirimin altında kalan hedef üst yapışık şeridin hemen altına alınır; açıktaysa yerinde durur', () => {
  ciz('<header style="position: sticky">Üst</header><button>Kataloğu aç</button><p style="position: fixed">Kaydedildi</p>');
  const ustSerit = document.querySelector('header')!, dugme = document.querySelector('button')!, bildirim = document.querySelector('p')!;
  let tepe = 0;
  vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function kutu(this: Element) {
    return this === ustSerit ? new DOMRect(0, 0, 360, 60) : this === bildirim ? new DOMRect(0, 200, 360, 100) : new DOMRect(0, tepe, 120, 40);
  });
  const kaydirmalar: string[] = [];
  Element.prototype.scrollIntoView = function kaydir(this: HTMLElement, s) {
    const yer = (s as ScrollIntoViewOptions).block ?? '';
    kaydirmalar.push(yer);
    tepe = yer === 'center' ? 230 : parseFloat(this.style.scrollMarginTop) || 0;
  };
  document.elementFromPoint = (_x, y) => (y < 60 ? ustSerit : y >= 200 && y < 300 ? bildirim : y >= tepe && y <= tepe + 40 ? dugme : document.body);
  tepe = 700;
  Object.defineProperty(window, 'innerHeight', { value: 640, configurable: true });
  goster(dugme);
  expect(tepe).toBe(68);
  expect(dugme.style.scrollMarginTop).toBe('');
  const kez = kaydirmalar.length;
  goster(dugme);
  expect(kaydirmalar).toHaveLength(kez);
});

it('sayfa kaymıyorsa hedefin üstündeki bildirim çarpısından kapatılır; hata bildirimi kalır', () => {
  ciz('<button id="hedef">Onayla</button><div class="tc-bildirim"><b>Kaydedildi</b><button class="tc-bildirim-kapat">x</button></div><div class="tc-bildirim tc-bildirim-hata"><b>Olmadı</b><button class="tc-bildirim-kapat">x</button></div>');
  Element.prototype.scrollIntoView = () => undefined;
  const kapanan: number[] = [];
  const kutular = [...document.querySelectorAll('.tc-bildirim')];
  kutular.forEach((k, i) => { k.querySelector('button')!.addEventListener('click', () => { kapanan.push(i); }); });
  for (const k of [kutular[1]!, kutular[0]!]) {
    document.elementFromPoint = () => k.querySelector('b');
    goster(document.querySelector<HTMLElement>('#hedef')!);
  }
  expect(kapanan).toEqual([0]);
});

it('açılır listeden yazısıyla seçer; ekran değişikliği duyar, beklenti seçili yazıya bakar', () => {
  ciz('<label>Göz<select><option value="">Göz seçin</option><option value="31">ORN-DEP · ORN-A-01</option></select></label>');
  const gelen: string[] = [];
  document.body.addEventListener('change', (o) => { gelen.push((o.target as HTMLSelectElement).value); });
  expect(beklentiTuttuMu(document, { alan: 'Göz', deger: 'ORN-DEP' })).toBe(false);
  sec(hedefiBul(document, { alan: 'Göz' })[0] as HTMLSelectElement, 'ORN-DEP');
  expect(gelen).toEqual(['31']);
  expect(beklentiTuttuMu(document, { alan: 'Göz', deger: 'ORN-DEP' })).toBe(true);
});

describe('dosya ekleme ve yapıştırma', () => {
  // jsdom panoyu ve dosya taşıyıcısını tanımaz.
  class Tasiyici {
    readonly files: File[] = [];
    readonly items = { add: (d: File) => { this.files.push(d); } };
    private metin = '';
    setData(_tur: string, m: string) { this.metin = m; }
    getData() { return this.metin; }
  }
  beforeEach(() => {
    vi.stubGlobal('DataTransfer', Tasiyici);
    vi.stubGlobal('ClipboardEvent', class extends Event {
      readonly clipboardData: Tasiyici;
      constructor(ad: string, o: EventInit & { clipboardData: Tasiyici }) { super(ad, o); this.clipboardData = o.clipboardData; }
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('dosya, dokunulan yerin içindeki girişe adı ve türüyle konur', () => {
    ciz('<label><span>PDF bırakın</span><input type="file"></label>');
    const giris = document.querySelector('input')!;
    Object.defineProperty(giris, 'files', { writable: true, value: [] });
    const gelen: string[] = [];
    giris.addEventListener('change', () => { gelen.push(...[...giris.files ?? []].map((d) => `${d.name} ${d.type}`)); });
    dosyaKoy(document.querySelector('label')!, 'ORN-R-100.pdf');
    dosyaKoy(document.querySelector('label')!, 'ORN-R-100.step');
    expect(gelen).toEqual(['ORN-R-100.pdf application/pdf', 'ORN-R-100.step model/step']);
  });

  it('satırlar Excel kopyası gibi sekme ve satırla yapışır', () => {
    ciz('<div role="grid"><b>1</b></div>');
    const gelen: string[] = [];
    document.body.addEventListener('paste', (o) => { gelen.push((o as ClipboardEvent).clipboardData?.getData('text/plain') ?? ''); });
    yapistir(document.querySelector('b')!, panoMetni([['Tür', 'Ad'], ['Mamul', 'ORN mil']]));
    expect(gelen).toEqual(['Tür\tAd\nMamul\tORN mil']);
  });
});

it('Enter basılırken ekran kutuyu odakta sayar; asıl odak yerinde kalır', () => {
  vi.useFakeTimers();
  ciz('<button>Oynat</button><input>');
  const [dugme, kutu] = [document.querySelector('button')!, document.querySelector('input')!];
  dugme.focus();
  const gorulen: (Element | null)[] = [];
  kutu.addEventListener('keydown', () => { gorulen.push(document.activeElement); });
  enterBas(kutu);
  vi.runAllTimers();
  expect(gorulen).toEqual([kutu]);
  expect(document.activeElement).toBe(dugme);
  vi.useRealTimers();
});

it('Enter sonrası kutu gözden çıkarsa eklenen kaydın yeri bulunur', () => {
  ciz('<input><button data-hk="o10">OP 10 Torna</button><button data-hk="o20">OP 20 Freze</button>');
  const kutu = document.querySelector('input')!;
  const yer = (top: number) => { kutu.getBoundingClientRect = () => ({ x: 0, y: top, left: 0, top, right: 100, bottom: top + 30, width: 100, height: 30 }) as DOMRect; };
  document.elementFromPoint = () => kutu;
  yer(200);
  expect(gozdenCikti(kutu)).toBe(false);
  yer(-27);
  expect(gozdenCikti(kutu)).toBe(true);
  yer(200);
  document.elementFromPoint = () => document.querySelector('[data-hk]');
  expect(gozdenCikti(kutu)).toBe(true);
  expect(sonucYeri(document, [{ pencere: 0 }, { secici: '[data-hk]', icerir: 'Freze' }])).toBe(document.querySelector('[data-hk="o20"]'));
  expect(sonucYeri(document, [{ secici: '[data-hk]', icerir: 'Lazer' }])).toBeNull();
});
