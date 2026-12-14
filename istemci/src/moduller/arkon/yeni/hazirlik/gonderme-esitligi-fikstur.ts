import type { GondermeMaddesi } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import type { TerminalEtkisi } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { GONDERME_MADDELERI } from '#paylasilan/sozlesme/gonderme-kurallari.ts';

// 4471 T15: Hazırlık ekranı (paketDenetimi) ve yayın kapısı (sunucu gondermeDenetimi) aynı paket, ayar ve şablonla aynı kararı verir.
// İki taraf da bu fikstürü ve beklenen tabloyu ayrı testte sınar (istemci sunucuyu ithal edemez). Sunucu da okuduğu için ekran türlerini
// ithal etmez (arkon/web düğüm çözümüne uymaz); paket düz nesnedir. Değerler uydurmadır (ORN).
type Etkiler = Readonly<Partial<Record<GondermeMaddesi, TerminalEtkisi>>>;
type Paket = Readonly<Record<string, unknown>>;
export const ESITLIK_TESISI = { wcs: [{ id: 'TAL', name: 'ORN merkez' }], sts: [{ id: 'IST-1', name: 'ORN tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] } as const;
const paket = (ek: Record<string, unknown>): Paket => ({
  id: 'p1', no: 'IE-ORN-1', opType: 'cnc', st: {}, partNo: 'ORN-1', part: 'ORN parça', rev: 'A', op: 'Op 10', machine: 'IST-1', target: 5, cycle: 1, due: '',
  priority: 'normal', material: '', note: '', files: [{ kind: 'pdf', name: 'a.pdf' }], primary: 'a.pdf', plan: [], steps: [{ id: 's', t: 'Bağla', d: '', r: 1 }],
  status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 1, by: 'ORN', ...ek,
});
const HEPSI = (e: TerminalEtkisi): Etkiler => Object.fromEntries(GONDERME_MADDELERI.map((m) => [m, e]));

export const ESITLIK_PAKETLERI: readonly (readonly [string, Paket])[] = [
  ['tam', paket({})],
  ['resimsiz', paket({ primary: null })],
  ['adımsız, hedefsiz', paket({ steps: [], target: 0 })],
  ['boş depo listesi', paket({ opType: 'depo', st: { items: [] } })],
  ['boş montaj listesi', paket({ opType: 'montaj', st: { bom: [] } })],
  ['şablonsuz markalama', paket({ opType: 'mark', st: { fmt: 'ORN-' } })],
  ['plansız muayene', paket({ opType: 'kalite' })],
  ['şablon resmi gereksiz sayar', paket({ primary: null, tmi: { gonderme: { 'gonderme-resim': false } } })],
  ['şablon depoda resim ister', paket({ opType: 'depo', st: { items: [{ id: 1 }] }, primary: null, tmi: { gonderme: { 'gonderme-resim': true } } })],
];
export const ESITLIK_AYARLARI: readonly (readonly [string, Etkiler])[] = [
  ['kurulum', {}], ['hepsi Durdurur', HEPSI('durdur')], ['hepsi Gerekçeyle geç', HEPSI('sor')],
  ['karışık', { 'gonderme-resim': 'sor', 'gonderme-adim': 'durdur', 'gonderme-bilgi': 'gec' }],
];

export interface EsitlikKarari { durdur: GondermeMaddesi[]; sor: GondermeMaddesi[]; gec: GondermeMaddesi[] }
// Beklenen karar (maddeler alfabetik); iki taraf da bu tabloya uymalıdır.
export const ESITLIK_BEKLENEN: Readonly<Record<string, EsitlikKarari>> = {
  'tam · kurulum': { durdur: [], sor: [], gec: [] },
  'tam · hepsi Durdurur': { durdur: [], sor: [], gec: [] },
  'tam · hepsi Gerekçeyle geç': { durdur: [], sor: [], gec: [] },
  'tam · karışık': { durdur: [], sor: [], gec: [] },
  'resimsiz · kurulum': { durdur: [], sor: [], gec: ['gonderme-resim'] },
  'resimsiz · hepsi Durdurur': { durdur: ['gonderme-resim'], sor: [], gec: [] },
  'resimsiz · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-resim'], gec: [] },
  'resimsiz · karışık': { durdur: [], sor: ['gonderme-resim'], gec: [] },
  'adımsız, hedefsiz · kurulum': { durdur: [], sor: [], gec: ['gonderme-adim', 'gonderme-bilgi'] },
  'adımsız, hedefsiz · hepsi Durdurur': { durdur: ['gonderme-adim', 'gonderme-bilgi'], sor: [], gec: [] },
  'adımsız, hedefsiz · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-adim', 'gonderme-bilgi'], gec: [] },
  'adımsız, hedefsiz · karışık': { durdur: ['gonderme-adim'], sor: [], gec: ['gonderme-bilgi'] },
  'boş depo listesi · kurulum': { durdur: [], sor: [], gec: ['gonderme-liste'] },
  'boş depo listesi · hepsi Durdurur': { durdur: ['gonderme-liste'], sor: [], gec: [] },
  'boş depo listesi · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-liste'], gec: [] },
  'boş depo listesi · karışık': { durdur: [], sor: [], gec: ['gonderme-liste'] },
  'boş montaj listesi · kurulum': { durdur: [], sor: [], gec: ['gonderme-liste'] },
  'boş montaj listesi · hepsi Durdurur': { durdur: ['gonderme-liste'], sor: [], gec: [] },
  'boş montaj listesi · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-liste'], gec: [] },
  'boş montaj listesi · karışık': { durdur: [], sor: [], gec: ['gonderme-liste'] },
  'şablonsuz markalama · kurulum': { durdur: [], sor: [], gec: ['gonderme-seri'] },
  'şablonsuz markalama · hepsi Durdurur': { durdur: ['gonderme-seri'], sor: [], gec: [] },
  'şablonsuz markalama · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-seri'], gec: [] },
  'şablonsuz markalama · karışık': { durdur: [], sor: [], gec: ['gonderme-seri'] },
  'plansız muayene · kurulum': { durdur: [], sor: [], gec: ['gonderme-plan'] },
  'plansız muayene · hepsi Durdurur': { durdur: ['gonderme-plan'], sor: [], gec: [] },
  'plansız muayene · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-plan'], gec: [] },
  'plansız muayene · karışık': { durdur: [], sor: [], gec: ['gonderme-plan'] },
  'şablon resmi gereksiz sayar · kurulum': { durdur: [], sor: [], gec: [] },
  'şablon resmi gereksiz sayar · hepsi Durdurur': { durdur: [], sor: [], gec: [] },
  'şablon resmi gereksiz sayar · hepsi Gerekçeyle geç': { durdur: [], sor: [], gec: [] },
  'şablon resmi gereksiz sayar · karışık': { durdur: [], sor: [], gec: [] },
  'şablon depoda resim ister · kurulum': { durdur: [], sor: [], gec: ['gonderme-liste', 'gonderme-resim'] },
  'şablon depoda resim ister · hepsi Durdurur': { durdur: ['gonderme-liste', 'gonderme-resim'], sor: [], gec: [] },
  'şablon depoda resim ister · hepsi Gerekçeyle geç': { durdur: [], sor: ['gonderme-liste', 'gonderme-resim'], gec: [] },
  'şablon depoda resim ister · karışık': { durdur: [], sor: ['gonderme-resim'], gec: ['gonderme-liste'] },
};
