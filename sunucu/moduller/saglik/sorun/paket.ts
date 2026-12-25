import { BILINMEYEN_EKRAN, ekranAdi, ekranKalibi } from '#paylasilan/ekran-yollari.ts';
import { IS_ADLARI } from '#paylasilan/is-adlari.ts';
import { GIZLENDI, SORUN_KISI_EN_COK, SORUN_TURLERI, type SorunTuru } from '#paylasilan/sorun-degerleri.ts';
import type { SorunAdimi, SorunAyrintisi, SorunPaketi, SorunPaketiSecimi } from '#paylasilan/sozlesme/sorun.ts';
import { taninanNedenAdi } from './kurallar.ts';
import type { StokUyusmazligi } from './stok-uyusmazligi.ts';

// Geliştirme paketi: sorunun düzeltmeyi yapacak kişiye verilen metni. Dışarı çıkabilir; bu yüzden izin listesiyle kurulur: her değer
// bilinen bir listeden, sayıdan ya da sabit bir biçimden geçer, geçmeyen yazılmaz. Kaydın yeni alanı buraya yazılmadıkça pakete girmez.
export interface PaketBilgisi {
  bilinenUcMu: (anahtar: string) => boolean;
  // İletide yazan kısıt veritabanı şemasında varsa adı, yoksa null.
  kisit: string | null;
  // Yalnız stok uyuşmazlığında; okunamadıysa null.
  stok?: StokUyusmazligi | null;
}

const BILINMIYOR = 'bilinmiyor';
const TUR_ADI: Record<SorunTuru, string> = {
  ekran: 'Ekran hatası', sunucu: 'Sunucu hatası', takilma: 'Takılma', kapanma: 'Kapanma', is: 'Zamanlanmış iş', sayi: 'Sayı uyuşmazlığı',
};
const NEDEN_ADI: Record<string, string> = {
  'eski-sekme': 'güncellemeden sonra yenilenmemiş sekme', mesgul: 'sunucu meşgul', 'disk-dolu': 'sunucunun diski dolu', 'vt-yok': 'veritabanına ulaşılamadı',
  'sure-doldu': 'sorgu süreyi aştı', 'bozuk-sorgu': 'veritabanı sorgusu çalışmadı', takilma: 'sunucu takıldı', 'bellek-tasmasi': 'bellek yetmedi',
  'yakalanmamis-hata': 'yakalanmamış hata', donma: 'sunucu dondu', bilinmiyor: 'neden bilinmiyor', 'is-dustu': 'iş hatayla durdu',
  'stok-defter': 'stok bakiyesi hareketlerin toplamını tutmuyor',
};
const nedenAdi = (neden: string): string => (Object.hasOwn(NEDEN_ADI, neden) ? NEDEN_ADI[neden] ?? '' : taninanNedenAdi(neden));

const HATA_TURLERI: ReadonlySet<string> = new Set([
  'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError', 'InternalError', 'DOMException',
  'AbortError', 'NotFoundError', 'InvalidStateError', 'NotAllowedError', 'QuotaExceededError', 'SecurityError', 'TimeoutError', 'ZodError',
]);

// "23505 stok_kod_benzersiz: ileti" ya da "TypeError: ileti" (kurallar.ts yazar).
export function iletiParcala(ileti: string): { vtKodu: string | null; kisit: string | null; tur: string | null; metin: string } {
  const vt = /^([0-9A-Z]{5})(?: ([a-z0-9_]{1,63}))?: ([\s\S]*)$/.exec(ileti);
  if (vt !== null && /\d/.test(vt[1] ?? '')) return { vtKodu: vt[1] ?? null, kisit: vt[2] ?? null, tur: null, metin: vt[3] ?? '' };
  const p = /^([A-Za-z]+): ([\s\S]*)$/.exec(ileti);
  const tur = p?.[1];
  return tur !== undefined && HATA_TURLERI.has(tur) ? { vtKodu: null, kisit: null, tur, metin: p?.[2] ?? '' } : { vtKodu: null, kisit: null, tur: null, metin: ileti };
}

// Serbest metnin maskesi. Tırnaksız adı yakalayamaz, güvence sayılmaz: metin yalnız kişi okuyup işaretlerse girer.
export const maskele = (metin: string): string => metin
  .replace(/"[^"]*"|“[^”]*”|‘[^’]*’|`[^`]*`|(?<![\p{L}\d])'[^']*'/gu, GIZLENDI)
  .replace(/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, GIZLENDI)
  .replace(/[^\s@]+@[^\s@]+/g, GIZLENDI)
  .replace(/[\p{L}\d._/:-]*\d[\p{L}\d._/:-]*/gu, GIZLENDI)
  .replace(/(?<![\p{L}])\p{Lu}{2,}(?:[-_/]\p{Lu}+)+(?![\p{L}])/gu, GIZLENDI)
  .replace(/\s+/g, ' ').trim();

