import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { MalzemeVer } from './MalzemeVer.tsx';
import { useIslem } from './ortak.tsx';
import { acEkran, DEPOCU, json, kontrolSatirlari, kontrolKutusu, onayla, ornekTeslim, sec, secimDegeri, secimMetinleri, secimYok, sunucuKur } from './test-ortak.tsx';

// 5768: depocu tek okuyucuyla emri, malzemeyi, rafı, yeri okutur; sıra önemli değildir. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [], hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'ORN Torna' }, { id: 2, kod: 'F2', ad: 'ORN Freze' }],
  depoKonumlari: [{ id: 5, kod: 'A1', ad: 'ORN Raf A1' }, { id: 6, kod: 'A2', ad: 'ORN Raf A2' }], araAlanlar: [], buradakiIstasyonId: null, harita: null, zemin: null,
};
const stok = (partiId: number, miktar: string, ek: object = {}) => ({ malzemeId: 901, kod: 'ORN-HM-1', ad: 'ORN çubuk', partiId, partiEtiketi: `ORN-L${String(partiId)}`, statuId: null, miktar, ...ek });
const IS = { isler: [{
  uretimEmriId: 70, emirNo: 'ORN-000070', opNo: 20, adimAd: 'Freze', calisiyor: false, kalanAdet: 10,
  malzemeler: [
    { malzemeId: 901, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '2.000', yolda: '1.000', eksik: true, tasinan: false,
      yerler: [{ konumId: 5, konum: 'ORN Raf A1', miktar: '28.000' }, { konumId: 6, konum: 'ORN Raf A2', miktar: '3.000' }], istek: null },
    { malzemeId: 902, kod: null, ad: 'ORN önceki parça', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: true, yerler: [], istek: null },
  ],
}] };
const raftaki = (konumId: number, miktar: string) => ({ konumId, kod: `A${String(konumId - 4)}`, ad: `ORN Raf A${String(konumId - 4)}`, tur: 'raf_gozu', istasyonId: null, partiId: 8, partiEtiketi: 'ORN-L8', statuId: null, miktar });
const malzeme = (yerler: object[]) => ({ tur: 'malzeme', malzeme: { id: 901, kod: 'ORN-HM-1', ad: 'ORN çubuk', birim: null }, parti: { id: 8, etiket: 'ORN-L8' }, yerler });
const YER = (konumId: number, ad: string, istasyonId: number | null) => ({ tur: 'yer', yer: { konumId, kod: `ORN-${String(konumId)}`, ad, tur: istasyonId === null ? 'raf_gozu' : 'istasyon', istasyonId }, satirlar: null });

// Panel açılırken oturum okunmuştur; form da ondan sonra çizilir.
const Panel = () => (useIslem('stok.transfer') ? <MalzemeVer kutu={KUTU} baslangic={null} buradaki={null} teslim={null} /> : null);

type Yollar = Record<string, (g: unknown) => Response | Promise<Response>>;
function ac(kodlar: Record<string, object> = {}, ek: Yollar = {}) {
  const istekler = sunucuKur({ ...DEPOCU, islemler: ['stok.istek', 'stok.transfer'] }, {
    'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'ORN-000070', parcaNo: 'ORN-P1', parcaAd: 'ORN flanş', adet: 40, durum: 'basladi' }] }),
    'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'ORN-000070', isEmirleri: [
      { id: 701, opNo: 10, ad: 'Torna', istasyon: { id: 1, ad: 'ORN Torna' }, durum: 'tamam' }, { id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'ORN Freze' }, durum: 'bekliyor' },
    ] } }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, IS),
    'GET /stok/teslim-kutusu/yerdeki-stok?konumId=5': () => json(200, { satirlar: [stok(7, '6.000', { malzemeId: 950, ad: 'ORN levha' }), stok(8, '28.000')] }),
    'GET /stok/teslim-kutusu/yerdeki-stok?konumId=6': () => json(200, { satirlar: [stok(8, '3.000')] }),
    'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }),
    ...Object.fromEntries(Object.entries(kodlar).map(([k, c]) => [`GET /stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(k)}`, () => json(200, c)])),
    ...ek,
  });
  acEkran(<Panel />);
  return istekler;
}
const okut = async (kod: string) => {
  fireEvent.change(await screen.findByRole('textbox', { name: /Kod/ }), { target: { value: kod } });
  fireEvent.click(screen.getByRole('button', { name: 'Bul' }));
};
const miktar = () => (screen.getByLabelText(/^Miktar/) as HTMLInputElement).value;
const emriSec = async () => { await screen.findByRole('button', { name: /^Üretim emri:/ }); await waitFor(() => expect(secimMetinleri('Üretim emri')).toHaveLength(1)); await sec('Üretim emri', '70'); };

