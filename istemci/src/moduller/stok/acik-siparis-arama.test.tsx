import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { acikSiparisAra } from './acik-siparis-arama.ts';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

// Mal kabulde tek arama kutusu açık sipariş satırını malzeme, tedarikçi, üretim emri ve emrin projesiyle bulur; dördü tabloda
// ayrı sütundur. Fason hizmeti hizmet satırıdır ve aynı listede aranır. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const satir = (id: number, x: Partial<AcikSiparisSatiri>): AcikSiparisSatiri => ({
  id, siparisNo: `SA-${id}`, talepNo: `ST-${id}`, tedarikciAdi: 'Deneme Tedarik', malzemeId: id, malzemeTur: null, kalemAdi: `Deneme kalem ${id}`,
  miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: null, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null, ...x,
});
const SATIRLAR = [
  satir(1, { kalemAdi: 'Çelik mil Ø20', tedarikciAdi: 'Deneme Çelik', uretimEmriId: 7, emirNo: 'UE-2026-0007', projeId: 3, projeAdi: 'Deneme Işık Projesi' }),
  satir(2, { kalemAdi: 'Pul M8', tedarikciAdi: 'Deneme Bağlantı', beklenenTeslim: '2026-12-10' }),
  satir(3, { kalemAdi: 'Kaplama hizmeti', malzemeTur: 'hizmet', isEmriId: 31, tedarikciAdi: 'Deneme Fasoncu', uretimEmriId: 8, emirNo: 'UE-2026-0008', projeId: 3, projeAdi: 'Deneme Işık Projesi' }),
];
const idler = (metin: string) => acikSiparisAra(SATIRLAR, metin).map((x) => x.id);

