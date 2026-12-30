import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { Ders, DersSeridiCevabi, ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { AcilisDersSeridi, EmirDersSeridi, useAcilisDersleri } from './DersSeridi.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

const UYGULANMALI: Ders = {
  id: 2, malzemeNo: 12, emirId: 5, emirNo: 'UE-000005', opNo: 30, kategori: 'fikstur', metin: 'İnce cidarlı yüzde ikinci fikstürü kullanın.', etki: 'uygulanmali',
  revizyonKodu: 'B', yazan: 'Deneme Ustabaşı', zaman: '2026-11-14T08:00:00.000Z', kaldirabilir: false,
};
const BILGI: Ders = { ...UYGULANMALI, id: 1, opNo: null, kategori: 'takim', metin: 'Sert partide yedek uç hazır olsun.', etki: 'bilgi' };
const SERIT: DersSeridiCevabi = { malzemeNo: 12, bilgiSayisi: 1, uygulanmali: [{ ...UYGULANMALI, onay: null }], onaylayabilir: true };

const emirEkrani = [{ yol: '/emir', ekran: () => <EmirDersSeridi emirId={7} /> }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Emir sayfası şeridi (4320 D3): önceki üretimden notlar', () => {
  it('okunmamış uygulanmalı not uyarı olarak görünür; Okudum işaretsizleri gönderir, okuyan ve zaman yazılır', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/7/ders-seridi': () => json(200, SERIT),
      'POST /uretim-emirleri/7/ders-onayla': () => json(200, { ...SERIT, uygulanmali: [{ ...UYGULANMALI, onay: { kisi: 'Deneme Yazar', zaman: '2026-12-09T09:30:00.000Z' } }] }),
    });
    ac(emirEkrani, '/emir');
    const serit = await screen.findByRole('region', { name: 'Önceki üretimden notlar' });
    expect(within(serit).getByText('Önceki üretimden 2 not')).toBeTruthy();
    expect(within(serit).getByText('· Okunmadı')).toBeTruthy();
    expect(within(serit).getByText('1 bilgi notu emrin Kayıtlar sekmesinde, bu parçanın önceki emirlerinde.')).toBeTruthy();
    fireEvent.click(within(serit).getByRole('button', { name: 'Okudum, uygulanacak' }));
    await waitFor(() => { expect(within(serit).queryByRole('button', { name: 'Okudum, uygulanacak' })).toBeNull(); });
    expect(within(serit).getByText(/Okudu: Deneme Yazar/)).toBeTruthy();
    const p = istekler.find((i) => i.yontem === 'POST');
    expect(p?.govde).toEqual({ dersIdler: [2] });
    expect(p?.kimlik).toBeTruthy();
  });

  it('onaylayamayan kişi notu görür ama Okudum düğmesi yoktur', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/7/ders-seridi': () => json(200, { ...SERIT, onaylayabilir: false }) });
    ac(emirEkrani, '/emir');
    expect(await screen.findByText('Önceki üretimden 2 not')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Okudum, uygulanacak' })).toBeNull();
  });

  it('not yoksa ya da şerit okunamazsa hiçbir şey çizilmez', async () => {
    const istekler = sunucuKur(OKUYUCU, { 'GET /uretim-emirleri/7/ders-seridi': () => json(200, { ...SERIT, bilgiSayisi: 0, uygulanmali: [] }) });
    ac(emirEkrani, '/emir');
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/uretim-emirleri/7/ders-seridi')).toBe(true); });
    expect(screen.queryByRole('region', { name: 'Önceki üretimden notlar' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur(OKUYUCU, {});
    ac(emirEkrani, '/emir');
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('region', { name: 'Önceki üretimden notlar' })).toBeNull();
  });
});

describe('Üretim Terminali şeridi (4320 D4): iş emrinin OP notları', () => {
  it('şerit iş emrinin adresinden okunur; Okudum aynı adrese yazar, okunan kişi ve zamanla kalır', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/7/is-emirleri/21/ders-seridi': () => json(200, SERIT),
      'POST /uretim-emirleri/7/is-emirleri/21/ders-onayla': () => json(200, { ...SERIT, uygulanmali: [{ ...UYGULANMALI, onay: { kisi: 'Deneme Operatör', zaman: '2026-12-09T09:30:00.000Z' } }] }),
    });
    ac([{ yol: '/terminal', ekran: () => <EmirDersSeridi emirId={7} isEmriId={21} /> }], '/terminal');
    const serit = await screen.findByRole('region', { name: 'Önceki üretimden notlar' });
    expect(within(serit).queryByRole('button', { name: 'Önceki emirler' })).toBeNull();
    fireEvent.click(within(serit).getByRole('button', { name: 'Okudum, uygulanacak' }));
    expect(await within(serit).findByText(/Okudu: Deneme Operatör/)).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ dersIdler: [2] });
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/7/ders-seridi')).toBe(false);
  });
});

const LISTE: ParcaOgrenilenleriCevabi = { malzemeNo: 12, yazabilir: false, gecmis: [], dersler: [UYGULANMALI, BILGI] };
function Form() {
  const dersler = useAcilisDersleri(12);
  const [sonuc, sonucYaz] = useState<string | null>(null);
  return (
    <>
      <AcilisDersSeridi dersler={dersler} />
      <button type="button" onClick={() => { void dersler.onayla(40).then((t) => { sonucYaz(String(t)); }); }}>Aç</button>
      {sonuc !== null && <p>sonuç {sonuc}</p>}
    </>
  );
}
const formEkrani = [{ yol: '/form', ekran: Form }];

describe('Emir açma formu şeridi (4320 D3)', () => {
  it('işaretsiz uygulanmalı not uyarır ama açmayı durdurmaz; işaret yoksa onay isteği gitmez', async () => {
    const istekler = sunucuKur(YAZAR, { 'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, LISTE) });
    ac(formEkrani, '/form');
    expect(await screen.findByText('Önceki üretimden 2 not')).toBeTruthy();
    expect(screen.getByText(/İşaretlenmeyen not emri durdurmaz/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    expect(await screen.findByText('sonuç true')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('işaretli not açılan emrin onayı olarak gider; bilgi notu işaretlenmez', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, LISTE),
      'POST /uretim-emirleri/40/ders-onayla': () => json(200, SERIT),
    });
    ac(formEkrani, '/form');
    const kutular = await screen.findAllByRole('checkbox');
    expect(kutular).toHaveLength(1);
    fireEvent.click(kutular[0]!);
    expect(screen.queryByText(/İşaretlenmeyen not emri durdurmaz/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    expect(await screen.findByText('sonuç true')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ dersIdler: [2] });
  });

  it('onay yazılamazsa sonuç false döner (emir açık kalır, form uyarı verir)', async () => {
    sunucuKur(YAZAR, {
      'GET /uretim-emirleri/parca-ogrenilenleri?malzemeNo=12': () => json(200, LISTE),
      'POST /uretim-emirleri/40/ders-onayla': () => json(400, { kod: 'GECERSIZ', mesaj: 'Not onaylanamaz.' }),
    });
    ac(formEkrani, '/form');
    fireEvent.click((await screen.findAllByRole('checkbox'))[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    expect(await screen.findByText('sonuç false')).toBeTruthy();
  });
});
