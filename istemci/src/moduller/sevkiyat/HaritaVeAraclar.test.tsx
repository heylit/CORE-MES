import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { AracaVerGovdesi, GunPlaniCevabi, KaydetGovdesi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracaVerilmez, aracBekler, aracOzeti, aracYukKisa, haritaKatmani, paketteki, verilecekGun } from './arac-paneli.ts';
import { bugun, gunKaydir } from './bicim.ts';
import { SevkiyatIsleri } from './SevkiyatIsleri.tsx';
import { fazlaSevkSorusu, GUN_PLANI, isSatiri as satir } from './test-verisi.ts';

const BUGUN = bugun(), YARIN = gunKaydir(BUGUN, 1);
const PLANCI: Kullanici = { id: 3, ad: 'Deneme Planlayıcı', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.plan-yaz', 'sevkiyat.is-yaz', 'sevkiyat.onayla'] };
const OKUYUCU: Kullanici = { id: 4, ad: 'Deneme Okuyucu', islemler: ['sayfa.sevkiyat', 'sevkiyat.oku'] };
const PLAN = { ...GUN_PLANI, tarih: BUGUN } satisfies GunPlaniCevabi;
const YER = { noktaId: 3, ad: 'Örnek Fason B', adres: null };
const is = (id: number, tarih = BUGUN) => ({ id, tarih, durum: 'planlandi' as const, tetiklendi: null });
const KAMYONET = { id: 1, ad: 'Kamyonet 1', plaka: null, sira: 3, onayli: false, sofor: null, yolaCikis: null, seferNo: 1 };
const HAZIR = satir({ anahtar: 'urun:11', kaynak: 'urun', yon: 'gidis', asama: 'hazir', durum: 'hazir', uretimEmriId: 11, emirNo: 'DENEME-UE-11', istenenTarih: BUGUN, yer: YER, kilogram: '400' });
const BEKLEYEN = satir({ anahtar: 'kalem:51', kalemId: 51, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', durum: 'arac-bekliyor', emirNo: 'DENEME-UE-51', tasima: 'biz', yer: YER, is: { ...is(4), durum: 'havuzda' } });
const ARACTA = satir({ anahtar: 'kalem:41', kalemId: 41, kaynak: 'urun', yon: 'gidis', asama: 'planlandi', durum: 'aracta', emirNo: 'DENEME-UE-41', tasima: 'biz', is: is(1), arac: KAMYONET, kilogram: '200', yer: { ...YER, noktaId: 2, ad: 'Örnek Müşteri A' } });
const DONUS = satir({ anahtar: 'kalem:42', kalemId: 42, kaynak: 'fason-donus', yon: 'gelis', asama: 'planlandi', durum: 'aracta', emirNo: 'DENEME-UE-42', tasima: 'biz', is: is(3), arac: { ...KAMYONET, sira: 1 }, yer: YER });
const HAZIR_DEGIL = satir({ anahtar: 'urun:12', kaynak: 'urun', yon: 'gidis', asama: 'bekliyor', durum: 'hazir-degil', emirNo: 'DENEME-UE-12', istenenTarih: BUGUN, yer: YER });

interface Istek { yontem: string; yol: string; govde: unknown }
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function ac(satirlar: SevkiyatIsi[], { kullanici = PLANCI, plan = PLAN, yaz = () => json(200, { ...plan, yerlesemeyen: [] }) }: { kullanici?: Kullanici; plan?: GunPlaniCevabi; yaz?: (i: Istek) => Response } = {}) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const istek = { yontem: ayar?.method ?? 'GET', yol: adres.replace('/api', ''), govde: ayar?.body ? JSON.parse(String(ayar.body)) : undefined };
    istekler.push(istek);
    if (istek.yontem === 'POST') return yaz(istek);
    if (istek.yol === '/oturum') return json(200, { kullanici });
    if (istek.yol === '/sevkiyat/harita') return json(200, { harita: null });
    if (istek.yol.startsWith('/sevkiyat/isler-tablosu?')) return json(200, { satirlar });
    if (istek.yol.startsWith('/sevkiyat/planlar/')) return json(200, { ...plan, tarih: istek.yol.split('/')[3] });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter initialEntries={['/sevkiyat/tum-isler']}><SevkiyatIsleri /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
const yazmalar = (l: Istek[]) => l.filter((i) => i.yontem === 'POST');
const panel = () => screen.findByRole('region', { name: 'Harita ve araçlar' });
const tablo = () => screen.findByRole('table', { name: 'Sevkiyat işleri' });
const sat = async (no: string) => (await within(await tablo()).findByText(no)).closest('tr')!;
const gorunenler = async () => [...(await tablo()).textContent.matchAll(/DENEME-UE-\d+/g)].map((m) => m[0]);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Araç bölümünün hesapları', () => {
  it('araca verilemeyen iş nedenini söyler; verilebilen null döner', () => {
    const neden = (r: SevkiyatIsi, isYaz = true) => aracaVerilmez(r, isYaz);
    expect([HAZIR, BEKLEYEN, ARACTA].map((r) => neden(r))).toEqual([null, null, null]);
    expect(neden(HAZIR, false)).toBe('Önce sevke gönderilir');
    expect(neden(BEKLEYEN, false)).toBeNull();
    expect(neden(HAZIR_DEGIL)).toBe('Henüz hazır değil');
    expect(neden({ ...HAZIR, yer: null })).toMatch(/Haritada yeri yok/);
    expect(neden({ ...BEKLEYEN, tasima: 'firma' })).toBe('Firma taşıyor');
    expect(neden({ ...ARACTA, is: { ...is(1), durum: 'yolda' } })).toBe('Aracı onaylı');
    expect(neden({ ...ARACTA, asama: 'tamamlandi', durum: 'tamamlandi' })).toBe('Tamamlanmış');
  });
  it('araç bekleyen yalnız araçsız ve verilebilir iştir', () => {
    expect([HAZIR, BEKLEYEN, ARACTA, HAZIR_DEGIL].map((r) => aracBekler(r, true))).toEqual([true, true, false, false]);
  });
  it('aracın durağı durak listesindeki gibi sayılır; yük aracın en dolu anıdır', () => {
    expect(aracOzeti(PLAN, 1)).toMatchObject({ is: 3, durak: 3, kilogram: 600, bilinmeyen: 0, asiyor: false });
    expect(aracOzeti({ ...PLAN, araclar: PLAN.araclar.map((a) => ({ ...a, kapasiteKilogram: '500' })) }, 1).asiyor).toBe(true);
    expect(aracOzeti(PLAN, 2)).toMatchObject({ is: 0, durak: 0 });
  });
  it('kartın yükü: bir kısmı bilinmiyorsa "en az", hiç bilinmiyorsa kapasite yazmaz', () => {
    const o = aracOzeti(PLAN, 1);
    expect([aracYukKisa(o, '1500'), aracYukKisa({ ...o, bilinmeyen: 1 }, '1500'), aracYukKisa({ ...o, kilogram: 0, bilinmeyen: 3 }, '1500')]).toEqual(['600 / 1.500 kg', 'en az 600 / 1.500 kg', 'yük bilinmiyor']);
  });
  it('harita: araçtaki yer durak sırasını, araçsız yer iş sayısını yazar; yön oku karışık yerde yoktur, firma taşıyan çizilmez', () => {
    const k = haritaKatmani([HAZIR, BEKLEYEN, ARACTA, DONUS, { ...HAZIR, anahtar: 'x', tasima: 'firma', yer: { ...YER, noktaId: 4 } }], PLAN, { aracId: null, noktaId: null });
    expect(k.isaretler.map((i) => [i.anahtar, i.etiket, i.bos, i.ok])).toEqual([['3|0', '2', true, '↓'], ['2|1', '3', false, '↓'], ['3|1', '1', false, '↑']]);
    expect(haritaKatmani([HAZIR, { ...BEKLEYEN, yon: 'gelis' }], PLAN, { aracId: null, noktaId: null }).isaretler[0]!.ok).toBeUndefined();
    const secili = haritaKatmani([HAZIR, ARACTA], PLAN, { aracId: 1, noktaId: null });
    expect(secili.isaretler.map((i) => i.soluk)).toEqual([true, false]);
    expect(secili.cizgiler.map((c) => c.soluk)).toEqual([false]);
  });
  it('başka gün araçta olan iş bu günün aracına yazılmaz', () => {
    expect(haritaKatmani([{ ...ARACTA, is: is(1, YARIN) }], PLAN, { aracId: null, noktaId: null }).isaretler[0]).toMatchObject({ anahtar: '2|0', bos: true });
  });
  it('pencere ileri günün aracındaki işi o günde açar; bekleyen iş seçili günde kalır', () => {
    expect(verilecekGun([ARACTA, { ...ARACTA, is: is(1, YARIN) }], BUGUN)).toBe(YARIN);
    expect(verilecekGun([{ ...BEKLEYEN, is: { ...is(4, YARIN), durum: 'havuzda' } }, { ...ARACTA, is: is(1, gunKaydir(BUGUN, -1)) }], BUGUN)).toBe(BUGUN);
  });
  it('paketin dışındaki yer sığdırmaya girmez', () => {
    expect(paketteki([[32.7, 39.9], [29, 41]], [32, 39, 33, 40.5])).toEqual([[32.7, 39.9]]);
    expect(paketteki([[32.7, 39.9]], undefined)).toEqual([]);
  });
});

describe('Harita ve araçlar', () => {
  it('araç kartı durak, km, dönüş ve yükü yazar; araca basınca durakları açılır, tablo o aracın işlerine iner', async () => {
    ac([HAZIR, ARACTA, DONUS]);
    const p = await panel();
    const kart = await within(p).findByRole('button', { name: /Kamyonet 1/ });
    expect(kart.textContent).toMatch(/Taslak.*3 durak · 35,2 km · dönüş 12:30 · 600 \/ 1\.500 kg/);
    expect(within(p).getByRole('button', { name: 'Kamyon 1' }).closest('.tc-si-bos')!.textContent).toMatch(/^Boş:/);
    expect(p.textContent).toContain('1 iş araç bekliyor');
    fireEvent.click(kart);
    expect(await within(p).findByRole('region', { name: 'Kamyonet 1' })).toBeTruthy();
    expect(screen.getByText('Kamyonet 1', { selector: '.tc-si-yalniz b' })).toBeTruthy();
    expect(new Set(await gorunenler())).toEqual(new Set(['DENEME-UE-41', 'DENEME-UE-42']));
    fireEvent.click(screen.getByRole('button', { name: 'Bütün işler' }));
    expect(await gorunenler()).toContain('DENEME-UE-11');
  });

  it('boş araç tek satırda durur, basınca kendi kutusunda açılır', async () => {
    ac([HAZIR, ARACTA]);
    const p = await panel();
    fireEvent.click(await within(p).findByRole('button', { name: 'Kamyon 1' }));
    expect(await within(p).findByRole('region', { name: 'Kamyon 1' })).toBeTruthy();
    expect(p.querySelector('.tc-si-bos')).toBeNull();
  });

  it('boş araç (dönen aracın yeni seferi) açıkken tablo bütün işleri ve "Araca ver"i gösterir, kart yolu söyler', async () => {
    ac([HAZIR, BEKLEYEN, { ...ARACTA, asama: 'tamamlandi', durum: 'tamamlandi', arac: { ...KAMYONET, onayli: true, yolaCikis: '2026-10-08T07:42:00.000Z' } }],
      { plan: { ...PLAN, rotalar: PLAN.rotalar.map((r) => (r.aracId === 1 ? { ...r, seferNo: 2, ogeler: [] } : r)) } });
    fireEvent.click(await within(await panel()).findByRole('button', { name: /Kamyonet 1/ }));
    expect((await screen.findByRole('region', { name: 'Kamyonet 1' })).textContent).toContain('Aşağıdaki işlerde “Araca ver”e basın.');
    expect(document.querySelector('.tc-si-yalniz')).toBeNull();
    expect(within(await sat('DENEME-UE-51')).getByRole('button', { name: 'Araca ver' })).toBeTruthy();
    expect(await gorunenler()).toContain('DENEME-UE-41');
  });

  it('onayı durdurmayan uyarı engel rengiyle yazılmaz', async () => {
    const uyarili = (uygun: boolean): GunPlaniCevabi => ({ ...PLAN, rotalar: PLAN.rotalar.map((r) => (r.aracId === 1 ? { ...r, hesap: { ...r.hesap!, uyarilar: ['Deneme uyarısı'], kurallaraUygun: uygun } } : r)) });
    for (const [uygun, ton] of [[true, 'uyari'], [false, null]] as const) {
      ac([HAZIR], { plan: uyarili(uygun) });
      fireEvent.click(await within(await panel()).findByRole('button', { name: /Kamyonet 1/ }));
      expect((await screen.findByText('Deneme uyarısı')).getAttribute('data-ton')).toBe(ton);
      cleanup();
    }
  });

  it('Yarın çipinde yarının araçları gelir', async () => {
    const istekler = ac([HAZIR]);
    await panel();
    fireEvent.click(screen.getByRole('button', { name: /^Yarın/ }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === `/sevkiyat/planlar/${YARIN}`)).toBe(true); });
    expect(await screen.findByText('Yarının araçları')).toBeTruthy();
  });

  it('"Araçlara dağıt" araç bekleyenleri tek istekte gönderir; yerleşemeyen nedeniyle yazar', async () => {
    const istekler = ac([HAZIR, BEKLEYEN, ARACTA, HAZIR_DEGIL], { yaz: () => json(200, PLAN) });
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Araçlara dağıt' }));
    expect(await screen.findByText(/1 iş araçlara dağıtıldı\. 1 iş yerleşemedi \(Hiçbir aracın kapasitesi yetmiyor\)/)).toBeTruthy();
    expect(yazmalar(istekler).map((i) => [i.yol, i.govde])).toEqual([[`/sevkiyat/planlar/${BUGUN}/araca-ver`, { anahtarlar: ['urun:11'], isIdleri: [4], aracId: null, amac: 'sure', surum: 2 } satisfies AracaVerGovdesi]]);
  });

  it('"Hepsi"nde de yalnız günü gelen iş sayılır ve dağıtılır; ileri günün havuz işi elle verilir', async () => {
    const ILERI = { ...BEKLEYEN, anahtar: 'kalem:52', kalemId: 52, emirNo: 'DENEME-UE-52', is: { ...is(5, gunKaydir(BUGUN, 20)), durum: 'havuzda' as const } };
    const istekler = ac([BEKLEYEN, ILERI]);
    fireEvent.click(await screen.findByRole('button', { name: /^Hepsi/ }));
    await sat('DENEME-UE-52');
    const p = await panel();
    expect(p.textContent).toContain('1 iş araç bekliyor');
    fireEvent.click(within(p).getByRole('button', { name: 'Araçlara dağıt' }));
    await waitFor(() => { expect(yazmalar(istekler).map((i) => (i.govde as AracaVerGovdesi).isIdleri)).toEqual([[4]]); });
    expect(within(await sat('DENEME-UE-52')).getByRole('button', { name: 'Araca ver' })).toBeTruthy();
  });

  it('harita paketi yokken dağıtma kapalıdır, satırdan araca verilir', async () => {
    const istekler = ac([HAZIR], { plan: { ...PLAN, haritaVar: false } });
    expect((await within(await panel()).findByRole<HTMLButtonElement>('button', { name: 'Araçlara dağıt' })).disabled).toBe(true);
    fireEvent.click(within(await sat('DENEME-UE-11')).getByRole('button', { name: 'Araca ver' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Kamyon 1/ }));
    await waitFor(() => { expect(yazmalar(istekler)).toHaveLength(1); });
  });

  it('dağıtma kapalıysa nedeni yazar: fabrika konumu yoksa harita paketi suçlanmaz', async () => {
    ac([HAZIR], { plan: { ...PLAN, haritaVar: false, fabrika: null } });
    expect((await panel()).textContent).toMatch(/Fabrikanın konumu girilmemiş: saat, km ve dağıtma kapalı/);
    expect((await panel()).textContent).not.toContain('Harita paketi yüklü değil');
  });

  it('onaylı günde dağıtma ve onay yoktur, onay kaldırılır', async () => {
    const istekler = ac([BEKLEYEN, ARACTA], { plan: { ...PLAN, onaylandi: '2026-10-08T08:00:00+03:00' } });
    const p = await panel();
    const kaldir = await within(p).findByRole('button', { name: 'Onayı kaldır' });
    expect([within(p).queryByRole('button', { name: 'Araçlara dağıt' }), within(p).queryByRole('button', { name: 'Hepsini onayla' })]).toEqual([null, null]);
    fireEvent.click(kaldir);
    await waitFor(() => { expect(yazmalar(istekler).map((i) => i.yol)).toEqual([`/sevkiyat/planlar/${BUGUN}/onayi-kaldir`]); });
  });

  it('onaydan önce araç bekleyen iş sayısı sorulur', async () => {
    const istekler = ac([BEKLEYEN, ARACTA]);
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Hepsini onayla' }));
    const soru = await screen.findByRole('dialog');
    expect(soru.textContent).toContain('1 iş araç bekliyor');
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.click(within(soru).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => { expect(yazmalar(istekler).map((i) => [i.yol, i.govde])).toEqual([[`/sevkiyat/planlar/${BUGUN}/onayla`, { surum: 2 }]]); });
  });

  it('yetkisi olmayan araçları görür, düğme görmez', async () => {
    ac([HAZIR, BEKLEYEN, ARACTA], { kullanici: OKUYUCU });
    await within(await panel()).findByRole('button', { name: /Kamyonet 1/ });
    await sat('DENEME-UE-11');
    expect(screen.queryAllByRole('button', { name: /^(Araca ver|Araçlara dağıt|Hepsini onayla|Araçtan al)$/ })).toEqual([]);
  });
});

