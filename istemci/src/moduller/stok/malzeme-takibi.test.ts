import { describe, expect, it } from 'vitest';
import { acikMi, baskaKac, bolunduMu, cumle, duraklar, parcaOlaylari, takipDurumu, type Sizde, type Takip } from './malzeme-takibi.ts';
import { ornekParca, ornekTakip } from './takip-ornek.ts';

const soz = (t: Takip, sizde: Sizde = null) => cumle(t, undefined, sizde).metin;
const yol = (t: Takip, sizde: Sizde = null) => duraklar(t, undefined, sizde).map((d) => `${d.ad}:${d.hal}${d.miktar === null ? '' : ` ${d.miktar}`}`);
const kisi = (ad: string, ben = false) => ({ ad, ben });

describe('Takip: kartın tek cümlesi ve yolu', () => {
  it('istendi: depo hazırlayacak; sıra bakandaysa kimin istediği; stokta yoksa söyler', () => {
    const t = ornekTakip();
    expect(soz(t)).toBe('Depo hazırlayacak');
    expect(soz(t, 'hazirla')).toBe('ORN Operatör sizden istedi');
    expect(soz(ornekTakip({ hazirlik: 'hazirlandi' }))).toBe('Depo hazırladı, yola çıkacak');
    expect(yol(t)).toEqual(['İstendi:simdi', 'Sepette:bekliyor', 'Yolda:bekliyor', 'ORN Torna:bekliyor']);
    const yok = ornekTakip({ stokYok: true });
    expect(cumle(yok, undefined, null)).toMatchObject({ metin: 'Stokta yok, gelmesi bekleniyor', ton: 'sorun' });
    expect(yol(yok)[0]).toBe('Stokta yok:sorun');
  });

  it('iki kişi getiriyorsa sayısını ve toplamını yazar; biri bakansa bakanınki ayrı söylenir', () => {
    const t = ornekTakip({ istenen: '12', bekleyen: '0', parcalar: [ornekParca({ miktar: '3' }), ornekParca({ id: 42, miktar: '2', goturen: kisi('ORN Diğer') }), ornekParca({ id: 43, miktar: '7', goturen: kisi('ORN Ben', true) })] });
    expect(soz(t)).toBe('2 kişi, 5 adet getiriyor');
    expect(soz(ornekTakip({ istenen: '7', bekleyen: '0', parcalar: [t.parcalar[2]!] }))).toBe('Gönderdiniz, ORN Torna alacak');
  });

  it('kendi sepetinde ve kalanı depoda: cümle yalnız anlattığı kısmın adedini yazar, yol üç yerde sayı gösterir', () => {
    const t = ornekTakip({ istenen: '10', bekleyen: '6', parcalar: [ornekParca({ hal: 'sepette', miktar: '4', goturen: kisi('ORN Ben', true) })] });
    expect(bolunduMu(t)).toBe(true);
    expect(soz(t, 'gotur')).toBe('4 adet sepetinizde, siz götüreceksiniz');
    expect(soz(t, 'hazirla')).toBe('Sizden 6 adet bekleniyor');
    expect(yol(t, 'gotur')).toEqual(['İstendi:kismi 6 adet', 'Sepette:simdi 4 adet', 'Yolda:bekliyor', 'ORN Torna:bekliyor']);
  });

  it('kısmen alınan istek açık kalır; hepsi alınınca kim aldığı yazar ve yol dolar', () => {
    const alinan = ornekParca({ hal: 'alindi', miktar: '6', alan: kisi('ORN Operatör', true), kapanis: '2026-12-24T10:00:00Z' });
    const yarim = ornekTakip({ bekleyen: '4', parcalar: [alinan] });
    expect([acikMi(yarim), takipDurumu(yarim).etiket, soz(yarim)]).toEqual([true, 'Kısmen alındı', 'Depo 4 adet hazırlayacak']);
    const tam = ornekTakip({ bekleyen: '0', parcalar: [{ ...alinan, miktar: '10' }] });
    expect([acikMi(tam), soz(tam)]).toEqual([false, 'Siz teslim aldınız']);
    expect(yol(tam)).toEqual(['İstendi:bitti', 'Sepette:bitti', 'Yolda:bitti', 'ORN Torna:bitti']);
  });

  it('istek açılmadan gönderilende "İstendi" durağı yoktur; reddedilende kim ve neden, son durak sorun', () => {
    const t = ornekTakip({ istenen: null, bekleyen: '0', isteyen: null, acilis: null, parcalar: [ornekParca({ hal: 'red', alan: kisi('ORN Alan'), neden: 'Ölçü dışı', kapanis: '2026-12-24T10:00:00Z' })] });
    expect(cumle(t, undefined, null)).toMatchObject({ metin: 'ORN Alan reddetti: Ölçü dışı', ton: 'sorun' });
    expect(yol(t)).toEqual(['Sepette:bitti', 'Yolda:bitti', 'Reddedildi:sorun']);
  });

  it('iptal nedeniyle yazar ve açık sayılmaz', () => {
    const t = ornekTakip({ iptal: true, iptalNedeni: 'ORN iş durdu' });
    expect([acikMi(t), soz(t), takipDurumu(t).etiket]).toEqual([false, 'İstek iptal edildi: ORN iş durdu', 'İptal edildi']);
  });
});

describe('Takip: başkası da istedi ve zaman çizgisi', () => {
  const baska = (id: number, ad: string) => ({ id, no: `MI-${String(id)}`, kisi: kisi(ad), nereye: 'ORN Freze', ayniYer: false, emirNo: null, miktar: '5', acilis: '2026-12-24T07:00:00Z' });
  it('aynı kişinin iki isteği bir kişidir; liste sınırdaysa istek sayısı yazılır', () => {
    const l = [baska(1, 'ORN A'), baska(2, 'ORN A'), baska(3, 'ORN B')];
    expect(baskaKac({ baskalari: l, baskaSayisi: 3 })).toEqual({ n: 2, ad: 'kişi' });
    expect(baskaKac({ baskalari: l, baskaSayisi: 25 })).toEqual({ n: 25, ad: 'istek' });
  });

  it('bırakılan, depodan verilen, geri alınan ve düzeltilen kayıt bilinmeyen saati uydurmaz', () => {
    const ne = (p: Parameters<typeof ornekParca>[0]) => parcaOlaylari(ornekParca(p)).map((o) => [o.kim, o.ne, o.zaman !== null]);
    const son = { kapanis: '2026-12-24T10:00:00Z', alan: kisi('ORN Alan') };
    expect(ne({ hal: 'alindi', onaysiz: 'birakti', alan: null, kapanis: son.kapanis })).toEqual([['ORN Depocu', 'bıraktı', true]]);
    expect(ne({ hal: 'alindi', id: null, no: null, gonderim: null, alan: null, kapanis: son.kapanis })).toEqual([['ORN Depocu', 'depodan verdi', true]]);
    expect(ne({ hal: 'geri_alindi', ...son, kapatan: kisi('ORN Alan') })).toEqual([['ORN Depocu', 'yola çıkardı', true], ['ORN Alan', 'teslim almıştı', false], ['ORN Alan', 'teslimi geri aldı', true]]);
    expect(ne({ hal: 'duzeltildi', ...son, kapatan: kisi('ORN Usta') }).at(-1)).toEqual(['ORN Usta', 'kaydı düzeltti, yerine yenisi yazıldı', true]);
  });
});
