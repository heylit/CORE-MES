import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DegerlemeYontemi, IsKutusuCevabi, StokDegeriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { paraMetni } from './gorunum.ts';
import { hataMetni } from './ortak.tsx';
import './stok.css';
import type { PanelIstegi } from './panel-olayi.ts';

// panel: iş sayfada değil Malzeme · Teslim panelindedir; düğme paneli o bölümde açar.
interface Is { ton: 'bilgi' | 'uyari' | 'hata' | 'notr'; baslik: string; alt: string; yol: string; eylem: string; panel?: PanelIstegi }
// Tek sıralı liste (753 b): önce düzeltilecek (hata), sonra dikkat (uyarı), sonra sıradaki iş; aynı tondakiler eklendiği sırada kalır.
const TON_SIRASI: Record<Is['ton'], number> = { hata: 0, uyari: 1, bilgi: 2, notr: 3 };

// Önizlemedeki "Bekleyen işler": veri olan iş satır olur; sayım süresi tanımlı değilse uydurulmaz, söylenir (DEP-15).
export function isler(k: IsKutusuCevabi, eslenmemis = 0): Is[] {
  const l: Is[] = [];
  if ((k.teslimBekleyenIstek ?? 0) > 0) l.push({ ton: 'bilgi', baslik: `${k.teslimBekleyenIstek} malzeme isteği teslim bekliyor`, alt: 'İstenen malzeme hazırlanıp teslim edilmeli.', yol: '/stok?pencere=istekler', eylem: 'İstekler' });
  if ((k.depoyaGelenTeslim ?? 0) > 0) l.push({ ton: 'bilgi', baslik: `${k.depoyaGelenTeslim} teslim depoya geliyor`, alt: 'İstasyondan iade ya da geri gönderilen malzeme; teslim alınınca stok depoya geçer.', yol: '/stok', eylem: 'Teslim al', panel: { sekme: 'al' } });
  if (k.kabuldeBekleyen > 0) l.push({ ton: 'bilgi', baslik: `${k.kabuldeBekleyen} malzeme mal kabul alanında bekliyor`, alt: 'Rafa yerleştirilmeleri gerekiyor.', yol: '/stok/malzemeler?durum=kabulde', eylem: 'Listele' });
  if (k.eksiBakiye > 0) l.push({ ton: 'hata', baslik: `${k.eksiBakiye} bakiye satırı eksiye düştü`, alt: 'Onaylı eksi çıkışlar; sayım ya da düzeltme bekliyor.', yol: '/stok/malzemeler?durum=eksi', eylem: 'Listele' });
  if ((k.defterFarki ?? 0) > 0) l.push({ ton: 'hata', baslik: `${k.defterFarki} eksende bakiye hareket defteriyle tutmuyor`, alt: 'Gece karşılaştırması buldu; sayım ya da geri almayla düzeltilmeli.', yol: '/stok/malzemeler?gorunum=defter', eylem: 'Farklar' });
  if ((k.isStokFarki ?? 0) > 0) l.push({ ton: 'uyari', baslik: `${k.isStokFarki} yerde stok işin sayımlarıyla tutmuyor`, alt: 'Gece hesabı buldu; düzeltmeden önce sayılmalı.', yol: '/stok/malzemeler?gorunum=defter#is-stok-farklari', eylem: 'Farklar' });
  if (k.kritik > 0) l.push({ ton: 'uyari', baslik: `${k.kritik} malzeme kritik seviyede`, alt: 'Serbest stok tanımlı kritik seviyeye indi.', yol: '/stok/malzemeler?durum=kritik', eylem: 'Listele' });
  if (k.logoFarki > 0) l.push({ ton: 'hata', baslik: `${k.logoFarki} mal kabul satırında Logo irsaliyesiyle fark var`, alt: 'Sayılan miktar irsaliyeden farklı.', yol: '/stok/mal-kabul?logoDurumu=fark_var', eylem: 'Belgeler' });
  if (k.sayimBekleyen) l.push({ ton: 'uyari', baslik: `${k.sayimBekleyen} dolu konum sayım bekliyor`, alt: 'Son sayımı sayım süresinden eski ya da hiç sayılmamış konumlar.', yol: '/stok?tur=sayim', eylem: 'Konumlar' });
  if (k.fasondaEksik > 0) l.push({ ton: 'uyari', baslik: `${k.fasondaEksik} emrin parçası fason firmasında kaldı`, alt: 'Emir kapandı; gönderilen, dönen ve hurda tutmuyor. Firmayla eksik kontrol edilmeli.', yol: '/stok/konumlar', eylem: 'Konumlar' });
  if (k.fasonEksikGonderimi > 0) l.push({ ton: 'uyari', baslik: `${k.fasonEksikGonderimi} fason gönderiminde parça eksik gitti`, alt: 'İstasyonda yeterli parça yoktu; olan kadar gönderildi.', yol: '/stok?bolum=yapilanlar', eylem: 'Hareketler' });
  if (k.logoHatasi > 0) l.push({ ton: 'hata', baslik: `${k.logoHatasi} hareket Logo'ya gönderilemedi`, alt: 'Gönderim hata verdi.', yol: '/stok?bolum=yapilanlar', eylem: 'Hareketler' });
  if (eslenmemis > 0) l.push({ ton: 'bilgi', baslik: `${eslenmemis} harita yeri stok konumu değil`, alt: 'Kodu başka konumda ya da harita kaydından önce açılmış yer; Sistem Ayarları > Stok ve malzeme > Raf kodlama ve harita konusunda "Eksik konumları tamamla" ile eklenir.', yol: '/ayarlar?bolum=stok&konu=raf', eylem: 'Sistem Ayarları' });
  return l.sort((a, b) => TON_SIRASI[a.ton] - TON_SIRASI[b.ton]);
}

