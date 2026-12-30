import type { Page } from '@playwright/test';
import { acilisCevabi, type Talebim, type TalepCizimleriCevabi, type TaleplerimCevabi, type TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 5692 ekran testinin sentetik verisi (ORN-): 0105 hiç gelmeden kapatıldı (Logo cevabı bekler), 0106 bir kısmı gelip kapatıldı (Logo hatası),
// 0107 tam geldi, 0108 açık ve emre bağlı. Açılış cevabı sözleşmeye karşı doğrulanır.
type Kayit = Record<string, unknown>;
interface Siparis extends Kayit { no: string; logo: Kayit; satirlar: Kayit[] }
const kopya = (i: number): Kayit => structuredClone(TALEPLER[i]!);
const siparisi = (t: Kayit): Siparis => (t['karar'] as { siparisler: Siparis[] }).siparisler[0]!;
function kapat(i: number, kapanis: 'gelmeden' | 'kalani', kapatmaDurumu: string, kapatmaHata: string | null, gelen: string | null): Kayit {
  const t = kopya(i), s = siparisi(t);
  Object.assign(s, { kapanis, teslimDurumu: gelen === null ? 'bekleniyor' : 'kismi', logo: { ...s.logo, kapatmaDurumu, kapatmaHata } });
  s.satirlar = s.satirlar.map((x) => ({ ...x, miktar: '10', birim: 'adet', teslimAlinan: gelen, sonTeslimTarihi: gelen === null ? null : '2026-12-01' }));
  return { ...t, durum: 'teslim_alindi', statu: kapanis === 'gelmeden' ? 'gelmeden_kapatildi' : 'kalani_kapatildi',
    hareketler: [{ id: `00000000-0000-4000-8000-00005692000${String(i)}`, zaman: '2026-12-10T09:00:00+03:00', kisiId: 2, kisiAdi: 'ORN Alıcı', metin: `Sipariş ${s.no} kalanı kapatıldı: ORN tedarikçi gönderemiyor` }] };
}
export const EMIR = 'ORN-UE-26-12-030';
function acik(): Kayit {
  const t = JSON.parse(JSON.stringify(TALEPLER[0]).replaceAll('4418', '4569').replaceAll('SP-ORN-0105', 'SP-ORN-0108').replaceAll('ST-ORN-0205', 'ST-ORN-0208')) as Kayit;
  const kalemler = t['kalemler'] as Kayit[], s = siparisi(t);
  s.satirlar = s.satirlar.map((x, i) => ({ ...x, id: 90 + i }));
  s.satirlar[0]!['teslimAlinan'] = '5';
  s.satirlar[0]!['sonTeslimTarihi'] = '2026-12-01';
  s['teslimDurumu'] = 'kismi';
  return { ...t, kalemEmirleri: [{ kalemId: kalemler[0]!['id'], emirNo: EMIR, hal: 'acik' }, { kalemId: kalemler[1]!['id'], emirNo: 'ORN-UE-26-12-031', hal: 'iptal' }] };
}
export const ACIK_TALEP = String(acik()['id']);
export const KISMI_TALEP = String(TALEPLER[1]!['id']);
// Açık talebin ikinci kalemi ayrı siparişte: pencerede sipariş seçilir. Kalanı kapatılan 0106'nın değerlendirmesi de beklenir.
export const IKINCI_SIPARIS = 'SP-ORN-0111';
export function ikiSiparisliAcilis() {
  const a = acilis(), t = a.talepler.find((x) => x.id === ACIK_TALEP)!, k = t.karar!, ilk = k.siparisler[0]!, [q1, q2] = t.teklifler.map((q) => q.id), [k1, k2] = t.kalemler.map((x) => x.id);
  Object.assign(k, { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k1, teklifId: q1 }, { kalemId: k2, teklifId: q2 }],
    siparisler: [{ ...ilk, satirlar: ilk.satirlar.slice(0, 1) }, { ...ilk, no: IKINCI_SIPARIS, teklifId: q2, teslimDurumu: 'bekleniyor', logo: { ...ilk.logo, kayitNo: 'ORN-511' }, satirlar: ilk.satirlar.slice(1) }] });
  Object.assign(a.talepler.find((x) => x.id === KISMI_TALEP)!.karar!.siparisler[0]!, { degerlendirme: { bekliyor: true, kayit: null, oneri: { termin: null, kalite: null } } });
  return acilisCevabi.parse(a);
}
export const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: [kapat(0, 'gelmeden', 'bekliyor', null, null), kapat(1, 'kalani', 'hata', 'ORN Logo cevap vermedi', '5'), kopya(2), acik()],
  tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

