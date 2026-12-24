import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PfmeaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { FormPenceresi, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { adimEtiketi, opAnahtari, type RotaAdimi } from './pfmea.ts';

// Rotadan kalkan ya da operasyonu belirsiz kalan grubun bütün kayıtları (zincir, iş öğesi, işlev) tek seferde bir operasyona geçer:
// birbirine bağlı kayıtlar ayrı operasyonlara dağılmasın.
export function OperasyonBagla({ no, pfmea, adim, adimlar, kapat }: {
  no: number; pfmea: NonNullable<PfmeaCevabi['pfmea']>; adim: RotaAdimi; adimlar: readonly RotaAdimi[]; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const hedefler = adimlar.filter((a) => a.durum === 'rotada' && a.operasyonId !== null);
  const say = (liste: readonly { operasyonId: number | null; opNo: number | null }[]) => liste.filter((x) => opAnahtari(x) === adim.anahtar).length;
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
    basarili: () => { bildirim.bildir('tamam', 'Kayıtlar operasyona bağlandı.'); kapat(); },
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`Operasyona bağla · ${adimEtiketi(adim)}`} form={form}>
      <p className="tc-proses-not">
        {adim.durum === 'belirsiz' ? 'Rota sonradan yeniden dizildiği için bu kayıtların hangi operasyona ait olduğu bilinmiyor.' : 'Bu operasyon yürürlükteki rotada yok.'}
        {` ${String(say(pfmea.satirlar))} zincir, ${String(say(pfmea.isOgeleri))} iş öğesi ve ${String(say(pfmea.islevler))} işlev seçilen operasyona birlikte geçer.`}
      </p>
      <Secim etiket="Operasyon" bosSecenek="Seçilmedi" secenekler={hedefler.map((a) => ({ deger: String(a.operasyonId), baslik: `${adimEtiketi(a)}${a.fason ? ' · fason' : ''}` }))} {...form.alan('hedef')} />
    </FormPenceresi>
  );
}
