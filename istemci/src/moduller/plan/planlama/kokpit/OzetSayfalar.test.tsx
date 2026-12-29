import { useMemo, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM, type PlanlamaSecimi } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import * as gonder from '../motor/atolye/gonder.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { SeritYuvasi, type SeritYuvalari } from '../motor/ust/yuva.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Kokpit } from './index.tsx';
import { GORUNUM_ANAHTARI, type KokpitGorunumu } from './kokpit-gorunum.ts';
import { bakisSec } from './kokpit-test-gorunum.ts';

// 5518: sipariş özeti Gantt'ın her sayfasında. Örnek çalışma uydurmadır (iki emir: 2 geç, 3 riskli).
saatiSabitle(ornekCalisma);
beforeEach(() => { vi.stubGlobal('CSS', { escape: (x: string) => x }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); gonder.otomatikUygulaSifirla(); planKurSifirla(); localStorage.clear(); });

const BAG = { '2': { siparis: '1', no: 'ORN-SP-1', musteri: null, kalem: 1 }, '3': { siparis: '2', no: 'ORN-SP-2', musteri: null, kalem: 1 } };
const KOMUT: CalismaKomutu = {
  degistir: () => false, geriAl: () => true, geriAlinabilir: () => false, geriAdimlari: () => [],
  geriDon: () => true, yinele: () => true, yinelenebilir: () => false, kaydet: () => Promise.resolve(4),
};
function Yuvali({ children }: { children: ReactNode }) {
  const [y, kur] = useState<SeritYuvalari>({ satir: null, alt: null });
  const bag = useMemo(() => ({
    satir: (el: HTMLElement | null) => { kur((x) => (x.satir === el ? x : { ...x, satir: el })); },
    alt: (el: HTMLElement | null) => { kur((x) => (x.alt === el ? x : { ...x, alt: el })); },
  }), []);
  return <SeritYuvasi.Provider value={{ ...y, dis: null }}><div ref={bag.satir} /><div ref={bag.alt} />{children}</SeritYuvasi.Provider>;
}
type Calisma = ReturnType<typeof ornekCalisma>;
function Sayfa({ calisma, bag, yaz }: { calisma: Calisma; bag: Partial<typeof BAG>; yaz: boolean }) {
  const [secim, kur] = useState<PlanlamaSecimi>(BOS_SECIM);
  const depo = { durum: { siparisBaglari: bag }, planSurumu: null, senaryolar: null, calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu;
  return (
    <Kokpit
      depo={depo} calisma={calisma} komut={yaz ? KOMUT : null} git={vi.fn()} yenile={vi.fn()} yetki={yetkiKur([PLANLAMA_ISLEMI, ...(yaz ? ['plan.yaz'] : [])])}
      olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={secim} sec={(x) => { kur((y) => ({ ...y, ...x })); }}
    />
  );
}
function ac(bakis: KokpitGorunumu['bakis'], oz: { calisma?: Calisma; bag?: Partial<typeof BAG>; yaz?: boolean } = {}): void {
  localStorage.setItem(GORUNUM_ANAHTARI, JSON.stringify({ bakis, kip: 'gantt' }));
  render(<MemoryRouter initialEntries={['/']}><BildirimSaglayici><Yuvali><Sayfa calisma={oz.calisma ?? ornekCalisma()} bag={oz.bag ?? BAG} yaz={oz.yaz ?? true} /></Yuvali></BildirimSaglayici></MemoryRouter>);
}
// Emir 3'ün planda hiç yeri yok (tam) ya da yalnız son adımının yeri yok.
function eksik(tam: boolean): Calisma {
  const c = ornekCalisma(), plan = c.plan as unknown as { ops: Record<string, { job: string }> };
  const uc = Object.keys(plan.ops).filter((id) => plan.ops[id]?.job === '3').sort(), cikan = tam ? uc : uc.slice(-1);
  const ops = Object.fromEntries(Object.entries(plan.ops).filter(([id]) => !cikan.includes(id)));
  return { ...c, plan: { ...plan, ops, fail: cikan, failNeden: Object.fromEntries(cikan.map((id) => [id, { kod: 'zaman' }])) } } as unknown as Calisma;
}
const ozet = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-ozet-kart]');
const satirSec = (emir: string): void => { fireEvent.click(document.querySelector<HTMLElement>(`[data-satir="${emir}"] .tc-pyq-tablo-satir`)!); };
const dugme = (ad: string): HTMLElement | null => within(ozet()!).queryByRole('button', { name: ad });

