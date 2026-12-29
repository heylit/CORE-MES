import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { sahteHesap } from '../veri/gorunum-test-ortak.ts';
import { BOS_DUZEN, duzenCoz, tabloTercihleriniSifirla } from '../veri/tablo-tercihi.ts';
import type { Siralama } from '../veri/liste-durumu.ts';
import { GorunumSekmeleri } from './GorunumSekmeleri.tsx';
import { Menu } from './Menu.tsx';
import { SIMGELER } from '../tasarim/simgeler.ts';
import { Tablo, type Sutun } from './Tablo.tsx';
import {
  baslikMenusuIpucu, baslikMenusuOgeleri, duzenGenislik, sabitSigmaz, EN_DAR, EN_GENIS, izgaraSirasi, sunucuSecimiDegistir, sutunSuzgeciUygula, sutunTasi, suzgecEtkin, suzgecSecenekleri,
  type SunucuSuzgeci,
} from './tablo-izgara.tsx';

const s = (anahtar: string, sabit?: 'sol' | 'sag') => ({ anahtar, sabit });
const adlar = (l: readonly { anahtar: string }[]) => l.map((x) => x.anahtar);

describe('ızgara düzeni (saf)', () => {
  it('ilk sütun yerinde kalır; ötekiler saklanan sıraya dizilir, sırada olmayan sona', () => {
    const d = { ...BOS_DUZEN, sira: ['c', 'b'] };
    expect(adlar(izgaraSirasi([s('a'), s('b'), s('c'), s('d')], d))).toEqual(['a', 'c', 'b', 'd']);
  });
  it('sola sabitlenen başa, sağa sabitlenen sona toplanır; "yok" sütunun kendi sabitini kaldırır', () => {
    const d = { ...BOS_DUZEN, sabit: { c: 'sol', b: 'sag', d: 'yok' } as const };
    const l = izgaraSirasi([s('a', 'sol'), s('b'), s('c'), s('d', 'sag')], d);
    expect(adlar(l)).toEqual(['a', 'c', 'd', 'b']);
    expect(l.map((x) => x.sabit)).toEqual(['sol', 'sol', undefined, 'sag']);
  });
  it('taşıma hedefin yerine koyar (sağa ve sola)', () => {
    expect(sutunTasi(['b', 'c', 'd'], 'b', 'd')).toEqual(['c', 'd', 'b']);
    expect(sutunTasi(['b', 'c', 'd'], 'd', 'b')).toEqual(['d', 'b', 'c']);
    expect(sutunTasi(['b', 'c'], 'b', 'x')).toEqual(['b', 'c']);
  });
  it('genişlik sınırlanır; null genişliği siler (içeriğe sığar)', () => {
    expect(duzenGenislik(BOS_DUZEN, 'a', 5).genislik.a).toBe(EN_DAR);
    expect(duzenGenislik(BOS_DUZEN, 'a', 5000).genislik.a).toBe(EN_GENIS);
    expect(duzenGenislik({ ...BOS_DUZEN, genislik: { a: 100 } }, 'a', null).genislik).toEqual({});
  });
  it('saklanan bozuk ya da yabancı değer boş düzen sayılır; geçersiz alanlar atılır', () => {
    expect(duzenCoz('{bozuk')).toBe(BOS_DUZEN);
    expect(duzenCoz('[1,2]')).toBe(BOS_DUZEN);
    expect(duzenCoz(JSON.stringify({ sira: ['a', 3], genislik: { a: 120, b: -4, c: 'x' }, sabit: { a: 'sol', b: 'orta' } })))
      .toEqual({ sira: ['a'], genislik: { a: 120 }, sabit: { a: 'sol' } });
  });
  it('yapışık paya sığmayan sabitleme öğesi pasif ve nedenli', () => {
    const m = {
      baslik: 'Onay', sutun: 'onay', ilk: false, sabit: undefined, genislikli: false, siralanir: false, siralama: null,
      sola: true, saga: true, tasi: vi.fn(), sabitle: vi.fn(), sigdir: vi.fn(),
    };
    const oge = (l: ReturnType<typeof baslikMenusuOgeleri>, a: string) => l.find((o) => o.anahtar === a);
    expect(oge(baslikMenusuOgeleri(m), 'sag')?.pasif).toBeFalsy();
    const l = baslikMenusuOgeleri({ ...m, sigmaz: { sol: false, sag: true } });
    expect(oge(l, 'sol')?.pasif).toBeFalsy();
    expect(oge(l, 'sag')).toMatchObject({ pasif: true, pasifNedeni: 'Bu genişlikte ekrana sığmıyor' });
  });
  it('sığma ölçüsü: pay kabın %60ı, sütunun kendisi sayılmaz; 1023 px altında sağ hep pasif', () => {
    const kap = document.createElement('div');
    kap.className = 'tc-tablo-kap';
    kap.innerHTML = '<table><thead><tr><th class="tc-tablo-sabit-sol"><span></span></th><th><span></span></th></tr></thead></table>';
    document.body.append(kap);
    Object.defineProperty(kap, 'clientWidth', { value: 1000 });
    const [ilk, dar] = [...kap.querySelectorAll('th')];
    const en = (h: Element, w: number) => { vi.spyOn(h, 'getBoundingClientRect').mockReturnValue({ width: w } as DOMRect); };
    en(ilk!, 400);
    en(dar!, 100);
    const ekran = (genis: boolean) => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: !genis && q === '(max-width: 1023px)' }) as MediaQueryList);
    };
    ekran(true);
    expect(sabitSigmaz(dar!.querySelector('span')!)).toEqual({ sol: false, sag: false });
    expect(sabitSigmaz(ilk!.querySelector('span')!), 'ilk sütun öbür yana').toEqual({ sol: false, sag: false });
    ekran(false);
    expect(sabitSigmaz(dar!.querySelector('span')!), 'sığan dar sütun, dar ekran').toEqual({ sol: false, sag: true });
    ekran(true);
    en(dar!, 400);
    expect(sabitSigmaz(dar!.querySelector('span')!), '400 + 400 > 600').toEqual({ sol: true, sag: true });
    en(ilk!, 700);
    expect(sabitSigmaz(ilk!.querySelector('span')!), 'ilk sütun payı aşıyor').toEqual({ sol: true, sag: true });
    vi.unstubAllGlobals();
    kap.remove();
  });
  it('sütun süzgeci her dolu süzgeci uygular; Türkçe büyük-küçük harf eşleşir', () => {
    const satirlar = [{ ad: 'İnce Mil', tur: 'Mamul' }, { ad: 'ince boru', tur: 'Hammadde' }, { ad: 'Kalın blok', tur: 'Hammadde' }];
    const metin = (k: { anahtar: string }, r: Record<string, string>) => r[k.anahtar] ?? '';
    expect(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, { ad: 'İNCE' }, metin).map((r) => r.ad)).toEqual(['İnce Mil', 'ince boru']);
    expect(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, { ad: 'ince', tur: 'ham' }, metin).map((r) => r.ad)).toEqual(['ince boru']);
    expect(sutunSuzgeciUygula([s('ad')], satirlar, { ad: '  ' }, metin)).toHaveLength(3);
  });
  // 4284 T1-T3: değer listesi ve seçim.
  it('değer listesi: farklı değerler sayılarıyla, Türkçe ve sayı sırasıyla; boş değer en sonda (T1)', () => {
    const l = ['UE-10', 'Çark', '', 'UE-9', 'cıvata', 'UE-10', '  ', 'Ana'];
    expect(suzgecSecenekleri(l, (x) => x)).toEqual([
      { deger: 'Ana', sayi: 1 }, { deger: 'cıvata', sayi: 1 }, { deger: 'Çark', sayi: 1 }, { deger: 'UE-9', sayi: 1 }, { deger: 'UE-10', sayi: 2 },
      { deger: '', sayi: 2 },
    ]);
    expect(suzgecSecenekleri([], (x: string) => x)).toEqual([]);
  });
  it('seçim tam eşleşmedir; metin süzgeciyle birlikte uygulanır; boş seçim hiçbiri, boş değer seçilebilir (T2)', () => {
    const satirlar = [{ ad: 'Mil', tur: 'Mamul' }, { ad: 'Mil 2', tur: 'Mamul ' }, { ad: 'Boru', tur: 'Hammadde' }, { ad: 'Blok', tur: '' }];
    const metin = (k: { anahtar: string }, r: Record<string, string>) => r[k.anahtar] ?? '';
    const ad = (l: readonly { ad: string }[]) => l.map((r) => r.ad);
    expect(ad(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, { tur: ['Mamul'] })), 'baş/son boşluk sayılmaz').toEqual(['Mil', 'Mil 2']);
    expect(ad(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, { tur: ['Mam'] })), 'parça eşleşmez').toEqual([]);
    expect(ad(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, { ad: '2' }, metin, { tur: ['Mamul'] })), 'metin VE seçim').toEqual(['Mil 2']);
    expect(ad(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, { tur: [] })), 'hiçbiri').toEqual([]);
    expect(ad(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, { tur: [''] })), '(Boş)').toEqual(['Blok']);
  });
  it('hariç sütunun süzgeci uygulanmaz; öbürleri uygulanır (değer listesi öbür süzgeçlerden kalan satırlardan, T3)', () => {
    const satirlar = [{ ad: 'Mil', tur: 'Mamul' }, { ad: 'Boru', tur: 'Hammadde' }, { ad: 'Blok', tur: 'Hammadde' }];
    const metin = (k: { anahtar: string }, r: Record<string, string>) => r[k.anahtar] ?? '';
    const sec = { tur: ['Hammadde'], ad: ['Boru'] };
    expect(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, sec, 'tur').map((r) => r.tur), 'tur hariç: yalnız ad seçimi').toEqual(['Hammadde']);
    expect(sutunSuzgeciUygula([s('ad'), s('tur')], satirlar, {}, metin, sec, 'ad').map((r) => r.ad), 'ad hariç: yalnız tür seçimi').toEqual(['Boru', 'Blok']);
  });
  it('süzgeç etkin: metin ya da seçim (boş seçim dahil); boşluk etkin sayılmaz', () => {
    const sz = { degerler: { a: ' ', b: 'x' }, degistir: () => undefined, secim: { c: [] } };
    expect(['a', 'b', 'c', 'd'].map((k) => suzgecEtkin(sz, k))).toEqual([false, true, true, false]);
    expect(suzgecEtkin(undefined, 'b')).toBe(false);
  });
});

