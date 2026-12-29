import { useMemo, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { otomatikUygulaSifirla } from '../motor/atolye/gonder.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { SeritYuvasi, type SeritYuvalari } from '../motor/ust/yuva.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Kokpit } from './index.tsx';
import { GORUNUM_ANAHTARI, gorunumCoz } from './kokpit-gorunum.ts';
import { bakisSec, digerMenusu, kipSec } from './kokpit-test-gorunum.ts';
import { TERCIH_ANAHTARI as ESKI_SIRA_ANAHTARI } from './plan-sirasi-bakis.ts';

// 4662: Kokpit'in tek seçicisi (Bakış: Emirler, Siparişler, İstasyonlar; Kip: Tablo, Kanban, Gantt) ve tam sayfa. Örnek çalışma uydurmadır;
// sunucu çağrısı yok.
saatiSabitle(ornekCalisma);
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); otomatikUygulaSifirla(); planKurSifirla(); localStorage.clear(); });

const DEPO = { durum: null, planSurumu: null, senaryolar: null, calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu;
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
  return (
    <SeritYuvasi.Provider value={{ ...y, dis: null }}>
      <div ref={bag.satir} /><div ref={bag.alt} />
      {children}
    </SeritYuvasi.Provider>
  );
}
function ac(islemler: string[] = [PLANLAMA_ISLEMI, 'plan.yaz']) {
  render(
    <MemoryRouter initialEntries={['/']}><BildirimSaglayici><Yuvali>
      <Kokpit
        depo={DEPO} calisma={ornekCalisma()} komut={KOMUT} git={vi.fn()} yenile={vi.fn()} yetki={yetkiKur(islemler)}
        olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={BOS_SECIM} sec={vi.fn()}
      />
    </Yuvali></BildirimSaglayici></MemoryRouter>,
  );
}
const bas = (grup: 'Bakış' | 'Kip', ad: string): void => { if (grup === 'Bakış') bakisSec(ad as Parameters<typeof bakisSec>[0]); else kipSec(ad as Parameters<typeof kipSec>[0]); };
const basili = (grup: 'Bakış' | 'Kip') => [...document.querySelectorAll(`${grup === 'Bakış' ? '.tc-pyq-kg-bakis' : '.tc-pyq-kg-kip'} > button[aria-pressed="true"]`)].map((x) => x.textContent);