describe('Sipariş özeti Gantt sayfalarında (5518)', () => {
  it('siparişsiz emir: Emirler\'de seçilince Planla, Seçenekleri göster ve adıma sorun bildir özettedir; satıra yeniden basınca kapanır', () => {
    ac('emir', { bag: { 2: BAG[2] } });
    expect(ozet()).toBeNull();
    satirSec('3');
    expect(ozet()?.dataset['ozetKart']).toBe('3');
    expect(dugme('Planla')).not.toBeNull();
    expect(dugme('Seçenekleri göster')).not.toBeNull();
    expect(ozet()!.querySelector('[data-adim-sorun]')).not.toBeNull();
    satirSec('3');
    expect(ozet()).toBeNull();
  });

  it('siparişsiz emrin yerleşmeyen adımı Emirler\'den elle yerleştirilir: uygun yerler tezgâh tahtasında yanar, vazgeçince Emirler döner', async () => {
    vi.spyOn(gonder, 'isTasiOnizle').mockImplementation((g) => Promise.resolve({
      calismaSurumu: 4, gecerli: true, ileti: null, isler: [{ isId: g.isId, tezgah: g.tezgah, S: g.baslangic, C: g.baslangic + 5, eskiTezgah: g.tezgah, eskiS: g.baslangic, tur: 'tasinan' as const }],
    }));
    ac('emir', { calisma: eksik(false), bag: { 2: BAG[2] } });
    satirSec('3');
    const tablo = (): string | null => document.querySelector('[role="table"]')?.getAttribute('aria-label') ?? null;
    expect(tablo()).toBe('Emirler');
    fireEvent.click(ozet()!.querySelector<HTMLElement>('[data-elle-ac]')!);
    await vi.waitFor(() => { expect(document.querySelector('button[data-agac]')).toBeNull(); });
    expect(ozet()?.dataset['ozetKart']).toBe('3');
    fireEvent.click(within(ozet()!).getByRole('button', { name: /Vazgeç/ }));
    await vi.waitFor(() => { expect(tablo()).toBe('Emirler'); });
  });

  it.each(['istasyon', 'kaynak'] as const)('%s Gantt\'ında işe basınca siparişinin özeti açılır, adım seçilidir; Özeti kapat seçimi bırakır', (bakis) => {
    ac(bakis);
    fireEvent.click(within(screen.getByRole('group', { name: 'Ölçek' })).getByRole('button', { name: 'Gün' }));
    const is = document.querySelector<HTMLElement>('.tc-pyq-tahta [data-is^="2."]')!;
    fireEvent.click(is);
    expect(ozet()?.dataset['ozetKart']).toBe('sp:1');
    expect(ozet()!.querySelector('button[data-adim][aria-pressed="true"]')?.getAttribute('data-adim')).toBe(is.dataset['is']);
    fireEvent.click(within(ozet()!).getByRole('button', { name: 'Özeti kapat' }));
    expect(ozet()).toBeNull();
    expect(document.querySelector('.tc-pyq-tahta [data-is][aria-pressed="true"]')).toBeNull();
  });

  it('dar ekran için kapalı başlık yalnız Siparişler dışındadır; açılınca öteki siparişte de açık kalır', () => {
    ac('emir');
    satirSec('2');
    expect(ozet()!.hasAttribute('data-daralt')).toBe(true);
    fireEvent.click(within(ozet()!).getByRole('button', { name: 'Özeti aç' }));
    expect(ozet()!.hasAttribute('data-daralt')).toBe(false);
    satirSec('3');
    expect(ozet()!.dataset['ozetKart']).toBe('sp:2');
    expect(ozet()!.hasAttribute('data-daralt')).toBe(false);
    bakisSec('Siparişler');
    expect(within(ozet()!).queryByRole('button', { name: 'Küçült' })).toBeNull();
    expect(ozet()!.hasAttribute('data-daralt')).toBe(false);
  });

  it('işin kartındaki "Özeti aç" kapalı özeti açar; Siparişler\'de kartta bu düğme yoktur', () => {
    ac('istasyon');
    fireEvent.click(within(screen.getByRole('group', { name: 'Ölçek' })).getByRole('button', { name: 'Gün' }));
    fireEvent.click(document.querySelector<HTMLElement>('.tc-pyq-tahta [data-is^="2."]')!);
    const kart = (): HTMLElement => document.querySelector<HTMLElement>('.tc-pyq-pano[data-kip="kart"]')!;
    fireEvent.click(within(kart()).getByRole('button', { name: 'Özeti aç', hidden: true }));
    expect(ozet()!.hasAttribute('data-daralt')).toBe(false);
    expect(within(kart()).queryByRole('button', { name: 'Özeti aç', hidden: true })).toBeNull();
    cleanup();
    ac('siparis');
    fireEvent.click(document.querySelector<HTMLElement>('[data-kademe-id="sp:1"]')!);
    fireEvent.click(ozet()!.querySelector<HTMLElement>('button[data-adim]')!);
    expect(within(kart()).queryByRole('button', { name: 'Özeti aç', hidden: true })).toBeNull();
  });

  it('"En öne al" sıra komutunu hemen yazar ve söyler; yazamayan kişide yoktur', async () => {
    type Komut = { tur: string; sira?: unknown; isler?: unknown };
    const calisma = ornekCalisma();
    let satirlar: { komut: Komut; ne: string; t: number; hata: null }[] = [];
    const cevap = () => ({ taslak: satirlar.length === 0 ? null : { surum: 10 + satirlar.length, tabanSurum: 4, satirlar }, calisma, surum: 4 });
    vi.spyOn(api, 'get').mockImplementation((yol: string) => Promise.resolve((yol === '/plan/taslagim' ? cevap() : null) as never));
    vi.spyOn(api, 'post').mockImplementation((yol: string, govde?: unknown) => {
      if (yol === '/plan/taslagim/komut') satirlar = [...satirlar, { komut: (govde as { komut: Komut }).komut, ne: 'x', t: 1, hata: null }];
      return Promise.resolve(cevap() as never);
    });
    ac('emir', { calisma });
    const kok = (['2', '3'] as const).map((id) => { satirSec(id); const d = dugme('En öne al') as HTMLButtonElement; return { id, kapali: d.title === 'Sırada zaten ilk' }; });
    const son = kok.find((x) => !x.kapali)!;
    satirSec(son.id);
    if (ozet() === null) satirSec(son.id);
    await vi.waitFor(() => { expect((dugme('En öne al') as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(dugme('En öne al')!);
    await vi.waitFor(() => { expect(satirlar.map((x) => x.komut.tur)).toEqual(['sira']); });
    expect((satirlar[0]!.komut.sira as string[])[0]).toBe(son.id);
    expect((await screen.findAllByText(`${BAG[son.id].no} sırada en öne geçti; Geri al ile alınır.`)).length).toBeGreaterThan(0);
    cleanup();
    ac('emir', { calisma, yaz: false });
    satirSec(son.id);
    expect(ozet()).not.toBeNull();
    expect(dugme('En öne al')).toBeNull();
  });

  it('planda hiç yeri olmayan siparişin özeti satırdaki düğmeden açılır; Planla oradadır', () => {
    ac('siparis', { calisma: eksik(true) });
    const d = screen.getByRole('button', { name: 'Sipariş ORN-SP-2: planda yeri yok, özetini aç' });
    fireEvent.click(d);
    expect(ozet()?.dataset['ozetKart']).toBe('sp:2');
    expect(dugme('Planla')).not.toBeNull();
    expect(d.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(d);
    expect(ozet()).toBeNull();
  });

  it('odak özetteyken Esc önce işin kartını kapatır, özet durur', () => {
    ac('siparis');
    fireEvent.click(document.querySelector<HTMLElement>('[data-kademe-id="sp:1"]')!);
    const adim = ozet()!.querySelector<HTMLButtonElement>('button[data-adim]')!;
    adim.focus(); fireEvent.click(adim);
    expect(document.querySelector('.tc-pyq-pano[data-kip="kart"]')).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.querySelector('.tc-pyq-pano[data-kip="kart"]')).toBeNull();
    expect(ozet()?.dataset['ozetKart']).toBe('sp:1');
  });

  it('Siparişler Gantt\'ı gecikmeye göre sıralanır; siparişsiz sayısı aramayla eşleşenleri sayar', () => {
    const satirlar = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-satir^="sp:"]')].map((x) => x.dataset['satir']!);
    ac('siparis');
    const plan = satirlar();
    expect(plan).toHaveLength(2);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sıralama' }), { target: { value: 'gecikme' } });
    expect(satirlar()).toEqual([...plan].reverse());
    cleanup();
    ac('siparis', { bag: { 2: BAG[2] } });
    const sayi = (): string | undefined => document.querySelector('.tc-pyq-ps-siparissiz')?.textContent ?? undefined;
    expect(sayi()).toContain('1 siparişsiz emir');
    fireEvent.change(screen.getByPlaceholderText('Sipariş, emir, ürün, istasyon'), { target: { value: 'ORN-SP-1' } });
    expect(satirlar()).toEqual(['sp:sp:1']);
    expect(sayi()).toBeUndefined();
  });
});
