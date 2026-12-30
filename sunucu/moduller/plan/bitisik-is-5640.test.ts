import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { cakisirMi, kilitCakisani, ustUsteBinerMi } from './kurallar.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5640: çalışan işin bittiği anda başlayan iş üst üste binmez. Çalışan işin bitişi okuma anından hesaplanır, arkadaki işin başlangıcı saklanan
// milisaniyedir; aradaki hesap artığı canlıya almayı bazen "üst üste biniyor" diye durduruyordu. Veriler uydurmadır.
const DK = 60_000, MS = 1 / DK;

describe('üst üste binme: bitişik iş (5640), saf', () => {
  const calisan = (bitis: number) => ({ baslangic: 0, bitis });
  test('canlıda ölçülen beş hesap artığı ve milisaniyenin altı bitişiktir', () => {
    for (const [bas, bitis] of [[149.4338, 149.43380000000002], [148.45305, 148.45305000000002], [141.89048333333332, 141.89048333333335], [146.87515, 146.87515000000002], [144.55578333333332, 144.55578333333335], [100, 100 + 0.9 * MS]] as const) {
      const sonraki = { baslangic: bas, bitis: bas + 60 };
      assert.equal(cakisirMi(calisan(bitis), sonraki), true, 'paysız karşılaştırma artığı çakışma sayardı');
      assert.deepEqual([ustUsteBinerMi(calisan(bitis), sonraki), ustUsteBinerMi(sonraki, calisan(bitis))], [false, false], String(bas));
    }
  });
  test('iki milisaniye ve bir dakika bindirme, iç içe iş ve başka işin içindeki sıfır süreli iş üst üstedir', () => {
    for (const [a, b] of [[calisan(100 + 2 * MS), { baslangic: 100, bitis: 160 }], [calisan(101), { baslangic: 100, bitis: 160 }], [calisan(100), { baslangic: 20, bitis: 30 }], [calisan(100), { baslangic: 50, bitis: 50 }]] as const) {
      assert.deepEqual([ustUsteBinerMi(a, b), ustUsteBinerMi(b, a)], [true, true]);
    }
  });
  test('kilitli işe bitişik kilit geçer, bir dakika binen geçmez', () => {
    const kaynak = { tur: 'makine' as const, id: 1 }, kilitli = [{ isEmriId: 7, araliklar: [{ kaynak, baslangic: 0, bitis: 149.43380000000002 }] }];
    assert.equal(kilitCakisani([{ kaynak, baslangic: 149.4338, bitis: 200 }], kilitli), null);
    assert.equal(kilitCakisani([{ kaynak, baslangic: 148.4338, bitis: 200 }], kilitli), 7);
  });
});