describe('Kokpit tek görünüm seçici (4662)', () => {
  it('durum süzgeci tabloyu ve kanbanı görünen siparişlere indirir; kaldırınca hepsi döner', () => {
    ac();
    const sira = () => screen.getByRole('region', { name: 'Plan sırası' });
    const satir = () => sira().querySelectorAll('tbody tr').length;
    const kart = () => sira().querySelectorAll('.tc-pyq-psb-kart').length;
    const suz = () => { fireEvent.click(within(screen.getByRole('group', { name: 'Durum süzgeci' })).getByRole('button', { name: /Geç/ })); };
    const hepsi = satir();
    suz();
    expect([hepsi, satir()]).toEqual([2, 1]);
    bas('Kip', 'Kanban');
    expect(kart()).toBe(1);
    suz();
    expect(kart()).toBe(2);
  });

  it('5518: "Bugün" ve "Üretimde" süzgeçleri sayılarını yazar, tahtayı o emirlere indirir; bir anda tek süzgeç basılıdır', () => {
    ac();
    const grup = screen.getByRole('group', { name: 'Durum süzgeci' });
    const kart = () => screen.getByRole('region', { name: 'Plan sırası' }).querySelectorAll('.tc-pyq-psb-kart').length;
    const cip = (ad: RegExp) => within(grup).getByRole('button', { name: ad });
    const sayi = (ad: RegExp): number => Number(cip(ad).querySelector('b')?.textContent);
    bas('Kip', 'Kanban');
    for (const ad of [/Bugün/, /Üretimde/]) {
      fireEvent.click(cip(ad));
      expect(within(grup).getAllByRole('button').filter((x) => x.getAttribute('aria-pressed') === 'true')).toEqual([cip(ad)]);
      expect(kart(), String(ad)).toBe(sayi(ad));
    }
    expect([sayi(/Bugün/), sayi(/Üretimde/)]).toEqual([1, 1]);
    fireEvent.click(cip(/Üretimde/));
    expect(kart()).toBe(2);
  });

  it('ilk açılış Emirler · Tablo: Plan sırası tabloda, Gantt yok; ikinci bir mod ya da Plan sırası seçicisi yoktur', () => {
    ac();
    expect(basili('Bakış')).toEqual(['Emirler']);
    expect(basili('Kip')).toEqual(['Tablo']);
    const sira = screen.getByRole('region', { name: 'Plan sırası' });
    expect(sira.getAttribute('data-ps-bakis')).toBe('emir');
    expect(sira.getAttribute('data-ps-kip')).toBe('tablo');
    expect(document.querySelector('.tc-pyq-tahta')).toBeNull();
    expect(screen.queryByRole('group', { name: /modu$/ })).toBeNull();
    expect(within(sira).queryByRole('button', { name: /Tam sayfa/ })).toBeNull();
    // Her bakış ve kip tek tıktır; bakış düğmesinin ipucu notunu ve sayısını yazar.
    const dugmeler = (g: string) => within(screen.getByRole('group', { name: g })).getAllByRole('button');
    expect(dugmeler('Bakış').map((x) => x.textContent)).toEqual(['Emirler', 'Siparişler', 'İstasyonlar', 'Makine ve kişi']);
    expect(dugmeler('Bakış').map((x) => /\((\d+)\)$/.exec(x.title)?.[1])).toEqual(['2', '0', '6', '5']);
    expect(dugmeler('Kip').map((x) => x.textContent)).toEqual(['Tablo', 'Kanban', 'Gantt']);
  });

  it('bakış ve kip birlikte seçilir: Gantt kipinde bakış tahtanın satırıdır; seçim saklanır ve yeniden açılışta geri gelir', () => {
    ac();
    bas('Kip', 'Gantt');
    expect(screen.queryByRole('region', { name: 'Plan sırası' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Emirler' })).toBeTruthy();
    bas('Bakış', 'İstasyonlar');
    expect(screen.getByRole('region', { name: 'Tezgâhlar' })).toBeTruthy();
    bas('Kip', 'Kanban');
    const sira = screen.getByRole('region', { name: 'Plan sırası' });
    expect([sira.getAttribute('data-ps-bakis'), sira.getAttribute('data-ps-kip')]).toEqual(['istasyon', 'kanban']);
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) ?? 'null')).toEqual({ bakis: 'istasyon', kip: 'kanban' });
    cleanup();
    ac();
    expect([basili('Bakış'), basili('Kip')]).toEqual([['İstasyonlar'], ['Kanban']]);
    bas('Bakış', 'Siparişler');
    expect(screen.getByRole('region', { name: 'Plan sırası' }).getAttribute('data-ps-bakis')).toBe('siparis');
  });

  it('Tam sayfa Kokpit\'i pencereye yayar; Küçült ve Esc geri döner', () => {
    ac();
    const kok = (): Element | null => document.querySelector('.tc-pyq[data-tam]');
    expect(kok()).toBeNull();
    const tam = (): void => { fireEvent.click(within(digerMenusu()).getByRole('menuitem', { name: /Tam sayfa/ })); };
    expect(screen.queryByRole('button', { name: 'Küçült' })).toBeNull();
    tam();
    expect(kok()).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(kok()).toBeNull();
    tam();
    fireEvent.click(screen.getByRole('button', { name: 'Küçült' }));
    expect(kok()).toBeNull();
  });
});

