// 4731: üretim emri olmayan parçanın fasona gönderilmesi, firmada kalanın hurda ya da kayıp yazılması ve aynı parçadan birden çok
// gönderim varken hangisinin döndüğünün seçilmesi. Üçü de Depo işleri'nden açılır; ayrı sayfa yoktur.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EmirsizDonusSecenekleri, EmirsizFasonCevabi, EmirsizFasonGovdesi, EmirsizFasonSecenekleriCevabi, FasonHurdaCevabi, FasonHurdaGovdesi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { AramaliSecim, BilgiListesi, Dugme, DurumKutusu, Girdi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import { MalzemeSecici } from './MalzemeSecici.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';

type Yer = EmirsizFasonSecenekleriCevabi['yerler'][number];
const yerAnahtari = (y: Yer): string => `${String(y.konumId)}:${y.partiId === null ? 'yok' : String(y.partiId)}`;
// Yazılan miktarın sınırı: null geçerli, metin nedenidir.
export function miktarHatasi(metin: string, enCok: string, birim: string): string | null {
  const m = Number(miktarGirdisi(metin));
  return metin.trim() !== '' && Number.isFinite(m) && m > 0 && m <= Number(enCok) ? null : `En çok ${miktarMetni(enCok)} ${birim} yazılır.`;
}

