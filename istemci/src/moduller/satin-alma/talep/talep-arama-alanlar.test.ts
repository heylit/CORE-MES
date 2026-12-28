import { describe, expect, it } from 'vitest';
import type { OnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { LogoSatiri } from '../ekran/logo-satiri.tsx';
import { type AramaKaynagi, aramaAlani, aramadaVar, aramaSozcukleri, logoAramasi, onTalepAramasi, talepAramasi } from './talep-arama.ts';

const bulunur = (kaynak: AramaKaynagi, ara: string) => aramadaVar(aramaSozcukleri(ara), aramaAlani(kaynak, []));
const bulunmayanlar = (kaynak: AramaKaynagi, sozler: readonly string[]) => sozler.filter((s) => !bulunur(kaynak, s));

const TALEP: Talebim = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-ORN-1', baslik: 'ORN konu', aciklama: 'ORN fikstür için', talepEdenAdi: 'Deneme Kişi', durum: 'taslak',
  kategori: 'Sarf', ihtiyacTarihi: '2027-02-14', olusturma: '2026-10-09T08:00:00Z', uretimEmriNo: 'UE-ORN-1', kaynak: 'elle', rfqNo: 'RFQ-ORN-4',
  proje: { id: 5, kod: 'ORN-PRJ-24', ad: 'ORN gövde' }, birlesme: { talepId: '00000000-0000-4000-8000-000000000002', no: 'ST-ORN-88', durum: 'taslak' },
  siparisler: [{ no: 'SP-ORN-9', teslimDurumu: 'bekleniyor' }], onaylar: [{ ad: 'Onaylayan Deneme', zaman: '2026-10-10T08:00:00Z' }] as unknown as NonNullable<Talebim['onaylar']>,
  kalemler: [{
    ad: 'ORN çubuk', miktar: '4', birim: 'adet', kartBekliyor: false, aciklama: 'parlak yüzey', uygulanan: 'ORN-P-31 · ORN kapak', uygulananKod: 'ORN-P-32', uygulananAd: 'ORN flanş',
    fasonAdim: 'UE-ORN-7 · Op 30', uretimEmriNo: 'UE-ORN-2', iptalEmirNo: 'UE-ORN-3', ihtiyacTarihi: '2027-04-21', siparisTermini: '2027-05-06',
    malzeme: { kalite: null, durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [], kod: 'HM-00731' },
  }] as Talebim['kalemler'],
};
const ORTAK = { miktar: 6, birim: 'adet', gerekenTarih: '2026-11-10' };
const SIPARISTEN = { ...ORTAK, kaynak: 'siparis', malzeme: { no: 7, kod: 'HM-00007', ad: 'ORN rulman' }, siparisNo: 'SS-ORN-5', musteriAdi: 'ORN Müşteri', musteriTermini: '2026-12-18' } as unknown as OnTalep;
const FASONDAN = { ...ORTAK, kaynak: 'fason', emirNo: 'UE-ORN-40', opNo: 20, adim: 'ORN kaplama', parca: { kod: 'ORN-P-9', ad: 'ORN mil' }, firmaAdi: 'ORN Fasoncu', musteriTermini: null } as unknown as OnTalep;
const LOGO = {
  no: 'ST-ORN-70', logoNo: 'LT-ORN-502', tarih: '2026-12-20', termin: '2027-01-08', kalemler: [{ kod: 'ORN-K-1', ad: 'ORN levha' }, { kod: 'ORN-K-2', ad: 'ORN profil' }],
} as unknown as LogoSatiri;

describe('5449 Talepler araması: planda sayılan her alan', () => {
  it('talebin ve kaleminin alanları', () => {
    expect(bulunmayanlar(talepAramasi(TALEP, '2026-10-09'), [
      'ST-ORN-1', 'konu', 'fikstür', 'Deneme Kişi', 'sarf', 'ORN-PRJ-24', 'gövde', 'UE-ORN-1', 'RFQ-ORN-4', 'ST-ORN-88', 'SP-ORN-9', 'Onaylayan', '09.10.2026', '14.02.2027',
      'çubuk', 'HM-00731', 'parlak', 'ORN-P-31', 'ORN-P-32', 'flanş', 'op 30', 'UE-ORN-2', 'UE-ORN-3', '21.04.2027', '06.05.2027',
    ])).toEqual([]);
  });

  it('ön talep: siparişten gelende kart, sipariş ve müşteri; fasondan gelende emir, adım, parça ve firma', () => {
    expect(bulunmayanlar(onTalepAramasi(SIPARISTEN), ['HM-00007', 'rulman', 'SS-ORN-5', 'müşteri', '10.11.2026', '18.12.2026'])).toEqual([]);
    expect(bulunmayanlar(onTalepAramasi(FASONDAN), ['UE-ORN-40', 'kaplama', 'ORN-P-9', 'mil', 'fasoncu', '10.11.2026'])).toEqual([]);
  });

  it('Logo\'dan eksik gelen belge: iki numarası, bütün kalemleri, tarihi ve termini', () => {
    expect(bulunmayanlar(logoAramasi(LOGO), ['ST-ORN-70', 'LT-ORN-502', 'ORN-K-1', 'levha', 'ORN-K-2 profil', '20.12.2026', '08.01.2027'])).toEqual([]);
  });

  it('ekrandan kopyalanan "kod · ad", virgüllü söz ve gün yazımları bulur; başka gün bulmaz', () => {
    const { uygulanan: _u, ...yalin } = TALEP.kalemler[0]!;
    const kaynak = talepAramasi({ ...TALEP, kalemler: [{ ...yalin, uygulanan: null, fasonAdim: null }] }, '2026-10-09');
    expect(bulunmayanlar(kaynak, ['HM-00731 · ORN çubuk', 'çubuk, parlak', '6.5.2027', '06/05/2027', '06.05.2027', '06.05', '05.2027'])).toEqual([]);
    expect(['HM-00731 · rulman', 'çubuk, rulman', '7.5.2027', '6/6/2027', '4.2.2027'].filter((s) => bulunur(kaynak, s))).toEqual([]);
  });

  it('bir alanda bulunan söz öteki kayıtta bulunmaz', () => {
    expect(bulunur(logoAramasi(LOGO), 'rulman')).toBe(false);
    expect(bulunur(onTalepAramasi(FASONDAN), 'müşteri')).toBe(false);
  });
});
