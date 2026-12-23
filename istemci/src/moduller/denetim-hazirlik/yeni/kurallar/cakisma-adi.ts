import { ICR } from '../icerik/ic-denetim.ts';
import { SCALE } from '../icerik/iso9001.ts';
import { KST, KYSB } from '../icerik/kys-yapi.ts';
import { OZF, PROGRAMLAR, programMi } from '../icerik/programlar.ts';
import { ISO_TARIH, tarihMetni } from '../tarih.ts';
import type { Depo } from '../tipler.ts';
import { turIptaliMi, yoldanOku, type Cakisma, type Yol } from './birlestir.ts';
import { profilAdi } from './profil.ts';

// Çakışma satırının okunur hâli: hangi kayıt, kişinin değeri, kayıttaki değer.
export interface CakismaMetni { yer: string; benim: string; kayittaki: string }

const ALANLAR: Record<string, string> = {
  ans: 'Puan', notes: 'Not', ev: 'Kanıt işaretleri', checks: 'Hazırlık işareti', docs: 'Doküman', cards: 'Mülakat kartı', trace: 'İz sürme', done: 'Kapanan aksiyon',
  exDone: 'Kapanan aksiyon', def: 'Tasarım soruları', example: 'Örnek kipi', wkx: 'Haftalık görev', oz: 'Öz değerlendirme', freq: 'Sıklık', size: 'Tur büyüklüğü',
  qids: 'Turun soruları', kind: 'Tur türü', rounds: 'Biten tur', cur: 'Açık tur', last: 'Son değerlendirme', by: 'Değerlendiren', v: 'Puan', n: 'Not', r: 'Sonuç', t: 'Metin', w: 'Hafta',
  fix: 'Düzeltildi', audits: 'Takvim kaydı', type: 'Tür', date: 'Tarih', end: 'Bitiş', cb: 'Kuruluş', note: 'Not', status: 'Durum', res: 'Sonuç', major: 'Majör', minor: 'Minör', obs: 'Gözlem',
  score: 'Puan', items: 'Maddeler', areas: 'Alan puanları', kys: 'KYS', procs: 'Süreç', name: 'Ad', owner: 'Sorumlu', inputs: 'Girdiler', outputs: 'Çıktılar', kpi: 'Gösterge', unit: 'Birim',
  who: 'Kim', how: 'Nasıl', risk: 'Riskler', target: 'Hedef', vals: 'Gösterge değerleri', dir: 'Hedef yönü', code: 'Kod', rev: 'Revizyon', st: 'Durum', loc: 'Yer', gen: 'Üretilen', roles: 'Görev tanımı',
  kisi: 'Kişi', vekil: 'Vekil', rt: 'Rutin görev', rtStart: 'Başlangıç', start: 'Başlangıç', prefix: 'Kod ön eki', road: 'Yol haritası', gd: 'Üretilen doküman', secs: 'Bölüm', hist: 'Geçmiş',
  prep: 'Hazırlayan', appr: 'Onaylayan', pub: 'Yayın', logo: 'Logo', stamp: 'Damga', ic: 'İç denetim', plan: 'Yıllık plan', rows: 'Plan satırı', year: 'Yıl', months: 'Aylar', aud: 'Denetçi',
  runs: 'İç denetim', saha: 'Saha turu', pname: 'Süreç', profile: 'Firma bilgisi', firma: 'Firma', tesis: 'Tesis', kapsam: 'Kapsam', kurulus: 'Kuruluş', hazirlayan: 'Hazırlayan',
};
// Kişiye anlamı olmayan parçalar yer adına ve değere yazılmaz.
const GIZLI = new Set(['id', 'pid', 'pv', 'audId', 'data', 'pw', 'parent', 'sub', 'tpl', 'kind']);
const DURUM: Record<string, string> = { plan: 'Planlandı', done: 'Yapıldı', cancel: 'İptal', taslak: 'Taslak', yayin: 'Yayında' };
const SAHA_SONUCU: Record<string, string> = { ok: 'Uygun', no: 'Uygun değil', na: 'N/A' };
const EN_UZUN = 600;

const nesneMi = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const puanMetni = (v: string): string | null => {
  const s = SCALE.find((x) => x.v === v);
  return s ? (v === 'na' ? 'N/A' : `${v} · ${s.t}`) : null;
};

