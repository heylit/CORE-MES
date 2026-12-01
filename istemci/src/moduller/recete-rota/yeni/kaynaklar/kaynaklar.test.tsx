import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { SurelerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { json, KAPI, OKUYAN, ornekDurum, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';

// R2 bölümleri (Süreler, Malzemeler, Kaynaklar): her yazma kuralı için izinli ve reddedilen. Veriler uydurmadır.
beforeEach(() => { try { window.localStorage.clear(); } catch { /* depo kapalı */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const yazmalar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET');
const bolumAc = async (ad: string) => {
  const bolge = await screen.findByRole('region', { name: ad });
  await waitFor(() => expect(bolge.querySelector('[data-parca="R2"]')).not.toBeNull());
  return bolge;
};
const yaz = (el: HTMLElement, deger: string) => { fireEvent.change(el, { target: { value: deger } }); fireEvent.blur(el); };

/* ---------------- Süreler ---------------- */

function rotaliDurum(): DurumCevabi {
  const d = ornekDurum();
  d.routes = { 11: { base: null, steps: [] } };
  d.routeRevs = [{ id: '7', itemId: '11', no: 'A', status: 'yururlukte', surum: 1, note: '', created: 0, approvedAt: null, data: { base: null, steps: [] } }];
  return d;
}
const SURELER: SurelerCevabi = {
  revizyon: { id: 7, harf: 'A', durum: 'yururlukte', malzemeId: 11 },
  makineId: null,
  adimlar: [{
    adimId: 41, opNo: 10, sira: 1, ad: 'Tornalama', operasyonTipi: { id: 21, kod: 'TOR', ad: 'Tornalama' },
    kaynak: { tur: 'makine', id: 5, kod: 'M-1', ad: 'Torna makinesi', aktif: true, istasyon: { id: 3, kod: 'IST-1', ad: 'Torna istasyonu', aktif: true } },
    teorik: { hazirlikDk: '30', islemDk: '5', degisimDk: '1', degisimOraniYuzde: '20' },
    sonKayit: { hazirlik: null, islem: 9, degisim: null },
    olcum: {
      hazirlik: null, degisim: null,
      islem: { id: 9, sureDk: '4.5', kaynak: 'terminal', isEmriId: null, makineId: null, yazan: { id: 1, ad: null }, zaman: '2026-10-23T08:00:00.000Z' },
    },
    ozet: { hazirlik: null, degisim: null, islem: { n: 1, ortancaDk: '4.5', enAzDk: '4.5', enCokDk: '4.5' } },
    etkin: { hazirlikDk: '30', birimSureDk: '6', islemDk: '5', degisimDk: '1', degisimOraniYuzde: '20' },
    fason: false,
  }],
};
const sureSunucusu = (k: Kullanici) => sunucuKur(k, {
  durum: rotaliDurum(),
  yazmalar: {
    'GET /rota/revizyonlar/7/sureler': () => json(200, SURELER),
    'POST /rota/adimlar/41/gerceklesen-sure': () => json(200, {}),
    'POST /rota/adimlar/41/gerceklesen-sure/kabul': () => json(200, {}),
  },
});

describe('R2 Süreler', () => {
  it('izinli: rota.sure-kabul olan elle ölçüm yazar ve bekleyen ölçümü kabul eder; okunan son satır gider, süreler yeniden okunur', async () => {
    const istekler = sureSunucusu(YONETICI);
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    const hazirlik = await within(bolge).findByRole('textbox', { name: 'Gerçekleşen hazırlık + ayar dakika, MM-0001 OP 10' });
    // 4097: ortak ızgara, tür başına ayrı sütun; kaynak istasyon koduyla, altında istasyon adı ve makine kodu; operasyon yalnız adıyla.
    const tablo = within(bolge).getByRole('table', { name: 'Süreler' });
    expect(within(tablo).getByRole('columnheader', { name: 'Teorik hazırlık+ayar' })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Gerçek işlem' })).toBeTruthy();
    const satir = tablo.querySelector<HTMLElement>('tr[data-satir="41"]') as HTMLElement;
    const hucre = (a: string) => satir.querySelector(`td[data-sutun="${a}"]`)?.textContent;
    expect(hucre('urun')).toContain('Rev A');
    expect(['opNo', 'operasyon', 'kaynak'].map(hucre)).toEqual(['10', 'Tornalama', 'IST-1Torna istasyonu · M-1']);
    expect(['t-islem', 't-hazirlik', 't-degisim', 'degisimOrani'].map(hucre)).toEqual(['5', '30', '1', '%20']);
    yaz(hazirlik, '3,5');
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/rota/adimlar/41/gerceklesen-sure', govde: { tur: 'hazirlik', sureDk: 3.5, makineId: null, okunanId: null } });

    fireEvent.click(within(bolge).getByRole('button', { name: 'İşlem ortancasını kabul et, MM-0001 OP 10' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler)[1]).toMatchObject({ yol: '/rota/adimlar/41/gerceklesen-sure/kabul', govde: { tur: 'islem', olcumId: 9, deger: 'ortanca', okunanId: 9, makineId: null } });
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/rota/revizyonlar/7/sureler').length).toBeGreaterThanOrEqual(3));
  });

  it('ROT-4: kabul eski tabandan açılmış taslağa yazıldıysa sahibinin uyarısı kullanıcıya gösterilir', async () => {
    const uyari = 'Ölçüm Rev C taslağına yazıldı; bu taslak yürürlükteki Rev B yerine Rev A üzerinden açıldı.';
    sunucuKur(YONETICI, {
      durum: rotaliDurum(),
      yazmalar: {
        'GET /rota/revizyonlar/7/sureler': () => json(200, SURELER),
        'POST /rota/adimlar/41/gerceklesen-sure/kabul': () => json(200, { taslak: { id: 8, harf: 'C' }, sureler: null, uyari }),
      },
    });
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    fireEvent.click(await within(bolge).findByRole('button', { name: 'İşlem ortancasını kabul et, MM-0001 OP 10' }));
    expect(await screen.findByText(uyari)).toBeTruthy();
  });

  it('reddedilen: geçersiz sayı istek atmaz; rota.sure-kabul olmayan girdi ve kabul düğmesi görmez, ölçüm metin olarak görünür', async () => {
    const istekler = sureSunucusu(YONETICI);
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    yaz(await within(bolge).findByRole('textbox', { name: 'Gerçekleşen değişim dakika, MM-0001 OP 10' }), '-2');
    await screen.findByText('Sıfır ya da sıfırdan büyük bir sayı girin.');
    expect(yazmalar(istekler)).toEqual([]);
    cleanup();

    const okuyan = sureSunucusu(OKUYAN);
    rrAc('/recete-rota/sureler');
    const b2 = await bolumAc('Süreler');
    await within(b2).findByText('4,5');
    expect(within(b2).queryAllByRole('textbox')).toEqual([]);
    expect(within(b2).queryByRole('button', { name: /kabul et/ })).toBeNull();
    expect(yazmalar(okuyan)).toEqual([]);
  });

  it('rota okuma yetkisi yoksa bölüm boş ve iletili; süre okunmaz', async () => {
    const d = ornekDurum();
    d.routes = null;
    const istekler = sunucuKur(OKUYAN, { durum: d });
    rrAc('/recete-rota/sureler');
    const bolge = await bolumAc('Süreler');
    expect(within(bolge).getByText(/rota okuma yetkiniz yok/)).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('/sureler'))).toBe(false);
  });
});

/* ---------------- Malzemeler ---------------- */

const MALIYETCI = { ...YONETICI, id: 9, islemler: [...YONETICI.islemler, 'finans.maliyet-yaz'] } as Kullanici;
function statuluDurum(): DurumCevabi {
  const d = ornekDurum();
  d.statuses = [{ id: 'S1', code: 'KAR', name: 'Karantina', kind: 'kalite', color: '#336699', surum: 3 }];
  d.maliyet = { yazabilir: true, malzeme: {}, istasyon: {}, kisi: {} };
  return d;
}
const BELGE = [{ anahtar: 'recete-rota-motoru-v1', bicim: 'json' as const, deger: { items: [{ id: 'i9', code: 'ESK-9', name: 'Eski kalem', type: 'ham' }] }, surum: 1 }];

const ADIM = {
  id: 'o10', seq: 10, opNo: 10, opId: '21', name: 'Tornalama', stationId: '31', machineId: null, kisiId: null, fasonId: null, terminGun: null, setup: 10,
  proc: null, chg: null, cycle: 2, dep: 'bagimli' as const, depQty: null, rejectPct: 0, split: 'tek' as const, minLot: null, resetup: false, alts: [], altTimes: {},
  digerAdaylar: [], ins: [] as { itemId: string; qty: number; scrap: number }[], outs: [],
};

describe('R2 Malzemeler', () => {
  it('kartlar türüne göre gruplanır; eski kalemler belgeden yalnız okunur, belgeye yazılmaz', async () => {
    const istekler = sunucuKur(OKUYAN, { durum: statuluDurum(), kayitlar: BELGE });
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    expect(within(within(bolge).getByRole('region', { name: 'Mamul' })).getByText('MM-0001')).toBeTruthy();
    const eski = await within(bolge).findByRole('region', { name: 'Kartı olmayan eski kayıtlar' });
    expect(within(eski).getByText('ESK-9')).toBeTruthy();
    fireEvent.click(within(bolge).getByRole('button', { name: /Hammadde/ }));
    expect(within(bolge).queryByRole('region', { name: 'Mamul' })).toBeNull();
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('2584 a: statüler Ayarlar\'dadır, Malzemeler\'de yoktur; recete-rota.yaz statü tanımını sürümüyle yazar; 4106 a: birim maliyet burada yazılmaz, Finans\'a bağlanır', async () => {
    const istekler = sunucuKur({ ...MALIYETCI, islemler: [...MALIYETCI.islemler, 'sayfa.finans'] } as Kullanici, {
      durum: statuluDurum(),
      yazmalar: { 'POST /recete-rota/statu-tanimlari/S1/kaydet': () => json(200, { statuses: [] }) },
    });
    rrAc('/recete-rota/ayarlar');
    const ayar = await bolumAc('Ayarlar');
    yaz(await within(ayar).findByRole('textbox', { name: 'Statü adı' }), 'Karantinada');
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({
      yol: '/recete-rota/statu-tanimlari/S1/kaydet', govde: { code: 'KAR', name: 'Karantinada', kind: 'kalite', color: '#336699', beklenenSurum: 3 },
    });
    cleanup();
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    expect(within(bolge).queryByRole('region', { name: 'Statüler' })).toBeNull();
    expect(await within(bolge).findByText(/Birim maliyet Finans > Malzeme maliyetleri/)).toBeTruthy();
    expect(within(bolge).queryByRole('textbox', { name: 'MM-0001 birim maliyet' })).toBeNull();
    fireEvent.click(within(bolge).getByRole('button', { name: "Finans'ta düzenle" }));
    expect(await screen.findByText('Başka sayfa')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
  });

  it('4106: salt okunur maliyet Finans ile aynı yazılır (₺, dört ondalık), girilmemiş "Girilmedi"', async () => {
    const d = statuluDurum();
    d.maliyet = { yazabilir: true, malzeme: { 11: { birimMaliyet: '1234.5678', paraBirimi: 'TRY', surum: 1 } }, istasyon: {}, kisi: {} };
    sunucuKur(MALIYETCI, { durum: d });
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    expect(await within(bolge).findByText('1.234,5678 ₺')).toBeTruthy();
    cleanup();
    sunucuKur(MALIYETCI, { durum: statuluDurum() });
    rrAc('/recete-rota/items');
    const b2 = await bolumAc('Malzemeler');
    expect((await within(b2).findAllByText('Girilmedi')).length).toBeGreaterThan(0);
  });

  it('4106 a: sayfa.finans olmayan maliyet okuyan bağlantıyı görmez, yalnız nerede yazıldığını okur', async () => {
    sunucuKur(MALIYETCI, { durum: statuluDurum() });
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    expect(await within(bolge).findByText(/Birim maliyet Finans > Malzeme maliyetleri/)).toBeTruthy();
    expect(within(bolge).queryByRole('button', { name: "Finans'ta düzenle" })).toBeNull();
  });

  it('2584 a: "Yeni statü" düğmesi önce adı sorar; boş adla eklenmez, yazılan adla eklenir', async () => {
    const istekler = sunucuKur(MALIYETCI, {
      durum: statuluDurum(),
      yazmalar: { 'POST /recete-rota/statu-tanimlari/S2/kaydet': () => json(200, { statuses: [] }) },
    });
    rrAc('/recete-rota/ayarlar');
    const ayar = await bolumAc('Ayarlar');
    fireEvent.click(await within(ayar).findByRole('button', { name: /^Yeni statü$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni statü' });
    const ekle = within(pencere).getByRole('button', { name: /Ekle/ }) as HTMLButtonElement;
    expect(ekle.disabled).toBe(true);
    expect(yazmalar(istekler)).toEqual([]);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Statü adı/ }), { target: { value: '  Kalite bekliyor ' } });
    fireEvent.click(ekle);
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/recete-rota/statu-tanimlari/S2/kaydet', govde: { code: 'S2', name: 'Kalite bekliyor', beklenenSurum: null } });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Yeni statü' })).toBeNull());
  });

  it('2584 Arayüz notu: aynı adla ikinci statü pencerede reddedilir; sunucu reddi de pencerede görünür, pencere açık kalır', async () => {
    const istekler = sunucuKur(MALIYETCI, {
      durum: statuluDurum(),
      yazmalar: { 'POST /recete-rota/statu-tanimlari/S2/kaydet': () => json(409, { kod: 'CAKISMA', mesaj: 'S2 kimlikli statü zaten var; sayfayı yenileyin.' }) },
    });
    rrAc('/recete-rota/ayarlar');
    const ayar = await bolumAc('Ayarlar');
    fireEvent.click(await within(ayar).findByRole('button', { name: /^Yeni statü$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Yeni statü' });
    const ekle = within(pencere).getByRole('button', { name: /Ekle/ }) as HTMLButtonElement;
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Statü adı/ }), { target: { value: ' KARANTİNA' } });
    expect(within(pencere).getByRole('alert').textContent).toBe('Bu adla bir statü zaten var.');
    expect(ekle.disabled).toBe(true);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Statü adı/ }), { target: { value: 'Ret' } });
    expect(within(pencere).queryByRole('alert')).toBeNull();
    fireEvent.click(ekle);
    expect(await within(pencere).findByText('S2 kimlikli statü zaten var; sayfayı yenileyin.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Yeni statü' })).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(1);
  });

  it('statülü kartlar ana kartın altında yalnız okunur satırdır; stok okunamazsa miktar boş', async () => {
    const d = statuluDurum();
    d.items = [...(d.items ?? []), { id: '12', kayitNo: 12, code: 'HM-0001', name: 'Örnek çubuk', type: 'ham', unit: 'kg', cost: null, stock: 10, min: null,
      aktif: true, kategori: null, kategoriAdi: null, girdiOlabilir: true }];
    d.routes = { 11: { base: null, steps: [
      { ...ADIM, id: 'o10', seq: 10, opNo: 10, ins: [{ itemId: '12', qty: 1, scrap: 0 }] }, { ...ADIM, id: 'o20', seq: 20, opNo: 20, ins: [] },
    ] } } as unknown as typeof d.routes;
    const istekler = sunucuKur(OKUYAN, { durum: d });
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    const liste = await within(bolge).findByRole('list', { name: 'HM-0001 statülü kartları' });
    expect(within(liste).getByRole('listitem').textContent).toBe('OP 10HM OP 10 Tornalama(MM-0001)—rota adımı');
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('reddedilen: yazma işlemi olmayan statü ve maliyet girdisi görmez; kart okuma yetkisi yoksa bölüm boştur', async () => {
    sunucuKur(OKUYAN, { durum: statuluDurum() });
    rrAc('/recete-rota/ayarlar');
    const ayar = await bolumAc('Ayarlar');
    expect(await within(ayar).findByText('Karantina')).toBeTruthy();
    expect(within(ayar).queryAllByRole('textbox')).toEqual([]);
    expect(within(ayar).queryByRole('button', { name: /Statü$/ })).toBeNull();
    cleanup();
    rrAc('/recete-rota/items');
    const bolge = await bolumAc('Malzemeler');
    expect(within(bolge).queryAllByRole('textbox')).toEqual([]);
    cleanup();

    const d = ornekDurum();
    d.items = null;
    sunucuKur(YONETICI, { durum: d });
    rrAc('/recete-rota/items');
    const b2 = await bolumAc('Malzemeler');
    expect(within(b2).getByText(/okuma yetkiniz yok/)).toBeTruthy();
  });
});

/* ---------------- Kaynaklar ---------------- */

function kaynakDurumu(): DurumCevabi {
  const d = ornekDurum();
  d.cal = { shifts: [{ id: '1', name: '1. vardiya', start: '08:00', end: '16:30', breaks: [{ start: '12:00', end: '12:30' }], netDakika: 480 }], holidays: ['2026-10-29'] };
  return d;
}
// Sahiplerin okumaları: sürüm buradan gelir (durum sürüm taşımaz).
const SAHIP_OKUMALARI = {
  'GET /is-merkezleri': () => json(200, { isMerkezleri: [{ id: 41, surum: 2, kod: 'IM1', ad: 'Talaşlı imalat', aciklama: null, aktif: true }] }),
  'GET /istasyonlar': () => json(200, { istasyonlar: [{ id: 31, surum: 4, kod: 'TZ1', ad: 'Torna 1', isMerkeziId: 41, tip: 'talasli', kapasiteKaynagi: null, aktif: true }] }),
  'GET /vardiya-takvimi': () => json(200, { vardiyalar: [{ id: 1, surum: 1 }], matris: [{ isMerkeziId: 41, gun: 1, vardiyaId: 1 }], kisiVardiyalari: [] }),
};
const altSekme = (bolge: HTMLElement, ad: RegExp) => { fireEvent.click(within(within(bolge).getByRole('tablist', { name: 'Kaynak türü' })).getByRole('tab', { name: ad })); };

describe('R2 Kaynaklar', () => {
  it('tek giriş yeri İstasyonlar (1927 a): yönetici bile girdi, ekleme ve silme görmez; düğme İstasyonlar sayfasını açar; istek gitmez', async () => {
    const istekler = sunucuKur(YONETICI, { durum: kaynakDurumu(), yazmalar: SAHIP_OKUMALARI });
    rrAc('/recete-rota/res');
    const bolge = await bolumAc('Kaynaklar');
    // Genel bakış: plan teorik süreyi kullanır (Soru 490/1 a; eski cümle 468/4 a ile geçersizdi).
    expect(within(bolge).getByText(/kabul edilen ölçüm teorik süreye yazılır, plan teorik süreyi kullanır/)).toBeTruthy();
    expect(within(bolge).getByText(/burada yalnız okunur/)).toBeTruthy();
    altSekme(bolge, /İş merkezleri/);
    await within(bolge).findByText('TZ1');
    expect(within(bolge).queryByRole('textbox', { name: 'TZ1 istasyon adı' })).toBeNull();
    expect(within(bolge).queryByRole('combobox', { name: 'TZ1 kapasite kaynağı' })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: 'İş merkezi' })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: /sil$/ })).toBeNull();
    for (const sekme of [/Makineler/, /Personel/]) {
      altSekme(bolge, sekme);
      expect(within(bolge).queryAllByRole('button', { name: /^(Makine|Personel)$/ })).toEqual([]);
    }
    expect(within(bolge).queryByRole('combobox', { name: /yetkinliği ekle/ })).toBeNull();
    fireEvent.click(within(bolge).getAllByRole('button', { name: "İstasyonlar'da düzenle" })[0]!);
    await screen.findByText('Başka sayfa');
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('reddedilen: istasyon eylemi olmayan ekleme, silme ve girdi görmez; istek gitmez', async () => {
    const istekler = sunucuKur({ ...OKUYAN, islemler: [KAPI, 'sayfa.recete-rota', 'recete-rota.oku'] } as Kullanici, { durum: kaynakDurumu(), yazmalar: SAHIP_OKUMALARI });
    rrAc('/recete-rota/res');
    const bolge = await bolumAc('Kaynaklar');
    altSekme(bolge, /İş merkezleri/);
    await within(bolge).findByText('TZ1');
    expect(within(bolge).queryAllByRole('textbox')).toEqual([]);
    expect(within(bolge).queryByRole('button', { name: 'İş merkezi' })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: /sil$/ })).toBeNull();
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('vardiya matrisi takvimden yalnız okunur; takvim yoksa uyarı; düğme Vardiya sayfasını açar; alt sekme cihazda kalır', async () => {
    sunucuKur(YONETICI, { durum: kaynakDurumu(), yazmalar: SAHIP_OKUMALARI });
    rrAc('/recete-rota/res');
    const bolge = await bolumAc('Kaynaklar');
    altSekme(bolge, /Vardiyalar/);
    const matris = await within(bolge).findByRole('table', { name: 'Haftalık vardiya matrisi' });
    expect(within(matris).getByLabelText('IM1 Pazartesi 1. vardiya: açık').textContent).toBe('8');
    expect(within(matris).getByLabelText('IM1 Salı 1. vardiya: kapalı').textContent).toBe('');
    expect(within(bolge).getByText('29.10.2026')).toBeTruthy();
    expect(window.localStorage.getItem('tmi.recete-rota.yeni.kaynak-sekmesi')).toBe('shifts');
    // Eski düzen: iş merkezi başlığında hazır düzen ve kopyala; hafta düzeni Vardiya'da yazılır, ikisi de oraya götürür, istek gitmez.
    expect(within(matris).getByRole('button', { name: 'Bu düzeni diğerlerine kopyala' })).toBeTruthy();
    expect(within(bolge).getByRole('tablist', { name: 'Kaynak türü' }).closest('.tc-rr2-bolmeli')).not.toBeNull();
    fireEvent.change(within(matris).getByRole('combobox', { name: 'IM1 hazır vardiya düzeni' }), { target: { value: '5x2' } });
    await screen.findByText('Başka sayfa');
    cleanup();

    sunucuKur(YONETICI, { durum: kaynakDurumu() });
    rrAc('/recete-rota/res');
    const b2 = await bolumAc('Kaynaklar');
    expect(within(b2).getByRole('tab', { name: 'Vardiyalar', selected: true })).toBeTruthy();
    await within(b2).findByText(/Vardiya takvimi okunamadı/);
  });

  it('istasyon verisi okunamazsa erişim iletisi; liste uydurulmaz', async () => {
    const d = kaynakDurumu();
    d.stations = null;
    sunucuKur(YONETICI, { durum: d });
    rrAc('/recete-rota/res');
    const bolge = await bolumAc('Kaynaklar');
    expect(within(bolge).getByText(/İstasyonlar verisine erişimin yok/)).toBeTruthy();
  });
});
