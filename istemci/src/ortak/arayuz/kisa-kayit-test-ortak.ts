import { cleanup, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { tarihSaatMetni } from '../veri/zaman-metni.ts';

// Kısa kayıt (5238) sayfa testlerinin ortak denetimi: aynı sayfa geniş ekranda ve telefonda açılır, satır satır karşılaştırılır. Sütun
// eklenip kısa kayıtta unutulursa, uyarı "Ayrıntı"nın ardında kalırsa ya da düğme düşerse test düşer; sütun listesi elle tutulmaz.
export function ekranOlsun(telefon: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: telefon && q.includes('max-width: 767px'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}

export interface KisaKayitFarki {
  // Geniş ekranda yazıp telefonda "Ayrıntı" açıkken de yazmayan sütunlar (anahtarıyla).
  yazmayan: string[];
  // Uyarı ya da hata renginde yazıp kapalı kayıtta görünmeyenler (yazısıyla).
  gizliUyari: string[];
  // Telefonda "Ayrıntı" açıkken de bulunmayan bağlantı ve düğmeler (adıyla).
  eksikEylem: string[];
  // Kapalı kayıtta yazıp "Ayrıntı" açılınca ne kısa kayıtta ne sütununda yazan sözcükler.
  kaybolan: string[];
}

// Bu yılın tarihi kısa kayıtta yılsızdır: "26.12.2026 11:07" ile "26.12 11:07" aynı bilgidir. Yıl çağrıda okunur: testin sabitlediği saat
// ve tesisin saat dilimi geçerlidir.
const buYil = (): string => tarihSaatMetni(new Date().toISOString()).slice(6, 10);
const sozcukler = (m: string): string[] => m.replaceAll(`.${buYil()}`, '').split(/[\s\u00a0·,;:→()/]+/).filter((x) => x !== '' && x !== '—');
const yazisi = (e: Element): string => {
  const kopya = e.cloneNode(true) as Element;
  kopya.querySelectorAll('.tc-tablo-yok, .tc-tablo-ac-dugme, [hidden]').forEach((x) => { x.remove(); });
  // Yan yana iki öğenin yazısı tek sözcük sayılmasın.
  kopya.querySelectorAll('*').forEach((x) => { x.before(' '); x.after(' '); });
  return kopya.textContent ?? '';
};
const eylemAdi = (e: Element): string => (e.getAttribute('href') ?? e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
// Telefonda sütunun adı hücrenin etiketidir.
const etiketleri = (s: Element): string => [...s.querySelectorAll('td[data-baslik]')].map((h) => h.getAttribute('data-baslik')).join(' ');
const satirlari = (): Map<string, Element> => new Map([...document.querySelectorAll('tr[data-satir]')].map((s) => [s.getAttribute('data-satir') ?? '', s]));
// Satırı açan ok listenin kendi düğmesidir; telefonda adı "Ayrıntı"dır.
const eylemleri = (s: Element): string[] => [...s.querySelectorAll('a[href], button:not(.tc-tablo-ac-dugme)')].map(eylemAdi);

// `ac` sayfayı çizer ve satırlar gelince döner.
export async function kisaKayitFarki(ac: () => Promise<unknown>): Promise<KisaKayitFarki> {
  ekranOlsun(false);
  await ac();
  const genis = [...satirlari()].map(([k, s]) => ({
    k, eylemler: eylemleri(s),
    sutunlar: [...s.querySelectorAll('td[data-sutun]')].map((h) => ({ sutun: h.getAttribute('data-sutun') ?? '', sozcuk: sozcukler(yazisi(h)) })),
    uyarilar: [...s.querySelectorAll('.tc-rozet-uyari, .tc-rozet-hata')].map((r) => yazisi(r)),
  }));
  if (genis.length === 0) throw new Error('Geniş ekranda satır çizilmedi.');
  cleanup();
  ekranOlsun(true);
  await ac();
  const kapali = new Map([...satirlari()].map(([k, s]) => [k, new Set(sozcukler(yazisi(s)))]));
  document.querySelectorAll('tr[data-kisa="kapali"] .tc-tablo-ac-dugme').forEach((d) => { fireEvent.click(d); });
  const acik = new Map([...satirlari()].map(([k, s]) => [k, { yazi: new Set(sozcukler(yazisi(s))), etiket: new Set(sozcukler(etiketleri(s))), eylemler: new Set(eylemleri(s)), kisa: s.hasAttribute('data-kisa') }]));
  cleanup();
  const yazmayan = new Set<string>();
  const gizliUyari = new Set<string>();
  const eksikEylem = new Set<string>();
  const kaybolan = new Set<string>();
  for (const g of genis) {
    const a = acik.get(g.k);
    if (!a?.kisa) throw new Error(`Telefonda kısa kayıt çizilmedi: ${g.k}`);
    for (const s of g.sutunlar) if (s.sozcuk.some((x) => !a.yazi.has(x))) yazmayan.add(s.sutun);
    for (const u of g.uyarilar) if (sozcukler(u).some((x) => !kapali.get(g.k)?.has(x))) gizliUyari.add(u.replace(/\s+/g, ' ').trim());
    for (const e of g.eylemler) if (!a.eylemler.has(e)) eksikEylem.add(e);
    for (const x of kapali.get(g.k) ?? []) if (!a.yazi.has(x) && !a.etiket.has(x)) kaybolan.add(x);
  }
  return { yazmayan: [...yazmayan], gizliUyari: [...gizliUyari], eksikEylem: [...eksikEylem], kaybolan: [...kaybolan] };
}
