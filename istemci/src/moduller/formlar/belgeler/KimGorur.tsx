import type { YonetimBelgesiAyrintisi, YonetimKitlesi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { DurumKutusu, Secim } from '../../../ortak/arayuz/index.ts';
import { RolSecimi } from '../RolSecimi.tsx';
import { useBelgeSecenekleri } from '../veri.ts';

// Belgeyi kimin göreceği: seçilmemiş hâli boştur, ön seçim yapılmaz.
export interface KitleTaslagi { kisitli: boolean | null; gorenRoller: number[] }
export const BOS_KITLE: KitleTaslagi = { kisitli: null, gorenRoller: [] };
export const tamKitle = (k: KitleTaslagi): YonetimKitlesi | null => (k.kisitli === null ? null : { kisitli: k.kisitli, gorenRoller: k.kisitli ? k.gorenRoller : [] });

export const KITLE_ADI = { herkes: 'Bütün roller', secili: 'Yalnız seçilen roller' } as const;
export const kitleAdi = (kisitli: boolean): string => (kisitli ? KITLE_ADI.secili : KITLE_ADI.herkes);
export function kitleMetni(k: YonetimKitlesi): string {
  if (!k.kisitli) return KITLE_ADI.herkes;
  return k.gorenRoller.length === 0 ? 'Yalnız belge hazırlayan ve yayımlayan roller' : `${KITLE_ADI.secili} (${String(k.gorenRoller.length)} rol)`;
}
export const KITLE_SECENEKLERI = [{ deger: 'herkes', baslik: KITLE_ADI.herkes }, { deger: 'secili', baslik: KITLE_ADI.secili }] as const;

// Onaya göndermeden ve yayımlamadan önce okunur: belge yayımlanınca kime açılacak.
export function KimGorurSatiri({ veri }: { veri: YonetimBelgesiAyrintisi }) {
  return <p><strong>Kim görür: </strong>{kitleMetni({ kisitli: veri.belge.kisitli, gorenRoller: veri.gorenRoller })}</p>;
}

export function KimGorurAlani({ kitle, yaz, ipucu }: { kitle: KitleTaslagi; yaz: (k: KitleTaslagi) => void; ipucu?: string }) {
  const secenekler = useBelgeSecenekleri();
  const roller = secenekler.data?.roller;
  const hepGoren = (roller ?? []).filter((r) => r.hepGorur);
  return (
    <>
      <Secim etiket="Kim görür" required bosSecenek="Seçin" value={kitle.kisitli === null ? '' : kitle.kisitli ? 'secili' : 'herkes'} secenekler={KITLE_SECENEKLERI} {...(ipucu === undefined ? {} : { ipucu })}
        onChange={(e) => yaz({ ...kitle, kisitli: e.target.value === '' ? null : e.target.value === 'secili' })} />
      {kitle.kisitli === true && (roller === undefined
        ? <DurumKutusu durum={secenekler.isError ? 'hata' : 'yukleniyor'} mesaj={secenekler.isError ? 'Roller alınamadı' : 'Roller yükleniyor'} />
        : (
          <RolSecimi etiket="Görecek roller" secili={kitle.gorenRoller} yaz={(gorenRoller) => yaz({ ...kitle, gorenRoller })} roller={roller.filter((r) => !r.hepGorur)}
            aciklama={`${hepGoren.length === 0 ? 'Hazırlayan ve yayımlayan roller' : hepGoren.map((r) => r.ad).join(', ')} seçilmese de her belgeyi görür.${kitle.gorenRoller.length === 0 ? ' Rol seçmezseniz yalnız onlar görür.' : ''}`} />
        ))}
    </>
  );
}
