import { menudeGorunur, type Sayfa } from '#paylasilan/sayfalar.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { ikinciMenuyuSuz, type IkinciMenu } from './ikinci-menu.ts';

// Genel aramanın ilk adımı: sayfa ve ikinci menü maddeleri adla aranır, sunucuya gidilmez. Dizin kişinin gördüğü
// sayfalardan ve yetkisinin yettiği maddelerden kurulur; göremediği yer sonuçta çıkmaz.
export interface AramaSonucu {
  anahtar: string;
  baslik: string;
  // Maddenin sayfası; sayfanın kendisinde boş.
  ust: string | null;
  // Maddenin ikinci menüdeki grubu.
  grup: string | null;
  // Sayfanın kök maddesinin adı ("İş kutusu"): sayfa bu adla da bulunur, ayrı sonuç olarak çıkmaz.
  kokAdi: string | null;
  // Ana menüdeki grup adı ("Üretim"): sayfa ve maddeleri bu adla da bulunur, adıyla eşleşenlerin arkasında.
  menuGrubu: string | null;
  yol: string;
  simge: SimgeAdi;
}

export function aramaDizini(sayfalar: readonly Sayfa[], menuler: readonly IkinciMenu[], islemler: readonly string[]): AramaSonucu[] {
  const dizin: AramaSonucu[] = [];
  for (const s of sayfalar.filter(menudeGorunur)) {
    const tanim = menuler.find((m) => m.kok === s.yol);
    const menu = tanim === undefined ? null : ikinciMenuyuSuz(tanim, islemler);
    const maddeler = menu === null ? [] : menu.gruplar.flatMap((g) => g.maddeler.map((m) => ({ m, grup: g.baslik ?? null })));
    const kok = maddeler.find(({ m }) => m.yol === s.yol)?.m.baslik ?? null;
    const menuGrubu: string = s.grup;
    dizin.push({ anahtar: s.yol, baslik: s.baslik, ust: null, grup: null, kokAdi: kok, menuGrubu, yol: s.yol, simge: s.simge });
    for (const { m, grup } of maddeler) {
      if (m.yol !== s.yol) dizin.push({ anahtar: `${s.yol}#${m.anahtar}`, baslik: m.baslik, ust: s.baslik, grup, kokAdi: null, menuGrubu, yol: m.yol, simge: m.simge });
      // Sekmeli maddenin sekmeleri eski sayfa adlarıdır (4246): "Genel gider" yazan Maliyet > Genel gider sekmesini bulur.
      for (const b of m.bolumler ?? []) {
        dizin.push({ anahtar: `${s.yol}#${m.anahtar}#${b.anahtar}`, baslik: b.baslik, ust: s.baslik, grup: m.baslik, kokAdi: null, menuGrubu, yol: b.yol, simge: b.simge });
      }
    }
  }
  return dizin;
}

// Türkçe harfler ve büyük-küçük farkı yok sayılır: "cek" "Çek ve senet"i, "IS" "İş kutusu"nu bulur.
const HARF: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export const sadelestir = (metin: string): string =>
  metin.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (h) => HARF[h] ?? h).replace(/\s+/g, ' ').trim();

// Liste kendi içinde kayar; sınır yalnız kayıtları aşağıya itmesin diyedir.
const EN_COK_SONUC = 15;

// Her sözcük adda, sayfa adında ya da menü grubunda (ana menü grubu, ikinci menüdeki grup) geçmeli. Önce adla eşleşenler (adı
// sözcükle başlayan önde, sonra sayfalar), en sonda yalnız grup adıyla bulunanlar; eşitlikte dizin sırası.
export function ara(dizin: readonly AramaSonucu[], sorgu: string): AramaSonucu[] {
  const sozcukler = sadelestir(sorgu).split(' ').filter((s) => s !== '');
  if (sozcukler.length === 0) return [];
  const birlestir = (parcalar: readonly (string | null)[]): string =>
    parcalar.filter((p): p is string => p !== null).map(sadelestir).join(' ');
  const puanli = dizin.flatMap((d, sira) => {
    const ad = sadelestir(d.baslik);
    const adla = birlestir([d.baslik, d.ust, d.kokAdi]);
    const tum = `${adla} ${birlestir([d.grup, d.menuGrubu])}`;
    if (!sozcukler.every((s) => tum.includes(s))) return [];
    const grupla = sozcukler.every((s) => adla.includes(s)) ? 0 : 1;
    const basta = ad.split(' ').some((p) => p.startsWith(sozcukler[0] ?? '')) ? 0 : 1;
    return [{ d, puan: grupla * 4 + basta * 2 + (d.ust === null ? 0 : 1), sira }];
  });
  return puanli.sort((a, b) => a.puan - b.puan || a.sira - b.sira).slice(0, EN_COK_SONUC).map((p) => p.d);
}
