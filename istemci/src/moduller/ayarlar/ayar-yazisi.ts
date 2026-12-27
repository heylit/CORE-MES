import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import { TERMINAL_ETKI_KURULUMU } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';

export type AyarDegeri = Ayar['deger'];

// Konu başlığının zaten söylediği, satırda yinelenmeyen önekler.
const ONEKLER = /^(Logo'da |Logo: |Logo |SmartES'ten |SmartES: |SmartES |Üretim Terminali: |Elle üretim girişi: |Operatöre uyarı: |Gönderirken: |Üretim: |Anomali: |Eksik iş: |Termin takibi: |Teslim performansı: |Hatırlatma: |Otomatik engel: |MSA: |Yeterlilik: |3D Atölyesi: |Tezgâh: |Teklif onayı: |Fabrika Haritası: |Kurul imzası sürerken: )/;
const BIRIM = /\s*\((dakika|gün|iş günü|saat|vardiya saati|yüzde|%|sn|saniye|mm, her yüze)\)$/;

type Adli = Pick<Ayar, 'anahtar' | 'baslik' | 'tur'>;

export function kisaAd({ anahtar, baslik, tur }: Adli): string {
  let ad = anahtar.endsWith('.baglanti') ? baslik : baslik.replace(ONEKLER, '');
  if (tur === 'sayi') ad = ad.replace(BIRIM, '');
  if (anahtar.endsWith('dort-goz')) ad = ad.replace(/ dört göz( kuralı)?$/, '').replace(/nda$|ye$/, '');
  return ad === '' ? baslik : (ad[0] ?? '').toLocaleUpperCase('tr') + ad.slice(1);
}

export function birim({ baslik, tur }: Pick<Ayar, 'baslik' | 'tur'>): string | null {
  const b = tur === 'sayi' ? BIRIM.exec(baslik)?.[1] : undefined;
  return b === undefined ? null : b === 'yüzde' ? '%' : b;
}

export const sayiYazisi = (deger: number | null): string => (deger === null ? '' : String(deger).replace('.', ','));

export function degerYazisi(ayar: Ayar, deger: AyarDegeri = ayar.deger): string {
  if (typeof deger === 'boolean') return deger ? 'Açık' : 'Kapalı';
  if (deger === null || deger === '') return 'Boş';
  if (ayar.tur === 'secim') return ayar.secenekler.find((s) => s.deger === deger)?.etiket ?? String(deger);
  const b = birim(ayar);
  const yazi = typeof deger === 'number' ? sayiYazisi(deger) : deger;
  return b === null ? yazi : b === '%' ? `%${yazi}` : `${yazi} ${b}`;
}

const cumleSonu = /[.:;]\s+(?=[A-ZÇĞİÖŞÜ"%0-9a-zçğıöşü])/g;
const ayracKapali = (m: string): boolean => (m.match(/\(/g) ?? []).length === (m.match(/\)/g) ?? []).length;

// Açıklamanın hep görünen kısmı: ilk cümle ve "Dikkat:" ile başlayan cümle. Ayraç içindeki nokta ("örnek. 5") cümle sonu değildir;
// uzun cümle noktalı virgülden de bölünür.
export function ozetle(aciklama: string): { kisa: string; dikkat: string | null; uzun: boolean } {
  const onek = /^Dikkat: /.exec(aciklama)?.[0] ?? '';
  const metin = aciklama.slice(onek.length);
  let kisa = aciklama;
  for (const m of metin.matchAll(cumleSonu)) {
    const bas = metin.slice(0, m.index + 1);
    if (bas.length <= 24 || !ayracKapali(bas)) continue;
    const kalan = metin.slice(m.index + m[0].length);
    if (bas.endsWith(';') ? bas.length < 90 : !/^[A-ZÇĞİÖŞÜ"%0-9]/.test(kalan)) continue;
    kisa = onek + bas.replace(/[:;]$/, '.');
    break;
  }
  const dikkat = /(?:^|[.;] )(Dikkat: [^.]*\.)/.exec(aciklama)?.[1] ?? null;
  return { kisa, dikkat: dikkat === null || kisa.includes(dikkat) ? null : dikkat, uzun: kisa.length < aciklama.length };
}

// Boş değerin ne demek olduğu açıklamanın içinde kaybolmasın: değer boşken o cümle görünür.
export const bosAnlami = (aciklama: string): string | null => /(?:^|[.;] )(Boş(?:sa| bırakılırsa)[^.]*\.)/.exec(aciklama)?.[1] ?? null;

export const varsayilani = (ayar: Ayar): AyarDegeri | undefined => ayar.varsayilan;

// Terminal kurallarında "kurulum varsayılanı" tanımdaki ilk değerden sıkıdır: orada duran kural sapma gibi anlatılmaz.
export const kurulumVarsayilaninda = ({ anahtar, deger }: Pick<Ayar, 'anahtar' | 'deger'>): boolean =>
  deger !== null && new Map<string, AyarDegeri>(Object.entries(TERMINAL_ETKI_KURULUMU)).get(anahtar) === deger;

const LISTE_BICIMLERI: readonly (string | undefined)[] = ['ag-araligi', 'rol-kodlari', 'lsv2-makineleri'];
const ayni = (ayar: Ayar, deger: AyarDegeri): string => {
  if (deger === null) return '';
  const metin = typeof deger === 'string' ? deger.trim() : String(deger);
  if (ayar.tur === 'sayi') return metin === '' ? '' : String(Number(metin.replace(',', '.')));
  if (ayar.tur !== 'metin') return metin;
  const satirli = metin.replace(/\s+/g, ' ');
  return LISTE_BICIMLERI.includes(ayar.bicim) ? satirli.split(/\s*,\s*/).filter((p) => p !== '').sort().join(',') : satirli;
};

// Kişi için aynı olan değer değiştirilmiş sayılmaz: boş ile hiç yazılmamış, 4 ile "4", sırası farklı liste. Okunamayan kayıt her zaman
// sayılır, çünkü düzeltilmesi gerekir. Sunucu varsayılanı bildirmediyse bir şey söylenmez.
export function degistirilmisMi(ayar: Ayar): boolean {
  if (ayar.gecersiz === true) return true;
  const varsayilan = varsayilani(ayar);
  return varsayilan !== undefined && ayni(ayar, ayar.deger) !== ayni(ayar, varsayilan);
}
