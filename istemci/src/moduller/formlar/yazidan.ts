import type { Oge } from '#paylasilan/sozlesme/formlar.ts';
import { OGE_EN_COK, OGE_YAZI_SINIRI as SINIR } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { ogeSorunu } from '#paylasilan/sozlesme/formlar-oge-siniri.ts';
import { kisaHucreler } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { tsvCoz } from '../../ortak/arayuz/index.ts';
import { OLCUM_SUTUNLARI, bosOge, kucukHarf, yeniAnahtar } from './gorunum.ts';
import { type Tur } from './oge.ts';

// Yazılan ya da yapıştırılan metinden form öğesi. Tür yalnız sözcük kuralıyla seçilir; tanınmayan yazı kısa metindir.
// Tahmin adın sonuna bakar: "Sayım tarihi" tarihtir, "Malzeme sayısı" sayıdır.

type Tahmin = { tur: Tur; birim?: string | null };
const say = (birim: string | null): Tahmin => ({ tur: 'sayi', birim });
// Aynı yerde biten iki kuraldan uzun olanı geçerlidir ("çalışma saati", "saati"nden önce gelir).
const KURALLAR: readonly (readonly [string, Tahmin])[] = [
  ['tarih|tarihi|tarihleri|termin|termini', { tur: 'tarih' }],
  ['saat|saati', { tur: 'saat' }],
  ['(çalışma|duruş|mesai|işleme|tezg[aâ]h|makine|adam) (saat|saati)', say('sa')],
  ['süre|süresi|dakika|dakikası', say('dk')],
  ['adet|adedi|adeti|miktar|miktarı', say('adet')],
  ['sıcaklık|sıcaklığı|ısı|ısısı', say('°C')],
  ['basınç|basıncı', say('bar')],
  ['tork|torku', say('Nm')],
  ['ağırlık|ağırlığı|kilo|kilosu', say('kg')],
  ['ölçü|ölçüsü|çap|çapı|kalınlık|kalınlığı|boy|boyu|genişlik|genişliği|uzunluk|uzunluğu|derinlik|derinliği|yükseklik|yüksekliği', say('mm')],
  ['yüzde|yüzdesi|oran|oranı|nem|nemi', say('%')],
  ['sayı|sayısı|sayaç|sayacı|puan|puanı|tutar|tutarı', say(null)],
  ['açıklama|açıklaması|açıklamalar|not|notlar|gerekçe|gerekçesi|tespit|tespitler|neden|nedeni|görüş|görüşü|görüşler|sonuç|sonucu|değerlendirme|değerlendirmesi|öneri|öneriler|yorum|yorumlar|adres|adresi', { tur: 'cok-satir' }],
  ['(iş emri|emir)( no| numarası)?', { tur: 'is-emri' }],
  ['(tezg[aâ]h|tezg[aâ]hı|makine|makinesi|makina|makinası|istasyon|istasyonu)( no| adı| kodu)?', { tur: 'istasyon' }],
  ['ölçü aleti|ölçüm aleti|kumpas|mikrometre|komparatör', { tur: 'olcu-aleti' }],
  ['(müşteri|müşterisi|tedarikçi|tedarikçisi|firma|firması|taşeron|fasoncu)( adı)?', { tur: 'firma' }],
  ['(malzeme|malzemesi|hammadde|hammaddesi)( adı| kodu| no)?', { tur: 'malzeme' }],
  ['(operatör|operatörü|personel|personeli|çalışan|çalışanı|sorumlu|sorumlusu|kişi|usta|ustası|amir|amiri|denetçi|denetçisi|hazırlayan|onaylayan|dolduran|düzenleyen|yapan|ölçen|(kontrol|teslim|talep|sevk) (eden|alan))( adı| adı soyadı)?', { tur: 'kisi' }],
  ['ad soyad|adı soyadı|ad ve soyad', { tur: 'kisi' }],
  ['kontrol listesi|kontroller|kontrolleri|kontrol maddeleri|kontrol noktaları|maddeler', { tur: 'kontrol-maddeleri' }],
  ['tablo|tablosu|liste|listesi|ölçümler|ölçüm sonuçları', { tur: 'tablo' }],
  ['puan tablosu|puanlama', { tur: 'puan-tablosu' }],
  ['faaliyet tablosu|faaliyetler|aksiyonlar', { tur: 'faaliyet-tablosu' }],
  ['foto|fotoğraf|fotoğrafı|fotoğraflar|resim|resmi|resimler|ek|ekler|dosya|dosyası|dosyalar', { tur: 'ek' }],
  ['imza|imzası|imzalar', { tur: 'imza-kutulari' }],
];
const DESENLER = KURALLAR.map(([k, t]) => [new RegExp(`(?<![\\p{L}\\d])(?:${k})$`, 'u'), t] as const);

