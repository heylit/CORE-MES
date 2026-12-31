import type { FormOzetSatiri } from '../../../ortak/arayuz/index.ts';
import { OLAY_KATEGORILERI, type AkisDegerleri, type AkisHatalari } from './akislar.ts';
import { kisaTarih, kurusluMetin, tarih } from './bicim.ts';
import { firmaEtiketi, sayi, tlKuru, yuvarla, type Belge, type HazirVeri } from './donustur.ts';
import { bakiyeHatasi, kurHatasi, parcaHatasi, tutarHatasi, tutarSayisi } from './sayi-alani.ts';

// Kısa olaylar (5502): faturasız ödeme, bakiye eşitleme, aktarım, mahsup ve avans. Eksikler ve özet; komutları akislar.ts'tedir.

export type KisaOlay = 'sabit' | 'banka' | 'virman' | 'mahsup' | 'avans';
export const NEDEN_EN_AZ = 3;
const TARIH = 'Tarihi yazın.', HESAP = 'Hesap seçin.';
const belgesi = (V: HazirVeri, no: string): Belge | undefined => V.belgeById.get(Number(no));

/** Mahsubun iki faturası farklı para birimindeyse alış tarafının tutarı ayrıca yazılır. */
export const mahsupCapraz = (d: AkisDegerleri, V: HazirVeri): boolean => { const s = belgesi(V, d.satis), a = belgesi(V, d.alis); return s !== undefined && a !== undefined && s.paraBirimi !== a.paraBirimi; };
/** Avans ile fatura farklı para birimindeyse çapraz kur gerekir. */
export const avansCapraz = (d: AkisDegerleri, V: HazirVeri): boolean => { const o = V.odemeById.get(Number(d.odeme)), b = belgesi(V, d.belge); return o !== undefined && b !== undefined && o.paraBirimi !== b.paraBirimi; };

const AYNI_FIRMA = 'İki fatura aynı firmanın olmalı.', AYNI_HESAP = 'Para aynı hesaba aktarılmaz.';
/** Seçilen iki değer birbiriyle uyuşmuyorsa nedeni; kaydetmeyi beklemeden yazar. */
export function uyusmazlik(tur: 'mahsup' | 'virman', d: AkisDegerleri, V: HazirVeri): string | undefined {
  if (tur === 'virman') return d.hedef !== '' && d.hedef === d.kaynak ? AYNI_HESAP : undefined;
  const s = belgesi(V, d.satis), a = belgesi(V, d.alis);
  return s !== undefined && a !== undefined && s.firmaId !== a.firmaId ? AYNI_FIRMA : undefined;
}

