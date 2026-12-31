import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EMIR_KOMUTLARI } from './emir-komutlari.ts';

// Emir komutlarının gövdesi sahibinin (Üretim Emirleri) adımlarından kurulur. Bu testler eski çerçevenin Emirler testindeydi (805); yeni
// ekran da aynı komutları kullanır. Veriler uydurmadır.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

type Emir = NonNullable<DurumCevabi['emirler']>['orders'][number];
const emir = (id: number, ek: Partial<Emir> = {}): Emir => ({
  id: String(id), kayitNo: id, no: `UE-2030-${String(id)}`, itemId: '12', qty: 20, start: '2030-01-02', due: '2030-01-20', priority: 3, note: null, rev: null,
  status: 'serbest', created: 1_893_456_000_000, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 3, ...ek,
});
const isEmri = (sira: number, durum: 'bekliyor' | 'calisiyor' | 'tamam' = 'bekliyor') => ({
  id: 700 + sira, opNo: sira * 10, sira, tip: { id: 1, ad: 'Deneme', kod: 'T' }, ad: `Adım ${String(sira)}`, kaynak: null, istasyon: null, ayarSuresiDk: '5', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, durum, baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], fason: null,
});
const ayrinti = (e: Emir): AdimliEmirAyrintisi => ({
  id: e.kayitNo, emirNo: e.no, urun: { id: 12, kod: 'YM-0001', ad: 'Deneme gövde' }, adet: e.qty, oncelik: e.priority, baslangic: e.start, teslim: e.due,
  durum: ({ taslak: 'taslak', serbest: 'planli', uretimde: 'basladi', tamam: 'bitti', iptal: 'iptal' } as const)[e.status], arsiv: false,
  parti: { ustEmirId: e.parentId === null ? null : Number(e.parentId), bolunmeSira: e.parentId === null ? null : 1, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null },
  kaynakRotaRevizyonId: null, emirTuru: 'seri', projeId: null, adimSayisi: 3, tamamAdim: 0, siradaki: { id: 701, opNo: 10, ad: 'Adım 1', durum: 'bekliyor', kaynak: null, istasyon: null }, aciklama: null, acilma: '2030-01-01T00:00:00Z', surum: e.surum,
  isEmirleri: [isEmri(1), isEmri(2), isEmri(3)], eski: null,
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('Bölme komutu sahibinin adımına çevrilir; uygunluğa Üretim Emirleri karar verir', () => {
  const kur = (durumlar: Array<'bekliyor' | 'calisiyor' | 'tamam'>, ek: Partial<AdimliEmirAyrintisi> = {}): AdimliEmirAyrintisi => ({
    ...ayrinti(emir(1)), isEmirleri: durumlar.map((d, i) => isEmri(i + 1, d)), ...ek,
  });
  const oku = (emirler: AdimliEmirAyrintisi[]) => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const e = emirler.find((x) => adres.endsWith(`/adimli-emirler/${String(x.id)}`));
      return e ? json(200, { emir: e }) : json(404, { kod: 'BULUNAMADI', mesaj: 'Emir bulunamadı.' });
    }));
  };
  const hazirla = (ad: string, girdi: Record<string, unknown>) => EMIR_KOMUTLARI[ad]!.hazirla(girdi);

  it('3576: iptal gövdesi bayraksız yalnız sürümdür; alt emirleriyle iptalde pencerenin gördüğü alt emirler gider', async () => {
    expect(await hazirla('emir-iptal', { id: 1, surum: 3 })).toEqual({ yol: '/adimli-emirler/1/iptal', govde: { surum: 3 } });
    expect((await hazirla('emir-iptal', { id: 1, surum: 3, altlariyla: true, altEmirIdleri: [4, 5] })).govde).toEqual({ surum: 3, altlariyla: true, altEmirIdleri: [4, 5] });
    const kapatilacakTalepler = [{ id: 'kimlik-1', surum: 2 }];
    expect((await hazirla('emir-iptal', { id: 1, surum: 3, kapatilacakTalepler })).govde).toEqual({ surum: 3, kapatilacakTalepler });
    await expect(hazirla('emir-iptal', { id: 1, surum: 3, altlariyla: true, altEmirIdleri: [0] })).rejects.toThrow('Geçersiz alt emir.');
  });


  // 5781: alt parçalı emirde ve "Rotayı güncelle"den sonra op numarası sırayla artmaz.
  it.each([
    ['son alt parçanın arkası', [1010, 1020, 10, 20], 1020, null, 1030],
    ['oraya ikinci ek', [1010, 1020, 1030, 10, 20], 1030, null, 1040],
    ['alt parçanın içi', [1010, 1020, 10, 20], 1010, null, 1015],
    ['güncellemenin eklediği adımın arkası', [10, 40, 20, 30], 40, null, 50],
    ['onun önü', [10, 40, 20, 30], 10, null, 15],
    ['partinin sonu: katılma adımından önce', [20], 20, { oplar: [10, 20, 30], katilma: 30 }, 25],
    ['partinin sonu: katılma adımının numarası küçük', [1020], 1020, { oplar: [1010, 1020, 10], katilma: 10 }, 1030],
    ['partide üst emrin numarası atlanır', [1020], 1020, { oplar: [1010, 1020, 1030, 1031, 10], katilma: 10 }, 1032],
    ['montaja taşan partide katılma adımının önü', [1020, 10], 10, { oplar: [1010, 1020, 10, 20], katilma: 20 }, 15],
    ['güncellenmiş emirden ayrılan partinin sonu', [40, 20], 20, { oplar: [10, 40, 20, 30], katilma: 30 }, 25],
    ['partide aradaki dolu numaranın yanı', [20], 20, { oplar: [10, 20, 25, 30], katilma: 30 }, 26],
  ] as const)('ek adım numarası: %s', async (_ad, oplar, oncekiOpNo, ust, beklenen) => {
    const adimlar = (l: readonly number[]) => l.map((opNo, i) => ({ ...isEmri(i + 1), opNo }));
    const e = kur([], { isEmirleri: adimlar(oplar) });
    oku(ust === null ? [e] : [{ ...e, parti: { ...e.parti!, ustEmirId: 9, birlesmeOpNo: ust.katilma } }, { ...e, id: 9, isEmirleri: adimlar(ust.oplar) }]);
    const g = { id: 1, surum: 3, tur: 'ek', ad: 'Ek', operasyonTipiId: 1, oncekiOpNo };
    expect((await hazirla('emir-ek-adim', g)).govde).toMatchObject({ oncekiOpNo, opNo: beklenen });
  });
  it('kola bölerken konan ek adım: katılma adımının numarası küçükse sınır değildir, öteki adımların numarası atlanır', async () => {
    const e = kur([], { isEmirleri: [10, 40, 20, 50].map((opNo, i) => ({ ...isEmri(i + 1), opNo })) });
    oku([e]);
    const ek = { tur: 'rework', sonra: 2, ad: 'Ek', operasyonTipiId: 1 };
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 3, ekAdimlar: [ek, ek] })).govde).toMatchObject({ ekAdimlar: [{ oncekiOpNo: 40, opNo: 51 }, { oncekiOpNo: 51, opNo: 61 }] });
    // Kolun ilk adımı montajın 10'uysa başa konan iş alt parçanın 1020'sinden değil sıfırdan sayılır.
    oku([kur([], { isEmirleri: [1010, 1020, 10, 20].map((opNo, i) => ({ ...isEmri(i + 1), opNo })) })]);
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 2, kolM: 4, ekAdimlar: [{ ...ek, sonra: null }] })).govde).toMatchObject({ ekAdimlar: [{ oncekiOpNo: null, opNo: 5 }] });
  });

  it('4282 D6: kolsuz bölme (eski parti yolu) istek göndermez; partiye bölme dağıtımladır', async () => {
    oku([kur(['bekliyor', 'bekliyor', 'bekliyor'])]);
    for (const g of [{}, { kolN: null }, { emirTuru: 'numune' }, { rotaId: 7 }]) {
      await expect(hazirla('emir-bol', { id: 1, adet: 2, surum: 3, ...g })).rejects.toThrow('Partilere bölme "Partilere dağıt" ile yapılır');
    }
    oku([kur([])]);
    await expect(hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 2 })).rejects.toThrow('Emrin adımı yok');
  });

  it('kol ayrılma adımından sonraki adımdan bölünür, katılma op numarası emrin adımındandır; çalışan adım ekranda engellenmez', async () => {
    oku([kur(['bekliyor', 'calisiyor', 'calisiyor'])]);
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 3 })).govde).toMatchObject({ adimSira: 2, birlesmeOpNo: 30 });
    await expect(hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 9 })).rejects.toThrow('Kolun katılma adımı bu emirde yok.');
  });

  it('3099: kolda seçilen tür gövdeye girer; seçilmezse alan gitmez ve sahibi üstün türünü yazar; kolda rota gitmez', async () => {
    oku([kur(['bekliyor', 'bekliyor', 'bekliyor'])]);
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 3, emirTuru: 'fai' })).govde).toMatchObject({ birlesmeOpNo: 30, emirTuru: 'fai' });
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 3, emirTuru: '' })).govde).not.toHaveProperty('emirTuru');
    expect((await hazirla('emir-bol', { id: 1, adet: 2, surum: 3, kolN: 1, kolM: 3, rotaId: 7 })).govde).not.toHaveProperty('rotaId');
  });

  it('4282: partilere dağıtım tek istekle gider; tür ve rota yalnız seçildiyse, sürümsüz ya da partisiz gitmez', async () => {
    const partiler = [{ adet: 50 }, { adet: 30, emirTuru: 'numune', rotaId: 7 }, { adet: 20, emirTuru: '', rotaId: 0 }];
    expect(await hazirla('emir-partilere-dagit', { id: 4, surum: 2, partiler })).toEqual({
      yol: '/adimli-emirler/4/partilere-dagit', govde: { surum: 2, partiler: [{ adet: 50 }, { adet: 30, emirTuru: 'numune', rotaId: 7 }, { adet: 20 }] }, tekrarKorumali: true,
    });
    await expect(hazirla('emir-partilere-dagit', { id: 4, partiler })).rejects.toThrow('Emrin ekrandaki sürümü bilinmiyor');
    await expect(hazirla('emir-partilere-dagit', { id: 4, surum: 2, partiler: [] })).rejects.toThrow('Partileri girin.');
    await expect(hazirla('emir-partilere-dagit', { id: 4, surum: 2, partiler: [{ adet: 0 }, { adet: 5 }] })).rejects.toThrow('Parti 1 adedi');
  });

  it('4323 D3b: parti teslimi ve teslim satırı yalnız doluysa gider', async () => {
    const partiler = [{ adet: 4, teslim: '2027-01-10', takvimId: 31 }, { adet: 6, teslim: '', takvimId: 0 }, { adet: 2, teslim: '2027-01-22' }];
    expect((await hazirla('emir-partilere-dagit', { id: 4, surum: 2, partiler })).govde).toEqual({
      surum: 2, partiler: [{ adet: 4, teslim: '2027-01-10', takvimId: 31 }, { adet: 6 }, { adet: 2, teslim: '2027-01-22' }],
    });
  });

  it('3099: alt emrin türü değişim komutu tür ve sürümle gider; tür seçilmeden gitmez', async () => {
    expect(await hazirla('emir-turu', { id: 9, emirTuru: 'stok', surum: 4 })).toEqual({ yol: '/adimli-emirler/9/emir-turu', govde: { emirTuru: 'stok', surum: 4 }, tekrarKorumali: true });
    await expect(hazirla('emir-turu', { id: 9, emirTuru: '', surum: 4 })).rejects.toThrow('Emir türünü seçin.');
  });

  it('durdur ve arşive al istek kimliğiyle gider (sahibinin ucu kimliksiz isteği reddeder); sürümsüz gitmez', async () => {
    expect(await hazirla('emir-arsive-al', { id: 9, surum: 4 })).toEqual({ yol: '/adimli-emirler/9/arsive-al', govde: { surum: 4, onay: true }, tekrarKorumali: true });
    await expect(hazirla('emir-arsive-al', { id: 9 })).rejects.toThrow('Emrin ekrandaki sürümü bilinmiyor');
  });

  it('katılma adımı ana emrin adımıdır; başlamış adım ekranda engellenmez', async () => {
    const parti = { ustEmirId: 1, bolunmeSira: 2, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: 30 };
    oku([kur(['tamam', 'calisiyor', 'bekliyor']), kur(['bekliyor'], { id: 9, parti })]);
    expect(await hazirla('emir-katilma', { id: 9, m: 2, surum: 4 })).toMatchObject({ yol: '/adimli-emirler/9/birlesme-plani', govde: { birlesmeOpNo: 20, surum: 4 } });
    await expect(hazirla('emir-katilma', { id: 9, m: 7, surum: 4 })).rejects.toThrow('Katılma adımı ana emirde yok.');
  });

  it('geri katmanın hedefi üst emirdir ve sürümü yazmadan önce okunur; ana emir ilerlemiş olsa da istek gider', async () => {
    const parti = { ustEmirId: 1, bolunmeSira: 1, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null };
    oku([kur(['tamam', 'calisiyor', 'bekliyor'], { surum: 7 }), kur(['bekliyor', 'bekliyor', 'bekliyor'], { id: 9, parti })]);
    expect(await hazirla('emir-birlestir', { id: 9, surum: 2 })).toMatchObject({ yol: '/adimli-emirler/1/birlestir', govde: { kaynakEmirId: 9, surum: 7, kaynakSurum: 2 } });
    await expect(hazirla('emir-birlestir', { id: 1, surum: 7 })).rejects.toThrow('Bu emir bir alt emir değil.');
  });
});