const BIRIMLER = ['adet', 'mm', 'cm', 'm', 'km', 'µm', 'mikron', 'm²', 'm³', 'kg', 'g', 'gr', 'ton', '°C', '°', 'bar', 'psi', 'MPa', 'N', 'Nm', 'kN', 'HRC', 'HB', 'sa', 'dk', 'sn', 'gün', '%', 'L', 'lt', 'ml', 'V', 'A', 'kW', 'dev/dk', 'mm/dk', 'm/dk', 'Ra', 'TL', 'EUR', 'USD'];
const birimBul = (m: string): string | null => BIRIMLER.find((b) => b === m.trim()) ?? BIRIMLER.find((b) => kucukHarf(b) === kucukHarf(m.trim())) ?? null;

function adinTuru(baslik: string): Tahmin {
  const k = kucukHarf(baslik).replace(/\s+/g, ' ').trim();
  if (/ (mi|mı|mu|mü|midir|mıdır|mudur|müdür|(var|yok) mı)\s*\??$/u.test(k) || /(^| )evet ?\/ ?hayır$/.test(k)) return { tur: 'evet-hayir' };
  let en: { uzunluk: number; t: Tahmin } | null = null;
  for (const [desen, t] of DESENLER) {
    const uzunluk = desen.exec(k)?.[0].length ?? 0;
    if (uzunluk > (en?.uzunluk ?? 0)) en = { uzunluk, t };
  }
  return en?.t ?? { tur: 'metin' };
}

// Virgül ve noktalı virgül ayırır; ondalık virgül ("12,5") ayırmaz. Eğik çizgi yalnız onlar yoksa ve rakama değmiyorsa ayırır.
function parcala(m: string): string[] {
  const bol = (d: RegExp) => [...new Set(m.split(d).map((x) => x.trim()).filter(Boolean))];
  const virgul = bol(/;|,(?!\d)|(?<!\d),/);
  return virgul.length > 1 ? virgul : bol(/(?<!\d)\/|\/(?!\d)/);
}

const sutunTuru = (ad: string): Extract<Oge, { tur: 'tablo' }>['sutunlar'][number]['tur'] => {
  const t = adinTuru(ad).tur;
  return t === 'sayi' ? 'sayi' : t === 'tarih' ? 'tarih' : 'metin';
};
const OLCUM_ADLARI: readonly (readonly [RegExp, Extract<Oge, { tur: 'tablo' }>['sutunlar'][number]['tur']])[] = [
  [/^(nominal|istenen)/, 'nominal'], [/^alt (tol|limit|sınır)/, 'alt-tolerans'], [/^üst (tol|limit|sınır)/, 'ust-tolerans'], [/^ölçülen/, 'olculen'],
];
// Ölçüm sütunları ancak takımı tamamsa ölçüm sayılır; yoksa tablo kaydedilemezdi.
function sutunlar(adlar: readonly string[]): Extract<Oge, { tur: 'tablo' }>['sutunlar'] {
  const olcum = adlar.map((ad) => OLCUM_ADLARI.find(([d]) => d.test(kucukHarf(ad)))?.[1]);
  const tamam = olcum.includes('nominal') && olcum.includes('olculen') && (olcum.includes('alt-tolerans') || olcum.includes('ust-tolerans'));
  return adlar.map((ad, i) => ({ ad, tur: (tamam ? olcum[i] : undefined) ?? sutunTuru(ad) }));
}

// "3. Adet" ve "1.2) Adet" sıra numarasıdır; "2.5 mm çap" ve "3.1 sertifika" adın kendisidir.
const MADDE_IMI = /^(?:[-*–•●▪☐]\s+|[•●▪☐])/u;
const SIRA_NO = /^\d+(?:\.\d+)*[.)]\s+/u;