// Kullanılabilir değerin dışında, kendi satırında değerlenen konumlar (228 a); hurda talaş fiyatıyla (1382 d).
const AYRI_DEGERLER = [['kalite', 'Kalite bekleyen / red'], ['hurda', 'Hurda (talaş)'], ['fason', 'Fason'], ['yolda', 'Yolda'], ['diger', 'Üretimde ve diğer'], ['toplam', 'Toplam']] as const satisfies readonly (readonly [keyof StokDegeriCevabi['ayri'], string])[];
// 1382 d: değerleme yöntemi stok panosunda seçilir; varsayılan güncel kg.
const YONTEM_ADI: Record<DegerlemeYontemi, string> = { guncel_kg: 'Güncel kg fiyatı', son_alis: 'Son alış fiyatı', hareketli_ortalama: 'Hareketli ortalama' };
const YONTEMLER = Object.keys(YONTEM_ADI) as DegerlemeYontemi[];
const stokDegeriSorgusu = (yontem: DegerlemeYontemi) => ({
  queryKey: [...anahtarlar.hepsi, 'deger', yontem], queryFn: () => api.get<StokDegeriCevabi>(`/stok/deger?yontem=${yontem}`),
  // Yöntem değişince seçici kaybolmasın: yeni değer gelene kadar kart kalır, sayı "—" olur.
  placeholderData: keepPreviousData,
});
// 4548: Depo işleri sayfasının "Diğer işlemler > Stok değeri" penceresi; yöntem seçimi burada kalır (1382 d).
export function StokDegeriKarti() {
  const [yontem, setYontem] = useState<DegerlemeYontemi>('guncel_kg');
  const q = useQuery(stokDegeriSorgusu(yontem));
  const d = q.data;
  // Değer finans rakamıdır (#680): görmeyene değer çizilmez, nedeni yazılır. Yöntem değişirken önceki yöntemin değeri gösterilmez.
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />;
  if (d === undefined) return <DurumKutusu durum="yukleniyor" />;
  if (!d.degerGorunur) return <p className="tc-stok-not">Stok değeri finans yetkisiyle görünür.</p>;
  return (
    <div className="tc-stok-deger">
      <strong data-bos={(!q.isPlaceholderData && d.stokDegeri === null) || undefined}>{q.isPlaceholderData ? '—' : d.stokDegeri === null ? 'Veri yok' : paraMetni(d.stokDegeri)}</strong>
      <span>Stok değeri</span>
      <select className="tc-alan-kutu" aria-label="Değerleme yöntemi" value={yontem} onChange={(e) => setYontem(e.target.value as DegerlemeYontemi)}>
        {YONTEMLER.map((y) => <option key={y} value={y}>{YONTEM_ADI[y]}</option>)}
      </select>
      {!q.isPlaceholderData && <small>Yalnız kullanılabilir{d.fiyatsizKart ? ` · ${d.fiyatsizKart} kartın fiyatı yok` : ''}{d.musteriKarti ? ` · ${d.musteriKarti} kart müşterinin malı, değere girmez` : ''}</small>}
      {!q.isPlaceholderData && <small>{AYRI_DEGERLER.map(([k, ad]) => `${ad} ${d.ayri[k] === null ? '—' : paraMetni(d.ayri[k])}`).join(' · ')}</small>}
    </div>
  );
}
