import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { useSearchParams } from 'react-router-dom';
import type { ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { ParcaGecmisi } from './Ogrenilenler.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const CEVAP: ParcaOgrenilenleriCevabi = {
  malzemeNo: 12, yazabilir: false,
  gecmis: [
    { emirId: 5, emirNo: 'UE-000005', bitis: '2026-11-14T15:00:00.000Z', adet: 50, saglam: 47, hurda: 3, fireYuzde: 6, planDk: 380, gercekDk: 465,
      oplar: [], hataliKayit: 1, sonDurum: 'OP 30 bağlamada titreşim; ikinci fikstürle bitti.' },
    { emirId: 3, emirNo: 'UE-000003', bitis: '2026-10-02T10:00:00.000Z', adet: 40, saglam: null, hurda: null, fireYuzde: null, planDk: 45, gercekDk: null,
      oplar: [], hataliKayit: 0, sonDurum: null },
  ],
  dersler: [
    { id: 2, malzemeNo: 12, emirId: 5, emirNo: 'UE-000005', opNo: 30, kategori: 'fikstur', metin: 'İnce cidarlı yüzde ikinci fikstürü kullanın.', etki: 'uygulanmali',
      revizyonKodu: 'B', yazan: 'Deneme Ustabaşı', zaman: '2026-11-14T08:00:00.000Z', kaldirabilir: false },
    { id: 1, malzemeNo: 12, emirId: null, emirNo: null, opNo: null, kategori: 'takim', metin: 'Sert partide yedek uç hazır olsun.', etki: 'bilgi',
      revizyonKodu: null, yazan: 'Deneme Operatör', zaman: '2026-10-02T08:00:00.000Z', kaldirabilir: false },
  ],
};
function Sekme() {
  const [p] = useSearchParams();
  const no = p.get('no');
  return <ParcaGecmisi malzemeNo={no === null ? null : Number(no)} />;
}
const ekran = [{ yol: '/gecmis', ekran: Sekme }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Parça geçmişi sekmesi (4320): önceki üretimler ve öğrenilenler', () => {
  it('önceki üretimler: tarih, sağlam/adet, fire, plan ve gerçek süre, hatalı kayıt, son durum; bilinmeyen değer tire', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, CEVAP) });
    ac(ekran, '/gecmis?no=12');
    const tablo = await screen.findByRole('table', { name: 'Aynı parçanın önceki üretimleri' });
    const [ilk, ikinci] = within(tablo).getAllByRole('row').slice(1);
    const hucreler = (r: HTMLElement) => within(r).getAllByRole('cell').map((h) => h.textContent);
    expect(hucreler(ilk!)).toEqual(['UE-000005', '14.11.2026', '47 / 50', '%6', '6 sa 20 dk', '7 sa 45 dk', '1', 'OP 30 bağlamada titreşim; ikinci fikstürle bitti.']);
    expect(hucreler(ikinci!)).toEqual(['UE-000003', '02.10.2026', '— / 40', '—', '45 dk', '—', '0', '—']);
  });

  it('ilk üretim: geçmiş boşsa açıklama, sıfırlı satır yok', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, { ...CEVAP, gecmis: [] }) });
    ac(ekran, '/gecmis?no=12');
    expect(await screen.findByText('Bu parça ilk kez üretiliyor; bitmiş emri yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Aynı parçanın önceki üretimleri' })).toBeNull();
  });

  it('notlar konu, OP, yazan, revizyon ve etki rozetiyle listelenir', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, CEVAP) });
    ac(ekran, '/gecmis?no=12');
    const tablo = await screen.findByRole('table', { name: 'Parçanın öğrenilenleri' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(2);
    expect(within(satirlar[0]!).getByText('Fikstür / bağlama · OP 30')).toBeTruthy();
    expect(within(satirlar[0]!).getByText("Deneme Ustabaşı · Rev B'de yazıldı · UE-000005")).toBeTruthy();
    expect(within(satirlar[0]!).getByText('Uygulanmalı')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Takım')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Deneme Operatör')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Bilgi')).toBeTruthy();
  });

  it('not yoksa boş durum; sıfır ya da sahte satır yok', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, { ...CEVAP, dersler: [] }) });
    ac(ekran, '/gecmis?no=12');
    expect(await screen.findByText('Bu parça için henüz öğrenilen not yok.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Parçanın öğrenilenleri' })).toBeNull();
  });

  it('malzeme kartına bağlı olmayan emirde istek atılmaz, açıklama görünür', async () => {
    const istekler = sunucuKur(OKUYUCU, {});
    ac(ekran, '/gecmis');
    expect(await screen.findByText('Bu emir bir malzeme kartına bağlı değil; parça geçmişi tutulmaz.')).toBeTruthy();
    expect(istekler.filter((i) => i.yol.includes('parca-ogrenilenleri'))).toHaveLength(0);
  });
});