// Tek satır tek öğedir. Ad yoksa null döner.
export function satirdanOge(ham: string, siraNoKalir = false): Oge | null {
  let yazi = ham.replace(/\s+/g, ' ').trim();
  const bolum = yazi.startsWith('#');
  if (bolum) yazi = yazi.replace(/^#+\s*/, '');
  yazi = yazi.replace(MADDE_IMI, '');
  if (!siraNoKalir) yazi = yazi.replace(SIRA_NO, '');
  const [ilk = '', ...kalan] = yazi.split(':');
  const yildizsiz = (m: string) => m.replace(/\s*\*+$/, '').trim();
  const zorunlu = /\*$/.test(ilk.trim()) || /\*$/.test(yazi);
  const baslik = yildizsiz(ilk.trim());
  const ek = yildizsiz(kalan.join(':').trim());
  if (!/[\p{L}\d]/u.test(baslik)) return null;
  const ortak = { anahtar: yeniAnahtar(), baslik, ipucu: null };
  if (bolum) return { ...ortak, baslik: yildizsiz(yazi), tur: 'bolum-basligi' };
  // Ada sığmayan yazı alan adı değil açıklamadır; kesilmeden metin olarak girer.
  if (baslik.length > SINIR.baslik) return { ...ortak, baslik: 'Açıklama', tur: 'sabit-metin', metin: yazi };
  // "Boy (cm)": ayraçtaki birim adın değil alanındır.
  const ayrac = /^(.+?)\s*\(([^()]+)\)$/u.exec(baslik);
  const ayracBirimi = ayrac === null ? null : birimBul(ayrac[2] ?? '');
  const ad = ayracBirimi === null ? baslik : (ayrac?.[1] ?? baslik);
  const tahmin = ayracBirimi === null ? adinTuru(ayrac?.[1] ?? baslik) : say(ayracBirimi);
  const liste = parcala(ek);
  const alan = (tip: Extract<Oge, { tur: 'alan' }>['tip'], fazla: { birim?: string | null; secenekler?: string[] } = {}): Oge => ({
    ...ortak, baslik: ad, tur: 'alan', tip, zorunlu, yarim: tip !== 'cok-satir', birim: fazla.birim ?? null, secenekler: fazla.secenekler ?? [],
  });
  // Seçenek ya da birim olmayan yazı kaybolmaz, alanın ipucu olur.
  const ipuclu = (o: Oge): Oge => (ek === '' ? o : { ...o, ipucu: ek });
  if (tahmin.tur === 'kontrol-maddeleri') return { ...ortak, tur: 'kontrol-maddeleri', maddeler: liste.length > 0 ? liste : ['Yeni madde'], udVar: true };
  if (tahmin.tur === 'imza-kutulari') {
    const kim = baslik.replace(/\s*imza(sı|lar)?$/iu, '').trim();
    return { ...ortak, tur: 'imza-kutulari', roller: liste.length > 0 ? liste : kim !== '' ? [kim] : ['Hazırlayan', 'Kontrol eden'] };
  }
  if (tahmin.tur === 'tablo') {
    return {
      ...ortak, tur: 'tablo', satirEnCok: 50,
      sutunlar: liste.length > 0 ? sutunlar(liste) : /ölçüm/.test(kucukHarf(baslik)) ? OLCUM_SUTUNLARI.map((s) => ({ ...s })) : sutunlar(['Açıklama', 'Adet']),
    };
  }
  if (liste.length === 2 && kucukHarf(liste.join('/')) === 'evet/hayır') return alan('evet-hayir');
  const olculu = /^([\d.,]*)\s*(\D+)$/u.exec(ek);
  const birim = olculu === null ? null : birimBul(olculu[2] ?? '');
  if (birim !== null) { const o = alan('sayi', { birim }); return olculu?.[1] === '' ? o : { ...o, ipucu: ek }; }
  if (liste.length > 1) return alan('secim', { secenekler: liste });
  switch (tahmin.tur) {
    case 'sayi': return ipuclu(alan('sayi', { birim: tahmin.birim ?? null }));
    case 'metin': case 'cok-satir': case 'tarih': case 'saat': case 'evet-hayir': return ipuclu(alan(tahmin.tur));
    case 'kisi': case 'firma': case 'is-emri': case 'malzeme': case 'istasyon': case 'olcu-aleti':
      return ipuclu({ ...ortak, tur: 'bagli-alan', kaynak: tahmin.tur, zorunlu, yarim: true });
    case 'ek': return ipuclu({ ...ortak, tur: 'ek', enCok: 3, ...(zorunlu && { zorunlu }) });
    case 'puan-tablosu': case 'faaliyet-tablosu': return ipuclu({ ...bosOge(tahmin.tur), ...ortak });
    case 'secim': case 'coklu': case 'bolum-basligi': case 'sabit-metin': return ipuclu(alan('metin'));
  }
}

// Art arda gelen sekmeli satırlar (Excel'den birkaç sütun) tek tablodur: ilk satır sütun adları, ötekiler basılı satır.
function tablodanOge(satirlar: readonly (readonly string[])[]): Oge {
  const en = Math.max(...satirlar.map((s) => s.length));
  const dolu = Array.from({ length: en }, (_, i) => i).filter((i) => satirlar.some((s) => (s[i] ?? '') !== ''));
  const [bas = [], ...govde] = satirlar.map((s) => dolu.map((i) => s[i] ?? ''));
  return {
    anahtar: yeniAnahtar(), baslik: 'Tablo', ipucu: null, tur: 'tablo', satirEnCok: Math.max(50, Math.min(200, govde.length)),
    sutunlar: sutunlar(bas.map((ad, i) => (ad === '' ? `Sütun ${String(i + 1)}` : ad))), ...(govde.length > 0 && { sabitSatirlar: govde }),
  };
}

const TIRNAKLI = /(^|[\t\n])"(?:[^"]|"")*"(?=[\t\n]|$)/;
function hucrele(metin: string): string[][] {
  const m = metin.replace(/\r\n?/g, '\n');
  const satirlar = TIRNAKLI.test(m) ? tsvCoz(m) : m.split('\n').map((s) => s.split('\t'));
  return satirlar.map((s) => s.map((h) => h.replace(/\s+/g, ' ').trim())).filter((s) => s.some((h) => h !== ''));
}