describe('Hatalı parçanın rework adımı (1034): adım Üretim Emirleri\'ne, şartnamesi Rota\'ya gider', () => {
  const hazirla = (ad: string, girdi: Record<string, unknown>) => EMIR_KOMUTLARI[ad]!.hazirla(girdi);
  const temel = { id: 9, isEmriId: 714, ad: ' Tekrar sökme ', operasyonTipiId: 3, surum: 5 };

  it('iç kaynakta süre gider, termin gitmez; fasonda süre boş, termin gün olarak gider', async () => {
    expect(await hazirla('emir-rework-adimi', { ...temel, kaynak: { tur: 'makine', id: 4 }, ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: 9 })).toEqual({
      yol: '/adimli-emirler/9/is-emirleri/714/rework-adimi', tekrarKorumali: true,
      govde: { ad: 'Tekrar sökme', operasyonTipiId: 3, kaynak: { tur: 'makine', id: 4 }, ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, aciklama: null, surum: 5 },
    });
    expect((await hazirla('emir-rework-adimi', { ...temel, kaynak: { tur: 'fason', id: 2 }, ayarSuresiDk: '10', terminGun: '7', aciklama: ' not ' })).govde)
      .toMatchObject({ kaynak: { tur: 'fason', id: 2 }, ayarSuresiDk: null, birimSureDk: null, terminGun: 7, aciklama: 'not' });
    expect((await hazirla('emir-rework-adimi', { ...temel, kaynak: { tur: 'fason', id: 2 }, terminGun: '' })).govde).toMatchObject({ terminGun: null });
  });

  it('geçersiz kaynak, termin, ad ve sürüm istek gitmeden reddedilir', async () => {
    await expect(hazirla('emir-rework-adimi', { ...temel, kaynak: { tur: 'depo', id: 1 } })).rejects.toThrow('Geçersiz kaynak türü.');
    await expect(hazirla('emir-rework-adimi', { ...temel, kaynak: { tur: 'fason', id: 2 }, terminGun: 400 })).rejects.toThrow('Termin 1-365 gün olmalı.');
    await expect(hazirla('emir-rework-adimi', { ...temel, ad: ' ' })).rejects.toThrow('Adım adı zorunlu.');
    await expect(hazirla('emir-rework-adimi', { ...temel, surum: undefined })).rejects.toThrow('sürümü bilinmiyor');
  });

  it('şartname listesi değerleriyle gider; boş liste sabitlemeyi kaldırır', async () => {
    expect(await hazirla('emir-rework-sartname', { id: 9, isEmriId: 714, surum: 6, sartnameler: [{ sartnameId: 31, degerler: { tork: '12' } }] })).toEqual({
      yol: '/rota/emirler/9/is-emirleri/714/sartnameler', tekrarKorumali: true, govde: { surum: 6, sartnameler: [{ sartnameId: 31, degerler: { tork: '12' } }] },
    });
    expect((await hazirla('emir-rework-sartname', { id: 9, isEmriId: 714, surum: 6, sartnameler: [] })).govde).toEqual({ surum: 6, sartnameler: [] });
    await expect(hazirla('emir-rework-sartname', { id: 9, isEmriId: 714, surum: 6, sartnameler: [{ sartnameId: 31, degerler: [] }] })).rejects.toThrow('Geçersiz şartname değerleri.');
    await expect(hazirla('emir-rework-sartname', { id: 9, isEmriId: 714, surum: 6 })).rejects.toThrow('Geçersiz şartname listesi.');
  });
});