interface Satir { no: number; ad: string; tur: string; kg: number }
const SUTUNLAR: readonly Sutun<Satir>[] = [
  { anahtar: 'ad', baslik: 'Ad', hucre: (r) => r.ad, sabit: 'sol', sirala: true },
  { anahtar: 'tur', baslik: 'Tür', hucre: (r) => r.tur },
  { anahtar: 'kg', baslik: 'Ağırlık', hucre: (r) => r.kg, hizala: 'sag' },
];
const SATIRLAR: Satir[] = [{ no: 1, ad: 'Mil', tur: 'Mamul', kg: 2 }, { no: 2, ad: 'Blok', tur: 'Hammadde', kg: 5 }];

function Izgara({ gizle, grupla, ozel }: { gizle?: (a: string) => void; grupla?: (a: string) => void; ozel?: (a: string) => ReactNode | undefined }) {
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [suzgec, suzgecYaz] = useState<Record<string, string>>({});
  const satirlar = sutunSuzgeciUygula(SUTUNLAR, SATIRLAR, suzgec, (k, r) => String(k.hucre(r)));
  return (
    <Tablo
      etiket="Parçalar" sutunlar={SUTUNLAR} satirlar={satirlar} satirAnahtari={(r) => r.no} kip="kaydir"
      siralama={siralama} siralamaDegistir={siralamaYaz}
      izgara={{
        anahtar: 'deneme', gizle, grupla: grupla ? { secenekler: { tur: 'Türe göre grupla' }, sec: grupla } : undefined,
        suzgec: { degerler: suzgec, degistir: (a, v) => { suzgecYaz((o) => ({ ...o, [a]: v })); }, ...(ozel ? { ozel } : {}) },
      }}
    />
  );
}