const GOVDE_EN_COK = 950_000;
export const govdeBoyu = (ogeler: readonly Oge[]): number => new TextEncoder().encode(JSON.stringify(kisaHucreler({ ogeler }))).length;

export interface YazidanSonuc { ogeler: Oge[]; kalan: { yazi: string; neden: string }[] }
// Alınmayan satır nedeniyle birlikte döner; yazan kişi onu kutuda düzeltir.
export function yazidanOgeler(metin: string, var_: readonly Oge[]): YazidanSonuc {
  const ogeler: Oge[] = [];
  const kalan: YazidanSonuc['kalan'] = [];
  let boy = govdeBoyu(var_);
  const al = (o: Oge | null, yazi: string) => {
    const ek = o === null ? 0 : govdeBoyu([o]);
    const neden = o === null ? 'Alan adı yok.'
      : ogeSorunu(o) ?? (var_.length + ogeler.length >= OGE_EN_COK ? `Bir formda en çok ${String(OGE_EN_COK)} alan olur.`
        : boy + ek > GOVDE_EN_COK ? 'Form kaydedilemeyecek kadar büyüdü.' : null);
    if (o === null || neden !== null) { kalan.push({ yazi, neden: neden ?? '' }); return; }
    ogeler.push(o);
    boy += ek;
  };
  const satirlar = hucrele(metin);
  // Numarası silinince birbirinin aynısı olacak satırlar ("1. Vardiya adedi", "2. Vardiya adedi") numarasını korur.
  const numarasiz = (yazi: string) => kucukHarf(yazi.replace(SIRA_NO, '').split(':')[0] ?? '').trim();
  const sayim = new Map<string, number>();
  for (const s of satirlar) { const ad = numarasiz(s.join(' ').trim()); sayim.set(ad, (sayim.get(ad) ?? 0) + 1); }
  for (let i = 0; i < satirlar.length; i += 1) {
    const s = satirlar[i] ?? [];
    if (s.filter((h) => h !== '').length < 2) { const yazi = s.join(' ').trim(); al(satirdanOge(yazi, (sayim.get(numarasiz(yazi)) ?? 0) > 1), yazi); continue; }
    let son = i;
    while ((satirlar[son + 1]?.length ?? 0) > 1) son += 1;
    const blok = satirlar.slice(i, son + 1);
    al(tablodanOge(blok), blok.map((x) => x.join('\t')).join('\n'));
    i = son;
  }
  return { ogeler, kalan };
}
