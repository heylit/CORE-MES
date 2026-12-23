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
export interface BakiyeSatiri { ist?: number; konum?: string; partiId?: number; statuId: number | null; adet: number }
export interface Sahte {
  // Parçanın durduğu yerler, adetle (2,5 kg). Kurulumun kendi satırlarına eklenir.
  bakiye?: (k: Kurulum) => readonly BakiyeSatiri[];
  // Emrin operasyonlarına yazılacak alanlar, OP numarasıyla.
  is?: (k: Kurulum, emirSirasi: number) => Readonly<Record<number, Record<string, unknown>>>;
  // Başka uçların cevabı; undefined kurulumun cevabına bırakır. `sira`, bu uca gelen kaçıncı çağrı olduğudur (ilki 1).
  yanit?: (c: Cagri, sira: number, k: Kurulum) => Cevap | undefined;
}

export const tamam = (govde: unknown): Cevap => ({ durum: 200, govde });
export const reddet = (durum: number, mesaj: string): Cevap => ({ durum, govde: { mesaj } });

// Terminalden verilen olay ya da sayım kaç kez gitti; testin cevabı senaryonun geldiği yere göre değişsin diye.
export const gonderilen = (k: Kurulum, parca: string): number => k.cagrilar.filter((c) => JSON.stringify(c.govde ?? null).includes(parca) || c.yol.includes(parca)).length;

function sahteSunucu(t: Sahte): { istemci: (h: Hesap) => RolIstemcisi; cagrilar: Cagri[] } {
  const cagrilar: Cagri[] = [];
  const k: Kurulum = { istasyonlar: [], emirler: [], cagrilar };
  const sayac = new Map<string, number>();
  const kabuller: { no: string; etiket: string }[] = [];
  let sira = 100, adimlar: unknown[] = [];
  const yeni = (): number => (sira += 1);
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
      k.emirler.push({ id, isler: adimlar.map((_, i) => ({ id: yeni(), sira: i + 1, opNo: (i + 1) * 10 })) });
      return { uretimEmriId: id };
    }
    const emir = /^GET \/api\/adimli-emirler\/(\d+)$/.exec(y);
    if (emir !== null) {
      const n = k.emirler.findIndex((x) => x.id === Number(emir[1]));
      const ek = t.is?.(k, n) ?? {};
      return { emir: { emirNo: `E${String(emir[1])}`, surum: 1, isEmirleri: k.emirler[n]?.isler.map((x) => ({ durum: 'bekliyor', sayim: null, ...x, ...ek[x.opNo] })) } };
    }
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
      const ek = (t.bakiye?.(k) ?? []).map((x) => ({ konumId: 2, konumKod: x.konum ?? `IST-${String(k.istasyonlar[x.ist ?? 0])}`, partiId: x.partiId ?? 900, statuId: x.statuId, miktar: String(x.adet * 2.5), kaliteDurumu: 'serbest' }));
      return { bakiyeler: [...kabuller.map((_, i) => ({ konumId: 1, konumKod: 'KABUL', partiId: 900 + i, statuId: null, miktar: '100', kaliteDurumu: 'serbest' })), ...ek], satir: { toplam: '0' } };
    }
    if (/teslimler\/gonder$/.test(y)) return { teslim: { id: yeni(), no: `TS-${String(sira)}`, surum: 1, miktar: g['miktar'] } };
    if (/istasyon-sepetleri$/.test(y)) {
      const q = new URLSearchParams(c.yol.split('?')[1]);
      return { cikan: [{ uretimEmriId: Number(q.get('uretimEmriId')), malzemeId: 5, partiId: 900, statuId: 61 }] };
    }
    if (/^POST \/api\/istasyonlar$/.test(y)) { k.istasyonlar.push(yeni()); return { id: sira, kod: g['kod'] }; }
    if (/refakat-partileri$/.test(y)) return { partiler: kabuller.map((_, i) => ({ id: 70 + i, partiId: 900 + i })) };
    if (/arkon\/kayitlar\//.test(y)) return { eklenen: 1, reddedilen: [] };
    if (/hurda-nedenleri$/.test(y)) return { nedenler: [{ kod: 'olcu', aktif: true }] };
    if (/\/hatali$/.test(y)) return { kayitId: yeni() };
    if (/firmalar\/ekle$/.test(y)) return { firma: { id: yeni() } };
    if (/^GET \/api\/siparisler\/\d+$/.test(y)) return { satirlar: [{ id: yeni() }] };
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
      return Promise.resolve(t.yanit?.(c, n, k) ?? tamam(kur(c)));
    },
  });
  return { istemci, cagrilar };
}

// Senaryoyu bir gün koşar; düşen ve denenmeyen adımların adını, atılan bütün adımları ve çağrıları döner.
export async function sahteKos(senaryo: Senaryo, t: Sahte): Promise<{ dusen: string[]; adimlar: AdimSatiri[]; cagrilar: Cagri[] }> {
  const kok = mkdtempSync(join(tmpdir(), 'tmiv2-hata-'));
  try {
    const s = sahteSunucu(t);
    const kayit = new KosuKaydi({
      kok, kosuId: senaryo.ad, taban: null, tohum: 3, gunSayisi: 1, roller: [...senaryo.roller], senaryolar: [senaryo.ad],
      model: { kip: 'kapali', ustSinir: 0 }, simdi: () => new Date('2026-12-23T10:00:00Z'),
    });
    await gunleriKos({ kayit, senaryolar: [senaryo], istemci: s.istemci, tohum: 3, gunSayisi: 1, esZamanli: 1 });
    const adimlar = readFileSync(join(kayit.klasor, DOSYA.adimlar), 'utf8').split('\n').filter((x) => x !== '').map((x) => adimSatiriOku(x) as AdimSatiri);
    return { dusen: adimlar.filter((x) => x.sonuc === 'dustu').map((x) => `${x.adim}: ${x.gelen ?? ''} ${x.ileti ?? ''}`), adimlar, cagrilar: s.cagrilar };
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
}