describe('plan (gerçek PostgreSQL): çalışan işin bitişinde başlayan iş canlıya alınır (5640)', () => {
  const { c, vt, istek, tamam, isEmirleriAc, yeniAdim, taslaktaOner, planOku, yer, durum, isEmriKomutu } = planTestOrtami();
  // Sonuç okuma anının milisaniyesine bağlı olduğundan anlar elle verilir. Gün dündür: taslağın açılma anını veritabanının saati yazar, çalışan iş
  // ondan önce başlamış olmalıdır.
  // saat-serbest: saat 10.00'a sabittir, yalnız gün gerçektir
  const dun10 = Date.parse(`${tesisGunu(Date.now() - 24 * 60 * DK)}T10:00:00+03:00`);
  const saat = (ms: number) => { mock.timers.setTime(dun10 + ms); };
  before(() => { mock.timers.enable({ apis: ['Date'], now: dun10 }); });
  after(() => { mock.timers.reset(); });
  const canliyaAl = async (p: PlanCevabi) => {
    const t = p.taslak!;
    const surum = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(t.id)}/onaya-gonder`, { surum: t.surum })).senaryolar.find((x) => x.id === t.id)!.surum;
    return istek(c.mudur, 'POST', `/plan/senaryolar/${String(t.id)}/canliya-al`, { surum, cakismalariKabul: true, kapaliSaatKabul: [sonrakiIs] });
  };
  let sonrakiIs = 0;

  test('okuma anı ne olursa olsun bitişik iş alınır; bir dakika binen reddedilir (iş taslaktan önce de sonra da başlamış olsa)', async () => {
    const { makineA } = durum();
    const adim = () => yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 0, birimSureDk: 6.17 });
    const [calisan] = await isEmirleriAc([adim()]) as [number], [sonraki] = await isEmirleriAc([adim()]) as [number];
    sonrakiIs = sonraki;
    const ilk = await canliyaAl(await taslaktaOner());
    assert.equal(ilk.statusCode, 200, ilk.body);
    await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [calisan, new Date()]));
    const bitis = Date.parse(yer(await planOku(), calisan).bitis);
    let taslakAcilma: Date | null = null;
    // Taslakta arkadaki iş, çalışan işin bitişinden fark kadar önce başlar.
    const dene = async (fark: number) => {
      const p = await taslaktaOner();
      await vt().tx((db) => db.sorgu('UPDATE plan_senaryo_yerlesimi SET baslangic = $3, bitis = $4 WHERE senaryo_id = $1 AND is_emri_id = $2',
        [p.taslak!.id, sonraki, new Date(bitis - fark), new Date(bitis - fark + 60 * DK)]));
      if (taslakAcilma) await vt().tx((db) => db.sorgu('UPDATE plan_senaryosu SET acilma = $2 WHERE id = $1', [p.taslak!.id, taslakAcilma]));
      return canliyaAl(await planOku(p.taslak!.id));
    };
    // Sunucunun hesabı: başlangıç ve süre okuma anına göre dakikadır, arkadaki işin yeri saklanan milisaniyedir. Artık yalnız bazı anlarda çıkar.
    const artikli = (ms: number) => -ms / DK + (bitis - dun10) / DK > (bitis - dun10 - ms) / DK;
    const anlar = Array.from({ length: 4000 }, (_, i) => 1000 + i * 7).filter(artikli).slice(0, 5);
    assert.equal(anlar.length, 5, 'hesap artığı çıkan beş an bulunur');
    // Elle taşıma: çalışan işin bittiği ana konur, bir dakika öncesine konmaz.
    const tasi = async (ms: number) => { const p = await taslaktaOner(); return isEmriKomutu(p, sonraki, 'tasi', { kaynak: yer(p, sonraki).kaynak, baslangic: new Date(ms).toISOString() }); };
    for (const an of anlar.slice(0, 2)) { saat(an); const r = await tasi(bitis); assert.equal(r.statusCode, 200, r.body); }
    const binenTasima = await tasi(bitis - DK);
    assert.equal(binenTasima.statusCode, 409, binenTasima.body);
    assert.match(binenTasima.body, /aynı zamana yerleşmiş başka iş var/u);
    const sonuclar: string[] = [];
    for (const an of anlar) { saat(an); const r = await dene(0); sonuclar.push(r.statusCode === 200 ? 'alındı' : r.body); }
    assert.deepEqual(sonuclar, anlar.map(() => 'alındı'));
    const binen = await dene(DK);
    assert.equal(binen.statusCode, 409, binen.body);
    assert.match(binen.body, /üst üste biniyor/u);
    // İş taslak açıldıktan sonra başlamışsa önce o denetim bakar (984 a): bitişik işte uyarı çıkmaz, bir dakika binende çıkar.
    taslakAcilma = new Date(dun10 - 60 * DK);
    // Yeri değişmeyen işe bakılmadığından önce yarım saat sonraya alınır.
    for (const an of anlar.slice(0, 2)) { saat(an); for (const fark of [-30 * DK, 0]) { const r = await dene(fark); assert.equal(r.statusCode, 200, r.body); } }
    const uyari = await dene(DK);
    assert.equal(uyari.statusCode, 409, uyari.body);
    assert.match(uyari.body, /Taslak açıldıktan sonra başlayan iş var/u);
  });
});