const DOSYA = /^(?:assets|sunucu|paylasilan|istemci|node_modules)(?:[\\/][\w.@+-]+)+\.(?:[cm]?[jt]sx?):\d+(?::\d+)?$/;
const ISLEV = /^[\p{L}_$][\p{L}\p{N}_$]*(?:\.[\p{L}_$#][\p{L}\p{N}_$]*){0,3}$/u;

// Yığının yalnız konum satırları: ilk satır iletinin kendisidir. Tanınmayan dosyalı satır girmez, biçimsiz işlev adı "adsız" olur.
export function konumSatirlari(yigin: string): string[] {
  const satirlar: string[] = [];
  for (const satir of yigin.split('\n')) {
    const p = /^\s*at (?:async )?(?:new )?(?:(.+?) )?\(?([^()\s]+)\)?$/.exec(satir) ?? /^([^@\s]*)@(\S+)$/.exec(satir.trim());
    const [, tam = '', yer = ''] = p ?? [];
    if (!DOSYA.test(yer)) continue;
    const ad = tam.replace(/ \[as [^\]]*\]$/, '');
    satirlar.push(`at ${ISLEV.test(ad) ? ad : '(adsız)'} (${yer})`);
  }
  return satirlar;
}

const surumMetni = (surum: string | null): string => (surum !== null && /^(?:\d{4}\.\d{2}\.\d{2}-\d{1,3}|[0-9a-f]{7,40})$/.test(surum) ? surum : BILINMIYOR);
const zamanMetni = (an: string): string => new Date(an).toISOString().replace(/\.\d+Z$/, 'Z');
const saniye = (ms: number): string => `${(ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn`;

function yer(s: SorunAyrintisi, b: PaketBilgisi): string {
  if (s.tur === 'ekran') {
    const kalip = s.sayfa === null ? BILINMEYEN_EKRAN : ekranKalibi(s.sayfa);
    return kalip === BILINMEYEN_EKRAN ? 'bilinmeyen ekran' : `${ekranAdi(kalip)} ekranı (${kalip})`;
  }
  if (s.uc === null) return 'tek bir yere bağlı değil';
  if (s.tur === 'is') return Object.hasOwn(IS_ADLARI, s.uc) ? `${IS_ADLARI[s.uc] ?? ''} (${s.uc})` : 'bilinmeyen iş';
  return b.bilinenUcMu(s.uc) ? s.uc : 'bilinmeyen uç';
}

function adimSatiri(a: SorunAdimi, hataAni: number, b: PaketBilgisi): string {
  const anahtar = `${a.yontem} ${a.uc ?? ''}`;
  const once = Math.max(0, hataAni - new Date(a.an).getTime());
  return `- ${saniye(once)} önce: ${b.bilinenUcMu(anahtar) ? anahtar : 'bilinmeyen uç'}, sonuç ${String(Number(a.durum))}, ${String(Number(a.sureMs))} ms${a.kez > 1 ? `, ${String(Number(a.kez))} kez` : ''}`;
}

const kisiler = (n: number): string => (n === 0 ? 'kişiye bağlı değil' : n > SORUN_KISI_EN_COK ? `${String(SORUN_KISI_EN_COK)}+ kişi` : `${String(n)} kişi`);
const bolum = (baslik: string, satirlar: readonly string[]): string[] => (satirlar.length === 0 ? [] : ['', `## ${baslik}`, ...satirlar]);

// Paketin anlattığı örnek: en yeni, teknik izi olan.
export const paketOrnegi = (s: Pick<SorunAyrintisi, 'ornekler'>): SorunAyrintisi['ornekler'][number] | null =>
  s.ornekler.find((o) => o.ileti !== null || o.yigin !== null) ?? s.ornekler[0] ?? null;

const iletiSorulurMu = (tur: SorunTuru): boolean => tur === 'ekran' || tur === 'sunucu' || tur === 'is';

// Takılma, kapanma ve sayı uyuşmazlığının iletisini sunucu kurar (kurallar.ts), serbest metin değildir: içinden yalnız sayı alınır.
function olcuSatiri(ileti: string): string[] {
  const p = /^(?:Sunucu )?(\d[\d.]*(?:,\d)?) saniye /.exec(ileti);
  if (p !== null) return [`Süre: ${p[1] ?? ''} sn`];
  const fark = /^(\d+) stok satırı /.exec(ileti);
  return fark === null ? [] : [`Tutmayan satır: ${fark[1] ?? ''}`];
}

const KALITE_ADI: Record<string, string> = { serbest: 'serbest', karar_bekliyor: 'karar bekliyor', sartli: 'şartlı', red: 'red' };
const HAREKET_ADI: Record<string, string> = { giris: 'giriş', cikis: 'çıkış', transfer: 'taşıma', sayim_fazla: 'sayım fazlası', sayim_eksik: 'sayım eksiği', geri_alma: 'geri alma' };
const listeden = (adlar: Readonly<Record<string, string>>, anahtar: string): string => (Object.hasOwn(adlar, anahtar) ? adlar[anahtar] ?? BILINMIYOR : BILINMIYOR);
const MIKTAR = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
const ISARETLI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3, signDisplay: 'exceptZero' });
const miktar = (metin: string, bicim = MIKTAR): string => (/^-?\d{1,15}(?:\.\d{1,6})?$/.test(metin) ? bicim.format(Number(metin)) : BILINMIYOR);