const kalem = (ek: Partial<Talebim['kalemler'][number]>): Talebim['kalemler'][number] =>
  ({ ad: 'ORN-Deneme mil', miktar: '10', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, siparisTermini: '2026-12-05', ...ek });
const talebim = (n: number, ek: Partial<Talebim>): Talebim => ({
  id: `00000000-0000-4000-8000-${String(569200 + n).padStart(12, '0')}`, no: `ORN-ST-2026-${String(n).padStart(3, '0')}`, baslik: `ORN-Deneme talep ${String(n)}`, durum: 'teslim_alindi',
  ihtiyacTarihi: '2026-12-01', olusturma: '2026-11-01T08:00:00Z', uretimEmriNo: null, kaynak: 'elle', kalemler: [], talepEdenAdi: 'ORN Kişi', oncelik: 'normal', benim: true, ...ek,
});
export const TALEPLERIM: Talebim[] = [
  talebim(1, { statu: 'gelmeden_kapatildi', kalemler: [kalem({ kapanis: 'gelmeden' })], siparisler: [{ no: 'SP-ORN-0105', teslimDurumu: 'bekleniyor', kapanis: 'gelmeden' }] }),
  talebim(2, { statu: 'kalani_kapatildi', kalemler: [kalem({ kapanis: 'kalani', gelenMiktar: '5' })], siparisler: [{ no: 'SP-ORN-0106', teslimDurumu: 'kismi', kapanis: 'kalani' }] }),
  talebim(3, { statu: 'karsilandi', kalemler: [kalem({ gelenMiktar: '10' })], siparisler: [{ no: 'SP-ORN-0107', teslimDurumu: 'tamam' }] }),
  talebim(4, { durum: 'siparis_verildi', statu: 'sipariste', kalemler: [kalem({ kapanis: 'gelmeden' }), kalem({ ad: 'ORN-Deneme pim' })],
    siparisler: [{ no: 'SP-ORN-0109', teslimDurumu: 'bekleniyor', kapanis: 'gelmeden' }, { no: 'SP-ORN-0110', teslimDurumu: 'bekleniyor' }] }),
];
const surec = (t: Talebim): TalepSureci => ({ talepId: t.id, satinAlmaGorur: false, fiyatGorur: false, teklifler: null, gecmis: [],
  siparisler: (t.siparisler ?? []).map((s, i) => ({ ...s, siparisTarihi: null, termin: '2026-12-05', tedarikci: null, tutar: null, paraBirimi: null,
    satirlar: [{ kalem: t.kalemler[i]!.ad, miktar: '10', birim: 'adet', gelen: t.kalemler[i]!.gelenMiktar ?? null, termin: null, kapanis: t.kalemler[i]!.kapanis ?? null }] })) });
export async function talepleriKur(page: Page): Promise<void> {
  await page.route('**/api/satin-alma-taleplerim?*', (r) => r.fulfill({ json: { talepler: TALEPLERIM, toplam: TALEPLERIM.length } satisfies TaleplerimCevabi }));
  await page.route('**/api/satin-alma-taleplerim/*/surec', (r) => r.fulfill({ json: surec(TALEPLERIM.find((t) => r.request().url().includes(t.id))!) }));
  await page.route('**/api/satin-alma-on-talepleri', (r) => r.fulfill({ json: { onTalepler: [], yoksayilanlar: [] } }));
  await page.route('**/api/satin-alma-talepleri/*/cizimler', (r) => r.fulfill({ json: { cizimler: [], kaldirilanlar: [] } satisfies TalepCizimleriCevabi }));
}
