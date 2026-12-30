import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { saatiSabitle } from '../test-saati.ts';
import { isSatirlari } from './is-gorunumu.ts';
import { modelKur, type KokpitIsi, type KokpitOlcegi } from './kurallar.ts';
import { kaynakCsv, kaynakGorunumu, kaynaklar, yukeGore, type KaynakGorunumu, type PlanKisisi } from './plan-sirasi-bakis.ts';
import type { SiraKarti } from './yerlestirme.ts';
import { useTablo } from './Tablo.tsx';
import { Tahta } from './Tahta.tsx';
import { baslikKimligi } from './yogunluk.ts';

saatiSabitle(ornekCalisma);
afterEach(cleanup);

// Örnek çalışmanın iki makinesi aynı kişinin iki istasyondaki el tezgâhı olur; işler elle dizilir.
const EL: Record<string, string> = { 5: 'kisi-1', 4: 'kisi-1-9' };
function kur() {
  const c = ornekCalisma();
  for (const t of c.D.tezgahlar) t.id = EL[t.id] ?? t.id;
  for (const u of c.D.urunler) for (const r of u.rota ?? []) for (const t of r.tezgahlar ?? []) t.id = EL[t.id] ?? t.id;
  const p = planOku(c), cx = derle(girdiKur(c, plandanBitenler(c, p))), m = modelKur(c, p, cx, (id) => `ORN-${id}`);
  m.tezgahlar = m.tezgahlar.map((t) => ({ ...t, ...(t.id === 'kisi-1-9' ? { grup: 'b', grupAdi: 'Örnek Çapak' } : { grup: 'a', grupAdi: 'Örnek İstasyon' }) }));
  return { cx, m };
}
const KISI: PlanKisisi = { id: '1', ad: 'ORN Bir', vardiya: '08:00–16:00', makineler: [], izinli: () => false };

