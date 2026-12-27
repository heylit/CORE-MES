import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { ETKI_NOTU_ILETISI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { EtkiAnalizi, TalepCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { OKUR, YONETICI, ac, adres, json, kurul, sunucuKur, talep } from './test-ortak.tsx';

function kur(t: TalepCevabi, kullanici: Kullanici = YONETICI) {
  return sunucuKur(kullanici, (yol, yontem) => {
    if (yol === `/degisiklik-yonetimi/talepler/${t.id}` && yontem === 'GET') return json(200, t);
    if (yontem === 'POST' && yol.endsWith('/emir-ac')) return json(200, { id: 40, no: 'ECO-0040' });
    if (yontem === 'POST') return json(200, t);
    return undefined;
  });
}
const postlar = (c: ReturnType<typeof kur>) => c.filter((x) => x.yontem === 'POST');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Talep detayı: sınıflandırma', () => {
  it('sorular cevaba göre açılır, önerilen sınıf seçilir ve gizli dalın cevabı boş gider', async () => {
    const cagrilar = kur(talep());
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    const soru1 = await screen.findByRole('radiogroup', { name: 'Çizim, model veya malzeme şartı değişiyor mu?' });
    expect(screen.queryByRole('radiogroup', { name: /Form, uyum/ })).toBeNull();
    fireEvent.click(within(soru1).getByLabelText('Evet'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /Form, uyum/ })).getByLabelText('Hayır'));
    expect(screen.getByText('D2 Tasarım, Sınıf II', { selector: 'strong' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sınıflandır' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toEqual({
      yontem: 'POST', yol: '/degisiklik-yonetimi/talepler/7/siniflandir',
      govde: { sinif: 'D2', aciliyet: 'normal', cevaplar: { cizim: 'evet', fff: 'hayir', proses: null, sure: null }, not: '', surum: 4 },
    });
  });

  it('yalnız süre değişikliğinde planlama notu çıkar; sınıf açanın ön tipinde kalır', async () => {
    kur(talep());
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: /Çizim, model/ })).getByLabelText('Hayır'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /NC programı/ })).getByLabelText('Hayır'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /yalnızca süre/ })).getByLabelText('Evet'));
    expect(screen.getByText(/Bu bir planlama parametresi değişikliği/)).toBeTruthy();
    expect((screen.getByLabelText('Sınıf') as HTMLSelectElement).value).toBe('P1');
  });

  it('önerilenden farklı sınıf gerekçesiz gönderilmez; gerekçeyle gider', async () => {
    const cagrilar = kur(talep());
    ac('/degisiklik-yonetimi/talepler/7');
    fireEvent.click(within(await screen.findByRole('radiogroup', { name: /Çizim, model/ })).getByLabelText('Evet'));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: /Form, uyum/ })).getByLabelText('Evet'));
    fireEvent.change(screen.getByLabelText('Sınıf'), { target: { value: 'D2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sınıflandır' }));
    expect(await screen.findByText(/Önerilen sınıftan farklı sınıf seçildi/)).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/Gerekçe/), { target: { value: 'Uyum bozulmuyor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sınıflandır' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ govde: { sinif: 'D2', not: 'Uyum bozulmuyor' } });
  });

  it('ön tip verilmemiş talepte sınıf kendiliğinden seçilmez; seçilmeden gönderilmez', async () => {
    const cagrilar = kur(talep({ onSinif: null }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    expect((await screen.findByLabelText<HTMLSelectElement>('Sınıf')).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Sınıflandır' }));
    expect(await screen.findByText('Soruları yanıtlayın ya da sınıfı seçin.')).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
  });

  it('işlemi olmayan kişi sınıflandırma formunu görmez', async () => {
    kur(talep(), OKUR);
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    await screen.findByText('Sıradaki adım: talebi sınıflandırın');
    expect(screen.queryByRole('button', { name: 'Sınıflandır' })).toBeNull();
  });
});

describe('Talep detayı: CCB ve müşteri onayı', () => {
  const imza = { kisiId: 5, kisiAdi: 'Deneme Kaliteci', zaman: '2026-10-21T08:00:00Z', aciklama: 'ORN- uygun', yerine: false };

  it('kurul dört satırdır; düğme yalnız hak tanınan birimde çıkar, yetkilisi olmayan birim çıkış yolunu yazar (4952)', async () => {
    kur(talep({ durum: 'ccb_bekliyor', sinif: 'P1', kurul: kurul({ kalite: { hal: 'onayladi', imza }, uretim: { hakkim: 'kendi' }, tasarim: { hal: 'yetkilisiz' } }) }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    const liste = await screen.findByRole('list', { name: 'Kurul imzaları' });
    const satir = (ad: string) => within(liste).getByText(ad).closest('li') as HTMLElement;
    expect(within(liste).getAllByRole('listitem')).toHaveLength(4);
    expect(satir('Kalite ve Süreç').textContent).toContain('Deneme Kaliteci');
    expect(within(satir('Kalite ve Süreç')).getByText('ORN- uygun')).toBeTruthy();
    expect(within(satir('Üretim')).getByRole('button', { name: 'Onayla' })).toBeTruthy();
    expect(within(liste).getAllByRole('button')).toHaveLength(2);
    expect(within(satir('CAD/CAM')).getByText('Yetkili kişi yok')).toBeTruthy();
    expect(within(satir('CAD/CAM')).getByText(/Birime yetkili atayın ya da talebi açmayan bir sistem yöneticisi/)).toBeTruthy();
    expect(screen.getByText('1/4 onay')).toBeTruthy();
    expect(screen.getByText(/Bekleyen: Proje ve Planlama, Üretim, CAD\/CAM\. İmzanızı Kurul kutusundan verin\./)).toBeTruthy();
  });

  it('birim onayı açıklamasız gider; ret gerekçe ister', async () => {
    const cagrilar = kur(talep({ durum: 'ccb_bekliyor', sinif: 'D1', kurul: kurul({ kalite: { hakkim: 'kendi' } }) }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Reddet' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kurul reddi: ECR-0007, Kalite ve Süreç' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve reddet' }));
    expect(within(pencere).getByText('Ret gerekçesini yazın.')).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Maliyet yüksek' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve reddet' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/talepler/7/ccb' });
    expect(postlar(cagrilar)[0]?.govde).toEqual({ birim: 'kalite', karar: 'ret', aciklama: 'Maliyet yüksek' });

    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Kurul onayı: ECR-0007, Kalite ve Süreç' })).getByRole('button', { name: 'İmzala ve onayla' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(2); });
    expect(postlar(cagrilar)[1]?.govde).toEqual({ birim: 'kalite', karar: 'onay', aciklama: '' });
  });

  it('yetkilisi olmayan birim adına imza gerekçesiz gitmez', async () => {
    const cagrilar = kur(talep({ durum: 'ccb_bekliyor', sinif: 'P1', kurul: kurul({ tasarim: { hal: 'yetkilisiz', hakkim: 'yerine' } }) }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Birimin yerine onayla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Kurul onayı: ECR-0007, CAD/CAM yerine' });
    expect(within(pencere).getByText(/kayıtta ayrı görünür/)).toBeTruthy();
    expect(within(pencere).getByText('Yetkilisi olmayan birimin yerine onaylıyorum')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve onayla' }));
    expect(within(pencere).getByText(/gerekçeyi yazın/)).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'ORN- atama bekliyor' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve onayla' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]?.govde).toEqual({ birim: 'tasarim', karar: 'onay', aciklama: 'ORN- atama bekliyor' });
  });

  it('kapanan kurul: onay şeritte dört birimin, ret reddeden birimin adıyla; tek kararla kapanmış eski talepte kutu yoktur', async () => {
    const onayli = { hal: 'onayladi', imza } as const;
    const onay = { olay: 'ccb_onay', kisiId: 5, kisiAdi: 'Deneme Kaliteci', zaman: '2026-10-21T08:00:00Z', imzaAnlami: null, aciklama: null, ozet: 'Değişiklik kurulu onayladı.' } as const;
    kur(talep({ durum: 'onaylandi', sinif: 'P1', gecmis: [onay], kurul: kurul({ kalite: onayli, planlama: onayli, uretim: { hal: 'onayladi', imza: { ...imza, yerine: true } }, tasarim: onayli }) }));
    ac('/degisiklik-yonetimi/talepler/7');
    expect(within(await screen.findByRole('list', { name: 'Talep aşamaları' })).getByText(/Dört birim, /)).toBeTruthy();
    expect(screen.getByText('4/4 onay')).toBeTruthy();
    expect(screen.getByText(/\(birimin yerine\)/)).toBeTruthy();
    cleanup();

    kur(talep({
      durum: 'reddedildi', sinif: 'P1', gecmis: [{ ...onay, olay: 'ccb_ret', aciklama: 'ORN- bağlama yok' }],
      kurul: kurul({ kalite: onayli, planlama: { hal: 'imzalanmadi' }, uretim: { hal: 'reddetti', imza: { ...imza, aciklama: 'ORN- bağlama yok' } }, tasarim: { hal: 'imzalanmadi' } }),
    }));
    ac('/degisiklik-yonetimi/talepler/7');
    expect(await screen.findByText('Talep reddedildi: Üretim')).toBeTruthy();
    expect(screen.getAllByText('İmzalanmadı')).toHaveLength(2);
    cleanup();

    kur(talep({ durum: 'onaylandi', sinif: 'P1', gecmis: [onay] }));
    ac('/degisiklik-yonetimi/talepler/7');
    expect(within(await screen.findByRole('list', { name: 'Talep aşamaları' })).getByText(/Deneme Kaliteci, /)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Kurul imzaları' })).toBeNull();
  });

  it('reddedilen talep seritte durdu olarak görünür, gerekçe sıradaki adımda yazar', async () => {
    kur(talep({
      durum: 'reddedildi', sinif: 'P1',
      gecmis: [{ olay: 'ccb_ret', kisiId: 2, kisiAdi: 'Örnek Müdür', zaman: '2026-10-21T08:00:00Z', imzaAnlami: 'Reddediyorum', aciklama: 'Maliyet yüksek', ozet: 'Değişiklik kurulu reddetti' }],
    }));
    ac('/degisiklik-yonetimi/talepler/7');
    const adim = await screen.findByRole('region', { name: 'Sıradaki adım' });
    expect(within(adim).getByText('Gerekçe: Maliyet yüksek')).toBeTruthy();
    expect(adim.className).toContain('dy-siradaki-durdu');
    const serit = screen.getByRole('list', { name: 'Talep aşamaları' });
    const [, , ccb, musteri] = within(serit).getAllByRole('listitem');
    expect(ccb?.className).toContain('tc-asama-durdu');
    expect(ccb?.getAttribute('aria-current')).toBe('step');
    expect(musteri?.textContent).toContain('Yapılmadı');
  });

  it('açan kişi kararsız talebi gerekçeyle geri çeker; başkası düğmeyi görmez', async () => {
    const acanin = talep({ durum: 'ccb_bekliyor', sinif: 'P1', acan: { kisiId: YONETICI.id, kisiAdi: YONETICI.ad, zaman: '2026-10-20T07:30:00Z' } });
    const cagrilar = kur(acanin);
    ac('/degisiklik-yonetimi/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Talebi geri çek' }));
    const pencere = await screen.findByRole('dialog', { name: 'Geri çek: ECR-0007' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Talebi geri çek' }));
    expect(within(pencere).getByText('Geri çekme gerekçesini yazın.')).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Yanlış parça' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Talebi geri çek' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/talepler/7/geri-cek', govde: { aciklama: 'Yanlış parça', surum: 4 } });
    cleanup();

    kur(talep({ durum: 'ccb_bekliyor', sinif: 'P1' }));
    ac('/degisiklik-yonetimi/talepler/7');
    await screen.findByText('Sıradaki adım: kurul imzaları');
    expect(screen.queryByRole('button', { name: 'Talebi geri çek' })).toBeNull();
  });

  it('geri çekilen talep durdu olarak görünür, kimin ve neden çektiği yazar', async () => {
    kur(talep({
      durum: 'geri_cekildi',
      gecmis: [{ olay: 'geri_cekildi', kisiId: 3, kisiAdi: 'Deneme Açan', zaman: '2026-10-21T08:00:00Z', imzaAnlami: null, aciklama: 'Yanlış parça', ozet: 'Talep geri çekildi' }],
    }));
    ac('/degisiklik-yonetimi/talepler/7');
    const adim = await screen.findByRole('region', { name: 'Sıradaki adım' });
    expect(within(adim).getByText('Talep geri çekildi')).toBeTruthy();
    expect(within(adim).getByText('Deneme Açan: Yanlış parça')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Talebi geri çek' })).toBeNull();
  });

  it('müşteri onayı numarasız açılmaz; numarayla imzalanıp kaydedilir', async () => {
    const cagrilar = kur(talep({ durum: 'musteri_onayi_bekliyor', sinif: 'D1' }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayı kaydet' }));
    expect(await screen.findByText('Müşteri onay numarasını yazın.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Onay numarası'), { target: { value: 'ONAY-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Onayı kaydet' }));
    const pencere = await screen.findByRole('dialog', { name: 'Müşteri onayı: ECR-0007' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'İmzala ve kaydet' }));
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({ yol: '/degisiklik-yonetimi/talepler/7/musteri-onayi', govde: { referans: 'ONAY-1', aciklama: '', surum: 4 } });
  });

  it('onaylanan talepte ECO açılır ve emre geçilir', async () => {
    kur(talep({ durum: 'onaylandi', sinif: 'P1' }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklik emri aç' }));
    await waitFor(() => { expect(adres()).toBe('/degisiklik-yonetimi/degisiklikler/emirler/40'); });
  });
});

describe('Talep detayı: etki analizi', () => {
  const ETKI: EtkiAnalizi = {
    zaman: '2026-10-21T09:00:00Z', ustParcalar: null,
    emirler: [{
      uretimEmriId: 5, emirNo: 'UE-0005', malzeme: { malzemeId: 11, kod: 'DNM-11', ad: null }, revizyon: 'B', durum: 'Üretimde', donmus: true,
      seriAraligi: null, adet: 10, onerilenKod: 'kalanlari_gecir', mod: 'onayli', gerekce: 'Biten adım eski rotada kalır',
    }],
    stok: [{ malzeme: { malzemeId: 11, kod: 'DNM-11', ad: null }, revizyon: null, miktar: '1200.000', yer: 'Kabul', lotNo: 'L-1' }],
    siparisler: [{ siparisNo: 'SA-0001', malzeme: { malzemeId: 11, kod: 'DNM-11', ad: null }, kalanMiktar: '2.500', birim: 'kg', beklenenTeslim: '2026-11-02' }],
    maliyetEtkisi: 'var', teslimatEtkisi: 'yok', etkiNotu: 'Takım bedeli',
    sahada: [], ncProgramlari: null, fai: 'kismi', musteriOnayiGerekir: false, mrbAdayi: 0, stoktakiSeri: null,
  };

  it('bağlı olmayan bölüm "bilinmiyor" yazar; müşteri onayı gerekmezse aşama atlanır', async () => {
    kur(talep({ durum: 'ccb_bekliyor', sinif: 'P1', etki: ETKI }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    const tablo = await screen.findByRole('table', { name: 'Etkilenen emirler' });
    expect(within(tablo).getByText('Kalanları yeni revizyona geçir')).toBeTruthy();
    expect(within(tablo).getByText('Donmuş plan')).toBeTruthy();
    // Kullanım yeri ve NC programı bilinmiyor; öbürleri kayıttan. Miktar "1200.000" bin iki yüz okunur (DY-34).
    expect(screen.getAllByText('Bilinmiyor')).toHaveLength(2);
    expect(screen.getByText('DNM-11, 1.200 adet, parti L-1, Kabul')).toBeTruthy();
    expect(screen.getByText('SA-0001: DNM-11, 2,5 kg, 02.11.2026')).toBeTruthy();
    expect(screen.getByText('Takım bedeli')).toBeTruthy();
    expect(screen.getByText('Değişen karakteristikler için kısmi kontrol')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Talep aşamaları' })).getByText(/Gerekmedi/)).toBeTruthy();
  });

  it('4952 öncesi analizde olmayan bölüm "Bilinmiyor" yazar; Sınıf I dışında müşteri onayı gerekmez', async () => {
    const { siparisler: _s, maliyetEtkisi: _m, teslimatEtkisi: _t, etkiNotu: _n, ...eski } = ETKI;
    kur(talep({ durum: 'ccb_bekliyor', sinif: 'P1', etki: { ...eski, emirler: null, stok: null, sahada: null, mrbAdayi: null, musteriOnayiGerekir: null } }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    expect(await screen.findByText('Açık emirler: Bilinmiyor')).toBeTruthy();
    const deger = (ad: string) => screen.getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(['Maliyet etkisi', 'Teslimat etkisi', 'Müşteriye sevk edilmiş parça', 'Müşteri onayı'].map(deger)).toEqual(['Bilinmiyor', 'Bilinmiyor', 'Bilinmiyor', 'Gerekmez']);
    expect(screen.queryByText('Yoldaki malzeme')).toBeNull();
  });

  it('analiz maliyet ve teslimat etkisi seçilmeden, "var"sa açıklama yazılmadan gitmez (DY-34)', async () => {
    const cagrilar = kur(talep({ durum: 'analizde', sinif: 'P1' }));
    ac('/degisiklik-yonetimi/degisiklikler/talepler/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Etki analizini çalıştır' }));
    const pencere = await screen.findByRole('dialog', { name: 'Etki analizi: ECR-0007' });
    const tamamla = within(pencere).getByRole('button', { name: 'Analizi tamamla' });
    fireEvent.click(tamamla);
    expect(within(pencere).getAllByText('Seçin.')).toHaveLength(2);
    fireEvent.change(within(pencere).getByLabelText(/Maliyet etkisi/), { target: { value: 'var' } });
    fireEvent.change(within(pencere).getByLabelText(/Teslimat etkisi/), { target: { value: 'bilinmiyor' } });
    fireEvent.click(tamamla);
    expect(within(pencere).getByText(ETKI_NOTU_ILETISI)).toBeTruthy();
    expect(postlar(cagrilar)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/Açıklama/), { target: { value: 'Takım bedeli' } });
    fireEvent.click(tamamla);
    await waitFor(() => { expect(postlar(cagrilar)).toHaveLength(1); });
    expect(postlar(cagrilar)[0]).toMatchObject({
      yol: '/degisiklik-yonetimi/talepler/7/etki-analizi', govde: { maliyetEtkisi: 'var', teslimatEtkisi: 'bilinmiyor', aciklama: 'Takım bedeli', surum: 4 },
    });
  });
});
