import { useEffect } from 'react';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunBasi, tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { Akis, AkisCubugu, AkisOzellikleri, AkisSatiri, AkisVerisi } from '../../ortak/rota/mini-pano.ts';
import { PLAN_YOLU, useCanliPlan } from './pano-kaynaklari.tsx';

// Masaüstü widget'ının planlama akışı (5699 D2): yedi günde makine başına yerleşimler. Pencereyi herkes görür: kişiye verilen iş kişinin
// adıyla değil tek satırda toplam yazılır, yerleşmeyen işin nedeni yazılmaz.
const GUN_MS = 86_400_000;
const GUN = 7;
const GUNLER = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const gunEkle = (gun: string, n: number): number => tesisGunBasi(new Date(Date.parse(gun) + n * GUN_MS).toISOString().slice(0, 10));
const zamani = (n: number): string => { const t = tesisSaati(n); return `${t.slice(8, 10)}.${t.slice(5, 7)} ${t.slice(11)}`; };
const ilkler = (l: readonly string[]): string => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ` ve ${String(l.length - 3)} emir daha` : ''}`;

// gecti: planlanan bitişi geride kaldı. Süren iş şimdiye kadar çizilir; başlamayanın yeri bilinmez, yalnız sayılır.
interface Is { isEmriId: number; emirNo: string; bas: number; son: number; gec: boolean; suruyor: boolean; gecti: boolean }
const isSayisi = (l: readonly Is[]): number => new Set(l.map((i) => i.isEmriId)).size;
// Kişiye verilen işler üst üste gelir: çakışanlar tek çubukta sayısıyla durur.
function birlestir(isler: readonly Is[]): AkisCubugu[] {
  const sonuc: { bas: number; son: number; isler: Is[]; gec: boolean }[] = [];
  for (const i of isler) {
    const onceki = sonuc.at(-1);
    if (onceki === undefined || i.bas >= onceki.son) sonuc.push({ bas: i.bas, son: i.son, isler: [i], gec: i.gec });
    else { onceki.son = Math.max(onceki.son, i.son); onceki.isler.push(i); onceki.gec ||= i.gec; }
  }
  return sonuc.map((c) => ({ tur: c.gec ? 'gec' : 'sirada', bas: c.bas, son: c.son, yazi: `${String(isSayisi(c.isler))} iş`, oran: null }));
}

export function planlamaAkisi(p: PlanCevabi, simdi: number): AkisVerisi {
  const bugun = tesisGunu(simdi);
  const [bas, son] = [tesisGunBasi(bugun), gunEkle(bugun, GUN)];
  const gecenler = new Set(p.emirler.filter((e) => e.tamponGun !== null && e.tamponGun < 0).map((e) => e.uretimEmriId));
  const makineler = new Map<number, Is[]>();
  const kisidekiler: Is[] = [];
  const kisiler = new Set<number>();
  for (const y of p.yerlesimler) {
    if (y.durum === 'bitti' || y.durum === 'iptal') continue;
    const parcalar = y.parcalar ?? [y];
    // Bölünmüş işin bitmiş payı ayrıca bildirilmez: iş ancak son payının bitişi de geçince geridedir.
    const gecti = parcalar.every((x) => Date.parse(x.bitis) <= simdi);
    const suruyor = y.durum === 'basladi';
    for (const parca of parcalar) {
      const is: Is = { isEmriId: y.isEmriId, emirNo: y.emirNo, bas: Date.parse(parca.baslangic), son: gecti && suruyor ? simdi : Date.parse(parca.bitis), gec: gecenler.has(y.uretimEmriId), suruyor, gecti };
      if (!((gecti || is.son > simdi) && is.bas < son)) continue;
      if (parca.kaynak.tur === 'kisi') { kisidekiler.push(is); kisiler.add(parca.kaynak.id); } else makineler.set(parca.kaynak.id, [...(makineler.get(parca.kaynak.id) ?? []), is]);
    }
  }
  const satir = (anahtar: string, ad: string, isler: Is[], cubuklar: (l: readonly Is[]) => AkisCubugu[], ek = ''): AkisSatiri => {
    isler.sort((a, b) => a.bas - b.bas || a.son - b.son);
    const gec = [...new Set(isler.filter((i) => i.gec).map((i) => i.emirNo))];
    const adet = isSayisi(isler);
    const suren = isSayisi(isler.filter((i) => i.suruyor));
    const gecen = isSayisi(isler.filter((i) => i.gecti));
    const baslamayan = isSayisi(isler.filter((i) => i.gecti && !i.suruyor));
    const uyari = gec.length > 0 || gecen > 0;
    const bitis = Math.max(...isler.map((i) => i.son));
    return {
      anahtar, ad, alt: `${String(adet)} iş${gec.length > 0 ? ', geç biten var' : gecen > 0 ? ', planı geçen var' : ''}`, ton: uyari ? 'uyari' : 'olagan', simge: uyari ? 'alert' : 'calendar', cubuklar: cubuklar(isler.filter((i) => i.suruyor || !i.gecti)),
      baslik: gec.length > 0 ? `${String(gec.length)} emir teslimden sonra bitiyor` : gecen > 0 ? `${String(gecen)} işin planlanan bitişi geçti` : `Yedi günde ${String(adet)} iş`,
      not: [gec.length > 0 ? ilkler(gec) : null, gec.length > 0 && gecen > 0 ? `${String(gecen)} işin planlanan bitişi geçti` : null, suren > 0 ? `${String(suren)} iş sürüyor` : null, baslamayan > 0 ? `${String(baslamayan)} iş başlamadı` : null, ek === '' ? null : ek, bitis > simdi ? `son iş ${zamani(bitis)}` : null].filter((x) => x !== null).join(', '),
      sayi: { sayi: String(adet), birim: 'iş' }, oran: null, yol: PLAN_YOLU, dugme: 'Planı aç',
    };
  };
  const adlar = new Map(p.kaynaklar.filter((k) => k.tur === 'makine').map((k) => [k.id, k.kod ?? k.istasyon?.kod ?? 'Makine']));
  const satirlar = [...makineler].map(([id, isler]) => satir(`makine-${String(id)}`, adlar.get(id) ?? 'Makine', isler,
    (l) => l.map((i) => ({ tur: i.gec ? 'gec' : i.suruyor ? 'suren' : 'sirada', bas: i.bas, son: i.son, yazi: i.emirNo, no: true, oran: null }))));
  satirlar.sort((a, b) => Number(b.ton === 'uyari') - Number(a.ton === 'uyari') || a.ad.localeCompare(b.ad, 'tr', { numeric: true }));
  if (kisidekiler.length > 0) satirlar.push(satir('kisiler', 'Kişiler', kisidekiler, birlestir, `${String(kisiler.size)} kişide`));
  if (p.yerlesmemis.length > 0) {
    const adet = p.yerlesmemis.length;
    satirlar.splice(satirlar.filter((s) => s.ton === 'uyari' && s.anahtar !== 'kisiler').length, 0, {
      anahtar: 'yerlesmeyen', ad: 'Yerleşmeyen', alt: `${String(adet)} iş`, ton: 'uyari', simge: 'alert', cubuklar: [], baslik: `${String(adet)} iş plana yerleşmedi`,
      not: ilkler([...new Set(p.yerlesmemis.map((y) => y.emirNo))]), sayi: { sayi: String(adet), birim: 'iş' }, oran: null, yol: PLAN_YOLU, dugme: 'Planı aç',
    });
  }
  const isaretler = Array.from({ length: GUN }, (_, i) => { const g = gunEkle(bugun, i); return { an: g + GUN_MS / 2, yazi: GUNLER[new Date(tesisGunu(g)).getUTCDay()]! }; });
  return { satirlar, bas, son, simdi, isaretler, bos: 'Yedi günde planlanmış iş yok.' };
}

function PlanlamaAkisi({ saat, bildir }: AkisOzellikleri) {
  const { data, isError, dataUpdatedAt } = useCanliPlan();
  useEffect(() => {
    // Bilgisayarın saati yanlış olabilir: süre sunucunun okuma anından ileriye sayılır.
    bildir(data === undefined ? (isError ? null : undefined) : planlamaAkisi(data, Date.parse(data.simdi) + Math.max(0, saat - dataUpdatedAt)));
  }, [data, isError, dataUpdatedAt, saat, bildir]);
  return null;
}

export const akislar: readonly Akis[] = [{
  anahtar: 'planlama', sira: 200, baslik: 'Planlama', simge: 'gantt', islem: 'plan.oku', veya: ['plan.yaz'], seyrek: true,
  widgetlar: ['mini-planlama', 'plan-doluluk-olcu'], ekran: PlanlamaAkisi,
}];