describe('Üretim emrine malzeme ver (5768)', () => {
  it('emir seçilince operasyon ve işin malzemesi kendiliğinden gelir; raf sorulur, eksik kadarı kutuya yazılır ve gider', async () => {
    const istekler = ac();
    await emriSec();
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    const liste = await screen.findByRole('region', { name: 'Bu işin malzemesi' });
    // Önceki operasyonun parçası depodan verilmez; gereken 10, istasyonda 2, yolda 1.
    expect(within(liste).getAllByRole('button')).toHaveLength(1);
    expect(within(liste).getByText('Gereken 7')).toBeTruthy();
    fireEvent.click(within(liste).getByRole('button', { name: /ORN çubuk/ }));
    const raflar = screen.getByRole('region', { name: 'Hangi raftan?' });
    expect(within(raflar).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(within(raflar).getByRole('button', { name: /ORN Raf A1/ }));
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    expect([secimDegeri('Nereden'), miktar()]).toEqual(['k:5', '7']);
    expect(screen.queryByRole('region', { name: 'Bu işin malzemesi' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    expect(kontrolSatirlari(await kontrolKutusu())[0]!.slice(2)).toEqual(['7', 'ORN Raf A1 → ORN Freze']);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, partiId: 8, miktar: '7', kaynak: { konumId: 5 }, hedef: { istasyonId: 2 }, uretimEmriId: 70, isEmriId: 702 }));
  });

  it('rafta gerekenden az varsa kutuya raftaki kadarı gelir', async () => {
    ac();
    await emriSec();
    fireEvent.click(within(await screen.findByRole('region', { name: 'Bu işin malzemesi' })).getByRole('button'));
    fireEvent.click(within(screen.getByRole('region', { name: 'Hangi raftan?' })).getByRole('button', { name: /ORN Raf A2/ }));
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('0'));
    expect(miktar()).toBe('3');
  });

  it('önce malzeme, sonra emir okutulur: tek rafta duran malzeme rafıyla seçilir, sıra önemli değildir', async () => {
    const istekler = ac({ 'LOT:8': malzeme([raftaki(5, '28.000')]) });
    await okut('LOT:8');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    // İşi bilinmeden kaç verileceği uydurulmaz.
    expect(miktar()).toBe('');
    expect(screen.getByText(/Kaç verilecek\? Burada 28 var/)).toBeTruthy();
    await okut('UE:70');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    await waitFor(() => expect(miktar()).toBe('7'));
    expect(secimDegeri('Malzeme')).toBe('1');
    expect(istekler.some((i) => i.yol.includes('kod=UE'))).toBe(false);
  });

  it('birden çok rafta duran malzeme okutulunca raf sorulur; depoda olmayan söylenir', async () => {
    ac({ 'LOT:8': malzeme([raftaki(5, '28.000'), raftaki(6, '3.000')]), 'LOT:9': malzeme([]) });
    await okut('LOT:9');
    expect(await screen.findByText('ORN çubuk depoda yok.')).toBeTruthy();
    await okut('LOT:8');
    expect(within(await screen.findByRole('region', { name: 'Hangi raftan?' })).getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByText('ORN çubuk depoda yok.')).toBeNull();
  });

  it('raf etiketi malzeme seçilmeden alınan yerdir, seçildikten sonra bırakılan yerdir', async () => {
    ac({ 'LOC:5': YER(5, 'ORN Raf A1', null), 'LOC:6': YER(6, 'ORN Raf A2', null) });
    fireEvent.click(await screen.findByRole('button', { name: 'Başka yere' }));
    await okut('LOC:5');
    await waitFor(() => expect(secimDegeri('Nereden')).toBe('k:5'));
    await sec('Malzeme', '1');
    // Başka yere giderken duranın tamamı gelir.
    expect(miktar()).toBe('28');
    await okut('LOC:6');
    await waitFor(() => expect(secimDegeri('Nereye')).toBe('k:6'));
    expect(secimDegeri('Nereden')).toBe('k:5');
  });

  it('okutulan istasyon işin başka operasyonuysa o operasyon seçilir; işin dışındaki yer yalnız hedefi değiştirir', async () => {
    ac({ 'LOC:21': YER(21, 'ORN Torna', 1), 'LOC:9': YER(9, 'ORN Uzak', 9) });
    await emriSec();
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    await okut('LOC:21');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('701'));
    expect(screen.getByText(/OP 10 bitmiş; teslim yine yapılır/)).toBeTruthy();
    await okut('LOC:9');
    expect(await screen.findByText('ORN Uzak buradan teslim edilebilecek yerlerde yok; listeden bir yer seçin.')).toBeTruthy();
    expect(secimDegeri('Operasyon')).toBe('701');
  });

  it('işe verirken emir seçilmeden malzeme, yer ve miktar tam olsa da gönderilmez; "Başka yere" seçilince gönderilir', async () => {
    ac({ 'LOT:8': malzeme([raftaki(5, '28.000')]), 'LOC:21': YER(21, 'ORN Torna', 1) });
    await okut('LOT:8');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    await okut('LOC:21');
    await waitFor(() => expect(secimDegeri('Nereye')).toBe('i:1'));
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    expect((screen.getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Başka yere' }));
    expect((screen.getByRole('button', { name: 'Teslim et' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('kapsam dışı istasyonun malzeme listesi okunamazsa liste çıkmaz, okutarak verme sürer; miktar uydurulmaz', async () => {
    const istekler = ac({ 'LOT:8': malzeme([raftaki(5, '28.000')]) }, { 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(403, { kod: 'YETKI', mesaj: 'ORN yetki yok' }) });
    await emriSec();
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/is-malzemeleri'))).toBe(true));
    expect(screen.queryByRole('region', { name: 'Bu işin malzemesi' })).toBeNull();
    expect(screen.queryByText(/ORN yetki yok/)).toBeNull();
    await okut('LOT:8');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    expect(miktar()).toBe('');
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '2' } });
    expect((screen.getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('tanınmayan ve malzeme, yer, kişi olmayan kod nedenini yazar, seçim değişmez', async () => {
    ac({ XYZ: { tur: 'bilinmiyor', kod: 'XYZ' } });
    await okut('XYZ');
    expect(await screen.findByText('Kod tanınmadı: XYZ')).toBeTruthy();
    expect([secimDegeri('Üretim emri'), secimYok('Malzeme')]).toEqual(['', null]);
  });
});