const basliklar = () => within(screen.getByRole('table', { name: 'Parçalar' })).getAllByRole('columnheader')
  .map((th) => th.getAttribute('aria-label'));
const menuAc = (sutun: string) => { fireEvent.click(screen.getByRole('button', { name: `${sutun} sütunu` })); };
const menuOgeleri = () => screen.getAllByRole('menuitem').map((m) => m.textContent?.trim());

beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });
afterEach(() => { cleanup(); });

describe('Tablo ızgarası', () => {
  it('eylem sütununun başlığında menü, genişlik tutamağı ve sürükleme yoktur; öbür sütunlar değişmez (4423-D5)', () => {
    const sutunlar: readonly Sutun<Satir>[] = [...SUTUNLAR, { anahtar: 'pdf', baslik: 'PDF', hucre: (r) => <button type="button">{`${r.ad} PDF`}</button>, eylem: true, sabit: 'sag', csv: false }];
    render(<Tablo etiket="Parçalar" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(r) => r.no} kip="kaydir" izgara={{ anahtar: 'deneme' }} />);
    const th = within(screen.getByRole('table', { name: 'Parçalar' })).getByRole('columnheader', { name: 'PDF' });
    expect(within(th).queryByRole('button')).toBeNull();
    expect(within(th).queryByRole('separator')).toBeNull();
    expect(th.getAttribute('draggable')).toBeNull();
    expect(screen.getAllByRole('separator', { name: /sütun genişliği$/ })).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Ad sütunu' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mil PDF' })).toBeTruthy();
  });

  it('başlık adı sütun adıdır; her başlıkta menü ve genişlik tutamağı vardır', () => {
    render(<Izgara />);
    expect(basliklar()).toEqual(['Ad', 'Tür', 'Ağırlık']);
    expect(screen.getAllByRole('separator', { name: /sütun genişliği$/ })).toHaveLength(3);
  });

  it('başlık menüsü sıralar, sağa taşır, sabitler; düzen tabloya göre saklanır', () => {
    render(<Izgara gizle={vi.fn()} grupla={vi.fn()} />);
    menuAc('Tür');
    expect(menuOgeleri()).toEqual(['Sola sabitle', 'Sağa sabitle', 'Sağa taşı', 'Türe göre grupla', 'Sütunu gizle']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sağa taşı' }));
    expect(basliklar()).toEqual(['Ad', 'Ağırlık', 'Tür']);
    menuAc('Ağırlık');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sağa sabitle' }));
    expect(basliklar()).toEqual(['Ad', 'Tür', 'Ağırlık']);
    expect(screen.getByRole('columnheader', { name: 'Ağırlık' }).classList.contains('tc-tablo-sabit-sag')).toBe(true);
    expect(duzenCoz(localStorage.getItem('tmi:tablo:duzen:deneme'))).toEqual({ sira: ['kg', 'tur'], genislik: {}, sabit: { kg: 'sag' } });
    menuAc('Ad');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Azalan sırala' }));
    expect(screen.getByRole('columnheader', { name: 'Ad' }).getAttribute('aria-sort')).toBe('descending');
  });

  it('ilk sütun taşınmaz ve gizlenmez; gizle ve grupla ekrana bildirilir', () => {
    const gizle = vi.fn();
    const grupla = vi.fn();
    render(<Izgara gizle={gizle} grupla={grupla} />);
    menuAc('Ad');
    expect(menuOgeleri()).not.toContain('Sağa taşı');
    expect(menuOgeleri()).not.toContain('Sütunu gizle');
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' });
    menuAc('Tür');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Türe göre grupla' }));
    expect(grupla).toHaveBeenCalledWith('tur');
    menuAc('Tür');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sütunu gizle' }));
    expect(gizle).toHaveBeenCalledWith('tur');
  });

  it('tutamak klavyeyle genişliği değiştirir ve saklar; Home ve "İçeriğe sığdır" genişliği kaldırır', () => {
    render(<Izgara />);
    const tutamak = screen.getByRole('separator', { name: 'Tür sütun genişliği' });
    fireEvent.keyDown(tutamak, { key: 'ArrowRight' });
    const g = duzenCoz(localStorage.getItem('tmi:tablo:duzen:deneme')).genislik.tur;
    expect(g).toBeGreaterThanOrEqual(EN_DAR);
    expect(screen.getByRole('separator', { name: 'Tür sütun genişliği' }).getAttribute('aria-valuenow')).toBe(String(g));
    menuAc('Tür');
    fireEvent.click(screen.getByRole('menuitem', { name: 'İçeriğe sığdır' }));
    expect(localStorage.getItem('tmi:tablo:duzen:deneme')).toBeNull();
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Tür sütun genişliği' }), { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Tür sütun genişliği' }), { key: 'Home' });
    expect(localStorage.getItem('tmi:tablo:duzen:deneme')).toBeNull();
  });

  it('klavye adımı 16 px; saklanan genişlikten başlar', () => {
    localStorage.setItem('tmi:tablo:duzen:deneme', JSON.stringify({ sira: [], genislik: { tur: 200 }, sabit: {} }));
    render(<Izgara />);
    const tutamak = () => screen.getByRole('separator', { name: 'Tür sütun genişliği' });
    const kayitli = () => duzenCoz(localStorage.getItem('tmi:tablo:duzen:deneme')).genislik.tur;
    fireEvent.keyDown(tutamak(), { key: 'ArrowRight' });
    fireEvent.keyDown(tutamak(), { key: 'ArrowRight' });
    expect(kayitli()).toBe(232);
    fireEvent.keyDown(tutamak(), { key: 'ArrowLeft' });
    expect(kayitli()).toBe(216);
    expect(tutamak().getAttribute('aria-valuenow')).toBe('216');
  });

  it('Artan sırala ve Sıralamayı kaldır', () => {
    render(<Izgara />);
    const ad = () => screen.getByRole('columnheader', { name: 'Ad' });
    menuAc('Ad');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Artan sırala' }));
    expect(ad().getAttribute('aria-sort')).toBe('ascending');
    menuAc('Ad');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sıralamayı kaldır' }));
    expect(ad().getAttribute('aria-sort') ?? 'none').toBe('none');
  });

  it('Sola sabitle başa alır, Sabitlemeyi kaldır geri bırakır; Sola taşı bir sola alır', () => {
    render(<Izgara />);
    const kg = () => screen.getByRole('columnheader', { name: 'Ağırlık' });
    menuAc('Ağırlık');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sola sabitle' }));
    expect(basliklar()).toEqual(['Ad', 'Ağırlık', 'Tür']);
    expect(kg().classList.contains('tc-tablo-sabit-sol')).toBe(true);
    menuAc('Ağırlık');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sabitlemeyi kaldır' }));
    expect(kg().classList.contains('tc-tablo-sabit-sol')).toBe(false);
    expect(basliklar()).toEqual(['Ad', 'Tür', 'Ağırlık']);
    expect(duzenCoz(localStorage.getItem('tmi:tablo:duzen:deneme')).sabit).toEqual({ kg: 'yok' });
    menuAc('Ağırlık');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sola taşı' }));
    expect(basliklar()).toEqual(['Ad', 'Ağırlık', 'Tür']);
  });

  it('4424: ozel verilen sütunun menüsünde metin girdisi yerine özel parça çizilir; vermeyen sütunda girdi kalır', () => {
    render(<Izgara ozel={(a) => (a === 'tur' ? <label>Tür seç<select><option>ham</option></select></label> : undefined)} />);
    menuAc('Tür');
    const menu = screen.getByRole('dialog', { name: 'Tür sütunu' });
    expect(within(menu).getByRole('combobox', { name: 'Tür seç' })).toBeTruthy();
    expect(within(menu).queryByRole('searchbox')).toBeNull();
    expect(within(menu).queryByRole('group')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    cleanup();
    render(<Izgara ozel={(a) => (a === 'tur' ? <span>özel</span> : undefined)} />);
    menuAc('Ad');
    expect(screen.getByRole('searchbox', { name: 'Ad süzgeci' })).toBeTruthy();
  });

  it('sütun süzgeci başlık menüsündedir: ayrı satır yok, girdi menü açılınca odakta, süzülen sütun başlıkta işaretlenir', () => {
    render(<Izgara />);
    const tablo = screen.getByRole('table', { name: 'Parçalar' });
    // 4133: başlığın altında ayrı süzgeç satırı ve kapalı menüde süzgeç girdisi yoktur.
    expect(tablo.querySelector('tr.tc-tablo-suzgec')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    menuAc('Tür');
    const girdi = screen.getByRole('searchbox', { name: 'Tür süzgeci' });
    expect(document.activeElement).toBe(girdi);
    expect(screen.getByRole('dialog', { name: 'Tür sütunu' }).contains(girdi)).toBe(true);
    expect(menuOgeleri()).not.toContain('Süzgeci temizle');
    fireEvent.change(girdi, { target: { value: 'ham' } });
    const satirlar = within(tablo).getAllByRole('row').filter((r) => r.hasAttribute('data-satir'));
    expect(satirlar.map((r) => r.getAttribute('data-satir'))).toEqual(['2']);
    expect(menuOgeleri()[0]).toBe('Süzgeci temizle');
    // Enter menüyü kapatır, süzgeç kalır; başlıkta "süzülüyor" işareti çıkar.
    fireEvent.keyDown(girdi, { key: 'Enter' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    const th = within(tablo).getAllByRole('columnheader').find((h) => h.getAttribute('aria-label') === 'Tür');
    expect(th?.hasAttribute('data-suzuluyor')).toBe(true);
    expect(within(th!).getByText('süzülüyor')).toBeTruthy();
    // Hiçbir satıra uymayan süzgeçte başlık ve açık menü yerinde kalır; boş iletisi gövdededir.
    menuAc('Tür');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { target: { value: 'yok-boyle' } });
    expect(screen.getByRole('searchbox', { name: 'Tür süzgeci' })).toBeTruthy();
    expect(tablo.querySelector('tbody tr.tc-tablo-bos-satir')).not.toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(within(tablo).getAllByRole('row').filter((r) => r.hasAttribute('data-satir'))).toHaveLength(SATIRLAR.length);
    expect(th?.hasAttribute('data-suzuluyor')).toBe(false);
  });

  it('menüde süzgeç girdisindeyken Home ve End yazının içinde kalır, aşağı ok öğelere geçer', () => {
    render(<Izgara />);
    menuAc('Tür');
    const girdi = screen.getByRole('searchbox', { name: 'Tür süzgeci' });
    fireEvent.keyDown(girdi, { key: 'End' });
    expect(document.activeElement).toBe(girdi);
    fireEvent.keyDown(girdi, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]);
  });

  it('süzgeç yalnız süzülebilir sütundadır: CSV dışı ve suzgecsiz sütunda girdi yok, kalmış değer başlığa işaret koymaz', () => {
    const sutunlar: readonly Sutun<Satir>[] = [
      ...SUTUNLAR,
      { anahtar: 'islem', baslik: 'İşlem', hucre: () => 'Aç', csv: false },
      { anahtar: 'not', baslik: 'Not', hucre: () => '-', suzgecsiz: true },
    ];
    render(
      <Tablo etiket="Parçalar" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(r) => r.no} kip="kaydir"
        izgara={{ anahtar: 'deneme-suzulmez', suzgec: { degerler: { islem: 'aç', not: 'x' }, degistir: () => undefined } }} />,
    );
    const th = (ad: string) => within(screen.getByRole('table', { name: 'Parçalar' })).getAllByRole('columnheader').find((h) => h.getAttribute('aria-label') === ad);
    for (const ad of ['İşlem', 'Not']) {
      menuAc(ad);
      expect(screen.getAllByRole('menuitem').length).toBeGreaterThan(0);
      expect(screen.queryByRole('searchbox')).toBeNull();
      menuAc(ad);
      expect(th(ad)?.hasAttribute('data-suzuluyor')).toBe(false);
    }
    menuAc('Tür');
    expect(screen.getByRole('searchbox', { name: 'Tür süzgeci' })).toBeTruthy();
  });

  it('kart kipinde (telefon) süzgeçle boş kalan liste tablo değil boş kutusu gösterir', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    try {
      render(
        <Tablo etiket="Parçalar" sutunlar={SUTUNLAR} satirlar={[]} satirAnahtari={(r) => r.no} kip="kayit" bosMesaj="Uyan parça yok"
          izgara={{ anahtar: 'deneme-kart', suzgec: { degerler: { tur: 'yok' }, degistir: () => undefined } }} />,
      );
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByText('Uyan parça yok')).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
  });

  it('ızgara verilmeyen tabloda menü, tutamak ve süzgeç satırı yoktur', () => {
    render(<Tablo etiket="Düz" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(r) => r.no} kip="kaydir" />);
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.queryByRole('button', { name: /sütunu$/ })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

describe('Kayıtlı görünümler', () => {
  function Ekran({ uygula, kullanici = 7 }: { uygula: (d: unknown) => void; kullanici?: number | null }) {
    const istemci = new QueryClient();
    if (kullanici !== null) istemci.setQueryData(['oturum'], { id: kullanici, ad: 'ORNEK Kişi', islemler: [] });
    return (
      <QueryClientProvider client={istemci}>
        <GorunumSekmeleri
          etiket="Görünümler" tablo="deneme" hazir={[{ ad: 'Tümü', deger: { ara: '' } }]} simdiki={() => ({ ara: 'mil' })} uygula={uygula}
        />
      </QueryClientProvider>
    );
  }
  it('hazır görünüm uygulanır ve seçili görünür', () => {
    const uygula = vi.fn();
    render(<Ekran uygula={uygula} />);
    expect(screen.getByRole('button', { name: 'Tümü' }).getAttribute('aria-pressed'), 'açılışta ilk hazır görünüm seçili').toBe('true');
    expect(uygula).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    expect(uygula).toHaveBeenCalledWith({ ara: '' });
    expect(screen.getByRole('button', { name: 'Tümü' }).getAttribute('aria-pressed')).toBe('true');
  });
  const kaydet = (ad: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: ad } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  };
  const sekme = (ad: string) => screen.findByRole('button', { name: ad });
  it('aynı adla saklamak eskisinin yerine geçer; 12 doluyken yenisi saklanmaz, en eskisi durur', async () => {
    const hesap = sahteHesap({ deneme: Array.from({ length: 11 }, (_, i) => ({ ad: `G${String(i + 1)}`, deger: {} })) });
    hesap.kur();
    render(<Ekran uygula={vi.fn()} />);
    await sekme('G11');
    kaydet('A');
    await sekme('A');
    kaydet('A');
    await waitFor(() => { expect(screen.queryByRole('textbox', { name: 'Görünüm adı' })).toBeNull(); });
    expect(hesap.adlar('deneme').filter((ad) => ad === 'A')).toHaveLength(1);
    kaydet('B');
    expect((await screen.findByRole('alert')).textContent).toContain('en çok 12 görünüm');
    expect(hesap.adlar('deneme')).toHaveLength(12);
    expect(hesap.adlar('deneme')[0]).toBe('G1');
  });
  it('görünümler kullanıcıya göredir: başka kullanıcı görmez; oturumsuz kaydetme yok; kullanıcısız eski kayıt silinir', async () => {
    const hesap = sahteHesap();
    hesap.kur();
    localStorage.setItem('tmi:tablo:gorunumler:deneme', JSON.stringify([{ ad: 'Eski', deger: { ara: 'x' } }]));
    const { unmount } = render(<Ekran uygula={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Eski' })).toBeNull();
    expect(localStorage.getItem('tmi:tablo:gorunumler:deneme')).toBeNull();
    kaydet('Benim');
    await sekme('Benim');
    unmount();
    // Sekizin hesabı boş.
    hesap.listeler.clear();
    const ikinci = render(<Ekran uygula={vi.fn()} kullanici={8} />);
    expect(screen.queryByRole('button', { name: 'Benim' })).toBeNull();
    ikinci.unmount();
    render(<Ekran uygula={vi.fn()} kullanici={null} />);
    expect(screen.queryByRole('button', { name: 'Benim' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Görünümü kaydet' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tümü' })).toBeTruthy();
  });
  it('o anki görünüm adıyla saklanır, seçilince uygulanır, silinir; hazır adla saklanmaz', async () => {
    const hesap = sahteHesap();
    hesap.kur();
    const uygula = vi.fn();
    render(<Ekran uygula={uygula} />);
    fireEvent.click(screen.getByRole('button', { name: 'Görünümü kaydet' }));
    const ad = screen.getByRole('textbox', { name: 'Görünüm adı' });
    fireEvent.change(ad, { target: { value: 'Tümü' } });
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(ad, { target: { value: 'Miller' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Miller' }).getAttribute('aria-pressed')).toBe('true'); });
    expect(hesap.liste('deneme')).toEqual([{ ad: 'Miller', deger: { ara: 'mil' } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    fireEvent.click(screen.getByRole('button', { name: 'Miller' }));
    expect(uygula).toHaveBeenLastCalledWith({ ara: 'mil' });
    fireEvent.click(screen.getByRole('button', { name: 'Görünümü sil: Miller' }));
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Miller' })).toBeNull(); });
    expect(localStorage.getItem('tmi:kullanici:7:tablo:gorunumler:deneme')).toBeNull();
  });
});

describe('Menü üst alanı', () => {
  it('öğesi olmayan menü üst alanı varsa çizilir ve açılınca girdi görünür', () => {
    render(<Menu etiket="Boş sütun" ogeler={[]} ust={() => <input type="search" aria-label="Boş süzgeç" data-ilk-odak />} />);
    fireEvent.click(screen.getByRole('button', { name: 'Boş sütun' }));
    expect(screen.getByRole('searchbox', { name: 'Boş süzgeç' })).toBeTruthy();
  });

  it('öğesi ve üst alanı olmayan menü çizilmez', () => {
    render(<Menu etiket="Hiç" ogeler={[]} />);
    expect(screen.queryByRole('button', { name: 'Hiç' })).toBeNull();
  });
});

// 4284 D2: başlık menüsünde süzgeç simgesi, değer listesi ve klavye.
function DegerListeli({ satirlar = SATIRLAR }: { satirlar?: readonly Satir[] }) {
  const [degerler, degerYaz] = useState<Record<string, string>>({});
  const [secim, secimYaz] = useState<Readonly<Record<string, readonly string[]>>>({});
  const metin = (k: Sutun<Satir>, r: Satir) => String(k.hucre(r));
  const gorunen = sutunSuzgeciUygula(SUTUNLAR, satirlar, degerler, metin, secim);
  return (
    <Tablo
      etiket="Parçalar" sutunlar={SUTUNLAR} satirlar={gorunen} satirAnahtari={(r) => r.no} kip="kaydir" bosMesaj="Eşleşen parça yok"
      izgara={{
        anahtar: 'deneme-liste',
        suzgec: {
          degerler, degistir: (a, v) => { degerYaz((o) => ({ ...o, [a]: v })); }, secim,
          secimDegistir: (a, x) => { secimYaz((o) => { const y = { ...o }; if (x === null) delete y[a]; else y[a] = x; return y; }); },
          secenekler: (a) => {
            const k = SUTUNLAR.find((x) => x.anahtar === a);
            return k ? suzgecSecenekleri(sutunSuzgeciUygula(SUTUNLAR, satirlar, degerler, metin, secim, a), (r) => metin(k, r)) : [];
          },
        },
      }}
    />
  );
}
const satirNolari = () => within(screen.getByRole('table', { name: 'Parçalar' })).getAllByRole('row')
  .filter((r) => r.hasAttribute('data-satir')).map((r) => r.getAttribute('data-satir'));
const kutu = (ad: string) => screen.getByRole('checkbox', { name: new RegExp(`^${ad}`) }) as HTMLInputElement;
const baslikTh = (ad: string) => within(screen.getByRole('table', { name: 'Parçalar' })).getAllByRole('columnheader').find((h) => h.getAttribute('aria-label') === ad);

describe('4284 başlık menüsünde değer listesi', () => {
  it('süzülebilir sütunun menü düğmesi süzgeç ipucu taşır; süzülmeyende üç nokta ve neden (T4)', () => {
    const sutunlar: readonly Sutun<Satir>[] = [...SUTUNLAR, { anahtar: 'not', baslik: 'Not', hucre: () => '-', suzgecsiz: true }];
    render(
      <Tablo etiket="Parçalar" sutunlar={sutunlar} satirlar={SATIRLAR} satirAnahtari={(r) => r.no} kip="kaydir"
        izgara={{ anahtar: 'deneme-simge', suzgec: { degerler: {}, degistir: () => undefined } }} />,
    );
    expect(screen.getByRole('button', { name: 'Tür sütunu' }).getAttribute('title'), 'tablo kendi sıralar').toBe('Süz, sırala');
    expect(screen.getByRole('button', { name: 'Not sütunu' }).getAttribute('title'), 'ipucu menüdeki komutları sayar').toBe('Sabitle, taşı (bu sütun süzülmez)');
    const yol = (ad: string) => screen.getByRole('button', { name: ad }).querySelector('svg path')?.getAttribute('d');
    expect(yol('Tür sütunu'), 'süzülebilir: süzgeç simgesi').toBe(SIMGELER.suzgec);
    expect(yol('Not sütunu'), 'süzülmez: üç nokta').toBe(SIMGELER.more);
  });

  it('ipucu menüdeki komutları sayar: ilk sütunda taşı ve gizle yok, sıralanmayan sütunda sırala yok (Arayüz D3 biçim 1)', () => {
    const t = { sola: false, saga: true } as const;
    expect(baslikMenusuIpucu({ ...t, ilk: true, siralanir: false, gizle: () => undefined })).toBe('Sabitle (bu sütun süzülmez)');
    expect(baslikMenusuIpucu({ ...t, ilk: false, siralanir: true, siralamaDegistir: () => undefined, gizle: () => undefined })).toBe('Sırala, sabitle, taşı, gizle (bu sütun süzülmez)');
    expect(baslikMenusuIpucu({ ...t, ilk: false, siralanir: true, suzgec: { deger: '', degistir: () => undefined } })).toBe('Süz');
  });

  it('işaret kaldırılan değerin satırı gizlenir; hepsi yeniden işaretlenince süzgeç kalkar; girdi listeyi daraltır (T5)', () => {
    render(<DegerListeli />);
    menuAc('Tür');
    expect(kutu('Tümü').checked).toBe(true);
    expect(screen.getByRole('group', { name: 'Tür değerleri' }).textContent).toContain('Hammadde1Mamul1');
    fireEvent.click(kutu('Mamul'));
    expect(satirNolari()).toEqual(['2']);
    expect(kutu('Tümü').indeterminate).toBe(true);
    expect(menuOgeleri()[0]).toBe('Süzgeci temizle');
    expect(baslikTh('Tür')?.hasAttribute('data-suzuluyor')).toBe(true);
    fireEvent.click(kutu('Mamul'));
    expect(satirNolari()).toEqual(['1', '2']);
    expect(baslikTh('Tür')?.hasAttribute('data-suzuluyor'), 'hepsi işaretli: seçim yok').toBe(false);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { target: { value: 'ham' } });
    expect(screen.queryByRole('checkbox', { name: /^Mamul/ })).toBeNull();
    expect(kutu('Hammadde')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { target: { value: 'yok' } });
    expect(screen.getByText('Eşleşen değer yok')).toBeTruthy();
  });

  it('değer listesinin araması Türkçe harf ve büyük-küçük harf ayırmaz (4690)', () => {
    render(<DegerListeli satirlar={[{ no: 1, ad: 'P-1', tur: 'ALUMINYUM', kg: 1 }, { no: 2, ad: 'P-2', tur: 'Çelik', kg: 1 }]} />);
    menuAc('Tür');
    const ara = (metin: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { target: { value: metin } }); };
    ara('aluminyum');
    expect(kutu('ALUMINYUM')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /^Çelik/ })).toBeNull();
    ara('CELIK');
    expect(kutu('Çelik')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /^ALUMINYUM/ })).toBeNull();
  });

  it('100 değerden fazlası çizilmez, kalanı aramayla daraltılır; boş değer "(Boş)" en sondadır (T5)', () => {
    const cok = Array.from({ length: 120 }, (_, i) => ({ no: i + 1, ad: `P-${String(i + 1)}`, tur: i === 0 ? '' : 'Mamul', kg: 1 }));
    render(<DegerListeli satirlar={cok} />);
    menuAc('Ad');
    expect(within(screen.getByRole('group', { name: 'Ad değerleri' })).getAllByRole('checkbox')).toHaveLength(101);
    expect(screen.getByText('20 değer daha; aramayla daraltın')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Ad süzgeci' }), { key: 'Escape' });
    menuAc('Tür');
    const etiketler = within(screen.getByRole('group', { name: 'Tür değerleri' })).getAllByRole('checkbox').map((k) => k.closest('label')?.textContent);
    expect(etiketler).toEqual(['Tümü120', 'Mamul119', '(Boş)1']);
  });

  it('Tümü kaldırılınca hiçbiri: boş iletisi gövdede, başlık ve açık menü yerinde; menüden temizlenir (T6)', () => {
    render(<DegerListeli />);
    menuAc('Tür');
    fireEvent.click(kutu('Tümü'));
    const tablo = screen.getByRole('table', { name: 'Parçalar' });
    expect(tablo.querySelector('tbody tr.tc-tablo-bos-satir')?.textContent).toContain('Eşleşen parça yok');
    expect(baslikTh('Tür')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Tür sütunu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(satirNolari()).toEqual(['1', '2']);
  });

  it('klavye: Tab girdiler arasında kalır, son girdiden Tab ve ilkten geri Tab kapatır; Enter işaret kutusunu değiştirir; Esc süzgeci bırakır (T7)', () => {
    render(<DegerListeli />);
    menuAc('Tür');
    const girdi = screen.getByRole('searchbox', { name: 'Tür süzgeci' });
    expect(fireEvent.keyDown(girdi, { key: 'Tab' }), 'ilk girdiden ileri Tab engellenmez').toBe(true);
    expect(screen.getByRole('dialog', { name: 'Tür sütunu' })).toBeTruthy();
    const mamul = kutu('Mamul');
    mamul.focus();
    fireEvent.keyDown(mamul, { key: 'Enter' });
    expect(mamul.checked).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Tür sütunu' }), 'Enter menüyü kapatmaz').toBeTruthy();
    expect(satirNolari()).toEqual(['2']);
    fireEvent.keyDown(mamul, { key: 'Tab' });
    expect(screen.queryByRole('dialog', { name: 'Tür sütunu' }), 'son girdiden Tab kapatır').toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tür sütunu' }));
    menuAc('Tür');
    const ilk = screen.getByRole('searchbox', { name: 'Tür süzgeci' });
    ilk.focus();
    fireEvent.keyDown(ilk, { key: 'Tab', shiftKey: true });
    expect(screen.queryByRole('dialog', { name: 'Tür sütunu' }), 'ilkten geri Tab kapatır').toBeNull();
    menuAc('Tür');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Tür süzgeci' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Tür sütunu' })).toBeNull();
    expect(satirNolari(), 'Esc süzgeci bırakır').toEqual(['2']);
  });

  it('üst alansız menüde Tab bugünkü gibi menüyü kapatır (T8)', () => {
    render(<Menu etiket="İşlemler" ogeler={[{ anahtar: 'a', baslik: 'Aç', sec: () => undefined }, { anahtar: 'b', baslik: 'Kapat', sec: () => undefined }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'İşlemler' }));
    const oge = screen.getAllByRole('menuitem')[0]!;
    expect(fireEvent.keyDown(oge, { key: 'Tab' })).toBe(false);
    expect(screen.queryByRole('menu', { name: 'İşlemler' })).toBeNull();
  });
});

// 5361: değerleri sunucudan gelen sütun; ekran testi `belge-merkezi/tek-liste.test.tsx`.
describe('5361 sunucudan gelen değer listesi', () => {
  it('"Tümü"den bir işaret kalkınca seçim "dışındakiler" olur, geri konunca süzgeç kalkar; tek tek seçilende yalnız seçilenler', () => {
    const disinda = sunucuSecimiDegistir(null, 'a', false);
    expect(disinda).toEqual({ haric: true, degerler: ['a'] });
    expect(sunucuSecimiDegistir(disinda, 'b', false)).toEqual({ haric: true, degerler: ['a', 'b'] });
    expect(sunucuSecimiDegistir(disinda, 'a', true)).toBeNull();
    const hicbiri = { haric: false, degerler: [] };
    expect(sunucuSecimiDegistir(hicbiri, 'a', true)).toEqual({ haric: false, degerler: ['a'] });
    expect(sunucuSecimiDegistir({ haric: false, degerler: ['a'] }, 'a', false)).toEqual(hicbiri);
  });

  it('değerler gelene kadar söylenir; bakış başlayınca ve bitince haber verilir; süzgeç menüden ve çipten kalkar', async () => {
    const olaylar: string[] = [];
    const sec = vi.fn();
    const tablo = (s: Partial<SunucuSuzgeci>) => (
      <Tablo etiket="Parçalar" sutunlar={SUTUNLAR} satirlar={SATIRLAR} satirAnahtari={(r) => r.no} kip="kaydir" arac={{ gorunum: { anahtar: 'deneme-sunucu' } }}
        izgara={{ anahtar: 'deneme-sunucu', suzgec: { degerler: {}, degistir: () => undefined, sunucu: (a) => (a !== 'tur' ? undefined : {
          degerler: null, ad: (d) => `Ad ${d}`, toplam: 40, fazla: 0, secim: null, sec, acildi: () => { olaylar.push('açıldı'); return () => { olaylar.push('kapandı'); }; }, ...s,
        }) } }} />
    );
    const { rerender } = render(tablo({}));
    expect(olaylar).toEqual([]);
    menuAc('Tür');
    expect(screen.getByText('Değerler geliyor')).toBeTruthy();
    expect(olaylar).toEqual(['açıldı']);
    rerender(tablo({ degerler: [{ deger: '7', sayi: 30 }, { deger: '8', sayi: 25 }], secim: { haric: true, degerler: ['7'] } }));
    expect(kutu('Tümü').closest('label')?.textContent, 'kayıt sayısı, değer sayılarının toplamı değil').toBe('Tümü40');
    expect([kutu('Ad 7').checked, kutu('Ad 8').checked, kutu('Tümü').indeterminate]).toEqual([false, true, true]);
    expect(olaylar, 'yeniden çizim yeni bakış değildir').toEqual(['açıldı']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(sec).toHaveBeenLastCalledWith(null);
    await vi.waitFor(() => { expect(olaylar).toEqual(['açıldı', 'kapandı']); });
    sec.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Tür süzgecini kaldır: Ad 7 dışındakiler' }));
    expect(sec).toHaveBeenLastCalledWith(null);
  });
});
