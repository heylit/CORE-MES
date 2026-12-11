import { useEffect, useRef } from 'react';
import { kodTuru, okutmaDuzelt } from '#paylasilan/kod-sozlugu.ts';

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
// 4404 D5: malzeme etiketi (TS) yalnız iş başlatma penceresinde karta çevrilir (sunucu çözer); başka yerde kart değildir.
export type TerminalOkutmasi = { tur: 'kart'; kartId: number } | { tur: 'teslim'; kod: string } | { tur: 'etiket'; kod: string } | { tur: 'baska'; kod: string };
export function terminalOkutmasi(ham: string): TerminalOkutmasi {
  // Basılı kart özet kod (CM1/RP:12/...) taşır; çıplak RP:12 ve elle yazılan da aynı sözlükten geçer.
  const t = kodTuru(ham);
  if (t.tur === 'refakat-partisi') return { tur: 'kart', kartId: Number(t.deger) };
  if (t.tur === 'teslim') return { tur: 'teslim', kod: ham.trim() };
  return t.tur === 'lot' || t.tur === 'malzeme' ? { tur: 'etiket', kod: ham.trim() } : { tur: 'baska', kod: ham.trim() };
}
export const KART_DEGIL_ILETISI = 'Refakat kartı değil; malzeme ve lot üst çubuktaki Okut panelinde okutulur';
export const KART_YOK_ILETISI = 'Bu kart bu istasyondaki işlerin kartı değil';

const yaziAlani = (h: EventTarget | null): boolean =>
  h instanceof HTMLElement && (h.isContentEditable || h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT');

// Yazı alanındaki tuşlar alanındır (pencere içi kod alanı kendi okuyucusudur). Yakalama aşamasında dinlenir: odaktaki düğme
// okutmanın Enter'ıyla tıklanmasın. `okundu` false dönerse okutma terminalin değildir (kişi kartı, 1898) ve Enter kabuğa geçer.
export function useElOkuyucu(etkin: boolean, okundu: (kod: string) => boolean | void): void {
  const durum = useRef(OKUYUCU_BASI);
  const okunduRef = useRef(okundu);
  okunduRef.current = okundu;
  useEffect(() => {
    if (!etkin) return undefined;
    const f = (o: KeyboardEvent) => {
      if (o.ctrlKey || o.altKey || o.metaKey || yaziAlani(o.target)) { durum.current = OKUYUCU_BASI; return; }
      const r = tusEkle(durum.current, o.key, o.timeStamp);
      durum.current = r.durum;
      if (r.kod === null) return;
      if (okunduRef.current(okutmaDuzelt(r.kod)) === false) return;
      o.preventDefault();
      o.stopPropagation();
    };
    window.addEventListener('keydown', f, true);
    return () => { window.removeEventListener('keydown', f, true); durum.current = OKUYUCU_BASI; };
  }, [etkin]);
}