describe('Risk N1: çok katmanlı emir formun önizlediği revizyondan açılır', () => {
  const rotalar = {
    urun: { id: 12, kod: 'ORN-0001', ad: 'Deneme mil' }, taslakAcilabilir: false, kartOperasyonlari: null,
    rotalar: [{ id: 1, ad: 'Standart', standart: true, emirTurleri: [], surum: 1 }, { id: 2, ad: 'ORN FAI', standart: false, emirTurleri: ['fai'], surum: 1 }],
    revizyonlar: [{ id: 10, rotaId: 1, durum: 'yururlukte' }, { id: 20, rotaId: 2, durum: 'yururlukte' }],
  };
  const getir = vi.fn(async () => json(200, rotalar));
  const ac = (ek: Record<string, unknown>) =>
    EMIR_KOMUTLARI['emir-ac']!.hazirla({ itemId: 12, qty: 5, cokKatmanli: true, stoktanDugumler: [], ...ek });

  it('parti emri başka türün rotasına düşürürse komut 409 ile durur, emre-kopyala hazırlanmaz', async () => {
    vi.stubGlobal('fetch', getir);
    await expect(ac({ tur: 'fai', onizlemeRevizyonId: 10 })).rejects.toMatchObject({ durum: 409, message: expect.stringMatching(/ORN FAI rotasıyla açılır; çok katmanlı emir için formda bu türü seçip/) });
  });

  it('önizlenen revizyon türün rotasıysa emir o revizyondan çok katmanlı açılır', async () => {
    vi.stubGlobal('fetch', getir);
    const k = await ac({ tur: 'fai', onizlemeRevizyonId: 20 });
    expect(k.yol).toBe('/rota/revizyonlar/20/emre-kopyala');
    expect(k.govde).toMatchObject({ cokKatmanli: true, emirTuru: 'fai' });
  });
});

