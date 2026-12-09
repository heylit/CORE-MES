import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useSearchParams } from 'react-router-dom';
import type { ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { ParcaGecmisi } from './Ogrenilenler.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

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
  const emir = p.get('emir');
  return <ParcaGecmisi malzemeNo={no === null ? null : Number(no)} emirId={emir === null ? null : Number(emir)} />;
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

  it('yazamayan kişide "Öğrenilen ekle" ve Kaldır görünmez', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, CEVAP) });
    ac(ekran, '/gecmis?no=12');
    await screen.findByRole('table', { name: 'Parçanın öğrenilenleri' });
    expect(screen.queryByRole('button', { name: 'Öğrenilen ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Notu kaldır/ })).toBeNull();
  });

  it('Öğrenilen ekle: konu, OP, etki ve metin emirle birlikte gönderilir; liste cevaptan yenilenir', async () => {
    const yeni = { ...CEVAP, yazabilir: true, dersler: [{ ...CEVAP.dersler[1]!, id: 9, metin: 'Yeni not', opNo: 40, kategori: 'olcu' as const, etki: 'uygulanmali' as const }] };
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, { ...CEVAP, yazabilir: true }),
      'POST /uretim-emirleri/parca-ogrenilenleri': () => json(200, yeni),
    });
    ac(ekran, '/gecmis?no=12&emir=5');
    fireEvent.click(await screen.findByRole('button', { name: 'Öğrenilen ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Öğrenilen ekle' });
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' });
    expect(kaydet.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Konu'), { target: { value: 'olcu' } });
    fireEvent.change(within(pencere).getByLabelText('OP (isteğe bağlı)'), { target: { value: '0' } });
    expect(within(pencere).getByText('OP pozitif tam sayı olmalı.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText('OP (isteğe bağlı)'), { target: { value: '40' } });
    fireEvent.change(within(pencere).getByLabelText('Etki'), { target: { value: 'uygulanmali' } });
    fireEvent.change(within(pencere).getByLabelText(/Öğrenilen/), { target: { value: '  Yeni not ' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Öğrenilen ekle' })).toBeNull(); });
    const p = istekler.find((i) => i.yontem === 'POST');
    expect(p?.govde).toEqual({ malzemeNo: 12, emirId: 5, opNo: 40, kategori: 'olcu', metin: 'Yeni not', etki: 'uygulanmali' });
    expect(p?.kimlik).toBeTruthy();
    expect(await screen.findByText('Yeni not')).toBeTruthy();
  });

  it('Kaldır: yalnız kaldırabildiği notta; onaydan sonra komut gider, not listeden kalkar', async () => {
    const liste = { ...CEVAP, yazabilir: true, dersler: [{ ...CEVAP.dersler[0]!, kaldirabilir: true }, CEVAP.dersler[1]!] };
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, liste),
      'POST /uretim-emirleri/parca-ogrenilenleri/2/kaldir': () => json(200, { ...liste, dersler: [CEVAP.dersler[1]!] }),
    });
    ac(ekran, '/gecmis?no=12');
    const dugmeler = await screen.findAllByRole('button', { name: /Notu kaldır/ });
    expect(dugmeler).toHaveLength(1);
    fireEvent.click(dugmeler[0]!);
    const onay = await screen.findByRole('dialog', { name: 'Not kaldırılsın mı?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(screen.queryByText('İnce cidarlı yüzde ikinci fikstürü kullanın.')).toBeNull(); });
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/uretim-emirleri/parca-ogrenilenleri/2/kaldir')).toBe(true);
  });
});
