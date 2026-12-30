import type { YonetimBilgisi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TURLERI, YONETIM_BELGESI_TUR_ADLARI, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { SISTEM_FORMLARI, type SistemFormuAnahtari } from '#paylasilan/sistem-formlari.ts';
import { Girdi, IsaretKutusu, Secim } from '../../../ortak/arayuz/index.ts';
import { RolSecimi } from '../RolSecimi.tsx';
import { useBelgeSecenekleri } from '../veri.ts';

// Seçilmemiş tür ve bölüm boştur; uydurulmaz.
export interface BilgiTaslagi extends Omit<YonetimBilgisi, 'tur' | 'bolumId' | 'gizlilik'> { tur: YonetimBelgesiTuru | null; bolumId: number | null; gizlilik: string }
export const BOS_BILGI: BilgiTaslagi = { numara: '', ad: '', tur: null, bolumId: null, gizlilik: '', kisitli: false, gorenRoller: [], gozdenGecirme: null, sistemFormu: null };
const SISTEM_SECENEKLERI = SISTEM_FORMLARI.map((f) => ({ deger: f.anahtar, baslik: f.kod === null ? f.ad : `${f.kod} ${f.ad}` }));
export const TUR_SECENEKLERI = YONETIM_BELGESI_TURLERI.map((t) => ({ deger: t, baslik: YONETIM_BELGESI_TUR_ADLARI[t] }));
export function tamBilgi(b: BilgiTaslagi): YonetimBilgisi | null {
  const { tur, bolumId } = b;
  return tur === null || bolumId === null || b.numara.trim() === '' || b.ad.trim() === '' ? null : { ...b, tur, bolumId };
}

export function BilgiAlanlari({ bilgi, yaz, numaraKilitli = false, yayimlandi = false }: { bilgi: BilgiTaslagi; yaz: (b: BilgiTaslagi) => void; numaraKilitli?: boolean; yayimlandi?: boolean }) {
  const secenekler = useBelgeSecenekleri();
  return (
    <>
      <div className="tc-frm-rev">
        <Girdi etiket="Belge no" required maxLength={40} value={bilgi.numara} disabled={numaraKilitli} {...(numaraKilitli ? { ipucu: 'Yayımlanan numara değişmez.' } : {})} onChange={(e) => yaz({ ...bilgi, numara: e.target.value })} />
        <Secim etiket="Tür" required bosSecenek="Seçin" value={bilgi.tur ?? ''} secenekler={TUR_SECENEKLERI} onChange={(e) => yaz({ ...bilgi, tur: (e.target.value || null) as YonetimBelgesiTuru | null })} />
      </div>
      <Girdi etiket="Ad" required maxLength={160} value={bilgi.ad} onChange={(e) => yaz({ ...bilgi, ad: e.target.value })} />
      <Secim etiket="Bölüm" required bosSecenek={secenekler.isError ? 'Bölümler alınamadı' : 'Seçin'} value={bilgi.bolumId === null ? '' : String(bilgi.bolumId)}
        secenekler={(secenekler.data?.bolumler ?? []).map((b) => ({ deger: String(b.id), baslik: b.ad }))} onChange={(e) => yaz({ ...bilgi, bolumId: Number(e.target.value) || null })} />
      <div className="tc-frm-rev">
        <Girdi etiket="Kâğıttaki gizlilik yazısı" maxLength={60} value={bilgi.gizlilik} onChange={(e) => yaz({ ...bilgi, gizlilik: e.target.value })} />
        <Girdi etiket="Gözden geçirme tarihi" type="date" value={bilgi.gozdenGecirme ?? ''} onChange={(e) => yaz({ ...bilgi, gozdenGecirme: e.target.value || null })} />
      </div>
      <Secim etiket="Sistemdeki karşılığı" bosSecenek="Yok, yalnız dosya" value={bilgi.sistemFormu ?? ''} secenekler={SISTEM_SECENEKLERI} onChange={(e) => yaz({ ...bilgi, sistemFormu: (e.target.value || null) as SistemFormuAnahtari | null })} />
      <IsaretKutusu etiket="Yalnız seçilen roller görsün" checked={bilgi.kisitli} onChange={(e) => yaz({ ...bilgi, kisitli: e.target.checked, gorenRoller: e.target.checked ? bilgi.gorenRoller : [] })} />
      {bilgi.kisitli && (
        <RolSecimi etiket="Kim görür" secili={bilgi.gorenRoller} yaz={(gorenRoller) => yaz({ ...bilgi, gorenRoller })} roller={secenekler.data?.roller ?? []}
          aciklama="Hazırlayan ve yayımlayan roller seçilmese de görür. Seçim eski sürümlerde de geçerlidir." />
      )}
      {yayimlandi && <p className="tc-frm-soluk">Yayımlanmış belgeyi daha çok role yalnız yönetici açar.</p>}
    </>
  );
}
