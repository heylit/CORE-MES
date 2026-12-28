import { useRef, useState } from 'react';
import { Bant, Dugme, FormHucre, FormIzgara, Girdi, Secim } from '../../../../ortak/arayuz/index.ts';
import { AltDugmeler, hataliAlanaGit } from '../../../uretim-emirleri/disari.ts';
import type { RrDurumu } from '../veri.ts';
import { EK_TURLERI, type EkAdimSecimi } from './Bolme.tsx';
import type { useEmirKomutu } from './komut.ts';
import { sureMetni, type Emir } from './kurallar.ts';

// 2530 a: emre özel ek adım ya da tamir; emir bölünmüş olsun olmasın. Yer bekleyen bir adımın arkasıdır ya da emrin başı; op numarasını
// köprü komşu adımların arasından önerir. Başlamışlık, alt parti ve yetki kuralları Üretim Emirleri'nin ucundadır.
export interface EkYeri { opNo: number; baslik: string }

// Rework burada seçilmez: hatalı parçanın kalite kararıyla açılır. Eski rework türü ek adımlar listede okunmaya devam eder.
const TURLER = EK_TURLERI.filter((t) => t.deger !== 'rework');
type Form = Omit<EkAdimSecimi, 'sonra'> & { sonra: string };

// `ilkYer` (3039): adım listesindeki "Buraya ekle" ile açılınca yer seçili gelir; 0 emrin başıdır (sunucuda "önceki adım yok").
export function EkAdimFormu({ durum: d, emir: o, yerler, komut, kapat, ilkYer, alt }: {
  durum: RrDurumu; emir: Emir; yerler: readonly EkYeri[]; komut: ReturnType<typeof useEmirKomutu>; kapat: () => void; ilkYer: number | null; alt: HTMLElement | null;
}) {
  const kok = useRef<HTMLDivElement>(null);
  const [f, setF] = useState<Form>({ tur: 'ek', sonra: ilkYer === null || ilkYer === 0 ? '' : String(ilkYer), opId: '', ad: '', ayar: '', birim: '', aciklama: '' });
  const [eksik, setEksik] = useState(false);
  const degistir = (p: Partial<Form>) => { setF((x) => ({ ...x, ...p })); };
  const gonder = () => {
    const op = d.opdefs?.find((x) => x.id === f.opId);
    if (!op) { setEksik(true); hataliAlanaGit(kok.current); return; }
    const ad = f.ad.trim() || op.name;
    void komut.calistir('emir-ek-adim', {
      id: o.id, surum: o.surum, tur: f.tur, oncekiOpNo: f.sonra === '' ? null : Number(f.sonra), ad, operasyonTipiId: op.id,
      ayarSuresiDk: sureMetni(f.ayar), birimSureDk: sureMetni(f.birim), aciklama: f.aciklama,
    }, `${ad} adımı ${o.no} emrine eklendi.`).then((c) => { if (c.tamam) kapat(); });
  };
  return (
    <div ref={kok} className="tc-isa-alan">
      <p className="tc-rr3-ipucu">
        Bu emir rotada olmayan bir adım yapacaksa ekleyin; rota değişmez, malzeme düşmez. Adı boşsa operasyonun adı kullanılır, açıklamayı operatör görür.
      </p>
      <FormIzgara>
        <FormHucre genislik="yarim"><Secim etiket="Tür" secenekler={TURLER} value={f.tur} onChange={(e) => { degistir({ tur: e.target.value as Form['tur'] }); }} /></FormHucre>
        <FormHucre genislik="yarim">
          <Secim
            etiket="Yeri" value={f.sonra} bosSecenek="Emrin başına"
            secenekler={yerler.map((y) => ({ deger: String(y.opNo), baslik: `${y.baslik} sonrasına` }))}
            onChange={(e) => { degistir({ sonra: e.target.value }); }}
          />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Secim
            etiket="Operasyon" required value={f.opId} bosSecenek="Seçin" hata={eksik ? 'Operasyonu seçin.' : undefined}
            secenekler={(d.opdefs ?? []).filter((x) => x.aktif || x.id === f.opId).map((x) => ({ deger: x.id, baslik: `${x.abbr ?? x.code} ${x.name}` }))}
            onChange={(e) => { degistir({ opId: e.target.value }); setEksik(false); }}
          />
        </FormHucre>
        <FormHucre genislik="yarim"><Girdi etiket="Adı" placeholder="Boşsa operasyon adı" value={f.ad} onChange={(e) => { degistir({ ad: e.target.value }); }} /></FormHucre>
        <FormHucre genislik="yarim"><Girdi etiket="Hazırlık dk" inputMode="decimal" value={f.ayar} onChange={(e) => { degistir({ ayar: e.target.value }); }} /></FormHucre>
        <FormHucre genislik="yarim"><Girdi etiket="Birim dk" inputMode="decimal" value={f.birim} onChange={(e) => { degistir({ birim: e.target.value }); }} /></FormHucre>
        <FormHucre genislik="tam"><Girdi etiket="Açıklama" value={f.aciklama} onChange={(e) => { degistir({ aciklama: e.target.value }); }} /></FormHucre>
      </FormIzgara>
      {komut.uyari && <Bant ton="hata">{komut.uyari.metin}{komut.uyari.eskiSurum ? ' Ekran güncel emirle yenilendi; işlemi yeniden yapın.' : ''}</Bant>}
      <AltDugmeler alt={alt}>
        <Dugme onClick={kapat} disabled={komut.mesgul}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="plus" yukleniyor={komut.mesgul} onClick={gonder}>Ek adımı ekle</Dugme>
      </AltDugmeler>
    </div>
  );
}
