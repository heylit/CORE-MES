import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  IADE_GERI_GITTI, IADE_KARARI_ACIKLAMASIZ, IADE_KARARI_BOS, IADE_KARARI_NEDENSIZ, IADE_SIPARISI_KAPALI, iadeEkli, iadeHali, iadeKarariReddi, kalemIadesi, kalemKalani, tasinanKarar, yerineAdayi,
  type IadeGirdisi, type IadeKarari,
} from './kurallar.ts';

const an = (gun: number): string => `2099-01-${String(gun).padStart(2, '0')}T10:00:00Z`;
const karar = (gonderilecek: number, gonderilmeyecek = 0, neden: IadeKarari['neden'] = null, gun = 10): IadeKarari => ({
  gonderilecek, gonderilmeyecek, neden: gonderilmeyecek > 0 ? neden ?? 'musteri_istemiyor' : null, baslangic: gonderilecek > 0 ? an(gun) : null,
});
const iade = (miktar: number, k: IadeKarari | null = null, x: Partial<IadeGirdisi> = {}): IadeGirdisi => ({ takvimId: null, miktar, geriGonderilen: 0, karar: k, ...x });
const sevk = (adet: number, gun: number, takvimId: number | null = null) => ({ takvimId, adet, zaman: an(gun) });
function kalem(miktar: number, sevkler: ReturnType<typeof sevk>[], iadeler: IadeGirdisi[]) {
  const i = kalemIadesi(iadeler, sevkler);
  return { ...kalemKalani(miktar, sevkler.reduce((t, s) => t + s.adet, 0), i), bekleyen: i.bekleyen, yerineGiden: i.yerineGiden, yerineBekleyen: i.yerineBekleyen };
}

describe('5818 iade edilen parçanın siparişteki hesabı', () => {
  const yedi = [sevk(7, 1)];
  it('K1-K4: kalan, karara göre değişir', () => {
    assert.deepEqual(kalem(12, yedi, [iade(2)]), { kalan: 5, fazla: 0, bekleyen: 2, yerineGiden: 0, yerineBekleyen: 0 });
    assert.deepEqual(kalem(12, yedi, [iade(2, karar(2))]), { kalan: 7, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 2 });
    assert.deepEqual(kalem(12, yedi, [iade(2, karar(0, 2))]), { kalan: 5, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 0 });
    assert.deepEqual(kalem(12, yedi, [iade(2, karar(1, 1))]), { kalan: 6, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 1 });
  });
  it('yerine giden: karardan sonraki sevk önce iadenin yerine sayılır, önceki sayılmaz', () => {
    assert.deepEqual(kalem(12, [...yedi, sevk(2, 11)], [iade(2, karar(2))]), { kalan: 5, fazla: 0, bekleyen: 0, yerineGiden: 2, yerineBekleyen: 0 });
    assert.deepEqual(kalem(12, [...yedi, sevk(5, 11)], [iade(2, karar(2))]), { kalan: 2, fazla: 0, bekleyen: 0, yerineGiden: 2, yerineBekleyen: 0 });
    assert.equal(kalem(12, [...yedi, sevk(2, 9)], [iade(2, karar(2))]).yerineGiden, 0);
    // İki iade aynı sevki paylaşamaz.
    assert.deepEqual(kalem(12, [...yedi, sevk(3, 11)], [iade(2, karar(2)), iade(2, karar(2))]).yerineBekleyen, 1);
  });
  it('K5, K5a, K5c, K5d, K5e: müşteriye geri gönderilen adet karardan düşer', () => {
    assert.deepEqual(kalem(12, yedi, [iade(2, null, { geriGonderilen: 2 })]), { kalan: 5, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 0 });
    assert.equal(kalem(12, yedi, [iade(2, null, { geriGonderilen: 1 })]).bekleyen, 1);
    assert.deepEqual(kalem(12, yedi, [iade(2, karar(2), { geriGonderilen: 2 })]), { kalan: 5, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 0 });
    assert.equal(kalem(12, [sevk(12, 1), sevk(2, 11)], [iade(2, karar(2), { geriGonderilen: 2 })]).fazla, 2);
    assert.equal(kalem(12, yedi, [iade(2, karar(0, 2), { geriGonderilen: 1 })]).kalan, 5);
    // Karar kalan adedi aşarsa önce yenisi gönderilecek adet azalır.
    assert.deepEqual(iadeHali({ miktar: 3, geriGonderilen: 2, karar: karar(1, 2) }), { donen: 1, gonderilecek: 0, gonderilmeyecek: 1, bekleyen: 0 });
  });
  it('K8: fazla gönderilip dönen adet siparişin kalanını azaltmaz', () => {
    assert.deepEqual(kalem(12, [sevk(13, 1)], [iade(2, karar(1, 1, 'fazla_gonderilmisti'))]), { kalan: 1, fazla: 0, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 1 });
  });
  it('K10a: karardan önce giden fazla, "gönderilmeyecek" denince fazla kalır', () => {
    assert.deepEqual(kalem(12, [sevk(14, 1)], [iade(2, karar(0, 2))]), { kalan: 0, fazla: 2, bekleyen: 0, yerineGiden: 0, yerineBekleyen: 0 });
  });
  it('K11, K19: yerine gidenin iadesi ayrı sayılır; kesirli miktar yuvarlanır', () => {
    assert.deepEqual(kalem(12, [...yedi, sevk(2, 11)], [iade(2, karar(2)), iade(1)]), { kalan: 5, fazla: 0, bekleyen: 1, yerineGiden: 2, yerineBekleyen: 0 });
    assert.deepEqual(kalem(10.3, [sevk(10.3, 1), sevk(0.1, 11)], [iade(0.3, karar(0.2, 0.1))]), { kalan: 0.1, fazla: 0, bekleyen: 0, yerineGiden: 0.1, yerineBekleyen: 0.1 });
  });
  it('K15: ek, iadenin geldiği teslim satırına; satırı bilinmeyen son satıra yazılır', () => {
    const takvim = [{ id: 1, adet: '4' }, { id: 2, adet: '8' }];
    const ek = (takvimId: number | null) => iadeEkli({ miktar: '12', takvim }, kalemIadesi([iade(2, karar(2), { takvimId })], []));
    assert.deepEqual(ek(1), { miktar: '14', takvim: [{ id: 1, adet: '6' }, { id: 2, adet: '8' }] });
    assert.deepEqual(ek(null), { miktar: '14', takvim: [{ id: 1, adet: '4' }, { id: 2, adet: '10' }] });
    assert.deepEqual(iadeEkli({ miktar: '12', takvim }, undefined), { miktar: '12', takvim });
  });
  it('K16b, K16d: üretilen kalemde aday, gönderilecek adettir; emirden giden siparişi doldurduysa azalır', () => {
    const i = kalemIadesi([iade(2, karar(2))], []);
    assert.equal(yerineAdayi(12, i, 7), 2);
    assert.equal(yerineAdayi(12, i, 12), 2);
    assert.equal(yerineAdayi(12, i, 13), 1);
    assert.equal(yerineAdayi(12, i, 14), 0);
  });
});