// 4766: dördüncü bakış; makineye bakan kişi sunucudaki makine atamasından okunur.
describe('Kokpit Makine ve kişi (4766)', () => {
  // Yalnız makine ataması cevaplanır; öteki okumalar öteki testlerdeki gibi sunucusuz kalır.
  const cevapla = (govde: unknown, durum = 200) => vi.spyOn(globalThis, 'fetch').mockImplementation((y) => (String(y instanceof Request ? y.url : y).includes('/makine-kisileri')
    ? Promise.resolve(new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } })) : Promise.reject(new TypeError('sunucu yok'))));

  it('atama yalnız bu bakışta okunur; Kanban, Tablo ve Gantt aynı kuyrukları çizer, seçim saklanır', async () => {
    const kisi = ornekCalisma().D.personel![0]!;
    const cagri = cevapla({ kisiler: [
      { kisiId: kisi.id, makineId: 1, baslayacak: false }, { kisiId: kisi.id, makineId: 2, baslayacak: true },
    ] });
    const okuma = (): number => cagri.mock.calls.filter(([y]) => String(y).includes('/makine-kisileri')).length;
    ac();
    expect(okuma()).toBe(0);
    bas('Bakış', 'Makine ve kişi');
    bas('Kip', 'Kanban');
    expect(okuma()).toBe(1);
    const sutun = (ad: string): HTMLElement => document.querySelector(`.tc-pyq-psb-sutun[aria-label^="${ad}:"]`)!;
    await vi.waitFor(() => { expect(sutun('Örnek CNC Torna 1').textContent).toContain(kisi.ad); });
    expect(sutun('Örnek CNC Torna 2').textContent).not.toContain(kisi.ad);
    expect(JSON.parse(localStorage.getItem(GORUNUM_ANAHTARI) ?? 'null')).toEqual({ bakis: 'kaynak', kip: 'kanban' });
    bas('Kip', 'Tablo');
    expect(screen.getByRole('table', { name: 'Plan sırası: makine ve kişi' })).toBeTruthy();
    bas('Kip', 'Gantt');
    expect(screen.getByRole('table', { name: 'Makine ve kişi' })).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Makine ve kişi' })).getByText('Örnek CNC Torna 2')).toBeTruthy();
    expect(document.querySelector('.tc-pyq-tahta')).toBeNull();
  });

  it('Gantt: planı yazabilen çubuğu taşır, yazamayan yalnız görür', () => {
    cevapla({ kisiler: [] });
    // Örnek işler açılış penceresinden sonradır; bir hafta ileri bakılır.
    const gantt = (): void => { bas('Bakış', 'Makine ve kişi'); bas('Kip', 'Gantt'); fireEvent.click(screen.getByRole('button', { name: 'Hafta' })); };
    const cubuklar = (): boolean[] => [...document.querySelectorAll<HTMLElement>('.tc-pyq-km-cubuk')].map((x) => x.draggable);
    ac();
    gantt();
    expect(cubuklar()).toContain(true);
    expect(screen.getByText(/başka satıra: makinesi ya da kişisi değişir/)).toBeTruthy();
    cleanup();
    ac([PLANLAMA_ISLEMI]);
    gantt();
    expect(cubuklar().length).toBeGreaterThan(0);
    expect(cubuklar()).not.toContain(true);
    expect(screen.getByText(/Planı yalnız yazabilen kişi taşır\./)).toBeTruthy();
  });

  it('atama okunamazsa görünüm açık kalır, okunamadığı yazar', async () => {
    cevapla({ kod: 'YETKI_YOK', mesaj: 'yetki yok' }, 403);
    ac();
    bas('Bakış', 'Makine ve kişi');
    bas('Kip', 'Kanban');
    expect(await screen.findByText(/Makineye kimin baktığı okunamadı\./)).toBeTruthy();
    bas('Kip', 'Gantt');
    expect(screen.getByText(/Makineye kimin baktığı okunamadı\./)).toBeTruthy();
  });
});

describe('gorunumCoz (4662)', () => {
  it('saklı görünümü okur; bozuk ya da bilinmeyen değer ilk görünüme düşer; yeni kayıt yoksa eski Plan sırası tercihi alınır', () => {
    expect(gorunumCoz(JSON.stringify({ bakis: 'siparis', kip: 'gantt' }), null)).toEqual({ bakis: 'siparis', kip: 'gantt' });
    expect(gorunumCoz('{bozuk', null)).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(gorunumCoz(JSON.stringify({ bakis: 'x', kip: 'kanban' }), null)).toEqual({ bakis: 'emir', kip: 'kanban' });
    expect(gorunumCoz(null, null)).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(gorunumCoz(null, JSON.stringify({ bakis: 'istasyon', kip: 'kanban' }))).toEqual({ bakis: 'istasyon', kip: 'kanban' });
    expect(gorunumCoz(JSON.stringify({ bakis: 'siparis', kip: 'tablo' }), JSON.stringify({ bakis: 'istasyon', kip: 'kanban' }))).toEqual({ bakis: 'siparis', kip: 'tablo' });
  });
  it('eski tercih anahtarı açılışta okunur', () => {
    localStorage.setItem(ESKI_SIRA_ANAHTARI, JSON.stringify({ bakis: 'siparis', kip: 'kanban' }));
    ac();
    expect([basili('Bakış'), basili('Kip')]).toEqual([['Siparişler'], ['Kanban']]);
  });
});
