import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import type { Bolum, Yer, Yerlesim } from './yerlesim.ts';

// Ayar araması: konu adı ve günlük karşılıkları, ayarın adı, açıklaması ve seçenek adları. Ayarın DEĞERİ dizine girmez: adres, aralık
// ve hesap adları aramada görünmesin.

// "e-posta" hem "eposta" hem "e posta" diye yazılır; ikisi de tutar.
const sozcuklere = (sade: string): string =>
  ` ${sade.replace(/-/g, '').replace(/[^a-z0-9%]+/g, ' ')} ${sade.includes('-') ? `${sade.replace(/[^a-z0-9%]+/g, ' ')} ` : ''}`;
const metne = (...parcalar: readonly (string | undefined)[]): string => sozcuklere(sadelestir(parcalar.filter((p) => p !== undefined).join(' ')));

const TAKI = '(?:l[ae]r)?(?:[iu]n?|s[iu]n?|y[aei]|n?[ae]|[dt][ae]n?)?';
type Uyum = (metin: string) => number;
// Sözcüğün kendisi (takısıyla) 4, sözcük başı 3, uzun sözcüğün kökü 1: "yedekleme" "Yedekler"i bulur, "terminal" "termin"i öne geçirmez.
function uyumKur(sozcuk: string): Uyum {
  const tam = new RegExp(` ${sozcuk}${TAKI} `);
  const kok = sozcuk.length > 6 ? ` ${sozcuk.slice(0, Math.max(5, sozcuk.length - 3))}` : null;
  return (metin) => (tam.test(metin) ? 4 : metin.includes(` ${sozcuk}`) ? 3 : kok !== null && metin.includes(kok) ? 1 : 0);
}

interface AyarKaydi { ayar: Ayar; yer: Yer; baslik: string; konu: string; govde: string }
interface KonuKaydi extends Yer { ad: string; hepsi: string }
export interface AramaDizini { ayarlar: readonly AyarKaydi[]; konular: readonly KonuKaydi[] }
export interface AramaSonucu { konular: readonly Yer[]; ayarlar: readonly { anahtar: string; yer: Yer }[] }

const konuMetni = ({ bolum, konu }: Yer): string => metne(konu.ad, bolum.ad, konu.sozcukler);

// `bolumler` kişinin gördükleridir: göremediği konu ve ayarı dizine hiç girmez.
export function dizinKur(ayarlar: readonly Ayar[], yer: Yerlesim['yer'], bolumler: readonly Bolum[]): AramaDizini {
  const konular = bolumler.flatMap((bolum) => bolum.konular.map((konu): KonuKaydi => ({ bolum, konu, ad: metne(konu.ad), hepsi: konuMetni({ bolum, konu }) })));
  const gorunen = new Map(konular.map((k) => [k.konu.anahtar, k]));
  return {
    konular,
    ayarlar: ayarlar.flatMap((ayar): AyarKaydi[] => {
      const k = gorunen.get(yer.get(ayar.anahtar)?.konu.anahtar ?? '');
      return k === undefined ? [] : [{
        ayar, yer: { bolum: k.bolum, konu: k.konu }, baslik: metne(ayar.baslik), konu: k.hepsi,
        govde: metne(ayar.aciklama, ...(ayar.tur === 'secim' ? ayar.secenekler.map((s) => s.etiket) : [])),
      }];
    }),
  };
}

const BOS: AramaSonucu = { konular: [], ayarlar: [] };
const puanla = <T extends { puan: number }>(l: T[]): T[] => l.sort((a, b) => b.puan - a.puan);

export function ayarAra(sorgu: string, dizin: AramaDizini): AramaSonucu {
  const sozcukler = sadelestir(sorgu).split(' ').map((x) => x.replace(/[^a-z0-9%]/g, '')).filter((x) => x !== '');
  if (sozcukler.length === 0) return BOS;
  const uyumlar = sozcukler.map((s) => ({ kisa: s.length <= 4, bak: uyumKur(s) }));
  // Kısa sözcük ("kur", "ses") kendisi geçen yer varken "kural"ı, "sessiz"i getirmez.
  const dene = (enAz: number): AramaSonucu => {
    const u = uyumlar.map(({ kisa, bak }): Uyum => (metin) => { const p = bak(metin); return p >= (kisa ? enAz : 1) ? p : 0; });
    const ayarlar = dizin.ayarlar.flatMap((d) => {
      // Yalnız konusu tutan ayar tek tek dökülmez; o konunun kendisi sonuçta çıkar.
      if (!u.some((x) => x(d.baslik) > 0 || x(d.govde) > 0)) return [];
      const puanlar = u.map((x) => Math.max(x(d.baslik) * 5, x(d.konu) * 2, x(d.govde)));
      return puanlar.includes(0) ? [] : [{ anahtar: d.ayar.anahtar, yer: d.yer, puan: puanlar.reduce((a, b) => a + b, 0) }];
    });
    const konular = dizin.konular.filter((k) => u.every((x) => x(k.hepsi) > 0))
      .map((k) => ({ bolum: k.bolum, konu: k.konu, puan: u.reduce((t, x) => t + x(k.ad) * 2 + x(k.hepsi) * 2, 0) }));
    return { konular: puanla(konular), ayarlar: puanla(ayarlar) };
  };
  const tam = dene(4);
  return tam.konular.length + tam.ayarlar.length > 0 ? tam : dene(1);
}
