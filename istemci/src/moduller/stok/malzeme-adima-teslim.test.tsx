import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { BakiyeSatiri, MalzemeAyrintiCevabi, MalzemeStokSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { bekleyenPanelIstegi, MALZEME_PANELI_AC } from './panel-olayi.ts';

// 4475 D3b (T12): malzeme sayfasındaki serbest bakiye satırı "Teslim et" ile Okut panelini Elimdekiler'de o konum ve satırla açar.
// Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); bekleyenPanelIstegi(); });

const SATIR: MalzemeStokSatiri = {
  malzemeId: 901, ad: 'Deneme sac', stokKodu: 'HM-1', tur: 'hammadde', birim: 'adet', toplam: '8', serbest: '5', statude: '3', rezerve: '0',
  kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 1, konumlar: [{ kod: 'KABUL', katNo: null, miktar: '8' }], kategoriAdi: null, kartDurumu: null, varsayilanKonum: null, sonHareket: null,
};
const bakiye = (id: number, x: Partial<BakiyeSatiri>): BakiyeSatiri => ({
  id, malzemeId: 901, malzemeAd: 'Deneme sac', konumId: 5, konumKod: 'KABUL', partiId: 8, partiEtiketi: 'TP-8',
  miktar: '5.000', ilkGiris: '2026-10-01T08:00:00+03:00', ambalaj: null, statuId: null, ...x,
});
const AYRINTI = {
  satir: SATIR, bakiyeler: [bakiye(31, {}), bakiye(32, { statuId: 7, miktar: '3.000' }), bakiye(33, { konumId: 6, konumKod: 'ORN-EKSI', miktar: '-2.000' })],
  ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
  statuKirilimi: [{ statuId: 7, miktar: '3.000', ilkGiris: '2026-10-01T08:00:00+03:00' }], tanimliStatuler: [], rezerveler: [], bekleyenler: [],
} satisfies MalzemeAyrintiCevabi;
const STATULER = { statuler: [{ id: 7, malzemeNo: 'HM-1', ad: 'OP 10 Torna', kaynakAdim: '901-o10', urunKodu: 'MM-950', revizyon: 'A', renk: '#336699', tur: 'YM', zaman: '2026-10-05T08:00:00+03:00' }] };

const DEPO: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] };

async function satirlar() {
  const tablo = await screen.findByRole('table', { name: 'Bakiye satırları' });
  return within(tablo).getAllByText('KABUL').map((x) => x.closest('tr')!) as [HTMLTableRowElement, HTMLTableRowElement];
}

describe('Malzeme sayfasından adıma teslim (4475 D3b)', () => {
  it('serbest satırdaki "Teslim et" paneli Elimdekiler\'de bu konum, malzeme ve partiyle açar; statülü satırda düğme yok', async () => {
    sunucuKur(DEPO, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    const olay = vi.fn();
    window.addEventListener(MALZEME_PANELI_AC, olay);
    ac('/stok/malzemeler/901');
    const [serbest, statulu] = await satirlar();
    expect(within(statulu).queryByRole('button', { name: 'Teslim et' })).toBeNull();
    const eksi = within(screen.getByRole('table', { name: 'Bakiye satırları' })).getByText('ORN-EKSI').closest('tr')!;
    expect(within(eksi).queryByRole('button', { name: 'Teslim et' })).toBeNull();
    fireEvent.click(within(serbest).getByRole('button', { name: 'Teslim et' }));
    window.removeEventListener(MALZEME_PANELI_AC, olay);
    expect(olay).toHaveBeenCalledTimes(1);
    expect(bekleyenPanelIstegi()).toEqual({ sekme: 'et', teslim: { konumId: 5, malzemeId: 901, partiId: 8, statuId: null } });
  });

  it('depo yetkisi (stok.transfer) ya da Okut paneli (stok.istek) yoksa "Teslim et" görünmez', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    expect(within((await satirlar())[0]).queryByRole('button', { name: 'Teslim et' })).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/malzemeler/901': () => json(200, AYRINTI), 'GET /stok/statuler': () => json(200, STATULER) });
    ac('/stok/malzemeler/901');
    const [serbest] = await satirlar();
    expect(within(serbest).queryByRole('button', { name: 'Teslim et' })).toBeNull();
  });
});
