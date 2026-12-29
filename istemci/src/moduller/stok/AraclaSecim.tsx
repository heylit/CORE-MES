// 5416: araç, şoför, gün ve çıkış saati gönderim penceresinde seçilir; onaydan önce araçtaki öteki işler görünür. Onayın kuralı sunucudadır.
import { useState, type ReactNode } from 'react';
import type { AracSecimiCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { AraclaGonderimCevabi, AraclaGonderimGovdesi, AraclaGonderimReddi, DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Girdi, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { bugun, tarihMetni, useAracSecimi } from '../sevkiyat/disari.ts';
import {
  ARAC_SECIN, aracHali, araclaDegerleri, araclaEngeli, araclaGovdesi, araclaReddi, aracSecenegi, ilkAraclaSecimi, otekiIslerNotu, otekiYukler, type AraclaDegerleri, type AraclaSecimi,
} from './gonderim.ts';
import { miktarMetni } from './gorunum.ts';
import { korumaliPost } from './ortak.tsx';

const kimlikMetni = (id: number | null): string => (id === null ? '' : String(id));
const kimlikOku = (deger: string): number | null => (deger === '' ? null : Number(deger));

type Satirlar = AraclaGonderimGovdesi['satirlar'];
export interface AraclaGonderim {
  aracId: number | null; aracAd: string | null; soforKisiId: number | null; engel: string | null; panel: ReactNode;
  // Pencerenin sabit alt bölümünde, düğmelerin üstünde durur: son ret, düğmenin neden kapalı olduğu ya da birlikte neyin onaylandığı.
  altBilgi: ReactNode;
  // Son ret; satırların nedeni çok satırlı pencerede satırın yanına da yazılır. Seçim silinmez, değişince ret kalkar.
  ret: AraclaGonderimReddi | null; reddet: (h: unknown) => void; reddiKaldir: () => void;
  gonder: (satirlar: Satirlar, fazlaOnayi?: AraclaGonderimGovdesi['fazlaOnayi']) => Promise<AraclaGonderimCevabi>;
}
// bilgi: tek kalemin bugünkü taşıması ve işi; birden çok satırda null (gün bugün, araç boş gelir). secilenIsler: gönderilenlerin işleri.
export function useAraclaGonderim({ bilgi, etkin, secilenIsler, kapali }: { bilgi: DepoGonderimBilgisi | null; etkin: boolean; secilenIsler: readonly (number | null)[]; kapali: boolean }): AraclaGonderim {
  const [degisen, setDegisen] = useState<AraclaSecimi | null>(null);
  const [son, setSon] = useState<{ ret: AraclaGonderimReddi | null; ileti: string } | null>(null);
  const secim = degisen ?? ilkAraclaSecimi(bilgi, bugun());
  const okuma = useAracSecimi(secim.tarih, etkin);
  const veri = okuma.data, degerler = araclaDegerleri(secim, veri);
  const engel = veri === undefined && okuma.error !== null ? 'Araçlar okunamadı.' : okuma.isPlaceholderData ? 'Araçlar okunuyor.' : araclaEngeli(veri, degerler, secilenIsler);
  const oteki = otekiIslerNotu(degerler.arac, secilenIsler);
  const reddet = (h: unknown) => {
    const ret = araclaReddi(h), tek = secilenIsler.length === 1 ? ret?.satirlar[0] : undefined;
    setSon({ ret, ileti: ret?.arac ? `Araç onaylanmadı: ${ret.arac}` : tek ? `Gönderilmedi: ${tek.neden}` : hataIletisi(h, 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.') });
  };
  return {
    aracId: secim.aracId, aracAd: degerler.arac?.ad ?? null, soforKisiId: degerler.soforKisiId, engel, ret: son?.ret ?? null, reddet, reddiKaldir: () => setSon(null),
    altBilgi: son !== null || engel !== null ? (
      <>
        {son !== null && <p className="tc-stok-alt-bilgi tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{son.ileti}</p>}
        {/* Retten sonra araçlar yenilenir; araç bu arada kapandıysa düğmenin nedeni de yazar. */}
        {engel !== null && <p className={`tc-stok-alt-bilgi ${engel === ARAC_SECIN ? 'tc-stok-not' : 'tc-stok-bilgi tc-stok-bilgi-uyari'}`} role="status">{engel}</p>}
      </>
    ) : oteki !== null ? <p className="tc-stok-alt-bilgi tc-stok-bilgi" role="status">{oteki}</p> : null,
    gonder: (satirlar, fazlaOnayi) => {
      setSon(null);
      return korumaliPost<AraclaGonderimCevabi>('/stok/depo-gonderim/aracla', { ...araclaGovdesi(secim, veri!, degerler, satirlar), ...(fazlaOnayi ? { fazlaOnayi } : {}) } satisfies AraclaGonderimGovdesi);
    },
    panel: <AraclaSecim secim={secim} sec={(s) => { setSon(null); setDegisen(s); }} veri={veri} okuma={{ hata: okuma.error, yenile: () => void okuma.refetch() }} degerler={degerler} secilenIsler={secilenIsler} kapali={kapali} />,
  };
}

function AraclaSecim({ secim, sec, veri, okuma, degerler, secilenIsler, kapali }: {
  secim: AraclaSecimi; sec: (s: AraclaSecimi) => void; veri: AracSecimiCevabi | undefined; okuma: { hata: unknown; yenile: () => void };
  degerler: AraclaDegerleri; secilenIsler: readonly (number | null)[]; kapali: boolean;
}) {
  if (veri === undefined) {
    return okuma.hata === null ? <DurumKutusu durum="yukleniyor" /> : <DurumKutusu durum="hata" mesaj={hataIletisi(okuma.hata, 'Araçlar okunamadı')} yenile={okuma.yenile} />;
  }
  const { arac, soforKisiId, cikisSaati } = degerler;
  const oteki = otekiYukler(arac, secilenIsler);
  const son = veri.soforler.find((k) => k.id === arac?.sonSoforKisiId);
  return (
    <>
      <div className="tc-stok-iki">
        <Girdi etiket="Gün" type="date" required min={bugun()} value={secim.tarih} disabled={kapali}
          onChange={(e) => { if (e.target.value >= bugun()) sec({ ...secim, tarih: e.target.value, soforKisiId: undefined, cikisSaati: undefined }); }} />
        <Girdi etiket="Çıkış saati" type="time" value={cikisSaati ?? ''} disabled={kapali} ipucu="Boşsa hesaplanır" onChange={(e) => sec({ ...secim, cikisSaati: e.target.value === '' ? null : e.target.value })} />
      </div>
      <Secim etiket="Araç" value={kimlikMetni(secim.aracId)} disabled={kapali} bosSecenek="Seçilmedi" secenekler={veri.araclar.map((a) => ({ deger: String(a.id), baslik: aracSecenegi(a) }))}
        ipucu={arac === null ? undefined : `Aracın o günkü hâli: ${aracHali(arac)}`} onChange={(e) => sec({ ...secim, aracId: kimlikOku(e.target.value), soforKisiId: undefined, cikisSaati: undefined })} />
      <Secim etiket="Şoför" value={kimlikMetni(soforKisiId)} disabled={kapali} bosSecenek="Seçilmedi"
        secenekler={veri.soforler.map((k) => ({ deger: String(k.id), baslik: `${k.ad}${k.yok ? ' (o gün yok)' : ''}` }))}
        ipucu={soforKisiId === null && son !== undefined ? `Son şoför: ${son.ad}` : undefined} onChange={(e) => sec({ ...secim, soforKisiId: kimlikOku(e.target.value) })} />
      {arac !== null && secim.tarih > bugun() && <p className="tc-stok-bilgi" role="status">{`Stok bugün çıkar, araç ${tarihMetni(secim.tarih)} gider.`}</p>}
      {oteki.length > 0 && (
        <ul className="tc-stok-yukler" aria-label="Araçtaki öteki işler">
          {oteki.map((y) => (
            <li key={y.isId}>
              <span><b>{y.ad ?? 'Sevkiyat işi'}</b><small>{[y.adet === null ? null : `${miktarMetni(y.adet)} ${y.birim ?? 'adet'}`, y.firmaAd].filter(Boolean).join(' · ')}</small></span>
              {y.cikti ? <Rozet ton="tamam">Yüklendi</Rozet> : y.hazir ? <Rozet ton="bilgi">Hazır</Rozet> : <Rozet ton="uyari">Hazır değil</Rozet>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
