import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimCikanlari, adimDurumu, benimMi, cikanParca, gecikecekMi, girenAdet, girenElde, kalanAdet, malzemeOzeti, takipEylemleri, takipSirasi, takipSutunu, type CikanAdimi, type TakipGirdisi,
} from './is-takibi-kurallar.ts';

const girdi = (g: Partial<TakipGirdisi> = {}): TakipGirdisi => ({ malzemeId: 1, kod: 'HM-1', ad: 'Çubuk', birim: 'kg', birAdet: '2.500', gereken: '100.000', istasyonda: '0', tasinan: false, istek: null, yerler: [], ...g });
const ozet = (girdiler: TakipGirdisi[] | null, g: { kalan?: number; cekilebilir?: boolean; yolda?: [number, { miktar: number; sayi: number }][] } = {}) =>
  malzemeOzeti({ kalan: g.kalan ?? 40, istasyonId: 7, cekilebilir: g.cekilebilir ?? true, girdiler, yolda: new Map(g.yolda ?? []) });

describe('iş panosu kuralları', () => {
  test('benim işim: atandığım makinedeki, bana verilen, şu an çalıştığım; başkasının makinesi ve kişisi değil', () => {
    const ben = { kisiId: 5, makineler: new Set([11]), calistigi: new Set([900]) };
    assert.equal(benimMi({ isEmriId: 1, makineler: [11], kisiler: [] }, ben), true);
    assert.equal(benimMi({ isEmriId: 1, makineler: [], kisiler: [5] }, ben), true);
    assert.equal(benimMi({ isEmriId: 900, makineler: [12], kisiler: [] }, ben), true);
    assert.equal(benimMi({ isEmriId: 1, makineler: [12], kisiler: [6] }, ben), false);
    assert.equal(benimMi({ isEmriId: 1, makineler: [12, 11], kisiler: [] }, ben), true, 'bölünmüş işin bir payı benim makinemde');
  });

  test('sütun: çalışan Şimdi; önceki adımı süren Önceki adımda; malzemesi elde olan Başlayabilir, olmayan Malzeme bekliyor', () => {
    const s = (calisiyor: boolean, baslatilabilir: boolean, elde: number | null, kalan = 10) => takipSutunu({ calisiyor, baslatilabilir, malzeme: { elde }, kalan });
    assert.equal(s(true, false, 0), 'simdi', 'malzeme gelmeden başlamış iş de Şimdi sütunundadır');
    assert.equal(s(false, false, 10), 'onceki');
    assert.equal(s(false, true, 3), 'baslayabilir', 'bir parçaya yeten malzeme başlamaya yeter');
    assert.equal(s(false, true, 0), 'malzeme');
    assert.equal(s(false, true, null), 'baslayabilir', 'bilinmeyen malzeme eksik sayılmaz');
    assert.equal(takipSutunu({ calisiyor: false, baslatilabilir: true, malzeme: null, kalan: 10 }), 'baslayabilir');
    // Gönderilmemiş iş yalnız "Başlayabilir"in yerine geçer; çalışan, önceki adımı süren ve malzemesi olmayan iş yerinde kalır.
    const g = (ek: Partial<Parameters<typeof takipSutunu>[0]>) => takipSutunu({ calisiyor: false, baslatilabilir: true, malzeme: null, kalan: 10, gonderilmedi: true, ...ek });
    assert.deepEqual([g({}), g({ calisiyor: true }), g({ baslatilabilir: false }), g({ malzeme: { elde: 0 } })], ['gonderilmedi', 'simdi', 'onceki', 'malzeme']);
  });

  describe('düğmeler', () => {
    const bos = { gelenSayisi: 0, istenecek: null };
    const istenecek = { malzemeId: 1, kod: null, ad: null, birim: null, birAdet: '1', adet: 4 };
    const taban = { benim: true, istasyonum: true, terminal: true, verilecek: 0 };
    test('ana düğme (ilk): çalışan işe geç; malzemesi yolda olan teslim al; eksiği olan iste; hazır olan aç; önceki sürüyorsa yok', () => {
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'simdi', malzeme: { gelenSayisi: 1, istenecek } }), ['gec', 'teslim-al', 'iste']);
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'malzeme', malzeme: { gelenSayisi: 2, istenecek } }), ['teslim-al', 'iste']);
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'malzeme', malzeme: { gelenSayisi: 0, istenecek } }), ['iste']);
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'malzeme', malzeme: bos }), [], 'eksik ama açık isteği var: istenecek null, düğme yok');
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'baslayabilir', malzeme: { gelenSayisi: 0, istenecek } }), ['ac', 'iste']);
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'onceki', malzeme: { gelenSayisi: 0, istenecek } }), []);
    });
    test('gönderilmemiş iş açılmaz ama malzemesi önden istenir ve teslim alınır', () => {
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'gonderilmedi', malzeme: { gelenSayisi: 1, istenecek } }), ['teslim-al', 'iste']);
    });
    test('önceki adımı süren işte istasyona gelmiş teslim alınır, malzeme istenmez', () => {
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'onceki', malzeme: { gelenSayisi: 1, istenecek } }), ['teslim-al']);
    });
    test('istasyonumun işinde yalnız malzeme düğmeleri; başkasının işinde hiçbiri; terminali açamayan işi açamaz', () => {
      const m = { gelenSayisi: 1, istenecek };
      assert.deepEqual(takipEylemleri({ ...taban, benim: false, sutun: 'simdi', malzeme: m, verilecek: 3 }), ['teslim-al', 'iste', 'teslim-et']);
      assert.deepEqual(takipEylemleri({ ...taban, benim: false, istasyonum: false, sutun: 'simdi', malzeme: m, verilecek: 3 }), []);
      assert.deepEqual(takipEylemleri({ ...taban, terminal: false, sutun: 'baslayabilir', malzeme: bos }), []);
    });
    test('malzeme yetkisi yoksa malzeme düğmeleri gelmez, iş yine açılır', () => {
      assert.deepEqual(takipEylemleri({ ...taban, sutun: 'baslayabilir', malzeme: null, verilecek: 5 }), ['ac']);
    });
  });

  describe('malzeme özeti (adetlik)', () => {
    test('elde: en kısıtlı girdinin yettiği adet; kg ve metre adede çevrilir, emre verilmiş pay sayılır', () => {
      const m = ozet([girdi({ istasyonda: '50' }), girdi({ malzemeId: 2, birim: 'adet', birAdet: '1', istasyonda: '5', emreVerilen: '3' })]);
      assert.deepEqual([m.durum, m.elde, m.eksik], ['okundu', 8, 32]);
    });
    test('yolda ve önceki istasyonda bekleyen gelecektir; depodaki, emrin olmayan ve kendi istasyonundaki değil', () => {
      const yer = { konum: 'X', miktar: '6', istasyonId: 8, buEmrin: true };
      const m = ozet([girdi({ birAdet: '1', istasyonda: '4', tasinan: true, yerler: [yer, { ...yer, istasyonId: null }, { ...yer, buEmrin: false }, { ...yer, istasyonId: 7 }] })],
        { yolda: [[1, { miktar: 10, sayi: 2 }]] });
      assert.deepEqual([m.elde, m.gelecek, m.eksik, m.gelenSayisi], [4, 16, 20, 3]);
    });
    test('önceki adım yol vermeden önceki istasyondaki parça gelecek sayılmaz, yoldaki sayılır', () => {
      const g = girdi({ birAdet: '1', tasinan: true, yerler: [{ konum: 'X', miktar: '6', istasyonId: 8, buEmrin: true }] });
      assert.deepEqual([ozet([g], { cekilebilir: false }).gelecek, ozet([g], { cekilebilir: false }).gelenSayisi], [0, 0]);
      assert.equal(ozet([g], { cekilebilir: false, yolda: [[1, { miktar: 2, sayi: 1 }]] }).gelecek, 2);
    });
    test('istenecek: kalan işe yetmeyen, açık isteği olmayan en kısıtlı girdi; önceki adımın parçası depodan istenmez', () => {
      const acik = { id: 3, no: 'MI-3', durum: 'acik' };
      const az = girdi({ malzemeId: 2, birAdet: '1', istasyonda: '10' });
      assert.deepEqual([ozet([girdi({ istasyonda: '50' }), az]).istenecek?.malzemeId, ozet([girdi({ istasyonda: '50' }), az]).istenecek?.adet], [2, 30]);
      const istekli = ozet([{ ...az, istek: acik }]);
      assert.deepEqual([istekli.istenecek, istekli.acikIstek, istekli.eksik], [null, acik, 30]);
      assert.equal(ozet([{ ...az, istek: { ...acik, durum: 'iptal' } }]).istenecek?.malzemeId, 2, 'iptal edilen istek yeniden istenir');
      assert.equal(ozet([{ ...az, istek: { ...acik, durum: 'teslim' } }]).istenecek?.malzemeId, 2);
      assert.equal(ozet([{ ...az, tasinan: true }]).istenecek, null);
      assert.equal(ozet([az], { kalan: 10 }).istenecek, null, 'kalan işe yetiyor');
    });
    test('okunamayan ve girdisi olmayan iş ayrılır; sayı null, sıfır değil', () => {
      assert.deepEqual([ozet(null).durum, ozet(null).elde, ozet(null).eksik], ['okunamadi', null, null]);
      assert.deepEqual([ozet([]).durum, ozet([]).elde], ['girdi-yok', null]);
      assert.equal(ozet([girdi({ birAdet: '0' })]).elde, null, 'bir adetliği bilinmeyen girdi');
    });
  });

  test('sayılar: kalan hedeften işleneni düşer; giren = biten + hatalı + eldekinin kalana yeten kısmı', () => {
    assert.equal(kalanAdet(40, 32), 8);
    assert.equal(kalanAdet(10, 12), 0);
    assert.equal(girenAdet({ durum: 'calisiyor', biten: 31, hatali: 1, kalan: 8, elde: 5 }), 37);
    assert.equal(girenAdet({ durum: 'calisiyor', biten: 31, hatali: 1, kalan: 8, elde: 100 }), 40, 'fazla malzeme girene yazılmaz');
    assert.equal(girenAdet({ durum: 'calisiyor', biten: 31, hatali: 1, kalan: 8, elde: null }), null);
    assert.equal(girenAdet({ durum: 'tamam', biten: 39, hatali: 1, kalan: 0, elde: null }), 40);
  });

  test('girene sayılan: önceki adımın parçası, yoksa ana malzeme; yan malzemenin eksiği gireni düşürmez, okunamayan null', () => {
    const yan = girdi({ malzemeId: 2, birAdet: '1', istasyonda: '3' });
    assert.equal(girenElde(ozet([yan, girdi({ malzemeId: 3, birAdet: '1', istasyonda: '20', tasinan: true })])), 20);
    assert.equal(girenElde(ozet([girdi({ istasyonda: '25' }), yan])), 10, 'ilk adımda 25 kg / 2,5');
    assert.equal(girenElde(ozet(null)), null);
    assert.equal(girenElde(ozet([])), null);
    assert.equal(girenElde(null), null);
  });

  test('5437 T6: kalan iş için gereken eldeyse kalan adedin hepsi elde sayılır; yolda gelenle yetiyorsa istenecek yoktur', () => {
    const pay = (istasyonda: string, gereken = '1.75') => girdi({ birAdet: '0.018', gereken, istasyonda });
    assert.equal(ozet([pay('1.75')], { kalan: 100 })?.elde, 100);
    assert.equal(ozet([pay('1.749')], { kalan: 100 })?.elde, 97);
    assert.equal(ozet([pay('1.487', '1.487')], { kalan: 85 })?.elde, 85);
    assert.equal(ozet([pay('1.75')], { kalan: 100 })?.istenecek, null);
    assert.equal(ozet([pay('0.75')], { kalan: 100, yolda: [[1, { miktar: 1, sayi: 1 }]] })?.istenecek, null);
    assert.equal(girenElde(ozet([pay('1.75')], { kalan: 100 }), 100), 100);
    assert.equal(girenElde(ozet([pay('1.749')], { kalan: 100 }), 100), 97);
  });

  describe('çıkan', () => {
    const adim = (a: Partial<CikanAdimi> & { isEmriId: number }): CikanAdimi => ({ istasyonId: a.isEmriId, fason: false, biten: 0, gonderilen: null, oncekiler: a.isEmriId === 1 ? [] : [a.isEmriId - 1], ...a });
    const t = (l: [number, number][], baskaMalzeme = false) => new Map(l.map(([i, adet]) => [i, { adet, baskaMalzeme }]));
    test('istasyondan verilen, bitenini aşmaz; aynı istasyona iki kez uğrayan emirde rota sırasıyla paylaşılır', () => {
      assert.deepEqual([...adimCikanlari([adim({ isEmriId: 1, biten: 31 }), adim({ isEmriId: 2 })], t([[1, 20]]))], [[1, 20], [2, 0]]);
      const iki = [adim({ isEmriId: 1, istasyonId: 9, biten: 10 }), adim({ isEmriId: 2, biten: 6 }), adim({ isEmriId: 3, istasyonId: 9, biten: 5 })];
      assert.deepEqual([...adimCikanlari(iki, t([[9, 12], [2, 6]]))], [[1, 10], [2, 6], [3, 2]]);
    });
    test('sonraki adımı aynı istasyondaysa parça ayrılmaz: null; fasona gönderilen çıkandır; fason adımda null', () => {
      assert.deepEqual([...adimCikanlari([adim({ isEmriId: 1, istasyonId: 9, biten: 4 }), adim({ isEmriId: 2, istasyonId: 9 })], t([]))], [[1, null], [2, 0]]);
      assert.deepEqual([...adimCikanlari([adim({ isEmriId: 1, biten: 8 }), adim({ isEmriId: 2, istasyonId: null, fason: true, gonderilen: 6 })], t([]))], [[1, 6], [2, null]]);
    });
    test('5430: işlenmiş parça binde bir az dursa da tam sayılır; çubuğun kendisinde eksik pay parça sayılmaz', () => {
      const elde = (tasinan: boolean) => girenElde({ elde: null, satirlar: [{ tasinan, birAdet: '0.0175', elde: '0.437' }] } as unknown as Parameters<typeof girenElde>[0]);
      assert.deepEqual([elde(true), elde(false)], [25, 24]);
    });
    test('5430: teslimin parça sayısı; çubuğun payı kadar duran parça çubukla değil parçayla sayılır', () => {
      const p = (g: Partial<Parameters<typeof cikanParca>[0]>) => cikanParca({ malzemeId: 2, statuId: 5, miktar: '1.750', birim: 'Adet', birAdet: 0.0175, ...g }, 9);
      assert.deepEqual([p({}), p({ miktar: '0.438' }), p({ miktar: '0.017' }), p({ miktar: '0.990', birAdet: 0.0033 }), p({ miktar: '20', birAdet: 1 }), p({ malzemeId: 9, statuId: null, miktar: '7', birAdet: undefined })], [100, 25, 1, 300, 20, 7]);
      assert.deepEqual([p({ statuId: null }), p({ birAdet: undefined }), p({ birim: 'kg' }), p({ birim: null })], [null, null, null, null], 'çubuğun kendisi, oranı bilinmeyen ve kilogram: sayı uydurulmaz');
    });
    test('istasyondan yalnız başka malzeme çıkmışsa adet bilinmez: null', () => {
      assert.deepEqual([...adimCikanlari([adim({ isEmriId: 1, biten: 4 })], t([[1, 0]], true))], [[1, null]]);
    });
  });

  test('gecikecek: plan bitişi termin gününden (tesis günü) sonraysa; biri yoksa bilinmez', () => {
    assert.equal(gecikecekMi('2026-03-10T20:30:00.000Z', '2026-03-10'), false, 'tesis saatiyle 23:30, aynı gün');
    assert.equal(gecikecekMi('2026-03-10T21:30:00.000Z', '2026-03-10'), true, 'tesis saatiyle ertesi gün 00:30');
    assert.equal(gecikecekMi(null, '2026-03-10'), null);
    assert.equal(gecikecekMi('2026-03-10T20:30:00.000Z', null), null);
  });

  test('sıra planlanan başlangıç, plansız sonda; eşitte emir ve OP', () => {
    const s = (baslar: string | null, emirId: number, opNo: number) => ({ baslar, emirId, opNo });
    const l = [s(null, 1, 10), s('2026-03-11T06:00:00Z', 3, 20), s('2026-03-11T06:00:00Z', 3, 10), s('2026-03-10T06:00:00Z', 9, 10)];
    assert.deepEqual([...l].sort(takipSirasi).map((x) => [x.emirId, x.opNo]), [[9, 10], [3, 10], [3, 20], [1, 10]]);
  });

  test('adım durumu çalışma hâlini taşır', () => {
    assert.deepEqual([adimDurumu('calisiyor', 'durdu'), adimDurumu('calisiyor', null), adimDurumu('bekliyor', null), adimDurumu('tamam', null)], ['durdu', 'calisiyor', 'bekliyor', 'tamam']);
  });
});