describe('5818 karar', () => {
  const g = (x: Partial<Parameters<typeof iadeKarariReddi>[0]>) => ({ gonderilecek: 0, gonderilmeyecek: 0, neden: null, aciklama: null, ...x });
  const x = { donen: 2, tam: true, birim: 'adet', kapali: false };
  it('eksik, aşan, kesirli ve kapalı siparişte gönderilecek reddedilir', () => {
    assert.equal(iadeKarariReddi(g({}), x)?.mesaj, IADE_KARARI_BOS);
    assert.match(iadeKarariReddi(g({ gonderilecek: 3 }), x)?.mesaj ?? '', /dönen 2 adet/);
    assert.match(iadeKarariReddi(g({ gonderilecek: 0.5 }), x)?.mesaj ?? '', /tam sayı/);
    assert.equal(iadeKarariReddi(g({ gonderilecek: 0.5 }), { ...x, tam: false, birim: 'kg' }), null);
    assert.equal(iadeKarariReddi(g({ gonderilmeyecek: 1 }), x)?.mesaj, IADE_KARARI_NEDENSIZ);
    assert.equal(iadeKarariReddi(g({ gonderilmeyecek: 1, neden: 'diger' }), x)?.mesaj, IADE_KARARI_ACIKLAMASIZ);
    assert.equal(iadeKarariReddi(g({ gonderilecek: 1 }), { ...x, kapali: true })?.mesaj, IADE_SIPARISI_KAPALI);
    assert.equal(iadeKarariReddi(g({ gonderilmeyecek: 2, neden: 'ayri_siparis' }), { ...x, kapali: true }), null);
    assert.equal(iadeKarariReddi(g({ gonderilecek: 1 }), { ...x, donen: 0 })?.mesaj, IADE_GERI_GITTI);
  });
  it('K9: düzeltilen belgede karar yeni adede iner, önce gönderilecek azalır', () => {
    assert.deepEqual(tasinanKarar({ gonderilecek: 2, gonderilmeyecek: 0 }, 1), { gonderilecek: 1, gonderilmeyecek: 0, kalan: { gonderilecek: 1, gonderilmeyecek: 0 } });
    assert.deepEqual(tasinanKarar({ gonderilecek: 1, gonderilmeyecek: 1 }, 1), { gonderilecek: 0, gonderilmeyecek: 1, kalan: { gonderilecek: 1, gonderilmeyecek: 0 } });
    assert.deepEqual(tasinanKarar({ gonderilecek: 1, gonderilmeyecek: 1 }, 5), { gonderilecek: 1, gonderilmeyecek: 1, kalan: { gonderilecek: 0, gonderilmeyecek: 0 } });
  });
});
