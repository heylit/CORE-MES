import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { rolDuzenleGovdesi, rolEkleGovdesi } from '#paylasilan/sozlesme/kisiler.ts';
import {
  ILETILER, acilisSayfasiGecerli, kopyalamaReddi, ozelRolReddi, rolAdiGecerli, rolAdiniDuzelt, rolKoduKoku, rolYonetmeReddi,
} from './kurallar.ts';

describe('ekrandan açılan rolün kuralları (KS-12)', () => {
  test('ad: baştaki, sondaki ve aradaki fazla boşluk gider; harfsiz ve rakamsız ad geçmez', () => {
    assert.equal(rolAdiniDuzelt('  Satın   Alma\tAsistanı '), 'Satın Alma Asistanı');
    assert.equal(rolAdiGecerli('3. vardiya'), true);
    assert.equal(rolAdiGecerli('---'), false);
  });

  test('kod kökü veritabanı desenine uyar: ön ekli, Türkçe harfsiz, sondaki alt çizgi yok; harf çıkmayan adda "rol"', () => {
    for (const [ad, kok] of [
      ['Satın Alma Asistanı', 'ozel_satin_alma_asistani'], ['IŞIK Ölçü', 'ozel_isik_olcu'], ['Kâğıt', 'ozel_kagit'], ['Ω', 'ozel_rol'],
      ['Çok uzun bir rol adı çok uzun', 'ozel_cok_uzun_bir_rol_adi_cok_uzun'],
    ] as const) {
      assert.equal(rolKoduKoku(ad), kok);
      assert.match(`${rolKoduKoku(ad)}_12`, /^[a-z][a-z0-9_]*$/);
    }
    assert.ok(rolKoduKoku('a'.repeat(60)).length <= 35);
  });

  test('yetki ve hedef: yalnız bayraklı aktör; Yönetici kopyalanmaz; yerleşik ve bayraklı role dokunulmaz', () => {
    assert.equal(rolYonetmeReddi(true), null);
    assert.equal(rolYonetmeReddi(false)?.tur, 'yetki');
    assert.equal(kopyalamaReddi({ yonetici: false }), null);
    assert.equal(kopyalamaReddi({ yonetici: true })?.ileti, ILETILER.yoneticiKopyasi);
    assert.equal(ozelRolReddi({ yerlesik: false, yonetici: false }), null);
    assert.equal(ozelRolReddi({ yerlesik: true, yonetici: false })?.ileti, ILETILER.yerlesik);
    assert.equal(ozelRolReddi({ yerlesik: false, yonetici: true })?.ileti, ILETILER.bayrakli);
  });

  test('açılış sayfası: boş ya da rolün gördüğü kayıtlı sayfa', () => {
    assert.equal(acilisSayfasiGecerli(null, []), true);
    assert.equal(acilisSayfasiGecerli('/stok', ['sayfa.stok']), true);
    assert.equal(acilisSayfasiGecerli('/stok', ['sayfa.finans']), false);
    assert.equal(acilisSayfasiGecerli('/olmayan-sayfa', ['sayfa.stok']), false);
  });

  test('gövde: yönetici bayrağı, yerleşiklik, kod ve görünüm verilemez', () => {
    const ekle = { ad: 'Deneme', baslangicRolId: null, acilisSayfasi: null };
    const duzenle = { ad: 'Deneme', acilisSayfasi: null, surum: 1 };
    assert.ok(rolEkleGovdesi.safeParse(ekle).success);
    assert.ok(rolDuzenleGovdesi.safeParse(duzenle).success);
    for (const fazla of [{ yonetici: true }, { yerlesik: true }, { kod: 'yonetici' }, { gorunumKodu: 'mudur' }, { gorunum_kodu: 'mudur' }]) {
      assert.equal(rolEkleGovdesi.safeParse({ ...ekle, ...fazla }).success, false, JSON.stringify(fazla));
      assert.equal(rolDuzenleGovdesi.safeParse({ ...duzenle, ...fazla }).success, false, JSON.stringify(fazla));
    }
    assert.equal(rolEkleGovdesi.safeParse({ ...ekle, ad: '   ' }).success, false);
    assert.equal(rolEkleGovdesi.safeParse({ ...ekle, ad: 'a'.repeat(61) }).success, false);
    assert.equal(rolEkleGovdesi.safeParse({ ...ekle, acilisSayfasi: 'https://ornek' }).success, false);
  });
});