function Deneme({ olcek, basla = false, tasi = null }: { olcek: KokpitOlcegi; basla?: boolean; tasi?: Parameters<typeof Tahta>[0]['tasi'] }) {
  const tablo = useTablo(), { cx, m } = kur();
  const ilk = m.acik['kisi-1']!.find(([a]) => a >= m.simdi)![0], job = m.emirler[0]!.id;
  const isi = (id: string, tezgah: string, S: number): KokpitIsi => ({ id, job, ad: 'ORN', m: tezgah, S, C: S + 2, basladi: basla, fason: false, kilitli: false, sira: 0 });
  m.isler = Object.fromEntries([isi(`${job}.10`, 'kisi-1', ilk), isi(`${job}.20`, 'kisi-1', ilk + 2), isi(`${job}.30`, 'kisi-1-9', ilk + 1)].map((x) => [x.id, x]));
  const kaynak = kaynakGorunumu(kaynaklar(m, isSatirlari(m, m.emirler.map((e) => ({ kok: e.id, siparis: null, emirler: [e], termin: 0, adim: 1, yerlesen: 1, durum: 'iyi' } as unknown as SiraKarti))), [KISI]));
  return (
    <Tahta
      m={m} cx={cx} goz="T" olcek={olcek} emirler={m.emirler} uyar={() => true} secEmir={null} secIs={null} sec={() => undefined} zaman={(t) => String(t)} tasi={tasi} planaAl={null}
      once={null} gunAc={() => undefined} uyari={() => undefined} goster={null} odak={null} oneri={null} tablo={tablo} kaynak={kaynak} kumeAc={() => undefined}
    />
  );
}
function imlecOlayiKur(): () => void {
  const eski = (window as { PointerEvent?: unknown }).PointerEvent;
  class Imlec extends MouseEvent { pointerType: string; constructor(t: string, i: PointerEventInit = {}) { super(t, i); this.pointerType = i.pointerType ?? 'mouse'; } }
  (window as { PointerEvent?: unknown }).PointerEvent = Imlec;
  return () => { (window as { PointerEvent?: unknown }).PointerEvent = eski; };
}
describe('Tahta: makine ve kişi satırları (5518)', () => {
  const kunyeler = (kap: HTMLElement) => [...kap.querySelectorAll('.tc-pyq-tezgah-kunye')].map((x) => [x.querySelector('b')?.textContent, x.querySelector('.tc-pyq-durum')?.textContent]);

  it('kişi satırında "Boşta" değil vardiyası, işi sürüyorsa Çalışıyor yazar; künyede öteki istasyonu durur, işi olmayan makine de satırdır, istasyon başlığı makine ve kişiyi ayrı sayar', () => {
    const { container, rerender } = render(<Deneme olcek="G" />);
    expect(kunyeler(container)).toEqual([
      ['Örnek Dik İşlem 1', 'Boşta'], ['Örnek CNC Torna 1', 'Boşta'], ['Örnek CNC Torna 2', 'Boşta'], ['ORN Bir', '08:00–16:00'], ['ORN Bir', '08:00–16:00'],
    ]);
    expect(container.querySelectorAll('[title*="ORN Bir · 08:00–16:00 · Ayrıca: Örnek İstasyon"]').length).toBeGreaterThan(0);
    expect(container.textContent).toMatch(/Örnek İstasyon3 makine · 1 kişi · ort\. yük %\d+/);
    rerender(<Deneme olcek="G" basla />);
    expect(kunyeler(container).slice(3).map((x) => x[1])).not.toContain('08:00–16:00');
  });

  it('iş istasyon başlığının üstüne sürüklenince pano iç kodu değil başlığın adını ve nereye bırakılacağını yazar', () => {
    const geriKur = imlecOlayiKur();
    const { container } = render(<Deneme olcek="G" tasi={vi.fn()} />);
    const is = container.querySelector<HTMLElement>('.tc-pyq-alan [data-is$=".10"]')!, alan = container.querySelector<HTMLElement>(`[data-satir="${baslikKimligi('Örnek Çapak')}"] .tc-pyq-alan`)!;
    fireEvent.pointerDown(is, { button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerMove(alan, { pointerType: 'mouse', clientX: 30, clientY: 0 });
    fireEvent.pointerMove(alan, { pointerType: 'mouse', clientX: 60, clientY: 0 });
    const pano = document.querySelector('.tc-pyq-pano[data-kip="surukle"]')!;
    expect(pano.querySelector('[data-pano="tezgah"] dd')?.textContent).toBe('Örnek Çapak (başlık)');
    expect(pano.textContent).toContain('altındaki tezgâhın satırına bırakın');
    expect(pano.textContent).not.toContain('grup:');
    expect(alan.querySelector('.tc-pyq-hayalet')?.getAttribute('title')).toBe('Buraya olmaz: istasyon başlığı');
    fireEvent.keyDown(document, { key: 'Escape' });
    geriKur();
  });

  it('kişinin yükü bütün istasyonlarının toplamıdır: iki satırında aynı sayı', () => {
    const { container } = render(<Deneme olcek="G" />);
    const yuk = [...container.querySelectorAll('[title*="(bütün istasyonları)"]')].map((x) => x.getAttribute('title')?.match(/%\d+/)?.[0]);
    expect(yuk).toEqual(['%7', '%7']);
  });

  it('aynı saate düşen işler çubukta uyarır; uzak ölçekte kümesi de uyarır', () => {
    const { container, rerender } = render(<Deneme olcek="G" />);
    const uyaran = () => [...container.querySelectorAll('[data-kisi-uyari]')].map((x) => [x.getAttribute('data-is') ?? 'küme', /Aynı saatte Örnek (Çapak|İstasyon) işi de onda/.test(x.getAttribute('aria-label') ?? '')]);
    expect(uyaran()).toEqual([[expect.stringMatching(/\.20$/), true], [expect.stringMatching(/\.30$/), true]]);
    rerender(<Deneme olcek="3" />);
    expect(uyaran()).toContainEqual(['küme', true]);
  });

  it('Yük başlığı satırları istasyonun içinde yüke göre dizer: çok, az, plan düzeni; istasyon başlıkları yerinde kalır', () => {
    const { container } = render(<Deneme olcek="G" />);
    const adlar = () => kunyeler(container).map((x) => x[0]), baslik = () => container.querySelector('.tc-pyq-eksen [data-sutun="yuk"]')!, dugme = () => baslik().querySelector('button')!;
    const ilk = adlar();
    expect(baslik().getAttribute('aria-sort')).toBe('none');
    fireEvent.click(dugme());
    expect(baslik().getAttribute('aria-sort')).toBe('descending');
    expect(adlar()).toEqual(['ORN Bir', 'Örnek Dik İşlem 1', 'Örnek CNC Torna 1', 'Örnek CNC Torna 2', 'ORN Bir']);
    fireEvent.click(dugme());
    expect(baslik().getAttribute('aria-sort')).toBe('ascending');
    expect(adlar()).toEqual(ilk);
    fireEvent.click(dugme());
    expect(baslik().getAttribute('aria-sort')).toBe('none');
    expect(adlar()).toEqual(ilk);
  });

  it('yükü hesaplanamayan iki yönde de sondadır; CSV istasyonu, durumu, yükü ve iş sayısını yazar', () => {
    const satir = (ad: string, yuk: number | null, ek = {}) => ({ ad, alt: '', kisi: false, otekiler: [], not: null, grup: 'Örnek İstasyon', suan: 'bosta' as const, yuk, sayi: 1, ...ek });
    const k: KaynakGorunumu = { sira: ['a', 'b', 'c'], uyarilar: new Map(), satirlar: new Map([['a', satir('A', null)], ['b', satir('B', 0.2)], ['c', satir('C', 0.5, { suan: null, otekiler: ['x'], sayi: 3 })]]) };
    expect(yukeGore(k, null)).toEqual(['a', 'b', 'c']);
    expect(yukeGore(k, 'cok')).toEqual(['c', 'b', 'a']);
    expect(yukeGore(k, 'az')).toEqual(['b', 'c', 'a']);
    // En yüklü satır ikinci istasyondadır; istasyonu yine ikinci kalır.
    const iki: KaynakGorunumu = { ...k, sira: ['a', 'd', 'b', 'e'], satirlar: new Map([...k.satirlar, ['d', satir('D', 0.6, { grup: 'Örnek İki' })], ['e', satir('E', 0.9, { grup: 'Örnek İki' })]]) };
    expect(yukeGore(iki, 'cok')).toEqual(['b', 'a', 'e', 'd']);
    expect(yukeGore(iki, 'az')).toEqual(['b', 'a', 'd', 'e']);
    expect(kaynakCsv(k)).toEqual([['Örnek İstasyon', 'A', '', 'Boşta', null, 1], ['Örnek İstasyon', 'B', '', 'Boşta', '%20', 1], ['Örnek İstasyon', 'C', '', null, '%50 toplam', 3]]);
  });
});