export function degerMetni(v: unknown, yol: Yol): string {
  const alan = yol[yol.length - 1] ?? '';
  if (v === undefined || v === null || v === '') return 'Boş';
  if (typeof v === 'boolean') return v ? 'İşaretli' : 'İşaretsiz';
  if (typeof v === 'number') return alan === 'st' && yol.includes('kys') ? KST[v] ?? String(v) : String(v);
  if (typeof v === 'string') {
    if (v.startsWith('data:')) return 'Görsel';
    if (ISO_TARIH.test(v)) return tarihMetni(v);
    const puanMi = yol.includes('ans') || (yol.includes('oz') && alan === 'v');
    const kod = puanMi ? puanMetni(v)
      : alan === 'r' ? (yol.includes('saha') ? SAHA_SONUCU[v] : ICR[v as keyof typeof ICR])
        : alan === 'status' || alan === 'st' ? DURUM[v] : alan === 'freq' ? OZF[v as keyof typeof OZF]?.n : undefined;
    return kod ?? (v.length > EN_UZUN ? `${v.slice(0, EN_UZUN)}…` : v);
  }
  if (Array.isArray(v)) return v.length === 0 ? 'Boş' : v.map((x, i) => degerMetni(x, [...yol, `@${String(i)}`])).join('; ').slice(0, EN_UZUN);
  if (!nesneMi(v)) return 'Boş';
  const parcalar = Object.entries(v)
    .filter(([k, x]) => !GIZLI.has(k) && x !== '' && x !== null && !(Array.isArray(x) && x.length === 0) && !(nesneMi(x) && Object.keys(x).length === 0))
    .map(([k, x]) => `${ALANLAR[k] ?? k}: ${degerMetni(x, [...yol, k])}`);
  return parcalar.length === 0 ? 'Boş' : parcalar.join(' · ').slice(0, EN_UZUN);
}

// Kimlikli satırın adı kayıttan okunur; satır silinmişse kişinin değerinden.
function satirAdi(v: unknown): string | null {
  if (!nesneMi(v)) return null;
  const ad = [v['name'], v['pname'], v['type'], v['t']].find((x): x is string => typeof x === 'string' && x !== '');
  const tarih = typeof v['date'] === 'string' && v['date'] !== '' ? tarihMetni(v['date']) : '';
  return [ad, tarih].filter(Boolean).join(', ') || null;
}

function soruAdi(yol: Yol, kimlik: string): string | null {
  const prog = yol.find(programMi);
  const q = prog && PROGRAMLAR[prog].Q.find((x) => x.id === kimlik);
  return q ? `${q.c} ${q.q}` : null;
}

function yerAdi(depo: Depo, yol: Yol, benim: unknown): string {
  const [, pid, ...kalan] = yol;
  const parcalar: string[] = [];
  if (Object.keys(depo.data).length > 1 || !depo.data[pid ?? '']) parcalar.push(depo.data[pid ?? ''] ? profilAdi(depo.data[pid ?? '']) : 'Silinen firma');
  kalan.forEach((p, i) => {
    if (GIZLI.has(p)) return;
    const buraya = yol.slice(0, i + 3);
    if (programMi(p)) { parcalar.push(PROGRAMLAR[p].s); return; }
    if (p.startsWith('#')) {
      const ad = satirAdi(yoldanOku(depo, buraya)) ?? (i === kalan.length - 1 ? satirAdi(benim) : null);
      if (ad !== null) parcalar.push(ad);
      return;
    }
    if (p.startsWith('@')) {
      const ad = satirAdi(yoldanOku(depo, buraya));
      parcalar.push(ad ?? `${String(Number(p.slice(1)) + 1)}. madde`);
      return;
    }
    const ad = soruAdi(yol, p) ?? KYSB.find((b) => b.id === p)?.n ?? (p === 'items' || p === 'kys' || p === 'ic' ? null : ALANLAR[p]);
    if (ad) parcalar.push(ad);
  });
  return parcalar.join(' · ');
}

export function cakismaMetni(depo: Depo, c: Cakisma): CakismaMetni {
  const [ilk, ...ekler] = c.parcalar;
  const yol = ilk?.yol ?? [];
  const metin = (oku: (yol: Yol, benim: unknown) => unknown): string => {
    const ana = degerMetni(oku(yol, ilk?.benim), yol);
    // Bağlı parça (puanın notu) aynı satırda okunur; puanın geçmişteki eşi tekrar yazılmaz.
    const ek = ekler.filter((p) => p.yol.includes('notes')).map((p) => `Not: ${degerMetni(oku(p.yol, p.benim), p.yol)}`);
    return [ana, ...ek].join(' · ');
  };
  const benim = c.tur === 'silinmedi' ? (turIptaliMi(c) ? 'İptal ettiniz' : 'Sildiniz') : metin((_, b) => b);
  const satir = c.tur === 'alan' ? metin((y) => yoldanOku(depo, y)) : '';
  return { yer: yerAdi(depo, yol, ilk?.benim), benim, kayittaki: satir };
}
