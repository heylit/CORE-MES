import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import type { SatisSiparisleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import type { AkisDegerleri, OlayTuru } from './akislar.ts';
import type { FinansHamVerisi } from './donustur.ts';
import { KayitCekmecesi } from './KayitFormu.tsx';
import { ornekHamVeri } from './ornek-ham-veri.ts';
import { json, sunucuKur, YAZAN } from './test-ortak.tsx';
import { finansiKur } from './veri.ts';

// 260 a, 302 a, FNS-68: iade olayları ve satış formundaki sipariş ve sevk seçimi (eski çerçevenin sınadığı akış, aynı sayılarla).
// Firma, belge, sipariş ve sevk uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FIRMA = 'Deneme Müşteri';
function hamVeri(ek: (h: FinansHamVerisi) => void = () => {}): FinansHamVerisi {
  const h = ornekHamVeri();
  const sablon = h.belgeler[0]!;
  h.firmalar = [{ ...h.firmalar[0]!, id: 7, ad: FIRMA, kod: 'M1', tur: 'ikisi' }];
  h.belgeler = [
    { ...sablon, id: 1, firmaId: 7, belgeNo: 'SF-1', belgeTarihi: '2026-10-01', vade: '2026-11-01', paraBirimi: 'EUR', kur: '35.500000', tutar: '100.00', kdvOrani: '20.00',
      kdvTutari: '20.00', toplam: '120.00', toplamTl: '4260.00', kapanan: '0.00', kalan: '120.00', siparisId: 3 },
    { ...sablon, id: 2, firmaId: 7, yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', belgeNo: null, belgeTarihi: '2026-10-01', vade: '2026-11-01', paraBirimi: 'EUR',
      kur: '35.500000', tutar: '10.00', kdvOrani: '20.00', kdvTutari: '2.00', toplam: '12.00', toplamTl: '426.00', kapanan: '0.00', kalan: '12.00', siparisId: 3, iadeBelgeId: 1 },
  ];
  h.odemeler = []; h.dagitimlar = []; h.mahsuplar = []; h.cekler = [];
  ek(h);
  return h;
}

type FaturaKalani = SatisSiparisleriCevabi['siparisler'][number]['faturaKalani'];
const siparisler = (faturaKalani: FaturaKalani): SatisSiparisleriCevabi => ({
  siparisler: [{ id: 3, no: 'SS-2026-001', durum: 'onayli', siparisTarihi: '2026-09-20', musteriSiparisNo: 'PO-9', faturaKalani }],
});
const SEVKLER = { sevkler: [
  { id: 11, kalemId: null, tarih: '2026-10-08', belgeNo: 'IR-5', durum: 'tamamlandi', adet: '6.0000', malzemeAd: 'ORN Mil', birim: 'adet', iadeYerine: 2 },
  { id: 12, kalemId: null, tarih: '2026-10-09', belgeNo: null, durum: 'planlandi', adet: null, malzemeAd: null, birim: null },
  { id: null, kalemId: 11, tarih: '2026-10-10', belgeNo: null, durum: 'tamamlandi', adet: '4.0000', malzemeAd: 'ORN Flanş', birim: 'kg' },
] };

function ac(ham: FinansHamVerisi, tur: OlayTuru, party = '', faturaKalani: FaturaKalani = null, ek: { liste?: SatisSiparisleriCevabi; ilk?: Partial<AkisDegerleri> } = {}) {
  const istekler = sunucuKur(YAZAN, {
    'GET /finans/satis-siparisleri': () => json(200, ek.liste ?? siparisler(faturaKalani)),
    'GET /finans/satis-sevkleri': () => json(200, SEVKLER),
    'POST /finans/belgeler/ekle': () => json(200, { belge: {} }),
  }, ham);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici>
        <KayitCekmecesi acik tur={tur} ilk={party ? { party, ...ek.ilk } : undefined} finans={finansiKur(ham, '2026-10-15')} kapat={() => {}} sec={() => {}} />
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { istekler, p: screen.getByRole('dialog') };
}
const yazmalar = (istekler: ReturnType<typeof sunucuKur>) => istekler.filter((i) => i.yontem === 'POST');

describe('iade ve sipariş seçimi (260 a)', () => {
  it('"Müşteri iade etti" asıl satış faturasının ters yönünde iade gövdesi gönderir; para birimi, kur ve KDV asıldan gelir', async () => {
    const { istekler, p } = ac(hamVeri(), 'iadesat');
    const asil = within(p).getByLabelText(/İade edilen satış faturası/) as HTMLSelectElement;
    expect(asil.textContent).toContain('SF-1');
    fireEvent.change(asil, { target: { value: '1' } });
    fireEvent.change(within(p).getByLabelText(/İade tutarı/), { target: { value: '40' } });
    fireEvent.change(within(p).getByLabelText(/^Tarih/), { target: { value: '2026-10-10' } });
    fireEvent.click(within(p).getByRole('button', { name: 'İadeyi kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/finans/belgeler/ekle', govde: {
      yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', firmaId: 7, iadeBelgeId: 1, belgeTarihi: '2026-10-10',
      paraBirimi: 'EUR', kur: 35.5, tutar: 40, kdvOrani: 20,
    } });
  });

  it('iade satırı asıl faturayı anar; "Tedarikçiye iade ettim" yalnız alış faturası arar', () => {
    const aciklamalar = finansiKur(hamVeri(), '2026-10-15').motor.durum.tx.map((t) => t.desc);
    expect(aciklamalar).toContain('İade: SF-1 (siparişe bağlı)');
    expect(aciklamalar).toContain('SF-1 (siparişe bağlı)');
    const { p } = ac(hamVeri(), 'iadealis');
    expect(p.textContent).toContain('iade edilecek alış faturası yok');
  });

  it('satış formu firmanın siparişlerini listeler; sevk sipariş seçilmeden kapalıdır; seçilenler gövdeye girer', async () => {
    const { istekler, p } = ac(hamVeri(), 'satis', FIRMA);
    const siparis = within(p).getByLabelText(/Sipariş/) as HTMLSelectElement;
    await waitFor(() => expect(siparis.textContent).toContain('SS-2026-001 · Onaylı'));
    expect(istekler.find((i) => i.yol === '/finans/satis-siparisleri')).toBeTruthy();
    const sevk = within(p).getByLabelText(/Sevk/) as HTMLSelectElement;
    expect(sevk.disabled).toBe(true);
    fireEvent.change(siparis, { target: { value: '3' } });
    await waitFor(() => expect(sevk.textContent).toContain('IR-5'));
    expect(sevk.disabled).toBe(false);
    expect(sevk.textContent).toContain('Planlandı');
    fireEvent.change(sevk, { target: { value: '11' } });
    fireEvent.change(within(p).getByLabelText(/^Tutar/), { target: { value: '100' } });
    fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]!.govde as Record<string, unknown>;
    expect([govde['siparisId'], govde['sevkiyatIsiId'], govde['sevkKalemiId']]).toEqual([3, 11, undefined]);
  });

  it('firmanın depodan aldığı ürün adediyle listelenir; seçilince kalemi gövdeye girer, faturalıysa seçilemez (4720)', async () => {
    const { istekler, p } = ac(hamVeri(), 'satis', FIRMA);
    const siparis = within(p).getByLabelText(/Sipariş/) as HTMLSelectElement;
    await waitFor(() => expect(siparis.textContent).toContain('SS-2026-001'));
    fireEvent.change(siparis, { target: { value: '3' } });
    const sevk = within(p).getByLabelText(/Sevk/) as HTMLSelectElement;
    await waitFor(() => expect(sevk.textContent).toContain('Firma aldı'));
    const secenek = [...sevk.options].find((o) => o.textContent === '10 Eki · 4 kg · ORN Flanş · Firma aldı')!;
    expect(secenek.disabled).toBe(false);
    fireEvent.change(sevk, { target: { value: secenek.value } });
    fireEvent.change(within(p).getByLabelText(/^Tutar/), { target: { value: '100' } });
    fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]!.govde as Record<string, unknown>;
    expect([govde['siparisId'], govde['sevkiyatIsiId'], govde['sevkKalemiId']]).toEqual([3, undefined, 11]);
    cleanup();
    const faturali = ac(hamVeri((h) => { h.belgeler.push({ ...h.belgeler[0]!, id: 3, belgeNo: 'SF-3', sevkKalemiId: 11 }); }), 'satis', FIRMA).p;
    const siparis2 = within(faturali).getByLabelText(/Sipariş/) as HTMLSelectElement;
    await waitFor(() => expect(siparis2.textContent).toContain('SS-2026-001'));
    fireEvent.change(siparis2, { target: { value: '3' } });
    const sevk2 = within(faturali).getByLabelText(/Sevk/) as HTMLSelectElement;
    await waitFor(() => expect(sevk2.textContent).toContain('Firma aldı'));
    expect([...sevk2.options].map((o) => o.disabled)).toEqual([false, false, false, true]);
    expect(sevk2.options[1]!.textContent).toBe('8 Eki · IR-5 · 6 adet · ORN Mil · 2 adet iade yerine · Teslim edildi');
    expect(sevk2.options[3]!.textContent).toBe('10 Eki · 4 kg · ORN Flanş · Firma aldı · Faturalandı (SF-3)');
  });

  describe('4803: KDV iki kez eklenmesin', () => {
    const KALAN = { paraBirimi: 'TRY', kalan: '122.40' };
    async function doldur(faturaKalani: FaturaKalani, tutar: string) {
      const r = ac(hamVeri(), 'satis', FIRMA, faturaKalani);
      const siparis = within(r.p).getByLabelText(/Sipariş/) as HTMLSelectElement;
      await waitFor(() => expect(siparis.textContent).toContain('SS-2026-001'));
      fireEvent.change(siparis, { target: { value: '3' } });
      fireEvent.change(within(r.p).getByLabelText(/^Tutar/), { target: { value: tutar } });
      return r;
    }
    it('alan neyin yazılacağını söyler; siparişin KDV dahil toplamı hariç gibi yazılınca uyarır, kutu işaretlenince uyarı kalkar ve fatura 122,40 olur', async () => {
      const { istekler, p } = await doldur(KALAN, '122.40');
      expect(within(p).getByLabelText(/^Tutar \(KDV hariç\)/)).toBeTruthy();
      const uyari = await within(p).findByText('Siparişi aşıyor');
      expect(uyari.closest('p')!.textContent).toMatch(/146,88.*122,40.*KDV dahilse kutuyu işaretleyin/);
      fireEvent.click(within(p).getByLabelText('Girdiğim tutar KDV dahil'));
      expect(within(p).getByLabelText(/^Tutar \(KDV dahil\)/)).toBeTruthy();
      expect(within(p).queryByText('Siparişi aşıyor')).toBeNull();
      fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]!.govde).toMatchObject({ siparisId: 3, tutar: 102, kdvOrani: 20 });
    });
    it('uyarı kaydı durdurmaz; tutar KDV dahil de kalanı aşıyorsa kutu önerilmez', async () => {
      const { istekler, p } = await doldur(KALAN, '200');
      const uyari = await within(p).findByText('Siparişi aşıyor');
      expect(uyari.closest('p')!.textContent).not.toContain('kutuyu işaretleyin');
      fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]!.govde).toMatchObject({ siparisId: 3, tutar: 200 });
    });
    it('kalana eşit fatura, başka para birimi ve kalanı bilinmeyen siparişte uyarı yok', async () => {
      for (const [kalan, tutar] of [[KALAN, '102'], [{ ...KALAN, paraBirimi: 'EUR' }, '500'], [null, '500']] as const) {
        const { p } = await doldur(kalan, tutar);
        fireEvent.change(within(p).getByLabelText('Para birimi'), { target: { value: 'TRY' } });
        await waitFor(() => expect(within(p).getByText(/KDV hariç .*KDV dahil/)).toBeTruthy());
        expect(within(p).queryByText('Siparişi aşıyor'), tutar).toBeNull();
        cleanup();
      }
    });
    it('tevkifat siparişin kalanından düşülmez: karşılaştırılan KDV dahil tutardır', async () => {
      const { p } = await doldur(KALAN, '110');
      fireEvent.change(within(p).getByLabelText(/^Tevkifat/), { target: { value: '9/10' } });
      // KDV dahil 132,00; tevkifat düşülünce 112,20 kalırdı.
      expect((await within(p).findByText('Siparişi aşıyor')).closest('p')!.textContent).toMatch(/132,00.*122,40/);
    });
    it('4832: tamamı faturalanmış ya da aşılmış siparişe ikinci fatura, para birimi ne olursa olsun uyarır; kayıt durmaz', async () => {
      for (const kalan of [{ paraBirimi: 'TRY', kalan: '0.00' }, { paraBirimi: 'TRY', kalan: '-24.48' }, { paraBirimi: 'EUR', kalan: '0.00' }]) {
        const { istekler, p } = await doldur(kalan, '50');
        const uyari = within(p).getByText('Siparişi aşıyor').closest('p')!;
        expect(uyari.textContent).toBe('Siparişi aşıyor Bu siparişin tamamı daha önce faturalandı.');
        fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
        await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
        cleanup();
      }
    });
  });

  describe('5822: dövizli siparişin faturası', () => {
    const satir = (id: number, paraBirimi: string | null) => ({
      id, no: `SS-2026-00${id}`, durum: 'onayli' as const, siparisTarihi: '2026-09-20', musteriSiparisNo: null, faturaKalani: paraBirimi === null ? null : { paraBirimi, kalan: '1000.00' },
    });
    const liste = { siparisler: [satir(3, 'EUR'), satir(4, 'TRY'), satir(5, null), satir(6, 'CHF')] };
    const kurlu = () => hamVeri((h) => { h.kurlar = [{ ...h.kurlar[0]!, paraBirimi: 'EUR', kur: '48.500000' }]; });
    async function formAc(ilk: Partial<AkisDegerleri> = {}) {
      const r = ac(kurlu(), 'satis', FIRMA, null, { liste, ilk });
      const siparis = within(r.p).getByLabelText(/Sipariş/) as HTMLSelectElement;
      await waitFor(() => expect(siparis.textContent).toContain('SS-2026-003'));
      const sec = (id: string) => fireEvent.change(siparis, { target: { value: id } });
      const pb = () => (within(r.p).getByLabelText('Para birimi') as HTMLSelectElement).value;
      const kur = () => (within(r.p).queryByLabelText(/^Kur \(/) as HTMLInputElement | null)?.value ?? null;
      return { ...r, sec, pb, kur, uyari: () => within(r.p).queryByText('Para birimi farklı')?.closest('p')?.textContent ?? null };
    }
    it('sipariş seçilince para birimi ve kur siparişe uyar; TRY siparişe geçince geri döner; gövdeye siparişinki girer', async () => {
      const { istekler, p, sec, pb, kur, uyari } = await formAc();
      sec('3');
      expect([pb(), kur(), uyari()]).toEqual(['EUR', '48,5', null]);
      sec('4');
      expect([pb(), kur(), uyari()]).toEqual(['TRY', null, null]);
      sec('3');
      sec('5');
      expect([pb(), uyari()], 'para birimi bilinmeyen sipariş formu değiştirmez').toEqual(['EUR', null]);
      sec('3');
      fireEvent.change(within(p).getByLabelText(/^Tutar/), { target: { value: '100' } });
      fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]!.govde).toMatchObject({ siparisId: 3, paraBirimi: 'EUR', kur: 48.5, tutar: 100 });
    });
    it('finansta hesabı ve kuru olmayan para birimi kutuda görünür, kuru elle istenir', async () => {
      const { sec, pb, kur, uyari } = await formAc();
      sec('6');
      expect([pb(), kur(), uyari()]).toEqual(['CHF', '', null]);
    });
    it('kişi para birimini sonradan değiştirirse uyarı çıkar, kayıt durmaz', async () => {
      const { istekler, p, sec, uyari } = await formAc();
      sec('3');
      fireEvent.change(within(p).getByLabelText('Para birimi'), { target: { value: 'TRY' } });
      expect(uyari()).toBe('Para birimi farklı Sipariş EUR, fatura TRY. Alacak TRY olarak yazılır.');
      fireEvent.change(within(p).getByLabelText(/^Tutar/), { target: { value: '100' } });
      fireEvent.click(within(p).getByRole('button', { name: /Satışı kaydet/ }));
      await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
      expect(yazmalar(istekler)[0]!.govde).toMatchObject({ siparisId: 3, paraBirimi: 'TRY' });
    });
    it("Logo'dan gelen formda para birimi Logo'nundur; fark yalnız söylenir", async () => {
      const { sec, pb, uyari } = await formAc({ pb: 'TRY', logo: { toplam: '120.00' } });
      sec('3');
      expect([pb(), uyari()]).toEqual(['TRY', 'Para birimi farklı Sipariş EUR, fatura TRY. Alacak TRY olarak yazılır.']);
    });
  });

  it('iptal edilmemiş satış faturası olan sevk "Faturalandı" yazar ve seçilemez (FNS-68)', async () => {
    const ham = hamVeri((h) => {
      const b = h.belgeler[0]!;
      h.belgeler.push({ ...b, id: 3, belgeNo: 'SF-3', sevkiyatIsiId: 11 }, { ...b, id: 4, belgeNo: 'SF-4', sevkiyatIsiId: 12, durum: 'iptal' });
    });
    const { p } = ac(ham, 'satis', FIRMA);
    const siparis = within(p).getByLabelText(/Sipariş/) as HTMLSelectElement;
    await waitFor(() => expect(siparis.textContent).toContain('SS-2026-001'));
    fireEvent.change(siparis, { target: { value: '3' } });
    const sevk = within(p).getByLabelText(/Sevk/) as HTMLSelectElement;
    await waitFor(() => expect(sevk.textContent).toContain('IR-5'));
    const secenek = (id: string) => sevk.querySelector(`option[value="${id}"]`) as HTMLOptionElement;
    expect([secenek('11').disabled, secenek('11').textContent]).toEqual([true, '8 Eki · IR-5 · 6 adet · ORN Mil · 2 adet iade yerine · Teslim edildi · Faturalandı (SF-3)']);
    expect([secenek('12').disabled, secenek('12').textContent?.includes('Faturalandı')]).toEqual([false, false]);
  });
});