function stokSatirlari(u: StokUyusmazligi): string[] {
  const satirlar = u.farklar.flatMap((f) => {
    const fark = String(Math.round((Number(f.bakiye) - Number(f.defter)) * 1000) / 1000);
    const kalan = Number(f.hareketSayisi) - f.hareketler.length;
    return [
      `- KALEM-${String(Number(f.kalem))} (${f.lotlu ? 'lotlu' : 'lotsuz'}, statü ${f.statulu ? 'var' : 'yok'}, kalite ${listeden(KALITE_ADI, f.kaliteDurumu)}): stokta ${miktar(f.bakiye)}, hareket toplamı ${miktar(f.defter)}, fark ${miktar(fark, ISARETLI)}`,
      ...(f.hareketler.length === 0 ? ['  - bu satırda hareket yok'] : f.hareketler.map((h) => `  - ${zamanMetni(h.an)} ${listeden(HAREKET_ADI, h.tur)} ${miktar(h.miktar, ISARETLI)}`)),
      ...(kalan > 0 ? [`  - daha eski ${String(kalan)} hareket var`] : []),
    ];
  });
  const kalan = Number(u.toplam) - u.farklar.length;
  return [`Son denetim: ${zamanMetni(u.an)}, tutmayan satır: ${String(Number(u.toplam))}`, ...satirlar, ...(kalan > 0 ? [`${String(kalan)} satır daha var; yalnız en büyük farklar yazıldı.`] : [])];
}

export function gelistirmePaketi(s: SorunAyrintisi, secim: SorunPaketiSecimi, b: PaketBilgisi): SorunPaketi {
  const ornek = paketOrnegi(s);
  const parca = ornek?.ileti === null || ornek?.ileti === undefined ? null : iletiParcala(ornek.ileti);
  const ileti = parca === null || !iletiSorulurMu(s.tur) ? null : maskele(parca.metin);
  const not = s.not === null ? null : maskele(s.not);
  const no = String(Number(s.id));
  const kisit = parca !== null && parca.kisit !== null && parca.kisit === b.kisit ? parca.kisit : null;
  const hataAni = ornek === null ? 0 : new Date(ornek.an).getTime();
  const metin = [
    `# Sorun S-${no}: ${nedenAdi(s.neden)}`,
    `Tür: ${SORUN_TURLERI.includes(s.tur) ? TUR_ADI[s.tur] : BILINMIYOR}`,
    `Yer: ${yer(s, b)}`,
    `Görülme: ${String(Number(s.kez))} kez, ${kisiler(Number(s.kisiSayisi))}`,
    `İlk: ${zamanMetni(s.ilkAn)}, sürüm ${surumMetni(s.ilkSurum)}`,
    `Son: ${zamanMetni(s.sonAn)}, sürüm ${surumMetni(s.sonSurum)}`,
    `Son ${String(s.gunler.length)} gün: ${s.gunler.map((n) => String(Number(n))).join(' ')}`,
    ...bolum('Önceki adımlar (Kişi 1)', (ornek?.adimlar ?? []).map((a) => adimSatiri(a, hataAni, b))),
    ...bolum('Teknik', [
      ...(parca === null ? [] : !iletiSorulurMu(s.tur) ? olcuSatiri(ornek?.ileti ?? '') : [parca.vtKodu !== null ? `Veritabanı hata kodu: ${parca.vtKodu}` : `Hata türü: ${parca.tur ?? 'bilinmeyen tür'}`]),
      ...(kisit === null ? [] : [`Kısıt: ${kisit}`]),
      ...(ornek?.yigin === null || ornek?.yigin === undefined ? [] : konumSatirlari(ornek.yigin)),
    ]),
    ...(b.stok === undefined ? [] : bolum('Stok farkları', b.stok === null ? ['Son denetim okunamadı.'] : stokSatirlari(b.stok))),
    ...(secim.ileti && ileti !== null ? bolum('Hata metni (kişi ekledi)', [ileti]) : []),
    ...(secim.not && not !== null ? bolum('Not (kişi ekledi)', [not]) : []),
    '',
  ].join('\n');
  return { dosyaAdi: `sorun-S-${no}.md`, metin, ileti, not };
}