function sabitHatalari(d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const h = V.hesapById.get(Number(d.hesap)), kredi = d.cat === 'kredi', anapara = kredi ? parcaHatasi(d.principal) : null, faiz = kredi ? parcaHatasi(d.interest) : null;
  const tutar = kredi ? null : tutarHatasi(d.amount), hesap = h === undefined ? HESAP : tlKuru(V, h.paraBirimi) === null ? `${h.paraBirimi} için kur yok: Ayarlar > Kurlar'dan bugünün kurunu girin.` : null;
  const bos = kredi && anapara === null && faiz === null && !(tutarSayisi(d.principal) + tutarSayisi(d.interest) > 0) ? 'Anapara veya faiz tutarını yazın.' : null;
  return {
    ...(anapara ?? bos ? { principal: (anapara ?? bos)! } : {}), ...(faiz === null ? {} : { interest: faiz }), ...(tutar === null ? {} : { amount: tutar }),
    ...(d.date ? {} : { date: TARIH }), ...(hesap === null ? {} : { hesap }),
  };
}
function mahsupHatalari(d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const s = belgesi(V, d.satis), a = belgesi(V, d.alis), firma = uyusmazlik('mahsup', d, V), satisTutari = tutarHatasi(d.satisTutari), alisTutari = mahsupCapraz(d, V) ? tutarHatasi(d.alisTutari) : null;
  return {
    ...(s ? {} : { satis: 'Satış faturasını seçin.' }),
    ...(a === undefined ? { alis: 'Alış faturasını seçin.' } : firma === undefined ? {} : { alis: firma }),
    ...(satisTutari === null ? {} : { satisTutari }), ...(alisTutari === null ? {} : { alisTutari }), ...(d.date ? {} : { date: TARIH }),
  };
}
export function kisaHatalar(tur: KisaOlay, d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const tutar = tur === 'virman' || tur === 'avans' ? tutarHatasi(d.amount) : null, gun = d.date ? {} : { date: TARIH };
  if (tur === 'sabit') return sabitHatalari(d, V);
  if (tur === 'mahsup') return mahsupHatalari(d, V);
  if (tur === 'banka') {
    const gercek = bakiyeHatasi(d.gercek);
    return {
      ...(V.hesapById.has(Number(d.hesap)) ? {} : { hesap: HESAP }), ...(gercek === null ? {} : { gercek }),
      ...(d.aciklama.trim().length < NEDEN_EN_AZ ? { aciklama: `Eşitleme nedenini yazın (en az ${String(NEDEN_EN_AZ)} karakter).` } : {}),
    };
  }
  if (tur === 'virman') {
    return {
      ...(V.hesapById.has(Number(d.kaynak)) ? {} : { kaynak: HESAP }),
      ...(!V.hesapById.has(Number(d.hedef)) ? { hedef: HESAP } : d.hedef === d.kaynak ? { hedef: AYNI_HESAP } : {}),
      ...gun, ...(tutar === null ? {} : { amount: tutar }),
    };
  }
  const kur = avansCapraz(d, V) ? kurHatasi(d.capraz) : null;
  return {
    ...(V.odemeById.has(Number(d.odeme)) ? {} : { odeme: 'Dağıtılmamış ödemeyi seçin.' }), ...(belgesi(V, d.belge) ? {} : { belge: 'Kapatılacak faturayı seçin.' }),
    ...(tutar === null ? {} : { amount: tutar }), ...(kur === null ? {} : { capraz: kur }), ...gun,
  };
}

export interface BakiyeFarki { pb: string; gercek: number; sistem: number; fark: number }
/** Gerçek bakiye okunmuyorsa ya da hesap seçilmemişse null. */
export function bakiyeFarki(d: AkisDegerleri, V: HazirVeri): BakiyeFarki | null {
  const h = V.hesapById.get(Number(d.hesap));
  if (h === undefined || bakiyeHatasi(d.gercek) !== null) return null;
  const gercek = tutarSayisi(d.gercek), sistem = Number(h.bakiye);
  return { pb: h.paraBirimi, gercek, sistem, fark: yuvarla(gercek - sistem) };
}
export const isaretli = (n: number, pb: string): string => `${n < 0 ? '−' : n > 0 ? '+' : ''}${kurusluMetin(Math.abs(n), pb)}`;

export const bakiyeMetni = (n: number, pb: string): string => isaretli(n, pb).replace('+', '');

