import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { paCalismaKontrol } from '../motor/atolye/kurallar.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { derle, girdiKur, planOku, plandanBitenler } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { calismaKur, calismaninKayitlari, kayitlar } from '../satis/test-veri.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { BastanKur } from './BastanKur.tsx';
import { engelOzeti, engeller } from './engeller.ts';
import type { HazirlikHaritasi } from './hazirlik.ts';
import { Kokpit } from './index.tsx';
import { GORUNUM_ANAHTARI } from './kokpit-gorunum.ts';
import { cikarilma, durumYazisi, eksikNedeni, modelKur, sorunlular, type KokpitEmri } from './kurallar.ts';
import { ListeDuzeni } from './ListeDuzeni.tsx';
import { PlanSirasi } from './PlanSirasi.tsx';
import { CIKARILAMAZ, DISARIDA_NOTU, cikarilabilirler, cikarmaIletisi, disaridaKalanlar } from './plandan-cikar.ts';
import { sahteTaslak } from './taslak-test-yardim.ts';
import { siraKartlari } from './yerlestirme.ts';
import { eksikPlanlanacaklar, yenidenPlanlanacaklar } from './yol.ts';

// 5388: Kokpit'te emri plandan çıkarma. Örnek çalışma uydurmadır: emir 2'nin 20. adımı sahada sürüyor, emir 3 hiç başlamadı.
saatiSabitle(ornekCalisma);
beforeEach(() => {
  localStorage.setItem('coremes.kokpit-plan-sirasi', 'acik');
  localStorage.setItem(GORUNUM_ANAHTARI, JSON.stringify({ bakis: 'emir', kip: 'tablo' }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); planKurSifirla(); });

type Ops = Record<string, { job: string }>;
const SURUYOR = { '2.20': { m: '3', S: 138.6, A: 10, n: 4 } };
// Motorun çıkardığı emre yazdığı sonuç: yeri yok, nedeni 'cikarildi'.
function calisma(cikan: readonly string[] = [], ek: { oncul?: Record<string, string> } = {}): PlanlamaCalismasi {
  const c = ornekCalisma(), plan = c.plan as unknown as { ops: Ops };
  const fail = Object.keys(plan.ops).filter((id) => cikan.includes(plan.ops[id]!.job) && !(id in SURUYOR));
  const bekleyen = Object.entries(ek.oncul ?? {});
  const yok = new Set([...fail, ...bekleyen.map(([id]) => id)]);
  return {
    ...c, gercek: SURUYOR, w: { ...c.w, ...(cikan.length > 0 ? { cikarilan: Object.fromEntries(cikan.map((id) => [id, 'disarida'])) } : {}) },
    plan: {
      ...c.plan, dataVer: c.dataVer, ops: Object.fromEntries(Object.entries(plan.ops).filter(([id]) => !yok.has(id))), fail: [...yok],
      failNeden: { ...Object.fromEntries(fail.map((id) => [id, { kod: 'cikarildi' }])), ...Object.fromEntries(bekleyen.map(([id, o]) => [id, { kod: 'oncul', oncul: o }])) },
    },
  } as unknown as PlanlamaCalismasi;
}
function kur(c: PlanlamaCalismasi) {
  const p = planOku(c), cx = derle(girdiKur(c, plandanBitenler(c, p))), m = modelKur(c, p, cx, (id) => `ORN-${id}`);
  return { c, p, cx, m, kartlar: siraKartlari(m) };
}
const emirOf = (x: ReturnType<typeof kur>, id: string): KokpitEmri => x.m.emirler.find((e) => e.id === id)!;
const zaman = (t: number): string => `t${String(Math.round(t))}`;

describe('çıkarılan emrin hâli', () => {
  it('başlamamış emir "Plandan çıkarıldı", bir bölümü süren emir "Kalanı çıkarıldı" yazar; ikisi de sorunlu sayılmaz', () => {
    const x = kur(calisma(['2', '3']));
    expect([emirOf(x, '3').cikarildi, emirOf(x, '2').cikarildi]).toEqual(['tam', 'kalan']);
    expect([durumYazisi(emirOf(x, '3')), durumYazisi(emirOf(x, '2'))]).toEqual(['plandan çıkarıldı', 'kalanı çıkarıldı']);
    expect(Object.keys(x.m.isler)).toEqual(['2.20']);
    expect(sorunlular(x.m.emirler).map((e) => e.id)).toEqual([]);
    expect(eksikNedeni(x.p, '3.10')).toContain('emir plandan çıkarıldı');
  });

  it('plan yeniden dizilmeden önce de çıkan adımın eski yeri çizilmez', () => {
    const c = calisma();
    const x = kur({ ...c, w: { ...c.w, cikarilan: { 3: 'disarida' } } } as unknown as PlanlamaCalismasi);
    expect(Object.keys(x.m.isler).filter((id) => id.startsWith('3.'))).toEqual([]);
    expect(emirOf(x, '3').cikarildi).toBe('tam');
  });

  it('siparişin rozeti yalnız eksiği olan emirlerin hepsi çıkarıldıysa çıkarıldı yazar; biri yer bulamadıysa plansız kalır', () => {
    const e = (durum: KokpitEmri['durum'], cikarildi?: 'tam' | 'kalan') => ({ durum, ...(cikarildi ? { cikarildi } : {}) });
    expect(cikarilma([e('plansiz', 'tam')])).toBe('tam');
    expect(cikarilma([e('plansiz', 'tam'), e('iyi')])).toBe('kalan');
    expect(cikarilma([e('plansiz', 'tam'), e('plansiz')])).toBeNull();
    expect(cikarilma([e('iyi')])).toBeNull();
  });

  it('eksikleri yerleştirme çıkarılanı almaz; seçip baştan kurma alır', () => {
    const x = kur(calisma(['2', '3'])), kart = (id: string) => x.kartlar.find((k) => k.emirler.some((e) => e.id === id))!;
    expect(eksikPlanlanacaklar(x.m, kart('2'))).toEqual([]);
    expect(yenidenPlanlanacaklar(x.m, kart('2'))).toEqual(['2']);
    expect(yenidenPlanlanacaklar(x.m, kart('3'))).toEqual(['3']);
  });

  it('çıkarılan adım engel satırı açmaz; onu bekleyen içerideki adım nedeniyle ve yapılacağıyla yazar', () => {
    const yalniz = kur(calisma(['3']));
    expect(engeller(yalniz.p, yalniz.m, yalniz.cx, 1e9, zaman).filter((g) => g.tur !== 'uyari' && g.tur !== 'termin')).toEqual([]);
    const x = kur(calisma(['3'], { oncul: { '2.40': '3.20' } })), g = engeller(x.p, x.m, x.cx, 1e9, zaman);
    const s = g.find((k) => k.tur === 'cikarildi');
    expect(s?.engeller.map((e) => [e.emir, e.neden, e.neYapmali])).toEqual([
      ['2', 'ORN-3 plandan çıkarıldı; bu adım onu bekliyor.', "ORN-3 emrini seçip Yerleştir'e basın ya da bu emri de plandan çıkarın."],
    ]);
    expect(engelOzeti(x.p, g).metin).toContain('toplam 1 adım plana girmedi');
  });

  it('canlıya alma kontrolü çıkarılan varken "bütün işler" yerine "öteki bütün işler" yazar', () => {
    const yazi = (cikan: number) => paCalismaKontrol(true, 0, true, 0, 0, '', 0, cikan).map((k) => k[1]);
    expect(yazi(0)).toContain('Bütün işler yerleşti');
    expect(yazi(1)).toContain('Öteki bütün işler yerleşti');
  });

  it('satış siparişinin kaydı "Plandan çıkarıldı" yazar, "Planda yeri yok" yazmaz', () => {
    const durum = (cikarildi: boolean) => {
      const c = calismaKur([{ id: '7', urun: 'U2', C: null }, { id: '8', urun: 'U2' }]);
      const [k] = calismaninKayitlari({ ...c, w: { ...c.w, ...(cikarildi ? { cikarilan: { 7: 'disarida' } } : {}) } } as unknown as PlanlamaCalismasi);
      return k!.emirler.map((e) => [e.cikarildi, e.durum]);
    };
    expect(kayitlar([{ id: '8', urun: 'U2' }])[0]!.emirler[0]!.cikarildi).toBe(false);
    expect(durum(false)).toEqual([[false, 'Planda yeri yok']]);
    expect(durum(true)).toEqual([[true, 'Plandan çıkarıldı']]);
  });
});

describe('çıkarma sonucu iletisi', () => {
  const cevap = (c: PlanlamaCalismasi, uyari?: string) => ({ calisma: c, taslak: { surum: 1, tabanSurum: 1, satirlar: [{ ...(uyari ? { uyari } : {}) }] } }) as unknown as Parameters<typeof cikarmaIletisi>[1];

  it('çıkarılabilen: içeride olan ve başlamamış adımı kalan emir', () => {
    expect([...cikarilabilirler(calisma(), kur(calisma()).m)].sort()).toEqual(['2', '3']);
    const x = kur(calisma(['3']));
    expect(cikarilabilirler(x.c, x.m).has('3')).toBe(false);
  });

  it('tek emir numarasıyla, birden çoğu sayıyla yazar; başlamış işi kalan emri söyler', () => {
    const once = kur(calisma());
    expect(cikarmaIletisi(once.c, cevap(calisma(['3'])), once.m, null, ['3'])).toBe('ORN-3 plandan çıktı.');
    expect(cikarmaIletisi(once.c, cevap(calisma(['2', '3'])), once.m, null, ['2', '3'])).toBe('2 emir plandan çıktı. Başlamış işi yerinde kaldı: ORN-2.');
  });

  it('sunucunun çıkarmadığı emir çıktı diye sayılmaz; nedeni taslak satırının uyarısından yazılır', () => {
    const once = kur(calisma());
    expect(cikarmaIletisi(once.c, cevap(calisma(['3']), 'ORN-2 kilitli, plandan çıkarılmadı.'), once.m, null, ['2', '3'])).toBe('ORN-3 plandan çıktı. ORN-2 kilitli, plandan çıkarılmadı.');
  });

  it('üst emir çıkınca alt emri sayar; alt emir çıkınca onu bekleyen üst emri yazar', () => {
    const ustlu = (cikan: readonly string[]): PlanlamaCalismasi => { const c = calisma(cikan); return { ...c, D: { ...c.D, siparisler: c.D.siparisler.map((s) => (s.id === '3' ? { ...s, ust: '2' } : s)) } } as unknown as PlanlamaCalismasi; };
    const once = kur(ustlu([]));
    expect(cikarmaIletisi(once.c, cevap(ustlu(['2'])), once.m, null, ['2'])).toBe('ORN-2 plandan çıktı (alt emirleriyle 2 emir). Başlamış işi yerinde kaldı: ORN-2.');
    expect(cikarmaIletisi(once.c, cevap(ustlu(['3'])), once.m, null, ['3'])).toBe('ORN-3 plandan çıktı. Çıkan emri bekleyen adımları yer bulamaz: ORN-2.');
    // Alt emir ayrıca çıkarılmışken üst geri konursa alt dışarıda kalır.
    expect(disaridaKalanlar(cevap(ustlu(['3'])), once.m, ['2'])).toBe('Ayrıca çıkarılmıştı, dışarıda kaldı: ORN-3.');
    expect(disaridaKalanlar(cevap(ustlu([])), once.m, ['2'])).toBeNull();
  });

  it('terminale gönderilmiş işi olan emirde üretimin durmadığını yazar; gönderilmemişte yazmaz', () => {
    const once = kur(calisma()), h = (durum: string) => new Map([[3, { isEmirleri: [{ bitti: false, maddeler: [{ madde: 'yayin', durum }] }] }]]) as unknown as HazirlikHaritasi;
    expect(cikarmaIletisi(once.c, cevap(calisma(['3'])), once.m, h('tamam'), ['3'])).toContain('plandan çıkarmak üretimi durdurmaz');
    expect(cikarmaIletisi(once.c, cevap(calisma(['3'])), once.m, h('eksik'), ['3'])).toBe('ORN-3 plandan çıktı.');
  });
});

describe('Plandan çıkar düğmesi', () => {
  function sirasi(cikar: Parameters<typeof PlanSirasi>[0]['cikar'], secim: readonly string[]) {
    const x = kur(calisma()), secimYaz = vi.fn();
    render(<PlanSirasi c={x.c} m={x.m} kartlar={x.kartlar} suzgecli={false} zaman={zaman} taslak={sahteTaslak(1).t} yazabilir mesgul={false} secim={new Set(secim)} secimYaz={secimYaz} yerlestir={vi.fn()} bastanKur={vi.fn()} bildir={vi.fn()} cikar={cikar} />);
    return { secimYaz, dugme: document.querySelector<HTMLButtonElement>('[data-ps-cikar]') };
  }

  it('Plan sırasında seçimin çıkarılabilen emirlerini verir ve seçimi bırakır', () => {
    const yap = vi.fn(), { secimYaz, dugme } = sirasi({ emirler: new Set(['3']), yap }, ['k:2', 'k:3']);
    fireEvent.click(dugme!);
    expect(yap).toHaveBeenCalledWith(['3']);
    expect(secimYaz).toHaveBeenCalledWith(new Set());
  });

  it('seçimde çıkacak iş yoksa ya da yazma yoksa pasiftir ve nedenini yazar', () => {
    const { dugme } = sirasi({ emirler: new Set(['3']), yap: vi.fn() }, ['k:2']);
    expect([dugme!.disabled, dugme!.title]).toEqual([true, CIKARILAMAZ]);
    cleanup();
    expect(sirasi(null, ['k:3']).dugme!.disabled).toBe(true);
  });

  const liste = (c: PlanlamaCalismasi, acik: string, cikar: Parameters<typeof ListeDuzeni>[0]['cikar']) => {
    const x = kur(c);
    render(<ListeDuzeni m={x.m} p={x.p} kartlar={x.kartlar} acik={acik} ac={vi.fn()} zaman={zaman} mesgul={false} planla={vi.fn()} yenidenPlanla={vi.fn()} hamle={null} surum={4} tahta={<div />} satirBirincil={false} adimSec={vi.fn()} seciliIs={null} cikar={cikar} />);
  };

  it('Liste düzeninde açık siparişin emirlerini verir; çıkarılmış sipariş bunu söyler ve düğme yoktur', () => {
    const yap = vi.fn();
    liste(calisma(), '3', { emirler: new Set(['3']), yap });
    fireEvent.click(document.querySelector('[data-ld-cikar]')!);
    expect(yap).toHaveBeenCalledWith(['3']);
    cleanup();
    liste(calisma(['3']), '3', { emirler: new Set(), yap });
    expect(screen.getByText('Bu sipariş plandan çıkarıldı.')).toBeTruthy();
    expect(document.querySelector('[data-ld-cikar]')).toBeNull();
    cleanup();
    liste(calisma(), '3', null);
    expect(document.querySelector('[data-ld-cikar]')).toBeNull();
  });

  it('Baştan kur penceresi bütün planda dışarıda kalanı, seçimde geri gireni yazar', () => {
    const x = kur(calisma(['3'])), ac = (ilkKapsam: 'tum' | 'secili', ilkSecili: string[]) => {
      render(<BastanKur m={x.m} kartlar={x.kartlar} planYok={false} kilitYetkisi baslamisYetkisi={false} gercek={null} ilkKapsam={ilkKapsam} ilkSecili={ilkSecili} vazgec={vi.fn()} onayla={vi.fn()} />);
      return screen.getByRole('dialog', { name: 'Planı baştan kur' }).textContent;
    };
    expect(ac('tum', [])).toContain('Plandan çıkarılan 1 emir dışarıda kalır.');
    cleanup();
    expect(ac('secili', ['3'])).toContain('Plandan çıkarılan 1 emir plana geri girer.');
  });
});

describe('Kokpit', () => {
  const KOMUT = { degistir: () => false, geriAl: () => true, geriAlinabilir: () => false, geriAdimlari: () => [], geriDon: () => true, yinele: () => true, yinelenebilir: () => false, kaydet: () => Promise.resolve(4) } as unknown as CalismaKomutu;
  function ac(once: PlanlamaCalismasi, sonra: PlanlamaCalismasi, yaz = true, secim = BOS_SECIM) {
    vi.stubGlobal('CSS', { escape: (x: string) => x });
    let satirlar: unknown[] = [];
    const komutlar: unknown[] = [], cevap = () => ({ taslak: satirlar.length === 0 ? null : { surum: 10 + satirlar.length, tabanSurum: 4, satirlar }, calisma: satirlar.length === 0 ? once : sonra, surum: 4 });
    const sonuc = { durum: 'bitti', cevap: { calismaSurumu: 4, dataVer: once.dataVer, baslangic: null, simdi: 0, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: sonra.plan } } };
    vi.spyOn(api, 'get').mockImplementation((yol: string) => Promise.resolve((yol === '/plan/taslagim' ? cevap() : yol.startsWith('/plan/planlama-degerlendirmesi/') ? sonuc : null) as never));
    vi.spyOn(api, 'post').mockImplementation((yol: string, g?: unknown) => {
      if (yol === '/plan/taslagim/komut') { const k = (g as { komut: { tur: string } }).komut; komutlar.push(k); satirlar = [...satirlar, { komut: k, ne: k.tur, t: 1, hata: null }]; }
      return Promise.resolve((yol === '/plan/taslagim/degerlendirme' ? { is: 'ORN-is' } : cevap()) as never);
    });
    render(
      <MemoryRouter><BildirimSaglayici>
        <Kokpit
          depo={{ durum: null, planSurumu: null, senaryolar: null, calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu} calisma={once} komut={yaz ? KOMUT : null} git={vi.fn()} yenile={vi.fn()}
          yetki={yetkiKur([PLANLAMA_ISLEMI, ...(yaz ? ['plan.yaz'] : [])])} olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={secim} sec={vi.fn()}
        />
      </BildirimSaglayici></MemoryRouter>,
    );
    return komutlar;
  }

  it('Plan menüsü çıkarılanı plansız saymaz ve dışarıda kaldığını yazar', async () => {
    ac(calisma(['3']), calisma(['3']));
    const d = await screen.findByRole<HTMLButtonElement>('button', { name: 'Plan' });
    await waitFor(() => { expect(d.disabled).toBe(false); }, { timeout: 4000 });
    fireEvent.click(d);
    const menu = screen.getByRole('menu', { name: 'Plan' }), satir = within(menu).getByRole('menuitem', { name: /Plansızları yerleştir/ });
    expect(menu.querySelector('[data-cikarilan-notu]')?.textContent).toBe(DISARIDA_NOTU(1));
    const plansiz = kur(calisma(['3'])).m.emirler.filter((e) => e.durum === 'plansiz' && e.cikarildi === undefined).length;
    expect(satir.textContent).toContain(`Plansızları yerleştir (${String(plansiz)})`);
  });

  it('seçip Plandan çıkar taslağa tek komut yazar ve sonucu söyler', async () => {
    // Sunucu çıkarmayı bekleyen değişiklik olarak yazar; dizme bitince ileti söylenir.
    const bekleyen = [{ id: 'ORN-b1', ne: 'ORN-3 plandan çıkarıldı', ayrinti: '', t: 1, kim: 'ORN-Planlamaci', isler: ['3'], geri: null }];
    const komutlar = ac(calisma(), { ...calisma(['3']), bekleyen } as unknown as PlanlamaCalismasi);
    const kutu = await waitFor(() => { const x = document.querySelector<HTMLElement>('[data-ps-satir="k:3"] input[type="checkbox"]'); expect(x).toBeTruthy(); return x!; }, { timeout: 4000 });
    fireEvent.click(kutu);
    const d = await waitFor(() => { const x = document.querySelector<HTMLButtonElement>('[data-ps-cikar]')!; expect(x.disabled).toBe(false); return x; }, { timeout: 4000 });
    fireEvent.click(d);
    await waitFor(() => { expect(komutlar).toContainEqual({ tur: 'plandan-cikar', emirler: ['3'] }); });
    expect((await screen.findAllByText(/3 plandan çıktı\. Geri al ile alınır\./, undefined, { timeout: 4000 })).length).toBeGreaterThan(0);
  });

  it('Siparişler görünümünde açık siparişte düğme vardır; planı yazamayan kişide hiçbir yerde yoktur', async () => {
    ac(calisma(), calisma(), false);
    await waitFor(() => { expect(document.querySelector('[data-ps-satir="k:3"]')).toBeTruthy(); }, { timeout: 4000 });
    expect(document.querySelector('[data-ps-cikar]')).toBeNull();
    cleanup();
    localStorage.setItem(GORUNUM_ANAHTARI, JSON.stringify({ bakis: 'siparis', kip: 'gantt' }));
    const siparisler = async (yaz: boolean) => {
      ac(calisma(), calisma(), yaz, { ...BOS_SECIM, siparis: '3' });
      await waitFor(() => { expect(document.querySelector('.tc-pyq-ld-kart[data-acik]')).toBeTruthy(); }, { timeout: 4000 });
      return document.querySelectorAll('[data-ld-cikar]').length;
    };
    expect(await siparisler(true)).toBeGreaterThan(0);
    cleanup();
    expect(await siparisler(false)).toBe(0);
  });
});
