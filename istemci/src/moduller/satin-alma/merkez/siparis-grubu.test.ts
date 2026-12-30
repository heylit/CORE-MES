import { describe, expect, it } from 'vitest';
import type { SiparisSatiri } from './calc.ts';
import { grupAyirmaNedeni, siparisGrubuNedeni } from './siparis-grubu.ts';

const s = (ek: Partial<SiparisSatiri> = {}): SiparisSatiri => ({
  anahtar: 'a:q', talepId: 'a', talepNo: 'ST-1', talepAdi: '', talepTarihi: '', cizimSayisi: 0, orderNo: 'ORN-SP-1', poNo: '', tedarikci: 'ORN', supplierId: 'fa', tutar: null,
  siparisTarihi: '', termin: '', teslim: '', kalem: 1, gelenKalem: 0, kalemAdlari: '', tek: null, gecikme: null, buHafta: false, logo: null,
  siparisId: 1, grup: null, paraBirimi: 'TRY', projeId: null, proje: null, teslimVar: false, rfqNo: null, onaylandi: false, degerlendirme: null, onaylar: [], onaysizTedarikci: null, sebep: null, fason: null, fazlalar: [], iadeler: [], iz: null, emirIptali: null, ...ek,
});

describe('siparisGrubuNedeni (sunucu kuralının aynası)', () => {
  it('aynı tedarikçi, para birimi ve proje (hepsi projesiz dahil) gruplanır', () => {
    expect(siparisGrubuNedeni([s(), s({ siparisId: 2 })])).toBeNull();
    expect(siparisGrubuNedeni([s({ projeId: 3 }), s({ siparisId: 2, projeId: 3 })])).toBeNull();
  });
  it('sayı sınırı', () => {
    expect(siparisGrubuNedeni([s()])).toBe('En az iki sipariş seçin.');
    expect(siparisGrubuNedeni(Array.from({ length: 21 }, (_, i) => s({ siparisId: i + 1 })))).toBe('En çok 20 sipariş gruplanır.');
  });
  it('tedarikçi, para birimi ve proje farkı; projeli ile projesiz de farklıdır', () => {
    expect(siparisGrubuNedeni([s(), s({ supplierId: 'fb' })])).toBe('Siparişler aynı tedarikçinin olmalı.');
    expect(siparisGrubuNedeni([s(), s({ paraBirimi: 'USD' })])).toBe('Siparişler aynı para biriminde olmalı.');
    expect(siparisGrubuNedeni([s({ projeId: 3 }), s()])).toContain('aynı projenin');
  });
  it("Logo'ya gönderilmiş, teslimli, kapatılmış, gruptaki ve henüz okunmamış sipariş", () => {
    const logo = { durum: 'gonderildi', kayitNo: 'L' } as SiparisSatiri['logo'];
    expect(siparisGrubuNedeni([s({ logo }), s()])).toContain("Logo'ya gönderilmiş");
    expect(siparisGrubuNedeni([s(), s({ teslimVar: true })])).toContain('teslim alınmış');
    expect(siparisGrubuNedeni([s({ logo: { durum: 'bekliyor', kayitNo: null, kapatmaDurumu: 'bekliyor' } as SiparisSatiri['logo'] }), s()])).toContain('kapatılmış');
    expect(siparisGrubuNedeni([s({ grup: { id: 'g', no: 'GR-1' } }), s()])).toContain('GR-1');
    expect(siparisGrubuNedeni([s({ siparisId: null }), s()])).toContain('sayfayı yenileyin');
  });
  it("Logo kuyruğunda bekleyen (denenmemiş) sipariş gruplanır; gönderimi hata vermiş olan gruplanmaz", () => {
    expect(siparisGrubuNedeni([s({ logo: { durum: 'bekliyor', kayitNo: null } as SiparisSatiri['logo'] }), s()])).toBeNull();
    expect(siparisGrubuNedeni([s({ logo: { durum: 'hata', kayitNo: null } as SiparisSatiri['logo'] }), s()])).toContain('denenmiş');
  });
});

describe('grupAyirmaNedeni', () => {
  it("4217 D2b-2: açık grup Logo durumundan bağımsız ayrılmaya açılır (karar sunucuda); ayırma sürerken ve ayrılmış grupta kapalı", () => {
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: null })).toBeNull();
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: 'bekliyor' })).toBeNull();
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: 'gonderildi', logoIptalDurumu: null })).toBeNull();
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: 'gonderildi', logoIptalDurumu: 'hata' })).toBeNull();
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: 'gonderildi', logoIptalDurumu: 'bekliyor' })).toContain('Ayırma sürüyor');
    expect(grupAyirmaNedeni({ durum: 'acik', logoDurumu: 'hata' })).toBeNull();
    expect(grupAyirmaNedeni({ durum: 'iptal', logoDurumu: null })).toBe('Bu grup zaten ayrılmış.');
  });
});