describe('Araca ver', () => {
  it('tek iş: araç aşımı yazar, basınca o araca verilir ve pencere kapanır', async () => {
    const istekler = ac([{ ...HAZIR, kilogram: '1200' }]);
    fireEvent.click(within(await sat('DENEME-UE-11')).getByRole('button', { name: 'Araca ver' }));
    const pencere = await screen.findByRole('dialog');
    const kamyonet = await within(pencere).findByRole('button', { name: /Kamyonet 1/ });
    expect(kamyonet.textContent).toContain('Bu işlerle 1.800 / 1.500 kg');
    expect(within(pencere).getByRole('button', { name: /Kamyon 1/ }).textContent).not.toContain('Bu işlerle');
    expect(within(pencere).queryByRole('button', { name: /Araçlara dağıt/ })).toBeNull();
    fireEvent.click(kamyonet);
    expect(await screen.findByText('1 iş Kamyonet 1 aracına verildi.')).toBeTruthy();
    expect(yazmalar(istekler)[0]!.govde).toEqual({ anahtarlar: ['urun:11'], isIdleri: [], aracId: 1, amac: 'sure', surum: 2 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('gün seçilince o günün araçlarına verilir', async () => {
    const istekler = ac([BEKLEYEN]);
    fireEvent.click(within(await sat('DENEME-UE-51')).getByRole('button', { name: 'Araca ver' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yarın' }));
    fireEvent.click(await within(pencere).findByRole('button', { name: /Kamyonet 1/ }));
    await waitFor(() => { expect(yazmalar(istekler).map((i) => i.yol)).toEqual([`/sevkiyat/planlar/${YARIN}/araca-ver`]); });
  });

  it('toplu: verilemeyen nedeniyle yazar ve gönderilmez', async () => {
    const istekler = ac([HAZIR, BEKLEYEN, HAZIR_DEGIL]);
    for (const no of ['DENEME-UE-11', 'DENEME-UE-51', 'DENEME-UE-12']) fireEvent.click(within(await sat(no)).getByRole('checkbox'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Araca ver' }).find((b) => b.closest('table') === null)!);
    const pencere = await screen.findByRole('dialog', { name: '2 işi araca ver' });
    expect(pencere.textContent).toMatch(/1 iş verilmeyecek.*DENEME-UE-12: Henüz hazır değil/);
    fireEvent.click(await within(pencere).findByRole('button', { name: /Araçlara dağıt/ }));
    await waitFor(() => { expect(yazmalar(istekler)[0]?.govde).toMatchObject({ anahtarlar: ['urun:11'], isIdleri: [4], aracId: null }); });
  });

  it('siparişten fazla iş önce sorulur; vazgeçilirse pencere açık kalır', async () => {
    const istekler = ac([HAZIR], { yaz: () => json(409, fazlaSevkSorusu({})) });
    fireEvent.click(within(await sat('DENEME-UE-11')).getByRole('button', { name: 'Araca ver' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Kamyonet 1/ }));
    const soru = (await screen.findByText(/ORN-SIP-1/)).closest<HTMLElement>('[role="dialog"]')!;
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('dialog', { name: /araca ver$/ })).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
  });

  it('"Araçtan al" planın son hâlinden yalnız o işi çıkarır', async () => {
    const istekler = ac([ARACTA]);
    fireEvent.click(within(await sat('DENEME-UE-41')).getByRole('button', { name: 'Araçtan al' }));
    await waitFor(() => { expect(yazmalar(istekler)).toHaveLength(1); });
    const govde = yazmalar(istekler)[0]!.govde as KaydetGovdesi;
    expect(yazmalar(istekler)[0]!.yol).toBe(`/sevkiyat/planlar/${BUGUN}/kaydet`);
    expect([govde.surum, govde.rotalar.find((r) => r.aracId === 1)!.ogeler]).toEqual([2, [{ isId: 3, alis: true }, { isId: 2, alis: true }, { isId: 3, alis: false }]]);
  });
});
