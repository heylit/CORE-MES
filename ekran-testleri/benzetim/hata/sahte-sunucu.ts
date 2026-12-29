import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunleriKos } from '../gun-dongusu.ts';
import { KosuKaydi } from '../kayit.ts';
import { DOSYA, adimSatiriOku } from '../sozlesme.ts';
import type { Cevap, RolIstemcisi, Senaryo } from '../senaryo.ts';
import type { AdimSatiri } from '../sozlesme.ts';
import type { Hesap } from '../../hesaplar.ts';

// Hata senaryolarının birim testi: atölyenin kurulum uçlarına en az alanla cevap verir. Senaryonun sınadığı okuma ve retleri test yazar;
// böylece doğru cevapta senaryonun geçtiği, bozuk cevapta beklenen adımda düştüğü görülür.
export interface Cagri { rol: Hesap; yontem: string; yol: string; govde: Record<string, unknown> | undefined }
// Kurulumda açılanlar: istasyon ve operasyon sırası senaryodaki sıradır; testin yazdığı bakiye ve durum bunlara göre adreslenir.
export interface Kurulum { istasyonlar: number[]; emirler: { id: number; isler: { id: number; sira: number; opNo: number }[] }[]; cagrilar: Cagri[] }
export interface BakiyeSatiri { ist?: number; konum?: string; partiId?: number | null; statuId: number | null; adet: number }
export interface Sahte {
  // Parçanın durduğu yerler, adetle (2,5 kg). Kurulumun kendi satırlarına eklenir.
  bakiye?: (k: Kurulum) => readonly BakiyeSatiri[];
  // Emrin operasyonlarına yazılacak alanlar, OP numarasıyla.
  is?: (k: Kurulum, emirSirasi: number) => Readonly<Record<number, Record<string, unknown>>>;
  // Başka uçların cevabı; undefined kurulumun cevabına bırakır. `sira`, bu uca gelen kaçıncı çağrı olduğudur (ilki 1).
  yanit?: (c: Cagri, sira: number, k: Kurulum) => Cevap | undefined;
  // Sayılar gönderilenden yürür: sayım, durum ve istasyonda duran, doğru çalışan sunucunun yazacağı gibi hesaplanır; `is` ve `bakiye` üstüne yazar.
  yuruyen?: true;
  // Malzeme kartının toplamı (kg ya da adet).
  toplam?: (k: Kurulum) => number;
}

export const tamam = (govde: unknown): Cevap => ({ durum: 200, govde });
export const reddet = (durum: number, mesaj: string): Cevap => ({ durum, govde: { mesaj } });

// Terminalden verilen olay ya da sayım kaç kez gitti; testin cevabı senaryonun geldiği yere göre değişsin diye.
export const gonderilen = (k: Kurulum, parca: string): number => k.cagrilar.filter((c) => JSON.stringify(c.govde ?? null).includes(parca) || c.yol.includes(parca)).length;

interface Yuruyen { saglam: number; hurda: number; hatali: number; durum: string; calisma: string }
const satirOku = (c: Cagri): Record<string, unknown> => ((c.govde?.['satirlar'] as Record<string, unknown>[] | undefined)?.[0] ?? {});
const isYolu = (c: Cagri, son: string): boolean => c.yontem === 'POST' && c.yol.endsWith(son);

// Reddedilen istek yürümez: testin `yanit`ı ret dönen çağrıyı `reddedildi`ye yazar.
function yurut(cagrilar: readonly Cagri[], reddedildi: ReadonlySet<Cagri>, isId: number): Yuruyen | null {
  const y: Yuruyen = { saglam: 0, hurda: 0, hatali: 0, durum: 'bekliyor', calisma: 'yok' };
  let sayildi = false;
  for (const c of cagrilar) {
    if (reddedildi.has(c)) continue;
    const s = satirOku(c);
    if (s['pkgId'] === `tmi-ie-${String(isId)}`) {
      if (isYolu(c, 'counts/ekle')) { y[s['kind'] === 'scrap' ? 'hurda' : 'saglam'] += Number(s['delta']); sayildi = true; }
      else {
        y.durum = s['state'] === 'done' ? 'tamam' : 'calisiyor';
        y.calisma = s['state'] === 'paused' ? 'durakli' : 'calisiyor';
      }
    } else if (c.govde?.['isEmriId'] === isId && isYolu(c, '/elle-hareket')) {
      y.saglam += Number(c.govde['saglam']); y.hurda += Number(c.govde['hurda']); sayildi = true; y.durum = 'tamam';
    } else if (c.govde?.['isEmriId'] === isId && isYolu(c, '/hatali')) { y.hatali += Number(c.govde['adet']); sayildi = true; }
  }
  return sayildi || y.durum !== 'bekliyor' ? y : null;
}

