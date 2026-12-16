import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SmartesNumaraCevirCevabi, SmartesNumaraOnizlemesiCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { Dugme, DurumKutusu, Rozet, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK } from './gosterim.ts';

type Adim = SmartesNumaraOnizlemesiCevabi['adimlar'][number];

const DURUM: Record<Adim['durum'], { metin: string; ton: RozetTonu }> = {
  'cevrilecek': { metin: 'Çevrilecek', ton: 'bilgi' },
  'smartes-cevrilmis': { metin: 'SmartES’te çevrilmiş', ton: 'bilgi' },
  'eslesmedi': { metin: 'Eşleşmedi', ton: 'hata' },
  'coklu': { metin: 'Birden çok kayıt', ton: 'hata' },
};
const cevrilir = (a: Adim): boolean => (a.durum === 'cevrilecek' || a.durum === 'smartes-cevrilmis') && a.smartesNo !== null && !a.sirada;

// 4529 D2: 16.12'de numarasız gitmiş iş emirleri SmartES'te kendi numarasını (SMRT…) aldı. Önizleme SmartES'ten yalnız okur; "Çevir"
// tek kayıtla eşleşenleri bir sonraki gönderim turunda CORE numarasına çevirir. Bekleyen adım yoksa bölüm görünmez.
export function NumaraDuzeltme() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const onizleme = useQuery({
    queryKey: [...anahtarlar.kok, 'numara-duzeltme'],
    queryFn: () => api.get<SmartesNumaraOnizlemesiCevabi>('/smartes/numara-duzeltme'),
  });
  const cevir = useKorumaliKomut<Adim[], SmartesNumaraCevirCevabi>({
    gonder: (adimlar, d) => api.post<SmartesNumaraCevirCevabi>('/smartes/numara-duzeltme/cevir', { adimlar: adimlar.map((a) => ({ isEmriId: a.isEmriId, smartesNo: a.smartesNo })) }, d),
    onSuccess: async (c) => {
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', `${c.sirada} iş emri sıraya alındı; bir sonraki gönderim turunda çevrilir.`);
    },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Çevirme istenemedi')); },
  });
  const v = onizleme.data;
  if (onizleme.isPending || (v !== undefined && v.adimlar.length === 0)) return null;
  if (onizleme.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(onizleme.error, 'Numara düzeltmesi okunamadı')} yenile={() => { void onizleme.refetch(); }} />;
  if (v === undefined) return null;
  const secilen = v.adimlar.filter(cevrilir);
  const sutunlar: Sutun<Adim>[] = [
    { anahtar: 'hedef', baslik: 'CORE numarası', sabit: 'sol', kartTamSatir: true, hucre: (a) => <span className="mono">{a.hedefNo}</span> },
    { anahtar: 'smartes', baslik: 'SmartES numarası', kartTamSatir: true, hucre: (a) => <span className="mono">{a.smartesNo ?? YOK}</span> },
    {
      anahtar: 'durum', baslik: 'Durum', kartTamSatir: true, csv: (a) => `${DURUM[a.durum].metin} ${a.neden ?? ''} ${a.sonDeneme ?? ''}`, hucre: (a) => (
        <span className="tc-gd-deneme">
          <Rozet ton={a.sirada ? 'uyari' : DURUM[a.durum].ton}>{a.sirada ? 'Sırada' : DURUM[a.durum].metin}</Rozet>
          {a.neden !== null && <span className="tc-sm-not">{a.neden}</span>}
          {a.sonDeneme !== null && <span className="tc-sm-not">{`Son deneme: ${a.sonDeneme}`}</span>}
        </span>
      ),
    },
  ];
  return (
    <section className="tc-gd-emir" data-sorunlu="">
      <h3 className="tc-gd-baslik">SmartES numara düzeltmesi</h3>
      <p className="tc-smartes-aciklama">
        Bu adımlar SmartES’e numarasız gitti ve SmartES kendi numarasını verdi; numara düzeltilene kadar güncellenmez ve kapatılmaz.
        Çevir, tek kayıtla eşleşen iş emrini CORE numarasına çevirir; birden çok kayıt ya da eşleşmeyen adım çevrilmez.
      </p>
      {v.ileti !== null && <p className="tc-smartes-aciklama">{v.ileti}</p>}
      <Tablo etiket="SmartES numara düzeltmesi" kip="uyarlanir" sutunlar={sutunlar} satirlar={v.adimlar} satirAnahtari={(a) => a.isEmriId} bosMesaj="Adım yok." />
      <div className="tc-sga-ust">
        <Dugme simge="rotate" disabled={!v.hazir || secilen.length === 0} yukleniyor={cevir.isPending} onClick={() => { cevir.mutate(secilen); }}>
          {`Çevir (${secilen.length})`}
        </Dugme>
        <Dugme simge="eye" onClick={() => { void onizleme.refetch(); }}>Yeniden önizle</Dugme>
      </div>
    </section>
  );
}
