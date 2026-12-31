import type { IzliIstek, MalzemeIstegi, MalzemeIstekleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ParcaHali, MalzemeTakibi, TakipEki, TakipKisisi, TakipParcasi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { birimliMiktar, MALZEME_TURU } from './gorunum.ts';

// Bir malzemenin isteğinden teslimine kadar izi. Okut'un bütün listeleri ve depo penceresi satırını bundan çizer.
export type Takip = MalzemeTakibi;
export type { TakipParcasi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
const TUR_SIMGESI: Record<NonNullable<Takip['tur']>, SimgeAdi> = { hammadde: 'layers', yarimamul: 'gear', mamul: 'cube', sarf: 'drop', demirbas: 'tool', hizmet: 'wrench', ticari_mal: 'box' };
export const turSimgesi = (tur: Takip['tur'] | undefined): SimgeAdi => (tur == null ? 'box' : TUR_SIMGESI[tur]);
export const turu = (t: Takip): { ad: string; simge: SimgeAdi } => (t.tur === null ? { ad: 'Malzeme', simge: 'box' } : { ad: MALZEME_TURU[t.tur], simge: turSimgesi(t.tur) });
export const parcasi = (e: TakipEki): TakipParcasi | undefined => e.t.parcalar.find((p) => p.id === e.parcaId);

// Durum adlarının tek yeri: aynı hâl her listede aynı sözle geçer.
export const HAL: Record<ParcaHali | 'bekliyor', { ad: string; ton: RozetTonu; simge: SimgeAdi }> = {
  bekliyor: { ad: 'İstendi', ton: 'pasif', simge: 'user' }, sepette: { ad: 'Sepette', ton: 'uyari', simge: 'cart' }, yolda: { ad: 'Yolda', ton: 'bilgi', simge: 'truck' },
  alindi: { ad: 'Alındı', ton: 'tamam', simge: 'check' }, red: { ad: 'Reddedildi', ton: 'hata', simge: 'x' }, geri: { ad: 'Geri çekildi', ton: 'pasif', simge: 'back' },
  sure: { ad: 'Süresi doldu', ton: 'pasif', simge: 'clock' }, geri_alindi: { ad: 'Geri alındı', ton: 'pasif', simge: 'back' }, duzeltildi: { ad: 'Düzeltildi', ton: 'pasif', simge: 'edit' },
};
const topla = (l: readonly { miktar: string }[]): number => Math.round(l.reduce((t, x) => t + Number(x.miktar), 0) * 1000) / 1000;
export interface Dagilim { alindi: number; yolda: number; sepette: number; bekliyor: number }
export function dagilim(t: Takip): Dagilim {
  const al = (h: ParcaHali) => topla(t.parcalar.filter((p) => p.hal === h));
  return { alindi: al('alindi'), yolda: al('yolda'), sepette: al('sepette'), bekliyor: Number(t.bekleyen) };
}
export function takipDurumu(t: Takip): { etiket: string; ton: RozetTonu } {
  if (t.iptal) return { etiket: 'İptal edildi', ton: 'pasif' };
  const d = dagilim(t);
  const dolu = (['alindi', 'yolda', 'sepette', 'bekliyor'] as const).filter((k) => d[k] > 0);
  if (dolu.length > 1 && d.alindi > 0) return { etiket: 'Kısmen alındı', ton: 'uyari' };
  if (dolu.length > 1 && d.yolda > 0) return { etiket: 'Kısmen yolda', ton: 'bilgi' };
  const k = dolu[0];
  if (k === undefined) { const h = HAL[t.parcalar.at(-1)?.hal ?? 'bekliyor']; return { etiket: h.ad, ton: h.ton }; }
  if (k === 'bekliyor' && t.stokYok) return { etiket: 'Stokta yok', ton: 'hata' };
  const h = HAL[dolu.at(-1)!];
  return { etiket: h.ad, ton: h.ton };
}
export const acikMi = (t: Takip): boolean => { const d = dagilim(t); return !t.iptal && d.yolda + d.sepette + d.bekliyor > 0; };
export const kisiMetni = (k: TakipKisisi): string => (k.ben ? 'Siz' : k.ad);
const GUN = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Istanbul' });
const SAAT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const kisaZaman = (iso: string, simdi = new Date()): string => { const d = new Date(iso); return GUN.format(d) === GUN.format(simdi) ? SAAT.format(d) : `${GUN.format(d)} ${SAAT.format(d)}`; };
export const isMetniTam = (t: Takip): string => [t.emirNo, t.op, t.urun].filter(Boolean).join(' · ') || 'Emirsiz';
export const miktarli = (t: Pick<Takip, 'birim'>, m: string | number): string => birimliMiktar(String(m), t.birim);
export const yerSimgesi = (depo: boolean): SimgeAdi => (depo ? 'depo-rafi' : 'makine');

// İstek listesinde kişinin görüşü dışındaki isteğin izi gelmez; satır isteğin kendi alanlarından çizilir, bilinmeyen kişi ve saat boş kalır.
export function istekIzi(i: MalzemeIstegi): Takip {
  const parca = (id: number | null, no: string | null, hal: ParcaHali, miktar: string): TakipParcasi => ({ id, no, hal, miktar, nereden: i.kaynakIstasyonAd ?? 'Depo', op: null, lot: null, partiId: null, goturen: null, sepet: null,
    gonderim: null, alan: null, kapatan: null, kapanis: null, neden: null, surum: null, onaysiz: null, itiraz: null });
  const yolda = i.yoldaTeslim ? i.yoldaKismi?.yolda ?? i.miktar : null, kapali = i.durum === 'teslim' || i.durum === 'iptal';
  return {
    anahtar: `i${String(i.id)}`, no: i.no, malzemeAd: i.malzemeAd ?? `Kart ${String(i.malzemeId)}`, tur: null, birim: null, istenen: i.miktar, bekleyen: kapali || (yolda !== null && !i.yoldaKismi) ? '0' : i.yoldaKismi?.kalan ?? i.miktar,
    stokYok: i.durum === 'stok_yok', hazirlik: i.durum === 'hazirlaniyor' || i.durum === 'hazirlandi' ? i.durum : null, isteyen: i.kisiAd === null ? null : { ad: i.kisiAd, ben: false }, acilis: i.acilis,
    nereden: i.kaynakIstasyonAd ?? 'Depo', nereye: i.istasyonAd ?? i.kisiAd ?? '', depodan: i.kaynakIstasyonId == null, depoya: false, emirNo: i.emirNo ?? null, op: null, urun: i.urunAd ?? null,
    parcalar: i.durum === 'teslim' ? [parca(null, null, 'alindi', i.karsilanan ?? i.miktar)] : yolda !== null ? [parca(i.yoldaTeslim!.id, i.yoldaTeslim!.no, 'yolda', yolda)] : [],
    baskalari: [], baskaSayisi: 0, iptal: i.durum === 'iptal', iptalNedeni: i.redNedeni ?? null,
  };
}
export const izliYap = (i: MalzemeIstekleriCevabi['satirlar'][number]): IzliIstek => ({ ...i, takip: i.takip ?? { t: istekIzi(i) } });

// Bir kişinin iki isteği iki kişi sayılmaz; liste sınıra takıldıysa kaç kişi olduğu bilinmez, istek sayısı yazılır.
export function baskaKac(t: Pick<Takip, 'baskalari' | 'baskaSayisi'>): { n: number; ad: 'kişi' | 'istek' } {
  return t.baskaSayisi > t.baskalari.length ? { n: t.baskaSayisi, ad: 'istek' } : { n: new Set(t.baskalari.map((b) => `${String(b.kisi.ben)}${b.kisi.ad}`)).size, ad: 'kişi' };
}

// zaman null: kayıtta saati yazmayan olay (sonradan geri alınan teslimin alınma saati geri almayla ezilir).
export interface Olay { sira: string; zaman: string | null; kim: string | null; ne: string; hata: boolean; simge: SimgeAdi }
export function parcaOlaylari(p: TakipParcasi): Olay[] {
  const l: Olay[] = [];
  const ekle = (k: TakipKisisi | null, o: string, siz: string, zaman: string | null, simge: SimgeAdi, ek: { hata?: boolean; saatsiz?: boolean } = {}): void => {
    if (zaman !== null) l.push({ sira: zaman, zaman: ek.saatsiz ? null : zaman, kim: k === null ? null : kisiMetni(k), ne: k?.ben ? siz : o, hata: ek.hata ?? false, simge });
  };
  const nedenli = (m: string): string => (p.neden ? `${m}: ${p.neden}` : m);
  ekle(p.goturen, 'sepetine aldı', 'sepetinize aldınız', p.sepet, 'cart');
  if (p.id === null) ekle(p.goturen, 'depodan verdi', 'depodan verdiniz', p.kapanis, 'check');
  else if (p.onaysiz === 'birakti') ekle(p.goturen, 'bıraktı', 'bıraktınız', p.kapanis, 'check');
  else {
    ekle(p.goturen, 'yola çıkardı', 'yola çıkardınız', p.gonderim, 'truck');
    if (p.hal === 'alindi') ekle(p.alan, p.onaysiz ? 'okutarak aldı' : 'teslim aldı', p.onaysiz ? 'okutarak aldınız' : 'teslim aldınız', p.kapanis, 'check');
  }
  if (p.hal === 'red') ekle(p.alan, nedenli('reddetti'), nedenli('reddettiniz'), p.kapanis, 'x', { hata: true });
  if (p.hal === 'geri') ekle(p.kapatan, 'geri çekti', 'geri çektiniz', p.kapanis, 'back');
  if (p.hal === 'sure') ekle(null, 'Süresi doldu, kendiliğinden kapandı', '', p.kapanis, 'clock');
  if (p.hal === 'geri_alindi' || p.hal === 'duzeltildi') {
    ekle(p.alan, 'teslim almıştı', 'teslim almıştınız', p.alan === null ? null : p.kapanis, 'check', { saatsiz: true });
    if (p.hal === 'geri_alindi') ekle(p.kapatan, 'teslimi geri aldı', 'teslimi geri aldınız', p.kapanis, 'back'); else ekle(p.kapatan, 'kaydı düzeltti, yerine yenisi yazıldı', 'kaydı düzelttiniz, yerine yenisi yazıldı', p.kapanis, 'edit');
  }
  if (p.itiraz) ekle(null, p.itiraz.iadeNo === null ? 'İtiraz edildi' : `İtiraz edildi, iadesi ${p.itiraz.iadeNo}`, '', p.kapanis, 'alert', { hata: true, saatsiz: true });
  return l;
}

// Sıra bakandaysa ne yapacağı: al (geleni teslim alır), gotur (sepetindekini götürür), hazirla (henüz alınmamış kısmı hazırlar).
export type Sizde = 'al' | 'gotur' | 'hazirla' | null;
const SIRA = ['bekliyor', 'sepette', 'yolda', 'alindi'] as const;
export const bolunduMu = (t: Takip): boolean => { const d = dagilim(t); return SIRA.filter((k) => d[k] > 0).length > 1; };
// Kartın anlattığı durak: sıra bakandaysa onun işi, değilse yolun en ilerisindeki açık kısım.
const odak = (t: Takip, sizde: Sizde): (typeof SIRA)[number] | null => {
  const d = dagilim(t), istenen = sizde === null ? null : ({ al: 'yolda', gotur: 'sepette', hazirla: 'bekliyor' } as const)[sizde];
  if (istenen !== null && d[istenen] > 0) return istenen;
  return (['yolda', 'sepette', 'bekliyor', 'alindi'] as const).find((k) => d[k] > 0) ?? null;
};

// Yolun durakları: istendi, sepette, yolda, gideceği yer. İstek açılmadan gönderilende ilk durak yoktur. kismi: miktarın bir bölümü orada, kart onu anlatmıyor.
export interface Durak { ad: string; simge: SimgeAdi; hal: 'bitti' | 'simdi' | 'kismi' | 'bekliyor' | 'sorun'; miktar: string | null }
export function duraklar(t: Takip, parca: TakipParcasi | undefined, sizde: Sizde): Durak[] {
  const adlar: { ad: string; simge: SimgeAdi }[] = [...(['bekliyor', 'sepette', 'yolda'] as const).map((k) => ({ ad: HAL[k].ad, simge: HAL[k].simge })), { ad: t.nereye || 'Yeri seçilmedi', simge: yerSimgesi(t.depoya) }];
  const d = dagilim(t), son = parca ?? t.parcalar.at(-1), bolundu = !parca && bolunduMu(t);
  const simdi = parca ? parca.hal : t.iptal ? null : odak(t, sizde) ?? son?.hal ?? 'bekliyor';
  const yer = SIRA.findIndex((k) => k === simdi);
  const l: Durak[] = adlar.map((x, i) => {
    const k = SIRA[i]!, n = d[k];
    if (bolundu) return { ...x, hal: k === simdi ? 'simdi' : n === 0 ? 'bekliyor' : k === 'alindi' ? 'bitti' : 'kismi', miktar: n > 0 ? miktarli(t, n) : null };
    return { ...x, hal: yer < 0 ? (t.iptal ? (i === 0 ? 'bitti' : 'bekliyor') : 'bitti') : i < yer || (i === 3 && yer === 3) ? 'bitti' : i === yer ? 'simdi' : 'bekliyor', miktar: null };
  });
  if (yer < 0 && !t.iptal && son) l[3] = { ad: HAL[son.hal].ad, simge: HAL[son.hal].simge, hal: 'sorun', miktar: null };
  if (t.stokYok && !parca && d.bekliyor > 0) l[0] = { ...l[0]!, ad: 'Stokta yok', simge: 'alert', hal: 'sorun' };
  return t.isteyen === null ? l.slice(1) : l;
}

// Kartın tek cümlesi: şimdi kimde, sıradaki adım kimin. Bölünen istekte kaç adedi anlattığını da söyler; yalnız o kısmın kişileri sayılır.
export interface Cumle { metin: string; simge: SimgeAdi; ton?: 'sorun' }
export function cumle(t: Takip, parca: TakipParcasi | undefined, sizde: Sizde): Cumle {
  if (t.iptal) return { metin: `İstek iptal edildi${t.iptalNedeni ? `: ${t.iptalNedeni}` : ''}`, simge: 'x' };
  const hal = parca?.hal ?? odak(t, sizde) ?? t.parcalar.at(-1)?.hal ?? 'bekliyor', kac = !parca && bolunduMu(t);
  if (hal === 'bekliyor') {
    const n = miktarli(t, t.bekleyen);
    if (t.stokYok) return { metin: 'Stokta yok, gelmesi bekleniyor', simge: 'alert', ton: 'sorun' };
    if (sizde === 'hazirla' && t.isteyen !== null) return { metin: kac ? `Sizden ${n} bekleniyor` : t.isteyen.ben ? 'Siz istediniz' : `${t.isteyen.ad} sizden istedi`, simge: 'user' };
    const fiil = t.hazirlik === 'hazirlandi' ? 'hazırladı, yola çıkacak' : t.hazirlik === 'hazirlaniyor' ? 'hazırlıyor' : 'hazırlayacak';
    return { metin: `${t.nereden} ${kac ? `${n} ` : ''}${fiil}`, simge: yerSimgesi(t.depodan) };
  }
  const orada = parca ? [parca] : t.parcalar.filter((p) => p.hal === hal), p = orada.at(-1)!;
  if (hal === 'yolda' || hal === 'sepette') {
    const benim = orada.filter((x) => x.goturen?.ben === true), baska = orada.filter((x) => x.goturen !== null && !x.goturen.ben);
    const benimki = sizde === 'gotur' || baska.length === 0, l = benimki ? benim : baska, n = miktarli(t, topla(l));
    if (l.length === 0) return { metin: hal === 'sepette' ? 'Sepette, yola çıkacak' : `Yolda, ${t.nereye} alacak`, simge: HAL[hal].simge };
    if (benimki) return { metin: hal === 'sepette' ? `${kac ? `${n} s` : 'S'}epetinizde, siz götüreceksiniz` : `${kac ? `${n} g` : 'G'}önderdiniz, ${t.nereye} alacak`, simge: 'user' };
    const adlar = [...new Set(l.map((x) => x.goturen!.ad))], kim = adlar.length > 1 ? `${String(adlar.length)} kişi` : adlar[0]!;
    return { metin: `${kim}${kac || adlar.length > 1 || benim.length > 0 ? `, ${n}` : ''} ${hal === 'yolda' ? 'getiriyor' : 'sepetine aldı'}`, simge: adlar.length > 1 ? 'users' : 'user' };
  }
  if (p.itiraz) return { metin: p.itiraz.iadeNo === null ? 'İtiraz edildi' : `İtiraz edildi, iadesi ${p.itiraz.iadeNo}`, simge: 'alert', ton: 'sorun' };
  const kisi = (k: TakipKisisi | null, o: string, siz: string): string => (k === null ? '' : k.ben ? `Siz ${siz}` : `${k.ad} ${o}`);
  if (hal === 'alindi') {
    const alanlar = new Set(orada.map((x) => (x.alan === null ? '' : kisiMetni(x.alan))));
    if (alanlar.size > 1) return { metin: `${String(orada.length)} seferde teslim alındı`, simge: 'users' };
    const metin = p.alan !== null ? (p.onaysiz ? kisi(p.alan, 'okutarak aldı', 'okutarak aldınız') : kisi(p.alan, 'teslim aldı', 'teslim aldınız'))
      : p.id === null ? kisi(p.goturen, 'depodan verdi', 'depodan verdiniz') : kisi(p.goturen, 'bıraktı', 'bıraktınız');
    return { metin: metin || 'Teslim alındı', simge: 'user' };
  }
  if (hal === 'red') return { metin: `${kisi(p.alan, 'reddetti', 'reddettiniz') || 'Reddedildi'}${p.neden ? `: ${p.neden}` : ''}`, simge: 'alert', ton: 'sorun' };
  if (hal === 'sure') return { metin: 'Alınmadı, süresi doldu', simge: 'clock' };
  if (hal === 'duzeltildi') return { metin: 'Kaydı düzeltildi, yerine yenisi yazıldı', simge: 'edit' };
  return { metin: (hal === 'geri' ? kisi(p.kapatan, 'geri çekti', 'geri çektiniz') : kisi(p.kapatan, 'teslimi geri aldı', 'teslimi geri aldınız')) || HAL[hal].ad, simge: 'back' };
}
