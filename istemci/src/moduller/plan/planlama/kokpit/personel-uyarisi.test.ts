import { describe, expect, it } from 'vitest';
import { ornekCalisma } from '../motor/ornek.ts';
import { PERSONEL_UYARISI, personelAcKomutu, personelUyarisi } from './personel-uyarisi.ts';

// 4302: personel ya da yetkinlik kısıtı kapalıyken uyarı; ikisi açıkken yok. Kısayol yalnız kapalı olanları açar.
const calisma = (kapali: string[]) => ({ ...ornekCalisma(), kapali });

describe('personel uyarısı (4302)', () => {
  it('personel kapalıyken uyarı ve kullanıcının metni', () => {
    expect(personelUyarisi(calisma(['personel']))?.kapali).toEqual(['personel']);
    expect(PERSONEL_UYARISI).toBe('Personel kısıtı kapalı: makine başındaki kişi meşgul sayılmaz; aynı saatte ona başka iş de verilebilir.');
  });
  it('yalnız yetkinlik kapalıyken de uyarı var', () => {
    expect(personelUyarisi(calisma(['yetkin', 'tatil']))?.kapali).toEqual(['yetkin']);
  });
  it('ikisi açıkken uyarı yok; başka kısıtın kapalı olması uyarı doğurmaz', () => {
    expect(personelUyarisi(calisma([]))).toBeNull();
    expect(personelUyarisi(calisma(['tatil', 'ayarci', 'devam']))).toBeNull();
  });
  it('kısayol komutu yalnız kapalı personel kısıtlarını açar, ötekine dokunmaz', () => {
    const k = personelAcKomutu(calisma(['personel', 'yetkin', 'tatil'])) as { tur: string; ayar: { ac: string[]; kapat: string[]; w: object; param: object } };
    expect(k.tur).toBe('ayar');
    expect(k.ayar.ac).toEqual(['personel', 'yetkin']);
    expect(k.ayar.kapat).toEqual([]);
    expect(k.ayar.w).toEqual({});
    expect(k.ayar.param).toEqual({});
    expect(personelAcKomutu(calisma(['tatil']))).toBeNull();
  });
});
