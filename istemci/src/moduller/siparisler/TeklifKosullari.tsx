import { CokSatir, Girdi, Secim } from '../../ortak/arayuz/index.ts';
import type { AlanHatalari, FormDurumu } from '../../ortak/veri/form.ts';
import { BELIRSIZ_SAYI, ISKONTO_ONAY_ESIGI, belirsizSayi, bosYap, kdvSecimleri, sayiGirdisi, tarihMetni } from './gorunum.ts';
import { odemeHatasi, odemeMetni, type OdemeListeleri, type OdemeSecimi } from './odeme-kosulu.ts';
import { OdemeSecici } from './OdemeSecici.tsx';
import { bugun, teslimGunu, terminGunu } from './teslim-suresi.ts';

// Teklif sürümünün koşulları: yeni teklifin tek formu ve var olan teklifin sürüm formu aynı alanları aynı kuralla kullanır.
export interface KosulDegerleri {
  iskontoOrani: string;
  // 3461: sürümün KDV oranı; finansın geçerli oranlarından seçilir, oran tanımlı değilse elle yazılır.
  kdvOrani: string;
  teslimGun: string;
  terminTarihi: string;
  // Ödeme koşulu seçimle kurulur (odeme-kosulu.ts, 4341: listeler Ayarlar'dan); gönderimde metne çevrilir.
  odeme: OdemeSecimi;
  gecerlilik: string;
  // Sürümün açıklaması (sunucuda `aciklama`); talebin açıklamasıyla aynı formda durabildiği için adı ayrıdır.
  musteriNotu: string;
}

export function kosulHatalari(d: KosulDegerleri, odemeListeleri: OdemeListeleri): AlanHatalari {
  const hata: AlanHatalari = {};
  if (belirsizSayi(d.iskontoOrani)) hata['iskontoOrani'] = BELIRSIZ_SAYI;
  if (d.kdvOrani.trim() === '') hata['kdvOrani'] = 'KDV oranı zorunlu.';
  else if (belirsizSayi(d.kdvOrani)) hata['kdvOrani'] = BELIRSIZ_SAYI;
  const gun = d.teslimGun.trim();
  if (gun !== '' && !/^\d+$/.test(gun)) hata['teslimGun'] = 'Teslim süresi gün olarak tam sayı yazılır.';
  const odeme = odemeHatasi(d.odeme, odemeListeleri);
  if (odeme !== null) hata['odemeSure'] = odeme;
  return hata;
}

// Sunucunun sürüm gövdesindeki alan adı formdakine çevrilir.
export const kosulAlaniEsle = (alan: string): string => (alan === 'aciklama' ? 'musteriNotu' : alan);

// Sürüm gövdesinin koşul alanları; plan taslağı yoktur (4457: "Planda dene" kalktı), sürüm her zaman elle verilir.
export function kosulGovdesi(d: KosulDegerleri, odemeListeleri: OdemeListeleri) {
  return {
    iskontoOrani: sayiGirdisi(d.iskontoOrani) || '0',
    kdvOrani: sayiGirdisi(d.kdvOrani),
    teslimGun: d.teslimGun.trim() === '' ? null : Number(d.teslimGun),
    odemeKosulu: odemeMetni(d.odeme, odemeListeleri),
    gecerlilik: d.gecerlilik === '' ? null : d.gecerlilik,
    aciklama: bosYap(d.musteriNotu),
    terminTarihi: d.terminTarihi === '' ? null : d.terminTarihi,
    planTaslagi: null,
  };
}

type MetinKosulu = 'iskontoOrani' | 'kdvOrani' | 'teslimGun' | 'terminTarihi' | 'gecerlilik' | 'musteriNotu';

interface Ozellikler<D extends KosulDegerleri> {
  form: FormDurumu<D>;
  // Finansın geçerli KDV oranları; boşsa oran elle yazılır.
  kdvOranlari: readonly string[];
  istenenTarih: string | null;
  odemeListeleri: OdemeListeleri;
}

// Teslim süresi ile termin tarihi birbirini doldurur (3326); KDV oranı seçimden ya da elle.
export function KosulAlanlari<D extends KosulDegerleri>({ form, kdvOranlari, istenenTarih, odemeListeleri }: Ozellikler<D>) {
  const d = form.degerler;
  const yaz = (yama: Partial<KosulDegerleri>) => form.degistir(yama as Partial<D>);
  const alan = (ad: MetinKosulu) => ({
    name: ad, value: d[ad], hata: form.hata(ad),
    onChange: (o: { target: { value: string } }) => yaz({ [ad]: o.target.value }),
  });
  return (
    <>
      <Girdi etiket="İskonto (%)" inputMode="decimal" autoComplete="off" ipucu={`%${ISKONTO_ONAY_ESIGI} üstü müdür onayından sonra gider.`} {...alan('iskontoOrani')} />
      {kdvOranlari.length > 0
        ? <Secim etiket="KDV oranı" required bosSecenek="Seçin" secenekler={kdvSecimleri(kdvOranlari, d.kdvOrani)} {...alan('kdvOrani')} />
        : <Girdi etiket="KDV oranı (%)" required inputMode="decimal" autoComplete="off" {...alan('kdvOrani')} />}
      <Girdi
        etiket="Teslim süresi (gün)" inputMode="numeric" autoComplete="off" {...alan('teslimGun')}
        onChange={(o) => {
          const v = o.target.value;
          const n = /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : null;
          yaz({ teslimGun: v, ...(n !== null && n >= 1 ? { terminTarihi: terminGunu(n, bugun()) } : {}) });
        }}
      />
      <Girdi
        etiket="Termin tarihi" type="date" {...alan('terminTarihi')}
        {...(istenenTarih === null ? {} : { ipucu: `İstenen: ${tarihMetni(istenenTarih)}` })}
        onChange={(o) => {
          const g = teslimGunu(o.target.value, bugun());
          yaz({ terminTarihi: o.target.value, ...(g === null ? {} : { teslimGun: String(g) }) });
        }}
      />
      <OdemeSecici deger={d.odeme} listeler={odemeListeleri} sureHatasi={form.hata('odemeSure')} degistir={(p) => { yaz({ odeme: { ...d.odeme, ...p } }); }} />
      <Girdi etiket="Geçerlilik tarihi" type="date" {...alan('gecerlilik')} />
      <div className="tc-sp-kosul-not">
        <CokSatir etiket="Müşteriye not" rows={1} placeholder="Fiyata kaplama dahildir, nakliye alıcıya aittir vb." {...alan('musteriNotu')} />
      </div>
    </>
  );
}
