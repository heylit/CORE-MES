import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import type { KartKaydi } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { birimIstenir, cekirdek, finalBirim, kuralBaglami, newDraft, type KuralBaglami } from './index.ts';

// Prototipten gelen ve kullanıcının düzeltilmesini istediği kenar durumları (soru 286 a).

function baglam(): KuralBaglami {
  const ortam = ortamKur(ORNEK_AYAR);
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}

function cubuk(b: KuralBaglami): KartKaydi {
  const d = newDraft(b) as KartKaydi;
  return { ...d, fam: 'metal', cls: 'islah', grade: 'C45', form: 'cubuk', dims: { d: 50, l: 1000 } };
}

function comsuz(d: KartKaydi): KartKaydi {
  const x: Partial<KartKaydi> = { ...d };
  delete x.com;
  return x as KartKaydi;
}

describe('prototip kenar durumları', () => {
  test('föy Markdown aile seçilmemiş kartta çizilir, birimsiz özellikte "undefined" yazmaz', () => {
    const b = baglam();
    const m = cekirdek(b);
    const d = { ...(newDraft(b) as KartKaydi), fam: null };
    expect(() => m.specMD(d)).not.toThrow();
    expect(m.specMD(cubuk(b))).not.toContain('undefined');
  });

  test('eksik parçalı liste kimliği "undefined" anahtarı yazmaz', () => {
    const m = cekirdek(baglam());
    expect(m.listeHedef('tol|x')).toBeNull();
    expect(m.listeHedef('birim')).not.toBeNull();
    expect(Object.keys(m.TOLP['x'] || {})).not.toContain('undefined');
  });

  test('varyant kodu ve adı varyantın kendi elle bayrağından', () => {
    const b = baglam();
    const m = cekirdek(b);
    const d = cubuk(b);
    const vd: KartKaydi = { ...d, kodManual: true, adManual: true, com: { ...d.com, kod: 'OZEL', ad: 'Özel çubuk' } };
    expect(m.variantKod__0(vd)).toMatch(/^OZEL-/);
    expect(m.variantAd(vd)).toMatch(/^Özel çubuk /);
  });

  test('satır sayısı 0 olan etiket metni boş döner', () => {
    const m = cekirdek(baglam());
    expect(m.wrapTxt('uzun bir etiket metni', 5, 0)).toEqual([]);
    expect(m.wrapTxt('uzun bir etiket metni', 5, 1)).toHaveLength(1);
  });

  test('ailesi tanımsız kartın etiketi çizilir', () => {
    const b = baglam();
    const m = cekirdek(b);
    const d = { ...cubuk(b), fam: 'yok' };
    expect(() => m.labelSVG__0(d, [50, 30])).not.toThrow();
  });

  test('ticari bilgisi olmayan kart birleşir ve birleşme listesine girer', () => {
    const b = baglam();
    const m = cekirdek(b);
    const asil = { ...cubuk(b), id: 'a' };
    const diger = { ...comsuz(cubuk(b)), id: 'b' };
    const sonuc = m.birlestir(comsuz(asil), [diger], 'deneme');
    expect(sonuc).toHaveLength(2);
    expect(() => m.birlesmeListesi(sonuc)).not.toThrow();
  });

  test('tanımsız onay işlemi kartı değiştirmez', () => {
    const b = baglam();
    const m = cekirdek(b);
    const d = cubuk(b);
    expect(m.onayUygula(d, 'bilinmeyen')).toBe(d);
    expect(m.onayUygula(d, 'onayla').onay?.durum).toBe('aktif');
  });

  test('Excel: eşleşmeyen sayfa adı "undefined" sayfasını okumaz; örnek satırlar ve ticari bilgisiz kart çökmez', () => {
    const b = baglam();
    const m = cekirdek(b);
    expect(m.xlSatirlariOku({ undefined: [['Kod'], ['X']] })).toEqual([]);
    for (const tur of ['hammadde', 'yarimamul', 'mamul', 'sarf', 'demirbas'] as const) expect(() => m.xlOrnek(tur)).not.toThrow();
    expect(() => m.xlSatir(comsuz(cubuk(b)), 'hammadde')).not.toThrow();
    expect(() => m.xlSatirdanKart('hammadde', { islem: 'Güncelle', 'com.ad': 'Deneme' }, comsuz(cubuk(b)))).not.toThrow();
  });
});

describe('Müşteri parça no tek addır', () => {
  test.each(['Müşteri parça no', 'Müşteri ürün kodu', 'Müşteri kodu', 'Müşteri parça kodu'])('Excel başlığı "%s" iki türde de okunur', (baslik) => {
    const m = cekirdek(baglam());
    for (const sayfa of ['Mamul', 'Yarı mamul']) {
      expect(m.xlSatirlariOku({ [sayfa]: [['Malzeme kodu', baslik], ['ORN-1', 'ORN-MPN-1']] }).map((s) => s.r['g.musteri']), sayfa).toEqual(['ORN-MPN-1']);
    }
  });
  test('stok kartına giden açıklama "Müşteri kodu" diye kalır', () => {
    const b = baglam();
    for (const tur of ['mamul', 'yarimamul']) {
      expect(cekirdek(b).aciklamaHam({ ...newDraft(b), tur, g: { ad: 'ORN', musteri: 'ORN-MPN-1' } } as never)[2], tur).toBe('Müşteri kodu ORN-MPN-1');
    }
  });
});

describe('5430: yeni hammaddenin stok birimi', () => {
  test('çubuk, levha, profil ve blok adetle açılır; tel metre, granül torba kalır; seçilen birim korunur', () => {
    const b = baglam();
    const d = cubuk(b);
    for (const form of ['cubuk', 'levha', 'altigen', 'lama', 'boru', 'kutu', 'kosebent', 'blok', 'disk', 'oring']) expect(finalBirim({ ...d, form }, b), form).toBe('adet');
    expect(finalBirim({ ...d, form: 'granul' }, b)).toBe('torba');
    expect(finalBirim({ ...d, form: 'tel' }, b)).toBe('m');
    expect(finalBirim({ ...d, com: { ...d.com, birim: 'kg' } }, b)).toBe('kg');
  });
  test('birimi boş duran kayıtlı çubuk kg görünmeyi sürdürür, birimi sorulur; birimi yazılı kart değişmez', () => {
    const d = cubuk(baglam());
    const kayitli = (birim: string) => ({ ...d, id: 'ORN-1', com: { ...d.com, kod: 'HM-ORN-1', birim } });
    const ile = (birim: string) => { const ortam = ortamKur(ORNEK_AYAR); const k = kayitli(birim); return [k, kuralBaglami({ ortam, kartlar: [{ kimlik: k.id, no: 1, surum: 1, kayit: k }], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) })] as const; };
    expect([ile(''), ile('kg'), ile('adet')].map(([k, b]) => [finalBirim(k, b), birimIstenir(k, b)])).toEqual([['kg', true], ['kg', false], ['adet', false]]);
  });
});
