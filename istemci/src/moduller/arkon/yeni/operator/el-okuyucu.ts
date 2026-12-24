import { useEffect, useRef } from 'react';
import { KOD_ONEKI, kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';
import { OLCU_OKUTMASI_GERI } from '../../../../ortak/cizim/OlcuGirisi.tsx';
import { cm1Coz } from '#paylasilan/etiket-kodu.ts';

// 1337 a: el okuyucu klavye gibi yazar ve Enter ile bitirir. Terminal kod alanı odakta olmasa da onu dinler; dokunmatik ekranda
// odaksız kalan alana yazılan okutma kaybolmasın. Okuyucuyu insan yazısından ayıran hızdır: tuşlar arası kısa, kod en az üç karakter.
export const TUS_ARALIGI_MS = 60;
export const EN_KISA_KOD = 3;

export interface OkuyucuDurumu { metin: string; son: number }
export const OKUYUCU_BASI: OkuyucuDurumu = { metin: '', son: 0 };
const DEGISTIRICI = new Set(['Shift', 'CapsLock', 'AltGraph']);

// Saf: bir tuşu ekler. Enter geldiğinde biriken hızlı yazı kod olarak döner; yavaş yazı ve kısa metin yok sayılır.
export function tusEkle(d: OkuyucuDurumu, tus: string, zaman: number): { durum: OkuyucuDurumu; kod: string | null } {
  const hizli = d.metin !== '' && zaman - d.son <= TUS_ARALIGI_MS;
  if (tus === 'Enter') return { durum: OKUYUCU_BASI, kod: hizli && d.metin.length >= EN_KISA_KOD ? d.metin : null };
  // Okuyucu büyük harf ve ":" için Shift'e basar; değiştirici tuş okutmayı bölmez.
  if (DEGISTIRICI.has(tus)) return { durum: d, kod: null };
  if (tus.length !== 1) return { durum: OKUYUCU_BASI, kod: null };
  return { durum: { metin: hizli ? d.metin + tus : tus, son: zaman }, kod: null };
}

// Terminal refakat kartını (RP:<kimlik>) işi açmak için okur. Lot ve malzeme etiketi (1908 a) çalışan işin rota girdisiyle
// karşılaştırılır; alma ve teslim yine üst çubuktaki Okut panelindedir.
// Önek ve biçim paylasilan/kod-sozlugu.ts ile aynıdır (test eşliği sabitler); okutma buraya `okutmaDuzelt`ten geçmiş gelir.
// 4404 D5, 4703: teslim etiketi (TS) başlatma penceresinde karta çevrilir, ana ekranda teslim alıp işi açar (sunucu çözer).
// 4595 a: üretim etiketi (4570; özet kodun kimliği malzeme, UE alanı emir) işi açar: emrin bu istasyondaki refakat kaydına çevrilir.
export type TerminalOkutmasi = { tur: 'kart'; kartId: number } | { tur: 'teslim'; kod: string; emirId: number | null; lotNo: string | null } | { tur: 'uretim'; emirId: number; lotNo: string | null; kod: string }
  | { tur: 'etiket'; kod: string } | { tur: 'baska'; kod: string };
export function terminalOkutmasi(ham: string): TerminalOkutmasi {
  const ozet = cm1Coz(ham);
  const ue = ozet?.alanlar.find((a) => a.anahtar === 'UE')?.deger;
  const emirId = ue !== undefined && /^\d{1,9}$/.test(ue) ? Number(ue) : null;
  const lotNo = ozet?.alanlar.find((a) => a.anahtar === 'LOT')?.deger ?? null;
  if (ozet?.kimlik.anahtar === KOD_ONEKI.malzeme && emirId !== null) return { tur: 'uretim', emirId, lotNo, kod: ham.trim() };
  // Basılı kart özet kod (CM1/RP:12/...) taşır; çıplak RP:12 ve elle yazılan da aynı sözlükten geçer.
  const t = kodTuru(ham);
  if (t.tur === 'refakat-partisi') return { tur: 'kart', kartId: Number(t.deger) };
  if (t.tur === 'teslim') return { tur: 'teslim', kod: ham.trim(), emirId, lotNo };
  return t.tur === 'lot' || t.tur === 'malzeme' ? { tur: 'etiket', kod: ham.trim() } : { tur: 'baska', kod: ham.trim() };
}
// Üretim etiketinin kaydı: emrin, lotu ya da kart no'su (üretim lotu) etiketteki lot olan kaydı; lotsuz etikette emrin tek kaydı. Burada malzemesi olan öne geçer.
// Birden çok aday kalırsa (lotsuz etiket, çok kayıt) null: hangisi olduğu etiketten bilinmez.
export function uretimEtiketiKarti<K extends { uretimEmriId?: number; etiket?: string; lotNo?: string | null; istasyondaSatirVar?: boolean }>(
  t: { emirId: number; lotNo: string | null }, kartlar: readonly K[],
): K | null {
  const emrin = kartlar.filter((k) => k.uretimEmriId === t.emirId);
  const adaylar = t.lotNo === null ? emrin : emrin.filter((k) => [k.lotNo, k.etiket].some((no) => no?.toUpperCase() === t.lotNo?.toUpperCase()));
  if (adaylar.length <= 1) return adaylar[0] ?? null;
  const burada = adaylar.filter((k) => k.istasyondaSatirVar === true);
  return burada.length === 1 ? burada[0]! : null;
}
export const URETIM_ETIKETI_KAYITSIZ = 'Bu üretim etiketinin emrinin bu istasyonda açık işi ya da malzeme kartı yok';
// 4706: bağlantı yokken malzeme etiketinin kartı: karekoddaki emir ve lot terminalin elindeki kartlarda aranır; emri yazmayan etikette null.
export const etiketinYerelKarti = <K extends { uretimEmriId?: number; etiket?: string; lotNo?: string | null; istasyondaSatirVar?: boolean }>(
  t: { emirId: number | null; lotNo: string | null }, kartlar: readonly K[],
): K | null => (t.emirId === null ? null : uretimEtiketiKarti({ emirId: t.emirId, lotNo: t.lotNo }, kartlar));
export const BAGLANTISIZ_TESLIM = 'okutulduğunda bağlantı yoktu, teslim alınmadı';
export const KART_DEGIL_ILETISI = 'Malzeme kartı ya da etiketi değil; malzeme ve lot üst çubuktaki Okut panelinde okutulur';
export const TESLIM_YETKISIZ_ILETISI = 'Teslim almaya yetkiniz yok; işi açmak için malzeme kartını okutun';
export const KART_YOK_ILETISI = 'Bu kart bu istasyondaki işlerin kartı değil';

const yaziAlani = (h: EventTarget | null): boolean =>
  h instanceof HTMLElement && (h.isContentEditable || h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT');

// Yazı alanındaki tuşlar alanındır (pencere içi kod alanı kendi okuyucusudur). Yakalama aşamasında dinlenir: odaktaki düğme
// okutmanın Enter'ıyla tıklanmasın. `okundu` false dönerse okutma terminalin değildir (kişi kartı, 1898) ve Enter kabuğa geçer.
// Ölçü kutusu ayrıdır (4870): okuyucu oradayken okutulan kart ölçü sanılmasın. Terminalin tanıdığı kod işlenir, kutu okutmadan önceki
// değerine döner; tanınmayan (elle yazılan ya da ölçü aletinden gelen değer) kutunundur.
export function useElOkuyucu(etkin: boolean, okundu: (kod: string) => boolean | void): void {
  const durum = useRef(OKUYUCU_BASI);
  const okunduRef = useRef(okundu);
  okunduRef.current = okundu;
  useEffect(() => {
    if (!etkin) return undefined;
    const f = (o: KeyboardEvent) => {
      const olcuKutusu = o.target instanceof HTMLInputElement && o.target.closest('[data-olcu-girisi]') !== null;
      if (o.ctrlKey || o.altKey || o.metaKey || (yaziAlani(o.target) && !olcuKutusu)) { durum.current = OKUYUCU_BASI; return; }
      const r = tusEkle(durum.current, o.key, o.timeStamp);
      durum.current = r.durum;
      if (r.kod === null) return;
      if (olcuKutusu && terminalOkutmasi(okutmaDuzelt(r.kod)).tur === 'baska') return;
      if (okunduRef.current(okutmaDuzelt(r.kod)) === false) return;
      if (olcuKutusu) o.target?.dispatchEvent(new CustomEvent(OLCU_OKUTMASI_GERI, { detail: r.kod, bubbles: true }));
      o.preventDefault();
      o.stopPropagation();
    };
    window.addEventListener('keydown', f, true);
    return () => { window.removeEventListener('keydown', f, true); durum.current = OKUYUCU_BASI; };
  }, [etkin]);
}
