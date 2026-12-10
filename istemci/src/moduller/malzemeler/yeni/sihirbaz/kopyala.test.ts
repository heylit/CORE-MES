import { describe, expect, test } from 'vitest';
import { ORNEK_AYAR } from '../ornek-veri.ts';
import type { KartKaydi, KatalogKarti } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import { benzerKartlar, kuralBaglami, newDraft } from '../kurallar/index.ts';
import { kopyaTaslagi, kopyalaAcilisi, revizyonTaslagi } from './acilis.ts';

// 4364 (kullanıcı kararı): Kopyala yalnız ERP kodunu taşımaz; resim no, revizyon ve müşteri kodu kopyaya geçer.
function baglam() {
  const ortam = ortamKur(ORNEK_AYAR);
  return kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });
}
function kart(ek: Partial<KartKaydi> = {}): KatalogKarti {
  const b = baglam();
  const d = newDraft(b) as KartKaydi;
  const kayit = {
    ...d, id: 'k1', fam: 'metal', cls: 'islah', grade: 'C45', form: 'cubuk', dims: { d: 50, l: 1000 },
    g: { resim: 'ORN-RSM-001', rev: 'R02', musteri: 'ORN-MUS-9', ad: 'Deneme mil' },
    com: { ...d.com, kod: 'MM-ORN-00001', ad: 'ORNEK Mil', eskiKod: 'ORN-ERP-1' },
    ...ek,
  } as KartKaydi;
  return { kimlik: 'k1', no: 1, surum: 4, kayit };
}

describe('4364 kopyala', () => {
  test('yalnız ERP kodu boş gelir; resim no, revizyon, müşteri, ölçü ve malzeme kalır; ileti söyler', () => {
    const a = kopyalaAcilisi(kart(), baglam());
    expect(a.taslak.g).toMatchObject({ resim: 'ORN-RSM-001', rev: 'R02', musteri: 'ORN-MUS-9', ad: 'Deneme mil' });
    expect(a.taslak.com.eskiKod).toBeUndefined();
    expect(a.taslak.com.kod).toBe('');
    expect(a.taslak.dims).toEqual({ d: 50, l: 1000 });
    expect(a.taslak.grade).toBe('C45');
    expect(a.ileti).toMatch(/ERP kodu boş\. Teknik resim no ve revizyon aynı kalırsa kayıtta mükerrer uyarısı çıkar/);
  });

  test('Revizyon ekle resim no ve müşteri kodunu korur, yalnız revizyon boşalır', () => {
    const k = kart();
    const a = revizyonTaslagi(k, k, baglam());
    expect(a.taslak.g).toMatchObject({ resim: 'ORN-RSM-001', rev: '', musteri: 'ORN-MUS-9' });
  });

  test('kopya yeni karttır: kimlik, kod, sürüm, onay, revizyon kaydı ve bekleyen talep geçmez (kayıt kaynağı ezmez)', () => {
    const k = kart({
      updatedAt: 1700000000000, rev: [{ t: 1, by: 1 }], mukerrerOnay: { by: 1, t: 1, kartlar: ['k9'], neden: 'ORN' },
      onay: { durum: 'aktif', onay: { by: 1, t: 1 } },
      talep: { id: 't1', durum: 'beklemede', yeni: {} as KartKaydi, farklar: [], by: 1, t: 1 },
    });
    const d = kopyalaAcilisi(k, baglam()).taslak;
    expect(d.id).toBeUndefined();
    expect(d.updatedAt).toBeUndefined();
    expect(d.rev).toBeUndefined();
    expect(d.onay).toBeUndefined();
    expect(d.mukerrerOnay).toBeUndefined();
    expect(d.talep).toBeUndefined();
    expect(d.com.kod).toBe('');
    expect(JSON.stringify(d)).not.toContain('k1');
  });

  test('pasif ya da onay bekleyen kart da kopyalanır; kopya durumsuz taslaktır', () => {
    for (const onay of [{ durum: 'pasif' as const, pasif: { by: 1, t: 1, neden: 'ORN' } }, { durum: 'onayda' as const }]) {
      const a = kopyalaAcilisi(kart({ onay } as Partial<KartKaydi>), baglam());
      expect(a.taslak.onay).toBeUndefined();
      expect(a.taslak.com.eskiKod).toBeUndefined();
    }
  });

  test('resim no, müşteri ve ERP kodu zaten boş kartta hata yok, ileti aynı', () => {
    const dolu = kopyalaAcilisi(kart(), baglam());
    const k = kart({ g: { ad: 'Deneme mil' } });
    delete k.kayit.com.eskiKod;
    const bos = kopyalaAcilisi(k, baglam());
    expect(bos.ileti).toBe(dolu.ileti);
    expect(bos.taslak.g).toEqual({ ad: 'Deneme mil' });
    expect(bos.taslak.com.eskiKod).toBeUndefined();
  });

  test('Şablon yap (kopyaTaslagi) değişmez: ERP kodu da korunur', () => {
    const d = kopyaTaslagi(kart(), baglam()).taslak;
    expect(d.g).toMatchObject({ resim: 'ORN-RSM-001', rev: 'R02', musteri: 'ORN-MUS-9' });
    expect(d.com.eskiKod).toBe('ORN-ERP-1');
  });

  test('kopya kaynağıyla aynı kalırsa kayıtta bugünkü mükerrer uyarısı çıkar (gerekçeyle geçilir; engel eklenmez)', () => {
    const k = kart();
    const a = kopyalaAcilisi(k, baglam());
    const benzer = benzerKartlar(a.taslak, [k.kayit], baglam());
    expect(benzer.some((r) => r.seviye === 'ayni' && r.x === k.kayit)).toBe(true);
  });
});
