import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { MalzemeAyrintiCevabi, MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { elleNedenler, MUSTERIYE_IADE, nedenGovdesi } from './MusteriMali.tsx';
import { DEPOCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5459: bütün miktarı müşterinin olan kart stok ekranında söylenir; geri gönderilince çıkışın nedeni "Diğer", açıklaması "Müşteriye iade"dir. Veriler uydurmadır.
const AYRINTI = {
  satir: { malzemeId: 901, ad: 'ORN çubuk', stokKodu: 'ORN-HM-1', tur: 'hammadde', birim: 'adet', toplam: '8', serbest: '8', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1,
    konumlar: [{ kod: 'KABUL', katNo: null, miktar: '8' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null },
  bakiyeler: [{ id: 31, malzemeId: 901, malzemeAd: 'ORN çubuk', konumId: 5, konumKod: 'KABUL', partiId: 8, partiEtiketi: 'ORN-L-8', miktar: '8.000', ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null }],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} satisfies MalzemeAyrintiCevabi;
const kur = (mallar: MusteriMallariCevabi['mallar'], ek: Parameters<typeof sunucuKur>[1] = {}) => {
  const istekler = sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/musteri-mallari': () => json(200, { mallar }), ...ek });
  ac('/stok/malzemeler/901');
  return istekler;
};
const cikisAc = async () => {
  const tablo = await screen.findByRole('table', { name: 'Bakiye satırları' });
  fireEvent.click(within(within(tablo).getByText('KABUL').closest('tr')!).getByRole('button', { name: 'Çıkış' }));
  return screen.findByRole('dialog');
};
const nedenler = (p: HTMLElement) => [...within(p).getByRole<HTMLSelectElement>('combobox', { name: /Neden/ }).options].map((x) => x.textContent);

describe('5459 stok ekranında müşterinin malı', () => {
  it('neden listesi ve gövdesi: iade "Diğer" yazılır, açıklaması adını taşır; öteki nedenler değişmez', () => {
    expect(elleNedenler(false).some((n) => n.deger === MUSTERIYE_IADE)).toBe(false);
    expect(elleNedenler(true).at(-1)).toEqual({ deger: MUSTERIYE_IADE, baslik: 'Müşteriye iade' });
    expect(nedenGovdesi(MUSTERIYE_IADE)).toEqual({ cikisNedeni: 'diger', aciklama: 'Müşteriye iade' });
    expect(nedenGovdesi(MUSTERIYE_IADE, ' irsaliye 12 ')).toEqual({ cikisNedeni: 'diger', aciklama: 'Müşteriye iade · irsaliye 12' });
    expect(nedenGovdesi(MUSTERIYE_IADE, 'x'.repeat(300)).aciklama).toHaveLength(200);
    expect([nedenGovdesi('fire'), nedenGovdesi('diger', 'not')]).toEqual([{ cikisNedeni: 'fire' }, { cikisNedeni: 'diger', aciklama: 'not' }]);
  });
  it('başlıkta kimin olduğu yazar; adı gelmeyen kişide yalnız işaret; bizim malımızda hiçbiri', async () => {
    kur([{ malzemeId: 901, musteri: 'ORN Müşteri' }]);
    expect(await screen.findByText('Müşterinin malı: ORN Müşteri')).toBeTruthy();
    cleanup();
    kur([{ malzemeId: 901, musteri: null }]);
    expect(await screen.findByText('Müşterinin malı')).toBeTruthy();
    cleanup();
    const istekler = kur([{ malzemeId: 902, musteri: 'ORN Müşteri' }]);
    await screen.findByRole('table', { name: 'Bakiye satırları' });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/musteri-mallari')).toBe(true));
    expect(screen.queryByText(/Müşterinin malı/)).toBeNull();
  });
  it('çıkışta "Müşteriye iade" yalnız müşterinin malında vardır ve o adla yazılır', async () => {
    const istekler = kur([{ malzemeId: 901, musteri: null }], { 'POST /stok/cikis': () => json(200, { hareketIdler: [1] }) });
    await screen.findByText('Müşterinin malı');
    const p = await cikisAc();
    expect(nedenler(p)).toContain('Müşteriye iade');
    fireEvent.change(within(p).getByRole('combobox', { name: /Neden/ }), { target: { value: MUSTERIYE_IADE } });
    fireEvent.change(within(p).getByLabelText(/Miktar/), { target: { value: '2' } });
    fireEvent.click(within(p).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, miktar: '2', cikisNedeni: 'diger', aciklama: 'Müşteriye iade' }));
    cleanup();
    kur([]);
    expect(nedenler(await cikisAc())).not.toContain('Müşteriye iade');
  });
});