describe('açık sipariş araması (kural)', () => {
  it('boş arama bütün satırları bırakır', () => {
    expect(idler('')).toEqual([1, 2, 3]);
    expect(idler('   ')).toEqual([1, 2, 3]);
  });
  it('dört alanın her biriyle bulur: malzeme, tedarikçi, emir no, proje', () => {
    expect(idler('mil')).toEqual([1]);
    expect(idler('bağlantı')).toEqual([2]);
    expect(idler('0008')).toEqual([3]);
    expect(idler('ışık')).toEqual([1, 3]);
  });
  it('Türkçe büyük-küçük harf eşittir (İ/i, I/ı, Ç/ç)', () => {
    expect(idler('IŞIK')).toEqual([1, 3]);
    expect(idler('ÇELİK')).toEqual([1]);
    expect(idler('ue-2026')).toEqual([1, 3]);
  });
  it('her sözcük alanlardan birinde geçmelidir; sözcükler farklı alanlarda olabilir', () => {
    expect(idler('fasoncu ışık')).toEqual([3]);
    expect(idler('çelik 0008')).toEqual([]);
  });
  it('emri ve projesi olmayan satır emir ya da proje aramasında çıkmaz', () => {
    expect(idler('UE-')).toEqual([1, 3]);
  });
  // 4601: kalem adı talepteki addır, stok kodunu taşımaz; katalogda kodla bulunan kartın satırı da gelir.
  it('katalogda bulunan kartın satırı sözcük eşleşmese de gelir', () => {
    expect(acikSiparisAra(SATIRLAR, 'HM-0002', new Set([2])).map((x) => x.id)).toEqual([2]);
    expect(acikSiparisAra(SATIRLAR, 'HM-0002').map((x) => x.id)).toEqual([]);
    expect(acikSiparisAra(SATIRLAR, '', new Set([2])).map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it('fason satırında işlenen malzemenin kodu ya da adıyla da bulur; katalogda bulunan işlenen kart da eşleşir', () => {
    const l = [...SATIRLAR, satir(4, { kalemAdi: 'Deneme boya', malzemeTur: 'hizmet', uygulananMalzeme: { no: 77, kod: 'YM-ORN-77', ad: 'Deneme gövde' } })];
    expect(acikSiparisAra(l, 'ym-orn-77').map((x) => x.id)).toEqual([4]);
    expect(acikSiparisAra(l, 'gövde').map((x) => x.id)).toEqual([4]);
    expect(acikSiparisAra(l, 'başka', new Set([77])).map((x) => x.id)).toEqual([4]);
  });
});

describe('mal kabul ekranında açık sipariş araması', () => {
  // 4601: kısa tablo (Sipariş, Malzeme, Tedarikçi, Kalan, Termin); emir ve proje yalnız aramada; fason işareti malzeme hücresinde.
  it('kısa sütunlar; tek kutu sipariş, malzeme, tedarikçi, emir ve projede süzer; fason hizmeti işaretlidir; boş sonuç iletisi aramaya göredir', async () => {
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: SATIRLAR } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/ara': () => json(200, { sonuclar: [] }),
    });
    ac('/stok/mal-kabul');
    const tablo = await screen.findByRole('table', { name: 'Açık sipariş satırları' });
    await waitFor(() => expect(within(tablo).getByText('Çelik mil Ø20')).toBeTruthy());
    expect(within(tablo).getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Sipariş', 'Malzeme', 'Tedarikçi', 'Kalan', 'Termin', '']);
    expect(within(tablo).getByText('Deneme Çelik')).toBeTruthy();
    expect(within(tablo).getByText('Fason hizmet').closest('td')?.getAttribute('data-baslik')).toBe('Malzeme');
    const pul = within(tablo).getByText('Pul M8').closest('tr');
    expect(pul?.querySelector('td[data-baslik="Termin"]')?.textContent).toBe('10.12.2026');
    expect(within(tablo).getAllByRole('button', { name: 'Ekle' })).toHaveLength(3);

    const kutu = screen.getByLabelText('Sipariş ya da malzeme ara');
    fireEvent.change(kutu, { target: { value: 'fasoncu' } });
    await waitFor(() => expect(within(tablo).queryByText('Çelik mil Ø20')).toBeNull());
    expect(within(tablo).getByText('Kaplama hizmeti')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'ışık' } });
    await waitFor(() => expect(within(tablo).getByText('Çelik mil Ø20')).toBeTruthy());
    expect(within(tablo).queryByText('Pul M8')).toBeNull();
    fireEvent.change(kutu, { target: { value: 'SA-2' } });
    await waitFor(() => expect(within(tablo).queryByText('Çelik mil Ø20')).toBeNull());
    expect(within(tablo).getByText('Pul M8')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'olmayan' } });
    expect(await screen.findByText('Aramaya uyan açık sipariş satırı yok.')).toBeTruthy();
  });
  it('stok koduyla katalogda bulunan kartın satırı gelir; tek siparişe inen aramada "Siparişin tümünü ekle" bütün kalemleri ekler', async () => {
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    const ayni = [satir(11, { siparisNo: 'SA-9', kalemAdi: 'Levha A' }), satir(12, { siparisNo: 'SA-9', kalemAdi: 'Levha B' }), satir(13, { kalemAdi: 'Başka' })];
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: ayni } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/ara': () => json(200, { sonuclar: [{ tur: 'malzeme', malzemeId: 13, ad: 'Kart adı', kod: 'HM-GEN-13', toplam: '0' }] }),
    });
    ac('/stok/mal-kabul');
    const tablo = () => screen.getByRole('table', { name: 'Açık sipariş satırları' });
    await screen.findByText('Levha A');
    const kutu = screen.getByLabelText('Sipariş ya da malzeme ara');
    fireEvent.change(kutu, { target: { value: 'HM-GEN-13' } });
    await waitFor(() => expect(within(tablo()).getByText('Başka')).toBeTruthy());
    expect(within(tablo()).queryByText('Levha A')).toBeNull();
    expect(istekler.some((i) => i.yol.includes('/stok/ara?q=HM-GEN-13'))).toBe(true);
    expect(screen.queryByRole('button', { name: /Siparişin tümünü ekle/ })).toBeNull();
    fireEvent.change(kutu, { target: { value: 'SA-9' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Siparişin tümünü ekle (2)' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Kalem \d: kaldır$/ })).toHaveLength(2));
    expect((kutu as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('table', { name: 'Açık sipariş satırları' })).toBeNull();
  });
  it('eklenen satır aramada "Eklendi" gösterir; tümünü ekle yalnız eklenmeyenleri sayar; iki siparişe uyan aramada çıkmaz', async () => {
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    const l = [satir(11, { siparisNo: 'SA-9', kalemAdi: 'Levha A' }), satir(12, { siparisNo: 'SA-9', kalemAdi: 'Levha B' }), satir(13, { siparisNo: 'SA-9', kalemAdi: 'Levha C' }),
      satir(14, { siparisNo: 'SA-8', kalemAdi: 'Levha D' })];
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: l } satisfies AcikSiparisSatirlariCevabi),
      'GET /stok/ara': () => json(200, { sonuclar: [] }),
    });
    ac('/stok/mal-kabul');
    const tablo = () => screen.getByRole('table', { name: 'Açık sipariş satırları' });
    const kutu = await screen.findByLabelText('Sipariş ya da malzeme ara');
    fireEvent.change(kutu, { target: { value: 'Levha' } });
    await waitFor(() => expect(within(tablo()).getByText('Levha D')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Siparişin tümünü ekle/ })).toBeNull();
    fireEvent.click(within(within(tablo()).getByText('Levha A').closest('tr')!).getByRole('button', { name: 'Ekle' }));
    fireEvent.change(kutu, { target: { value: 'SA-9' } });
    await waitFor(() => expect(within(within(tablo()).getByText('Levha A').closest('tr')!).getByText('Eklendi')).toBeTruthy());
    expect(within(within(tablo()).getByText('Levha A').closest('tr')!).queryByRole('button', { name: 'Ekle' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Siparişin tümünü ekle (2)' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Kalem \d: kaldır$/ })).toHaveLength(3));
  });
  it('boş aramada ilk 8 satır ve kalanın sayısı görünür', async () => {
    const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    const l = Array.from({ length: 11 }, (_, i) => satir(20 + i, { kalemAdi: `Deneme parça ${String(i)}` }));
    sunucuKur(DEPOCU, {
      'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
      'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: l } satisfies AcikSiparisSatirlariCevabi),
    });
    ac('/stok/mal-kabul');
    const t = await screen.findByRole('table', { name: 'Açık sipariş satırları' });
    await waitFor(() => expect(within(t).getAllByRole('button', { name: 'Ekle' })).toHaveLength(8));
    expect(screen.getByText('3 açık satır daha; sipariş no ya da malzemeyle arayın.')).toBeTruthy();
  });
});
