// 4935: bilinmeyen ağırlık ve palet ekranda sıfır gibi görünmez; palet durağa bir kez girilir.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { GunPlaniCevabi, Is, RotaOgesi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { durakYukMetinleri, yukMetni } from './bicim.ts';
import { paletOku } from './DurakPaleti.tsx';
import { tasimaGovdesi } from './hafta-gorunumu.ts';
import { IsFormu, isinGovdesi } from './IsFormu.tsx';
import { aracYukleri, durakPaletiGecerliMi, malVeNo } from './duraklar.ts';
import { SevkiyatPlani } from './SevkiyatPlani.tsx';
import { GUN_PLANI } from './test-verisi.ts';

const TARIH = GUN_PLANI.tarih;
const PLANCI = ['sayfa.sevkiyat', 'sevkiyat.oku', 'sevkiyat.plan-yaz', 'sevkiyat.is-yaz', 'sevkiyat.onayla'];
const MUSTERI = 2, KAMYONET = 1;
const is = (id: number, g: Partial<Is> = {}): Is => ({ ...GUN_PLANI.isler[0]!, id, birakisNoktasiId: MUSTERI, agirlikKilogram: null, paletSayisi: null, durakPaleti: null, belgeNo: null, aciklama: `Örnek kalem ${id}`, surum: id, ...g });
const grup = (toplam: number, kalem: number) => ({ paletSayisi: null, durakPaleti: { grup: 'g', toplam, kalem } });
const b = (isId: number): RotaOgesi => ({ isId, alis: false });
// Harita paketi yok: yük ekranda, sunucuyla ortak kuralla sayılır.
const gun = (isler: Is[], ogeler: RotaOgesi[], g: Partial<GunPlaniCevabi> = {}): GunPlaniCevabi => ({
  ...GUN_PLANI, haritaVar: false, isler, yerlesemeyen: [], bekleyen: isler.filter((i) => !ogeler.some((o) => 'isId' in o && o.isId === i.id)).map((i) => i.id),
  rotalar: GUN_PLANI.rotalar.map((r) => ({ ...r, hesap: null, ogeler: r.aracId === KAMYONET ? ogeler : [] })), ...g,
});
interface Istek { yol: string; govde: unknown }
function ac(planlar: GunPlaniCevabi[], islemler = PLANCI, cevap?: () => Response | Promise<Response>) {
  const yazmalar: Istek[] = [];
  const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (ayar?.method === 'POST') { yazmalar.push({ yol, govde: JSON.parse(String(ayar.body)) }); if (planlar.length > 1) planlar.shift(); return cevap?.() ?? json(yol.startsWith('/sevkiyat/planlar') ? planlar[0] : { isler: [] }); }
    if (yol === '/oturum') return json({ kullanici: { id: 3, ad: 'Deneme Planlayıcı', islemler } });
    if (yol === '/sevkiyat/harita') return json({ harita: null });
    if (yol === `/sevkiyat/planlar/${TARIH}`) return json(planlar[0]);
    return json({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }, 404);
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>
    <MemoryRouter initialEntries={[`/sevkiyat?tarih=${TARIH}`]}><SevkiyatPlani /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yazmalar;
}
const kamyonet = () => screen.findByRole('region', { name: 'Kamyonet 1' });
const paletAlani = async () => within(await kamyonet()).findByRole<HTMLInputElement>('textbox', { name: 'Örnek Müşteri A durağının palet sayısı' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('bilinmeyen yükün yazısı (4935)', () => {
  it('P3: bilinmeyen değer adıyla yazılır, ikisi birden tek ifade olur; sıfır palet sayıdır', () => {
    expect([yukMetni(null, null), yukMetni('120', null), yukMetni(null, 2), yukMetni('20', 0)])
      .toEqual(['yük bilinmiyor', '120 kg · palet bilinmiyor', 'ağırlık bilinmiyor · 2 palet', '20 kg · 0 palet']);
  });
  it('durağın paleti ilk kaleminde bir kez yazılır; kalemi eksikse bilinmiyor olur', () => {
    expect(durakYukMetinleri([is(1, grup(2, 2)), is(2, { ...grup(2, 2), agirlikKilogram: '40' })])).toEqual(['ağırlık bilinmiyor · durakta 2 palet', '40 kg']);
    expect(durakYukMetinleri([is(1, grup(2, 2))])).toEqual(['yük bilinmiyor']);
  });
  it('satır başlığı malı taşır, sipariş ya da emir numarası ayrıntıya iner; kişinin yazdığı açıklama bölünmez', () => {
    const k = { malzemeAd: 'Örnek mil', adet: '4', birim: 'adet', siparisNo: 'ORN-SS-1', emirNo: 'ORN-UE-2' } as TumIsSatiri, kalemler = new Map([[1, [k]]]);
    expect(malVeNo(is(1, { aciklama: null }), kalemler)).toEqual({ mal: 'Örnek mil · 4 adet', no: 'ORN-SS-1' });
    expect(malVeNo(is(1, { aciklama: 'Örnek mil · ORN-UE-2' }), kalemler)).toEqual({ mal: 'Örnek mil', no: 'ORN-UE-2' });
    expect(malVeNo(is(1, { aciklama: 'Kapıda ara' }), kalemler)).toEqual({ mal: 'Kapıda ara', no: '' });
    expect(malVeNo(is(2, { aciklama: null }), kalemler)).toEqual({ mal: 'Kalemsiz iş', no: '' });
  });
  it('palet alanı yalnız 0-100 arası tam sayı okur; boş alan siler', () => {
    expect([paletOku('0'), paletOku(' 12 '), paletOku('100'), paletOku('')]).toEqual([0, 12, 100, null]);
    expect([paletOku('101'), paletOku('1,5'), paletOku('-1'), paletOku('iki')]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it('P15: gün değiştirme ve sabit araç gövdesi boş yükü sıfıra çevirmez', () => {
    expect(tasimaGovdesi(is(1), '2026-10-09')).toMatchObject({ agirlikKilogram: null, paletSayisi: null });
    expect(isinGovdesi(is(1))).toMatchObject({ agirlikKilogram: null, paletSayisi: null });
    expect(isinGovdesi(is(1, { agirlikKilogram: '7.25', paletSayisi: 0 }))).toMatchObject({ agirlikKilogram: 7.25, paletSayisi: 0 });
  });
});

describe('Sevk planında yük (4935)', () => {
  it('P4: bilinmeyen kalem varken toplam "en az" yazar ve o ölçüde çubuk çizilmez; öteki ölçü bilinmiyorsa sayı yazmaz', async () => {
    ac([gun([is(1, { agirlikKilogram: '120', paletSayisi: 1 }), is(2, { birakisNoktasiId: 3, paletSayisi: 1 })], [b(1), b(2)])]);
    const a = await kamyonet();
    expect(within(a).getByText('en az 120 / 1.500 kg · 1 kalemin ağırlığı bilinmiyor')).toBeTruthy();
    expect(within(a).getByText('2/4 palet')).toBeTruthy();
    expect(a.querySelectorAll('meter').length).toBe(1);
    cleanup();
    ac([gun([is(1), is(2, { birakisNoktasiId: 3 })], [b(1), b(2)])]);
    const bos = await kamyonet();
    expect([...bos.querySelectorAll('.tc-sevkiyat-olcer')].map((x) => x.textContent)).toEqual(['ağırlık bilinmiyor', 'palet bilinmiyor']);
    expect(bos.querySelector('meter')).toBeNull();
    expect(bos.textContent).not.toMatch(/\b0 kg|1 palet/);
  });

  it('F8: durak satırının ipucu bilinmeyen varken kesin sayı yazmaz', async () => {
    const rota = GUN_PLANI.rotalar.find((r) => r.hesap !== null)!;
    const hesap = { ...rota.hesap!, duraklar: rota.hesap!.duraklar.map((d) => ({ ...d, yukKilogram: 120, yukPalet: 0, bilinmeyenKilogram: 2, bilinmeyenPalet: 1 })) };
    ac([{ ...GUN_PLANI, rotalar: GUN_PLANI.rotalar.map((r) => (r === rota ? { ...r, hesap } : r)) }]);
    const satir = (await kamyonet()).querySelector('li[data-tur="birak"]')!;
    expect(satir.getAttribute('title')).toBe('Bu duraktan sonra araçta en az 120 kg, palet bilinmiyor');
  });

  it('P16: harita paketi varken çubuk sunucunun saydığı bilinmeyen kalemleri yazar', async () => {
    const rota = GUN_PLANI.rotalar.find((r) => r.hesap !== null)!, hesap = { ...rota.hesap!, enCokKilogram: 120, enCokPalet: 2, bilinmeyenKilogram: 3, bilinmeyenPalet: 1 };
    ac([{ ...GUN_PLANI, rotalar: GUN_PLANI.rotalar.map((r) => (r === rota ? { ...r, hesap } : r)) }]);
    expect([...(await kamyonet()).querySelectorAll('.tc-sevkiyat-olcer')].map((x) => x.textContent))
      .toEqual(['en az 120 / 1.500 kg · 3 kalemin ağırlığı bilinmiyor', 'en az 2 / 4 palet · 1 kalemin paleti bilinmiyor']);
  });

  it('palet yazılırken durakların sırası değişmez; yazım bitince açılır', async () => {
    let bitir!: (r: Response) => void;
    ac([gun([is(1), is(2)], [b(1), b(2)])], PLANCI, () => new Promise<Response>((r) => { bitir = r; }));
    const alan = await paletAlani(), suruklenir = async () => (await kamyonet()).querySelector('li[data-tur="birak"]')!.getAttribute('draggable');
    expect(await suruklenir()).toBe('true');
    fireEvent.change(alan, { target: { value: '2' } }); fireEvent.blur(alan);
    await waitFor(async () => expect(await suruklenir()).toBe('false'));
    bitir(new Response(JSON.stringify({ isler: [] }), { status: 200 }));
    await waitFor(async () => expect(await suruklenir()).toBe('true'));
  });

  it('P7: iki kalemli durakta tek palet alanı vardır; yazılan sayı iki işin sürümüyle bir kez gider ve plan yeniden okunur', async () => {
    const yazmalar = ac([gun([is(1), is(2)], [b(1), b(2)]), gun([is(1, grup(2, 2)), is(2, grup(2, 2))], [b(1), b(2)], { surum: 3 })]);
    const alan = await paletAlani();
    expect(within(await kamyonet()).getAllByRole('textbox')).toHaveLength(1);
    expect(alan.value).toBe('');
    fireEvent.change(alan, { target: { value: '2' } });
    fireEvent.blur(alan);
    await waitFor(async () => expect(within(await kamyonet()).getByText('2/4 palet')).toBeTruthy());
    expect(yazmalar).toEqual([{ yol: '/sevkiyat/isler/durak-paleti', govde: { isler: [{ id: 1, surum: 1 }, { id: 2, surum: 2 }], palet: 2 } }]);
    await waitFor(async () => expect((await paletAlani()).value).toBe('2'));
  });

  it('değişmeyen ve geçersiz sayı gönderilmez; silinen sayı null gider; sunucunun reddi yazılır ve alan eski sayıya döner', async () => {
    const yazmalar = ac([gun([is(1, { paletSayisi: 3 })], [b(1)])], PLANCI, () => new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'İş bu sırada değişti; yeniden açıp deneyin.' }), { status: 409 }));
    const alan = await paletAlani();
    expect(alan.value).toBe('3');
    for (const value of ['4', ' 3 ']) fireEvent.change(alan, { target: { value } });
    fireEvent.blur(alan);
    fireEvent.change(alan, { target: { value: '1,5' } }); fireEvent.blur(alan);
    expect(screen.getByText('0 ile 100 arası tam sayı yazın.')).toBeTruthy();
    expect(yazmalar).toEqual([]);
    fireEvent.change(alan, { target: { value: '' } }); fireEvent.blur(alan);
    expect(await screen.findByText(/İş bu sırada değişti/)).toBeTruthy();
    expect(yazmalar.map((y) => y.govde)).toEqual([{ isler: [{ id: 1, surum: 1 }], palet: null }]);
    await waitFor(() => expect(alan.value).toBe('3'));
  });

  it('P8: girilmiş durağa gelen üçüncü kalem sayılmadı diye yazılır, alan yeniden giriş için boş gelir', async () => {
    ac([gun([is(1, grup(2, 2)), is(2, grup(2, 2)), is(3)], [b(1), b(2), b(3)])]);
    expect((await paletAlani()).value).toBe('');
    expect(within(await kamyonet()).getByText('2 palet girildi, 1 kalem eksik; toplamı yazın')).toBeTruthy();
    expect(within(await kamyonet()).getByText('en az 2 / 4 palet · 1 kalemin paleti bilinmiyor')).toBeTruthy();
  });

  it('P12: al-bırak işi durağın alanına girmez, kendi yükünü yazar', async () => {
    const yazmalar = ac([gun([is(1), is(2, { tur: 'aktarma', alisNoktasiId: 3, paletSayisi: 1 })], [{ isId: 2, alis: true }, b(2), b(1)])]);
    expect(within(await kamyonet()).getAllByText(/ağırlık bilinmiyor · 1 palet/).length).toBe(2);
    const alan = await paletAlani();
    fireEvent.change(alan, { target: { value: '4' } }); fireEvent.blur(alan);
    await waitFor(() => expect(yazmalar.map((y) => y.govde)).toEqual([{ isler: [{ id: 1, surum: 1 }], palet: 4 }]));
  });

  it('plandan açılan formda palet, durağın sayısı geçerliyken kapalı; kalemi ayrılmışken açıktır', async () => {
    for (const [ogeler, kapali] of [[[b(1), b(2)], true], [[b(1)], false]] as const) {
      ac([gun([is(1, grup(2, 2)), is(2, grup(2, 2))], [...ogeler])]);
      fireEvent.change(within(await kamyonet()).getAllByLabelText('Örnek Müşteri A durağı işlemleri')[0]!, { target: { value: 'duzenle' } });
      const pencere = await screen.findByRole('dialog');
      expect(within(pencere).getByLabelText<HTMLInputElement>(/^Palet/).disabled).toBe(kapali);
      cleanup();
    }
  });

  it('yazma yetkisi olmayana alan çıkmaz, sayı yazıyla görünür', async () => {
    ac([gun([is(1, grup(2, 2)), is(2, grup(2, 2))], [b(1), b(2)])], ['sayfa.sevkiyat', 'sevkiyat.oku']);
    const a = await kamyonet();
    expect(within(a).queryByRole('textbox')).toBeNull();
    expect(within(a).getAllByText(/durakta 2 palet/)).toHaveLength(1);
  });

  it('P18: yükü bilinmeyen kalem varken onay penceresi bunu yazar ve onayı engellemez; hepsi biliniyorsa pencere açılmaz', async () => {
    let yazmalar = ac([gun([is(1), is(2, { agirlikKilogram: '10', paletSayisi: 1, birakisNoktasiId: 3 })], [b(1), b(2)], { haritaVar: true })]);
    expect(await screen.findByText(/Bütün işler araçta; 1 kalemin yükü bilinmiyor/)).toBeTruthy();
    expect(screen.queryByText(/kurallara uygun/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Planı onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Plan onaylansın mı?' });
    expect(within(pencere).getByText('1 kalemin yükü bilinmiyor, kapasite tam denetlenmedi.')).toBeTruthy();
    expect(within(pencere).queryByText(/hiçbir araca yerleşmedi/)).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yine de onayla' }));
    await waitFor(() => expect(yazmalar.map((y) => y.yol)).toEqual([`/sevkiyat/planlar/${TARIH}/onayla`]));
    cleanup();
    yazmalar = ac([gun([is(1, { agirlikKilogram: '10', paletSayisi: 1 })], [b(1)])]);
    fireEvent.click(await screen.findByRole('button', { name: 'Planı onayla' }));
    await waitFor(() => expect(yazmalar).toHaveLength(1));
  });

  it('paleti yazıp hemen onaya basınca dokunuş boşa gitmez: pencere açılır, onay sayı yazılınca verilir', async () => {
    let birak: (r: Response) => void = () => undefined;
    const bitince = new Promise<Response>((r) => { birak = r; });
    const tam = { agirlikKilogram: '10', paletSayisi: 1 };
    const yazilmis = gun([is(1, { ...tam, paletSayisi: 2 })], [b(1)], { surum: 9 }), cevaplar = [bitince];
    // Onayın cevabı ayrıdır: aynı cevap ikinci kez okunamaz, istek yinelenir ve sonraki teste sızar.
    const yazmalar = ac([gun([is(1, tam)], [b(1)]), yazilmis], PLANCI, () => cevaplar.shift() ?? new Response(JSON.stringify(yazilmis), { status: 200 }));
    const alan = await paletAlani();
    fireEvent.change(alan, { target: { value: '2' } }); fireEvent.blur(alan);
    expect(await waitFor(() => { expect(alan.disabled).toBe(true); return screen.getByRole<HTMLButtonElement>('button', { name: 'Planı onayla' }).disabled; })).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Planı onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Plan onaylansın mı?' }), onayla = () => within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Onayla' });
    expect(within(pencere).getByText('Palet sayısı yazılıyor.')).toBeTruthy();
    expect(onayla().disabled).toBe(true);
    expect(yazmalar).toHaveLength(1);
    birak(new Response(JSON.stringify({ isler: [] }), { status: 200 }));
    expect(await within(pencere).findByText(/^Onaylanan araçlar kilitlenir/)).toBeTruthy();
    fireEvent.click(onayla());
    await waitFor(() => expect(yazmalar.map((y) => [y.yol, (y.govde as { surum?: number }).surum])).toEqual([['/sevkiyat/isler/durak-paleti', undefined], [`/sevkiyat/planlar/${TARIH}/onayla`, 9]]));
    expect(await screen.findByText(/^Araçlar onaylandı; tahmini/)).toBeTruthy();
  });

  it('P6: otomatik dağıtımın iletisi kaç kalemin yükünün bilinmediğini söyler', async () => {
    const yerlesen = gun([is(1), is(2, { birakisNoktasiId: 3 })], [b(1), b(2)], { haritaVar: true });
    ac([gun([is(1), is(2, { birakisNoktasiId: 3 })], [], { haritaVar: true })], PLANCI, () => new Response(JSON.stringify(yerlesen), { status: 200 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Otomatik dağıt' }));
    expect(await screen.findByText(/Otomatik dağıtıldı.*2 kalemin yükü bilinmiyor, kapasite tam denetlenmedi/)).toBeTruthy();
  });

  it('havuzda ve elle kapatılanlarda bilinmeyen yük adıyla yazılır', async () => {
    ac([gun([is(1), is(2, { agirlikKilogram: '40' }), is(3, { durum: 'tamamlandi' })], [], { bekleyen: [1, 2] })]);
    const havuz = await screen.findByRole('region', { name: 'Sevkiyat havuzu' });
    expect([...havuz.querySelectorAll('.tc-sevkiyat-durak-adi em')].map((x) => x.textContent)).toEqual(['gidecek · yük bilinmiyor · pencere 09:00–12:00', 'gidecek · 40 kg · palet bilinmiyor · pencere 09:00–12:00', 'gidecek · yük bilinmiyor']);
  });
});

describe('iş formunda yük (4935)', () => {
  const form = (i: Is | null, gecerli = false) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kullanici: null }), { status: 200 })));
    render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><IsFormu is={i} durakPaletiGecerli={gecerli} tarih={TARIH} noktalar={GUN_PLANI.noktalar} araclar={GUN_PLANI.araclar} kapat={() => undefined} /></BildirimSaglayici></QueryClientProvider>);
    return [screen.getByLabelText<HTMLInputElement>(/^Ağırlık/), screen.getByLabelText<HTMLInputElement>(/^Palet/)] as const;
  };
  it('P2, P14: yeni işte iki alan boş açılır; durakta girilmiş palet formda kapalıdır ve nerede değişeceği yazar', () => {
    expect(form(null).map((x) => [x.value, x.disabled])).toEqual([['', false], ['', false]]);
    cleanup();
    expect(form(is(1, { ...grup(3, 2), agirlikKilogram: '40' }), true).map((x) => [x.value, x.disabled])).toEqual([['40', false], ['Durakta girildi', true]]);
    expect(screen.getByText('2 kalem için 3 palet; durakta değişir')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^İş türü/), { target: { value: 'aktarma' } });
    const alan = screen.getByLabelText<HTMLInputElement>(/^Palet/);
    expect([alan.value, alan.disabled]).toEqual(['', false]);
  });
  it('R13: kalemi ayrılmış durağın işi kendi sayısını alır; geçerlilik kayıtlı plandan okunur', () => {
    expect(form(is(1, grup(3, 2))).map((x) => [x.value, x.disabled])).toEqual([['', false], ['', false]]);
    const x = is(1, grup(3, 2)), y = is(2, grup(3, 2)), isler = new Map([[1, x], [2, y]]);
    const gecerli = (ogeler: RotaOgesi[]) => durakPaletiGecerliMi(x, aracYukleri(gun([x, y], ogeler), isler));
    expect([gecerli([b(1), b(2)]), gecerli([b(1)]), gecerli([])]).toEqual([true, false, false]);
    expect(durakPaletiGecerliMi(is(1), aracYukleri(gun([x, y], [b(1), b(2)]), isler))).toBe(false);
  });
});
