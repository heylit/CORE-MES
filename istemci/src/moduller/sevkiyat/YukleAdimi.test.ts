import { describe, expect, it } from 'vitest';
import type { KontrolListesiCevabi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import type { Is, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Durak } from './duraklar.ts';
import { durakBitti } from './TerminalYukle.tsx';
import { aracOzeti, yukDurumu } from './YukleAdimi.tsx';

const kalem = (k: Partial<TumIsSatiri>): TumIsSatiri => ({
  anahtar: 'kalem:1', kalemId: 1, kaynak: 'urun', yon: 'gidis', asama: 'depoda', hazirTarihi: null, istenenTarih: null, uretimEmriId: null, emirNo: null,
  isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: null, malzemeNo: null, malzemeAd: null, adet: null, firmaId: null, firmaAd: null,
  noktaId: null, tasima: 'biz', elleTuru: null, aciklama: null, is: { id: 1, tarih: '2026-01-05', durum: 'yolda', tetiklendi: '2026-01-05T08:00:00Z' },
  depo: null, erken: null, sonYazan: null, bagliAnahtar: null, ...k,
}) as TumIsSatiri;
const is = (id: number, k: Partial<Is> = {}): Is => ({ id, tur: 'teslimat', belgeNo: null, yapilamadiSayisi: 0, ...k }) as Is;
const durak = (...isler: Is[]): Durak => ({ anahtar: String(isler[0]!.id), alis: isler[0]!.tur === 'alim', noktaId: 1, isler, siralar: [] });

describe('Yükle adımı (3348 a)', () => {
  it('durağın yük durumu: kalemsiz iş bitmiş sayılır; depodaki gidiş çıkış bekler; dönüşteki geliş beklemez; tetiklenmemiş kalem hazır değildir', () => {
    expect(yukDurumu(undefined)).toMatchObject({ metin: 'Kalemsiz iş', bitti: true, cikis: null });
    expect(yukDurumu([kalem({})])).toMatchObject({ metin: 'Çıkış bekliyor', bitti: false });
    expect(yukDurumu([kalem({ yon: 'gelis' })])).toMatchObject({ metin: 'Dönüşte kabul', bitti: true, cikis: null });
    expect(yukDurumu([kalem({ asama: 'tamamlandi' })])).toMatchObject({ metin: 'Çıktı', ton: 'tamam' });
    expect(yukDurumu([kalem({ asama: 'yolda', ilerleme: 'OP 20', is: { id: 1, tarih: '2026-01-05', durum: 'yolda', tetiklendi: null } })]))
      .toMatchObject({ metin: 'Hazır değil · OP 20', ton: 'hata', bitti: false });
  });

  it('araç özeti çıkış bekleyen ve irsaliye no eksik durağı ayrı sayar; alımda irsaliye no istenmez', () => {
    const kalemler = new Map([[1, [kalem({})]], [2, [kalem({ asama: 'tamamlandi' })]]]);
    expect(aracOzeti([durak(is(1)), durak(is(2, { belgeNo: 'ORN-IRS-1' })), durak(is(3, { tur: 'alim' }))], kalemler)).toEqual({ cikis: 1, hazirDegil: 0, irsaliye: 1, liste: 0 });
  });

  it('K16: evrak ve araç işi yükleme, irsaliye ve kontrol listesi beklemez; aynı duraktaki malın irsaliyesi istenir', () => {
    const depoda = { asama: 'yolda', kaynak: 'elle', is: { id: 1, tarih: '2026-01-05', durum: 'yolda', tetiklendi: null } } as const;
    const kontrol = { maddeler: [{ id: 1, metin: 'ORN madde' }], durumlar: [] } as unknown as KontrolListesiCevabi;
    const kalemler = new Map([[1, [kalem({ ...depoda, elleTuru: 'evrak' })]], [2, [kalem({ ...depoda, elleTuru: 'arac' })]], [3, [kalem({ asama: 'tamamlandi' })]]]);
    expect(yukDurumu(kalemler.get(1))).toMatchObject({ metin: 'Depo işi yok', bitti: true });
    expect(yukDurumu([kalem({ ...depoda, elleTuru: 'numune' })])).toMatchObject({ bitti: false });
    expect(aracOzeti([durak(is(1), is(2))], kalemler, kontrol)).toEqual({ cikis: 0, hazirDegil: 0, irsaliye: 0, liste: 0 });
    expect(durakBitti(durak(is(1), is(2)), kalemler, kontrol)).toBe(true);
    expect(aracOzeti([durak(is(1), is(3))], kalemler, kontrol)).toEqual({ cikis: 0, hazirDegil: 0, irsaliye: 1, liste: 1 });
    expect(durakBitti(durak(is(1), is(3)), kalemler, kontrol)).toBe(false);
  });

  it('3925: kalemi hazır olmayan durak sayılır; araç "Yola hazır" olmaz', () => {
    const hazirDegil = kalem({ asama: 'yolda', ilerleme: 'OP 20', is: { id: 1, tarih: '2026-01-05', durum: 'yolda', tetiklendi: null } });
    const kalemler = new Map([[1, [hazirDegil]]]);
    expect(aracOzeti([durak(is(1, { belgeNo: 'ORN-IRS-1' }))], kalemler)).toEqual({ cikis: 0, hazirDegil: 1, irsaliye: 0, liste: 0 });
  });

  it('4935: aynı durakta iki firmanın kalemi iki irsaliye sayılır; aktarmanın alış yüzünde irsaliye istenmez', () => {
    const kalemler = new Map([1, 2].map((id) => [id, [kalem({ firmaId: id, asama: 'tamamlandi' })]]));
    expect(aracOzeti([durak(is(1), is(2))], kalemler)).toEqual({ cikis: 0, hazirDegil: 0, irsaliye: 2, liste: 0 });
    expect(aracOzeti([{ ...durak(is(3, { tur: 'aktarma' })), alis: true }], new Map())).toEqual({ cikis: 0, hazirDegil: 0, irsaliye: 0, liste: 0 });
  });

  it('4935: aynı firmanın iki kalemi olan durak bir çıkış, bir irsaliye sayılır', () => {
    const kalemler = new Map([1, 2].map((id) => [id, [kalem({ firmaId: 1 })]]));
    expect(aracOzeti([durak(is(1), is(2))], kalemler)).toEqual({ cikis: 1, hazirDegil: 0, irsaliye: 1, liste: 0 });
  });
});