describe('3438 a: eski revizyon gerekçesi emir gövdesine geçer', () => {
  const rotalar = {
    urun: { id: 12, kod: 'ORN-0001', ad: 'Deneme mil' }, taslakAcilabilir: false, kartOperasyonlari: null,
    rotalar: [{ id: 1, ad: 'Standart', standart: true, emirTurleri: [], surum: 1 }], revizyonlar: [{ id: 10, rotaId: 1, durum: 'yururlukte' }],
  };
  const ac = (ek: Record<string, unknown>) => EMIR_KOMUTLARI['emir-ac']!.hazirla({ itemId: 12, qty: 5, due: '2030-01-20', ...ek });

  it('rotalı ve rotasız gövdede kırpılmış gerekçe gider; boş gerekçe gönderilmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, rotalar)));
    const rotali = await ac({ eskiRevizyonGerekcesi: ' Müşteri R01 istedi ' });
    expect(rotali.yol).toBe('/rota/revizyonlar/10/emre-kopyala');
    expect(rotali.govde).toMatchObject({ eskiRevizyonGerekcesi: 'Müşteri R01 istedi' });
    const rotasiz = await ac({ rotasiz: true, eskiRevizyonGerekcesi: 'Müşteri R01 istedi' });
    expect(rotasiz.yol).toBe('/adimli-emirler/rotasiz');
    expect(rotasiz.govde).toMatchObject({ eskiRevizyonGerekcesi: 'Müşteri R01 istedi' });
    expect(Object.keys((await ac({ eskiRevizyonGerekcesi: '   ' })).govde as object)).not.toContain('eskiRevizyonGerekcesi');
  });
});
