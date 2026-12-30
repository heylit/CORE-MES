import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SatinAlmaOzetiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Akis, AkisOzellikleri, AkisSatiri, AkisVerisi } from '../../ortak/rota/mini-pano.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { SURE, anahtarlar, cagri } from './talep/ortak.ts';

// Masaüstü widget'ının satın alma akışı (5699 D3): gecikmiş ve bu hafta gelecek siparişler. Pencereyi herkes görür: firma, kalem ve tutar yoktur.
const GUN_MS = 86_400_000;
const YOL = '/satin-alma/siparisler';
const gunEkle = (gun: string, n: number): string => new Date(Date.parse(gun) + n * GUN_MS).toISOString().slice(0, 10);

export function tedarikAkisi(o: SatinAlmaOzetiCevabi, simdi: number): AkisVerisi {
  const bugun = tesisGunu(simdi);
  const [bas, son] = [tesisGunBasi(gunEkle(bugun, -7)), tesisGunBasi(gunEkle(bugun, 8))];
  const satirlar = (o.teslimler ?? []).map(({ id, no, termin }): AkisSatiri => {
    const kalan = Math.round((Date.parse(termin) - Date.parse(bugun)) / GUN_MS);
    const gec = kalan < 0;
    const yazi = gec ? `${String(-kalan)} gün geçti` : kalan === 0 ? 'Bugün' : `${String(kalan)} gün kaldı`;
    // Termin günün sonuna kadardır.
    const bitis = tesisGunBasi(gunEkle(termin, 1));
    return {
      anahtar: String(id), ad: no, alt: yazi, ton: gec ? 'dikkat' : kalan === 0 ? 'uyari' : 'olagan', simge: gec ? 'alert' : 'truck',
      cubuklar: [gec ? { tur: 'duran', bas: bitis, son: simdi, yazi, oran: null } : { tur: 'sirada', bas: simdi, son: bitis, yazi, oran: null }],
      baslik: gec ? 'Sipariş teslimi gecikti' : kalan === 0 ? 'Sipariş bugün gelecek' : 'Sipariş bu hafta gelecek', not: `Termin ${tarihMetni(termin)}`,
      sayi: kalan === 0 ? { sayi: 'Bugün', birim: '' } : { sayi: String(Math.min(999, Math.abs(kalan))), birim: gec ? 'gün geçti' : 'gün kaldı' }, oran: null, yol: `${YOL}?siparis=${String(id)}`, dugme: 'Siparişi aç',
    };
  });
  // Sunucu listeyi keser: kaçının yazılmadığı son satırdadır, liste tam sanılmaz.
  const kalan = (o.gecikenTeslim ?? 0) + (o.buHaftaGelecekTeslim ?? 0) - satirlar.length;
  if (o.teslimler !== undefined && kalan > 0) {
    satirlar.push({
      anahtar: 'kalan', ad: 'Ötekiler', alt: `${String(kalan)} sipariş daha`, ton: 'sonuk', simge: 'list', cubuklar: [], baslik: `${String(kalan)} sipariş daha var`,
      not: `${String(o.gecikenTeslim ?? 0)} geciken, ${String(o.buHaftaGelecekTeslim ?? 0)} bu hafta gelecek`, sayi: { sayi: `+${String(Math.min(999, kalan))}`, birim: 'sipariş' }, oran: null,
      dugme: 'Listeyi aç', yol: `${YOL}?durum=${(o.gecikenTeslim ?? 0) > satirlar.length ? 'geciken' : 'hafta'}`,
    });
  }
  const isaretler = [-6, -3, 0, 3, 6].map((n) => { const g = gunEkle(bugun, n); return { an: tesisGunBasi(g) + GUN_MS / 2, yazi: n === 0 ? 'Bugün' : `${g.slice(8)}.${g.slice(5, 7)}` }; });
  return { satirlar, bas, son, simdi, isaretler, bos: o.teslimler === undefined ? 'Teslim listesi okunamadı.' : 'Geciken ya da bu hafta gelecek sipariş yok.' };
}

function TedarikAkisi({ saat, bildir }: AkisOzellikleri) {
  const { data, isError } = useQuery({ queryKey: anahtarlar.ozet, queryFn: () => cagri.get('/satin-alma/ozet', SURE) });
  useEffect(() => { bildir(data === undefined ? (isError ? null : undefined) : tedarikAkisi(data, saat)); }, [data, isError, saat, bildir]);
  return null;
}

export const akislar: readonly Akis[] = [{
  anahtar: 'satin-alma', sira: 400, baslik: 'Satın alma', simge: 'cart', islem: 'satin-alma.oku', veya: ['satin-alma.yaz', 'satin-alma.onayla'],
  widgetlar: ['mini-satin-alma', 'satin-alma-akis-grafik'], ekran: TedarikAkisi,
}];