const BOS = { malzeme: '', yer: '', miktar: '', firma: '', islem: '', siparis: '', donus: '' };
export function EmirsizFasonPenceresi({ kapat }: { kapat: () => void }) {
  const [t, setT] = useState(BOS);
  const yaz = (d: Partial<typeof BOS>) => setT((x) => ({ ...x, ...d }));
  const malzemeId = /^\d{1,9}$/.test(t.malzeme) ? Number(t.malzeme) : 0;
  const q = useQuery({
    queryKey: anahtarlar.ayrinti('emirsiz-fason-secenekleri', malzemeId), enabled: malzemeId > 0,
    queryFn: () => api.get<EmirsizFasonSecenekleriCevabi>(`/stok/emirsiz-fason/secenekler?malzemeId=${String(malzemeId)}`),
  });
  const s = malzemeId > 0 ? q.data : undefined;
  const birim = s?.birim ?? 'adet';
  const yerler = s?.yerler ?? [];
  // Parça tek yerdeyse yer sorulmaz, dolu gelir.
  const yer = yerler.find((y) => yerAnahtari(y) === t.yer) ?? (yerler.length === 1 ? yerler[0] : undefined);
  const siparisler = (s?.siparisler ?? []).filter((x) => String(x.firmaId) === t.firma);
  const hata = yer === undefined || t.miktar === '' ? null : miktarHatasi(t.miktar, yer.miktar, birim);
  const tamam = yer !== undefined && t.miktar !== '' && hata === null && t.firma !== '' && t.islem.trim() !== '';
  const { komut, onayPenceresi } = useStokKomutu((g: EmirsizFasonGovdesi) => korumaliPost<EmirsizFasonCevabi>('/stok/emirsiz-fason', g), 'Fasona gönderim yazıldı.', kapat);
  const gonder = (tasima: 'biz' | 'firma') => {
    if (yer === undefined) return;
    komut.mutate({
      malzemeId, partiId: yer.partiId, konumId: yer.konumId, firmaId: Number(t.firma), miktar: miktarGirdisi(t.miktar), islem: t.islem.trim(),
      donusTarihi: t.donus === '' ? null : t.donus, tasima, ...(t.siparis === '' ? {} : { siparisSatirId: Number(t.siparis) }),
    });
  };
  const dugme = (tasima: 'biz' | 'firma', simge: 'truck' | 'building', ad: string) => (
    <Dugme simge={simge} disabled={!tamam || komut.isPending} yukleniyor={komut.isPending && komut.variables.tasima === tasima} onClick={() => gonder(tasima)}>{ad}</Dugme>
  );
  return (
    <Pencere acik kapat={kapat} baslik="Emirsiz fasona gönder" alt={<>{dugme('biz', 'truck', 'Biz götürürüz')}{dugme('firma', 'building', 'Firma alır')}</>}>
      <div className="tc-stok-form">
        <MalzemeSecici etiket="Malzeme" zorunlu deger={t.malzeme} degistir={(malzeme) => setT({ ...BOS, malzeme })} />
        {q.isError && <DurumKutusu durum="hata" mesaj={hataMetni(q.error)} yenile={() => void q.refetch()} />}
        {s && yerler.length === 0 && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Bu malzemenin fasona çıkabilecek stoğu yok.</p>}
        {s && yerler.length > 0 && <>
          <Secim etiket="Nereden" required bosSecenek="Seçin" value={yer === undefined ? '' : yerAnahtari(yer)} onChange={(e) => yaz({ yer: e.target.value })}
            secenekler={yerler.map((y) => ({ deger: yerAnahtari(y), baslik: [y.konumKod, `${miktarMetni(y.miktar)} ${birim}`, y.lotNo === null ? null : `Lot ${y.lotNo}`].filter(Boolean).join(' · ') }))} />
          <Girdi etiket={`Gidecek miktar (${birim})`} required inputMode="decimal" value={t.miktar} onChange={(e) => yaz({ miktar: e.target.value })}
            ipucu={yer === undefined ? undefined : `Bu yerde ${miktarMetni(yer.miktar)} ${birim} var.`} hata={hata ?? undefined} />
          <div className="tc-alan"><span className="tc-alan-etiket">Firma <span aria-hidden="true" className="tc-alan-zorunlu">*</span></span>
            <AramaliSecim etiket="Firma" yerTutucu="Firma seçin" deger={t.firma} sec={(firma) => yaz({ firma, siparis: '' })} secenekler={s.firmalar.map((f) => ({ deger: String(f.id), baslik: f.ad }))} /></div>
          <Girdi etiket="Yapılacak işlem" required maxLength={200} value={t.islem} onChange={(e) => yaz({ islem: e.target.value })} />
          {siparisler.length > 0 && <Secim etiket="Hizmet siparişi" bosSecenek="Sipariş yok" value={t.siparis} onChange={(e) => yaz({ siparis: e.target.value })}
            secenekler={siparisler.map((x) => ({ deger: String(x.siparisSatirId), baslik: `${x.siparisNo} · ${miktarMetni(x.kalan)} ${x.birim} · ${x.kalemAdi}` }))} />}
          <Girdi etiket="Dönüş günü" type="date" value={t.donus} onChange={(e) => yaz({ donus: e.target.value })} />
          <p className="tc-stok-bilgi">Firma alırsa parça şimdi çıkar ve dönüşü bu listede bekler. Biz götürürsek araç yüklenince çıkar.</p>
        </>}
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

export interface HurdaSatiri { kalemId: number; parca: string | null; firma: string | null; kalan: string; birim: string }
export const hurdaSatiri = (s: IsSatiri, kalemId: number): HurdaSatiri => ({ kalemId, parca: s.malzeme, firma: s.nereden, kalan: s.miktar ?? '0', birim: s.birim ?? 'adet' });
export function FasonHurdaPenceresi({ satir: s, kapat }: { satir: HurdaSatiri; kapat: () => void }) {
  const [miktar, setMiktar] = useState('');
  const [neden, setNeden] = useState('');
  const { komut, onayPenceresi } = useStokKomutu((g: FasonHurdaGovdesi) => korumaliPost<FasonHurdaCevabi>(`/stok/depo-sevk/${String(s.kalemId)}/hurda`, g), 'Firmada hurda yazıldı.', kapat);
  const hata = miktar === '' ? null : miktarHatasi(miktar, s.kalan, s.birim);
  const kalan = miktar === '' || hata !== null ? null : (Number(s.kalan) - Number(miktarGirdisi(miktar))).toFixed(4).replace(/\.?0+$/, '');
  return (
    <Pencere acik kapat={kapat} baslik="Firmada hurda / kayıp"
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" disabled={miktar === '' || hata !== null || neden.trim().length < 3} yukleniyor={komut.isPending} onClick={() => komut.mutate({ miktar: miktarGirdisi(miktar), neden: neden.trim() })}>Kaydet</Dugme></>}>
      <div className="tc-stok-form">
        <BilgiListesi satirlar={[['Parça', s.parca], ['Firma', s.firma], ['Firmada kalan', `${miktarMetni(s.kalan)} ${s.birim}`]]} />
        <Girdi etiket={`Gelmeyecek miktar (${s.birim})`} required inputMode="decimal" value={miktar} onChange={(e) => setMiktar(e.target.value)} hata={hata ?? undefined}
          ipucu={kalan === null ? undefined : kalan === '0' ? 'Bekleyen kalmaz, satır listeden düşer.' : `Kalan ${miktarMetni(kalan)} ${s.birim} beklemeye devam eder.`} />
        <Girdi etiket="Neden" required maxLength={120} value={neden} onChange={(e) => setNeden(e.target.value)} />
        <p className="tc-stok-bilgi">Miktar stoktan fire olarak düşer. Hizmet siparişi değişmez; kalanı satın almada kapatılır.</p>
      </div>
      {onayPenceresi}
    </Pencere>
  );
}

// Aynı parçadan firmada birden çok gönderim varken sunucu 409 ile gönderimleri döner.
export type DonusSecenegi = EmirsizDonusSecenekleri['kalemler'][number];
export interface DonusSecimi { satirSirasi: number; kalemler: readonly DonusSecenegi[] }
export function donusSecimiBilgisi(hata: unknown): DonusSecimi | null {
  if (!(hata instanceof ApiHatasi)) return null;
  const a = (hata.govde as { ayrinti?: { alan?: string; kalemler?: DonusSecenegi[] } }).ayrinti;
  const sira = /^satirlar\.(\d+)\.sevkKalemiId$/.exec(a?.alan ?? '');
  return sira === null || !a?.kalemler ? null : { satirSirasi: Number(sira[1]), kalemler: a.kalemler };
}
const gun = (z: string): string => new Date(z).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Istanbul' });
export function DonusSecimPenceresi({ secim, sec, kapat }: { secim: DonusSecimi; sec: (k: DonusSecenegi) => void; kapat: () => void }) {
  return (
    <Pencere acik kapat={kapat} baslik="Hangi gönderim döndü?">
      <p>Bu parçadan firmada birden çok gönderim var. Seçtiğiniz gönderimin kalanından düşülür.</p>
      <ul className="tc-stok-donus-secim">
        {secim.kalemler.map((k) => (
          <li key={k.kalemId}><Dugme simge="building" onClick={() => sec(k)}>{[k.islem, `${miktarMetni(k.kalan)} ${k.birim ?? 'adet'} bekleniyor`, `${gun(k.gonderildi)} gitti`].join(' · ')}</Dugme></li>
        ))}
      </ul>
    </Pencere>
  );
}
