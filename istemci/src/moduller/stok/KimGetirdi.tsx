// 5416: "Kim getirdi?" sorusu; mal kabulün bütün pencereleri aynı soruyu sorar. Araç ve şoför yalnız "Bizim araç"ta, isteğe bağlıdır: mal gelmiştir, onay istenmez.
import { useId } from 'react';
import type { MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';
import { Secim } from '../../ortak/arayuz/index.ts';
import { bugun, useAraclar, useSoforler } from '../sevkiyat/disari.ts';
import { aracAdi, gecerliGetiren, GETIREN_ADI, type GetirenOnerisi, type GetirenSecimi } from './getiren.ts';
import { useIslem } from './ortak.tsx';

const SECENEKLER = ['firma', 'biz'] as const;
const kimlikOku = (deger: string): number | null => (deger === '' ? null : Number(deger));

// Siparişte yazan değer kişinin seçimi gibi okunmaz; kişi başkasını işaretlediyse siparişteki yine görünür.
function siparistekiMetni(oneri: GetirenOnerisi, secim: GetirenSecimi | null): string | null {
  if (oneri === null) return null;
  if (oneri === 'farkli') return secim === null ? 'Siparişlerde farklı yazıyor; biliyorsanız seçin.' : null;
  return secim === null || secim.kim === oneri ? 'Siparişte böyle yazıyor' : `Siparişte: ${GETIREN_ADI[oneri]}`;
}

// secim null: kişi daha dokunmadı. yazilan: düzeltilen belgedeki araç ve şoför; listede artık yoksa da seçili görünür.
export function KimGetirdi({ oneri = null, secim, sec, kapali = false, yazilan = null }: {
  oneri?: GetirenOnerisi; secim: GetirenSecimi | null; sec: (s: GetirenSecimi) => void; kapali?: boolean; yazilan?: MalKabulOzeti['getiren'];
}) {
  const ad = useId();
  const gecerli = gecerliGetiren(secim, oneri);
  const not = siparistekiMetni(oneri, secim);
  // Aracı yazma yetkisi plan yazmadır, araç listesi sevkiyatı okumayla gelir.
  const planYazar = useIslem('sevkiyat.plan-yaz'), aracSecer = useIslem('sevkiyat.oku') && planYazar;
  return (
    <>
      <fieldset className="tc-stok-kim tc-stok-kim-uclu" disabled={kapali}>
        <legend>Kim getirdi? (isteğe bağlı)</legend>
        {SECENEKLER.map((x) => (
          <label key={x}>
            <input type="radio" name={ad} checked={gecerli.kim === x} onChange={() => sec({ ...gecerli, kim: x })} />
            <span>{GETIREN_ADI[x]}</span>
          </label>
        ))}
        <label>
          <input type="radio" name={ad} checked={secim !== null && secim.kim === null} onChange={() => sec({ ...gecerli, kim: null })} />
          <span>Bilmiyorum</span>
        </label>
        {not !== null && <p className="tc-stok-not">{not}</p>}
      </fieldset>
      {gecerli.kim === 'biz' && aracSecer && <AracSofor secim={gecerli} sec={sec} kapali={kapali} yazilan={yazilan} />}
    </>
  );
}

function AracSofor({ secim, sec, kapali, yazilan }: { secim: GetirenSecimi; sec: (s: GetirenSecimi) => void; kapali: boolean; yazilan: MalKabulOzeti['getiren'] }) {
  const araclar = useAraclar(), soforler = useSoforler(bugun(), true);
  const eskiArac = yazilan?.arac ?? null, eskiSofor = yazilan?.sofor ?? null;
  const etkin = (araclar.data?.araclar ?? []).filter((a) => a.aktif);
  const aracSecenekleri = eskiArac === null || etkin.some((a) => a.id === eskiArac.id) ? etkin : [eskiArac, ...etkin];
  const son = soforler.data?.sonSoforler.find((s) => s.aracId === secim.aracId)?.kisiId ?? null;
  const kisiler = (soforler.data?.soforler ?? []).map((k) => ({ deger: String(k.id), baslik: `${k.ad}${k.id === son ? ' (son şoför)' : ''}` }));
  const soforSecenekleri = eskiSofor === null || kisiler.some((k) => k.deger === String(eskiSofor.id)) ? kisiler : [{ deger: String(eskiSofor.id), baslik: eskiSofor.ad }, ...kisiler];
  return (
    <div className="tc-stok-iki">
      <Secim etiket="Araç" value={secim.aracId === null ? '' : String(secim.aracId)} disabled={kapali || araclar.isPending} bosSecenek="Seçilmedi"
        secenekler={aracSecenekleri.map((a) => ({ deger: String(a.id), baslik: aracAdi(a) }))} hata={araclar.isError ? 'Araç listesi okunamadı; seçmeden kabul edebilirsiniz.' : undefined}
        onChange={(e) => sec({ ...secim, aracId: kimlikOku(e.target.value) })} />
      <Secim etiket="Şoför" value={secim.soforKisiId === null ? '' : String(secim.soforKisiId)} disabled={kapali || soforler.isPending} bosSecenek="Seçilmedi"
        secenekler={soforSecenekleri} hata={soforler.isError ? 'Şoför listesi okunamadı; seçmeden kabul edebilirsiniz.' : undefined}
        onChange={(e) => sec({ ...secim, soforKisiId: kimlikOku(e.target.value) })} />
    </div>
  );
}
