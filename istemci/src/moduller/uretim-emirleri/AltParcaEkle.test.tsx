import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AltParcaEkleDurumu } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { Emir } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { AltParcaEkleSeridi } from './AltParcaEkle.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 5666 (D10): alt parçasız açılmış taslak emirde şerit, nedeni ve "Alt parçaları ekle" penceresi. Veriler uydurmadır.
const EMIR = {
  id: 2, emirNo: 'ORN-2', parcaNo: 'ORN-001', parcaAd: 'Deneme montaj', adet: 10, istasyon: { id: 3, ad: 'Deneme Tezgah 1' }, acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-11-15T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, durum: 'taslak',
} satisfies Emir;
const dugum = (d: string, malzemeNo: number) => ({ dugum: d, ustDugum: '0', katman: 1, malzemeNo, oran: 1, engel: null });
const DURUM: AltParcaEkleDurumu = {
  eksik: 2, engel: null, surum: 4, revizyon: { id: 9, ad: 'Standart', harf: 'C' },
  satir: {
    kalemId: 50, kalemSira: 1, partiId: null, malzemeNo: 40, malzemeKodu: 'ORN-001', malzemeAdi: null, emirTuru: 'seri', adet: 10, teslim: null, rota: { ad: 'Standart', harf: 'C' },
    emir: null, atlama: null, altParcalar: { ileti: null, dugumler: [dugum('0.1', 41), dugum('0.2', 42)] },
  },
  altParcaStogu: [{ malzemeNo: 41, kod: 'ORN-041', ad: null, serbest: 0, bekleyen: 0 }, { malzemeNo: 42, kod: 'ORN-042', ad: null, serbest: 4, bekleyen: 0 }],
};
const ROTACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'rota.emre-kopyala'] };
const ekran = (emir: Emir = EMIR, siparisli = true) => [{ yol: '/uretim-emirleri/:id', ekran: () => <AltParcaEkleSeridi emir={emir} siparisli={siparisli} /> }];
const UC = 'GET /rota/emirler/2/alt-parcalar';
const EKLE = 'POST /rota/emirler/2/alt-parcalari-ekle';
const SERIT = { name: 'Emrin alt parçaları eksik' };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5666 Alt parçaları ekle', () => {
  it('şeritten açılan pencere revizyonu yazar, seçimi gönderir; uyarısı kapatana kadar kalır, şerit kalkar', async () => {
    let durum: AltParcaEkleDurumu | null = DURUM;
    const istekler = sunucuKur(ROTACI, {
      [UC]: () => json(200, { durum }),
      [EKLE]: () => { durum = null; return json(200, { uyarilar: ['Kalem 1: ORN-042 stoktan karşılanacak, 6 adet eksik.'], kaynakRevizyon: { id: 9, harf: 'C' } }); },
    });
    ac(ekran(), '/uretim-emirleri/2');
    const serit = await screen.findByRole('status', SERIT);
    expect(within(serit).getByText('2 alt parça bu emirde yok ve stok yetmiyor.')).toBeTruthy();
    fireEvent.click(within(serit).getByRole('button', { name: 'Alt parçaları ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Alt parçaları ekle' });
    expect(within(pencere).getByText(/Standart · Rev C/)).toBeTruthy();
    const sec = (kod: string) => { fireEvent.change(within(pencere).getByRole('combobox', { name: `Kalem 1 ${kod} karşılama` }), { target: { value: 'stok' } }); };
    sec('ORN-042');
    fireEvent.click(within(pencere).getByRole('button', { name: '1 alt parçayı ekle' }));
    const sonuc = await screen.findByRole('dialog', { name: 'Alt parçalar eklendi' });
    expect(within(sonuc).getByRole('listitem').textContent).toBe('Kalem 1: ORN-042 stoktan karşılanacak, 6 adet eksik.');
    const komut = istekler.find((i) => i.yontem === 'POST')!;
    expect(komut.govde).toEqual({ surum: 4, secimler: [{ malzemeNo: 42, secim: 'stok' }] });
    expect(komut.kimlik).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('status', SERIT)).toBeNull(); });
    expect(screen.getByRole('dialog', { name: 'Alt parçalar eklendi' })).toBeTruthy();
  });

  it('hepsi stoktan seçilirse düğme pasiftir; sunucunun reddi pencerede yazar', async () => {
    sunucuKur(ROTACI, { [UC]: () => json(200, { durum: DURUM }), [EKLE]: () => json(409, { kod: 'CAKISMA', mesaj: 'Emir başlamış. Alt parçalar eklenemez.' }) });
    ac(ekran(), '/uretim-emirleri/2');
    fireEvent.click(await screen.findByRole('button', { name: 'Alt parçaları ekle' }));
    const pencere = await screen.findByRole('dialog', { name: 'Alt parçaları ekle' });
    fireEvent.click(within(pencere).getByRole('button', { name: '2 alt parçayı ekle' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('Emir başlamış.');
    for (const kod of ['ORN-041', 'ORN-042']) fireEvent.change(within(pencere).getByRole('combobox', { name: `Kalem 1 ${kod} karşılama` }), { target: { value: 'stok' } });
    expect((within(pencere).getByRole('button', { name: 'Eklenecek parça yok' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('eklenemeyen emirde neden ve yol yazar, düğme yoktur', async () => {
    sunucuKur(ROTACI, { [UC]: () => json(200, { durum: { ...DURUM, engel: 'Emirde kayıt var: Malzeme talepleri.' } }) });
    ac(ekran(), '/uretim-emirleri/2');
    const serit = await screen.findByRole('status', SERIT);
    expect(within(serit).getByText(/^Emirde kayıt var: Malzeme talepleri\. Alt parçalar bu emre eklenemez; .*siparişten yeniden açın\.$/)).toBeTruthy();
    expect(within(serit).queryByRole('button')).toBeNull();
  });

  it('yetkisiz kişide ve siparişe bağlı olmayan, başlamış ya da rota bekleyen emirde sorulmaz', async () => {
    const dene = async (kisi: Kullanici, emir: Emir, siparisli = true, sorulur = false) => {
      const istekler = sunucuKur(kisi, { [UC]: () => json(200, { durum: DURUM }) });
      ac(ekran(emir, siparisli), '/uretim-emirleri/2');
      await waitFor(() => { expect(istekler.some((i) => i.yol === '/oturum')).toBe(true); });
      await new Promise((r) => { setTimeout(r, 50); });
      expect(istekler.some((i) => i.yol.includes('alt-parcalar'))).toBe(sorulur);
      cleanup();
    };
    await dene(ROTACI, EMIR, true, true);
    await dene(OKUYUCU, EMIR);
    await dene(ROTACI, EMIR, false);
    await dene(ROTACI, { ...EMIR, durum: 'planli' });
    await dene(ROTACI, { ...EMIR, rotaBekliyor: true });
  });
});