interface Ozet { sonuc: string; satirlar: FormOzetSatiri[] }
type Alan = keyof AkisDegerleri;
export function kisaOzet(tur: KisaOlay, d: AkisDegerleri, h: AkisHatalari, V: HazirVeri): Ozet {
  const satir = (ad: string, alan: Alan, deger: string | undefined): FormOzetSatiri => ({ ad, deger: h[alan] === undefined && deger !== undefined ? deger : null, zorunlu: true, git: alan });
  const para = (alan: 'amount' | 'principal' | 'interest' | 'satisTutari' | 'alisTutari', pb: string | undefined): string => kurusluMetin(tutarSayisi(d[alan]), pb ?? 'TRY');
  const hesapAdi = (no: string): string | undefined => V.hesapById.get(Number(no))?.ad;
  const gun = satir('Tarih', 'date', tarih(d.date));
  const fatura = (b: Belge | undefined): string | undefined => (b === undefined ? undefined : b.belgeNo ?? `${kisaTarih(b.belgeTarihi)} tarihli`);
  if (tur === 'sabit') {
    const hesap = V.hesapById.get(Number(d.hesap)), pb = hesap?.paraBirimi, odeme = satir('Paranın çıktığı hesap', 'hesap', hesap && d.date ? `${hesap.ad}, ${kisaTarih(d.date)}` : undefined);
    const ne = { ad: 'Ne için', deger: OLAY_KATEGORILERI.sabit.find(([k]) => k === d.cat)?.[1] ?? d.cat };
    if (d.cat !== 'kredi') return { sonuc: h.amount === undefined ? `Toplam ${para('amount', pb)}` : 'Tutar yazılmadı', satirlar: [ne, satir('Tutar', 'amount', para('amount', pb)), odeme] };
    const toplam = yuvarla(tutarSayisi(d.principal) + tutarSayisi(d.interest)), belli = h.principal === undefined && h.interest === undefined;
    const parca = (ad: string, alan: 'principal' | 'interest'): FormOzetSatiri => ({ ad, deger: h[alan] === undefined && tutarSayisi(d[alan]) > 0 ? para(alan, pb) : null, git: alan });
    return { sonuc: belli ? `Toplam ${kurusluMetin(toplam, pb ?? 'TRY')}` : 'Tutar yazılmadı', satirlar: [ne, parca('Anapara', 'principal'), parca('Faiz', 'interest'), odeme] };
  }
  if (tur === 'banka') {
    const f = bakiyeFarki(d, V), hesap = V.hesapById.get(Number(d.hesap));
    return {
      sonuc: f === null ? 'Gerçek bakiye yazılmadı' : f.fark === 0 ? 'Fark yok' : `Fark ${isaretli(f.fark, f.pb)}`,
      satirlar: [
        satir('Hesap', 'hesap', hesap?.ad), ...(hesap === undefined ? [] : [{ ad: 'Sistemdeki', deger: bakiyeMetni(Number(hesap.bakiye), hesap.paraBirimi), yon: 'ayni' as const }]),
        satir('Gerçek', 'gercek', f === null ? undefined : bakiyeMetni(f.gercek, f.pb)),
        ...(f === null ? [] : [{ ad: 'Fark', deger: isaretli(f.fark, f.pb), yon: 'ayni' as const }]),
        satir('Neden', 'aciklama', d.aciklama.trim()),
      ],
    };
  }
  if (tur === 'virman') {
    const pb = V.hesapById.get(Number(d.kaynak))?.paraBirimi;
    return { sonuc: h.amount === undefined ? para('amount', pb) : 'Tutar yazılmadı', satirlar: [satir('Çıkan hesap', 'kaynak', hesapAdi(d.kaynak)), satir(uyusmazlik('virman', d, V) ? 'Giren hesap (aynı hesap)' : 'Giren hesap', 'hedef', hesapAdi(d.hedef)), satir('Tutar', 'amount', para('amount', pb)), gun] };
  }
  if (tur === 'mahsup') {
    const s = belgesi(V, d.satis), a = belgesi(V, d.alis), capraz = mahsupCapraz(d, V), firma = s && firmaEtiketi(V, s.firmaId);
    return {
      sonuc: h.satisTutari === undefined ? `${para('satisTutari', s?.paraBirimi)} mahsup edilir` : 'Tutar yazılmadı',
      satirlar: [
        ...(firma ? [{ ad: 'Firma', deger: firma, yon: 'ayni' as const }] : []), satir('Satış faturası', 'satis', fatura(s)), satir(uyusmazlik('mahsup', d, V) ? 'Alış faturası (firma farklı)' : 'Alış faturası', 'alis', fatura(a)),
        satir(capraz ? 'Satışta kapanan' : 'Kapanan', 'satisTutari', para('satisTutari', s?.paraBirimi)), ...(capraz ? [satir('Alışta kapanan', 'alisTutari', para('alisTutari', a?.paraBirimi))] : []), gun,
      ],
    };
  }
  const o = V.odemeById.get(Number(d.odeme)), b = belgesi(V, d.belge), acik = b === undefined ? 0 : sayi(b.kalan) - tutarSayisi(d.amount);
  return {
    sonuc: h.amount === undefined ? `${para('amount', b?.paraBirimi)} düşülür` : 'Tutar yazılmadı',
    satirlar: [
      satir('Avans', 'odeme', o === undefined ? undefined : `${kisaTarih(o.tarih)}, ${kurusluMetin(sayi(o.kalan), o.paraBirimi)}`), satir('Fatura', 'belge', fatura(b)), satir('Kapanan', 'amount', para('amount', b?.paraBirimi)),
      ...(b !== undefined && h.amount === undefined && acik >= 0 ? [{ ad: 'Faturanın kalanı', deger: kurusluMetin(yuvarla(acik), b.paraBirimi), yon: 'ayni' as const }] : []),
      ...(avansCapraz(d, V) ? [satir('Çapraz kur', 'capraz', d.capraz.trim())] : []), gun,
    ],
  };
}
