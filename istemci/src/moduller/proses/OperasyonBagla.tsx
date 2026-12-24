import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PfmeaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { FormPenceresi, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { adimEtiketi, opAnahtari, type RotaAdimi } from './pfmea.ts';

const EN_COK_AD = 6;
const kisalt = (adlar: readonly string[]): string =>
  adlar.slice(0, EN_COK_AD).join(', ') + (adlar.length > EN_COK_AD ? ` ve ${String(adlar.length - EN_COK_AD)} kayıt daha` : '');

// Rotadan kalkan ya da operasyonu belirsiz kalan grubun bütün kayıtları (zincir, iş öğesi, işlev) tek seferde bir operasyona geçer:
// birbirine bağlı kayıtlar ayrı operasyonlara dağılmasın.
export function OperasyonBagla({ no, pfmea, adim, adimlar, kapat }: {
  no: number; pfmea: NonNullable<PfmeaCevabi['pfmea']>; adim: RotaAdimi; adimlar: readonly RotaAdimi[]; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const hedefler = adimlar.filter((a) => a.durum === 'rotada' && a.operasyonId !== null);
  const bagli = <T extends { operasyonId: number | null; opNo: number | null }>(liste: readonly T[]): T[] => liste.filter((x) => opAnahtari(x) === adim.anahtar);
  const [zincirler, ogeler, islevler] = [bagli(pfmea.satirlar), bagli(pfmea.isOgeleri), bagli(pfmea.islevler)];
  // Operasyonu seçtiren içeriktir, sayı değil: aynı ad bir kez yazılır.
  const icerik = [
    { baslik: 'Hata türleri', adlar: [...new Set(zincirler.map((z) => z.hataTuru))] },
    { baslik: 'İş öğeleri', adlar: [...new Set(ogeler.map((o) => o.ad))] },
    { baslik: 'İşlevler', adlar: [...new Set(islevler.map((i) => i.metin))] },
  ].filter((x) => x.adlar.length > 0);
  const form = useForm<{ hedef: string }, { surum: number }>({
    ilk: { hedef: '' },
    hataIletisi: 'Kayıtlar operasyona bağlanamadı.',
    dogrula: (d): Record<string, string> => (d.hedef === '' ? { hedef: 'Operasyon seçilmeli.' } : {}),
    alanEsle: (alan) => (alan === 'hedefOperasyonId' ? 'hedef' : null),
    kaydet: async (d) => {
      const c = await tekrarKorumaliGonder((deneme) => api.post<{ surum: number }>(`/proses/pfmea/${String(no)}/operasyon-tasi`, {
        surum: pfmea.surum, kaynak: { operasyonId: adim.operasyonId, opNo: adim.opNo }, hedefOperasyonId: Number(d.hedef),
      }, { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) }), { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      return c;
    },
    basarili: (_, d) => {
      const hedef = hedefler.find((a) => String(a.operasyonId) === d.hedef);
      bildirim.bildir('tamam', hedef === undefined ? 'Kayıtlar operasyona bağlandı.' : `Kayıtlar ${adimEtiketi(hedef)} operasyonuna bağlandı.`);
      kapat();
    },
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`Operasyona bağla · ${adimEtiketi(adim)}`} form={form}>
      <p className="tc-proses-not">
        {adim.durum === 'belirsiz' ? 'Rota sonradan yeniden dizildiği için bu kayıtların hangi operasyona ait olduğu bilinmiyor.' : 'Bu operasyon yürürlükteki rotada yok.'}
        {` ${String(zincirler.length)} zincir, ${String(ogeler.length)} iş öğesi ve ${String(islevler.length)} işlev seçilen operasyona birlikte geçer.`}
      </p>
      <dl className="tc-proses-alanlar tc-proses-pf-bagla">
        {icerik.map((x) => <div key={x.baslik}><dt>{x.baslik}</dt><dd>{kisalt(x.adlar)}</dd></div>)}
      </dl>
      <Secim etiket="Operasyon" bosSecenek="Seçilmedi" secenekler={hedefler.map((a) => ({ deger: String(a.operasyonId), baslik: `${adimEtiketi(a)}${a.fason ? ' · fason' : ''}` }))} {...form.alan('hedef')} />
    </FormPenceresi>
  );
}
