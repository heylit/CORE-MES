import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisaParca, Rozet, type KisaParca, type KisaTarif, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { STATU } from './adim-durumu.ts';
import { adimOzeti } from './adim-ozeti.ts';
import { kisaIsAdi } from './dal-gruplari.ts';
import { bitenUrun, musteriTerminiNotu } from './gorunum.ts';
import type { EmirSatiri } from './is-emri-alt-satirlari.tsx';
import { SMARTES_DURUM_TONU, SmartesRozeti, type SmartesEmirBilgisi } from './SmartesRozeti.tsx';
import { yazilamayanOzeti } from './YazilamayanSayim.tsx';

type MatrisEmri = AdimMatrisiCevabi['emirler'][number];
const sorunlu = (ton: RozetTonu): boolean => ton === 'uyari' || ton === 'hata';

function adetParcasi(e: EmirSatiri): KisaParca {
  const biten = bitenUrun(e).adet;
  if (biten === null) return kisaParca(`${String(e.adet)} adet`, 'adet', 'saglam');
  return e.durum === 'taslak' ? kisaParca(`${String(e.adet)} adet`, 'adet') : kisaParca(`${String(biten)} / ${String(e.adet)} adet bitti`, 'adet', 'saglam');
}

// İşin neden ilerlemediğini söyleyen adım durumu; sorunsuz durum "Ayrıntı"dadır.
function duranAdim(m: MatrisEmri | undefined) {
  const o = m && adimOzeti(m);
  if (!o || o.statu === null || o.is === null || !sorunlu(STATU[o.statu].ton)) return undefined;
  const g = STATU[o.statu];
  return <span title={o.elle ? `${g.ad} (elle yazıldı)` : g.ad}>{kisaIsAdi(o.is)} <Rozet ton={g.ton}>{g.kisa}{o.elle ? ' · elle' : ''}</Rozet></span>;
}

// Açık üretim emirleri, telefonda kısa kayıt (5238): hangi parça, ne kadarı bitti, ne zamana ve şu an nerede. SmartES ve yazılamayan sayım
// yalnız sorun varken yazar.
export const kisaEmir = (smartes: { emir: (id: number) => SmartesEmirBilgisi | null } | null, matris: ReadonlyMap<number, MatrisEmri> | null): KisaTarif<EmirSatiri> => (e, sutun) => {
  const bilgi = smartes?.emir(e.id) ?? null;
  const t = bilgi?.toplam;
  const smartesAdimi = bilgi?.adimlar.find((a) => a.opNo === t?.opNo);
  const yazilamayan = yazilamayanOzeti(bilgi);
  return {
    baslik: kisaParca(e.parcaAd),
    rozet: sutun('durum'),
    alt: [sutun('emirNo')],
    satirlar: [
      // Sipariş termini notu yalnız Termin sütunundadır; notu olan emirde sütun "Ayrıntı"da kalır.
      [adetParcasi(e), e.termin == null ? null : kisaParca(`Termin ${tarihMetni(e.termin)}`, ...(musteriTerminiNotu(e) === null ? ['termin'] : []))],
      [sutun('suAn')],
      [sutun('bekleyenIs')],
    ],
    uyarilar: [
      t?.durum != null && sorunlu(SMARTES_DURUM_TONU[t.durum]) ? [
        kisaParca(<SmartesRozeti durum={t.durum} gonderilmez={t.gonderilmez} ipucu={t.neden} emir baslik />, 'smartes'),
        kisaParca(smartesAdimi && `OP ${String(smartesAdimi.opNo)} ${smartesAdimi.ad}`, 'smartes'),
      ] : [],
      yazilamayan.length === 0 ? [] : [kisaParca(<Rozet ton="hata" gorunum="cizgi">Yazılamayan sayım</Rozet>, 'yazilamayan'), ...yazilamayan.map((x) => kisaParca(x, 'yazilamayan'))],
    ],
    sag: duranAdim(matris?.get(e.id)),
  };
};