function sahteSunucu(t: Sahte): { istemci: (h: Hesap) => RolIstemcisi; cagrilar: Cagri[] } {
  const cagrilar: Cagri[] = [];
  const k: Kurulum = { istasyonlar: [], emirler: [], cagrilar };
  const sayac = new Map<string, number>();
  const kabuller: { no: string; etiket: string }[] = [];
  let sira = 100, adimlar: unknown[] = [];
  const yeni = (): number => (sira += 1);
  const reddedildi = new Set<Cagri>();
  const hatalilar: { id: number; emirId: number; adet: number; reworkId: number; karar: string | null }[] = [];
  const hal = (isId: number): Yuruyen | null => (t.yuruyen === true ? yurut(cagrilar, reddedildi, isId) : null);
  // İstasyondaki hammadde: emre verilen eksi emrin saydığı; işlenmiş: ilk operasyonun sağlamı eksi teslim edilen. Verilmemiş emrin eksisi lotsuzdur.
  const yerler = (): (BakiyeSatiri & { istId: number })[] => {
    if (t.yuruyen !== true) return [];
    const gonderiler = cagrilar.filter((c) => isYolu(c, '/teslimler/gonder'));
    const duran = k.emirler.flatMap((e) => {
      const ilk = e.isler[0], y = ilk === undefined ? null : hal(ilk.id);
      const istId = ilkIstasyonlar.get(e.id);
      if (ilk === undefined || istId === undefined) return [];
      const kg = (l: readonly Cagri[]): number => l.reduce((n, c) => n + Number(c.govde?.['miktar']) / 2.5, 0);
      const verilen = gonderiler.filter((c) => c.govde?.['uretimEmriId'] === e.id && c.govde['statuId'] === null);
      const giden = gonderiler.filter((c) => c.govde?.['uretimEmriId'] === e.id && c.govde['statuId'] !== null);
      const tekrar = e.isler.filter((x) => x.sira > 1 && x.sira < 2).reduce((n, x) => Math.max(n, hal(x.id)?.saglam ?? 0), 0);
      const hurda = hatalilar.filter((h) => h.emirId === e.id && h.karar === 'hurda').reduce((n, h) => n + h.adet, 0);
      const islenmis = Math.max(y?.saglam ?? 0, tekrar) - kg(giden);
      const kullanilan = Math.max(y?.saglam ?? 0, tekrar) + (y?.hurda ?? 0) + hurda;
      return [
        { istId, partiId: verilen[0] === undefined ? null : Number(verilen[0].govde?.['partiId']), statuId: null, adet: kg(verilen) - kullanilan },
        { istId, partiId: 900, statuId: 61, adet: islenmis },
      ];
    });
    return duran.filter((x) => x.adet !== 0);
  };
  const makineIstasyonu = new Map<number, number>();
  const ilkIstasyonlar = new Map<number, number>();
  const kur = (c: Cagri): unknown => {
    const y = `${c.yontem} ${c.yol.replace(/\?.*$/, '')}`;
    const g = c.govde ?? {};
    if (/malzeme-katalogu-kartlari/.test(y)) return { stok_kodu: `K-${String(yeni())}`, surum: 1 };
    if (/secim-ara$/.test(y)) return { sonuclar: [{ id: yeni(), kod: new URLSearchParams(c.yol.split('?')[1]).get('q') }] };
    if (/rota\/secenekler$/.test(y)) return { operasyonTipleri: [{ id: 1, kod: 'TRN' }, { id: 2, kod: 'FRZ' }] };
    if (/^GET .*rota\/revizyonlar/.test(y)) return { revizyon: { surum: 1 } };
    if (/revizyonlar\/\d+\/kaydet$/.test(y)) { adimlar = g['adimlar'] as unknown[]; return { surum: 2 }; }
    if (/emre-kopyala$/.test(y)) {
      const id = yeni();
      const makineler = (adimlar as { kaynak?: { id?: number } }[]).map((x) => x.kaynak?.id);
      const ist = makineIstasyonu.get(makineler[0] ?? -1);
      if (ist !== undefined) ilkIstasyonlar.set(id, ist);
      k.emirler.push({ id, isler: adimlar.map((_, i) => ({ id: yeni(), sira: i + 1, opNo: (i + 1) * 10 })) });
      return { uretimEmriId: id };
    }
    const emir = /^GET \/api\/adimli-emirler\/(\d+)$/.exec(y);
    if (emir !== null) {
      const n = k.emirler.findIndex((x) => x.id === Number(emir[1]));
      const ek = t.is?.(k, n) ?? {};
      return { emir: { emirNo: `E${String(emir[1])}`, surum: 1, isEmirleri: k.emirler[n]?.isler.map((x) => {
        const y = hal(x.id);
        return { durum: 'bekliyor', sayim: null, ...x, ...(y === null ? {} : { durum: y.durum, sayim: { saglam: y.saglam, hurda: y.hurda, hatali: y.hatali } }), ...ek[x.opNo] };
      }) } };
    }
    const acik = /^GET \/api\/uretim-emirleri\/(\d+)$/.exec(y);
    if (acik !== null) {
      return { emir: { acikAdimlar: k.emirler.find((x) => x.id === Number(acik[1]))?.isler.map((x) => ({ isEmriId: x.id, hal: hal(x.id) }))
        .filter((x) => x.hal !== null && x.hal.durum !== 'tamam').map((x) => ({ isEmriId: x.isEmriId, calisma: x.hal?.calisma })) } };
    }
    if (/\/ek-adim$/.test(y)) {
      const e = k.emirler.find((x) => y.includes(`/${String(x.id)}/`));
      e?.isler.push({ id: yeni(), sira: 1.5, opNo: Number(g['opNo']) });
      return { emir: { isEmirleri: e?.isler } };
    }
    if (/hatali-parcalar$/.test(y)) return { kayitlar: hatalilar.map((h) => ({ id: h.id, hedefEmir: { id: h.emirId }, reworkIsEmriId: h.reworkId, karar: h.karar, adet: h.adet, oneri: h.karar === 'rework' ? { id: h.id, surum: 1 } : null })) };
    const kararli = /hatali\/(\d+)\/karar$/.exec(y);
    if (kararli !== null) { const h = hatalilar.find((x) => x.id === Number(kararli[1])); if (h !== undefined) h.karar = String(g['karar']); return { id: yeni() }; }
    if (/belgeler\/pkgs$/.test(y)) return { belgeler: k.emirler.flatMap((x) => x.isler).map((x) => ({ kimlik: `tmi-ie-${String(x.id)}`, govde: { status: 'draft' } })) };
    if (/stok\/mal-kabul$/.test(y)) {
      const no = `MK-${String(yeni())}`;
      const parti = (g['satirlar'] as { parti?: { tedarikciPartiNo: string } }[])[0]?.parti;
      kabuller.push({ no, etiket: parti?.tedarikciPartiNo ?? '' });
      return { belge: { no } };
    }
    if (/giris\/bekleyenler$/.test(y)) return { kayitlar: [] };
    if (/stok\/partiler$/.test(y)) return { satirlar: kabuller.map((k, i) => ({ id: 900 + i, tedarikciPartiNo: k.etiket })) };
    if (/^GET \/api\/stok\/malzemeler\//.test(y)) {
      const ek = [...yerler(), ...(t.bakiye?.(k) ?? [])].map((x) => ({ konumId: 2, konumKod: x.konum ?? `IST-${String('istId' in x ? x.istId : k.istasyonlar[x.ist ?? 0])}`, partiId: x.partiId === undefined ? 900 : x.partiId, statuId: x.statuId, miktar: String(x.adet * 2.5), kaliteDurumu: 'serbest' }));
      return { bakiyeler: [...kabuller.map((_, i) => ({ konumId: 1, konumKod: 'KABUL', partiId: 900 + i, statuId: null, miktar: '100', kaliteDurumu: 'serbest' })), ...ek], satir: { toplam: String(t.toplam?.(k) ?? 0) } };
    }
    if (/teslimler\/gonder$/.test(y)) return { teslim: { id: yeni(), no: `TS-${String(sira)}`, surum: 1, miktar: g['miktar'] } };
    if (/istasyon-sepetleri$/.test(y)) {
      const q = new URLSearchParams(c.yol.split('?')[1]);
      return { cikan: [{ uretimEmriId: Number(q.get('uretimEmriId')), malzemeId: 5, partiId: 900, statuId: 61 }] };
    }
    if (/^POST \/api\/vardiyalar$/.test(y)) return { vardiyalar: [{ id: yeni(), ad: g['ad'] }] };
    if (/^POST \/api\/istasyonlar$/.test(y)) { k.istasyonlar.push(yeni()); return { id: sira, kod: g['kod'] }; }
    if (/refakat-partileri$/.test(y)) return { partiler: kabuller.map((_, i) => ({ id: 70 + i, partiId: 900 + i })) };
    if (/arkon\/kayitlar\//.test(y)) return { eklenen: 1, reddedilen: [] };
    if (/hurda-nedenleri$/.test(y)) return { nedenler: [{ id: 7, kod: 'olcu', aktif: true }] };
    if (/^POST \/api\/makineler$/.test(y)) { makineIstasyonu.set(yeni(), Number(g['istasyonId'])); return { id: sira }; }
    if (/\/hatali$/.test(y)) {
      // Rework ve tekrar adımı hatalı operasyonun hemen ardına girer.
      const e = k.emirler.find((x) => y.includes(`/${String(x.id)}/`));
      const yer = e?.isler.find((x) => x.id === g['isEmriId']) ?? { sira: 1, opNo: 10 };
      const [reworkId, tekrarId, id] = [yeni(), yeni(), yeni()];
      if (t.yuruyen === true) e?.isler.push({ id: reworkId, sira: yer.sira + 0.1, opNo: yer.opNo + 6 }, { id: tekrarId, sira: yer.sira + 0.2, opNo: yer.opNo + 7 });
      hatalilar.push({ id, emirId: e?.id ?? 0, adet: Number(g['adet']), reworkId, karar: null });
      return { kayitId: id };
    }
    if (/firmalar\/ekle$/.test(y)) return { firma: { id: yeni() } };
    if (/^GET \/api\/siparisler\/\d+$/.test(y)) return { satirlar: [{ id: yeni() }] };
    if (/elle-hareket\/secenekler$/.test(y)) return { operatorler: [{ id: 8 }] };
    if (/serbest-birak$/.test(y)) return { kalemIdleri: [yeni()] };
    return { id: yeni(), kod: g['kod'], surum: 1 };
  };
  const istemci = (rol: Hesap): RolIstemcisi => ({
    istek(yontem, yol, govde) {
      const c: Cagri = { rol, yontem, yol, govde: govde as Record<string, unknown> | undefined };
      cagrilar.push(c);
      const uc = `${yontem} ${yol.replace(/\?.*$/, '').replace(/\d+/g, ':n')}`;
      const n = (sayac.get(uc) ?? 0) + 1;
      sayac.set(uc, n);
      const y = t.yanit?.(c, n, k);
      const red = (y?.govde as { reddedilen?: unknown[] } | undefined)?.reddedilen;
      if (y !== undefined && (y.durum >= 400 || (red !== undefined && red.length > 0))) reddedildi.add(c);
      return Promise.resolve(y ?? tamam(kur(c)));
    },
  });
  return { istemci, cagrilar };
}

// Senaryoyu bir gün (istenirse daha çok) koşar; düşen ve denenmeyen adımların adını, atılan bütün adımları ve çağrıları döner.
export async function sahteKos(senaryo: Senaryo, t: Sahte, gunSayisi = 1): Promise<{ dusen: string[]; adimlar: AdimSatiri[]; cagrilar: Cagri[] }> {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-hata-'));
  try {
    const s = sahteSunucu(t);
    const kayit = new KosuKaydi({
      kok, kosuId: senaryo.ad, taban: null, tohum: 3, gunSayisi, roller: [...senaryo.roller], senaryolar: [senaryo.ad],
      model: { kip: 'kapali', ustSinir: 0 }, simdi: () => new Date('2026-12-23T10:00:00Z'),
    });
    await gunleriKos({ kayit, senaryolar: [senaryo], istemci: s.istemci, tohum: 3, gunSayisi, esZamanli: 1 });
    const adimlar = readFileSync(join(kayit.klasor, DOSYA.adimlar), 'utf8').split('\n').filter((x) => x !== '').map((x) => adimSatiriOku(x) as AdimSatiri);
    return { dusen: adimlar.filter((x) => x.sonuc === 'dustu').map((x) => `${x.adim}: ${x.gelen ?? ''} ${x.ileti ?? ''}`), adimlar, cagrilar: s.cagrilar };
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
}
